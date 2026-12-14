import { configured, deleteGame, getGame, ID_RE, json, readBody, saveGame, validGame } from '../_lib/store.js';

const idOf = (request) => decodeURIComponent(new URL(request.url).pathname.split('/').filter(Boolean).pop() ?? '');

async function guard(request, fn) {
  if (!configured()) return json(503, { error: 'not-configured' });
  const id = idOf(request);
  if (!ID_RE.test(id)) return json(400, { error: 'bad-id' });
  try {
    return await fn(id);
  } catch (e) {
    return json(e.status ?? 502, { error: String(e.message ?? e) });
  }
}

/** GET /api/games/:id */
export const GET = (request) =>
  guard(request, async (id) => {
    const game = await getGame(id);
    return game ? json(200, { game }) : json(404, { error: 'not-found' });
  });

/** PUT /api/games/:id with { name, setup, actions, rev, baseRev }. 409 + the current game if it changed meanwhile. */
export const PUT = (request) =>
  guard(request, async (id) => {
    const body = await readBody(request);
    if (!validGame(body)) return json(400, { error: 'bad-game' });
    const r = await saveGame(id, body);
    return r.ok ? json(200, { game: r.game }) : json(409, { game: r.current });
  });

/** DELETE /api/games/:id */
export const DELETE = (request) =>
  guard(request, async (id) => {
    await deleteGame(id);
    return json(200, { ok: true });
  });
