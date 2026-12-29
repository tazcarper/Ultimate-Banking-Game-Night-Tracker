import { useLayoutEffect, useRef, useState } from 'react';
import { BOARD, COLOR_HEX, DEEDS, DEED_BY_ID, DEED_SPACE, JAIL_SPACE } from '../data/game';
import { ownedBy, standings, type GameState } from '../engine/engine';
import { TokenSprite, restFacing } from './TokenSprite';
import { takeBoard } from './warm';
import type { BoardScene, Lot, Slide, TokenInfo, View } from './three/scene';
import { announce, holdBanner, soldOut, type SoldOut } from './groups';
import { cancelIntro, introPlaying, takeIntro } from './intro';
import { play } from './sound';
import { PACE, TRAVEL, animationSpeed, onAnimationSpeed, paceAll, paced } from './speed';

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

/** Board side of a space: 0 bottom, 1 left, 2 top, 3 right; and the direction out of the board from it. */
export const sideOf = (space: number) => Math.floor(space / 9);
const OUT = [
  [0, 1],
  [-1, 0],
  [0, -1],
  [1, 0],
];
/** Share of a property tile taken by the color strip, along the inner edge (--lot in the CSS). */
const LOT = 0.44;
/** Same, for the trees on Event and Location spaces. */
const PARK = 0.16;

/** An element's box on the flat board, in px from its top-left corner, ignoring the board's tilt. */
function flat(board: HTMLElement, el: HTMLElement): Point {
  let x = 0;
  let y = 0;
  for (let e: HTMLElement | null = el; e && e !== board; e = e.offsetParent as HTMLElement | null) {
    x += e.offsetLeft;
    y += e.offsetTop;
  }
  return { x: x + el.offsetWidth / 2, y: y + el.offsetHeight / 2, w: el.offsetWidth, h: el.offsetHeight };
}

/** Where a house builds: on the tile's house-count badge, just inside the ring of tiles. */
function houseSpot(board: HTMLElement, space: number): Point | null {
  const c = centre(board, space);
  if (!c) return null;
  const [ox, oy] = OUT[sideOf(space)];
  const reach = (ox ? c.w : c.h) / 2 + Math.min(c.w, c.h) * 0.4;
  return { ...c, x: c.x - ox * reach, y: c.y - oy * reach };
}

function centre(board: HTMLElement, space: number): Point | null {
  const el = board.querySelector<HTMLElement>(`[data-space="${space}"]`);
  return el && flat(board, el);
}

/** Where tokens pass a space: down the street, outside the buildings. */
function street(board: HTMLElement, space: number): Point | null {
  const c = centre(board, space);
  if (!c) return null;
  const [ox, oy] = OUT[sideOf(space)];
  const [px, py] = space % 9 ? [0, 0] : OUT[(sideOf(space) + 3) % 4]; // corners belong to two sides
  const d = (LOT / 2) * Math.max(c.w, c.h);
  return { ...c, x: c.x + (ox + px) * d, y: c.y + (oy + py) * d };
}

/** The color strip of every property, for its neighborhood to stand on. */
function lots(board: HTMLElement): Lot[] {
  return BOARD.flatMap((space, i) => {
    const c = i % 9 ? centre(board, i) : null;
    if (!c) return [];
    const deed = space.kind === 'property' ? space.deed : null;
    const strip = deed === null ? PARK : LOT;
    const side = sideOf(i);
    const [ox, oy] = OUT[side];
    const [along, deep] = ox ? [c.h, c.w] : [c.w, c.h];
    const d = (deep * (1 - strip)) / 2;
    return [{ space: i, deed, x: c.x - ox * d, y: c.y - oy * d, along, deep: deep * LOT, turn: [0, -90, 180, 90][side] }];
  });
}

/** The slight lean of the board. The same numbers drive the CSS transform and the 3D camera. */
const TILT = 22;
/** Once the game is over the board lies flatter, reaching away behind the scoreboard. */
const OVER_TILT = 40;
export function boardView(size: number, spin = 0, over = false): View {
  const tilt = over ? OVER_TILT : TILT;
  const eye = size * 5;
  // Push the board back until its near edge is as wide on screen as the space it has.
  const back = Math.sin(tilt * (Math.PI / 180)) * (size / 2);
  return { tilt, spin, eye, back, pad: size * 0.08, dusk: over };
}

