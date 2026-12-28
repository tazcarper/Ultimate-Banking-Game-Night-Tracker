import { useEffect, useState } from 'react';
import type { PlayerSetup } from '../engine/engine';
import { TOKENS } from './common';
import { armIntro } from './intro';
import { play } from './sound';
import { ShareSheet } from './Share';
import { TokenSprite } from './TokenSprite';
import { TurnOrder } from './TurnOrder';
import { warmBoard } from './warm';

export function Setup({ id, name, onStart, onBack }: { id: string; name: string; onStart: (p: PlayerSetup[]) => void; onBack: () => void }) {
  const [sharing, setSharing] = useState(false);
  // Selected tokens, in the order they were tapped. That's how they're first seated round the table.
  const [order, setOrder] = useState<string[]>([]);
  const [names, setNames] = useState<Record<string, string>>({});
  // Set once everyone has a piece, which moves on to drawing who goes first.
  const [players, setPlayers] = useState<PlayerSetup[] | null>(null);

  // For anyone who came straight here: the home screen has usually started on the 3D board already.
  useEffect(warmBoard, []);

  const toggle = (id: string) => {
    play(order.includes(id) ? 'tap' : 'pick');
    setOrder((o) => (o.includes(id) ? o.filter((x) => x !== id) : [...o, id]));
  };

  const next = () => {
    play('pick');
    setPlayers(
      order.map((id) => {
        const t = TOKENS.find((x) => x.id === id)!;
        return { token: id, name: names[id]?.trim() || t.name, color: t.color };
      }),
    );
  };

  const start = (order: PlayerSetup[]) => {
    armIntro();
    onStart(order);
  };
  if (players) return <TurnOrder players={players} onStart={start} onBack={() => setPlayers(null)} />;

  return (
    <div className="setup">
      <div className="setup-hero">
        <button className="btn ghost small setup-back" onClick={onBack}>
          ← All games
        </button>
        <div className="logo-badge">M</div>
        <h1>{name}</h1>
        <p>Pick 2 to 4 tokens. Next, we'll draw who goes first.</p>
        <button className="btn ghost small setup-code" onClick={() => setSharing(true)}>
          Game code: <code>{id}</code> · Share
        </button>
        {sharing && <ShareSheet id={id} name={name} onClose={() => setSharing(false)} />}
      </div>
      <div className="token-grid">
        {TOKENS.map((t) => {
          const on = order.includes(t.id);
          return (
            <div key={t.id} className={`token-card ${on ? 'on' : ''}`} style={{ ['--pc' as string]: t.color }}>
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
                {on && <span className="token-order" aria-hidden>✓</span>}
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
      <button className="btn primary big" disabled={order.length < 2} onClick={next}>
        {order.length < 2 ? 'Pick at least 2 tokens' : 'Next: who goes first?'}
      </button>
    </div>
  );
}
