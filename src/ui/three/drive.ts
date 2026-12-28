import * as THREE from 'three';
import { PACE, TRAVEL } from '../speed';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { BOARD, COLOR_HEX, DEED_BY_ID } from '../../data/game';
import { Kit } from './hoods';
import { grow, type Plant } from './land-plants';
import { grain } from './surfaces';
import { foldGear } from './models';

/**
 * The street-level drive: the camera swoops from the normal view down to the kerb, follows the
 * token along its street from just behind and slightly above, then pulls back out to the board. At each
 * corner the board swings round under a steady camera, so the token is always seen from the same angle.
 *
 * Depth comes from real distance, not from sliding pictures. Each layer below stands at its own
 * distance from the camera, so everything passes at its own speed:
 *   1 bushes and a rail fence between the camera and the road (fastest)
 *   2 the road and the token
 *   3 things standing in each property's front yard
 *   4 the neighborhoods themselves
 *   5 the landscape in the middle of the board: shore, lake, woods, desert, mountains
 *   6 the far side of the board, seen from behind and enlarged so it reads as a skyline
 *   7 hills   8 clouds (slowest)
 *
 * Everything here is measured on a board `W` units across, and the whole drive is scaled to the board
 * on screen. The route is one loop, in units from the start of the bottom side; see `routeTo`.
 */
export interface DriveStage {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  sun: THREE.DirectionalLight;
  hoods: Map<number, THREE.Mesh>;
  /** The token's model, with its `userData.wheels`. The drive moves it, inside `scenery.root`. */
  model: THREE.Object3D;
  /** The inner landscape, sized to the board. */
  land: THREE.Object3D;
  scenery: Scenery;
  /** Board size in px. */
  w: number;
}

const IN = 1.5;
const OUT = 1.6;
const PULL_AWAY = 1.1; // the token sets off while the camera is still coming down
export const W = 822;
const LANE = 27; // the token's distance from the board's edge
const BEND = 48; // corner radius of the token's route
const QUARTER = Math.PI / 2;
/** Length of one straight, of a side with its corner, and of a full lap. */
const STRAIGHT = W - 2 * (LANE + BEND);
const SIDE = STRAIGHT + QUARTER * BEND;
export const LAP = 4 * SIDE;
/** Fog this far off is no fog. It is never removed, because that would recompile every material. */
export const FAR_FOG = 1e6;
export const SKY = '#bfe3f7';
/** Cruising height of the aircraft, and how long the helicopter takes to come down. */
const CRUISE = 62;
const HELI_LAND = 1.8;
/** The chase camera: how far it has swung round behind the token from square-on, and its lean from straight down. */
export const SWING = 0.72;
const LEAN = 1.24;
const UP = new THREE.Vector3(0, 1, 0);
const clamp01 = (t: number) => Math.min(1, Math.max(0, t));
const smoother = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
/** Repeatable scatter, so the scenery is the same on every drive. */
const rand = (n: number) => {
  const s = Math.sin(n * 127.1 + 11.7) * 43758.5453;
  return s - Math.floor(s);
};

export type TokenKind = 'car' | 'ship' | 'jet' | 'helicopter';

/** How the board is seen when nothing is moving: lean from straight down (rad), eye distance, and
 * the height of board that fills the canvas, both in px. */
export interface Home {
  lean: number;
  dist: number;
  frame: number;
}

/** How far along the loop a space lies. */
export function routeTo(space: number) {
  const side = Math.floor(space / 9);
  const start = side * SIDE;
  const i = space % 9;
  if (i === 0) return start - (side ? (QUARTER * BEND) / 2 : 0);
  const cell = (W - 8) / 10.7;
  return start + 4 + cell * (1.35 + i - 0.5) - LANE - BEND;
}
/** Where a space begins and ends along the loop. The corners take what is left between the straights. */
function spanOf(space: number): [number, number] {
  const half = (W - 8) / 10.7 / 2;
  if (space % 9) return [routeTo(space) - half, routeTo(space) + half];
  return [routeTo(space === 0 ? 35 : space - 1) + half - (space === 0 ? LAP : 0), routeTo(space + 1) - half];
}
const spaceColor = (space: number) => {
  const s = BOARD[space];
  return s.kind === 'property' ? COLOR_HEX[DEED_BY_ID[s.deed].color] : s.kind === 'event' ? '#f5c84c' : s.kind === 'location' ? '#56b4e9' : '#ffffff';
};
/** Direction of travel at `d` along the loop: 0 along the bottom, a quarter turn more per side. */
export function heading(d: number) {
  const q = Math.floor(d / SIDE);
  return (q + Math.max(0, (d - q * SIDE - STRAIGHT) / (SIDE - STRAIGHT))) * QUARTER;
}
/** Which way the camera faces: the heading, eased in before each corner and out after it. */
function facing(d: number) {
  let sum = 0;
  let weight = 0;
  for (let i = -20; i <= 20; i++) {
    const k = 1 + Math.cos((i / 21) * Math.PI);
    sum += heading(d + i * 6.5) * k;
    weight += k;
  }
  return sum / weight;
}
/** Point on the loop, `out` towards the outside of the board from the token's line. */
export function at(d: number, out = 0, y = 0) {
  const q = Math.floor(d / SIDE);
  const u = d - q * SIDE;
  const half = STRAIGHT / 2;
  const bend = Math.max(0, (u - STRAIGHT) / BEND);
  const x = bend ? -half - Math.sin(bend) * (BEND + out) : half - u;
  const z = half + Math.cos(bend) * (BEND + out);
  return new THREE.Vector3(x, y, z).applyAxisAngle(UP, -q * QUARTER);
}

