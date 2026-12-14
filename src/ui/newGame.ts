import { newCode } from './codes';
import { Local } from './local';
import { navigate } from './router';

export const defaultName = () =>
  `${new Date().toLocaleDateString(undefined, { weekday: 'long' })} night, ${new Date().toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}`;

/** Make a fresh game with a new code and go to it. The name is optional. */
export function startNewGame(name?: string) {
  const id = newCode();
  Local.put(id, { name: (name?.trim() || defaultName()).slice(0, 60), setup: null, actions: [], rev: 1, updatedAt: Date.now(), syncedRev: 0 });
  navigate(`/game/${id}`);
}
