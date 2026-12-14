import { useLayoutEffect, useRef, useState } from 'react';
import { BOARD, COLOR_HEX, DEED_BY_ID, DEED_SPACE, JAIL_SPACE } from '../data/game';
import type { GameState } from '../engine/engine';
import { TokenSprite, restFacing } from './TokenSprite';
import { play } from './sound';

/**
 * Direction tokens travel along the board map. 1 follows board order
 * (GO → Mediterranean → Jail → Free Parking), the same way pieces move on the real board.
 */
export const MOVE_DIRECTION: 1 | -1 = 1;

const N = BOARD.length;

interface Point {
  x: number;
  y: number;
  w: number;
  h: number;
}

function centre(board: HTMLElement, space: number): Point | null {
  const el = board.querySelector<HTMLElement>(`[data-space="${space}"]`);
  if (!el) return null;
  const b = board.getBoundingClientRect();
  const r = el.getBoundingClientRect();
  return {
    x: r.left - b.left + r.width / 2,
    y: r.top - b.top + r.height / 2,
    w: r.width,
    h: r.height,
  };
}

/** Spaces visited walking from `from` to `to` in the play direction (both ends included). */
export function walkPath(from: number, to: number): number[] {
  const path = [from];
  let i = from;
  while (i !== to && path.length <= N) {
    i = (i + MOVE_DIRECTION + N) % N;
    path.push(i);
  }
  return path;
}

interface Move {
  id: number;
  player: number;
  path: number[];
  fly: boolean;
}
interface Drop {
  id: number;
  deed: number;
  level: number;
  up: boolean;
  delay: number;
}

let seq = 0;

/**
 * Board-level animations: tokens hopping space to space, houses dropping onto
 * properties with a puff of smoke. Runs only when a new action is applied
 * (not on undo or reload).
 */
/** Fractions of the fall time at which the smoke trail leaves a puff. */
const TRAIL = [0.3, 0.45, 0.58, 0.68, 0.77, 0.85, 0.92];

export function useBoardFx(state: GameState, stamp: number) {
  const prevPos = useRef(state.players.map((p) => p.position));
  const prevStamp = useRef(stamp);
  const [moves, setMoves] = useState<Move[]>([]);
  const [drops, setDrops] = useState<Drop[]>([]);

  useLayoutEffect(() => {
    const before = prevPos.current;
    prevPos.current = state.players.map((p) => p.position);
    const forward = stamp > prevStamp.current;
    prevStamp.current = stamp;
    if (!forward) return;

    const newMoves: Move[] = [];
    state.players.forEach((p, i) => {
      if (before[i] === undefined || before[i] === p.position || p.bankrupt) return;
      const toJail = p.inJail && p.position === JAIL_SPACE;
      newMoves.push({
        id: ++seq,
        player: p.id,
        path: toJail ? [before[i], p.position] : walkPath(before[i], p.position),
        fly: toJail,
      });
    });
    const moveTime = Math.max(0, ...newMoves.map((m) => moveDuration(m)));

    const newDrops: Drop[] = [];
    for (const f of state.fx) {
      if (f.kind === 'built')
        newDrops.push({
          id: ++seq,
          deed: f.deed,
          level: 1,
          up: true,
          delay: moveTime,
        });
      if (f.kind === 'level')
        newDrops.push({
          id: ++seq,
          deed: f.deed,
          level: f.to,
          up: f.to > f.from,
          delay: moveTime + newDrops.length * 90,
        });
    }
    if (newMoves.length) setMoves((m) => [...m, ...newMoves]);
    if (newDrops.length) setDrops((d) => [...d, ...newDrops]);
  }, [state, stamp]);

  const moving = new Set(moves.map((m) => m.player));
  const pendingDeeds = new Set(drops.map((d) => d.deed));
  return {
    moving,
    pendingDeeds,
    layer: (board: HTMLElement | null) => (
      <div className="board-fx" aria-hidden>
        {board &&
          moves.map((m) => <Mover key={m.id} board={board} move={m} state={state} onDone={() => setMoves((all) => all.filter((x) => x.id !== m.id))} />)}
        {board &&
          drops.map((d) => (
            <HouseDrop
              key={d.id}
              board={board}
              drop={d}
              owner={state.props[d.deed].owner}
              state={state}
              onDone={() => setDrops((all) => all.filter((x) => x.id !== d.id))}
            />
          ))}
      </div>
    ),
  };
}

function moveDuration(m: Move) {
  if (m.fly) return 650;
  const steps = m.path.length - 1;
  return steps * stepMs(steps) + 160;
}
const stepMs = (steps: number) => Math.max(45, Math.min(105, 1100 / Math.max(1, steps)));

