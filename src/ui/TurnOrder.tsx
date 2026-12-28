import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import type { PlayerSetup } from '../engine/engine';
import { START_CASH } from '../data/game';
import { play } from './sound';
import { TokenSprite } from './TokenSprite';
import { drawFirst, startingWith, swapSeats } from './turnOrder';

const SPIN_MS = 3800;
const SEAT_RADIUS = 34; // % of the table's box

type Props = { players: PlayerSetup[]; onStart: (p: PlayerSetup[]) => void; onBack: () => void };

/**
 * After the pieces are picked: everyone sits round a table, an arrow spins to pick who starts, and
 * play runs clockwise from there. Dragging players to where they really sit sets the turn order.
 */
export function TurnOrder({ players, onStart, onBack }: Props) {
  const n = players.length;
  const [seats, setSeats] = useState(players); // clockwise from the top
  const [first, setFirst] = useState<PlayerSetup | null>(null);
  const [rolled, setRolled] = useState(false);
  const [spinning, setSpinning] = useState(false);
  const [angle, setAngle] = useState(0);
  const [near, setNear] = useState(-1);
  const [drag, setDrag] = useState<{ p: PlayerSetup; id: number; x0: number; y0: number; dx: number; dy: number; over: number } | null>(null);
  const table = useRef<HTMLDivElement>(null);
  const raf = useRef(0);
  const land = useRef(() => {});
  useEffect(() => () => cancelAnimationFrame(raf.current), []);
  // Fetch the 3D board now, so its entrance starts without a wait.
  useEffect(() => void import('./three/scene').catch(() => {}), []);

  const step = 360 / n;
  const pos = (i: number) => {
    const a = ((i * step - 90) * Math.PI) / 180;
    return { x: 50 + SEAT_RADIUS * Math.cos(a), y: 50 + SEAT_RADIUS * Math.sin(a) };
  };
  const pointAt = (i: number) => setAngle((a) => a + ((((i * step - a) % 360) + 540) % 360) - 180);

  const spin = () => {
    const winner = drawFirst(n, first ? seats.indexOf(first) : null);
    const from = angle % 360;
    const to = 360 * 5 + winner * step;
    const t0 = performance.now();
    let last = -1;
    setSpinning(true);
    setFirst(null);
    land.current = () => {
      cancelAnimationFrame(raf.current);
      setAngle(to);
      setNear(-1);
      setSpinning(false);
      setRolled(true);
      setFirst(seats[winner]);
      play('fanfare');
    };
    const tick = (t: number) => {
      const k = Math.min(1, (t - t0) / SPIN_MS);
      const a = from + (to - from) * (1 - Math.pow(1 - k, 3.4));
      const s = Math.round((((a % 360) + 360) % 360) / step) % n;
      if (s !== last) {
        play('tick');
        last = s;
        setNear(s);
      }
      setAngle(a);
      if (k < 1) raf.current = requestAnimationFrame(tick);
      else land.current();
    };
    raf.current = requestAnimationFrame(tick);
  };

  const swap = (a: number, b: number) => {
    const next = swapSeats(seats, a, b);
    play('pop');
    setSeats(next);
    if (first) pointAt(next.indexOf(first)); // the arrow stays with whoever goes first
  };
  const makeFirst = (p: PlayerSetup) => {
    play('pick');
    setRolled(false);
    setFirst(p);
    pointAt(seats.indexOf(p));
  };
  const down = (e: PointerEvent<HTMLButtonElement>, p: PlayerSetup) => {
    if (spinning || drag || e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    setDrag({ p, id: e.pointerId, x0: e.clientX, y0: e.clientY, dx: 0, dy: 0, over: -1 });
  };
  const moved = (d: { dx: number; dy: number }) => Math.hypot(d.dx, d.dy) > 8;
  const onMove = (e: PointerEvent) => {
    if (!drag || drag.id !== e.pointerId) return;
    const r = table.current!.getBoundingClientRect();
    const x = ((e.clientX - r.left) / r.width) * 100;
    const y = ((e.clientY - r.top) / r.height) * 100;
    let over = -1;
    let best = 24;
    seats.forEach((_, i) => {
      const d = Math.hypot(pos(i).x - x, pos(i).y - y);
      if (d < best) [best, over] = [d, i];
    });
    setDrag({ ...drag, dx: e.clientX - drag.x0, dy: e.clientY - drag.y0, over });
  };
  const up = (e: PointerEvent) => {
    if (!drag || drag.id !== e.pointerId) return;
    setDrag(null);
    if (!moved(drag)) return makeFirst(drag.p);
    const from = seats.indexOf(drag.p);
    if (drag.over < 0 || drag.over === from) return;
    swap(from, drag.over);
  };
  // Keyboard: Enter starts with a player, the arrow keys move them round the table.
  const onKey = (e: KeyboardEvent, p: PlayerSetup) => {
    const by = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
    if (!by || spinning) return;
    e.preventDefault();
    const from = seats.indexOf(p);
    swap(from, (from + by + n) % n);
  };

  const order = first ? startingWith(seats, first) : seats;
  return (
    <div className="setup turn-setup">
      <div className="setup-hero">
        <button className="btn ghost small setup-back" onClick={onBack}>
          ← Change pieces
        </button>
        <h1 aria-live="polite">{first ? `${first.name} goes first!` : 'Who goes first?'}</h1>
        <p>
          {spinning
            ? 'Round and round it goes…'
            : first
              ? 'Play runs clockwise. Drag to match your seats. Tap a player to start with them.'
              : 'Drag to match your seats, then spin. Or tap a player to start with them.'}
        </p>
      </div>
      <div className="seating" ref={table}>
        <div className="seat-top" />
        <svg className={`seat-arc ${first ? 'on' : ''}`} viewBox="0 0 100 100" aria-hidden>
          {Array.from({ length: n }, (_, i) => {
            const at = (d: number) => {
              const a = ((i * step - 90 + d) * Math.PI) / 180;
              return `${50 + SEAT_RADIUS * Math.cos(a)} ${50 + SEAT_RADIUS * Math.sin(a)}`;
            };
            const end = step / 2 + 6;
            const a = i * step - 90 + end;
            const [x, y] = at(end).split(' ');
            return (
              <g key={i}>
                <path d={`M${at(step / 2 - 6)} A${SEAT_RADIUS} ${SEAT_RADIUS} 0 0 1 ${at(end)}`} />
                <path d="M-2.6 -2.4 L0.6 0 L-2.6 2.4" transform={`translate(${x} ${y}) rotate(${a + 90})`} />
              </g>
            );
          })}
        </svg>
        <svg className="seat-arrow" viewBox="-20 -50 40 100" style={{ transform: `rotate(${angle}deg)`, transition: spinning ? 'none' : undefined }} aria-hidden>
          <path d="M0 -46 L15 -20 L5.5 -23 L4 34 Q0 40 -4 34 L-5.5 -23 L-15 -20 Z" />
          <circle r="7" />
        </svg>
        {players.map((p) => {
          const i = seats.indexOf(p);
          const held = drag?.p === p && moved(drag);
          const { x, y } = pos(i);
          const place = order.indexOf(p) + 1;
          return (
            <button
              key={p.token}
              className={`seat ${i === near || p === first ? 'lit' : ''} ${held ? 'held' : ''} ${drag && moved(drag) && drag.over === i && !held ? 'over' : ''}`}
              style={{ ['--pc' as string]: p.color, left: `${x}%`, top: `${y}%`, translate: held ? `${drag!.dx}px ${drag!.dy}px` : undefined }}
              onPointerDown={(e) => down(e, p)}
              onPointerMove={onMove}
              onPointerUp={up}
              onPointerCancel={() => setDrag(null)}
              onKeyDown={(e) => onKey(e, p)}
              onClick={(e) => e.detail === 0 && !spinning && makeFirst(p)}
              aria-label={`${p.name}${first ? `, plays number ${place}` : ''}. Tap to go first, arrow keys to move seat.`}
            >
              <TokenSprite token={p.token} />
              <span className="seat-name">{p.name}</span>
              {first && <b className="seat-num" key={place}>{place}</b>}
              {rolled && p === first && (
                <span className="burst" aria-hidden>
                  {Array.from({ length: 10 }, (_, k) => (
                    <i key={k} style={{ ['--k' as string]: k }} />
                  ))}
                </span>
              )}
            </button>
          );
        })}
      </div>
      <div className="turn-actions">
        {spinning ? (
          <button className="btn secondary big" onClick={() => land.current()}>
            Skip
          </button>
        ) : first ? (
          <>
            <button
              className="btn primary big"
              onClick={() => {
                play('kaching');
                onStart(order);
              }}
            >
              Start game · M{START_CASH.toLocaleString()} each
            </button>
            <button className="btn secondary big reroll" onClick={spin}>
              <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden>
                <rect x="3" y="3" width="18" height="18" rx="4.5" fill="none" stroke="currentColor" strokeWidth="2" />
                {[8, 12, 16].map((c) => (
                  <circle key={c} cx={c} cy={c} r="1.7" fill="currentColor" />
                ))}
              </svg>
              Reroll
            </button>
          </>
        ) : (
          <button className="btn primary big" onClick={spin}>
            Spin for first player
          </button>
        )}
      </div>
    </div>
  );
}
