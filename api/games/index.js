import { configured, json, listGames } from '../_lib/store.js';

/** GET /api/games: the most recently played games. */
export async function GET() {
  if (!configured()) return json(503, { error: 'not-configured' });
  try {
    return json(200, { games: await listGames() });
  } catch (e) {
    return json(502, { error: String(e.message ?? e) });
  }
}