/**
 * Everything the drive adds around the board: ground, road and canal, front yards, fence, hills and
 * clouds. Built once and kept, hidden, between drives.
 */
export class Scenery {
  readonly root = new THREE.Group();
  readonly road = new THREE.Group();
  readonly canal = new THREE.Group();
  readonly sky = new THREE.Group();
  readonly lowClouds = new THREE.Group();
  readonly fades: THREE.MeshStandardMaterial[] = [];
  readonly dust: { m: THREE.Mesh; mat: THREE.MeshStandardMaterial }[] = [];
  /** The board's spaces, marked out on the street: their outlines, and a glow for each. */
  private outlines = new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, depthWrite: false });
  private glows: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>[] = [];
  private mats = new Map<string, THREE.MeshStandardMaterial>();
  private parent: THREE.Object3D = this.root;

  private mat(color: string) {
    let m = this.mats.get(color);
    if (!m) {
      m = new THREE.MeshStandardMaterial({ color, roughness: 0.85, transparent: true });
      const [size, amount] = ({ '#8ab865': [60, 0.3], '#4a505c': [40, 0.2], '#d5cfc2': [16, 0.16] } as Record<string, [number, number]>)[color] ?? [0, 0];
      if (size) grain(m, size, amount);
      this.mats.set(color, m);
      this.fades.push(m);
    }
    return m;
  }
  private put(geo: THREE.BufferGeometry, color: string, x: number, y: number, z: number, shadow = true) {
    const m = new THREE.Mesh(geo, this.mat(color));
    m.position.set(x, y, z);
    m.castShadow = shadow;
    m.receiveShadow = true;
    this.parent.add(m);
    return m;
  }
  private slab(w: number, d: number, color: string, x: number, y: number, z: number) {
    const m = this.put(new THREE.PlaneGeometry(w, d), color, x, y, z, false);
    m.rotation.x = -Math.PI / 2;
    return m;
  }
  /** A band of ground following the loop, between two distances from the token's line. */
  private ring(from: number, to: number, color: string, y: number) {
    const outline = <T extends THREE.Path>(path: T, out: number) => {
      const [a, r] = [STRAIGHT / 2, BEND + out];
      path.moveTo(a, a + r);
      for (const [x, z, start] of [[-a, a, QUARTER], [-a, -a, 2 * QUARTER], [a, -a, 3 * QUARTER], [a, a, 0]]) path.absarc(x, z, r, start, start + QUARTER, false);
      return path;
    };
    const shape = outline(new THREE.Shape(), to);
    shape.holes.push(outline(new THREE.Path(), from));
    const m = this.put(new THREE.ShapeGeometry(shape, 10), color, 0, y, 0, false);
    m.rotation.x = -QUARTER;
    return m;
  }
  /** A flat strip along the loop. */
  private strip(d0: number, d1: number, from: number, to: number, y: number) {
    const n = Math.max(1, Math.ceil((d1 - d0) / 6));
    const pos: number[] = [];
    const index: number[] = [];
    for (let i = 0; i <= n; i++) {
      const d = (lerp(d0, d1, i / n) + LAP) % LAP;
      pos.push(...at(d, from, y).toArray(), ...at(d, to, y).toArray());
      if (i) index.push(2 * i - 2, 2 * i, 2 * i - 1, 2 * i - 1, 2 * i, 2 * i + 1);
    }
    return new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)).setIndex(index);
  }
  private markSpaces() {
    const lines: THREE.BufferGeometry[] = [];
    for (let n = 0; n < BOARD.length; n++) {
      const [a, b] = spanOf(n);
      // The line where this space begins, and its two long edges.
      lines.push(this.strip(a - 0.8, a + 0.8, -22, 44, 0.4), this.strip(a + 0.8, b - 0.8, -22, -20.8, 0.4), this.strip(a + 0.8, b - 0.8, 42.8, 44, 0.4));
      const glow = new THREE.Mesh(this.strip(a + 0.8, b - 0.8, -20.8, 42.8, 0.3), new THREE.MeshBasicMaterial({ color: spaceColor(n), transparent: true, depthWrite: false }));
      this.glows.push(glow);
      this.root.add(glow);
    }
    this.root.add(new THREE.Mesh(mergeGeometries(lines), this.outlines));
    lines.forEach((g) => g.dispose());
  }
  /** Light up the space the token is over; the ones behind it fade out. `x` is how far along the loop it is. */
  showSpaces(x: number, shown: number) {
    this.outlines.opacity = 0.42 * shown;
    this.glows.forEach((m, n) => {
      const [a, b] = spanOf(n);
      const into = (((x - a) % LAP) + LAP) % LAP;
      m.material.opacity = 0.34 * shown * clamp01(into / 14) * (1 - clamp01((into - (b - a)) / 60));
      m.visible = m.material.opacity > 0;
    });
  }

  private bushes: Plant[] = [];
  private bush(x: number, z: number, r: number, color: string) {
    const turn = this.parent.rotation.y;
    for (const [dx, dz, s] of [[0, 0, 2.3], [r * 1.05, r * 0.25, 1.7], [-r * 0.8, r * 0.3, 1.4]]) {
      const at = new THREE.Vector3(x + dx, 0, z + dz).applyAxisAngle(UP, turn);
      const n = this.bushes.length;
      this.bushes.push({ type: 'bush', x: at.x, y: 0, z: at.z, size: r * s, color, turn: rand(n) * 6, tone: 0.85 + rand(n + 7) * 0.3 });
    }
  }
  private lamp(x: number, z: number, h: number, banner?: string) {
    this.put(new THREE.CylinderGeometry(h * 0.012, h * 0.02, h, 8), '#2b3140', x, h / 2, z);
    this.put(new THREE.BoxGeometry(h * 0.2, h * 0.018, h * 0.02), '#2b3140', x - h * 0.09, h, z);
    this.put(new THREE.SphereGeometry(h * 0.035, 10, 8), '#ffe9a8', x - h * 0.18, h * 0.975, z);
    if (banner) this.put(new THREE.BoxGeometry(h * 0.12, h * 0.26, 0.6), banner, x + h * 0.075, h * 0.72, z);
  }

  constructor() {
    const edge = W / 2;
    // Ground: park, pavement, road, near verge.
    this.slab(12000, 12000, '#8ab865', 0, -0.4, 0);
    this.ring(-33.5, -24.5, '#d5cfc2', 0.1);
    this.ring(46.5, 55.5, '#d5cfc2', 0.1);
    // The ship gets a canal where the others get a road.
    for (const [canal, group] of [[false, this.road], [true, this.canal]] as const) {
      this.root.add(group);
      this.parent = group;
      this.ring(-25, 47, canal ? '#3f9fd0' : '#4a505c', 0);
      for (let d = 0, i = 0; d < LAP; d += 28, i++) {
        const dash = this.slab(canal ? 9 + rand(i) * 12 : 13, 1.3, canal ? '#a9dcf0' : '#f4d35e', 0, 0, 0);
        dash.position.copy(at(d, 15 + (canal ? (rand(i + 70) - 0.5) * 50 : 0), 0.2));
        dash.rotation.z = -heading(d);
      }
    }

    this.markSpaces();

    // 3: each property's front yard, and lamp posts flying its color.
    const cell = (W - 8) / 10.7;
    for (let n = 0; n < BOARD.length; n++) {
      const i = n % 9;
      if (i === 0) {
        this.parent = new THREE.Group();
        this.parent.rotation.y = -(n / 9) * QUARTER;
        this.root.add(this.parent);
        this.roadside(n / 9);
        continue;
      }
      const x = W / 2 - 4 - cell * 1.35 - cell * (i - 0.5);
      const color = spaceColor(n);
      this.lamp(x + cell * 0.48, edge - 55, 38, color);
      const z = edge - 62;
      if (i % 3 === 0) {
        // Mailbox
        this.put(new THREE.BoxGeometry(1, 7, 1), '#7a5a3c', x - 12, 3.5, z + 3);
        this.put(new THREE.BoxGeometry(5, 3.4, 3), color, x - 12, 8, z + 3);
      } else if (i % 3 === 1) {
        // Fire hydrant
        this.put(new THREE.CylinderGeometry(1.5, 1.8, 6, 10), '#d8372f', x + 16, 3, z + 4);
        this.put(new THREE.SphereGeometry(1.7, 10, 8), '#d8372f', x + 16, 6, z + 4);
      } else {
        // Bench
        this.put(new THREE.BoxGeometry(14, 1, 4), '#a8703f', x - 14, 4, z + 2);
        this.put(new THREE.BoxGeometry(14, 4, 0.8), '#a8703f', x - 14, 7, z);
        for (const s of [-5, 5]) this.put(new THREE.BoxGeometry(1, 4, 3), '#2b3140', x - 14 + s, 2, z + 2);
      }
      this.bush(x + 4, z + 1, 2.6, '#4b7336');
    }

    this.parent = this.root;

    // 7 and 8: hills and clouds, all the way round.
    for (let i = 0; i < 26; i++) {
      const a = ((i + rand(i) * 0.4) / 26) * Math.PI * 2;
      const r = W / 2 + 720 + rand(i + 4) * 260;
      const hill = this.put(new THREE.SphereGeometry(1, 24, 12), i % 2 ? '#7fae8a' : '#92bd97', Math.sin(a) * r, -40, Math.cos(a) * r, false);
      hill.scale.set(330, 190 + rand(i + 8) * 130, 120);
      hill.rotation.y = a;
    }
    const cloudMat = new THREE.MeshBasicMaterial({ color: '#ffffff', fog: false, transparent: true, opacity: 0.92 });
    for (let i = 0; i < 26; i++) {
      const g = new THREE.Group();
      for (const [x, y, r] of [[-46, 0, 30], [0, 12, 44], [48, 2, 32], [84, -6, 20]]) {
        const p = new THREE.Mesh(new THREE.SphereGeometry(r, 14, 10), cloudMat);
        p.position.set(x, y, 0);
        p.scale.y = 0.62;
        g.add(p);
      }
      const a = ((i + rand(i) * 0.5) / 26) * Math.PI * 2;
      g.position.set(Math.sin(a) * (W / 2 + 1150), 430 + rand(i + 2) * 190, Math.cos(a) * (W / 2 + 1150));
      g.rotation.y = a;
      g.scale.setScalar(1 + rand(i + 6) * 0.6);
      this.sky.add(g);
    }
    // Aircraft also pass small clouds at their own height, behind the neighborhoods.
    for (let i = 0; i < 28; i++) {
        const g = new THREE.Group();
        for (const [x, y, r] of [[-11, 0, 7], [0, 3, 10], [12, 0, 7]]) {
          const p = new THREE.Mesh(new THREE.SphereGeometry(r, 12, 9), cloudMat);
          p.position.set(x, y, 0);
          p.scale.y = 0.6;
          g.add(p);
        }
        g.position.copy(at((i / 28) * LAP, -73 - rand(i + 32) * 120, 118 + rand(i + 31) * 26));
        g.rotation.y = -heading((i / 28) * LAP);
        this.lowClouds.add(g);
      }
    this.root.add(this.sky, this.lowClouds);
    this.settle();
    // The bushes, in a skin of their own that can fade in with the rest.
    const { meshes, stand } = grow(this.bushes);
    stand.dispose();
    for (const m of meshes) {
      const skin = m.material as THREE.MeshStandardMaterial;
      const own = skin.clone();
      own.onBeforeCompile = skin.onBeforeCompile;
      m.material = own;
      m.castShadow = m.receiveShadow = true;
      this.fades.push(own);
      this.root.add(m);
    }
    this.root.visible = false;
    // Puffs of dust, spray, vapor or rotor wash.
    for (let i = 0; i < 18; i++) {
      const mat = new THREE.MeshStandardMaterial({ color: '#e9e3d6', transparent: true, depthWrite: false });
      const m = new THREE.Mesh(new THREE.SphereGeometry(1, 9, 7), mat);
      this.root.add(m);
      this.dust.push({ m, mat });
    }
  }

  /** 1: what stands between the camera and the road on one side. */
  private roadside(side: number) {
    const edge = W / 2;
    for (let i = -5; i < 6; i++) {
      const n = i + side * 23;
      this.bush(i * 97 + rand(n) * 40, edge + 92 + rand(n + 50) * 26, 7 + rand(n + 9) * 4, i % 2 ? '#41682f' : '#587f38');
      if (Math.abs(i) < 4) this.bush(i * 151 + rand(n + 20) * 60, edge + 178, 9 + rand(n + 3) * 4, '#3a5f2f');
    }
    // A low rail fence, streaking past below the token.
    const reach = edge + 66;
    const gap = reach / Math.round(reach / 22);
    for (let x = -reach; x < reach - 1; x += gap) this.put(new THREE.BoxGeometry(1.8, 8, 1.8), '#f3efe4', x, 4, reach);
    for (const y of [3, 6.4]) this.put(new THREE.BoxGeometry(2 * reach, 1.2, 0.8), '#f3efe4', 0, y, reach);
  }

  /** Join everything that never moves into one mesh per color, so a full lap stays cheap to draw. */
  private settle() {
    this.root.updateMatrixWorld(true);
    const groups = new Map<string, THREE.Mesh[]>();
    this.root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh || !this.fades.includes(m.material as THREE.MeshStandardMaterial)) return;
      // The road and the canal take turns, so they stay apart.
      const home = [this.road, this.canal].find((g) => g === m.parent) ?? this.root;
      const key = [home.uuid, (m.material as THREE.Material).uuid, m.castShadow].join();
      groups.set(key, [...(groups.get(key) ?? []), m]);
    });
    for (const list of groups.values()) {
      const joined = new THREE.Mesh(mergeGeometries(list.map((m) => m.geometry.applyMatrix4(m.matrixWorld))), list[0].material);
      joined.castShadow = list[0].castShadow;
      joined.receiveShadow = true;
      const home = [this.road, this.canal].find((g) => g === list[0].parent) ?? this.root;
      list.forEach((m) => m.removeFromParent());
      home.add(joined);
    }
  }

  dispose() {
    this.root.traverse((o) => (o as THREE.Mesh).isMesh && (o as THREE.Mesh).geometry.dispose());
  }
}

