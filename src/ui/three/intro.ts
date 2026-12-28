import * as THREE from 'three';
import type { Sfx } from '../sound';
import { paced } from '../speed';

/**
 * How the board and the scoreboard make their entrance when a new game starts: out of the clouds, half
 * way round the board as a floating island, then up to its usual place while the score tiles swing in.
 *
 * Everything is a function of one clock, so it can be hurried, slowed down and filmed. For the length
 * of the entrance the 3D canvas covers the whole window, and the page's own tiles are laid under it
 * with a matrix, as in a street-level drive. The last frame matches the resting board exactly.
 */

/** The parts of the 3D scene an entrance may move. */
export interface IntroStage {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  land: THREE.Object3D;
  /** Every piece, in turn order. */
  tokens: () => { root: THREE.Object3D; lift: THREE.Object3D; ring: THREE.Object3D; size: number; land: () => void }[];
  sound: (s: Sfx) => void;
  /** The island and its clouds, one unit across. The entrance uses it up. */
  island: Island;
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

/** In seconds, at normal speed. */
const LENGTH = 6.4;
/** The camera is home by now. */
const ARRIVE = 5.3;
/** Most pixels to draw per frame: a big sharp screen gets a slightly softer picture that keeps moving. */
const MAX_PIXELS = 3_200_000;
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
  /** Where the target sits: 0 the middle of the window, 1 the board's own place. Then a nudge down, in px. */
  home: number;
  dy: number;
}

export class Intro {
  private t = 0;
  private hurry = false;
  private marks = new Set<string>();
  private props = new THREE.Group();
  private vw = window.innerWidth;
  private vh = window.innerHeight;
  /** The board's top-left corner in the window, before it is tilted. */
  private bx: number;
  private by: number;
  private cards: { el: HTMLElement; cash: Text | null; value: number }[];
  private center: HTMLElement;
  private bars: HTMLElement[];
  private canvas: HTMLCanvasElement;
  private sky: HTMLElement;
  private island: Island;

  constructor(
    private s: IntroStage,
    private stage: HTMLElement,
    private board: HTMLElement,
  ) {
    const game = stage.closest<HTMLElement>('.game') ?? document.body;
    window.scrollTo(0, 0);
    const at = stage.getBoundingClientRect();
    this.bx = at.left;
    this.by = at.top + parseFloat(getComputedStyle(board).marginTop);
    const { w } = s;
    this.center = board.querySelector<HTMLElement>('.board-center')!;
    this.center.style.opacity = '0'; // the canvas is above it until the end
    this.bars = [...game.querySelectorAll<HTMLElement>('.topbar, .dock')];
    this.cards = [...game.querySelectorAll<HTMLElement>('.players .player')].map((el) => {
      // The amount is the last bit of text in the rolling number, after the M.
      const cash = [...(el.querySelector('.rolling')?.childNodes ?? [])].filter((n) => n.nodeType === 3).pop() as Text | undefined;
      return {
        el,
        cash: cash ?? null,
        value: Number(cash?.data.replace(/\D/g, '') ?? 0),
      };
    });

    // The canvas and the sky fill the window for now.
    this.canvas = s.renderer.domElement;
    this.sky = stage.querySelector<HTMLElement>('.drive-sky')!;
    for (const el of [this.canvas, this.sky])
      Object.assign(el.style, { left: `${-at.left}px`, top: `${-at.top}px`, right: 'auto', bottom: 'auto', margin: '0', width: `${this.vw}px`, height: `${this.vh}px` });
    s.renderer.setPixelRatio(Math.min(s.renderer.getPixelRatio(), Math.sqrt(MAX_PIXELS / (this.vw * this.vh))));
    s.renderer.setSize(this.vw, this.vh, false);
    stage.classList.add('on-street');

    s.scene.add(s.land, this.props);
    this.island = s.island;
    this.island.root.scale.setScalar(w);
    this.props.add(this.island.root);
  }

  /** Move on by `dt` seconds. Returns false when the entrance is over. */
  step(dt: number) {
    this.t += dt * (this.hurry ? HURRY : 1);
    if (this.t >= LENGTH) return false;
    this.frame(this.t);
    return true;
  }
  skip() {
    this.hurry = true;
  }

