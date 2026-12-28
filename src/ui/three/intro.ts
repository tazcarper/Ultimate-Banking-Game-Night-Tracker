import * as THREE from 'three';
import logo from '../logo.svg';
import type { IntroKind } from '../intro';
import type { Sfx } from '../sound';
import { paced } from '../speed';
import { material } from './hoods';

/**
 * Three ways for the board and the scoreboard to make their entrance when a new game starts.
 *
 * - flyover: out of the clouds, once around the board as a floating island, then up to its usual place.
 * - unbox: the folded board drops onto the table, swings open, and pops up like a pop-up book.
 * - dice: two dice hit an empty board, and the world bursts out of where they land.
 *
 * Everything is a function of one clock, so it can be hurried, slowed down and filmed. For the length
 * of the entrance the 3D canvas covers the whole window, and the page's own tiles are laid under it
 * with a matrix, as in a street-level drive. The last frame matches the resting board exactly.
 */

type Puff = (x: number, y: number, z: number, opts: Record<string, unknown>) => void;

/** The parts of the 3D scene an entrance may move. */
export interface IntroStage {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  ground: THREE.Mesh;
  hoods: Map<number, THREE.Mesh>;
  corners: THREE.Mesh[];
  land: THREE.Mesh;
  /** Every piece, in turn order. */
  tokens: () => { root: THREE.Object3D; lift: THREE.Object3D; ring: THREE.Object3D; size: number; land: () => void }[];
  puff: Puff;
  /** The people, boats and clouds in the landscape. */
  life?: THREE.Object3D;
  sound: (s: Sfx) => void;
  /** Board size, eye distance and distance pushed back, in px, and the lean in degrees. */
  w: number;
  eye: number;
  back: number;
  tilt: number;
}

const D2R = Math.PI / 180;
const clamp01 = (t: number) => Math.min(1, Math.max(0, t));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const seg = (t: number, a: number, b: number) => clamp01((t - a) / (b - a));
const smoother = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);
const outCubic = (t: number) => 1 - (1 - t) ** 3;
/** Shoots a little past the end, then settles. */
const outBack = (t: number, s = 1.9) => 1 + (s + 1) * (t - 1) ** 3 + s * (t - 1) ** 2;
const rand = (n: number) => {
  const s = Math.sin(n * 91.7 + 13.3) * 43758.5453;
  return s - Math.floor(s);
};

const LENGTH: Record<IntroKind, number> = { flyover: 6.4, unbox: 5.6, dice: 4.9 };
/** How much faster the rest goes by after a tap. */
const HURRY = 7;

/** Where the camera is: what it looks at, from which side, how far, and how much it takes in. */
interface Pose {
  x: number;
  z: number;
  tilt: number;
  spin: number;
  /** Distance, and px of board per px of screen at the target. */
  dist: number;
  zoom: number;
  /** Where the target sits: 0 the middle of the window, 1 the board's own place. Then a nudge, in px. */
  home: number;
  dx: number;
  dy: number;
}

interface Tile {
  el: HTMLElement;
  space: number;
  /** Middle of the tile from the middle of the board, in px. */
  x: number;
  z: number;
  top: number;
}

export class Intro {
  private t = 0;
  private hurry = false;
  private readonly length: number;
  private marks = new Set<string>();
  private props = new THREE.Group();
  private vw = window.innerWidth;
  private vh = window.innerHeight;
  /** The board's top-left corner in the window, before it is tilted. */
  private bx: number;
  private by: number;
  private tiles: Tile[];
  private cards: { el: HTMLElement; cash: Text | null; value: number; dx: number; dy: number }[];
  private center: HTMLElement;
  private bars: HTMLElement[];
  private canvas: HTMLCanvasElement;
  private sky: HTMLElement;
  private rest = new Map<THREE.Object3D, { y: number }>();
  /** The landscape's material, able to grow out of the board from up to two points. */
  private rising = risingMaterial();
  private jolts: { at: number; px: number }[] = [];
  private flyover: Flyover | null = null;
  private unbox: Unbox | null = null;
  private dice: Dice | null = null;