/** Where each building's tile has got to: tiles slide, shrink and dim while an Event card is being played. */
function slides(board: HTMLElement): Slide[] {
  return BOARD.flatMap((_, i) => {
    const el = i % 9 ? board.querySelector<HTMLElement>(`[data-space="${i}"]`) : null;
    if (!el) return [];
    const css = getComputedStyle(el);
    const [dx = 0, dy = 0] = css.translate === 'none' ? [] : css.translate.split(' ').map(parseFloat);
    const scale = css.transform === 'none' ? 1 : new DOMMatrixReadOnly(css.transform).a;
    return [{ space: i, dx, dy, scale, opacity: Number(css.opacity) }];
  });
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
/** Length of the house-drop animation; it hits the ground 28% of the way in. */
const HOUSE_MS = 1700;
/** The lights come on while the sign says SOLD. */
const SIGN_MS = 1000;
/** The first house goes up where the sign stood, once it has popped. */
const BUILD_MS = 1400;

function webglAvailable() {
  try {
    const c = document.createElement('canvas');
    return !!(c.getContext('webgl2') || c.getContext('webgl'));
  } catch {
    return false;
  }
}
export const USE_3D = webglAvailable();

/** Centre and diameter of each player's (invisible) token slot, for the 3D layer to aim at. */
function tokenInfos(board: HTMLElement, state: GameState): TokenInfo[] {
  return state.players.map((p) => {
    const ghost = board.querySelector<HTMLElement>(`.tok[data-player="${p.id}"]`);
    const at = ghost ? flat(board, ghost) : street(board, p.position);
    return {
      id: p.id,
      token: p.token,
      color: p.color,
      current: state.turn === p.id && !state.over,
      space: p.position,
      facing: restFacing(p.position),
      x: at?.x ?? 0,
      y: at?.y ?? 0,
      size: ghost ? ghost.offsetWidth : 24,
      visible: !p.bankrupt && !!ghost,
    };
  });
}

/** Who owns each property, by deed. */
const owners = (state: GameState) => new Map(DEEDS.map((d) => [d.id, state.props[d.id].owner]));
const owned = (state: GameState) => DEEDS.filter((d) => state.props[d.id].owner !== null).map((d) => d.id);

/** Behind bars right now. Just visiting doesn't count, nor does someone who has since moved on. */
const jailed = (p: GameState['players'][number]) => p.inJail && !p.bankrupt && p.position === JAIL_SPACE;

/** Spaces with a property that nobody owns. */
const forSale = (state: GameState) => new Set(Object.entries(DEED_SPACE).flatMap(([deed, space]) => (state.props[Number(deed)].owner === null ? [space] : [])));

export function useBoardFx(state: GameState, stamp: number, board: HTMLElement | null, picking = false) {
  const prevPos = useRef(state.players.map((p) => p.position));
  const prevJail = useRef(state.players.map(jailed));
  const prevOwner = useRef(owners(state));
  const prevStamp = useRef(stamp);
  const [moves, setMoves] = useState<Move[]>([]);
  const [drops, setDrops] = useState<Drop[]>([]);
  const [host, setHost] = useState<HTMLElement | null>(null);
  // A group's bonus counts at once, but shows after its block party: until then these properties
  // show the level they had, by deed.
  const [held, setHeld] = useState<Record<number, number>>({});
  const bonuses = useRef<(SoldOut & { give: () => void })[]>([]);
  // Sold signs stand where the rent goes, so a new owner's rent shows once the sign has popped. By space.
  const [signed, setSigned] = useState<ReadonlySet<number>>(new Set());
  const release = () => {
    bonuses.current = [];
    setSigned((s) => (s.size ? new Set() : s));
    setHeld((h) => (Object.keys(h).length ? {} : h));
  };
  const scene = useRef<BoardScene | null>(null);
  const refit = useRef(() => {});
  const stateRef = useRef(state);
  stateRef.current = state;

  // Create the 3D scene once the canvas exists; keep it sized to the board.
  useLayoutEffect(() => {
    if (!USE_3D) cancelIntro(); // nothing to wait for
    if (!host || !board) return;
    let alive = true;
    let cleanup = () => {};
    // Three.js loads on demand, so the first screen doesn't wait for it. Setup has often made the board already.
    const start = async () => {
      const sc = await takeBoard();
      if (!alive) return sc.dispose();
      sc.canvas.className = 'board-3d';
      host.replaceChildren(sc.canvas);
      scene.current = sc;
      if (import.meta.env.DEV) Object.assign(window, { boardScene: sc }); // for screenshots and test clips
      sc.onStep = () => play('step');
      sc.onSignGone = (space) => setSigned((s) => new Set([...s].filter((x) => x !== space)));
      sc.onSound = (snd) => play(snd);
      sc.onDrive = (f) => {
        const stage = board.parentElement!;
        stage.classList.toggle('driving', !!f);
        stage.classList.toggle('on-street', !!f?.land);
        stage.style.setProperty('--near', String(f?.near ?? 0));
        board.style.transform = f?.board ?? '';
        board.style.visibility = f?.land && !f.board ? 'hidden' : '';
      };
      const unpace = onAnimationSpeed((speed) => {
        sc.timeScale = speed;
        board.parentElement!.style.setProperty('--speed', String(speed));
      });
      sc.provider = () => tokenInfos(board, stateRef.current);
      const fit = () => {
        const view = boardView(board.clientWidth, Number(board.dataset.spin ?? 0), !!stateRef.current.over);
        const stage = board.parentElement!;
        stage.style.setProperty('--eye', `${view.eye}px`);
        stage.style.setProperty('--back', `${-view.back}px`);
        stage.style.setProperty('--tilt', `${view.tilt}deg`);
        stage.style.setProperty('--spin', `${view.spin}deg`);
        stage.style.setProperty('--pad', `${view.pad}px`);
        const resized = sc.resize(board.clientWidth, board.clientHeight, { ...view, shown: stage.clientHeight });
        const land = stage.querySelector<HTMLCanvasElement>('.board-land');
        const middle = board.querySelector<HTMLElement>('.board-center');
        if (resized && land && middle) {
          sc.paintLand(land, middle.offsetWidth);
          const life = sc.enliven(document.createElement('canvas'), middle.offsetWidth);
          if (life) {
            life.className = 'board-land board-life';
            stage.querySelector('.life-host')?.replaceChildren(life);
          }
          stage.classList.add('landscaped');
        }
        sc.setHoods(lots(board));
        const corner = centre(board, 0);
        if (corner) sc.setCorners(board.clientWidth / 2 - corner.w * 0.86, corner.w * 0.37);
        sc.sync(tokenInfos(board, stateRef.current));
      };
      const party = () => {
        const s = stateRef.current;
        const { id, color } = standings(s)[0].player;
        sc.celebrate(
          s.over && {
            winner: id,
            color,
            homes: ownedBy(s, id).map((d) => DEED_SPACE[d]),
            front: () => document.querySelector('.scorecard')?.getBoundingClientRect(),
          },
        );
        fit();
      };
      party();
      refit.current = party;
      sc.setHomes(owned(stateRef.current));
      sc.wake();
      // The drive's scenery takes a moment to build, so do it while nothing is happening.
      let idle = 0;
      const prepare = () => (idle = window.setTimeout(() => sc.prepareDrive(), 600));
      const intro = takeIntro();
      // A tap or a key hurries it along, and does nothing else.
      const hurry = (e: Event) => {
        sc.skipIntro();
        e.stopPropagation();
        if (e.type === 'keydown') e.preventDefault();
      };
      const done = () => {
        introPlaying(false);
        for (const type of ['pointerdown', 'keydown']) window.removeEventListener(type, hurry, true);
        prepare();
      };
      if (intro && sc.startIntro(board.parentElement!, board, play, done)) {
        introPlaying(true);
        for (const type of ['pointerdown', 'keydown']) window.addEventListener(type, hurry, true);
      } else {
        cancelIntro();
        prepare();
      }
      sc.setForSale(forSale(stateRef.current));
      const jailAt = centre(board, JAIL_SPACE);
      if (jailAt) sc.jailMatch(jailAt, Math.min(jailAt.w, jailAt.h), stateRef.current.players.some(jailed));
      const ro = new ResizeObserver(fit);
      ro.observe(board);
      cleanup = () => {
        unpace();
        ro.disconnect();
        sc.onDrive?.(null);
        sc.dispose();
        host.replaceChildren();
        window.clearTimeout(idle);
        release();
        scene.current = null;
        refit.current = () => {};
      };
    };
    // Not at once: in development React runs this twice, and the first run mustn't take the board.
    void Promise.resolve().then(() => (alive ? start().catch(cancelIntro) : undefined));
    return () => {
      alive = false;
      cleanup();
    };
  }, [host, board]);

  // The celebration starts when the game ends, and stops if that is undone.
  const over = !!state.over;
  useLayoutEffect(() => refit.current(), [over]);

  // Every render: re-aim tokens at their slots (stacks shift, the current token grows).
  useLayoutEffect(() => {
    if (scene.current && board) scene.current.sync(tokenInfos(board, state));
  });

  // While a property is being picked, the buildings slide with their tiles.
  useLayoutEffect(() => {
    if (!picking || !board) return;
    scene.current?.stopDrive();
    let raf = 0;
    const follow = () => {
      // A piece may still be on its way here: its street stays whole until it has arrived.
      const sc = scene.current;
      sc?.slideHoods(sc.driving ? null : slides(board));
      raf = requestAnimationFrame(follow);
    };
    follow();
    return () => {
      cancelAnimationFrame(raf);
      scene.current?.slideHoods(null);
    };
  }, [picking, board]);

  useLayoutEffect(() => {
    const before = prevPos.current;
    prevPos.current = state.players.map((p) => p.position);
    const wasJailed = prevJail.current;
    const had = prevOwner.current;
    prevOwner.current = owners(state);
    prevJail.current = state.players.map(jailed);
    const forward = stamp > prevStamp.current;
    prevStamp.current = stamp;
    if (!forward) {
      scene.current?.stopDrive(); // undone
      release();
      scene.current?.setHomes(owned(state));
      scene.current?.setForSale(forSale(state));
      const jailAt = board && centre(board, JAIL_SPACE);
      if (jailAt) scene.current?.jailMatch(jailAt, Math.min(jailAt.w, jailAt.h), state.players.some(jailed));
      return;
    }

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
    const sc = scene.current;
    // One piece on the move gets the street-level drive. Everyone moving at once, or being sent to
    // Jail, is best seen from above.
    const driven = sc && newMoves.length === 1 && !newMoves[0].fly && !state.over ? newMoves[0] : null;
    const drives = !!driven && sc!.startDrive(driven.player, driven.path[0], driven.path[driven.path.length - 1]);
    const moveTime = Math.max(0, ...newMoves.map((m) => (drives ? sc!.driveMs(state.players[m.player].token, m.path[0], m.path[m.path.length - 1]) : sc ? sc.tripMs(m.path.length - 1, m.fly, state.players[m.player].token) : moveDuration(m))));

    // If something else has happened to a property that is waiting for its bonus, it can't wait.
    if (state.over) release();
    for (const due of bonuses.current) {
      if (due.levels.every((f) => state.props[f.deed].level === f.to)) continue;
      due.give();
      setHeld((h) => Object.fromEntries(Object.entries(h).filter(([deed]) => !due.levels.some((f) => f.deed === +deed))));
    }
    // The last property of a group was bought: first the party, then the bonus.
    const group = sc && board && !state.over ? soldOut(state.fx) : null;

    const newDrops: Drop[] = [];
    for (const f of state.fx) {
      if (f.kind === 'level' && group?.levels.includes(f)) continue;
      if (f.kind === 'built') newDrops.push({ id: ++seq, deed: f.deed, level: 1, up: true, delay: moveTime + (sc ? BUILD_MS : 0) });
      if (f.kind === 'level') newDrops.push({ id: ++seq, deed: f.deed, level: f.to, up: f.to > f.from, delay: moveTime + newDrops.length * 120 });
    }

    if (sc && board) {
      sc.setForSale(forSale(state), moveTime);
      const sales = [...had].flatMap(([deed, owner]) => (owner === null && state.props[deed].owner !== null ? [DEED_SPACE[deed]] : []));
      if (sales.length && !state.over) setSigned((s) => new Set([...s, ...sales]));
      for (const m of drives ? [] : newMoves) {
        const pts = m.path.map((s) => street(board, s)).filter(Boolean) as Point[];
        sc.move(m.player, pts, m.fly);
      }
      const drop = (d: Omit<Drop, 'id'>, landed?: () => void) => {
        const at = houseSpot(board, DEED_SPACE[d.deed]);
        if (!at) return landed?.();
        const now = stateRef.current;
        const owner = now.props[d.deed].owner;
        const color = owner !== null ? now.players[owner].color : COLOR_HEX[DEED_BY_ID[d.deed].color];
        sc.build(
          at,
          Math.min(at.w, at.h),
          color,
          d.level,
          d.up,
          d.delay,
          () => {
            jolt(board, DEED_SPACE[d.deed]);
            landed?.();
          },
          (snd) => play(snd),
        );
      };
      for (const d of newDrops) drop(d);
      for (const { id } of DEEDS) {
        const home = state.props[id].owner !== null;
        if (home !== (had.get(id) !== null)) sc.moveIn(id, home, moveTime + (home ? SIGN_MS : 0));
      }
      if (group) {
        const give = () => {
          if (!bonuses.current.includes(mine)) return;
          bonuses.current = bonuses.current.filter((b) => b !== mine);
          announce(group.text);
          group.levels.forEach((f, i) =>
            // The tag changes as the house lands.
            drop({ deed: f.deed, level: f.to, up: true, delay: i * 120 }, () => setHeld(({ [f.deed]: _, ...rest }) => rest)),
          );
        };
        const mine = { ...group, give };
        bonuses.current.push(mine);
        setHeld((h) => ({ ...h, ...Object.fromEntries(group.levels.map((f) => [f.deed, f.from])) }));
        holdBanner(stamp);
        // The neighbors celebrate once the last house has landed.
        sc.throwParty(group.color, moveTime + BUILD_MS + HOUSE_MS, give);
      }
      const jailAt = centre(board, JAIL_SPACE);
      const entered = state.players.some((p, i) => jailed(p) && !wasJailed[i]);
      const left = state.players.some((p, i) => !jailed(p) && wasJailed[i]);
      if (jailAt && entered) sc.jail(jailAt, Math.min(jailAt.w, jailAt.h), 'enter', moveTime);
      else if (jailAt && left)
        sc.jail(
          jailAt,
          Math.min(jailAt.w, jailAt.h),
          'exit',
          0,
          state.players.some(jailed),
        );
      return;
    }
    if (newMoves.length) setMoves((m) => [...m, ...newMoves]);
    if (newDrops.length) setDrops((d) => [...d, ...newDrops]);
  }, [state, stamp]); // eslint-disable-line react-hooks/exhaustive-deps

  const moving = new Set(moves.map((m) => m.player));
  return {
    moving,
    /** The rent level to show on a property. */
    level: (deed: number) => held[deed] ?? state.props[deed].level,
    /** The SOLD sign is still where a property's rent goes. */
    signed: (space: number) => signed.has(space),
    three: USE_3D,
    skip: () => scene.current?.skipDrive(),
    layer: (board: HTMLElement | null) => (
      <div className="board-fx" aria-hidden>
        {USE_3D && <div ref={setHost} className="canvas-host" />}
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

/** The property cell takes the hit, and the whole board gives a tiny jolt. */
function jolt(board: HTMLElement, space: number) {
  const hit = board
    .querySelector<HTMLElement>(`[data-space="${space}"]`)
    ?.animate(
      [
        { transform: 'none' },
        { transform: 'translateY(3px) scale(1.06, 0.9)', offset: 0.2 },
        { transform: 'translateY(-2px) scale(0.97, 1.04)', offset: 0.5 },
        { transform: 'translateY(1px) scale(1.01, 0.99)', offset: 0.75 },
        { transform: 'none' },
      ],
      { duration: 420, easing: 'ease-out' },
    );
  const shake = board.animate(
    [
      { transform: 'none' },
      { transform: 'translate(0, 2px)' },
      { transform: 'translate(-1px, -1px)' },
      { transform: 'translate(1px, 0)' },
      { transform: 'none' },
    ],
    {
      duration: 220,
      easing: 'ease-out',
    },
  );
  for (const a of [hit, shake]) if (a) a.playbackRate = animationSpeed();
}

// ---- Token hops ----------------------------------------------------------
// Built on the classic principles: anticipation (a crouch before leaving), squash and
// stretch (stretched in the air, squashed on landing), slow in / slow out (the first and
// last hops take longer than the cruise), arcs, follow-through (corners and the final
// stop overshoot, then settle) and a secondary action (a dust puff at every landing).

const ANTICIPATE = 170;
const SETTLE = 380;
const FLY = 820;

/** Cruise time per hop: fewer spaces get slower, bouncier hops; long trips stay quick. */
const hopMs = (steps: number) => Math.max(55, Math.min(150, 1200 / Math.max(1, steps)));
/** Relative length of hop i: longer at both ends so the trip eases in and out. */
const hopWeight = (i: number, steps: number) => (steps < 3 ? 1 : 1 + 0.9 * (1 - Math.sin((Math.PI * (i + 0.5)) / steps)) ** 2);

function hopTimes(steps: number) {
  const w = Array.from({ length: steps }, (_, i) => hopWeight(i, steps));
  const unit = (hopMs(steps) * steps) / w.reduce((x, y) => x + y, 0);
  return w.map((x) => (x * unit * (steps < 3 ? 1.25 : 1.12)) / TRAVEL);
}

/** At normal speed. */
function moveDuration(m: Move) {
  if (m.fly) return FLY / PACE;
  const steps = m.path.length - 1;
  return (ANTICIPATE + hopTimes(steps).reduce((x, y) => x + y, 0) + SETTLE - 120) / PACE;
}

function dust(board: HTMLElement, layer: HTMLElement | null, pt: Point, big = false) {
  const host = layer ?? board;
  const d = document.createElement('span');
  d.className = `dust${big ? ' big' : ''}`;
  d.style.left = `${pt.x}px`;
  d.style.top = `${pt.y + Math.min(pt.w, pt.h) * 0.18}px`;
  d.innerHTML = '<i></i><i></i><i></i>' + (big ? '<i></i><i></i><b></b>' : '');
  host.appendChild(d);
  paceAll(d);
  window.setTimeout(() => d.remove(), paced(big ? 800 : 520));
}

function Mover({ board, move, state, onDone }: { board: HTMLElement; move: Move; state: GameState; onDone: () => void }) {
  const ref = useRef<HTMLSpanElement>(null);
  const p = state.players[move.player];
  useLayoutEffect(() => {
    const el = ref.current;
    const pts = move.path.map((s) => centre(board, s)).filter(Boolean) as Point[];
    if (!el || pts.length < 2) return onDone();
    const layer = el.parentElement;
    const size = el.offsetWidth;
    // translate → rotate → scale, so squash and stretch run along the token's nose.
    const at = (pt: Point, lift: number, rot: number, sx = 1, sy = sx, offset?: number): Keyframe => ({
      transform: `translate(${pt.x - size / 2}px, ${pt.y - size / 2 - lift}px) rotate(${rot}deg) scale(${sx}, ${sy})`,
      ...(offset === undefined ? {} : { offset }),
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
    const timers: number[] = [];
    const later = (ms: number, fn: () => void) => timers.push(window.setTimeout(fn, paced(ms) / PACE));

    let frames: Keyframe[];
    let duration: number;
    const last = pts[pts.length - 1];
    if (move.fly) {
      // Off to Jail: a crouch, a big looping swoop, a heavy landing.
      const a = pts[0];
      const mid = { ...a, x: (a.x + last.x) / 2, y: (a.y + last.y) / 2 };
      const start = heading;
      const aim = turnTo(towards(a, last));
      const fin = turnTo(end);
      frames = [
        at(a, 0, start, 1, 1, 0),
        at(a, 0, start - 12, 0.8, 1.2, 0.16),
        at(mid, 90, aim + 200, 1.7, 1.45, 0.52),
        at(last, 6, aim + 360, 1.15, 0.9, 0.78),
        at(last, 0, fin + 360, 0.7, 1.3, 0.85),
        at(last, 0, fin + 360, 1.12, 0.92, 0.93),
        at(last, 0, fin + 360, 1, 1, 1),
      ];
      duration = FLY;
      later(FLY * 0.82, () => {
        dust(board, layer, last, true);
        play('thud');
      });
    } else {
      const steps = pts.length - 1;
      const times = hopTimes(steps);
      const total = ANTICIPATE + times.reduce((x, y) => x + y, 0) + SETTLE;
      const off = (ms: number) => Math.min(1, ms / total);
      const lift = Math.min(22, pts[1].h * 0.42);
      let t = 0;
      frames = [at(pts[0], 0, heading, 1, 1, 0)];
      // Anticipation: lean back and crouch before the first hop.
      t += ANTICIPATE * 0.75;
      frames.push(at(pts[0], -1, heading, 0.78, 1.18, off(t)));
      t = ANTICIPATE;
      for (let i = 1; i < pts.length; i++) {
        const prev = pts[i - 1];
        const pt = pts[i];
        const before = heading;
        const rot = turnTo(towards(prev, pt));
        const swing = Math.sign(rot - before) * 16; // follow-through when turning a corner
        const dur = times[i - 1];
        const mid = { ...pt, x: (prev.x + pt.x) / 2, y: (prev.y + pt.y) / 2 };
        // Take-off: stretch along the nose.
        frames.push(at(prev, lift * 0.25, before + swing * 0.3, 1.18, 0.86, off(t + dur * 0.12)));
        // Apex: higher means bigger (top-down), still stretched.
        frames.push(at(mid, lift, rot + swing, 1.22, 1.06, off(t + dur * 0.5)));
        // Touch-down: squash.
        const final = i === pts.length - 1;
        frames.push(at(pt, 0, rot, final ? 0.72 : 0.9, final ? 1.28 : 1.1, off(t + dur)));
        t += dur;
        const landAt = t;
        later(landAt, () => {
          play('step');
          if (!final && (steps < 8 || i % 2 === 0)) dust(board, layer, pt);
        });
      }
      // Settle: overshoot the stretch, turn to face along the side, then rest.
      const fin = turnTo(end);
      frames.push(at(last, 3, fin + 8, 1.14, 0.9, off(t + SETTLE * 0.3)));
      frames.push(at(last, 0, fin - 3, 0.96, 1.04, off(t + SETTLE * 0.6)));
      frames.push(at(last, 0, fin, 1, 1, 1));
      duration = total;
      later(t, () => dust(board, layer, last, true));
    }
    const anim = el.animate(frames, { duration, easing: 'linear', fill: 'forwards' });
    anim.playbackRate = PACE * animationSpeed();
    anim.onfinish = () => {
      el.classList.add('landed');
      later(170, onDone);
    };
    return () => {
      timers.forEach((x) => window.clearTimeout(x));
      anim.cancel();
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <span ref={ref} className={`mover tok ${state.turn === p.id ? 'current' : ''}`} style={{ ['--pc' as string]: p.color }}>
      <TokenSprite token={p.token} facing={0} />
    </span>
  );
}

function HouseDrop({ board, drop, owner, state, onDone }: { board: HTMLElement; drop: Drop; owner: number | null; state: GameState; onDone: () => void }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [pt] = useState(() => centre(board, DEED_SPACE[drop.deed]));
  useLayoutEffect(() => {
    if (!pt) return onDone();
    const timers: number[] = [];
    const later = (ms: number, fn: () => void) => timers.push(window.setTimeout(fn, paced(ms)));
    paceAll(ref.current);
    const impact = drop.delay + (drop.up ? HOUSE_MS * 0.28 : 0);
    later(impact, () => {
      play(drop.up ? 'thud' : 'down');
      if (!drop.up) return;
      jolt(board, DEED_SPACE[drop.deed]);
    });
    later(drop.delay + HOUSE_MS + 60, onDone);
    return () => timers.forEach((x) => window.clearTimeout(x));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  if (!pt) return null;
  const color = owner !== null ? state.players[owner].color : COLOR_HEX[DEED_BY_ID[drop.deed].color];
  const size = Math.max(22, Math.min(pt.w, pt.h) * 0.62);
  // Fall from about one and a half cells above the property, not from the top of the board.
  const fall = size * 2.8;
  return (
    <span
      ref={ref}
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
                animationDelay: `${drop.delay + f * HOUSE_MS * 0.28}ms`,
              }}
            />
          ))}
        </span>
      )}
      {drop.up && <span className="shadow" style={{ animationDelay: `${drop.delay}ms` }} />}
      {drop.up && (
        <span className="debris">
          {[-1, 1, -0.5, 0.6, 0].map((dx, i) => (
            <i key={i} style={{ ['--dx' as string]: dx, ['--h' as string]: 0.6 + (i % 3) * 0.3, animationDelay: `${drop.delay + HOUSE_MS * 0.28}ms` }} />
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
              animationDelay: `${drop.delay + (drop.up ? HOUSE_MS * 0.27 : 250) + (i % 5) * 20}ms`,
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