/** Where the token stood before the drive, and the slot it settles in: px from the board's middle. */
export interface Rest {
  x: number;
  z: number;
  /** Turn about the vertical (rad), and model size. */
  turn: number;
  size: number;
}

/** Pace of the whole sequence. Its timings are written for 1. */
const TEMPO = 1.25 * PACE;
/** However far it goes, the token is under way for at most this long (before `TRAVEL`). */
const LONGEST = 9;

/** How much faster the trip runs once someone taps to skip it. */
const HURRY = 7;

/** Seconds each part takes, before `TEMPO`. */
function plan(token: TokenKind, length: number) {
  const flies = token === 'jet' || token === 'helicopter';
  const pace = { car: 118, ship: 92, jet: 112, helicopter: 112 }[token];
  const driveTime = Math.min(LONGEST, Math.max(flies ? 3.4 : 2.2, length / pace)) / TRAVEL;
  // The helicopter lifts off before it sets out, and comes straight down once it has arrived.
  const start = PULL_AWAY + (token === 'helicopter' ? 0.8 : 0);
  // Aircraft are down and still before the camera leaves; the car and ship are left mid-stop.
  const leave = start + driveTime + (flies ? (token === 'helicopter' ? HELI_LAND - 0.35 : 0) + 0.4 : -OUT * 0.25);
  return { flies, start, driveTime, leave, duration: leave + OUT };
}
/** Distance from one space forward to another. */
const between = (from: number, to: number) => routeTo(to) - routeTo(from) + (to <= from ? LAP : 0);
/** How long a drive takes on screen, in ms. */
export const driveMs = (token: TokenKind, from: number, to: number) => (plan(token, between(from, to)).duration / TEMPO) * 1000;