  constructor(
    private kind: IntroKind,
    private s: IntroStage,
    private stage: HTMLElement,
    private board: HTMLElement,
  ) {
    this.length = LENGTH[kind];
    const game = stage.closest<HTMLElement>('.game') ?? document.body;
    window.scrollTo(0, 0);
    const at = stage.getBoundingClientRect();
    this.bx = at.left;
    this.by = at.top + parseFloat(getComputedStyle(board).marginTop);
    const { w } = s;
    this.tiles = [...board.querySelectorAll<HTMLElement>('[data-space]')].map((el) => ({
      el,
      space: Number(el.dataset.space),
      x: el.offsetLeft + el.offsetWidth / 2 - w / 2,
      z: el.offsetTop + el.offsetHeight / 2 - w / 2,
      top: el.offsetTop,
    }));
    this.center = board.querySelector<HTMLElement>('.board-center')!;
    this.center.style.opacity = '0'; // the canvas is above it until the end
    this.bars = [...game.querySelectorAll<HTMLElement>('.topbar, .dock')];
    this.cards = [...game.querySelectorAll<HTMLElement>('.players .player')].map((el) => {
      const box = el.getBoundingClientRect();
      // The amount is the last bit of text in the rolling number, after the M.
      const cash = [...(el.querySelector('.rolling')?.childNodes ?? [])].filter((n) => n.nodeType === 3).pop() as Text | undefined;
      return {
        el,
        cash: cash ?? null,
        value: Number(cash?.data.replace(/\D/g, '') ?? 0),
        dx: this.bx + w / 2 - (box.left + box.width / 2),
        dy: this.by + w / 2 - (box.top + box.height / 2),
      };
    });

    // The canvas and the sky fill the window for now.
    this.canvas = s.renderer.domElement;
    this.sky = stage.querySelector<HTMLElement>('.drive-sky')!;
    for (const el of [this.canvas, this.sky])
      Object.assign(el.style, { left: `${-at.left}px`, top: `${-at.top}px`, right: 'auto', bottom: 'auto', margin: '0', width: `${this.vw}px`, height: `${this.vh}px` });
    s.renderer.setSize(this.vw, this.vh, false);
    stage.classList.add('on-street');

    for (const m of [...s.hoods.values(), ...s.corners]) this.rest.set(m, { y: m.scale.y });
    s.land.material = this.rising;
    s.scene.add(s.land, this.props);
    if (kind === 'flyover') this.flyover = new Flyover(this.props, w);
    if (kind === 'unbox') this.unbox = new Unbox(this.props, board, s.land, w);
    if (kind === 'dice') this.dice = new Dice(this.props, w);
  }

  /** Move on by `dt` seconds. Returns false when the entrance is over. */
  step(dt: number) {
    this.t += dt * (this.hurry ? HURRY : 1);
    if (this.t >= this.length) return false;
    this[this.kind === 'flyover' ? 'flyoverFrame' : this.kind === 'unbox' ? 'unboxFrame' : 'diceFrame'](this.t);
    return true;
  }
  skip() {
    this.hurry = true;
  }

