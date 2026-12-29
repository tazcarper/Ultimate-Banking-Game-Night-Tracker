import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { Creditor, Fx } from '../engine/engine';
import { money } from './common';
import { bannerHeld, onAnnounce } from './groups';
import { play } from './sound';
import { paceAll, paced } from './speed';

interface Coin {
  id: number;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  delay: number;
}
interface Float {
  id: number;
  x: number;
  y: number;
  text: string;
  positive: boolean;
}

let seq = 0;

function center(target: Creditor) {
  const el = document.querySelector<HTMLElement>(`[data-fx="${target === 'bank' ? 'bank' : `player-${target}`}"]`);
  if (!el) return null;
  const r = el.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
}

/**
 * Plays the feedback for the latest action: coins flying between player tiles (or the bank),
 * floating +/− amounts, sounds, and a banner for big moments.
 */
export function FxLayer({ fx, stamp }: { fx: Fx[]; stamp: number }) {
  const [coins, setCoins] = useState<Coin[]>([]);
  const [floats, setFloats] = useState<Float[]>([]);
  const [banner, setBanner] = useState<string | null>(null);
  const last = useRef(stamp);

  useEffect(() => {
    if (stamp <= last.current) {
      last.current = stamp; // undo or reload: no effects
      return;
    }
    last.current = stamp;
    const newCoins: Coin[] = [];
    const newFloats: Float[] = [];
    let sound: Parameters<typeof play>[0] | null = null;
    for (const f of fx) {
      if (f.kind === 'transfer') {
        const a = center(f.from);
        const b = center(f.to);
        const n = Math.min(8, 3 + Math.floor(f.amount / 200));
        if (a && b) for (let i = 0; i < n; i++) newCoins.push({ id: ++seq, x0: a.x, y0: a.y, x1: b.x, y1: b.y, delay: i * 55 });
        if (f.from !== 'bank' && a) newFloats.push({ id: ++seq, x: a.x, y: a.y, text: `−${money(f.amount)}`, positive: false });
        if (f.to !== 'bank' && b) newFloats.push({ id: ++seq, x: b.x, y: b.y, text: `+${money(f.amount)}`, positive: true });
        sound ??= f.to === 'bank' ? 'kaching' : 'coin';
      } else if (f.kind === 'level') {
        sound ??= f.to > f.from ? 'up' : 'down';
      } else if (f.kind === 'fanfare' && !bannerHeld(stamp)) {
        setBanner(f.text);
        sound = 'fanfare';
      } else if (f.kind === 'jail') {
        sound = 'jail';
      } else if (f.kind === 'bankrupt') {
        sound = 'win';
      }
    }
    if (sound) play(sound);
    if (newCoins.length) {
      setCoins((c) => [...c, ...newCoins]);
      setTimeout(() => setCoins((c) => c.filter((x) => !newCoins.includes(x))), paced(1400));
    }
    if (newFloats.length) {
      setFloats((c) => [...c, ...newFloats]);
      setTimeout(() => setFloats((c) => c.filter((x) => !newFloats.includes(x))), paced(1600));
    }
  }, [fx, stamp]);

  // After a block party, with the rent bonus.
  useEffect(
    () =>
      onAnnounce((text) => {
        setBanner(text);
        play('fanfare');
      }),
    [],
  );

  const layer = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => layer.current?.querySelectorAll('.coin, .float').forEach((el) => paceAll(el)), [coins, floats]);

  useEffect(() => {
    if (!banner) return;
    const t = setTimeout(() => setBanner(null), 2600);
    return () => clearTimeout(t);
  }, [banner]);

  return (
    <div className="fx-layer" aria-hidden ref={layer}>
      {coins.map((c) => (
        <span
          key={c.id}
          className="coin"
          style={{
            left: c.x0,
            top: c.y0,
            ['--dx' as string]: `${c.x1 - c.x0}px`,
            ['--dy' as string]: `${c.y1 - c.y0}px`,
            animationDelay: `${c.delay}ms`,
          }}
        />
      ))}
      {floats.map((f) => (
        <span key={f.id} className={`float ${f.positive ? 'pos' : 'neg'}`} style={{ left: f.x, top: f.y }}>
          {f.text}
        </span>
      ))}
      {banner && (
        <div className="banner">
          <span>★</span> {banner}
          <div className="confetti small">
            {Array.from({ length: 24 }, (_, i) => (
              <i key={i} style={{ ['--i' as string]: i, ['--c' as string]: ['#f5d90a', '#E69F00', '#56B4E9', '#009E73', '#CC79A7'][i % 5] }} />
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
