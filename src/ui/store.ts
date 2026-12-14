import { useCallback, useEffect, useMemo, useState } from 'react';
import { apply, GameError, replay, type Action, type GameState, type PlayerSetup } from '../engine/engine';

const KEY = 'monopoly-banker-v1';

export interface SavedGame {
  setup: PlayerSetup[];
  actions: Action[];
}

function load(): SavedGame | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const saved = JSON.parse(raw) as SavedGame;
    replay(saved.setup, saved.actions); // validate
    return saved;
  } catch {
    return null;
  }
}

/** The whole game is the setup plus a log of actions; state is a replay, so undo is just dropping the last action. */
export function useGame() {
  const [saved, setSaved] = useState<SavedGame | null>(load);

  useEffect(() => {
    try {
      if (saved) localStorage.setItem(KEY, JSON.stringify(saved));
      else localStorage.removeItem(KEY);
    } catch {
      /* storage unavailable: play on without saving */
    }
  }, [saved]);

  const state: GameState | null = useMemo(() => (saved ? replay(saved.setup, saved.actions) : null), [saved]);

  const start = useCallback((setup: PlayerSetup[]) => setSaved({ setup, actions: [] }), []);
  const reset = useCallback(() => setSaved(null), []);

  /** Returns an error message, or null when the action was applied. */
  const dispatch = useCallback(
    (action: Action): string | null => {
      if (!saved || !state) return 'No game in progress.';
      try {
        apply(state, action);
      } catch (e) {
        if (e instanceof GameError) return e.message;
        throw e;
      }
      setSaved({ ...saved, actions: [...saved.actions, action] });
      return null;
    },
    [saved, state],
  );

  const undo = useCallback(() => {
    if (saved && saved.actions.length) setSaved({ ...saved, actions: saved.actions.slice(0, -1) });
  }, [saved]);

  return { state, actionCount: saved?.actions.length ?? 0, start, reset, dispatch, undo };
}