export class StreetDrive {
  /** How far the camera is into the street view, 0 at the board to 1 at the kerb. */
  near = 0;
  private t = 0;
  private hurry = false;
  private from: number;
  private to: number;
  private size: number;
  private wheelR: number;
  private flies: boolean;
  private start: number;
  private driveTime: number;
  private leave: number;
  private duration: number;
  private landY: number;
  private hoodY = new Map<THREE.Mesh, { y: number; side: number }>();
  private fog: THREE.Fog;
  /** Board px per drive unit. */
  private k: number;
  private spaces: number[] = [];

  constructor(
    private s: DriveStage,
    private token: TokenKind,
    fromSpace: number,
    toSpace: number,
    /** Where the token starts and ends, on the board as seen from above. */
    private rest: { start: Rest; end: Rest },
    /** Called as the token passes each space. */
    private onSpace: () => void = () => {},
  ) {
    this.k = s.w / W;
    this.size = token === 'jet' ? 54 : 46;
    this.wheelR = this.size * 0.122;
    this.from = routeTo(fromSpace);
    this.to = this.from + between(fromSpace, toSpace);
    const p = plan(token, this.to - this.from);
    this.flies = p.flies;
    this.start = p.start;
    this.driveTime = p.driveTime;
    this.leave = p.leave;
    this.duration = p.duration;
    for (let i = fromSpace; i !== toSpace; ) {
      i = (i + 1) % BOARD.length;
      this.spaces.push(this.from + between(fromSpace, i));
    }
    for (const [space, m] of s.hoods) this.hoodY.set(m, { y: m.scale.y, side: Math.floor(space / 9) });
    this.landY = s.land.scale.y;
    this.fog = s.scene.fog as THREE.Fog;

  }