  /** Put everything back as the game expects it. The scene resets its own camera and canvas size. */
  finish() {
    const { s } = this;
    for (const [m, { y }] of this.rest) {
      m.scale.y = y;
      m.visible = true;
    }
    s.land.material = material;
    if (s.life) s.life.visible = true;
    s.land.castShadow = true;
    s.land.removeFromParent();
    this.unbox?.dispose();
    this.props.removeFromParent();
    this.props.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh && !(o as THREE.Sprite).isSprite) return;
      if (m.isMesh) m.geometry.dispose();
      [m.material].flat().forEach((x) => x.dispose());
    });
    s.camera.clearViewOffset();
    for (const el of [this.canvas, this.sky]) for (const k of ['left', 'top', 'right', 'bottom', 'margin', 'width', 'height', 'opacity', 'background']) el.style.removeProperty(k);
    this.stage.classList.remove('on-street');
    for (const el of [this.board, this.center, ...this.bars, ...this.cards.map((c) => c.el), ...this.tiles.map((c) => c.el)])
      for (const k of ['transform', 'transform-origin', 'opacity']) el.style.removeProperty(k);
    for (const c of this.cards) if (c.cash) c.cash.data = c.value.toLocaleString('en-US');
    // Last of all, whose turn it is.
    this.center.animate([{ opacity: 0, transform: 'scale(0.6)' }, { opacity: 1, transform: 'scale(1.06)', offset: 0.6 }, { transform: 'none' }], { duration: paced(420), easing: 'ease-out' });
  }

  // ---------------------------------------------------------------- shared moves
  private once(key: string, when: boolean, fn: () => void) {
    if (!when || this.marks.has(key)) return;
    this.marks.add(key);
    fn();
  }
  private jolt(px: number) {
    this.jolts.push({ at: this.t, px });
  }

  private look(p: Pose) {
    const { camera, w } = this.s;
    const [tilt, spin] = [p.tilt * D2R, p.spin * D2R];
    const target = new THREE.Vector3(p.x, 0, p.z);
    const flat = Math.sin(tilt) * p.dist;
    camera.position.set(Math.sin(spin) * flat, Math.cos(tilt) * p.dist, Math.cos(spin) * flat).add(target);
    camera.up.set(-Math.sin(spin), 0, -Math.cos(spin));
    camera.lookAt(target);
    // A large square picture centered on the target, of which the window shows its part.
    const { vw, vh } = this;
    const half = Math.max(vw, vh);
    const shake = this.jolts.reduce((sum, j) => sum + Math.sin((this.t - j.at) * 55) * Math.exp(-(this.t - j.at) * 8) * j.px, 0);
    const cx = lerp(vw / 2, this.bx + w / 2, p.home) + p.dx + shake * 0.4;
    const cy = lerp(vh / 2, this.by + w / 2, p.home) + p.dy + shake;
    camera.fov = (2 * Math.atan((half * p.zoom) / p.dist)) / D2R;
    camera.aspect = 1;
    camera.near = Math.max(w * 0.02, p.dist - w * 2.2);
    camera.far = p.dist + w * 4;
    camera.setViewOffset(half * 2, half * 2, half - cx, half - cy, vw, vh);
    camera.updateMatrixWorld();

    // The CSS matrix that lays the page's board under the 3D one, heights included.
    const e = new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).elements;
    const axis = (o: number) => {
      const wc = e[o + 3];
      return [((e[o] + wc) * vw) / 2 - wc * this.bx, ((wc - e[o + 1]) * vh) / 2 - wc * this.by, -e[o + 2], wc];
    };
    const [ax, ay, az, a0] = [axis(0), axis(4), axis(8), axis(12)];
    const origin = a0.map((v, i) => v - ((ax[i] + az[i]) * w) / 2);
    const k = Math.abs(origin[3]) || 1;
    this.board.style.transform = `matrix3d(${[ax, az, ay, origin].flat().map((v) => +(v / k).toFixed(9)).join()})`;
  }
  /** The usual view of the board. */
  private home(): Pose {
    const { eye, back, tilt } = this.s;
    return { x: 0, z: 0, tilt, spin: 0, dist: eye + back, zoom: (eye + back) / eye, home: 1, dx: 0, dy: 0 };
  }

  /** Buildings spring up out of their lots; `start` gives each space its cue. */
  private raise(t: number, start: (space: number, x: number, z: number) => number, dur = 0.5) {
    const pop = (m: THREE.Mesh, space: number) => {
      const u = seg(t, start(space, m.position.x, m.position.z), start(space, m.position.x, m.position.z) + dur);
      m.visible = u > 0;
      m.scale.y = this.rest.get(m)!.y * Math.max(0.001, outBack(u, 2.6));
      this.once(`pop${space}`, u > 0 && space % 4 === 0, () => this.s.sound('pop'));
    };
    this.s.hoods.forEach((m, space) => pop(m, space));
    this.s.corners.forEach((m, side) => pop(m, side * 9));
  }

  /** Pieces fall onto GO one after another. */
  private dropTokens(t: number, start: number, gap: number) {
    const FALL = 0.42;
    this.s.tokens().forEach((tok, i) => {
      const u = seg(t, start + i * gap, start + i * gap + FALL);
      tok.root.visible &&= u > 0;
      tok.ring.visible &&= t > start + i * gap + FALL + 0.3;
      tok.lift.position.y += (1 - u * u) * this.s.w * 0.7;
      this.once(`tok${i}`, u >= 1, () => {
        tok.land();
        this.s.sound('step');
      });
    });
  }

  /** The amounts run up to what everyone starts with. `spin` shows whirling digits on the way. */
  private count(i: number, u: number, spin = false) {
    const c = this.cards[i];
    if (!c.cash) return;
    const n = spin && u > 0 && u < 1 ? Math.floor(1000 + rand(Math.floor(u * 22) + i * 40) * 8999) : c.value * outCubic(u);
    const text = Math.round(n).toLocaleString('en-US');
    if (c.cash.data !== text) c.cash.data = text;
  }
  private barsIn(t: number, at: number) {
    this.bars.forEach((el) => {
      const dock = el.classList.contains('dock');
      const u = seg(t, at + (dock ? 0.15 : 0), at + (dock ? 0.75 : 0.5));
      el.style.opacity = String(Math.min(1, u * 2));
      el.style.transform = u < 1 ? `translateY(${(1 - outBack(u, 1.2)) * (dock ? 110 : -70)}px)` : '';
    });
  }

  // ---------------------------------------------------------------- 1: out of the clouds
  private flyoverFrame(t: number) {
    const { w } = this.s;
    const home = this.home();
    const ARRIVE = 5.3;
    const near = 1 - smoother(seg(t, 1.5, ARRIVE));
    const tall = Math.max(1, (this.vh / this.vw) * 0.72);
    const spin = 200 * (1 - seg(t, -0.6, ARRIVE)) ** 1.9;
    // What it looks at starts out on the near side of the island, and slides in to the middle.
    const side = near ** 1.4 * 0.2 * w;
    const close = { dist: 1.05 * w, zoom: (0.62 * w * tall) / this.vh };
    this.look({
      ...home,
      x: Math.sin(spin * D2R) * side,
      z: Math.cos(spin * D2R) * side,
      spin,
      tilt: lerp(home.tilt, 75, near),
      dist: Math.exp(lerp(Math.log(home.dist), Math.log(close.dist), near)),
      zoom: Math.exp(lerp(Math.log(home.zoom), Math.log(close.zoom), near)),
      home: 1 - near,
      dy: near * this.vh * 0.04,
    });
    const day = 1 - smoother(seg(t, 3.4, 5.1));
    this.sky.style.background = 'linear-gradient(#3f8fd6, #9fd0f2 45%, #f4e6d2 78%, #fbeede)';
    this.sky.style.opacity = String(day);
    this.flyover!.frame(t, day, this.s.camera);
    this.once('wind', true, () => this.s.sound('horn'));

    this.cards.forEach((c, i) => {
      const at = 4.3 + i * 0.16;
      const u = outBack(seg(t, at, at + 0.6), 1.1);
      const from = this.vw > 999 ? -this.vw * 0.5 : (i % 2 ? 1 : -1) * this.vw;
      c.el.style.transform = u === 1 ? '' : `perspective(900px) translateX(${from * (1 - u)}px) rotateY(${(1 - u) * -50 * Math.sign(-from)}deg)`;
      c.el.style.opacity = t > at ? '1' : '0';
      this.count(i, seg(t, at + 0.3, at + 1.3));
      this.once(`card${i}`, t > at, () => this.s.sound('coin'));
    });
    this.dropTokens(t, 5.2, 0.16);
    this.barsIn(t, 5.3);
  }

  // ---------------------------------------------------------------- 2: out of the box
  private unboxFrame(t: number) {
    const { w, puff } = this.s;
    const home = this.home();
    const LAND = 0.7;
    const OPEN = 2.35;
    const fall = seg(t, 0, LAND) ** 2;
    const swing = seg(t, 1.45, OPEN);
    // It is lifted slowly, then falls open under its own weight, with a small bounce.
    const bounce = t > OPEN ? Math.abs(Math.sin((t - OPEN) * 11)) * Math.exp(-(t - OPEN) * 6.5) * 9 : 0;
    const creak = t > 1.1 && t < 1.45 ? Math.sin(seg(t, 1.1, 1.45) * Math.PI) * 7 : 0;
    const angle = 180 * (1 - (0.55 * smoother(swing) + 0.45 * swing ** 3)) - creak + bounce;
    const centered = smoother(seg(t, 1.45, OPEN + 0.1));
    const zoom = lerp(0.3, 1, fall) * lerp(1, 0.94, Math.sin(seg(t, 1.1, OPEN + 0.5) * Math.PI));
    this.look({ ...home, z: (w / 4) * (1 - centered), spin: (1 - fall) * -65, zoom: home.zoom * zoom, home: smoother(seg(t, 2.2, 3.1)), dy: (1 - fall) * -this.vh * 0.2 });
    this.unbox!.fold(angle, 1 - seg(t, OPEN + 0.3, OPEN + 0.8));

    // Tiles on the far half swing with the lid. While it is shut, the near half is under it.
    for (const c of this.tiles) {
      const lid = c.z < -1;
      c.el.style.opacity = t < 1.1 && !lid ? '0' : '1';
      c.el.style.transformOrigin = `50% ${w / 2 - c.top}px`;
      c.el.style.transform = lid && angle > 0.05 ? `rotateX(${-angle}deg)` : '';
    }
    const dust = (n: number, spread: number) => {
      // Blown out from under all four edges.
      const [halfZ, midZ] = t < 1.5 ? [w / 4, w / 4] : [w / 2, 0];
      for (let i = 0; i < n; i++) {
        const [u, v, far] = [rand(i) * 2 - 1, i % 2 ? 1 : -1, 0.5 + rand(i + 50)];
        const [x, z] = i % 4 < 2 ? [u, v] : [v, u];
        puff(x * w * 0.5, 2, midZ + z * halfZ, { n: 1, size: w * (0.03 + rand(i + 90) * 0.05), vel: [x * spread * far, 8, z * spread * far], life: 0.9, opacity: 0.28, color: '#aeb8cc' });
      }
    };
    this.once('drop', t > LAND, () => {
      this.s.sound('thud');
      this.jolt(14);
      dust(90, 190);
    });
    this.once('creak', t > 1.1, () => this.s.sound('click'));
    this.once('slam', t > OPEN, () => {
      this.s.sound('thud');
      this.jolt(9);
      dust(110, 150);
    });

    // The printed picture swells into a landscape, and buildings stand up all the way round from GO.
    const grow = this.rising.userData as Rising;
    grow.uR.value.x = t < OPEN ? 0 : 2.4 * seg(t, OPEN + 0.1, OPEN + 1.5);
    grow.uLow.value = 0.03;
    this.s.land.castShadow = t > OPEN;
    if (this.s.life) this.s.life.visible = t > OPEN + 1.4;
    this.raise(t, (space) => OPEN + 0.2 + space * 0.034);

    // Score cards are dealt from the middle of the board.
    this.cards.forEach((c, i) => {
      const at = 3.3 + i * 0.2;
      const u = seg(t, at, at + 0.6);
      const e = outCubic(u);
      const arc = Math.sin(Math.PI * e) * -60;
      c.el.style.opacity = u > 0 ? '1' : '0';
      c.el.style.transform = u < 1 ? `perspective(1200px) translate(${c.dx * (1 - e)}px, ${c.dy * (1 - e) + arc}px) rotate(${(1 - e) * (i % 2 ? 400 : -400)}deg) rotateY(${(1 - e) * 180}deg) scale(${lerp(0.25, 1, e)})` : '';
      this.count(i, seg(t, at + 0.5, at + 1.4));
      this.once(`deal${i}`, u > 0, () => this.s.sound('tick'));
      this.once(`cash${i}`, u >= 1, () => this.s.sound('coin'));
    });
    this.dropTokens(t, 4.4, 0.16);
    this.barsIn(t, 4.7);
  }

  // ---------------------------------------------------------------- 3: roll of the dice
  private diceFrame(t: number) {
    const { w, puff } = this.s;
    const home = this.home();
    const settle = smoother(seg(t, 0.9, 3.4));
    this.look({ ...home, tilt: lerp(46, home.tilt, settle), spin: lerp(-24, 0, settle), zoom: home.zoom * lerp(0.9, 1, settle), home: smoother(seg(t, 1.5, 2.9)) });
    const hits = this.dice!.frame(t);
    hits.forEach(({ x, z, at, power }, i) =>
      this.once(`hit${i}`, t >= at, () => {
        this.s.sound(power > 0.5 ? 'thud' : 'step');
        this.jolt(13 * power);
        puff(x, 4, z, { n: Math.round(6 + 14 * power), ring: true, size: w * 0.05 * power, spread: w * 0.5 * power, up: 6, life: 0.7, color: '#ffe3a1' });
      }),
    );
    const [a, b] = hits.filter((h) => h.power === 1);
    const SPEED = 0.62 * w; // px the wave travels in a second, at first
    const reach = (at: number) => (t < at ? 0 : SPEED * ((t - at) + 0.55 * (t - at) ** 2));
    const arrives = (x: number, z: number) =>
      Math.min(...[a, b].map((h) => h.at + (Math.sqrt(1 + (2.2 * Math.hypot(x - h.x, z - h.z)) / SPEED) - 1) / 1.1));

    const grow = this.rising.userData as Rising;
    const unit = this.s.land.scale.x;
    grow.uA.value.set(a.x / unit, a.z / unit);
    grow.uB.value.set(b.x / unit, b.z / unit);
    grow.uR.value.set(reach(a.at) / unit, reach(b.at) / unit);
    grow.uLow.value = 0.02;
    grow.uDark.value = 1;
    this.s.land.castShadow = t > a.at;
    if (this.s.life) this.s.life.visible = t > 2.2;

    for (const c of this.tiles) {
      const at = arrives(c.x, c.z);
      const u = seg(t, at, at + 0.5);
      const e = outBack(u);
      c.el.style.opacity = String(lerp(0.12, 1, Math.min(1, u * 2.5)));
      c.el.style.transform = u < 1 ? `translateZ(${Math.sin(Math.PI * u) * w * 0.09}px) rotateX(${(1 - e) * -180}deg) scale(${lerp(0.7, 1, e)})` : '';
    }
    this.raise(t, (_, x, z) => arrives(x, z) + 0.22);

    // Score cards are stamped down hard, and their amounts spin like a fruit machine.
    this.cards.forEach((c, i) => {
      const at = 2.35 + i * 0.22;
      const u = seg(t, at, at + 0.2);
      const after = t - at - 0.2;
      const wobble = after > 0 ? Math.sin(after * 38) * Math.exp(-after * 9) * 2.2 * (i % 2 ? -1 : 1) : 0;
      c.el.style.opacity = String(Math.min(1, u * 3));
      c.el.style.transform = after < 1 ? `rotate(${(1 - u) * (i % 2 ? 14 : -14) + wobble}deg) scale(${lerp(1.8, 1, u * u)})` : '';
      this.count(i, seg(t, at + 0.15, at + 1.05), true);
      this.once(`stamp${i}`, u >= 1, () => {
        this.s.sound('thud');
        this.jolt(5);
      });
      this.once(`cash${i}`, t > at + 1.05, () => this.s.sound('coin'));
    });
    this.once('poof', t > Dice.LEAVE + 0.42, () => {
      this.s.sound('kaching');
      for (const [x, z] of this.dice!.spots) puff(x, w * 0.12, z, { n: 14, size: w * 0.03, spread: w * 0.45, up: 40, life: 0.8, color: '#ffd766' });
    });
    this.dropTokens(t, 3.7, 0.16);
    this.barsIn(t, 3.9);
  }
}