function Mover({ board, move, state, onDone }: { board: HTMLElement; move: Move; state: GameState; onDone: () => void }) {
  const ref = useRef<HTMLSpanElement>(null);
  const p = state.players[move.player];
  useLayoutEffect(() => {
    const el = ref.current;
    const pts = move.path.map((s) => centre(board, s)).filter(Boolean) as Point[];
    if (!el || pts.length < 2) return onDone();
    const size = el.offsetWidth;
    const at = (pt: Point, lift = 0, scale = 1, rot = 0) => ({
      transform: `translate(${pt.x - size / 2}px, ${pt.y - size / 2 - lift}px) scale(${scale}) rotate(${rot}deg)`,
    });
    // Heading (deg) the sprite faces, unwrapped so corners turn the short way.
    let heading = restFacing(move.path[0]);
    const turnTo = (deg: number) => {
      const delta = ((((deg - heading) % 360) + 540) % 360) - 180;
      heading += delta;
      return heading;
    };
    const towards = (a: Point, b: Point) => Math.round((Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI / 90) * 90;
    const end = restFacing(move.path[move.path.length - 1]);
    let frames: Keyframe[];
    let duration: number;
    if (move.fly) {
      const [a, b] = [pts[0], pts[pts.length - 1]];
      const mid = { ...a, x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      const start = heading;
      const aim = turnTo(towards(a, b));
      frames = [at(a, 0, 1, start), { ...at(mid, 80, 1.6, aim), offset: 0.5 }, { ...at(b, 0, 0.9, aim), offset: 0.85 }, at(b, 0, 1, turnTo(end))];
      duration = 650;
    } else {
      const steps = pts.length - 1;
      const ms = stepMs(steps);
      frames = [at(pts[0], 0, 1, heading)];
      for (let i = 1; i < pts.length; i++) {
        const prev = pts[i - 1];
        const pt = pts[i];
        const rot = turnTo(towards(prev, pt));
        frames.push(at({ ...pt, x: (prev.x + pt.x) / 2, y: (prev.y + pt.y) / 2 }, Math.min(16, pt.h * 0.35), 1.12, rot));
        frames.push(at(pt, 0, i === pts.length - 1 ? 1 : 0.96, rot));
      }
      // Settle facing the way play continues from the landing space (turns at corners).
      frames.push(at(pts[pts.length - 1], 0, 1, turnTo(end)));
      duration = steps * ms + 120;
    }
    let step = 0;
    const ticker = move.fly ? 0 : window.setInterval(() => (++step < pts.length ? play('step') : undefined), stepMs(pts.length - 1));
    const anim = el.animate(frames, {
      duration,
      easing: 'linear',
      fill: 'forwards',
    });
    anim.onfinish = () => {
      window.clearInterval(ticker);
      el.classList.add('landed');
      window.setTimeout(onDone, 170);
    };
    return () => {
      window.clearInterval(ticker);
      anim.cancel();
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <span ref={ref} className="mover tok" style={{ ['--pc' as string]: p.color }}>
      <TokenSprite token={p.token} facing={0} />
    </span>
  );
}

function HouseDrop({ board, drop, owner, state, onDone }: { board: HTMLElement; drop: Drop; owner: number | null; state: GameState; onDone: () => void }) {
  const [pt] = useState(() => centre(board, DEED_SPACE[drop.deed]));
  useLayoutEffect(() => {
    if (!pt) return onDone();
    const land = window.setTimeout(() => play(drop.up ? 'thud' : 'down'), drop.delay + (drop.up ? 420 : 0));
    const done = window.setTimeout(onDone, drop.delay + 1500);
    return () => {
      window.clearTimeout(land);
      window.clearTimeout(done);
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  if (!pt) return null;
  const color = owner !== null ? state.players[owner].color : COLOR_HEX[DEED_BY_ID[drop.deed].color];
  const size = Math.max(22, Math.min(pt.w, pt.h) * 0.62);
  // Fall from about one and a half cells above the property, not from the top of the board.
  const fall = size * 2.8;
  return (
    <span
      className={`drop ${drop.up ? 'up' : 'down'}`}
      style={{
        left: pt.x,
        top: pt.y,
        ['--s' as string]: `${size}px`,
        ['--fall' as string]: `${fall}px`,
        ['--hc' as string]: color,
        animationDelay: `${drop.delay}ms`,
        // Keep the house and its smoke inside the board, so top-row drops don't cover the player tiles.
        clipPath: `inset(${-(pt.y - size / 2)}px -100vmax -100vmax -100vmax)`,
      }}
    >
      {drop.up && (
        <span className="trail">
          {TRAIL.map((f, i) => (
            <i
              key={i}
              style={{
                ['--y' as string]: `${-fall * (1 - f ** 2.2)}px`,
                ['--k' as string]: i % 2 ? 1 : -1,
                animationDelay: `${drop.delay + f * 420}ms`,
              }}
            />
          ))}
        </span>
      )}
      <span className="smoke">
        {Array.from({ length: 10 }, (_, i) => (
          <i
            key={i}
            style={{
              ['--dx' as string]: ((i % 5) - 2) * 0.45 * (i < 5 ? 1 : -0.8) + (i < 5 ? 0 : 0.2),
              ['--dy' as string]: -0.1 - (i % 3) * 0.22 - (i < 5 ? 0 : 0.3),
              animationDelay: `${drop.delay + (drop.up ? 400 : 250) + (i % 5) * 20}ms`,
            }}
          />
        ))}
      </span>
      <svg className="house" viewBox="0 0 40 40" style={{ animationDelay: `${drop.delay}ms` }}>
        <path d="M20 3 L37 18 L33 18 L33 37 L7 37 L7 18 L3 18 Z" fill="var(--hc)" stroke="#0b1220" strokeWidth="2.5" strokeLinejoin="round" />
        <rect x="16" y="25" width="8" height="12" fill="#0b1220" opacity="0.55" />
        <text x="20" y="22" textAnchor="middle" fontSize="11" fontWeight="900" fill="#0b1220">
          {drop.level}
        </text>
      </svg>
    </span>
  );
}
