import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { initialState } from '../engine/engine';
import { Board } from './Board';
import { walkPath } from './BoardFx';
import { inmateSpot } from './jailSpots';
import { TOKENS } from './common';
import { isMuted, play, setMuted } from './sound';
import { TokenSprite, restFacing } from './TokenSprite';
import type { BoardScene, Pt, TokenInfo } from './three/scene';

/**
 * Animation Lab: a looping test bench for the 3D board animations. Pick a token and a
 * direction (or an effect), slow it down or pause it, and watch it repeat.
 */

type Scenario =
  | { kind: 'move'; label: string; from: number; to: number; fly?: boolean }
  | { kind: 'idle' | 'build' | 'crumble' | 'jail'; label: string };

const SCENARIOS: Record<string, Scenario> = {
  bottom: { kind: 'move', label: 'Bottom row, moving left', from: 1, to: 8 },
  left: { kind: 'move', label: 'Left side, moving up', from: 10, to: 17 },
  top: { kind: 'move', label: 'Top row, moving right', from: 19, to: 26 },
  right: { kind: 'move', label: 'Right side, moving down', from: 28, to: 35 },
  corner: { kind: 'move', label: 'Around a corner', from: 5, to: 13 },
  short: { kind: 'move', label: 'One space', from: 3, to: 4 },
  lap: { kind: 'move', label: 'Full lap', from: 0, to: 35 },
  jailFly: { kind: 'move', label: 'Sent to Jail', from: 30, to: 9, fly: true },
  idle: { kind: 'idle', label: 'Idle on its turn (all four)' },
  build: { kind: 'build', label: 'House build (levels 1 to 5)' },
  crumble: { kind: 'crumble', label: 'House knocked down a level' },
  jail: { kind: 'jail', label: 'Jail: the impound fills up, then empties' },
};

const SPEEDS = [0.1, 0.25, 0.5, 0.75, 1, 1.5];

function centreOf(board: HTMLElement, space: number): (Pt & { w: number; h: number }) | null {
  const el = board.querySelector<HTMLElement>(`[data-space="${space}"]`);
  if (!el) return null;
  const b = board.getBoundingClientRect();
  const r = el.getBoundingClientRect();
  return { x: r.left - b.left - board.clientLeft + r.width / 2, y: r.top - b.top - board.clientTop + r.height / 2, w: r.width, h: r.height };
}

