import * as THREE from 'three';
import { hoodModel, material, parkModel } from './hoods';
import { dressUp, homes, pale, wind } from './surfaces';
import { FAR_FOG, SKY, LAP, Scenery, StreetDrive, at as roadAt, cornerModel, driveMs, routeTo, type Home, type TokenKind } from './drive';
import { BOARD, DEED_SPACE, SET_MEMBERS, type ColorSet } from '../../data/game';
import type { Sfx } from '../sound';
import { IDEAS, SPOT, type Idea } from './jailIdeas';
import { PACE, TRAVEL } from '../speed';
import { landInSteps, landModel, type Land } from './land';
import { Intro, Island } from './intro';
import { LifeLayer } from './life';
import { PARTY, BlockParty, type Street } from './party';
import { Fireworks, type Party } from './celebrate';
import { foldGear, glowTexture, houseModel, jailModel, puffTexture, tokenModel } from './models';

/**
 * The 3D layer over the board. A perspective camera looks down at the same tilt as the DOM board, so the
 * ground plane (y = 0) lines up pixel-for-pixel with the DOM board underneath: one world
 * unit is one CSS pixel, x to the right, z downwards on screen. Lifting a token towards the
 * camera makes it larger and shows its sides, which is where the depth comes from.
 *
 * Motion techniques, per vehicle:
 * - Car: drives along the ground. Body pitches back on launch and dives on braking
 *   (weight transfer), rolls out of corners, wheels spin, small bumps between spaces,
 *   exhaust puffs on launch.
 * - Ship: sails with a slow bob and roll, the bow rises as it gets going, foam wake behind.
 * - Jet: takes off, banks into every corner, leaves a contrail, flares and touches down.
 * - Helicopter: rotor spins up first (anticipation), lifts, tilts nose-down to fly forward,
 *   blows a ring of dust on take-off and landing.
 * All of it is driven by damped springs for squash and stretch and follow-through.
 */

export interface TokenInfo {
  id: number;
  token: string;
  color: string;
  current: boolean;
  /** Board space the token stands on, and the heading (deg, screen space) it rests at. */
  space: number;
  facing: number;
  /** Screen-space centre and diameter of the token's slot, relative to the board. */
  x: number;
  y: number;
  size: number;
  visible: boolean;
  jailed?: boolean;
}

/** The color strip a neighborhood stands on. `turn` (deg) points its front outward, 0 = towards the viewer. */
export interface Lot {
  space: number;
  /** null on Event and Location spaces, which get trees. */
  deed: number | null;
  x: number;
  y: number;
  /** Length along the edge of the board, and depth across it. */
  along: number;
  deep: number;
  turn: number;
}

/** How a property's tile has moved while an Event card is being played, for its building to follow. */
export interface Slide {
  space: number;
  dx: number;
  dy: number;
  scale: number;
  opacity: number;
}

/** One frame of a street-level drive, for the page to line the flat board up with. */
export interface DriveFrame {
  /** 0 at the board, 1 at street level. */
  near: number;
  /** CSS transform for the board element (origin at its top-left corner), or null while it is out of sight. */
  board: string | null;
  /** Whether the 3D landscape has taken over from its picture. */
  land: boolean;
}

/** How the board is seen. Must match the CSS transform on `.board` (see boardView in BoardFx). */
export interface View {
  /** Lean back, and spin about the middle, in degrees. */
  tilt: number;
  spin: number;
  /** Eye distance (the CSS perspective) and how far the board is pushed back, in px. */
  eye: number;
  back: number;
  /** Extra canvas around the board, in px, so tall buildings are not cut off. */
  pad: number;
  /** Height of the box around the board, in px: what shows during a drive. */
  shown?: number;
  /** The game is over: evening light, for the celebration behind the scoreboard. */
  dusk?: boolean;
}

export interface Pt {
  x: number;
  y: number;
}

interface Spring {
  x: number;
  v: number;
}
/** Damped spring step (semi-implicit Euler). freq in Hz; zeta 1 = no overshoot. */
function spring(s: Spring, target: number, dt: number, freq: number, zeta: number) {
  const w = 2 * Math.PI * freq;
  // Sub-step so slow frames (or a busy phone) can't make the spring blow up.
  const n = Math.max(1, Math.ceil(dt / (1 / 240)));
  const h = dt / n;
  for (let i = 0; i < n; i++) {
    s.v += (-2 * zeta * w * s.v - w * w * (s.x - target)) * h;
    s.x += s.v * h;
  }
  if (!Number.isFinite(s.x) || !Number.isFinite(s.v)) {
    s.x = target;
    s.v = 0;
  }
}

const clamp01 = (t: number) => Math.min(1, Math.max(0, t));
const smooth = (t: number) => t * t * (3 - 2 * t);
const smoother = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
/** Distance (0..1) along a trip that speeds up over `a`, cruises, then brakes over `b`. */
function trapezoid(u: number, a: number, b: number) {
  const vp = 1 / (1 - a / 2 - b / 2);
  if (u < a) return (vp * u * u) / (2 * a);
  if (u <= 1 - b) return vp * (a / 2 + (u - a));
  const w = u - (1 - b);
  return vp * (a / 2 + (1 - b - a) + w - (w * w) / (2 * b));
}
const D2R = Math.PI / 180;
/** Darkness of shadows on the board. */
const SHADE = 0.42;
/** Time for the tags and the turn panel to fade before a drive, in ms. */
const DRIVE_WAIT = 120;
const baseRatio = () => Math.min(2, window.devicePixelRatio || 1);
/** Most dots to draw for the celebration, whose board is larger than the window. */
const DUSK_DOTS = 4e6;
/** Jet's landing circle, and how long a car or boat takes to cross the board to Jail. */
const CIRCLE = 1500;
const CAR_ACC = 0.3;
/** How each token carries its weight: spring frequency (Hz) and damping. Lower = heavier, more drift. */
const MOMENTUM: Record<string, [number, number]> = { car: [3.4, 0.62], ship: [2.1, 0.78], jet: [2.6, 0.8], helicopter: [2.3, 0.6] };
const CAR_BRAKE = 0.16;
/** After touching down short of its space, the jet rolls to a stop on it. */
const ROLL = 700;
/** The car's burnout before it launches. */
const BURNOUT = 600;
/** Extra time the jet spends on its take-off run and climb-out. */
const TAKEOFF = 600;
/** The padlock sits in the middle of the Jail square (offset so lock + shackle are centred). */
const LOCK_Z = -0.1;
const JAIL_DRIVE = 950;
/** How long a building takes to light up, and to go dark, in seconds. */
const LIGHTS_ON = 1.6;
const LIGHTS_OFF = 0.7;
/** The jail's place among the corner buildings. */
const JAIL_CORNER = 1;
/** Unwrap `to` so that it is the closest angle (deg) to `from`. */
const near = (from: number, to: number) => from + ((((to - from) % 360) + 540) % 360) - 180;

interface Trip {
  pts: Pt[];
  cum: number[];
  length: number;
  fly: boolean;
  circle: number; // jet: time spent circling the destination before landing
  roll: number; // jet: rollout time after touchdown
  cut: number; // jet: distance short of the space where it touches down
  start: number;
  dur: number;
  pre: number; // anticipation before leaving
  post: number; // settle after arriving
  ticks: number; // spaces already passed (for step sounds)
  onDone?: () => void;
  landed: boolean;
  braked?: boolean;
  braking?: boolean;
  stopped?: boolean;
}

interface Tok {
  info: TokenInfo;
  root: THREE.Group; // ground position + heading
  lift: THREE.Group; // height, pitch, bank
  squash: THREE.Group; // squash and stretch
  model: THREE.Group;
  ring: THREE.Mesh;
  heading: Spring;
  px: Spring;
  pz: Spring;
  sq: Spring; // 1 = neutral; <1 squashed
  pitch: Spring;
  bank: Spring;
  rotorSpeed: number;
  trip: Trip | null;
  phase: number;
  lastHeading: number;
  trailClock: number;
  rearPrev: { x: number; z: number }[] | null;
  prevSpeed: number;
  smokeClock: number;
  grow: number;
}

interface Particle {
  sprite: THREE.Sprite;
  vel: THREE.Vector3;
  age: number;
  life: number;
  s0: number;
  s1: number;
  a0: number;
  drag: number;
  rise: number;
}

interface Build {
  group: THREE.Group;
  parts: THREE.Object3D[];
  x: number;
  z: number;
  size: number;
  start: number;
  up: boolean;
  marks: Set<string>;
  smokeClock: number;
  onImpact?: () => void;
  sound: (s: 'pop' | 'thud' | 'down') => void;
}

/** The ring under the piece whose turn it is. */
const ringModel = (color: string) =>
  new THREE.Mesh(new THREE.RingGeometry(0.62, 0.74, 40), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.9, depthWrite: false }));

export class BoardScene {
  readonly renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(50, 1, 1, 5000);
  private sun: THREE.DirectionalLight;
  private sky = new THREE.HemisphereLight('#fff6e8', '#2a3350', 1.5);
  private ground: THREE.Mesh;
  private toks = new Map<number, Tok>();
  private particles: Particle[] = [];
  private builds: Build[] = [];
  private hoods = new Map<number, THREE.Mesh>();
  private landscape: Land | null = null;
  /** People, boats and clouds in the landscape. */
  private alive: LifeLayer | null = null;
  private corners: THREE.Mesh[] = [];
  private hoodHome = new Map<number, { x: number; z: number; sx: number; sy: number; sz: number }>();
  private sliding = false;
  /** Who is home, by deed, and changes still to come: they wait for the piece to get there. */
  private lived = new Set<number>();
  private moving: { deed: number; home: boolean; at: number }[] = [];
  /** Copies of the building material at lower opacities, for tiles that are out of play. */
  private faint = new Map<number, THREE.Material>();
  private scenery: Scenery | null = null;
  private drive: { run: StreetDrive; tok: Tok; wait: number; onDone?: () => void } | null = null;
  /** Made ahead for the entrance. */
  private island: Island | null = null;
  /** Made ahead, and not on a page yet: nothing to draw. */
  private parked = false;
  private intro: { show: Intro; onDone: () => void } | null = null;
  private party: { show: Fireworks; is: Party } | null = null;
  /** Told about every frame of a drive, and null when it is over. */
  onDrive?: (frame: DriveFrame | null) => void;
  private view: View | null = null;
  private slow = { frames: 0, time: 0 };
  private driveRatio = 0;
  private viewKey = '';
  private w = 0;
  private h = 0;
  private raf = 0;
  private last = performance.now();
  private now = 0;
  onStep: () => void = () => {};
  onSound?: (s: 'honk' | 'horn' | 'clank' | 'click' | 'screech' | 'pop' | 'party') => void;
  private cornerSize = 1;
  /** How far the jail building has grown, 0 to 1. */
  private jailUp = 0;
  private jailRig: { g: THREE.Group; mode: 'enter' | 'locked' | 'exit' | 'gone'; start: number; again: boolean; marks: Set<string> } | null = null;
  /** Called every few frames to pick up layout changes the app didn't re-render for. */
  provider?: () => TokenInfo[];
  private frame = 0;
  /** Playback speed (1 = normal): the player's choice, or the Animation Lab's. And pause, for the Lab. */
  timeScale = 1;
  paused = false;
  /** Current scene time in ms; delays passed to build/jail are in scene time. */
  get time() {
    return this.now;
  }

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(baseRatio());
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap; // soft; set outright, or prebuild prepares every material for another kind
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.15;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;

