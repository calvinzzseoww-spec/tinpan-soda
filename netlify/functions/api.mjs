// Netlify runs this for every /api/* request; the shop logic is shared with the local server in api.js.
import { getStore } from '@netlify/blobs';
import api from '../../api.js';

// shortcut: whole database in one blob, read-modify-write per request; two writes at the same instant can lose one. Fine for a demo, use a real database before real traffic.
const blobs = () => getStore({ name: 'tinpan', consistency: 'strong' }); // strong: an order can be looked up the moment it is placed
const store = {
  load: async () => api.blankDb((await blobs().get('db', { type: 'json' })) || {}),
  save: async (db) => { await blobs().setJSON('db', db); },
};

export default async (req) => {
  const route = new URL(req.url).pathname;
  try {
    const body = req.method === 'POST' ? await req.json().catch(() => { throw new Error('Invalid JSON.'); }) : {};
    if (JSON.stringify(body).length > 1e5) throw new Error('Request too large.');
    const { status, body: out } = await api.handle(req.method, route, body, store);
    return Response.json(out, { status, headers: { 'Cache-Control': 'no-store' } });
  } catch (e) {
    return Response.json({ error: e.message }, { status: 400, headers: { 'Cache-Control': 'no-store' } });
  }
};

export const config = { path: '/api/*' };
