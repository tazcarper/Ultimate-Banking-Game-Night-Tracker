import type { SyncStatus } from './store';

const LABEL: Record<SyncStatus, string> = {
  device: 'Saved on this device',
  saving: 'Saving…',
  saved: 'Saved to the cloud',
  offline: 'Offline: saved on this device, will upload later',
};

/** A small cloud/device marker next to the game's name. */
export function SyncDot({ sync }: { sync: SyncStatus }) {
  return (
    <span className={`sync-dot ${sync}`} title={LABEL[sync]} aria-label={LABEL[sync]} role="img">
      {sync === 'device' ? '📱' : '☁'}
    </span>
  );
}