export function Lab() {
  const state = useMemo(() => initialState(TOKENS.map((t) => ({ name: t.name, token: t.id, color: t.color }))), []);
  const wrap = useRef<HTMLDivElement>(null);
  const [board, setBoard] = useState<HTMLElement | null>(null);
  const [canvas, setCanvas] = useState<HTMLCanvasElement | null>(null);
  const [scene, setScene] = useState<BoardScene | null>(null);
  const [token, setToken] = useState<string>('car');
  const [scenario, setScenario] = useState('bottom');
  const [speed, setSpeed] = useState(1);
  const [paused, setPaused] = useState(false);
  const [loop, setLoop] = useState(true);
  const [run, setRun] = useState(0);
  const [sound, setSound] = useState(!isMuted());
  const [status, setStatus] = useState('');

  useEffect(() => setBoard(wrap.current?.querySelector<HTMLElement>('.board') ?? null), []);

  // Create the 3D scene on the lab's own canvas.
  useEffect(() => {
    if (!canvas || !board) return;
    let alive = true;
    let cleanup = () => {};
    import('./three/scene').then(({ BoardScene }) => {
      if (!alive) return;
      const sc = new BoardScene(canvas);
      sc.onStep = () => play('step');
      sc.onSound = (s) => play(s);
      const fit = () => sc.resize(board.clientWidth, board.clientHeight, { tilt: 0, spin: 0, eye: board.clientWidth, back: 0, pad: 0 }); // straight down
      fit();
      const ro = new ResizeObserver(fit);
      ro.observe(board);
      setScene(sc);
      cleanup = () => {
        ro.disconnect();
        sc.dispose();
      };
    });
    return () => {
      alive = false;
      cleanup();
      setScene(null);
    };
  }, [canvas, board]);

  useEffect(() => {
    if (scene) scene.timeScale = speed;
  }, [scene, speed]);
  useEffect(() => {
    if (scene) scene.paused = paused;
  }, [scene, paused]);

  // The director: plays the chosen scenario, and repeats it while Loop is on.
  useEffect(() => {
    if (!scene || !board) return;
    const sc = scene;
    const bd: HTMLElement = board;
    let cancelled = false;
    let timer = 0;
    const waitScene = (ms: number) =>
      new Promise<void>((resolve) => {
        const target = sc.time + ms;
        const tick = () => {
          if (cancelled) return;
          if (sc.time >= target) resolve();
          else timer = window.setTimeout(tick, 30);
        };
        tick();
      });
    const sc0 = SCENARIOS[scenario];
    const order = TOKENS.map((t) => t.id);
    const infoFor = (id: number, space: number, visible: boolean, current = true): TokenInfo => {
      const c = centreOf(bd, space)!;
      return {
        id,
        token: order[id],
        color: TOKENS[id].color,
        current,
        space,
        facing: restFacing(space),
        x: c.x,
        y: c.y,
        size: Math.min(c.w, c.h) * 0.5,
        visible,
        jailed: false,
      };
    };

    async function once(i: number) {
      const ids = token === 'all' ? [i % 4] : [order.indexOf(token)];
      const id = ids[0];
      if (sc0.kind === 'move') {
        const to = sc0.to;
        sc.sync(order.map((_, k) => infoFor(k, to, k === id)));
        const start = centreOf(bd, sc0.from)!;
        sc.place(id, start, restFacing(sc0.from));
        const path = sc0.fly ? [sc0.from, to] : walkPath(sc0.from, to);
        const pts = path.map((s) => centreOf(bd, s)!) as Pt[];
        setStatus(`${TOKENS[id].name}: ${sc0.label.toLowerCase()}`);
        await new Promise<void>((resolve) => sc.move(id, pts, !!sc0.fly, resolve));
        await waitScene(700);
        return;
      }
      if (sc0.kind === 'idle') {
        const spots = [2, 11, 20, 29];
        sc.sync(order.map((_, k) => infoFor(k, spots[k], true)));
        order.forEach((_, k) => sc.place(k, centreOf(bd, spots[k])!, restFacing(spots[k])));
        setStatus('All four idling on their turn');
        await waitScene(4000);
        return;
      }
      // Effects: the chosen token waits beside the action.
      sc.sync(order.map((_, k) => infoFor(k, 14, k === id)));
      sc.place(id, centreOf(bd, 14)!, restFacing(14));
      if (sc0.kind === 'build' || sc0.kind === 'crumble') {
        const at = centreOf(bd, 13)!;
        const level = sc0.kind === 'build' ? (i % 5) + 1 : Math.max(1, 4 - (i % 4));
        setStatus(sc0.kind === 'build' ? `Building level ${level}` : `Knocked down to level ${level}`);
        sc.build(at, Math.min(at.w, at.h), TOKENS[id].color, level, sc0.kind === 'build', 0, () => {}, (s) => play(s));
        await waitScene(2400);
        return;
      }
      // One to four pieces locked up in turn, then let go again.
      const square = centreOf(bd, 9)!;
      const hold = (count: number) =>
        order.map((_, k): TokenInfo => {
          const info = infoFor(k, 9, k < count, false);
          return k < count ? { ...info, ...inmateSpot(square, count, k), jailed: true } : info;
        });
      sc.setJail(square, Math.min(square.w, square.h));
      for (const count of [1, 2, 3, 4, 3, 2, 1, 0]) {
        setStatus(count ? `${count} in the impound` : 'Everyone is out');
        sc.jail(count > 0);
        sc.sync(hold(count));
        await waitScene(1300);
        if (cancelled) return;
      }
    }

    (async () => {
      for (let i = 0; !cancelled; i++) {
        await once(i);
        if (!loop && !(token === 'all' && i % 4 !== 3)) break;
      }
      if (!cancelled) setStatus((s) => `${s} (done; press Replay)`);
    })();
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [scene, board, scenario, token, loop, run]);

  return (
    <div className="lab">
      <header className="lab-head">
        <h1>Animation Lab</h1>
        <a className="btn ghost small" href="#">
          ← Back to the game
        </a>
      </header>
      <div className="lab-body">
        <div className="lab-board" ref={wrap}>
          <Board state={state} stamp={0} onSpace={() => {}} bare>
            <div className="lab-status">{status}</div>
          </Board>
          {board && createPortal(<div className="board-fx" aria-hidden><canvas ref={setCanvas} className="board-3d" /></div>, board)}
        </div>
        <aside className="lab-panel">
          <section>
            <h2>Token</h2>
            <div className="lab-chips">
              {TOKENS.map((t) => (
                <button
                  key={t.id}
                  className={`chip ${token === t.id ? 'selected' : ''}`}
                  style={{ ['--pc' as string]: t.color }}
                  onClick={() => setToken(t.id)}
                >
                  <span className="chip-icon">
                    <TokenSprite token={t.id} />
                  </span>
                  {t.name.replace('The ', '')}
                </button>
              ))}
              <button className={`chip ${token === 'all' ? 'selected' : ''}`} style={{ ['--pc' as string]: 'var(--gold)' }} onClick={() => setToken('all')}>
                All four, in turn
              </button>
            </div>
          </section>
          <section>
            <h2>Direction and effect</h2>
            <div className="lab-list">
              {Object.entries(SCENARIOS).map(([key, s]) => (
                <button key={key} className={`lab-opt ${scenario === key ? 'on' : ''}`} onClick={() => setScenario(key)}>
                  {s.label}
                </button>
              ))}
            </div>
          </section>
          <section>
            <h2>Speed: {speed}×</h2>
            <input type="range" min={0} max={SPEEDS.length - 1} step={1} value={SPEEDS.indexOf(speed)} onChange={(e) => setSpeed(SPEEDS[+e.target.value])} />
            <div className="lab-row">
              <button className="btn secondary" onClick={() => setPaused((p) => !p)}>
                {paused ? '▶ Play' : '❚❚ Pause'}
              </button>
              <button className="btn secondary" onClick={() => setRun((r) => r + 1)}>
                ↻ Replay
              </button>
            </div>
            <label className="lab-check">
              <input type="checkbox" checked={loop} onChange={(e) => setLoop(e.target.checked)} /> Loop
            </label>
            <label className="lab-check">
              <input
                type="checkbox"
                checked={sound}
                onChange={(e) => {
                  setSound(e.target.checked);
                  setMuted(!e.target.checked);
                }}
              />{' '}
              Sound
            </label>
          </section>
        </aside>
      </div>
    </div>
  );
}
