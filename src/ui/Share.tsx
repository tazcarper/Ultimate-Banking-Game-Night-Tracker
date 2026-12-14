import { useState } from 'react';
import { cloudState } from './cloud';
import { Sheet } from './common';

export const gameLink = (id: string) =>
  window.location.protocol.startsWith('http') && !window.location.hash.startsWith('#/') ? `${window.location.origin}/game/${id}` : window.location.href;

/** The game's code and link, to send to the other players. */
export function ShareSheet({ id, name, onClose }: { id: string; name: string; onClose: () => void }) {
  const [copied, setCopied] = useState(false);
  const link = gameLink(id);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };
  const share = async () => {
    try {
      await navigator.share({ title: name, text: `Join our game “${name}” on Game Night Banker. Code: ${id}`, url: link });
    } catch {
      /* cancelled */
    }
  };
  return (
    <Sheet title="Share this game" onClose={onClose}>
      <p className="muted">Other players can open the link, or tap “Join an existing game” on the home screen and type the code.</p>
      <div className="share-code">{id}</div>
      <div className="actions">
        {typeof navigator.share === 'function' && (
          <button className="btn primary" onClick={() => void share()}>
            Share link…
          </button>
        )}
        <button className="btn secondary" onClick={() => void copy()}>
          {copied ? '✓ Link copied' : 'Copy link'}
        </button>
      </div>
      {cloudState() === 'off' && <p className="home-error small">Cloud saves aren't switched on for this site yet, so other devices can't open this game.</p>}
    </Sheet>
  );
}
