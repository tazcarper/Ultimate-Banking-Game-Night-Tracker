import { useState } from 'react';
import type { PlayerSetup } from '../engine/engine';
import { PLAYER_COLORS, TOKENS } from './common';
import { play } from './sound';
import { START_CASH } from '../data/game';
import { ShareSheet } from './Share';
import { TokenSprite } from './TokenSprite';

export function Setup({ id, name, onStart, onBack }: { id: string; name: string; onStart: (p: PlayerSetup[]) => void; onBack: () => void }) {
  const [sharing, setSharing] = useState(false);
  // Selected tokens in turn order.
  const [order, setOrder] = useState<string[]>([]);
  const [names, setNames] = useState<Record<string, string>>({});

  const toggle = (id: string) => {
    play(order.includes(id) ? 'tap' : 'pick');
    setOrder((o) => (o.includes(id) ? o.filter((x) => x !== id) : [...o, id]));
  };

  const start = () => {
    play('kaching');
    onStart(
      order.map((id, i) => {
        const t = TOKENS.find((x) => x.id === id)!;
        return { token: id, name: names[id]?.trim() || t.name, color: PLAYER_COLORS[TOKENS.indexOf(t)] ?? PLAYER_COLORS[i] };
      }),
    );
  };

  return (
    <div className="setup">
      <div className="setup-hero">
        <button className="btn ghost small setup-back" onClick={onBack}>
          ← All games
        </button>
        <div className="logo-badge">M</div>
        <h1>{name}</h1>
        <p>Pick 2 to 4 tokens in the order you'll play.</p>
        <button className="btn ghost small setup-code" onClick={() => setSharing(true)}>
          Game code: <code>{id}</code> · Share
        </button>
        {sharing && <ShareSheet id={id} name={name} onClose={() => setSharing(false)} />}
      </div>
      <div className="token-grid">
        {TOKENS.map((t, i) => {
          const pos = order.indexOf(t.id);
          const on = pos >= 0;
          return (
            <div key={t.id} className={`token-card ${on ? 'on' : ''}`} style={{ ['--pc' as string]: PLAYER_COLORS[i] }}>
              <button className="token-pick" onClick={() => toggle(t.id)} aria-pressed={on}>
                <span className="token-icon" key={on ? 'on' : 'off'}>
                  <TokenSprite token={t.id} />
                </span>
                {on && (
                  <span className="burst" aria-hidden>
                    {Array.from({ length: 10 }, (_, k) => (
                      <i key={k} style={{ ['--k' as string]: k }} />
                    ))}
                  </span>
                )}
                <span className="token-name">{t.name}</span>
                {on && <span className="token-order">{pos + 1}</span>}
              </button>
              {on && (
                <input
                  className="token-input"
                  placeholder="Player name (optional)"
                  value={names[t.id] ?? ''}
                  onChange={(e) => setNames({ ...names, [t.id]: e.target.value })}
                  maxLength={14}
                />
              )}
            </div>
          );
        })}
      </div>
      <button className="btn primary big" disabled={order.length < 2} onClick={start}>
        {order.length < 2 ? 'Pick at least 2 tokens' : `Start game · M${START_CASH.toLocaleString()} each`}
      </button>
    </div>
  );
}
