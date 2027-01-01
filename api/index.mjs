import express from 'express';
import { createPersistentApp } from '../server/index.mjs';
import { unavailable } from '../server/storage.mjs';

export const config = { api: { bodyParser: false } };

export function createHandler() {
  const handler = express();
  handler.disable('x-powered-by');
  let ready;
  handler.use(async (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname === '/api/index') {
      const path = url.searchParams.get('__goalrats_route');
      if (!path || !/^\/(?:api|uploads)(?:\/|$)/.test(path) || /[?#]/.test(path)) return res.sendStatus(404);
      url.searchParams.delete('__goalrats_route');
      req.url = path + url.search;
    }
    ready ??= createPersistentApp({ requirePersistentStorage: process.env.VERCEL === '1' }).catch((error) => {
      ready = undefined;
      throw error;
    });
    let app;
    try { app = await ready; }
    catch (error) {
      console.error('[storage] GoalRats initialization failed:', error.code ?? error.name);
      return unavailable(req, res);
    }
    app(req, res);
  });
  return handler;
}

export default createHandler();