  private begin() {
    const { s, token } = this;
    const { scenery } = s;
    scenery.root.scale.setScalar(this.k);
    scenery.root.visible = true;
    scenery.road.visible = token !== 'ship';
    scenery.canal.visible = token === 'ship';
    const white = token === 'jet' || token === 'ship';
    scenery.dust.forEach(({ mat }) => {
      mat.color.set(white ? '#ffffff' : '#e9e3d6');
      mat.emissive.set(white ? '#8a98a5' : '#000000');
    });
    scenery.root.add(s.model);
  }

  /** Move on by `dt` seconds. Returns false once the camera is home again. */
  step(dt: number, view: { aspect: number; crop: number }, home: Home) {
    // Hurrying runs the rest of the trip fast, then leaves at the normal pace.
    if (!this.t) this.begin();
    this.t += dt * TEMPO * (this.hurry && this.t < this.leave ? HURRY : 1);
    if (this.t >= this.duration) return false;
    const x = this.dist(this.t);
    while (this.spaces.length && x >= this.spaces[0] - 1) {
      this.spaces.shift();
      this.onSpace();
    }
    this.frame(this.t, view, home);
    return true;
  }
  /** Skip ahead to the end of the trip. */
  skip() {
    this.hurry = true;
  }
  /** Real time left, in ms. */
  get left() {
    const trip = Math.max(0, this.leave - this.t) / (this.hurry ? HURRY : 1);
    const exit = this.duration - Math.max(this.t, this.leave);
    return (Math.max(0, trip + exit) / TEMPO) * 1000;
  }

  /** Put everything the drive borrowed back as it was. */
  finish() {
    const { s } = this;
    for (const [m, { y }] of this.hoodY) m.scale.y = y;
    s.land.scale.y = this.landY;
    s.scenery.root.visible = false;
    s.model.removeFromParent();
    this.fog.near = FAR_FOG;
    this.fog.far = FAR_FOG * 2;
    s.sun.target.position.set(0, 0, 0);
  }

  /** Height above the road at time t: 0 for the car and ship. */
  private altitude(t: number) {
    if (this.token === 'helicopter') {
      const landing = this.start + this.driveTime - 0.35;
      return CRUISE * (smoother(clamp01((t - PULL_AWAY) / 1.4)) - smoother(clamp01((t - landing) / HELI_LAND)));
    }
    if (this.token === 'jet') {
      // A take-off run, a climb, a level stretch, a glide down, and a roll to a stop.
      const u = (t - this.start) / this.driveTime;
      return CRUISE * (smoother(clamp01((u - 0.17) / 0.31)) - smoother(clamp01((u - 0.52) / 0.32)));
    }
    return 0;
  }

  /** Distance driven (0..1) at time t: a brisk launch, a cruise, and firm braking. */
  private along(t: number) {
    const u = clamp01((t - this.start) / this.driveTime);
    // A long drive does not take longer to get going or to stop.
    const brisk = Math.min(1, 7 / TRAVEL / this.driveTime);
    const [a, b] = (this.token === 'jet' ? [0.26, 0.32] : this.flies ? [0.3, 0.34] : [0.22, 0.2]).map((n) => n * brisk);
    const v = 1 / (1 - a / 2 - b / 2);
    if (u < a) return (v * u * u) / (2 * a);
    if (u <= 1 - b) return v * (u - a / 2);
    const k = 1 - u;
    return 1 - (v * k * k) / (2 * b);
  }
  private dist(t: number) {
    return lerp(this.from, this.to, this.along(t));
  }
  /** Height of the road surface: small steady roughness, plus a bump at every property line. */
  private road(x: number) {
    if (this.token === 'ship') return 1.1 * Math.sin(x * 0.09) + 0.5 * Math.sin(x * 0.21 + 1);
    const cell = W / 10.7;
    const seam = ((x / cell) % 1 + 1) % 1;
    return 0.16 * Math.sin(x * 0.55) + 0.12 * Math.sin(x * 1.27 + 1) + 1.5 * Math.exp(-(((seam - 0.5) * cell) ** 2) / 7);
  }

