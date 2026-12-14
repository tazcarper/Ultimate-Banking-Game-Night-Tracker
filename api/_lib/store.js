// Cloud saves for games, kept in Upstash Redis (added to the Vercel project from the
// Vercel Marketplace, which sets KV_REST_API_URL and KV_REST_API_TOKEN).
// Talks to Upstash's REST API with fetch, so there are no extra dependencies.

const MAX_BYTES = 600_000;
/** Games not played for 90 days are cleared out. */
const KEEP_SECONDS = 90 * 24 * 3600;
export const ID_RE = /^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?$/;

const env = () => ({
  url: process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL,
  token: process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN,
});

export const configured = () => {
  const { url, token } = env();
  return Boolean(url && token);
};

async function redis(path, body) {
  const { url, token } = env();
  const res = await fetch(url.replace(/\/$/, '') + path, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`Redis ${res.status}`);
  return res.json();
}
const cmd = async (...args) => (await redis('', args)).result;

// Games are only ever looked up by their code; there is deliberately no way to list them.
const k = (id) => ({ game: `game:${id}`, rev: `rev:${id}` });

/** Write the game only if nobody else has saved since `baseRev` (0 = expect it not to exist). */
const SAVE_IF = `
local cur = redis.call('GET', KEYS[2])
if cur and tonumber(cur) ~= tonumber(ARGV[2]) then return redis.call('GET', KEYS[1]) end
if (not cur) and tonumber(ARGV[2]) ~= 0 then return redis.call('GET', KEYS[1]) or '' end
redis.call('SET', KEYS[1], ARGV[1], 'EX', ARGV[4])
redis.call('SET', KEYS[2], ARGV[3], 'EX', ARGV[4])
return 'OK'`;

export const json = (status, body) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });

function validGame(g) {
  return (
    g &&
    typeof g === 'object' &&
    typeof g.name === 'string' &&
    g.name.length <= 60 &&
    (g.setup === null || (Array.isArray(g.setup) && g.setup.length <= 4)) &&
    Array.isArray(g.actions) &&
    Number.isInteger(g.rev) &&
    g.rev > 0 &&
    Number.isInteger(g.baseRev) &&
    g.baseRev >= 0
  );
}

export async function getGame(id) {
  const raw = await cmd('GET', k(id).game);
  return raw ? JSON.parse(raw) : null;
}

/** Returns { ok: true, game } or { ok: false, current } when someone else saved first. */
export async function saveGame(id, body) {
  const { baseRev, ...rest } = body;
  const game = { name: rest.name, setup: rest.setup, actions: rest.actions, rev: rest.rev, updatedAt: Date.now() };
  const raw = JSON.stringify(game);
  if (raw.length > MAX_BYTES) throw Object.assign(new Error('Game too large'), { status: 413 });
  const keys = k(id);
  const out = await cmd(
    'EVAL',
    SAVE_IF,
    '2',
    keys.game,
    keys.rev,
    raw,
    String(baseRev),
    String(game.rev),
    String(KEEP_SECONDS),
  );
  if (out === 'OK') return { ok: true, game };
  return { ok: false, current: out ? JSON.parse(out) : null };
}

export async function deleteGame(id) {
  const keys = k(id);
  await cmd('DEL', keys.game, keys.rev);
}

export async function readBody(request) {
  const text = await request.text();
  if (text.length > MAX_BYTES) throw Object.assign(new Error('Game too large'), { status: 413 });
  return JSON.parse(text);
}

export { validGame };
