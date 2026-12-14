import type { GameRecord } from './cloud';
import type { LocalGame } from './local';

export type Plan =
  | { kind: 'keep' } // nothing to do
  | { kind: 'push' } // send our newer copy up
  | { kind: 'adopt'; game: GameRecord; lost: boolean }; // take the cloud copy (lost = our unsent changes are dropped)

/**
 * Decide how this device's copy and the cloud's copy come together.
 * `cloud` is undefined when the cloud couldn't be reached, null when it has no copy.
 */
export function reconcile(local: LocalGame | null, cloud: GameRecord | null | undefined): Plan {
  if (cloud === undefined) return { kind: 'keep' };
  if (cloud === null) return local && local.rev > 0 ? { kind: 'push' } : { kind: 'keep' };
  if (!local) return { kind: 'adopt', game: cloud, lost: false };
  if (local.syncedRev === cloud.rev) return local.rev > cloud.rev ? { kind: 'push' } : { kind: 'keep' };
  // Someone else saved since we last synced. Without our own unsent changes, just catch up;
  // otherwise the cloud copy wins so every device agrees.
  const unsent = local.rev > local.syncedRev;
  return { kind: 'adopt', game: cloud, lost: unsent };
}

export const adopted = (g: GameRecord): LocalGame => ({ ...g, syncedRev: g.rev });
