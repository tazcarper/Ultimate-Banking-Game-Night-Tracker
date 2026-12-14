import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeUpstash } from './fakeUpstash.js';
import * as item from '../api/games/[id].js';
import * as list from '../api/games/index.js';

const req = (path, method = 'GET', body) =>
  new Request('https://x.test' + path, { method, body: body ? JSON.stringify(body) : undefined });
const game = (rev, baseRev, extra = {}) => ({ name: 'Friday night', setup: null, actions: [], rev, baseRev, ...extra });

describe('games API', () => {
  beforeEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('says when cloud saves are not set up', async () => {
    vi.stubEnv('KV_REST_API_URL', '');
    vi.stubEnv('KV_REST_API_TOKEN', '');
    const r = await list.GET(req('/api/games'));
    expect(r.status).toBe(503);
  });

  describe('with Upstash', () => {
    beforeEach(() => {
      vi.stubEnv('KV_REST_API_URL', 'https://fake.upstash.io');
      vi.stubEnv('KV_REST_API_TOKEN', 't');
      vi.stubGlobal('fetch', fakeUpstash().fetch);
    });

    it('creates, reads, lists and deletes a game', async () => {
      expect((await item.GET(req('/api/games/friday-night'))).status).toBe(404);
      const put = await item.PUT(req('/api/games/friday-night', 'PUT', game(1, 0)));
      expect(put.status).toBe(200);
      const got = await (await item.GET(req('/api/games/friday-night'))).json();
      expect(got.game).toMatchObject({ name: 'Friday night', rev: 1 });
      const all = await (await list.GET(req('/api/games'))).json();
      expect(all.games.map((g) => g.id)).toEqual(['friday-night']);
      expect((await item.DELETE(req('/api/games/friday-night', 'DELETE'))).status).toBe(200);
      expect((await item.GET(req('/api/games/friday-night'))).status).toBe(404);
    });

    it('refuses a save based on an old revision and returns the newer game', async () => {
      await item.PUT(req('/api/games/g', 'PUT', game(1, 0)));
      await item.PUT(req('/api/games/g', 'PUT', game(2, 1, { name: 'A' })));
      const clash = await item.PUT(req('/api/games/g', 'PUT', game(2, 1, { name: 'B' })));
      expect(clash.status).toBe(409);
      expect((await clash.json()).game.name).toBe('A');
      // Creating over an existing game is also a clash.
      expect((await item.PUT(req('/api/games/g', 'PUT', game(1, 0)))).status).toBe(409);
    });

    it('rejects bad ids and bad bodies', async () => {
      expect((await item.GET(req('/api/games/Bad%20Id'))).status).toBe(400);
      expect((await item.PUT(req('/api/games/ok', 'PUT', { name: 3 }))).status).toBe(400);
    });
  });
});
