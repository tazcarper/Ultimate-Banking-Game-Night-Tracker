// A tiny in-memory stand-in for Upstash's REST API, for tests. EVAL runs the JS twin of SAVE_IF.
export function fakeUpstash() {
  const kv = new Map();
  const z = new Map(); // sorted set 'games': member -> score
  const run = (c) => {
    const [op, ...a] = c;
    switch (op) {
      case 'GET':
        return kv.get(a[0]) ?? null;
      case 'SET':
        kv.set(a[0], a[1]);
        return 'OK';
      case 'MGET':
        return a.map((k) => kv.get(k) ?? null);
      case 'DEL':
        a.forEach((k) => kv.delete(k));
        return a.length;
      case 'ZADD':
        z.set(a[2], Number(a[1]));
        return 1;
      case 'ZREM':
        z.delete(a[1]);
        return 1;
      case 'ZRANGE':
        return [...z.entries()].sort((x, y) => y[1] - x[1]).map((e) => e[0]).slice(Number(a[1]), Number(a[2]) + 1);
      case 'EVAL': {
        const [, , k1, k2, k3, k4, raw, base, rev, meta, score, id] = a;
        const cur = kv.get(k2);
        if (cur !== undefined && Number(cur) !== Number(base)) return kv.get(k1) ?? null;
        if (cur === undefined && Number(base) !== 0) return kv.get(k1) ?? '';
        kv.set(k1, raw);
        kv.set(k2, rev);
        kv.set(k3, meta);
        if (k4 === 'games') z.set(id, Number(score));
        return 'OK';
      }
      default:
        throw new Error('fake upstash: ' + op);
    }
  };
  const fetch = async (url, init) => {
    const body = JSON.parse(init.body);
    const out = url.endsWith('/pipeline') ? body.map((c) => ({ result: run(c) })) : { result: run(body) };
    return new Response(JSON.stringify(out), { status: 200, headers: { 'Content-Type': 'application/json' } });
  };
  return { fetch, kv };
}