  /** Tire dust, bow spray, vapor trails or rotor wash, whichever suits the token. */
  private puff({ m, mat }: { m: THREE.Mesh; mat: THREE.MeshStandardMaterial }, i: number, t: number, near: number) {
    const { size, token } = this;
    const n = this.s.scenery.dust.length;
    const life = token === 'jet' ? 0.9 : 0.75;
    const born = t - (((t + (i / n) * life) % life) + life) % life;
    const k = (t - born) / life;
    const bx = this.dist(born);
    const speed = clamp01(Math.abs(this.dist(born + 0.01) - bx) / 0.4);
    const alt = this.altitude(born);
    const side = i % 2 ? 1 : -1;
    const pulse = (time: number, width: number) => Math.exp(-(((born - time) / width) ** 2));
    m.rotation.y = -heading(born);
    if (token === 'helicopter') {
      // Rotor wash: a ring rolling outwards along the ground, only while it is low.
      const a = i * 2.4;
      const reach = size * (0.4 + k * 1.1);
      m.position.copy(at(bx + Math.cos(a) * reach, Math.sin(a) * reach * 0.6, 1.5 + k * 4));
      m.scale.setScalar(1.5 + k * 4);
      mat.opacity = near * (1 - k) * 0.55 * clamp01(1 - this.altitude(t) / 26) * clamp01((t - PULL_AWAY + 0.4) / 0.4);
    } else if (token === 'jet') {
      const touch = pulse(this.start + this.driveTime * 0.83, 0.12);
      const airborne = clamp01((alt - 10) / 20);
      m.position.copy(at(bx - size * (airborne > 0 ? 0.45 : 0.1), side * size * (airborne > 0 ? 0.42 : 0.12), alt + (airborne > 0 ? size * 0.22 : 1 + k * 6)));
      m.scale.set(airborne > 0 ? 6 : 1.5 + k * 5, airborne > 0 ? 1.3 + k * 1.2 : 0.7 + k * 4, 1 + k * 3);
      mat.opacity = near * (1 - k) * Math.max(airborne * 0.75, touch * 0.8);
    } else if (token === 'ship') {
      // Spray at the bow and a wake behind the stern.
      const bow = i % 3 === 0;
      m.position.copy(at(bx + size * (bow ? 0.5 : -0.5), side * size * (0.1 + k * 0.28), bow ? 0.5 + Math.sin(k * Math.PI) * 2.5 : 0.4));
      m.scale.set(1.5 + k * 5, bow ? 1.2 + k : 0.7, 1.5 + k * 3);
      mat.opacity = near * (1 - k) * speed * 0.8;
    } else {
      const launch = pulse(this.start + 0.15, 0.35);
      const brake = pulse(this.start + this.driveTime - 0.35, 0.35);
      m.position.copy(at(bx - size * 0.42 - k * 9, (rand(i) - 0.3) * size * 0.4, 1 + k * 7));
      m.scale.setScalar(1 + k * 5);
      mat.opacity = near * (1 - k) * speed * (0.1 + 0.6 * Math.max(launch, brake));
    }
  }