    this.scene.fog = new THREE.Fog(SKY, FAR_FOG, FAR_FOG * 2);
    this.scene.add(this.sky);
    this.sun = new THREE.DirectionalLight('#ffffff', 2.4);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.radius = 4;
    this.sun.shadow.bias = -0.0005;
    this.sun.shadow.normalBias = 0.6;
    this.scene.add(this.sun, this.sun.target);
    const rim = new THREE.DirectionalLight('#8fb8ff', 0.6);
    rim.position.set(600, 400, 600);
    this.scene.add(rim);

    this.ground = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.ShadowMaterial({ opacity: SHADE, depthWrite: false }));
    this.ground.rotation.x = -Math.PI / 2;
    this.ground.receiveShadow = true;
    this.scene.add(this.ground);

    this.loop = this.loop.bind(this);
    this.raf = requestAnimationFrame(this.loop);
  }

  get canvas() {
    return this.renderer.domElement;
  }

  /**
   * Make everything a new game needs before there is a page to show it on, down to one small picture so
   * that the graphics card is ready too. `pause` is called between short pieces of work. The board's own
   * size comes later, with `resize`; `wake` starts the drawing.
   */
  async prebuild(pause: () => Promise<void>, small: boolean) {
    this.parked = true;
    for (const [space, s] of BOARD.entries()) {
      if (space % 9) this.hood(space, s.kind === 'property' ? s.deed : null);
      await pause();
    }
    const work = landInSteps(this.renderer, small);
    for (;;) {
      const { done, value } = work.next();
      if (done) {
        this.landscape = value;
        break;
      }
      await pause();
    }
    this.addCorners();
    await pause();
    this.island = new Island();
    const pieces = new THREE.Group();
    for (const token of ['car', 'ship', 'jet', 'helicopter']) pieces.add(tokenModel(token));
    pieces.add(ringModel('#ffffff'), new THREE.Sprite(new THREE.SpriteMaterial({ map: puffTexture(), transparent: true, depthWrite: false })));
    await pause();
    const size = 128;
    this.resize(size, size, { tilt: 22, spin: 0, eye: size * 5, back: size * 0.19, pad: size * 0.08 });
    const extras = [this.landscape, this.island.root, pieces];
    this.landscape.scale.setScalar(size * 0.37);
    [this.island.root, pieces].forEach((o) => o.scale.setScalar(size));
    this.scene.add(...extras);
    await this.renderer.compileAsync(this.scene, this.camera);
    // One part at a time: the first picture of each is the slow one.
    const parts = this.scene.children.flatMap((o) => (extras.includes(o as THREE.Group) ? o.children : [o])).filter((o) => o.visible && !(o as THREE.Light).isLight);
    parts.forEach((o) => (o.visible = false));
    for (const o of parts) {
      o.visible = true;
      this.renderer.render(this.scene, this.camera);
      o.visible = false;
      await pause();
    }
    parts.forEach((o) => (o.visible = true));
    this.scene.remove(...extras);
    await pause();
    if (this.enliven(document.createElement('canvas'), size * 0.74)) await this.alive!.prepare(this.camera);
  }
  /** Start drawing a board made ahead. */
  wake() {
    this.parked = false;
    this.last = performance.now();
  }

  dispose() {
    this.stopIntro();
    cancelAnimationFrame(this.raf);
    for (const m of this.hoods.values()) m.geometry.dispose();
    for (const m of this.corners) m.geometry.dispose();
    this.alive?.dispose();
    this.landscape?.userData.dispose();
    this.scenery?.dispose();
    this.blockParty?.dispose();
    this.glowGeo.dispose();
    this.island?.dispose();
    this.party?.show.dispose();
    this.renderer.dispose();
  }

  /**
   * Line the 3D ground plane up with the tilted DOM board. CSS perspective is a camera `eye` px in
   * front of the page; here the board stays flat and the camera moves instead, which is the same view.
   */
  /** Returns whether anything changed. */
  resize(w: number, h: number, view: View): boolean {
    const key = [w, h, ...Object.values(view)].join();
    if (key === this.viewKey) return false;
    this.stopDrive();
    this.stopIntro();
    this.viewKey = key;
    this.view = view;
    this.w = w;
    this.h = h;
    const W = w + view.pad * 2;
    const H = h + view.pad * 2;
    this.setRatio(this.ratio());
    this.renderer.setSize(W, H, false);
    this.sun.color.set(view.dusk ? '#ffc9a0' : '#ffffff');
    this.sun.intensity = view.dusk ? 0.6 : 2.4;
    this.sky.color.set(view.dusk ? '#9fb0ea' : '#fff6e8');
    this.sky.intensity = view.dusk ? 0.7 : 1.5;
    const dist = view.eye + view.back;
    const cam = this.camera;
    cam.fov = (2 * Math.atan(H / 2 / view.eye)) / D2R;
    cam.aspect = W / H;
    const tilt = view.tilt * D2R;
    const spin = view.spin * D2R;
    const flat = Math.sin(tilt) * dist;
    cam.position.set(Math.sin(spin) * flat, Math.cos(tilt) * dist, Math.cos(spin) * flat);
    cam.up.set(-Math.sin(spin), 0, -Math.cos(spin));
    cam.near = dist * 0.4;
    cam.far = dist * 1.6;
    cam.lookAt(0, 0, 0);
    cam.updateProjectionMatrix();
    this.ground.scale.set(w, h, 1);
    // Key light from the top-left, like the rest of the UI's shadows.
    this.sun.position.set(-w * 0.5, w, -h * 0.25);
    const sc = this.sun.shadow.camera;
    sc.left = -w * 0.75;
    sc.right = w * 0.75;
    sc.top = h * 0.75;
    sc.bottom = -h * 0.75;
    sc.near = 1;
    sc.far = w * 2.5;
    sc.updateProjectionMatrix();
    return true;
  }

  /**
   * Paint the landscape onto a canvas of its own, which lies under the board's tiles, rent tags and
   * turn panel. It holds still, so it is drawn once per size and costs nothing per frame.
   */
  paintLand(canvas: HTMLCanvasElement, inner: number) {
    this.landscape ??= landModel(this.renderer, inner < 420);
    this.landscape.scale.setScalar(inner / 2);
    const away = [...this.scene.children].filter((o) => o.visible && !(o as THREE.Light).isLight);
    away.forEach((o) => (o.visible = false));
    this.scene.add(this.landscape);
    // One picture, so it can afford twice the dots the screen has, up to 3 each way.
    const ratio = this.renderer.getPixelRatio();
    const most = Math.min(4096, this.renderer.capabilities.maxTextureSize) / Math.max(this.w, this.h, 1);
    this.renderer.setPixelRatio(Math.max(ratio, Math.min(3, ratio * 2, most)));
    this.renderer.render(this.scene, this.camera);
    const src = this.renderer.domElement;
    canvas.width = src.width;
    canvas.height = src.height;
    canvas.getContext('2d')!.drawImage(src, 0, 0);
    this.renderer.setPixelRatio(ratio);
    this.scene.remove(this.landscape);
    away.forEach((o) => (o.visible = true));
    this.renderer.render(this.scene, this.camera);
  }

  /** Bring the landscape to life, on another canvas for just above its picture: `canvas`, or the one it has already. */
  enliven(canvas: HTMLCanvasElement, inner: number): HTMLCanvasElement | null {
    if (!this.landscape || !this.view) return null;
    try {
      this.alive ??= new LifeLayer(canvas, this.landscape.userData.terrain, this.landscape.userData.whole, this.landscape.userData.lake, this.landscape.userData.perches);
    } catch {
      return null; // no second WebGL context: the landscape simply holds still
    }
    this.alive.resize(this.w + this.view.pad * 2, this.h + this.view.pad * 2, this.ratio(), inner / 2);
    this.alive.celebrate(this.view.dusk ? (this.party?.is.color ?? '#f5d90a') : null);
    return this.alive.canvas;
  }
  /** Play one of life's moments now, for screenshots and test clips. */
  moment(name: string) {
    this.alive?.life.play(name);
  }

  /** Put every neighborhood on its lot. Models are built once and moved when the board resizes. */
  setHoods(lots: Lot[]) {
    for (const l of lots) {
      const m = this.hood(l.space, l.deed);
      m.position.set(this.wx(l.x), 0, this.wz(l.y));
      m.rotation.y = l.turn * D2R;
      const k = Math.min(l.along / 2, l.deep);
      m.scale.set(l.along / 2, k, l.deep);
      this.hoodHome.set(l.space, { x: m.position.x, z: m.position.z, sx: m.scale.x, sy: m.scale.y, sz: m.scale.z });
    }
  }

  private hood(space: number, deed: number | null) {
    let m = this.hoods.get(space);
    if (!m) {
      m = deed === null ? parkModel() : hoodModel(deed);
      this.hoods.set(space, m);
      this.scene.add(m);
    }
    return m;
  }

  /** The buildings on the four corner squares. `reach` is their distance from the middle, both ways. */
  setCorners(reach: number, size: number) {
    this.cornerSize = size;
    if (!this.corners.length) this.addCorners();
    this.corners.forEach((m, side) => {
      const turn = -side * 90 * D2R;
      m.position.set(reach, 0, reach).applyAxisAngle(new THREE.Vector3(0, 1, 0), turn);
      m.rotation.y = turn + 45 * D2R; // facing out over the corner
      m.scale.setScalar(size);
    });
  }

  private addCorners() {
    this.corners = [0, 1, 2, 3].map((side) => {
      const m = new THREE.Mesh(cornerModel(side), material);
      m.castShadow = m.receiveShadow = true;
      this.scene.add(m);
      return m;
    });
  }

  /** Move the buildings along with their tiles, or put them all back with null. */
  slideHoods(slides: Slide[] | null) {
    if (!slides && !this.sliding) return;
    this.sliding = !!slides;
    const by = new Map(slides?.map((s) => [s.space, s]));
    for (const [space, m] of this.hoods) {
      const home = this.hoodHome.get(space)!;
      const { dx, dy, scale, opacity } = by.get(space) ?? { dx: 0, dy: 0, scale: 1, opacity: 1 };
      m.position.set(home.x + dx, 0, home.z + dy);
      m.scale.set(home.sx * scale, home.sy * scale, home.sz * scale);
      m.material = this.fainter(opacity);
      m.castShadow = opacity > 0.6;
    }
    this.corners.forEach((m) => (m.material = this.fainter(slides ? 0.3 : 1)));
  }
  /** Light from the windows, on the ground around a house. */
  private glow(m: THREE.Mesh, deed: number) {
    let g = this.glows.get(deed);
    if (!g) {
      g = new THREE.Mesh(this.glowGeo, new THREE.MeshBasicMaterial({ map: glowTexture(), color: '#ffd27a', transparent: true, depthWrite: false, toneMapped: false }));
      g.renderOrder = -1;
      this.glows.set(deed, g);
      this.scene.add(g);
    }
    const lit = homes.value[deed];
    g.visible = m.visible && lit > 0 && !this.drive;
    if (!g.visible) return;
    (g.material as THREE.MeshBasicMaterial).opacity = 0.5 * lit * (m.material as THREE.Material).opacity;
    g.position.copy(m.position).setY(0.4);
    g.rotation.y = m.rotation.y;
    g.scale.set(m.scale.x * 2.7, 1, m.scale.z * 1.9);
  }
  /**
   * A block party in the streets of one color group. `delay` is in scene time. `onEnd` is for what
   * comes next; it isn't called if the party is called off (by an undo, or the end of the game).
   */
  throwParty(color: ColorSet, delay: number, onEnd?: () => void) {
    this.parties.push({ color, start: this.now + delay, t: 0, onEnd });
  }
  private parties: { color: ColorSet; start: number; t: number; onEnd?: () => void }[] = [];
  private blockParty: BlockParty | null = null;
  /** 1 while there is a party to look at, and 0 while the board is busy with something else. */
  private partySeen = 0;
  private prepareParty() {
    if (!this.blockParty) this.scene.add((this.blockParty = new BlockParty()).mesh);
    return this.blockParty;
  }
  private stepBlockParty(dt: number) {
    const p = this.parties[0];
    if (!p || p.start > this.now) return;
    const party = this.prepareParty();
    const busy = !!this.drive || this.sliding;
    this.partySeen = clamp01(this.partySeen + (busy ? -dt : dt) / 0.2);
    if (busy && !this.partySeen) {
      // Someone moved on. If there was much left to see, it starts over when they get there.
      // If not, it ends then, so that what comes next is seen.
      p.t = p.t > PARTY * 0.5 ? PARTY : 0;
      party.mesh.visible = false;
      return;
    }
    if (!p.t && !busy) this.onSound?.('party');
    p.t += dt;
    party.show(p.t, p.color, this.streets(p.color), this.partySeen);
    if (p.t < PARTY) return;
    this.parties.shift();
    this.partySeen = 0;
    p.onEnd?.();
  }
  /** The street in front of each property of a group. */
  private streets(color: ColorSet): Street[] {
    return SET_MEMBERS[color].flatMap((deed) => {
      const space = DEED_SPACE[deed];
      const [m, home] = [this.hoods.get(space), this.hoodHome.get(space)];
      if (!m || !home) return [];
      // The lot is the inner 44% of the tile, and the street the rest.
      const [along, deep] = [home.sx * 2, home.sz / 0.44];
      const at = new THREE.Vector3(0, 0, deep * 0.5).applyAxisAngle(new THREE.Vector3(0, 1, 0), m.rotation.y);
      const [x, z] = [home.x + at.x, home.z + at.z];
      const here = [...this.toks.values()].filter((t) => t.info.visible && t.info.space === space);
      const mid = here.reduce((sum, t) => sum.add(new THREE.Vector3(this.wx(t.info.x) - x, 0, this.wz(t.info.y) - z).divideScalar(here.length)), new THREE.Vector3());
      const taken = here.length ? mid.applyAxisAngle(new THREE.Vector3(0, 1, 0), -m.rotation.y) : null;
      return [{ x, z, turn: m.rotation.y, along, deep, taken }];
    });
  }

  private glows = new Map<number, THREE.Mesh>();
  private glowGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);

  /** Snap every property to lived in or empty (on loading, or after an undo). */
  setHomes(owned: Iterable<number>) {
    this.moving = [];
    this.parties = [];
    this.partySeen = 0;
    if (this.blockParty) this.blockParty.mesh.visible = false;
    this.lived = new Set(owned);
    for (let deed = 1; deed < homes.value.length; deed++) homes.value[deed] = this.lived.has(deed) ? 1 : 0;
  }
  /** Someone moves into a property: it fills with color and its lights come on one by one. Or everyone moves out. `delay` is in scene time. */
  moveIn(deed: number, home: boolean, delay: number) {
    this.moving.push({ deed, home, at: this.now + delay });
  }
  private stepHomes(dt: number) {
    this.moving = this.moving.filter((m) => {
      if (m.at > this.now) return true;
      if (m.home) this.lived.add(m.deed);
      else this.lived.delete(m.deed);
      return false;
    });
    for (let deed = 1; deed < homes.value.length; deed++) {
      const [is, to] = [homes.value[deed], this.lived.has(deed) ? 1 : 0];
      if (is !== to) homes.value[deed] = clamp01(is + (to ? dt / LIGHTS_ON : -dt / LIGHTS_OFF));
    }
    for (const m of this.hoods.values()) if (m.userData.deed) this.glow(m, m.userData.deed);
  }

  private fainter(opacity: number) {
    const step = Math.round(opacity * 10) / 10;
    if (step >= 1) return material;
    let m = this.faint.get(step);
    if (!m) {
      m = dressUp(material.clone());
      m.transparent = true;
      m.opacity = step;
      m.alphaTest *= step; // or everything below half would be cut away
      this.faint.set(step, m);
    }
    return m;
  }

  private wx = (x: number) => x - this.w / 2;
  private wz = (y: number) => y - this.h / 2;

  /** Bring the token set in line with the game, and update every token's resting slot. */
  sync(infos: TokenInfo[]) {
    const seen = new Set<number>();
    for (const info of infos) {
      seen.add(info.id);
      let t = this.toks.get(info.id);
      if (!t || t.info.token !== info.token) {
        if (t) this.scene.remove(t.root);
        t = this.makeTok(info);
        this.toks.set(info.id, t);
      }
      if (t.info.color !== info.color) (t.ring.material as THREE.MeshBasicMaterial).color.set(info.color);
      t.info = info;
    }
    for (const [id, t] of this.toks)
      if (!seen.has(id)) {
        this.scene.remove(t.root);
        this.toks.delete(id);
      }
  }

  private makeTok(info: TokenInfo): Tok {
    const root = new THREE.Group();
    const lift = new THREE.Group();
    const squash = new THREE.Group();
    const model = tokenModel(info.token);
    squash.add(model);
    lift.add(squash);
    root.add(lift);
    const ring = ringModel(info.color);
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.5;
    root.add(ring);
    this.scene.add(root);
    const x = this.wx(info.x);
    const z = this.wz(info.y);
    root.position.set(x, 0, z);
    return {
      info,
      root,
      lift,
      squash,
      model,
      ring,
      heading: { x: info.facing, v: 0 },
      px: { x, v: 0 },
      pz: { x: z, v: 0 },
      sq: { x: 1, v: 0 },
      pitch: { x: 0, v: 0 },
      bank: { x: 0, v: 0 },
      rotorSpeed: 3,
      trip: null,
      phase: Math.random() * 10,
      lastHeading: info.facing,
      trailClock: 0,
      rearPrev: null,
      prevSpeed: 0,
      smokeClock: 0,
      grow: 1,
    };
  }

  tripMs(steps: number, fly: boolean, token: string) {
    return BoardScene.tripMs(steps, fly, token);
  }

  /** Snap a token to a screen point and heading, with no animation. */
  place(id: number, at: Pt, facing: number) {
    const t = this.toks.get(id);
    if (!t) return;
    t.trip = null;
    t.px = { x: this.wx(at.x), v: 0 };
    t.pz = { x: this.wz(at.y), v: 0 };
    t.heading = { x: facing, v: 0 };
    t.pitch = { x: 0, v: 0 };
    t.bank = { x: 0, v: 0 };
    t.sq = { x: 1, v: 0 };
    t.prevSpeed = 0;
    t.root.position.set(t.px.x, 0, t.pz.x);
  }

  isBusy(id: number) {
    return !!this.toks.get(id)?.trip || this.drive?.tok.info.id === id;
  }

  /** Time the trip will take on the scene's clock, so other effects can wait for it. */
  static tripMs(steps: number, fly: boolean, token: string) {
    const ground = token === 'car' || token === 'ship';
    if (fly) return ground ? 260 + JAIL_DRIVE / TRAVEL + 320 : 480 + 520 / TRAVEL;
    return 260 + Math.min(1900, 380 + steps * 62) / TRAVEL + (token === 'jet' ? CIRCLE + ROLL + TAKEOFF : 0) + (token === 'car' ? BURNOUT - 260 : 0) + 320;
  }

  // ---------------------------------------------------------------- entrance
  /** Bring the board and the scoreboard on, at the start of a new game. */
  startIntro(stage: HTMLElement, board: HTMLElement, sound: (s: Sfx) => void, onDone: () => void): boolean {
    const { view, landscape } = this;
    if (!view || !landscape) return false;
    const show = new Intro(
      {
        renderer: this.renderer,
        scene: this.scene,
        camera: this.camera,
        land: landscape,
        island: this.island ?? new Island(),
        tokens: () => [...this.toks.values()].filter((t) => t.info.visible).map((t) => ({ root: t.root, lift: t.lift, ring: t.ring, size: t.info.size, land: () => this.thump(t) })),
        sound,
        w: this.w,
        eye: view.eye,
        back: view.back,
        tilt: view.tilt,
      },
      stage,
      board,
    );
    this.island = null;
    this.intro = { show, onDone };
    return true;
  }
  /** Rush to the end of the entrance. */
  skipIntro() {
    this.intro?.show.skip();
  }
  stopIntro() {
    const i = this.intro;
    if (!i) return;
    this.intro = null;
    i.show.finish();
    this.setRatio(baseRatio());
    if (this.view) {
      this.viewKey = '';
      this.resize(this.w, this.h, this.view);
    }
    i.onDone();
  }
  /** A piece dropped onto its space. */
  private thump(t: Tok) {
    t.sq.v -= 7;
    this.puff(t.root.position.x, 3, t.root.position.z, { n: 8, ring: true, size: t.info.size * 0.25, spread: t.info.size * 2, up: 4, life: 0.5 });
  }

  // ---------------------------------------------------------------- game over
  /** Start celebrating, or stop with null. The evening light comes with the view: see `resize`. */
  celebrate(party: Party | null) {
    this.party?.show.dispose();
    this.party = party && { show: new Fireworks(party), is: party };
    if (this.party) this.scene.add(this.party.show.root);
    if (party) {
      this.parties = []; // one party at a time
      if (this.blockParty) this.blockParty.mesh.visible = false;
    }
    pale.value = party ? 0 : 1; // nothing is for sale any more
  }
  private stepParty(dt: number) {
    if (!this.party) return;
    const { show, is } = this.party;
    const homes = (is.homes.length ? is.homes : [...this.hoods.keys()]).flatMap((s) => this.hoods.get(s)?.position ?? []);
    show.step(dt, this.w, this.renderer.getPixelRatio(), this.camera, this.canvas, homes);
  }

  // ---------------------------------------------------------------- street-level drive
  /** Build the drive's scenery ahead of time, so the first drive starts without a hitch. */
  prepareDrive() {
    if (this.scenery || !this.landscape) return;
    this.scenery = new Scenery();
    this.scene.add(this.scenery.root);
    const { root, fades } = this.scenery;
    root.visible = true;
    this.prepareParty().show(1, 'brown', []); // so that the first party doesn't stutter
    // Compile the materials both ways: fading in, and solid.
    for (const transparent of [true, false]) {
      fades.forEach((m) => (m.transparent = transparent));
      this.renderer.compile(this.scene, this.camera);
    }
    root.visible = false;
    this.blockParty!.mesh.visible = false;
  }

  /** How long a drive takes, in ms. */
  driveMs(token: string, from: number, to: number) {
    return DRIVE_WAIT + driveMs(token as TokenKind, from, to);
  }

  /** Follow a token along its street at ground level, from one space forward to another. */
  startDrive(id: number, from: number, to: number, onDone?: () => void): boolean {
    this.stopDrive();
    const t = this.toks.get(id);
    this.prepareDrive();
    this.stopIntro();
    if (!t || !this.scenery || !this.landscape || !this.view) return false;
    const pose = (x: number, z: number, facing: number) => ({ x, z, turn: -facing * D2R, size: t.info.size * 0.95 });
    t.trip = null;
    t.model.rotation.set(0, 0, 0);
    const run = new StreetDrive(
      {
        scene: this.scene,
        camera: this.camera,
        sun: this.sun,
        hoods: this.hoods,
        model: t.model,
        land: this.landscape,
        scenery: this.scenery,
        w: this.w,
      },
      t.info.token as TokenKind,
      from,
      to,
      { start: pose(t.px.x, t.pz.x, t.heading.x), end: pose(this.wx(t.info.x), this.wz(t.info.y), t.info.facing) },
      () => this.onStep(),
    );
    this.drive = { run, tok: t, wait: DRIVE_WAIT, onDone };
    this.slow = { frames: 0, time: 0 };
    if (t.info.token === 'car') this.onSound?.('honk');
    if (t.info.token === 'ship') this.onSound?.('horn');
    this.onDrive?.({ near: 0, board: null, land: false });
    return true;
  }
  get driving() {
    return !!this.drive;
  }
  /** Rush to the end of the trip. */
  skipDrive() {
    if (!this.drive) return;
    const before = this.drive.run.left;
    this.drive.run.skip();
    this.pull(before - this.drive.run.left);
  }
  /** End the drive at once: the token is on its slot and the board is as it was. */
  stopDrive() {
    const d = this.drive;
    if (!d) return;
    this.drive = null;
    this.pull(d.run.left);
    d.run.finish();
    const { tok } = d;
    tok.model.rotation.set(0, 0, 0);
    tok.model.position.set(0, 0, 0);
    tok.squash.add(tok.model);
    this.place(tok.info.id, { x: tok.info.x, y: tok.info.y }, tok.info.facing);
    if (this.landscape) this.scene.remove(this.landscape);
    (this.ground.material as THREE.ShadowMaterial).opacity = SHADE;
    this.setRatio(baseRatio());
    if (this.view) {
      const { view } = this;
      this.viewKey = '';
      this.resize(this.w, this.h, view);
    }
    this.onDrive?.(null);
    d.onDone?.();
  }
  /** Bring houses waiting for the token forward, when its trip has been cut short. */
  private pull(ms: number) {
    for (const b of this.builds) if (b.start > this.now) b.start = Math.max(this.now, b.start - ms);
    for (const m of this.moving) m.at = Math.max(this.now, m.at - ms);
    for (const p of this.parties) if (p.start > this.now) p.start = Math.max(this.now, p.start - ms);
  }
  private ratio() {
    const { view } = this;
    if (!view?.dusk) return baseRatio();
    return Math.min(baseRatio(), Math.sqrt(DUSK_DOTS / ((this.w + view.pad * 2) * (this.h + view.pad * 2))));
  }
  private setRatio(ratio: number) {
    if (this.renderer.getPixelRatio() !== ratio) this.renderer.setPixelRatio(ratio);
  }

  private stepDrive(dt: number, real: number) {
    const d = this.drive;
    const view = this.view;
    if (!d || !view || !this.landscape) return;
    if (d.wait > 0) {
      // The rent tags and turn panel fade out first.
      d.wait -= dt * 1000;
      if (d.wait > 0) return;
      this.scene.add(this.landscape);
      if (this.driveRatio) this.setRatio(this.driveRatio);
    }
    const [W, H] = [this.w + view.pad * 2, this.h + view.pad * 2];
    const dist = view.eye + view.back;
    const home: Home = { lean: view.tilt * D2R, dist, frame: (H * dist) / view.eye };
    if (!d.run.step(dt, { aspect: W / H, crop: Math.min(1, (view.shown ?? H) / H) }, home)) return this.stopDrive();
    const { near } = d.run;
    (this.ground.material as THREE.ShadowMaterial).opacity = SHADE * (1 - clamp01((near - 0.6) / 0.3));

    // The other pieces wait on the pavement while this one passes.
    const k = this.w / 822;
    const queue = new Map<number, number>();
    for (const t of this.toks.values()) {
      t.ring.visible = false;
      if (t === d.tok || t.trip) continue;
      const n = queue.get(t.info.space) ?? 0;
      queue.set(t.info.space, n + 1);
      const kerb = roadAt((routeTo(t.info.space) + (n % 2 ? -1 : 1) * Math.ceil(n / 2) * 30 + LAP) % LAP, -31).multiplyScalar(k);
      t.root.position.lerp(kerb, clamp01(near * 1.5));
    }
    if (this.jailRig) this.jailRig.g.visible = near < 0.3 && this.jailRig.mode !== 'gone';

    // A phone that can't keep up draws the drive a little less sharply.
    this.slow.frames++;
    this.slow.time += real;
    if (this.slow.frames === 15) {
      const ratio = this.renderer.getPixelRatio();
      if (this.slow.time / 15 > 1 / 38 && ratio > 1) this.setRatio((this.driveRatio = Math.max(1, ratio * 0.7)));
      this.slow = { frames: 0, time: 0 };
    }
    this.onDrive?.({ near, board: near < 0.93 ? this.flatBoard(W, H, view.pad) : null, land: true });
  }

  /** The CSS transform that puts the page's flat board exactly under the 3D one. */
  private flatBoard(W: number, H: number, pad: number) {
    const cam = this.camera;
    cam.updateMatrixWorld();
    const e = new THREE.Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse).elements;
    // Clip space of a board point (x, y) from its top-left corner: world (x - w/2, 0, y - h/2).
    const row = (i: number) => {
      const [a, b] = [e[i], e[8 + i]];
      return [a, b, e[12 + i] - (a * this.w) / 2 - (b * this.h) / 2];
    };
    const [cx, cy, cw] = [row(0), row(1), row(3)];
    const px = cx.map((v, i) => (v * W) / 2 + cw[i] * (W / 2 - pad));
    const py = cy.map((v, i) => (-v * H) / 2 + cw[i] * (H / 2 - pad));
    const m = [px[0], py[0], 0, cw[0], px[1], py[1], 0, cw[1], 0, 0, 1, 0, px[2], py[2], 0, cw[2]].map((v) => v / cw[2]);
    m[10] = 1;
    return `matrix3d(${m.map((v) => +v.toFixed(9)).join()})`;
  }

  /** Move a token along screen points (cell centres), ending in its resting slot. */
  move(id: number, pts: Pt[], fly: boolean, onDone?: () => void) {
    const t = this.toks.get(id);
    if (!t || pts.length < 2) return onDone?.();
    if (this.drive) this.stopDrive();
    const steps = pts.length - 1;
    const token = t.info.token;
    const total = BoardScene.tripMs(steps, fly, token);
    // The car and the boat stay on the board: to Jail they drive or sail straight across.
    if (fly && (token === 'car' || token === 'ship')) fly = false;
    // End exactly on the token's resting slot, so it never slides or jumps after arriving.
    pts = [...pts.slice(0, -1), { x: t.info.x, y: t.info.y }];
    const pre = fly ? 220 : token === 'car' ? BURNOUT : 260;
    const post = fly ? 260 : 320;
    const circle = token === 'jet' && !fly ? CIRCLE : 0;
    const roll = circle ? ROLL : 0;
    const cum = [0];
    for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y));
    const cut = circle ? Math.min(t.info.size * 1.6, cum[cum.length - 1] * 0.45) : 0;
    t.trip = {
      pts,
      cum,
      length: cum[cum.length - 1],
      fly,
      circle,
      roll,
      cut,
      start: this.now,
      dur: total - pre - post - circle - roll,
      pre,
      post,
      ticks: 0,
      onDone,
      landed: false,
    };
    if (token === 'car') this.onSound?.('honk');
    if (token === 'ship') this.onSound?.('horn');
  }

  /** Construct (or, going down a level, knock down) a house on a cell. */
  build(at: Pt, cell: number, color: string, level: number, up: boolean, delay: number, onImpact: () => void, sound: Build['sound']) {
    const size = cell * 0.52;
    const group = houseModel(color, level);
    group.position.set(this.wx(at.x), 0, this.wz(at.y));
    group.scale.setScalar(size);
    group.rotation.y = -0.12;
    // Parts in build order: walls, door/windows, roof, chimney, badge.
    const parts = group.children.slice();
    parts.forEach((p) => (p.visible = !up));
    this.scene.add(group);
    this.builds.push({ group, parts, x: at.x, z: at.y, size, start: this.now + delay, up, marks: new Set(), smokeClock: 0, onImpact, sound });
  }

  /**
   * Jail bars over the Jail cell. 'enter' slams the grate down and snaps a padlock shut;
   * 'exit' unlocks it and lifts the bars away (then locks again if someone is still inside);
   * 'static' just shows it locked (after a reload).
   */
  jail(at: Pt, cell: number, kind: 'enter' | 'exit' | 'static', delay = 0, stillInside = false) {
    let rig = this.jailRig;
    if (!rig) {
      const g = jailModel();
      g.visible = false;
      this.scene.add(g);
      rig = this.jailRig = { g, mode: 'gone', start: 0, again: false, marks: new Set() };
    }
    // The grate floats above the tokens; pull it towards the centre so that, seen through the
    // perspective camera, it still sits squarely over the Jail cell.
    this.jailCell = { x: this.wx(at.x), z: this.wz(at.y), size: cell };
    const k = 1 - (0.55 * cell * 0.9) / this.camera.position.y;
    rig.g.position.set(this.wx(at.x) * k, 0, this.wz(at.y) * k);
    rig.g.scale.setScalar(cell * 0.9 * k);
    if (kind === 'static') {
      rig.mode = 'locked';
      return;
    }
    let again = stillInside;
    if (kind === 'enter' && rig.mode === 'locked') {
      kind = 'exit'; // already locked: unlock and drop a fresh padlock on
      again = true;
    }
    rig.mode = kind;
    rig.again = kind === 'exit' && again;
    rig.start = this.now + delay;
    rig.marks = new Set();
  }

  /** Snap the jail to match the game without animating (on loading, or after an undo). */
  jailMatch(at: Pt, cell: number, occupied: boolean) {
    const rig = this.jailRig;
    const leaving = rig?.mode === 'exit' && !rig.again;
    if (occupied) {
      if (rig && rig.mode !== 'gone' && !leaving) return;
      this.jail(at, cell, 'static');
      this.jailUp = 1;
    } else if (rig && !leaving) {
      rig.mode = 'gone';
      this.jailUp = 0;
    }
  }

  /** The jail itself stands on its corner only while someone is inside: it grows as the bars slam and shrinks as they lift. */
  private jailCell = { x: 0, z: 0, size: 1 };
  private stepJailHouse(dt: number) {
    if (IDEAS[this.ideaName] && this.corners[JAIL_CORNER]) return void (this.corners[JAIL_CORNER].visible = false);
    const house = this.corners[JAIL_CORNER];
    if (!house) return;
    const rig = this.jailRig;
    const el = rig ? (this.now - rig.start) / 1000 : 0;
    const wanted = !!rig && (rig.mode === 'locked' || (rig.mode === 'enter' && el >= 0) || (rig.mode === 'exit' && (rig.again || el < 0.45)));
    this.jailUp = clamp01(this.jailUp + (wanted ? dt : -dt) / 0.45);
    house.visible = this.jailUp > 0;
    house.scale.setScalar(this.cornerSize * Math.max(0.001, smooth(this.jailUp)));
  }

  private idea: Idea | null = null;
  private ideaName = new URLSearchParams(location.search).get('jail') ?? '';
  private stepJail() {
    const rig = this.jailRig;
    if (!rig) return;
    const make = IDEAS[this.ideaName];
    if (make) {
      if (!this.idea) this.scene.add((this.idea = make()).g);
      const c = this.jailCell;
      const S = c.size * 0.83;
      this.idea.g.visible = rig.mode !== 'gone';
      this.idea.g.position.set(c.x + c.size * 0.085, 0, c.z - c.size * 0.085);
      this.idea.g.scale.setScalar(S);
      this.idea.step(this.now / 1000);
      rig.g.visible = false;
      if (rig.mode === 'enter' && this.now - rig.start > 1300) rig.mode = 'locked';
      return;
    }
    const { grate, lock, shackle } = rig.g.userData as { grate: THREE.Group; lock: THREE.Group; shackle: THREE.Group };
    const once = (k: string, fn: () => void) => {
      if (!rig.marks.has(k)) {
        rig.marks.add(k);
        fn();
      }
    };
    const el = (this.now - rig.start) / 1000;
    const S = rig.g.scale.x;
    const X = rig.g.position.x;
    const Z = rig.g.position.z;
    const REST = 0.55;
    const locked = () => {
      rig.g.visible = true;
      grate.position.y = REST;
      grate.rotation.set(0, 0, 0);
      lock.visible = true;
      lock.position.set(0, REST + 0.06, LOCK_Z);
      lock.rotation.set(0, 0, 0);
      lock.scale.setScalar(1.5);
      shackle.position.y = 0.01;
      shackle.rotation.y = 0;
    };
    if (rig.mode === 'gone') {
      rig.g.visible = false;
      return;
    }
    if (rig.mode === 'locked') return locked();
    if (el < 0) return;
    if (rig.mode === 'enter') {
      rig.g.visible = true;
      // Grate slams down from above the camera's side, bounces, settles.
      const f = clamp01(el / 0.3);
      if (f < 1) grate.position.y = REST + (1 - f * f) * 3;
      else {
        once('slam', () => {
          this.onSound?.('clank');
          this.puff(X, 2, Z, { n: 14, ring: true, size: S * 0.12, spread: S * 1.3, up: 6, life: 0.6, color: '#d8cdb8' });
        });
        const k = el - 0.3;
        grate.position.y = REST + Math.abs(Math.sin(k * 14)) * Math.exp(-k * 9) * 0.35;
      }
      grate.rotation.z = (1 - f) * 0.25;
      // Padlock drops onto the front bar with its shackle open, then snaps shut.
      const lk = clamp01((el - 0.42) / 0.2);
      lock.visible = lk > 0;
      lock.position.set(0, REST + 0.06 + (1 - lk * lk) * 1.2, LOCK_Z);
      lock.scale.setScalar(1.5);
      const shut = el > 0.78;
      shackle.position.y = shut ? 0.01 : 0.12;
      shackle.rotation.y = shut ? 0 : 0.9;
      if (shut)
        once('click', () => {
          this.onSound?.('click');
          this.puff(X + 0.55 * S, (REST + 0.1) * S, Z, { n: 5, ring: true, size: S * 0.05, spread: S * 0.4, up: 2, life: 0.35, color: '#ffe08a' });
        });
      const wob = shut ? Math.sin((el - 0.78) * 30) * Math.exp(-(el - 0.78) * 6) * 0.5 : 0;
      lock.rotation.set(0, wob, 0);
      if (el > 1.3) rig.mode = 'locked';
      return;
    }
    // exit
    rig.g.visible = true;
    const shake = el < 0.3 ? Math.sin(el * 60) * 0.25 * (1 - el / 0.3) : 0;
    lock.rotation.y = shake;
    if (el > 0.3) {
      once('unlock', () => this.onSound?.('click'));
      shackle.position.y = 0.14;
      shackle.rotation.y = 1.1;
      const k = clamp01((el - 0.38) / 0.35);
      lock.position.y = REST + 0.06 + Math.sin(k * Math.PI) * 0.3 - k * k * 0.5;
      lock.position.z = LOCK_Z + k * 0.35;
      lock.rotation.x = k * 2;
      lock.scale.setScalar(Math.max(0.001, 1.5 * (1 - k)));
    }
    if (rig.again) {
      if (el > 0.75) {
        rig.mode = 'enter';
        rig.start = this.now + 0 - 420; // skip the slam, drop a fresh padlock on
        rig.marks = new Set(['slam']);
      }
      return;
    }
    const g = clamp01((el - 0.45) / 0.45);
    if (g > 0) {
      once('lift', () => this.onSound?.('clank'));
      grate.position.y = REST + g * g * 3;
      grate.rotation.z = -g * 0.3;
    }
    if (el > 0.95) rig.mode = 'gone';
  }

  private skids: { mesh: THREE.Mesh; age: number }[] = [];

  /** World positions of the car's two rear wheels. */
  private rearWheels(t: Tok) {
    const s = t.info.size * 0.95;
    const h = t.heading.x * D2R;
    const fx = Math.cos(h);
    const fz = Math.sin(h);
    const x = t.root.position.x - fx * s * 0.3;
    const z = t.root.position.z - fz * s * 0.3;
    return [-1, 1].map((side) => ({ x: x - fz * side * s * 0.25, z: z + fx * side * s * 0.25 }));
  }

  /** Lay rubber: dark strips on the board from where the rear wheels were to where they are. */
  private skidFrom(t: Tok, size: number, opacity: number) {
    const now = this.rearWheels(t);
    const prev = t.rearPrev;
    t.rearPrev = now;
    if (!prev) return;
    now.forEach((p, i) => {
      const q = prev[i];
      const len = Math.hypot(p.x - q.x, p.z - q.z);
      if (len < 0.5) return;
      const m = new THREE.Mesh(this.skidGeo, new THREE.MeshBasicMaterial({ color: '#0a0a0c', transparent: true, opacity, depthWrite: false }));
      m.rotation.x = -Math.PI / 2;
      m.rotation.z = -Math.atan2(p.z - q.z, p.x - q.x);
      m.position.set((p.x + q.x) / 2, 0.3, (p.z + q.z) / 2);
      m.scale.set(len + size * 0.04, size * 0.09, 1);
      m.userData.a0 = opacity;
      this.scene.add(m);
      this.skids.push({ mesh: m, age: 0 });
    });
    while (this.skids.length > 400) {
      const old = this.skids.shift()!;
      this.scene.remove(old.mesh);
      (old.mesh.material as THREE.Material).dispose();
    }
  }
  private skidGeo = new THREE.PlaneGeometry(1, 1);

  private stepSkids(dt: number) {
    this.skids = this.skids.filter((s) => {
      s.age += dt;
      const k = (s.age - 2.5) / 1.5; // hold, then fade out
      if (k >= 1) {
        this.scene.remove(s.mesh);
        (s.mesh.material as THREE.Material).dispose();
        return false;
      }
      if (k > 0) (s.mesh.material as THREE.MeshBasicMaterial).opacity = s.mesh.userData.a0 * (1 - k);
      return true;
    });
  }

  // ---------------------------------------------------------------- particles
  puff(
    x: number,
    y: number,
    z: number,
    opts: {
      n?: number;
      size?: number;
      spread?: number;
      up?: number;
      life?: number;
      color?: string;
      opacity?: number;
      ring?: boolean;
      vel?: [number, number, number];
      drag?: number;
      rise?: number;
    } = {},
  ) {
    const { n = 6, size = 10, spread = 30, up = 10, life = 0.7, color = '#f4efe6', opacity = 0.9, ring = false } = opts;
    for (let i = 0; i < n; i++) {
      const a = ring ? (i / n) * Math.PI * 2 : Math.random() * Math.PI * 2;
      const sp = spread * (ring ? 1 : 0.4 + Math.random() * 0.6);
      const m = new THREE.SpriteMaterial({ map: puffTexture(), color, transparent: true, depthWrite: false, opacity });
      const s = new THREE.Sprite(m);
      s.position.set(x, y, z);
      this.scene.add(s);
      this.particles.push({
        sprite: s,
        vel: opts.vel ? new THREE.Vector3(...opts.vel) : new THREE.Vector3(Math.cos(a) * sp, up * (0.6 + Math.random() * 0.8), Math.sin(a) * sp),
        age: 0,
        life: life * (0.75 + Math.random() * 0.5),
        s0: size * (0.6 + Math.random() * 0.4),
        s1: size * (1.8 + Math.random() * 0.8),
        a0: opacity,
        drag: opts.drag ?? 3,
        rise: opts.rise ?? up * 0.5,
      });
    }
  }

  private stepParticles(dt: number) {
    this.particles = this.particles.filter((p) => {
      p.age += dt;
      const k = p.age / p.life;
      if (k >= 1) {
        this.scene.remove(p.sprite);
        p.sprite.material.dispose();
        return false;
      }
      p.vel.multiplyScalar(Math.exp(-p.drag * dt));
      p.vel.y += p.rise * dt;
      p.sprite.position.addScaledVector(p.vel, dt);
      const s = lerp(p.s0, p.s1, 1 - (1 - k) ** 3);
      p.sprite.scale.set(s, s, 1);
      p.sprite.material.opacity = p.a0 * (1 - k) ** 1.5;
      return true;
    });
  }

  // ---------------------------------------------------------------- frame
  private loop(now: number) {
    this.raf = requestAnimationFrame(this.loop);
    // Scene time runs on its own clock so it can be slowed down or paused (Animation Lab).
    // A frame can carry a time from just before `wake`, so never run backwards.
    const raw = Math.max(0, (now - this.last) / 1000);
    const real = Math.min(0.05, raw);
    this.last = now;
    // Trips are written at a gentler pace than they play.
    const pace = [...this.toks.values()].some((t) => t.trip) ? PACE : 1;
    const dt = this.paused ? 0 : real * this.timeScale * pace;
    this.now += dt * 1000;
    if (!this.w || this.parked) return;
    wind.value += this.paused ? 0 : real;
    this.stepChimneys(dt);
    if (this.provider && this.frame++ % 6 === 0) this.sync(this.provider());
    for (const t of this.toks.values()) if (t !== this.drive?.tok) this.stepTok(t, dt);
    this.stepBuilds(dt);
    this.stepJail();
    this.stepHomes(dt);
    this.stepBlockParty(dt);
    this.stepJailHouse(dt);
    this.stepParticles(dt);
    this.stepSkids(dt);
    this.stepDrive(dt, raw);
    this.stepParty(dt);
    if (this.intro && !this.intro.show.step(dt)) this.stopIntro();
    this.alive?.step(this.paused ? 0 : real, this.camera, this.landscape?.parent ? this.landscape : null, this.drive?.run.near ?? 0, raw);
    this.renderer.render(this.scene, this.camera);
  }

  /** A wisp of smoke now and then, from one chimney at a time. */
  private smoke = 2;
  private stepChimneys(dt: number) {
    if ((this.smoke -= dt) > 0 || this.sliding || this.drive || this.intro) return;
    this.smoke = 0.55;
    const homes = [...this.hoods.values()].filter((m) => m.userData.vents?.length && this.lived.has(m.userData.deed)); // someone has to light the fire
    if (!homes.length) return;
    // The same hearth burns for a while, then another.
    const home = homes[Math.floor(this.now / 9000) % homes.length];
    const vents = home.userData.vents as THREE.Vector3[];
    const at = home.localToWorld(vents[Math.floor(this.now / 4500) % vents.length].clone());
    const size = home.scale.x * 0.045;
    this.puff(at.x, at.y, at.z, { n: 1, size, spread: size * 0.3, up: size * 3, life: 2.2, opacity: 0.4 });
  }

  private stepTok(t: Tok, dt: number) {
    const { info } = t;
    t.root.visible = info.visible || !!t.trip;
    let size = info.size;
    let base = 0;
    const inside = info.jailed && SPOT[this.ideaName] && !t.trip;
    if (inside) {
      const all = [...this.toks.values()].filter((o) => o.info.jailed);
      const n = all.length;
      const i = all.indexOf(t);
      const c = this.jailCell;
      const S = c.size * 0.83;
      const [x, z, room] = SPOT[this.ideaName];
      const q = room * 0.26;
      const [ox, oz] = n === 1 ? [0, 0] : n === 2 ? [[-q, 0], [q, 0]][i] : [[-q, -q], [q, -q], [-q, q], [q, q]][i];
      info.x = c.x + c.size * 0.085 + (x + ox) * S + this.w / 2;
      info.y = c.z - c.size * 0.085 + (z + oz) * S + this.h / 2;
      size = info.size = room * S * (n === 1 ? 0.78 : 0.5);
      base = (this.idea?.floor ?? 0) * S;
    } else if (info.space === 9 && !t.trip && this.idea?.g.visible) {
      const c = this.jailCell; // visitors: out in the corner
      const here = [...this.toks.values()].filter((o) => o.info.space === 9 && !o.info.jailed && o.info.visible);
      const i = here.indexOf(t);
      info.x = c.x + c.size * (-0.35 + i * 0.3) + this.w / 2;
      info.y = c.z + c.size * 0.37 + this.h / 2;
      size = info.size = c.size * 0.27;
    }
    t.model.scale.setScalar(size * 0.95);
    const idle = (this.now / 1000 + t.phase) * Math.PI * 2;
    let targetX = this.wx(info.x);
    let targetZ = this.wz(info.y);
    let heading = info.facing;
    let height = 0;
    let pitch = 0;
    let bank = 0;
    let rotor = info.token === 'helicopter' ? (info.current ? 5 : 2) : 0;
    let wheelSpin = 0;
    let spin = false; // heading set directly (the Jail spin), not via the follow spring
    const trip = t.trip;

    if (trip) {
      const el = this.now - trip.start;
      const { pts, cum, length, fly } = trip;
      const dist = (s: number) => {
        // Point and segment direction at a distance along the path.
        let i = 1;
        while (i < cum.length - 1 && cum[i] < s) i++;
        const seg = cum[i] - cum[i - 1] || 1;
        const k = clamp01((s - cum[i - 1]) / seg);
        const a = pts[i - 1];
        const b = pts[i];
        return { x: lerp(a.x, b.x, k), y: lerp(a.y, b.y, k), dir: Math.atan2(b.y - a.y, b.x - a.x) / D2R, i };
      };
      const lastPt = pts[pts.length - 1];
      if (fly) {
        // Off to Jail: crouch, a big looping hop with a full spin, a heavy landing.
        const u = clamp01((el - trip.pre) / trip.dur);
        if (el < trip.pre) {
          t.lastHeading = t.heading.x;
          t.sq.x = lerp(t.sq.x, 0.72, 0.3);
          targetX = this.wx(pts[0].x);
          targetZ = this.wz(pts[0].y);
        } else {
          const e = smooth(u);
          targetX = this.wx(lerp(pts[0].x, lastPt.x, e));
          targetZ = this.wz(lerp(pts[0].y, lastPt.y, e));
          height = Math.sin(Math.PI * u) * size * 3.2;
          heading = t.lastHeading + 720 * smoother(u);
          spin = true;
          pitch = Math.sin(Math.PI * 2 * u) * 25;
          if (u < 1) t.sq.x = lerp(t.sq.x, 1.15, 0.2);
        }
        t.px.x = targetX;
        t.pz.x = targetZ;
        if (u >= 1 && !trip.landed) this.land(t, trip, true);
      } else {
        const moveEl = el - trip.pre;
        const u = clamp01(moveEl / trip.dur);
        // Jet: accelerate then hold speed into the landing circle. Others ease in and out.
        const A = 0.25;
        const C = 1 / (1 - A / 2);
        const cruise = length - trip.cut;
        const isCar = info.token === 'car';
        const s = trip.circle
          ? (u < A ? ((u * u) / (2 * A)) * C : (u - A / 2) * C) * cruise
          : (isCar ? trapezoid(u, CAR_ACC, CAR_BRAKE) : smoother(u)) * length;
        const p = dist(s);
        const flying = info.token === 'jet' || info.token === 'helicopter';
        if (el < trip.pre) {
          // Anticipation.
          const a = el / trip.pre;
          targetX = this.wx(pts[0].x);
          targetZ = this.wz(pts[0].y);
          heading = near(t.heading.x, dist(1).dir);
          if (info.token === 'car') {
            // Burnout: rear squats, wheels spin, the tail wiggles, smoke pours off the tyres.
            pitch = -9 * Math.min(1, a * 3);
            wheelSpin = 70;
            heading += Math.sin(el * 0.045) * 6 * Math.min(1, a * 2);
            t.sq.v += Math.sin(el * 0.2) * 0.4;
            if (trip.ticks === 0) {
              trip.ticks = -2;
              this.onSound?.('screech');
            }
            t.trailClock += dt;
            if (t.trailClock > 0.04) {
              t.trailClock = 0;
              for (const r of this.rearWheels(t)) {
                this.puff(r.x, 3, r.z, {
                  n: 1,
                  size: size * 0.2,
                  life: 0.9,
                  opacity: 0.7,
                  color: '#dcd8d2',
                  vel: [(Math.random() - 0.5) * 14, 10, (Math.random() - 0.5) * 14],
                  rise: 6,
                  drag: 1.5,
                });
              }
            }
            this.skidFrom(t, size, 0.5);
          }
          if (info.token === 'helicopter') rotor = lerp(rotor, 28, a);
          // The jet waits on the runway, engines spooling up; everything else crouches to spring off.
          if (info.token !== 'jet') t.sq.x = lerp(t.sq.x, 0.82, 0.25);
          if (a > 0.6 && trip.ticks <= 0 && trip.ticks !== -1) {
            trip.ticks = -1;
            if (info.token === 'car')
              this.puff(this.wx(pts[0].x) - Math.cos(heading * D2R) * size * 0.5, 4, this.wz(pts[0].y) - Math.sin(heading * D2R) * size * 0.5, {
                n: 4,
                size: size * 0.25,
                spread: 25,
                up: 8,
                color: '#c9c4bb',
              });
            if (info.token === 'helicopter') this.puff(targetX, 2, targetZ, { n: 10, ring: true, size: size * 0.3, spread: size * 2.4, up: 2, life: 0.6 });
          }
        } else {
          targetX = this.wx(p.x);
          targetZ = this.wz(p.y);
          heading = near(t.heading.x, p.dir);
          const speed = 30 * u * (1 - u) * 4; // 0..30, peaks mid-trip
          const accel = isCar ? (u < CAR_ACC ? 1 - u / CAR_ACC : u > 1 - CAR_BRAKE ? -1.6 : 0) : u < 0.5 ? 1 - u * 2 : -(u - 0.5) * 2; // + speeding up, - braking
          // Step sound and a bump each time the token crosses into a new space.
          const crossed = Math.max(0, p.i - 1);
          if (crossed > trip.ticks) {
            trip.ticks = crossed;
            this.onStep();
            if (info.token === 'car') t.sq.v -= 1.8;
          }
          if (info.token === 'car') {
            // Weight transfer: the nose lifts as it launches and dives under hard braking.
            pitch = accel * -11;
            wheelSpin = 40;
            height = Math.abs(Math.sin(s / 14)) * size * 0.04;
          } else if (info.token === 'ship') {
            pitch = -accel * 6 + Math.sin(idle * 1.3) * 2;
            bank = Math.sin(idle * 0.9) * 5;
            height = Math.sin(idle * 1.1) * size * 0.03;
            t.trailClock += dt;
            if (t.trailClock > 0.045 && u < 0.98) {
              t.trailClock = 0;
              // A V-shaped wake: foam peels off both sides of the stern and spreads outward.
              const h = heading * D2R;
              const fx = Math.cos(h);
              const fz = Math.sin(h);
              const v = Math.max(8, speed * size * 0.06);
              for (const side of [-1, 1]) {
                const nx = -fz * side;
                const nz = fx * side;
                this.puff(targetX - fx * size * 0.42 + nx * size * 0.14, 1.5, targetZ - fz * size * 0.42 + nz * size * 0.14, {
                  n: 1,
                  size: size * 0.16,
                  life: 0.75,
                  opacity: 0.85,
                  color: '#dff3ff',
                  vel: [nx * v - fx * v * 0.25, 0, nz * v - fz * v * 0.25],
                  drag: 2.2,
                  rise: 0,
                });
              }
              this.puff(targetX - fx * size * 0.5, 1.5, targetZ - fz * size * 0.5, {
                n: 1,
                size: size * 0.2,
                life: 0.5,
                opacity: 0.7,
                color: '#ffffff',
                vel: [-fx * 4, 0, -fz * 4],
                rise: 0,
              });
            }
          } else if (flying) {
            const alt = info.token === 'jet' ? size * 1.15 : size * 0.95;
            // The jet rolls down the runway first, then climbs out gently, growing as it rises.
            const climb = clamp01((moveEl - 260) / Math.min(1000, trip.dur * 0.75 - 260));
            const up = info.token === 'jet' ? smooth(climb) : smooth(clamp01(u / 0.22));
            const down = trip.circle ? 1 : smooth(clamp01((1 - u) / 0.22));
            height = alt * Math.min(up, down);
            if (info.token === 'jet') pitch = climb > 0 && climb < 1 ? -9 * Math.sin(Math.PI * climb) : 0; // nose up through the climb
            else {
              pitch = 14 * Math.min(1, speed / 18); // nose down to fly forward
              rotor = 30;
            }
            t.trailClock += dt;
            if (info.token === 'jet' && t.trailClock > 0.035 && height > size * 0.4) {
              t.trailClock = 0;
              const back = (heading + 180) * D2R;
              for (const side of [-1, 1]) {
                const sx = Math.cos(back) * size * 0.45 + Math.cos(back + Math.PI / 2) * side * size * 0.18;
                const sz = Math.sin(back) * size * 0.45 + Math.sin(back + Math.PI / 2) * side * size * 0.18;
                this.puff(targetX + sx, height + size * 0.25, targetZ + sz, {
                  n: 1,
                  size: size * 0.12,
                  spread: 2,
                  up: 0,
                  life: 0.6,
                  opacity: 0.7,
                  color: '#ffffff',
                });
              }
            }
          }
          // Banking into turns, from how fast the heading is changing.
          const turnRate = (t.heading.v || 0) / 360; // turns per second
          // The jet only banks once it is well off the ground, so take-off is straight and level.
          const jetAir = info.token === 'jet' ? clamp01(height / (size * 0.6)) : 1;
          bank += Math.max(-1, Math.min(1, turnRate)) * (info.token === 'jet' ? 70 * jetAir : info.token === 'helicopter' ? 30 : info.token === 'car' ? -14 : -10);
          const after = el - trip.pre - trip.dur;
          if (u >= 1 && after < trip.circle) {
            // Jet: a full banking circle that starts and ends short of the space, descending
            // smoothly the whole way round so it meets the runway level.
            const k = after / trip.circle;
            const P = dist(cruise);
            const arrive = P.dir * D2R;
            const v = (cruise * C) / trip.dur; // px per ms at cruise
            const r = Math.min(size * 1.8, Math.max(size * 1.0, (v * trip.circle) / (2 * Math.PI)));
            const start = { x: this.wx(P.x), z: this.wz(P.y) };
            const cands = [1, -1].map((side) => ({ side, cx: start.x - Math.sin(arrive) * side * r, cz: start.z + Math.cos(arrive) * side * r }));
            const pick = cands.sort((a, b) => Math.hypot(a.cx, a.cz) - Math.hypot(b.cx, b.cz))[0]; // circle over the board, not off it
            const phi0 = Math.atan2(start.z - pick.cz, start.x - pick.cx);
            const phi = phi0 + pick.side * 2 * Math.PI * k;
            targetX = pick.cx + Math.cos(phi) * r;
            targetZ = pick.cz + Math.sin(phi) * r;
            heading = near(t.heading.x, phi / D2R + pick.side * 90);
            const alt = size * 1.15;
            height = alt * (0.5 + 0.5 * Math.cos(Math.PI * k));
            pitch = k > 0.7 ? -5 * ((k - 0.7) / 0.3) : 0; // nose up to flare
            t.trailClock += dt;
            if (t.trailClock > 0.035 && height > size * 0.3) {
              t.trailClock = 0;
              const back = (heading + 180) * D2R;
              this.puff(targetX + Math.cos(back) * size * 0.45, height + size * 0.25, targetZ + Math.sin(back) * size * 0.45, {
                n: 1,
                size: size * 0.12,
                spread: 2,
                up: 0,
                life: 0.6,
                opacity: 0.7,
                color: '#ffffff',
              });
            }
          } else if (u >= 1 && after < trip.circle + trip.roll) {
            // Touchdown and rollout: brakes on, slowing to a stop right on the space.
            const k = (after - trip.circle) / trip.roll;
            if (!trip.landed) {
              trip.landed = true; // wheels kiss the runway: no squash, it would read as a size pop
              const h = t.heading.x * D2R;
              for (const side of [-1, 1])
                this.puff(t.root.position.x - Math.sin(h) * side * size * 0.2, 2, t.root.position.z + Math.cos(h) * side * size * 0.2, {
                  n: 2,
                  size: size * 0.16,
                  spread: 6,
                  up: 3,
                  life: 0.6,
                  opacity: 0.75,
                  color: '#d9d6d0',
                });
              this.onStep();
            }
            height = 0; // on the runway: no climbing back to cruise height (that was the size pop)
            const p2 = dist(cruise + trip.cut * (1 - (1 - k) ** 2));
            targetX = this.wx(p2.x);
            targetZ = this.wz(p2.y);
            heading = near(t.heading.x, p2.dir);
            pitch = -3 * (1 - k) + 2 * Math.sin(k * Math.PI); // nose settles down as it brakes
          } else if (u >= 1) {
            // Settle into the resting slot.
            const k = clamp01((after - trip.circle - trip.roll) / trip.post);
            if (trip.circle) height = 0;
            targetX = lerp(this.wx(lastPt.x), this.wx(info.x), smooth(k));
            targetZ = lerp(this.wz(lastPt.y), this.wz(info.y), smooth(k));
            heading = near(t.heading.x, info.facing);
            if (!trip.landed) this.land(t, trip, false);
          }
        }
        // Momentum: the token is a mass pulled along by its point on the path through a spring,
        // so it builds up speed, swings wide through corners, carries on a touch past the stop
        // and settles back. It faces the way it is actually travelling.
        const [f, z] = MOMENTUM[info.token] ?? [3, 0.75];
        spring(t.px, targetX, dt, f, z);
        spring(t.pz, targetZ, dt, f, z);
        const vx = t.px.v;
        const vz = t.pz.v;
        const sp = Math.hypot(vx, vz);
        const aLong = dt > 0 ? (sp - t.prevSpeed) / dt : 0;
        t.prevSpeed = sp;
        const moving = el >= trip.pre && el < trip.pre + trip.dur + trip.circle + trip.roll;
        if (moving && sp > size * 1.5) {
          const dir = Math.atan2(vz, vx) / D2R;
          // Ignore the brief backwards drift of the settle so it never spins round.
          if (Math.cos((dir - heading) * D2R) > 0) heading = near(t.heading.x, dir);
        }
        const aLat = sp * (t.heading.v || 0) * D2R; // centripetal acceleration, px/s²
        const gl = aLong / size;
        const gt = aLat / size;
        if (info.token === 'car' && el >= trip.pre) {
          // Hard braking is one event: it starts when the wheels lock (skid marks, screech, nose
          // dives) and ends at the full stop, when the weight rocks back onto the rear.
          if (!trip.braking && u > 1 - CAR_BRAKE) {
            trip.braking = true;
            this.onSound?.('screech');
          }
          if (trip.braking && !trip.stopped && sp < size * 0.35) {
            trip.stopped = true;
            t.rearPrev = null;
          }
          if (trip.braking && !trip.stopped) {
            pitch = 11;
            wheelSpin = 0;
            bank = Math.max(-6, Math.min(6, -gt * 0.03));
            this.skidFrom(t, size, 0.6);
            t.trailClock += dt;
            if (t.trailClock > 0.05) {
              t.trailClock = 0;
              for (const r of this.rearWheels(t))
                this.puff(r.x, 2, r.z, { n: 1, size: size * 0.14, life: 0.6, opacity: 0.55, color: '#d6d2cc', up: 4, spread: 4 });
            }
          } else if (!trip.braking && moving) {
            pitch = Math.max(-12, Math.min(0, -gl * 0.12)); // squat under power
            bank = Math.max(-10, Math.min(10, -gt * 0.05)); // body rolls out of the corner
            if (Math.abs(gt) > 160)
              this.skidFrom(t, size, 0.35); // tyres let go on a hard corner
            else t.rearPrev = null;
          } else wheelSpin = 0;
        } else if (moving && info.token === 'ship') {
          pitch = Math.max(-7, Math.min(7, -gl * 0.06)) + Math.sin(idle * 1.3) * 2;
          bank = Math.max(-10, Math.min(10, -gt * 0.045)) + Math.sin(idle * 0.9) * 3;
        }
      }
      if (el >= trip.pre + trip.dur + trip.circle + trip.roll + trip.post) {
        t.trip = null;
        trip.onDone?.();
      }
    } else {
      spring(t.px, targetX, dt, 4, 0.8);
      spring(t.pz, targetZ, dt, 4, 0.8);
    }

    // Heading follows with a little overshoot (follow-through on corners).
    if (spin) {
      t.heading.x = heading;
      t.heading.v = 0;
    } else spring(t.heading, near(t.heading.x, heading), dt, trip ? 5 : 3, trip ? 0.55 : 0.7);
    spring(t.pitch, pitch, dt, 5, 0.5);
    spring(t.bank, bank, dt, 4, 0.45);
    spring(t.sq, 1, dt, 5.5, 0.28);
    t.rotorSpeed = lerp(t.rotorSpeed, rotor, Math.min(1, dt * 3));

    // Idle life: the token whose turn it is breathes and bobs; others barely sway.
    const breathe = info.current && !trip ? Math.sin(idle * 0.42) * 0.045 : 0;
    // Only the jet and the helicopter leave the board; on their turn they hover.
    const airborne = info.token === 'jet' || info.token === 'helicopter';
    const hover = info.current && !trip && info.token === 'helicopter' ? (Math.sin(idle * 0.42) * 0.5 + 0.5) * size * 0.12 : 0;
    // The boat always floats: a slow bob, roll and pitch, out of step with each other.
    const floating = info.token === 'ship' && !trip;
    const shipRock = floating ? Math.sin(idle * 0.3) * 6 : 0;
    const shipPitch = floating ? Math.sin(idle * 0.23 + 1) * 3.5 : 0;
    const bob = floating ? Math.sin(idle * 0.36) * size * 0.035 : 0;
    // Idle details on the active token.
    if (!trip && info.current && info.visible) {
      t.trailClock += dt;
      const h = t.heading.x * D2R;
      const fx = Math.cos(h);
      const fz = Math.sin(h);
      if (info.token === 'car' && t.trailClock > 0.32) {
        // Engine running: exhaust from the tailpipe, drifting up and back.
        t.trailClock = 0;
        const x = t.root.position.x - fx * size * 0.52 + fz * size * 0.12;
        const z = t.root.position.z - fz * size * 0.52 - fx * size * 0.12;
        this.puff(x, size * 0.15, z, { n: 1, size: size * 0.14, life: 0.9, opacity: 0.6, color: '#cfcac2', vel: [-fx * 10, 6, -fz * 10], rise: 10, drag: 1.5 });
      } else if (info.token === 'ship' && t.trailClock > 1.3) {
        // Ripples spreading from the hull as it bobs.
        t.trailClock = 0;
        this.puff(t.root.position.x, 1, t.root.position.z, {
          n: 12,
          ring: true,
          size: size * 0.1,
          spread: size * 0.9,
          up: 0,
          life: 1.1,
          opacity: 0.55,
          color: '#cfeaff',
        });
      } else if (info.token === 'helicopter' && t.trailClock > 0.6) {
        // Downwash rippling out underneath the hover.
        t.trailClock = 0;
        this.puff(t.root.position.x, 1, t.root.position.z, { n: 10, ring: true, size: size * 0.12, spread: size * 1.4, up: 0, life: 0.6, opacity: 0.5 });
      }
    }

    t.root.position.set(t.px.x, base, t.pz.x);
    t.root.rotation.y = -t.heading.x * D2R;
    // The champion's piece hops for joy: two hops, then a rest.
    const beat = (this.now / 1000) % 3.2;
    const joy = this.party?.is.winner === info.id && !trip && beat < 1 ? Math.abs(Math.sin(beat * 2 * Math.PI)) * size * 0.35 : 0;
    t.lift.position.y = height + hover + bob + joy;
    // Fliers grow as they climb towards the camera, and shrink back as they land.
    // Eased so nothing ever snaps between sizes.
    const grow = airborne ? 1 + (Math.max(0, height + hover) / size) * 0.55 : 1;
    t.grow = lerp(t.grow, grow, Math.min(1, dt * 10));
    t.model.scale.setScalar(size * 0.95 * t.grow);
    t.lift.rotation.z = -(t.pitch.x + shipPitch) * D2R; // positive pitch = nose down
    t.lift.rotation.x = (t.bank.x + shipRock) * D2R;
    const idling = info.token === 'car' && info.current && !trip ? Math.sin(this.now * 0.09) * 0.012 : 0;
    const sq = t.sq.x + breathe + idling;
    t.squash.scale.set(1 / Math.sqrt(Math.max(0.3, sq)), sq, 1 / Math.sqrt(Math.max(0.3, sq)));

    // Ship funnels: steady puffs while under way (faster with speed), a lazy wisp on its turn.
    const stacks = t.model.userData.stacks as THREE.Object3D[] | undefined;
    if (stacks && t.root.visible) {
      const sp = Math.hypot(t.px.v, t.pz.v);
      const under = !!trip && this.now - trip.start > trip.pre;
      const every = under ? Math.max(0.07, 0.16 - sp / size / 200) : info.current ? 0.55 : Infinity;
      t.smokeClock += dt;
      if (t.smokeClock > every) {
        t.smokeClock = 0;
        t.model.updateMatrixWorld(true);
        const h = t.heading.x * D2R;
        const back = under ? Math.min(60, sp * 0.25) : 4;
        stacks.forEach((top, i) => {
          const w = new THREE.Vector3();
          top.getWorldPosition(w);
          this.puff(w.x, w.y, w.z, {
            n: 1,
            size: size * (0.11 + i * 0.02),
            life: under ? 0.9 : 1.4,
            opacity: 0.75,
            color: '#e9e6e1',
            vel: [-Math.cos(h) * back + (Math.random() - 0.5) * 4, size * 0.5, -Math.sin(h) * back + (Math.random() - 0.5) * 4],
            rise: size * 0.4,
            drag: 1.2,
          });
        });
      }
    }

    const rotorObj = t.model.userData.rotor as THREE.Object3D | undefined;
    if (rotorObj) rotorObj.rotation.y += t.rotorSpeed * dt;
    const tailRotor = t.model.userData.tailRotor as THREE.Object3D | undefined;
    if (tailRotor) tailRotor.rotation.z += t.rotorSpeed * 1.6 * dt;
    // The jet's wheels fold away as it gains height, and come down again as it sinks.
    if (info.token === 'jet') foldGear(t.model, trip ? smooth(clamp01((height / size - 0.3) / 0.5)) : 0);
    const wheels = t.model.userData.wheels as THREE.Object3D[] | undefined;
    if (wheels) for (const w of wheels) w.rotation.y += wheelSpin * dt;

    // Current-turn ring: pulses outward on the ground.
    const ring = t.ring;
    ring.visible = info.current && !trip;
    if (ring.visible) {
      const k = ((this.now / 1000 + t.phase) % 1.6) / 1.6;
      ring.scale.setScalar(size * (0.85 + k * 0.6) * (inside ? 0.82 : 1));
      (ring.material as THREE.MeshBasicMaterial).opacity = 0.85 * (1 - k);
    }
  }

  private land(t: Tok, trip: Trip, heavy: boolean) {
    trip.landed = true;
    const size = t.info.size;
    t.sq.v -= heavy ? 9 : 5;
    const x = t.root.position.x;
    const z = t.root.position.z;
    this.puff(x, 3, z, { n: heavy ? 12 : 8, ring: true, size: size * 0.28, spread: size * (heavy ? 3 : 2), up: 4, life: heavy ? 0.8 : 0.6 });
    this.onLand?.(heavy);
  }
  onLand?: (heavy: boolean) => void;

  private stepBuilds(dt: number) {
    this.builds = this.builds.filter((b) => {
      const el = (this.now - b.start) / 1000;
      if (el < 0) return true;
      const g = b.group;
      const [walls, door, win1, win2, roof, chimney, badge] = [b.parts[0], b.parts[3], b.parts[4], b.parts[5], b.parts[1], b.parts[2], b.parts[6]];
      const once = (key: string, fn: () => void) => {
        if (!b.marks.has(key)) {
          b.marks.add(key);
          fn();
        }
      };
      const S = b.size;
      const X = this.wx(b.x);
      const Z = this.wz(b.z);
      const pop = (k: number) => {
        // Overshooting pop-in: 0 → 1.18 → 0.94 → 1.
        if (k <= 0) return 0;
        if (k >= 1) return 1;
        return 1 + Math.sin(k * Math.PI * 1.5) * Math.exp(-k * 3.2) * 0.5 - (1 - k) ** 6;
      };
      if (b.up) {
        // Quick construction: walls rise out of the ground, door and windows pop on, the roof
        // drops and lands with a squash, chimney pops, puffs smoke, level badge spins on.
        const wk = clamp01(el / 0.24);
        walls.visible = wk > 0;
        walls.scale.set(1 + (1 - wk) * 0.15, Math.max(0.001, pop(wk)), 1 + (1 - wk) * 0.15);
        walls.position.y = 0.25 * walls.scale.y;
        once('walls', () => {
          b.sound('pop');
          this.puff(X, 2, Z, { n: 8, ring: true, size: S * 0.22, spread: S * 1.6, up: 3, life: 0.5, color: '#e6dccb' });
        });
        [door, win1, win2].forEach((p, i) => {
          const k = clamp01((el - 0.2 - i * 0.05) / 0.16);
          p.visible = k > 0;
          p.scale.setScalar(Math.max(0.001, pop(k)));
        });
        const rk = clamp01((el - 0.3) / 0.22);
        roof.visible = rk > 0;
        const fall = 1 - rk * rk;
        roof.position.y = 0.7 + fall * 1.6;
        roof.rotation.z = fall * 0.4;
        if (rk >= 1) {
          once('roof', () => {
            b.sound('thud');
            b.onImpact?.();
            this.puff(X, S * 0.45, Z, { n: 10, ring: true, size: S * 0.3, spread: S * 2.2, up: 6, life: 0.7 });
            this.puff(X, 2, Z, { n: 6, size: S * 0.2, spread: S * 1.5, up: 12, life: 0.6, color: '#d8cdb8' });
          });
          const k = clamp01((el - 0.52) / 0.4);
          const sq = 1 - Math.sin(k * Math.PI * 2.5) * Math.exp(-k * 5) * 0.35;
          roof.scale.set(1 / Math.sqrt(sq), sq, 1 / Math.sqrt(sq));
          walls.scale.y = lerp(1, sq, 0.5);
          walls.position.y = 0.25 * walls.scale.y;
          roof.position.y = 0.5 * walls.scale.y + 0.2 * sq;
        }
        const ck = clamp01((el - 0.58) / 0.16);
        chimney.visible = ck > 0;
        chimney.scale.setScalar(Math.max(0.001, pop(ck)));
        if (ck >= 1) {
          b.smokeClock += dt;
          if (b.smokeClock > 0.12 && el < 1.5) {
            b.smokeClock = 0;
            const c = new THREE.Vector3();
            chimney.getWorldPosition(c);
            this.puff(c.x, c.y + S * 0.1, c.z, { n: 1, size: S * 0.16, spread: S * 0.15, up: S * 0.9, life: 0.9, opacity: 0.8, color: '#f0ece6' });
          }
        }
        const bk = clamp01((el - 0.7) / 0.25);
        badge.visible = bk > 0;
        badge.scale.setScalar(Math.max(0.001, pop(bk)));
        badge.rotation.z = Math.PI / 2 + (1 - bk) * Math.PI * 2;
        once('pop2', () => el > 0.7 && b.sound('pop'));
        // Hold, then tuck down into the cell's level pips.
        const out = clamp01((el - 1.45) / 0.3);
        if (out > 0) {
          const s = 1 - smooth(out);
          g.scale.set(b.size * (1 + out * 0.2) * Math.max(0.001, s), b.size * Math.max(0.001, s * (1 - out * 0.3)), b.size * Math.max(0.001, s));
        }
        if (el >= 1.75) {
          this.scene.remove(g);
          return false;
        }
      } else {
        // Knocked down a level: the roof slides off, the walls collapse into dust.
        const rk = clamp01(el / 0.45);
        roof.position.x = rk * rk * 0.9;
        roof.position.y = 0.7 + Math.sin(rk * Math.PI) * 0.3 - rk * rk * 0.6;
        roof.rotation.z = -rk * 1.4;
        once('crack', () => b.sound('down'));
        const wk = clamp01((el - 0.25) / 0.35);
        walls.scale.y = Math.max(0.001, 1 - smooth(wk));
        walls.position.y = 0.25 * walls.scale.y;
        [door, win1, win2, chimney, badge].forEach((p) => (p.visible = wk < 0.3));
        if (wk > 0.2) once('dust', () => this.puff(X, 3, Z, { n: 14, size: S * 0.3, spread: S * 2.4, up: 10, life: 0.9, color: '#b9a48a' }));
        roof.visible = rk < 1;
        if (el >= 1) {
          this.scene.remove(g);
          return false;
        }
      }
      return true;
    });
  }
}
