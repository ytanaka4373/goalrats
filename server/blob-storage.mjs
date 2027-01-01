import { setTimeout as pause } from 'node:timers/promises';
import { BlobPreconditionFailedError, del, get, put } from '@vercel/blob';
import { scopedStorage } from './storage.mjs';

const documentPath = 'goalrats/notebook.json';
const imagePath = (name) => `goalrats/uploads/${name}`;
const privateBlob = { access: 'private' };
const readOptions = { ...privateBlob, useCache: false };
const documentReadOptions = { ...readOptions, headers: { 'Accept-Encoding': 'identity' } };
const leaseDuration = 30_000;

export async function blobStorage(initialize, blobs = { del, get, put }, migrateState) {
  async function read() {
    const result = await blobs.get(documentPath, documentReadOptions);
    if (!result) return;
    return { document: await new Response(result.stream).json(), etag: result.blob.etag };
  }
  function save(document, etag) {
    return blobs.put(documentPath, JSON.stringify(document), {
      ...privateBlob, contentType: 'application/json', allowOverwrite: Boolean(etag),
      ...(etag ? { ifMatch: etag } : {}),
    });
  }

  let initial = await read();
  if (!initial) {
    const document = { values: { state: initialize('state'), auth: initialize('auth') } };
    try { await save(document); }
    catch (error) {
      initial = await read();
      if (!initial) throw error;
    }
    initial ??= await read();
  }
  if (!initial) throw new Error('Could not initialize the GoalRats Blob store.');

  async function open(write) {
    for (let retry = 0; retry < 12; retry++) {
      const existing = await read();
      if (!existing) throw new Error('The GoalRats Blob notebook is missing.');
      if (!write) return existing;
      if (!(existing.document.lease > Date.now())) {
        try {
          const claimed = await save({ ...existing.document, lease: Date.now() + leaseDuration }, existing.etag);
          return { ...existing, etag: claimed.etag };
        } catch (error) {
          if (!(error instanceof BlobPreconditionFailedError)) throw error;
        }
      }
      await pause(70 + retry * 25);
    }
    throw new Error('The GoalRats Blob notebook is busy.');
  }

  const state = initial.document.values.state;
  if (migrateState && migrateState(state) !== state) {
    const { document, etag } = await open(true);
    document.values.state = migrateState(document.values.state);
    delete document.lease;
    await save(document, etag);
  }

  return scopedStorage(initial.document.values.auth.secret, async (write) => {
    const { document, etag } = await open(write);
    const values = structuredClone(document.values);
    delete document.lease;
    return {
      values,
      async finish(commit, dirty, images) {
        if (!write) return;
        if (!commit || (!dirty.size && !images.size)) {
          await save(document, etag);
          return;
        }
        for (const [name, image] of images) if (image) {
          await blobs.put(imagePath(name), image.bytes, {
            ...privateBlob, contentType: image.type, allowOverwrite: false,
          });
        }
        await save({ values }, etag);
        const removed = [...images].filter(([, image]) => !image).map(([name]) => imagePath(name));
        if (removed.length) {
          await blobs.del(removed).catch(() => console.error('[storage] Could not remove unreferenced GoalRats photos.'));
        }
      },
      async getPhoto(name) {
        const photo = await blobs.get(imagePath(name), readOptions);
        if (photo) return { type: photo.blob.contentType, data: Buffer.from(await new Response(photo.stream).arrayBuffer()) };
      },
    };
  });
}