  /**
   * Pose everything for `t` seconds into the drive. `aspect` is the shape of the canvas, and `crop`
   * the share of its height that shows during the drive.
   */
  private frame(t: number, view: { aspect: number; crop: number }, home: Home) {
    const { s, k } = this;
    const { scenery } = s;
    const near = smoother(clamp01(t / IN)) * (1 - smoother(clamp01((t - this.leave) / OUT)));
    this.near = near;

    // The token glides out of its slot on the tile, grows to its size on the road, and back.
    const end = this.start + this.driveTime;
    const arrived = smoother(clamp01((t - end) / (this.duration - end)));
    const slot = arrived > 0 ? this.rest.end : this.rest.start;
    const onRoad = arrived > 0 ? 1 - arrived : smoother(clamp01(t / this.start));
    const size = lerp(slot.size / k, this.size, onRoad);
    const x = this.dist(t);
    const dt = 1 / 120;
    const v = (this.dist(t + dt) - this.dist(t - dt)) / (2 * dt); // px per second
    // Eased back to the pace the poses are tuned for, so a fast launch doesn't tip the token over.
    const acc = (this.dist(t + dt) - 2 * x + this.dist(t - dt)) / (dt * dt) / TRAVEL ** 2;
    const course = heading(x);
    const turning = (heading(x + 24) - heading(x - 24)) / 48; // radians per px

    // Token: each axle rides the road, so the body rises and rocks over every bump. The body lags
    // a little behind the wheels, as on real springs, squats on launch and dives on braking.
    const axle = size * 0.29;
    const lag = v * 0.035;
    const front = this.road(x + axle - lag);
    const rear = this.road(x - axle - lag);
    const speed = clamp01(v / 110);
    const alt = this.altitude(t);
    const climb = (this.altitude(t + dt) - this.altitude(t - dt)) / (2 * dt);
    const grounded = 1 - clamp01(alt / 6);
    let pitch = Math.atan2(front - rear, axle * 2) * 0.9 + clamp01(v / 20) * (this.token === 'car' ? 0.0009 : 0.0003) * acc;
    if (this.token === 'jet') {
      const u = (t - this.start) / this.driveTime;
      const flare = Math.exp(-(((u - 0.8) / 0.045) ** 2)); // nose up just before the wheels touch
      pitch = pitch * grounded + Math.atan2(climb, Math.max(60, v)) * 0.6 + flare * 0.2;
    } else if (this.token === 'helicopter') {
      // Leans into the acceleration, rears back to slow down.
      pitch = pitch * grounded - (1 - grounded) * (0.1 * speed + 0.0016 * acc);
    }
    const model = s.model;
    const sway = this.flies ? (1 - grounded) * Math.sin(t * 2.3) : 0;
    const buzz = this.token === 'ship' ? 0 : Math.sin(t * 34) * 0.07;
    model.position.copy(at(x, 0, alt + (front + rear) * 0.5 * grounded + buzz + sway * 0.8));
    model.position.x = lerp(slot.x / k, model.position.x, onRoad);
    model.position.z = lerp(slot.z / k, model.position.z, onRoad);
    const roll = this.token === 'ship' ? Math.sin(t * 1.9) * 0.05 : Math.sin(t * 9.3) * 0.006 * speed * grounded + sway * 0.045;
    // Aircraft bank into a corner; the car and ship roll outwards.
    const lean = turning * v * (this.flies ? 0.22 * (1 - grounded) : -0.035);
    const turn = Math.PI - course;
    const off = Math.atan2(Math.sin(slot.turn - turn), Math.cos(slot.turn - turn));
    model.rotation.set((roll + lean) * onRoad, turn + off * (1 - onRoad), pitch * onRoad, 'YXZ');
    model.scale.setScalar(size);
    const parts = model.userData as { wheels?: THREE.Object3D[]; rotor?: THREE.Object3D; tailRotor?: THREE.Object3D };
    if (this.token === 'jet') {
      // Wheels up once it is climbing, and down again in good time for the landing.
      const u = (t - this.start) / this.driveTime;
      foldGear(model, smoother(clamp01((u - 0.25) / 0.13)) * (1 - smoother(clamp01((u - 0.58) / 0.14))));
    }
    parts.wheels?.forEach((o) => (o.rotation.y = -(x - this.from) / this.wheelR));
    if (parts.rotor) parts.rotor.rotation.y = t * 19;
    if (parts.tailRotor) parts.tailRotor.rotation.z = t * 23;

    scenery.dust.forEach((d, i) => this.puff(d, i, t, near));

    // Scenery fades in as the camera comes down. The far side grows into a skyline.
    const shown = smoother(clamp01((near - 0.6) / 0.3));
    scenery.fades.forEach((m) => {
      m.opacity = shown;
      m.transparent = shown < 1;
      m.visible = shown > 0;
    });
    scenery.showSpaces(x, shown);
    scenery.sky.visible = near > 0.6;
    scenery.lowClouds.visible = near > 0.6 && this.flies;

    // The board swings round with the token, always back to upright by the time the camera is home.
    const upright = Math.round(facing(x) / (4 * QUARTER)) * 4 * QUARTER;
    const yaw = lerp(upright, facing(x), near);
    const outward = (v3: THREE.Vector3) => v3.applyAxisAngle(UP, -yaw);
    for (const [m, { y, side }] of this.hoodY) {
      const away = (1 - Math.cos(side * QUARTER - yaw)) / 2;
      m.scale.y = y * (1 + 1.6 * near * away * away);
    }
    s.land.scale.y = this.landY * lerp(1, 1.5, near);
    this.fog.near = lerp(20000, 480, near ** 0.2) * k;
    this.fog.far = lerp(40000, 2300, near ** 0.2) * k;

    // Camera: a little ahead of the token, breathing with the road.
    const look = clamp01(v / 110);
    const ahead = new THREE.Vector3(-26 * look, 0, 0);
    // A squarer picture takes in more height, so there is still room to see what is coming.
    const roomy = Math.max(1, (1.55 * view.crop) / view.aspect);
    // Everyone is seen from behind the shoulder and slightly above. The camera rides up and down with the
    // aircraft, and feels a little of the road under the car.
    const height = this.flies ? 24 * roomy + this.altitude(t - 0.1) * 0.94 : 20 * roomy + this.road(x) * 0.25;
    const street = { lean: LEAN, dist: 400, frame: ((this.flies ? 150 : 138) * roomy) / view.crop };
    const swing = SWING * near;
    const cam = s.camera;
    const tilt = lerp(home.lean, street.lean, near);
    const dist = Math.exp(lerp(Math.log(home.dist / k), Math.log(street.dist), near));
    const frame = Math.exp(lerp(Math.log(home.frame / k), Math.log(street.frame), near));
    const target = at(x, 0, height)
      .add(outward(ahead))
      .multiplyScalar(1 - (1 - near) ** 1.6);
    cam.up.copy(outward(new THREE.Vector3(0, 0, -1).applyAxisAngle(UP, swing)));
    cam.position.copy(target).add(outward(new THREE.Vector3(0, Math.cos(tilt) * dist, Math.sin(tilt) * dist).applyAxisAngle(UP, swing)));
    cam.position.multiplyScalar(k);
    cam.fov = (2 * Math.atan(frame / 2 / dist) * 180) / Math.PI;
    cam.aspect = view.aspect;
    cam.near = dist * 0.2 * k;
    cam.far = (dist + 4200) * k;
    cam.lookAt(target.multiplyScalar(k));
    cam.updateProjectionMatrix();

    // Shadows follow the token, tight and sharp up close.
    const reach = lerp(s.w * 0.75, 300 * k, near);
    const c = s.sun.shadow.camera;
    c.left = c.bottom = -reach;
    c.right = c.top = reach;
    c.near = 1;
    c.far = s.w * 2.5;
    c.updateProjectionMatrix();
    s.sun.target.position.copy(at(x, -60)).multiplyScalar(near * k);
    s.sun.position.copy(s.sun.target.position).add(outward(new THREE.Vector3(-0.42, 0.8, lerp(-0.25, 0.42, near)).multiplyScalar(s.w)));
  }
}

