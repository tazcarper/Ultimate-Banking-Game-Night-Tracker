import type { GameMeta, GameRecord } from './cloud';

// Every game is also kept on the device, so it works offline and loads instantly.
const GAME = (id: string) => `banker-game:${id}`;
const INDEX = 'banker-games';
const LEGACY = 'monopoly-banker-v1';

/** What this device last saved, plus the cloud revision it was in step with. */
export interface LocalGame extends GameRecord {
  syncedRev: number;
}

const read = <T>(key: string): T | null => {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
};
const write = (key: string, value: unknown) => {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* storage full or unavailable: play on */
  }
};

export const Local = {
  get: (id: string) => read<LocalGame>(GAME(id)),
  put(id: string, g: LocalGame) {
    write(GAME(id), g);
    const index = (read<GameMeta[]>(INDEX) ?? []).filter((m) => m.id !== id);
    index.unshift({
      id,
      name: g.name,
      updatedAt: g.updatedAt,
      rev: g.rev,
      actions: g.actions.length,
      players: (g.setup ?? []).map((p) => ({ name: p.name, token: p.token, color: p.color })),
    });
    write(INDEX, index.slice(0, 100));
  },
  remove(id: string) {
    try {
      localStorage.removeItem(GAME(id));
    } catch {
      /* ignore */
    }
    write(INDEX, (read<GameMeta[]>(INDEX) ?? []).filter((m) => m.id !== id));
  },
  list: () => read<GameMeta[]>(INDEX) ?? [],
  /** A game saved by the single-game version becomes "My game". */
  migrate() {
    const old = read<{ setup: GameRecord['setup']; actions: GameRecord['actions'] }>(LEGACY);
    if (!old) return;
    if (!Local.get('my-game')) Local.put('my-game', { name: 'My game', setup: old.setup, actions: old.actions, rev: 1, updatedAt: Date.now(), syncedRev: 0 });
    try {
      localStorage.removeItem(LEGACY);
    } catch {
      /* ignore */
    }
  },
};
