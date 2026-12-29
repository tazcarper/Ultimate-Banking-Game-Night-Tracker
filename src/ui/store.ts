import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { apply, GameError, jailBlock, replay, type Action, type GameState, type PlayerSetup } from '../engine/engine';
import { Cloud, cloudState } from './cloud';
import { tokenColor } from './common';
import { Local, type LocalGame } from './local';
import { adopted, reconcile } from './sync';

/** 'device' = saved here only (no cloud on this host), 'saving', 'saved' = in the cloud, 'offline' = will retry. */
export type SyncStatus = 'device' | 'saving' | 'saved' | 'offline';

const POLL_MS = 4000;

export const titleFromId = (id: string) => id.replace(/-/g, ' ').replace(/^./, (c) => c.toUpperCase());

const blank = (id: string): LocalGame => ({ name: titleFromId(id), setup: null, actions: [], rev: 0, updatedAt: Date.now(), syncedRev: 0 });

/**
 * One game, by id. The whole game is the setup plus a log of actions; state is a replay, so undo is
 * just dropping the last action. Every change is saved on this device at once and sent to the cloud
 * (when there is one), and other devices' changes are picked up every few seconds.
 */
export function useGame(id: string) {
  const [game, setGame] = useState<LocalGame>(() => Local.get(id) ?? blank(id));
  const [sync, setSync] = useState<SyncStatus>('device');
  const [notice, setNotice] = useState<string | null>(null);
  const ref = useRef(game);
  const busy = useRef(false);

  const store = useCallback(
    (g: LocalGame) => {
      ref.current = g;
      setGame(g);
      if (g.rev > 0) Local.put(id, g);
    },
    [id],
  );

  const statusAfterFailure = () => setSync(cloudState() === 'off' ? 'device' : 'offline');

  const push = useCallback(async () => {
    if (busy.current) return;
    busy.current = true;
    try {
      while (ref.current.rev > ref.current.syncedRev && cloudState() !== 'off') {
        const snap = ref.current;
        setSync('saving');
        const r = await Cloud.put(id, snap, snap.syncedRev);
        if (r === 'ok') {
          store({ ...ref.current, syncedRev: snap.rev });
          setSync('saved');
        } else if (r === 'error') {
          statusAfterFailure();
          return;
        } else {
          if (r.clash) store(adopted(r.clash));
          setNotice('This game was changed on another device, so it now shows the latest version.');
          setSync('saved');
          return;
        }
      }
      if (cloudState() === 'off') setSync('device');
    } finally {
      busy.current = false;
    }
  }, [id, store]);

  // Catch up with the cloud on open, then keep checking for other devices' moves.
  useEffect(() => {
    let alive = true;
    const pull = async (first: boolean) => {
      if (busy.current || (!first && document.visibilityState !== 'visible')) return;
      if (!first && ref.current.rev > ref.current.syncedRev) return void push();
      const cloud = await Cloud.get(id);
      if (!alive || busy.current) return;
      if (cloud === undefined) return statusAfterFailure();
      const local = ref.current.rev > 0 ? ref.current : null;
      const plan = reconcile(local, cloud);
      if (plan.kind === 'push') void push();
      else {
        if (plan.kind === 'adopt') {
          store(adopted(plan.game));
          if (plan.lost) setNotice('This game was changed on another device, so it now shows the latest version.');
        }
        setSync('saved');
      }
    };
    void pull(true);
    const t = window.setInterval(() => {
      if (cloudState() === 'on') void pull(false);
      else if (cloudState() === 'unknown' || ref.current.rev > ref.current.syncedRev) void pull(true);
    }, POLL_MS);
    return () => {
      alive = false;
      window.clearInterval(t);
    };
  }, [id, push, store]);

  const commit = useCallback(
    (patch: Partial<LocalGame>) => {
      const cur = ref.current;
      store({ ...cur, ...patch, rev: Math.max(cur.rev, cur.syncedRev) + 1, updatedAt: Date.now() });
      void push();
    },
    [push, store],
  );

  const state: GameState | null = useMemo(() => {
    if (!game.setup) return null;
    try {
      return replay(
        game.setup.map((p) => ({ ...p, color: tokenColor(p.token) })),
        game.actions,
      );
    } catch {
      return null;
    }
  }, [game]);

  const start = useCallback((setup: PlayerSetup[]) => commit({ setup, actions: [] }), [commit]);
  const reset = useCallback(() => commit({ setup: null, actions: [] }), [commit]);

  /** Returns an error message, or null when the action was applied. */
  const dispatch = useCallback(
    (action: Action): string | null => {
      if (!state) return 'No game in progress.';
      const jailed = jailBlock(state, action);
      if (jailed) return jailed;
      try {
        apply(state, action);
      } catch (e) {
        if (e instanceof GameError) return e.message;
        throw e;
      }
      commit({ actions: [...ref.current.actions, action] });
      return null;
    },
    [state, commit],
  );

  const undo = useCallback(() => {
    if (ref.current.actions.length) commit({ actions: ref.current.actions.slice(0, -1) });
  }, [commit]);

  const setName = useCallback((name: string) => commit({ name }), [commit]);

  return {
    name: game.name,
    state,
    actionCount: game.actions.length,
    start,
    reset,
    dispatch,
    undo,
    setName,
    sync,
    notice,
    clearNotice: () => setNotice(null),
  };
}