/** What stands on each corner square, front towards +z. Side 0 GO, 1 Jail, 2 Free Parking, 3 Go to Jail. */
export function cornerModel(side: number): THREE.BufferGeometry {
  const k = new Kit(['#d8372f', '#f39a1f', '#2f7fd8', '#2456c8'][side]);
  k.wall = 'brick';
  k.paint({ '#a9a59b': 'stone', '#959187': 'stone', '#d9d4c8': 'stucco', '#b9b3a5': 'stucco', '#8d9296': 'metal' });
  if (side === 0) {
    // A starting arch with checkered trim and flags.
    for (const x of [-0.46, 0.46]) {
      k.box(0.14, 0.86, 0.14, '#f3efe4', x, 0, 0);
      k.box(0.2, 0.08, 0.2, k.accent, x, 0, 0);
      k.flag(x, 1.08, 0, 0.18);
    }
    k.box(1.12, 0.24, 0.16, k.accent, 0, 0.84, 0);
    for (const face of [-1, 1]) for (let i = 0; i < 14; i++) k.box(0.075, 0.045, 0.012, i % 2 ? '#20242e' : '#ffffff', -0.49 + i * 0.075, 0.85, face * 0.084);
    k.tree(-0.78, -0.1, 0.34);
    k.tree(0.76, -0.1, 0.34);
  } else if (side === 1) {
    // Jail: a stone block with barred windows, a wall and two watchtowers.
    k.box(0.9, 0.62, 0.5, '#a9a59b', 0, 0, -0.1);
    k.merlons(0.9, 0, 0.62, 0.13, '#a9a59b', 7);
    for (const y of [0.16, 0.4]) for (const x of [-0.28, 0, 0.28]) {
      if (y < 0.2 && x === 0) continue;
      k.box(0.15, 0.13, 0.02, '#2a2e38', x, y, 0.155);
      for (const b of [-0.045, 0, 0.045]) k.box(0.012, 0.13, 0.02, '#cfd3d9', x + b, y, 0.165);
    }
    k.door(0, 0.155, 0.15, 0.24, 0, '#6f6b63');
    for (const x of [-0.6, 0.6]) {
      k.cyl(0.11, 0.78, '#959187', x, 0, 0.1);
      k.cyl(0.15, 0.14, '#f3efe4', x, 0.78, 0.1);
      k.cone(0.18, 0.15, k.accent, x, 0.92, 0.1);
    }
  } else if (side === 2) {
    // Free Parking: an open two-deck garage with a tall P sign.
    for (const y of [0, 0.26, 0.52]) k.box(1.1, 0.05, 0.56, '#d9d4c8', 0, y, -0.08);
    for (const x of [-0.5, 0, 0.5]) for (const z of [-0.32, 0.16]) k.box(0.06, 0.52, 0.06, '#b9b3a5', x, 0, z);
    for (const [i, [x, y]] of [[-0.3, 0.05], [0.24, 0.05], [-0.24, 0.31], [0.3, 0.31], [0.05, 0.57]].entries()) {
      const c = ['#e03131', '#f5c84c', '#37b24d', '#1c7ed6', '#f3efe4'][i];
      k.box(0.24, 0.07, 0.13, c, x, y + 0.02, 0.08);
      k.box(0.13, 0.06, 0.11, '#9fc7e0', x, y + 0.09, 0.08);
      for (const w of [-0.07, 0.07]) k.box(0.05, 0.05, 0.14, '#20242e', x + w, y, 0.08);
    }
    k.box(0.05, 0.95, 0.05, '#8d9296', 0.7, 0, 0.1);
    for (const face of [-1, 1]) {
      k.box(0.3, 0.3, 0.03, k.accent, 0.7, 0.9, 0.1 + face * 0.02);
      k.box(0.05, 0.2, 0.02, '#ffffff', 0.65, 0.95, 0.1 + face * 0.04);
      for (const y of [1.03, 1.11]) k.box(0.11, 0.04, 0.02, '#ffffff', 0.7, y, 0.1 + face * 0.04);
      k.box(0.04, 0.12, 0.02, '#ffffff', 0.75, 1.03, 0.1 + face * 0.04);
    }
  } else {
    // Go to Jail: a police station with blue lamps and a clock tower.
    k.walls(1.0, 0.44, 0.46, '#c9b79a', 0, 0, -0.08, 2);
    k.box(1.06, 0.05, 0.52, '#f3efe4', 0, 0.44, -0.08);
    k.gable(0.44, 0.17, 0.5, '#8c98a8', 0, 0.49, -0.06, true);
    k.box(0.2, 0.5, 0.2, '#c9b79a', 0, 0.49, -0.2);
    for (const face of [-1, 1]) k.cyl(0.07, 0.02, '#ffffff', 0, 0.86, -0.2 + face * 0.1).rotation.x = Math.PI / 2;
    k.hip(0.26, 0.2, 0.26, '#8c98a8', 0, 0.99, -0.2);
    k.door(0, 0.155, 0.16, 0.22);
    k.wins(2, 2, -0.31, 0.1, 0.155, 0.2, 0.19);
    k.wins(2, 2, 0.31, 0.1, 0.155, 0.2, 0.19);
    for (const x of [-0.16, 0.16]) {
      k.cyl(0.015, 0.26, '#2b3140', x, 0, 0.3);
      k.ball(0.045, '#3b8bff', x, 0.29, 0.3, 0.8);
    }
  }
  return k.merge();
}