// -------------------------------------------------------------------- landscape that grows
interface Rising {
  /** Two points it grows from and how far each has got, in landscape units. */
  uA: { value: THREE.Vector2 };
  uB: { value: THREE.Vector2 };
  uR: { value: THREE.Vector2 };
  /** Height where it has yet to grow, and whether it is dark there too. */
  uLow: { value: number };
  uDark: { value: number };
}
function risingMaterial() {
  const m = material.clone();
  const u: Rising = {
    uA: { value: new THREE.Vector2() },
    uB: { value: new THREE.Vector2() },
    uR: { value: new THREE.Vector2(9, 9) },
    uLow: { value: 1 },
    uDark: { value: 0 },
  };
  m.userData = u;
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nuniform vec2 uA; uniform vec2 uB; uniform vec2 uR; uniform float uLow; varying float vGrown;')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        float front = max(uR.x - distance(position.xz, uA), uR.y - distance(position.xz, uB));
        vGrown = clamp(front / 0.5, 0.0, 1.0);
        float g = vGrown - 1.0;
        transformed.y *= mix(uLow, 1.0, 1.0 + 3.4 * g * g * g + 2.4 * g * g);`,
      );
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uDark; varying float vGrown;')
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        diffuseColor.rgb = mix(diffuseColor.rgb, mix(vec3(0.008, 0.02, 0.055), diffuseColor.rgb, smoothstep(0.1, 0.5, vGrown)), uDark);`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        totalEmissiveRadiance += uDark * vec3(1.0, 0.62, 0.16) * 1.6 * smoothstep(0.0, 0.12, vGrown) * (1.0 - smoothstep(0.12, 0.45, vGrown));`,
      );
  };
  return m;
}

// -------------------------------------------------------------------- 1: island and clouds
class Flyover {
  private clouds: { s: THREE.Sprite; a: number; x: number; y: number; z: number; drift: number }[] = [];

  constructor(props: THREE.Group, private w: number) {
    props.add(this.rock());
    // The page's tiles can't hide what is below them in 3D, so an unseen sheet does it for them.
    const sheet = new THREE.Mesh(new THREE.PlaneGeometry(w * 0.994, w * 0.994), new THREE.MeshBasicMaterial({ colorWrite: false }));
    sheet.rotation.x = -Math.PI / 2;
    sheet.position.y = -0.5;
    sheet.renderOrder = -1;
    props.add(sheet);
    const puffs = cloudTexture();
    // Banks of cloud all round and below the island, and a few in the way at the start.
    const bank = (x: number, y: number, z: number, size: number, n: number, seed: number) => {
      for (let i = 0; i < n; i++) {
        const r = (k: number) => rand(seed * 17 + i * 3.1 + k) - 0.5;
        const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: puffs, transparent: true, depthWrite: false, fog: false, rotation: r(5) * 6, color: y < -0.2 ? '#eef4fb' : '#ffffff' }));
        s.scale.setScalar(size * w * (0.7 + rand(seed + i * 7.7) * 0.7));
        props.add(s);
        this.clouds.push({ s, a: 0.55 + rand(seed + i) * 0.35, x: (x + r(1) * size * 1.7) * w, y: (y + r(2) * size * 0.35) * w, z: (z + r(3) * size * 1.7) * w, drift: (0.01 + rand(seed + 3) * 0.02) * w });
      }
    };
    for (let i = 0; i < 22; i++) {
      const a = (i / 22) * Math.PI * 2 + rand(i) * 0.2;
      const r = 1.1 + rand(i + 40) * 1.0;
      bank(Math.sin(a) * r, -0.42 - rand(i + 9) * 0.25, Math.cos(a) * r, 0.62, 5, i + 1);
    }
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * Math.PI * 2;
      bank(Math.sin(a) * 1.75, 0.28 + rand(i + 70) * 0.35, Math.cos(a) * 1.75, 0.3, 4, i + 60);
    }
    // The camera starts inside these: spin 170 degrees or so, a board's width out.
    for (let i = 0; i < 5; i++) {
      const a = (168 - i * 17) * D2R;
      bank(Math.sin(a) * (1.0 - i * 0.02), 0.27 - i * 0.03, Math.cos(a) * (1.0 - i * 0.02), 0.3 - i * 0.035, 5 - i, i + 90);
    }
  }

  /** The island's underside. It narrows all the way down, so the board always covers what it should. */
  private rock() {
    const { w } = this;
    const around = 72;
    const rings = [[0.497, 0], [0.497, -0.022], [0.47, -0.05], [0.41, -0.11], [0.32, -0.19], [0.2, -0.29], [0.07, -0.42], [0.0, -0.47]];
    const pos: number[] = [];
    const col: number[] = [];
    const point = (r: number, i: number) => {
      const [half, y] = rings[r];
      const a = (i / around) * Math.PI * 2;
      const [c, s] = [Math.cos(a), Math.sin(a)];
      // Square at the top, rounder and rougher further down.
      const square = half / Math.max(Math.abs(c), Math.abs(s));
      const rough = r < 2 ? 1 : 0.86 + rand((i % around) * 3.7 + r * 11) * 0.22;
      const d = lerp(square, half, Math.min(1, r / 5)) * rough;
      return [c * d * w, (y - (r > 1 ? rand((i % around) + r * 31) * 0.035 : 0)) * w, s * d * w];
    };
    const colors = ['#1b2c55', '#6fa04f', '#8a6a48', '#7a5c42', '#6b5140', '#5c4738', '#4c3b31'].map((c) => new THREE.Color(c));
    for (let r = 0; r + 1 < rings.length; r++)
      for (let i = 0; i < around; i++) {
        const [a, b, c, d] = [point(r, i), point(r, i + 1), point(r + 1, i), point(r + 1, i + 1)];
        for (const p of [a, b, c, b, d, c]) {
          pos.push(...p);
          colors[r].toArray(col, col.length);
        }
      }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.computeVertexNormals();
    return new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, flatShading: true }));
  }

  frame(t: number, day: number, camera: THREE.Camera) {
    for (const c of this.clouds) {
      c.s.position.set(c.x + c.drift * t, c.y, c.z);
      // Thin out just in front of the lens, so flying through is soft.
      const far = c.s.position.distanceTo(camera.position) / this.w;
      c.s.material.opacity = c.a * day * clamp01((far - 0.03) / 0.16);
      c.s.visible = c.s.material.opacity > 0.01;
    }
  }
}
let cloudTex: THREE.Texture | null = null;
function cloudTexture() {
  if (cloudTex) return cloudTex;
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const x = c.getContext('2d')!;
  for (let i = 0; i < 16; i++) {
    const [px, py, r] = [64 + (rand(i) - 0.5) * 56, 64 + (rand(i + 20) - 0.5) * 50, 20 + rand(i + 40) * 16];
    const g = x.createRadialGradient(px, py, 0, px, py, r);
    g.addColorStop(0, 'rgba(255,255,255,.55)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    x.fillStyle = g;
    x.fillRect(0, 0, 128, 128);
  }
  return (cloudTex = new THREE.CanvasTexture(c));
}

// -------------------------------------------------------------------- 2: folding board
class Unbox {
  private lid = new THREE.Group();
  private backing: HTMLElement[];
  private halves: THREE.Mesh[];
  private planes = [new THREE.Plane(new THREE.Vector3(0, 0, 1), 0), new THREE.Plane(new THREE.Vector3(0, 0, -1), 0)];
  private card: THREE.MeshStandardMaterial[] = [];

  constructor(props: THREE.Group, board: HTMLElement, private land: THREE.Mesh, w: number) {
    const thick = w * 0.016;
    const edge = new THREE.MeshStandardMaterial({ color: '#d8c9a3', roughness: 0.9, transparent: true });
    const cover = new THREE.MeshStandardMaterial({ map: coverTexture(), roughness: 0.55, transparent: true });
    const none = new THREE.MeshBasicMaterial({ visible: false });
    this.card = [edge, cover];
    const half = (far: boolean) => {
      // Sides in three's order: +x, -x, +y, -y, +z, -z. No top, where the page's tiles are, and no hinge.
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, thick, w / 2), [edge, edge, none, cover, far ? none : edge, far ? edge : none]);
      m.position.set(0, -thick / 2 - 0.5, far ? -w / 4 : w / 4);
      return m;
    };
    this.lid.add(half(true));
    props.add(this.lid, half(false));

    // The landscape in two pieces, cut along the fold. It lies flat, as if printed, until the board is open.
    this.halves = this.planes.map((p, i) => {
      const m = new THREE.Mesh(land.geometry, material.clone());
      (m.material as THREE.Material).clippingPlanes = [p];
      m.scale.set(land.scale.x, land.scale.x * 0.03, land.scale.x);
      (i ? this.lid : props).add(m);
      return m;
    });

    // The page's own frame can't fold, so two pieces stand in for it.
    this.backing = [0, 1].map((i) => {
      const d = document.createElement('div');
      d.className = `intro-half ${i ? 'near' : 'far'}`;
      board.prepend(d);
      return d;
    });
  }

  fold(angle: number, card: number) {
    this.lid.rotation.x = angle * D2R;
    this.lid.updateMatrixWorld();
    this.planes[1].normal.set(0, 0, -1).applyAxisAngle(new THREE.Vector3(1, 0, 0), angle * D2R);
    this.backing[0].style.transform = `rotateX(${-angle}deg) translateZ(-1px)`;
    this.backing[1].style.opacity = angle > 176 ? '0' : '1';
    for (const m of this.card) {
      m.opacity = card;
      m.visible = card > 0;
    }
    const open = angle < 0.05;
    this.halves.forEach((m) => (m.visible = !open));
    this.land.visible = open;
  }
  dispose() {
    this.land.visible = true;
    this.backing.forEach((d) => d.remove());
    // The geometry belongs to the landscape.
    this.halves.forEach((m) => {
      m.removeFromParent();
      (m.material as THREE.Material).dispose();
    });
  }
}
/** The back of the board, seen while it is folded. */
function coverTexture() {
  const c = document.createElement('canvas');
  [c.width, c.height] = [1400, 700];
  const x = c.getContext('2d')!;
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  const draw = (img?: HTMLImageElement) => {
    const g = x.createRadialGradient(700, 330, 60, 700, 350, 800);
    g.addColorStop(0, '#c2392c');
    g.addColorStop(1, '#6f1712');
    x.fillStyle = g;
    x.fillRect(0, 0, 1400, 700);
    // Rays behind the logo.
    x.save();
    x.translate(700, 350);
    x.fillStyle = 'rgba(255,214,120,.09)';
    for (let i = 0; i < 24; i++) {
      x.rotate(Math.PI / 12);
      x.beginPath();
      x.moveTo(0, 0);
      x.lineTo(900, -55);
      x.lineTo(900, 55);
      x.fill();
    }
    x.restore();
    x.strokeStyle = '#f5c84c';
    for (const [inset, width] of [[30, 9], [52, 3]]) {
      x.lineWidth = width;
      x.beginPath();
      x.roundRect(inset, inset, 1400 - inset * 2, 700 - inset * 2, 26);
      x.stroke();
    }
    if (img) {
      const h = 540;
      const w = (h * 800) / 614;
      x.drawImage(img, 700 - w / 2, 350 - h / 2, w, h);
    }
    tex.needsUpdate = true;
  };
  draw();
  const img = new Image();
  img.onload = () => draw(img);
  img.src = logo;
  return tex;
}

// -------------------------------------------------------------------- 3: dice
interface Hop {
  /** When and where it touches down, in seconds and board widths, and how high it flew before that. */
  at: number;
  x: number;
  z: number;
  high: number;
}
class Dice {
  static readonly LEAVE = 3.0;
  private size: number;
  private throws: { mesh: THREE.Mesh; hops: Hop[]; axis: THREE.Vector3; face: THREE.Quaternion; yaw: number }[];

  constructor(props: THREE.Group, private w: number) {
    this.size = w * 0.115;
    const geo = dieGeometry();
    const mats = [1, 6, 2, 5, 3, 4].map((n) => new THREE.MeshStandardMaterial({ map: pips(n), roughness: 0.32 }));
    const roll = (hops: Hop[], face: THREE.Euler, yaw: number) => {
      const mesh = new THREE.Mesh(geo.clone(), mats);
      mesh.castShadow = true;
      mesh.scale.setScalar(this.size);
      props.add(mesh);
      const [a, b] = [hops[0], hops[hops.length - 1]];
      const axis = new THREE.Vector3(0, 1, 0).cross(new THREE.Vector3(b.x - a.x, 0, b.z - a.z).normalize());
      return { mesh, hops, axis, face: new THREE.Quaternion().setFromEuler(face), yaw };
    };
    this.throws = [
      roll([{ at: 0, x: -0.75, z: -0.85, high: 0 }, { at: 0.75, x: -0.2, z: -0.2, high: 0.55 }, { at: 1.25, x: -0.13, z: -0.06, high: 0.24 }, { at: 1.58, x: -0.1, z: 0.01, high: 0.1 }, { at: 1.8, x: -0.085, z: 0.04, high: 0.035 }], new THREE.Euler(0, 0, -Math.PI / 2), 0.35),
      roll([{ at: 0.2, x: 0.95, z: -0.6, high: 0 }, { at: 1.02, x: 0.27, z: -0.1, high: 0.6 }, { at: 1.5, x: 0.17, z: -0.03, high: 0.22 }, { at: 1.82, x: 0.12, z: 0.0, high: 0.09 }, { at: 2.03, x: 0.095, z: 0.02, high: 0.03 }], new THREE.Euler(0, 0, -Math.PI / 2), -0.3),
    ];
  }
  get spots() {
    return this.throws.map(({ hops }) => {
      const p = hops[hops.length - 1];
      return [p.x * this.w, p.z * this.w];
    });
  }

  /** Pose both dice, and list every time one hits the board. */
  frame(t: number) {
    const { w, size } = this;
    const leave = seg(t, Dice.LEAVE, Dice.LEAVE + 0.45);
    for (const { mesh, hops, axis, face, yaw } of this.throws) {
      const n = hops.length - 1;
      let i = 1;
      while (i < n && t > hops[i].at) i++;
      const [a, b] = [hops[i - 1], hops[i]];
      const u = seg(t, a.at, b.at);
      // Quarter turns left to go at each landing: it hits on edges first, and comes to rest flat.
      const turnsAt = (k: number) => (n - k) * (k === 0 ? 1.6 : 1) * (Math.PI / (k === n - 1 ? 2 : 1.3334));
      const left = lerp(turnsAt(i - 1), turnsAt(i), u);
      // First from above the window, then in arcs.
      const y = i === 1 ? lerp(0.9, 0, u * u) : 4 * b.high * u * (1 - u);
      const tip = Math.abs(Math.sin(2 * left)) * 0.2;
      mesh.position.set(lerp(a.x, b.x, u) * w, y * w + size * (0.5 + tip) + Math.sin(leave * Math.PI * 0.6) * w * 0.14, lerp(a.z, b.z, u) * w);
      mesh.quaternion.setFromAxisAngle(axis, -left).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw + leave * leave * 9)).multiply(face);
      mesh.scale.setScalar(size * (1 + leave * 0.35) * (1 - seg(leave, 0.75, 1)));
      mesh.visible = t >= hops[0].at && leave < 1;
    }
    return this.throws.flatMap(({ hops }) => hops.slice(1).map((h, k) => ({ x: h.x * w, z: h.z * w, at: h.at, power: [1, 0.45, 0.22, 0.12][k] })));
  }
}
/** A cube with rounded edges, one unit across, a material group for each face. */
function dieGeometry() {
  const g = new THREE.BoxGeometry(1, 1, 1, 10, 10, 10);
  const p = g.getAttribute('position');
  const n = g.getAttribute('normal');
  const R = 0.17;
  const v = new THREE.Vector3();
  const core = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    core.copy(v).clampScalar(-0.5 + R, 0.5 - R);
    v.sub(core).normalize();
    n.setXYZ(i, v.x, v.y, v.z);
    v.multiplyScalar(R).add(core);
    p.setXYZ(i, v.x, v.y, v.z);
  }
  return g;
}
function pips(n: number) {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const x = c.getContext('2d')!;
  x.fillStyle = '#fbf6ea';
  x.fillRect(0, 0, 256, 256);
  const [l, m, h] = [68, 128, 188];
  const spots: Record<number, number[][]> = { 1: [[m, m]], 2: [[l, l], [h, h]], 3: [[l, l], [m, m], [h, h]], 4: [[l, l], [l, h], [h, l], [h, h]], 5: [[l, l], [l, h], [h, l], [h, h], [m, m]], 6: [[l, l], [l, m], [l, h], [h, l], [h, m], [h, h]] };
  for (const [a, b] of spots[n]) {
    x.fillStyle = n === 1 ? '#c2392c' : '#1d1a18';
    x.beginPath();
    x.arc(a, b, n === 1 ? 32 : 23, 0, 7);
    x.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}
