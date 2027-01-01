import { AsyncLocalStorage } from 'node:async_hooks';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import pg from 'pg';

const schema = `
  CREATE TABLE IF NOT EXISTS goalrats_kv (
    key TEXT PRIMARY KEY, value JSONB NOT NULL, updated_at TIMESTAMPTZ DEFAULT NOW()
  );
  CREATE TABLE IF NOT EXISTS goalrats_uploads (
    name TEXT PRIMARY KEY, content_type TEXT NOT NULL, data BYTEA NOT NULL, created_at TIMESTAMPTZ DEFAULT NOW()
  );
`;
const writeKey = `INSERT INTO goalrats_kv (key, value) VALUES ($1, $2)
  ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`;
const writeLock = 'SELECT pg_advisory_xact_lock(719701301)';
const jsonFile = (file, key) => key === 'state' ? file : `${file}.auth`;

export function localStorage(file) {
  mkdirSync(dirname(file), { recursive: true });
  let db;
  if (file.endsWith('.sqlite')) {
    const { DatabaseSync } = process.getBuiltinModule('node:sqlite');
    if (!existsSync(file)) writeFileSync(file, '', { mode: 0o600, flag: 'a' });
    db = new DatabaseSync(file);
    db.exec('CREATE TABLE IF NOT EXISTS goalrats_kv (key TEXT PRIMARY KEY, value TEXT NOT NULL)');
  }
  const select = db?.prepare('SELECT value FROM goalrats_kv WHERE key = ?');
  const upsert = db?.prepare('INSERT INTO goalrats_kv (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value');
  const uploadsDirectory = join(dirname(file), 'uploads');
  const values = Object.fromEntries(['state', 'auth'].map((key) => {
    if (db) return [key, JSON.parse(select.get(key)?.value ?? 'null')];
    const path = jsonFile(file, key);
    return [key, existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : null];
  }));
  return {
    uploadsDirectory,
    get: (key) => values[key],
    set(key, value) {
      if (db) upsert.run(key, JSON.stringify(value));
      else {
        const path = jsonFile(file, key);
        writeFileSync(`${path}.tmp`, JSON.stringify(value, null, key === 'state' ? 2 : 0), { mode: 0o600 });
        renameSync(`${path}.tmp`, path);
      }
      values[key] = value;
    },
    addPhoto(name, _type, bytes) {
      mkdirSync(uploadsDirectory, { recursive: true });
      writeFileSync(join(uploadsDirectory, name), bytes, { flag: 'wx', mode: 0o600 });
    },
    deletePhoto(name) { rmSync(join(uploadsDirectory, name), { force: true }); },
  };
}

export function unavailable(_req, res) {
  res.removeHeader('Set-Cookie');
  res.setHeader('Cache-Control', 'no-store');
  res.status(503).json({ error: 'GoalRats storage is temporarily unavailable.' });
}

export function scopedStorage(authSecret, open) {
  const scope = new AsyncLocalStorage();
  async function middleware(req, res, next) {
    const write = !['GET', 'HEAD', 'OPTIONS'].includes(req.method);
    let transaction;
    try { transaction = await open(write); }
    catch {
      console.error('[storage] Could not load GoalRats data.');
      return unavailable(req, res);
    }
    const { values } = transaction;
    const dirty = new Set();
    const images = new Map();
    const end = res.end;
    let finished = false;

    async function finish(commit, args) {
      if (finished) return;
      finished = true;
      try { await transaction.finish(commit, dirty, images); }
      catch {
        console.error('[storage] Could not finish the GoalRats transaction.');
        if (!res.destroyed) {
          res.end = end;
          res.removeHeader('ETag');
          res.removeHeader('Content-Length');
          res.removeHeader('Content-Type');
          unavailable(req, res);
        }
        return;
      }
      if (args && !res.destroyed) end.apply(res, args);
    }
    res.once('close', () => { void finish(false); });
    if (res.destroyed) return finish(false);
    // Express prepares headers and body before end; only send them after a durable commit.
    res.end = function (...args) {
      void finish(!res.locals.storageFailed, args);
      return res;
    };
    scope.run({ transaction, values, dirty, images }, next);
  }

  return {
    authSecret,
    middleware,
    get: (key) => scope.getStore().values[key],
    set(key, value) {
      const { values, dirty } = scope.getStore();
      values[key] = value;
      dirty.add(key);
    },
    addPhoto(name, type, bytes) { scope.getStore().images.set(name, { type, bytes }); },
    deletePhoto(name) { scope.getStore().images.set(name, null); },
    getPhoto: (name) => scope.getStore().transaction.getPhoto(name),
  };
}

export async function postgresStorage(connectionString, initialize) {
  const pool = new pg.Pool({ connectionString, max: 4, connectionTimeoutMillis: 5000, allowExitOnIdle: true });
  pool.on('error', () => console.error('[storage] Idle Postgres connection failed.'));
  let authSecret;

  async function begin(write) {
    const client = await pool.connect();
    try {
      await client.query(write ? 'BEGIN' : 'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
      if (write) await client.query(writeLock);
      return client;
    } catch (error) {
      client.release(true);
      throw error;
    }
  }

  async function load(client) {
    const { rows } = await client.query('SELECT key, value FROM goalrats_kv WHERE key IN ($1, $2)', ['auth', 'state']);
    return Object.fromEntries(rows.map(({ key, value }) => [key, value]));
  }

  try {
    const client = await begin(true);
    try {
      await client.query(schema);
      const values = await load(client);
      for (const key of ['state', 'auth']) {
        const value = initialize(key, values[key]);
        if (value !== values[key]) await client.query(writeKey, [key, JSON.stringify(value)]);
        if (key === 'auth') authSecret = value.secret;
      }
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK').catch(() => {});
      throw error;
    } finally {
      client.release();
    }
  } catch (error) {
    await pool.end();
    throw error;
  }

  const storage = scopedStorage(authSecret, async (write) => {
    let client;
    let values;
    try {
      client = await begin(write);
      values = await load(client);
    } catch (error) {
      client?.release(true);
      throw error;
    }
    return {
      values,
      async finish(commit, dirty, images) {
        try {
          if (commit) {
            for (const key of dirty) await client.query(writeKey, [key, JSON.stringify(values[key])]);
            for (const [name, image] of images) {
              if (image) await client.query('INSERT INTO goalrats_uploads (name, content_type, data) VALUES ($1, $2, $3)', [name, image.type, image.bytes]);
              else await client.query('DELETE FROM goalrats_uploads WHERE name = $1', [name]);
            }
            await client.query('COMMIT');
          } else await client.query('ROLLBACK');
        } catch (error) {
          client.release(true);
          throw error;
        }
        client.release();
      },
      async getPhoto(name) {
        const { rows } = await client.query('SELECT content_type AS type, data FROM goalrats_uploads WHERE name = $1', [name]);
        return rows[0];
      },
    };
  });
  return { ...storage, close: () => pool.end() };
}
