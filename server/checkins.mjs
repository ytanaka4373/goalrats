import express from 'express';
import { randomUUID } from 'node:crypto';
import { lstatSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';

const maxPhotoBytes = 5 * 1024 * 1024;
const uploadPath = /^\/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\.(?:jpg|png|gif|webp)$/;
const formats = {
  jpeg: { ext: 'jpg', matches: (bytes) => bytes.subarray(0, 3).equals(Buffer.from([255, 216, 255])) },
  png: { ext: 'png', matches: (bytes) => bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])) },
  gif: { ext: 'gif', matches: (bytes) => ['GIF87a', 'GIF89a'].includes(bytes.toString('ascii', 0, 6)) },
  webp: { ext: 'webp', matches: (bytes) => bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP' },
};

export function decodePhoto(photo) {
  if (typeof photo !== 'string') return null;
  const [header, base64, ...rest] = photo.split(',');
  const type = /^data:image\/(jpeg|png|gif|webp);base64$/.exec(header)?.[1];
  if (!type || !base64 || rest.length || base64.length > Math.ceil(maxPhotoBytes / 3) * 4 || !/^[A-Za-z0-9+/]+={0,2}$/.test(base64)) return null;
  const bytes = Buffer.from(base64, 'base64');
  const format = formats[type];
  return bytes.length <= maxPhotoBytes && format.matches(bytes) ? { bytes, ext: format.ext } : null;
}

export function removePhoto(uploads, photoUrl) {
  if (!photoUrl?.startsWith('/uploads/') || !uploadPath.test(photoUrl.slice('/uploads'.length))) return;
  try { rmSync(join(uploads, basename(photoUrl)), { force: true }); }
  catch (error) { console.error('Could not delete a photo:', error.message); }
}

export function savePhoto(uploads, image, id = randomUUID()) {
  const filename = `${id}.${image.ext}`;
  mkdirSync(uploads, { recursive: true });
  writeFileSync(join(uploads, filename), image.bytes, { flag: 'wx', mode: 0o600 });
  return `/uploads/${filename}`;
}

export function mountCheckins(app, { uploads, getState, commit, reject, clean, clock, emptyReactions, canView, canParticipate }) {
  app.post('/api/checkins', (req, res) => {
    const state = getState();
    const { groupId, goalId, title, notes, photo } = req.body ?? {};
    const authorId = res.locals.actor;
    if (req.body?.authorId && req.body.authorId !== authorId) return reject(res, 'Use your active member to post.', 403);
    if (!canParticipate(state.groups.find((group) => group.id === groupId), authorId)) return reject(res, 'Choose a group you belong to.');
    if (!clean(title) || clean(title).length > 160 || clean(notes).length > 2000) return reject(res, 'Enter a title up to 160 characters and a caption up to 2,000 characters.');
    if (goalId && !state.goals.some((goal) => goal.id === goalId && goal.groupId === groupId && goal.authorId === authorId)) return reject(res, 'Choose one of your goals in this group.');
    const image = photo == null ? null : decodePhoto(photo);
    if (photo != null && !image) return reject(res, 'Choose a JPG, PNG, GIF, or WebP image up to 5 MB.');
    const id = randomUUID();
    const checkin = { id, groupId, authorId, title: clean(title), notes: clean(notes), ...(goalId ? { goalId } : {}),
      createdAt: clock(), reactions: emptyReactions(), comments: [] };
    if (image) checkin.photoUrl = savePhoto(uploads, image, id);
    try { commit({ ...state, checkins: [...state.checkins, checkin] }, res, image && 'photoCheckins'); }
    catch (error) { removePhoto(uploads, checkin.photoUrl); throw error; }
  });

  const edit = (update) => (req, res) => {
    const state = getState();
    const checkin = state.checkins.find(({ id }) => id === req.params.id);
    if (!checkin) return reject(res, 'Check-in not found.', 404);
    const authorId = res.locals.actor;
    const group = state.groups.find((group) => group.id === checkin.groupId);
    if (!canView(group, authorId)) return reject(res, 'Check-in not found.', 404);
    if ((req.body?.authorId && req.body.authorId !== authorId) || !canParticipate(group, authorId)) return reject(res, 'Only group members can do that.', 403);
    update(req, res, state, checkin, authorId);
  };
  const replace = (state, checkin, next) => ({ ...state, checkins: state.checkins.map((item) => item === checkin ? next : item) });

  app.post('/api/checkins/:id/comments', edit((req, res, state, checkin, authorId) => {
    const body = clean(req.body?.text);
    if (!body || body.length > 500) return reject(res, 'Write a comment of up to 500 characters.');
    const comments = [...checkin.comments, { id: randomUUID(), authorId, text: body, createdAt: clock() }];
    commit(replace(state, checkin, { ...checkin, comments }), res);
  }));
  app.post('/api/checkins/:id/reactions', edit((req, res, state, checkin) => {
    const emoji = req.body?.emoji;
    if (!Object.hasOwn(emptyReactions(), emoji)) return reject(res, 'Choose a supported reaction.');
    commit(replace(state, checkin, { ...checkin, reactions: { ...checkin.reactions, [emoji]: checkin.reactions[emoji] + 1 } }), res);
  }));
  app.delete('/api/checkins/:id', edit((_req, res, state, checkin, authorId) => {
    if (checkin.authorId !== authorId) return reject(res, 'Only the author can delete this check-in.', 403);
    commit({ ...state, checkins: state.checkins.filter((item) => item !== checkin) }, res);
  }));

}

export function mountUploads(app, uploads, canRead) {
  app.use('/uploads', (req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!uploadPath.test(req.path) || !canRead(`/uploads${req.path}`, res.locals.actor) ||
      !lstatSync(join(uploads, basename(req.path)), { throwIfNoEntry: false })?.isFile()) return res.sendStatus(404);
    next();
  }, express.static(uploads, {
    cacheControl: false,
    index: false,
    setHeaders(res) {
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Content-Security-Policy', 'sandbox');
    },
  }));
}
