import type { Action, PlayerSetup } from '../engine/engine';

/** One saved game: its setup (null until players are picked) and its action log. `rev` goes up on every change. */
export interface GameRecord {
  name: string;
  setup: PlayerSetup[] | null;
  actions: Action[];
  rev: number;
  updatedAt: number;
}

export interface GameMeta {
  id: string;
  name: string;
  updatedAt: number;
  rev: number;
  actions: number;
  players: { name: string; token: string; color: string }[];
}

/** 'off' = no cloud on this host (local dev, the single-file preview, or not set up yet). */
export type CloudState = 'unknown' | 'on' | 'off';

let cloud: CloudState = 'unknown';
export const cloudState = () => cloud;

const api = async (path: string, init?: RequestInit): Promise<{ status: number; body: any }> => {
  const res = await fetch(`/api/games${path}`, { ...init, headers: { 'Content-Type': 'application/json' } });
  const type = res.headers.get('content-type') ?? '';
  if (!type.includes('application/json')) {
    cloud = 'off'; // no API here (e.g. a static host or the dev server)
    return { status: 0, body: null };
  }
  const body = await res.json();
  if (res.status === 503) cloud = 'off';
  else cloud = 'on';
  return { status: res.status, body };
};

const safe = async <T>(fn: () => Promise<T>, fallback: T): Promise<T> => {
  try {
    return await fn();
  } catch {
    return fallback;
  }
};

export const Cloud = {
  list: () => safe(async () => {
    const r = await api('');
    return r.status === 200 ? (r.body.games as GameMeta[]) : null;
  }, null),

  /** The cloud copy, null if there is none, or undefined when the cloud can't be reached. */
  get: (id: string) => safe(async () => {
    if (cloud === 'off') return undefined;
    const r = await api(`/${encodeURIComponent(id)}`);
    if (r.status === 200) return r.body.game as GameRecord;
    if (r.status === 404) return null;
    return undefined;
  }, undefined as GameRecord | null | undefined),

  /** Saves if the cloud is still at baseRev. Returns 'ok', the newer cloud copy on a clash, or 'error'. */
  put: (id: string, game: GameRecord, baseRev: number) => safe(async () => {
    if (cloud === 'off') return 'error' as const;
    const r = await api(`/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify({ name: game.name, setup: game.setup, actions: game.actions, rev: game.rev, baseRev }),
    });
    if (r.status === 200) return 'ok' as const;
    if (r.status === 409) return { clash: r.body.game as GameRecord | null };
    return 'error' as const;
  }, 'error' as const),

  remove: (id: string) => safe(async () => {
    if (cloud !== 'off') await api(`/${encodeURIComponent(id)}`, { method: 'DELETE' });
  }, undefined),
};

/** "Friday Night!" → "friday-night". Matches the server's id rule. */
export function slugify(name: string): string {
  return name
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
    .replace(/-+$/g, '');
}