  /** Put everything back as the game expects it. The scene resets its own camera and canvas. */
  finish() {
    const { s } = this;
    s.land.removeFromParent();
    this.props.removeFromParent();
    this.island.dispose();
    s.camera.clearViewOffset();
    for (const el of [this.canvas, this.sky]) for (const k of ['left', 'top', 'right', 'bottom', 'margin', 'width', 'height', 'opacity', 'background']) el.style.removeProperty(k);
    this.stage.classList.remove('on-street');
    for (const el of [this.board, this.center, ...this.bars, ...this.cards.map((c) => c.el)])
      for (const k of ['transform', 'opacity']) el.style.removeProperty(k);
    for (const c of this.cards) if (c.cash) c.cash.data = c.value.toLocaleString('en-US');
    // Last of all, whose turn it is.
    this.center.animate([{ opacity: 0, transform: 'scale(0.6)' }, { opacity: 1, transform: 'scale(1.06)', offset: 0.6 }, { transform: 'none' }], { duration: paced(420), easing: 'ease-out' });
  }

  // ---------------------------------------------------------------- pieces of the show
  private once(key: string, when: boolean, fn: () => void) {
    if (!when || this.marks.has(key)) return;
    this.marks.add(key);
    fn();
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
    const cx = lerp(vw / 2, this.bx + w / 2, p.home);
    const cy = lerp(vh / 2, this.by + w / 2, p.home) + p.dy;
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
    return { x: 0, z: 0, tilt, spin: 0, dist: eye + back, zoom: (eye + back) / eye, home: 1, dy: 0 };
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

  /** The amounts run up to what everyone starts with. */
  private count(i: number, u: number) {
    const c = this.cards[i];
    if (!c.cash) return;
    const text = Math.round(c.value * outCubic(u)).toLocaleString('en-US');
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

  // ---------------------------------------------------------------- frame
  private frame(t: number) {
    const { w } = this.s;
    const home = this.home();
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
    this.island.frame(t, day, this.s.camera);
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
}

// -------------------------------------------------------------------- island and clouds
/** What the board floats on and in, made for a board one unit across. */
export class Island {
  readonly root = new THREE.Group();
  private clouds: { s: THREE.Sprite; a: number; x: number; y: number; z: number; drift: number }[] = [];

  constructor() {
    const props = this.root;
    props.add(this.rock());
    // The page's tiles can't hide what is below them in 3D, so an unseen sheet does it for them.
    const sheet = new THREE.Mesh(new THREE.PlaneGeometry(0.994, 0.994), new THREE.MeshBasicMaterial({ colorWrite: false }));
    sheet.rotation.x = -Math.PI / 2;
    sheet.position.y = -0.0006;
    sheet.renderOrder = -1;
    props.add(sheet);
    const puffs = cloudTexture();
    // Banks of cloud all round and below the island, and a few in the way at the start.
    const bank = (x: number, y: number, z: number, size: number, n: number, seed: number) => {
      for (let i = 0; i < n; i++) {
        const r = (k: number) => rand(seed * 17 + i * 3.1 + k) - 0.5;
        const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: puffs, transparent: true, depthWrite: false, fog: false, rotation: r(5) * 6, color: y < -0.2 ? '#eef4fb' : '#ffffff' }));
        s.scale.setScalar(size * (0.7 + rand(seed + i * 7.7) * 0.7));
        props.add(s);
        this.clouds.push({ s, a: 0.55 + rand(seed + i) * 0.35, x: x + r(1) * size * 1.7, y: y + r(2) * size * 0.35, z: z + r(3) * size * 1.7, drift: 0.01 + rand(seed + 3) * 0.02 });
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
      return [c * d, y - (r > 1 ? rand((i % around) + r * 31) * 0.035 : 0), s * d];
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

  dispose() {
    this.root.removeFromParent();
    this.root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) m.geometry.dispose();
      if (m.isMesh || (o as THREE.Sprite).isSprite) [m.material].flat().forEach((x) => x.dispose());
    });
  }

  frame(t: number, day: number, camera: THREE.Camera) {
    const eye = this.root.worldToLocal(camera.position.clone());
    for (const c of this.clouds) {
      c.s.position.set(c.x + c.drift * t, c.y, c.z);
      // Thin out just in front of the lens, so flying through is soft.
      const far = c.s.position.distanceTo(eye);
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
