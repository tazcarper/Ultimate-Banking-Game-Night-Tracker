import * as THREE from 'three';
import { Kit, material } from './hoods';
import { LEVEL, heightAt, noise } from './land';
import { shimmer } from './land-paint';
import * as models from './life-models';
import type { Rig } from './life-models';
import * as motion from './life-motion';
import { puffTexture } from './models';
import { Crowd } from './celebrate';

/**
 * Life in the landscape in the middle of the board. Some of it never stops: clouds, the boats going round the
 * lake, someone fishing from one of them, deer and birds in the woods, the ski lift and the mill's smoke. It is
 * slow, and mostly still. Everything else is a small moment, such as a skier: one plays at a time, with a quiet
 * pause before the next.
 *
 * This file says who goes where, and when. The figures are built in life-models.ts and posed in
 * life-motion.ts.
 *
 * Units are the landscape's own (see land.ts): -1 to 1 both ways, +z towards the viewer. Models face +x.
 * The turn panel hides the middle (most of it on a phone) and rent tags the rim, so the moments keep to
 * the band between them, and things high up look about 0.4 of their height further from the viewer.
 * `root` hangs in a scene of its own under the board's tags and turn panel, and moves into the main
 * scene, on the landscape, while a token is followed at street level.
 */
type P = [number, number];
interface Spot {
  x: number;
  z: number;
  turn: number;
}
interface Moment {
  /** Length in seconds. */
  long: number;
  actors: THREE.Object3D[];
  run: (t: number, dt: number) => void;
}

/** Quiet time before the first moment, and between moments, in seconds. */
const FIRST = 5;
const GAP: P = [7, 15];
const CLOUD_Y = 0.38;

const { sin, cos, abs, max, min, PI } = Math;
const clamp01 = (t: number) => min(1, max(0, t));
const ease = (a: number, b: number, v: number) => {
  const t = clamp01((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};
/** 0 to 1 to 0: in over `rise` seconds from `a`, out over the last `rise` seconds before `b`. */
const during = (a: number, b: number, t: number, rise = 0.5) => ease(a, a + rise, t) * (1 - ease(b - rise, b, t));
/** 0 to 1 from `a` to `b` at a steady pace, setting off and stopping gently over `soft` seconds. */
const trip = (a: number, b: number, t: number, soft = 0.7) => {
  const [d, s] = [b - a, min(b - a, max(0, t - a))];
  const gone = s < soft ? (s * s) / 2 / soft : s > d - soft ? d - soft - (d - s) ** 2 / 2 / soft : s - soft / 2;
  return gone / (d - soft);
};
const lerp = THREE.MathUtils.lerp;
/** The nearest way round from one heading to another. */
const between = (from: number, to: number) => Math.atan2(sin(to - from), cos(to - from));

/** A path over the ground, measured once, so that following it costs next to nothing. */
class Path {
  readonly length: number;
  private table: Float32Array;
  private out: Spot = { x: 0, z: 0, turn: 0 };
  constructor(points: P[], closed = false) {
    const curve = new THREE.CatmullRomCurve3(points.map(([x, z]) => new THREE.Vector3(x, 0, z)), closed, 'centripetal');
    curve.arcLengthDivisions = 400;
    this.length = curve.getLength();
    this.table = new Float32Array((STEPS + 1) * 3);
    const [p, d] = [new THREE.Vector3(), new THREE.Vector3()];
    let turn = NaN;
    for (let i = 0; i <= STEPS; i++) {
      curve.getPointAt(i / STEPS, p);
      curve.getTangentAt(i / STEPS, d);
      const now = -Math.atan2(d.z, d.x);
      turn = i ? turn + between(turn, now) : now;
      this.table.set([p.x, p.z, turn], i * 3);
    }
  }
  /** The place `u` (0 to 1) along. It is the same object every time, so use it before asking again. */
  at(u: number): Spot {
    const f = clamp01(u) * STEPS;
    const i = min(STEPS - 1, Math.floor(f));
    const [k, a] = [f - i, i * 3];
    this.out.x = lerp(this.table[a], this.table[a + 3], k);
    this.out.z = lerp(this.table[a + 1], this.table[a + 4], k);
    this.out.turn = lerp(this.table[a + 2], this.table[a + 5], k);
    return this.out;
  }
}
const STEPS = 240;

interface MarkLook {
  /** Height; on the ground if left out. */
  y?: number;
  grow?: number;
  rise?: number;
  drift?: number;
  alpha?: number;
  /** Longer than it is wide, along x. */
  long?: number;
}
const MARK = { x: 0, y: 0, z: 0, w: 0, h: 0, sx: 0, sz: 0, grow: 0, rise: 0, drift: 0, alpha: 0, age: 0, life: 0, r: 0, g: 0, b: 0 };
const CORNERS: P[] = [[-1, -1], [-1, 1], [1, 1], [1, -1]];
const tint = new THREE.Color();
/** Flat soft spots that fade away: tracks, wakes, ripples and smoke. All of them are one draw call. */
class Marks {
  readonly mesh: THREE.Mesh;
  /** The first `count` are in use. The rest wait to be used again. */
  private list: (typeof MARK)[];
  private count = 0;
  private pos: THREE.BufferAttribute;
  private col: THREE.BufferAttribute;
  constructor(map: THREE.Texture, size: number) {
    this.list = Array.from({ length: size }, () => ({ ...MARK }));
    const g = new THREE.BufferGeometry();
    this.pos = new THREE.BufferAttribute(new Float32Array(size * 12), 3).setUsage(THREE.DynamicDrawUsage);
    this.col = new THREE.BufferAttribute(new Float32Array(size * 16), 4).setUsage(THREE.DynamicDrawUsage);
    const uv = new Float32Array(size * 8);
    const index: number[] = [];
    for (let i = 0; i < size; i++) {
      uv.set([0, 0, 0, 1, 1, 1, 1, 0], i * 8);
      for (const n of [0, 1, 2, 0, 2, 3]) index.push(n + i * 4);
    }
    g.setAttribute('position', this.pos);
    g.setAttribute('color', this.col);
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    g.setIndex(index);
    this.mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ map, vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide }));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 3;
  }
  add(x: number, z: number, size: number, color: string, life: number, { y, grow = 0, rise = 0, drift = 0, alpha = 0.6, long = 1 }: MarkLook = {}) {
    if (this.count === this.list.length) this.drop(0);
    const m = this.list[this.count++];
    const h = heightAt(x, z);
    tint.set(color);
    // On the ground they lie along the slope.
    const slope = (dx: number, dz: number) => (y === undefined ? THREE.MathUtils.clamp((heightAt(x + dx, z + dz) - h) / 0.008, -2, 2) : 0);
    Object.assign(m, { x, z, y: y ?? h + 0.004, w: size * long, h: size, sx: slope(0.008, 0), sz: slope(0, 0.008), grow, rise, drift, alpha, life, age: 0, r: tint.r, g: tint.g, b: tint.b });
  }
  private drop(i: number) {
    const last = --this.count;
    [this.list[i], this.list[last]] = [this.list[last], this.list[i]];
  }
  step(dt: number) {
    for (let i = this.count - 1; i >= 0; i--) if ((this.list[i].age += dt) >= this.list[i].life) this.drop(i);
    this.mesh.visible = this.count > 0;
    if (!this.count) return;
    for (let i = 0; i < this.count; i++) {
      const m = this.list[i];
      m.y += m.rise * dt;
      m.x += m.drift * dt;
      const [w, h] = [m.w + m.grow * m.age, m.h + m.grow * m.age];
      const u = m.age / m.life;
      const a = m.alpha * min(1, m.age * 8, u * 6) * (1 - u);
      for (let n = 0; n < 4; n++) {
        const [dx, dz] = [CORNERS[n][0] * w, CORNERS[n][1] * h];
        this.pos.setXYZ(i * 4 + n, m.x + dx, m.y + dx * m.sx + dz * m.sz, m.z + dz);
        this.col.setXYZW(i * 4 + n, m.r, m.g, m.b, a);
      }
    }
    this.mesh.geometry.setDrawRange(0, this.count * 6);
    this.pos.needsUpdate = this.col.needsUpdate = true;
  }
}

function ringTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  g.strokeStyle = '#fff';
  g.lineWidth = 5;
  g.beginPath();
  g.arc(32, 32, 27, 0, 7);
  g.stroke();
  return new THREE.CanvasTexture(c);
}

/** A wisp of cloud from above: billows, thick in the middle and torn at the edges. */
function cloudTexture(seed: number) {
  const [W, H] = [256, 128];
  const c = document.createElement('canvas');
  [c.width, c.height] = [W, H];
  const g = c.getContext('2d')!;
  const img = g.createImageData(W, H);
  const thick = (x: number, y: number) => {
    let [v, a] = [0, 0.5];
    for (let f = 3; f < 60; f *= 2.05, a *= 0.55) v += a * noise(x * f + seed * 19 + f, y * f + seed * 7);
    const [dx, dy] = [(x - 1) * 1.05, (y - 0.5) * 2.1];
    return v * 1.5 - 0.22 - (dx * dx + dy * dy) * 0.85;
  };
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const [u, v] = [x / H, y / H];
      const t = thick(u, v);
      // Brighter on the side towards the sun, at the top left.
      const lit = clamp01(0.86 + (t - thick(u - 0.03, v - 0.02)) * 1.3);
      img.data.set([255 * lit, 255 * min(1, lit * 1.01), 255 * min(1, lit * 1.03), 255 * ease(0, 0.42, t)], (y * W + x) * 4);
    }
  g.putImageData(img, 0, 0);
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  return map;
}

/** Someone on foot. The moment says where they are; which way they face and how they step follow from how they move. */
class Walker {
  turn = 0;
  /** Distance per second, smoothed. */
  speed = 0;
  /** Their own clock, so that quick feet take quick steps. */
  time = 0;
  private x = NaN;
  private z = 0;
  constructor(readonly rig: Rig) {}
  /** `stride` is how fast one walks at ease. `look` is the way to face when standing still. */
  go(at: Spot, dt: number, stride: number, look?: number) {
    if (!dt) {
      this.turn = at.turn;
      this.speed = 0;
      this.time = Math.random() * 9;
    } else {
      const [dx, dz] = [at.x - this.x, at.z - this.z];
      const now = Math.hypot(dx, dz) / dt;
      this.speed += (now - this.speed) * min(1, dt * 9);
      const to = now > 0.008 ? -Math.atan2(dz, dx) : look;
      if (to !== undefined) this.turn += THREE.MathUtils.clamp(between(this.turn, to) * min(1, dt * 7), -dt * 5, dt * 5);
      this.time += dt * lerp(1, this.speed / stride, clamp01(this.speed / stride));
    }
    this.x = at.x;
    this.z = at.z;
  }
}

/** The boats' way round the lake: along the bay's near shore, up the narrows, round the far end, and back. */
const SAIL = new Path([[-0.66, 0.665], [-0.55, 0.69], [-0.4, 0.705], [-0.28, 0.695], [-0.24, 0.635], [-0.29, 0.56], [-0.3, 0.48], [-0.245, 0.4], [-0.17, 0.32], [-0.09, 0.225], [0.03, 0.165], [0.16, 0.14], [0.265, 0.09], [0.295, 0.03], [0.23, -0.03], [0.1, -0.055], [-0.08, -0.05], [-0.19, 0], [-0.245, 0.09], [-0.32, 0.19], [-0.395, 0.26], [-0.42, 0.35], [-0.48, 0.425], [-0.58, 0.455], [-0.675, 0.49], [-0.72, 0.565], [-0.715, 0.625]], true);
/** The colors of their sails. They are spread evenly round the loop, so they never meet. */
const SAILS = ['#ffffff', '#d63fa0', '#8fd3f4', '#f39a1f'];
/** Distance per second. A lap takes over two minutes. */
const SAIL_PACE = 0.021;
/** Boats are a little larger than life, like the deer. */
const BOAT = 1.25;
/** The angler's own small loop in the middle of the bay, inside the other boats' way. It begins halfway along the near side. */
const ROW = new Path([[-0.52, 0.602], [-0.465, 0.598], [-0.435, 0.572], [-0.465, 0.546], [-0.52, 0.542], [-0.575, 0.546], [-0.605, 0.572], [-0.575, 0.598]], true);
/** How high the ski lift's cable is, at each pylon from bottom to top. */
const PYLONS = [0, 1, 2, 3, 4, 5].map((i) => heightAt(0.47 + i * 0.03, -0.09 - i * 0.05) + 0.058);
/** Lanes for the clouds, clear of the snowy peak, the ski run and the bay: z, size, speed, where they start. */
const LANES: [number, number, number, number][] = [[-0.66, 0.8, 0.016, -0.1], [0.27, 0.95, 0.012, 0.5], [0.5, 0.7, 0.02, -0.55]];
/** How far they get in a second at an easy walk, so that feet don't slide. */
const WALK = 0.058;
/** Cheering crowds are a little larger than life, to be made out from the scoreboard. */
const CROWD = 1.35;
const DEER_WALK = 0.045;
/** Where the deer live: a ring round each clearing, and who grazes there, by size. The first has antlers. */
const HERDS: { ring: Path; sizes: number[] }[] = [
  { ring: new Path([[-0.225, -0.615], [-0.165, -0.6], [-0.11, -0.595], [-0.1, -0.64], [-0.13, -0.695], [-0.18, -0.74], [-0.205, -0.68]], true), sizes: [1, 0.9, 0.62] },
  { ring: new Path([[0.5, -0.665], [0.56, -0.625], [0.63, -0.635], [0.62, -0.69], [0.55, -0.71]], true), sizes: [1, 0.9] },
];
/** Places to graze round each ring. No two deer share one, so they never walk into each other. */
const PLACES = 5;
const DEER = 1.5;
/** Woods with birds: from x, to x, from z, to z, and the colors of the pair that lives there. */
const WOODS: [number, number, number, number, [string, string, string][]][] = [
  [-0.42, 0.08, -0.84, -0.44, [['#3f7fd0', '#2f66b5', '#1b2f55'], ['#ffffff', '#fbfdff', '#4c5a70']]],
  [0.62, 0.86, -0.72, -0.25, [['#d9352b', '#b92a24', '#5a1a1a'], ['#e0563a', '#c4452f', '#5a1a1a']]],
  [0.08, 0.36, 0.3, 0.6, [['#f2c230', '#e0ac1c', '#2b2b2b'], ['#ffffff', '#fbfdff', '#4c5a70']]],
];
const BIRD = 0.75;

const X = new THREE.Vector3(1, 0, 0);
const v1 = new THREE.Vector3();
const v2 = new THREE.Vector3();
const v3 = new THREE.Vector3();
/** A thread between two points: a unit box along +x, stretched. */
function thread() {
  const k = new Kit('#ffffff');
  k.box(1, 1, 1, '#ffffff', 0.5, -0.5);
  const m = new THREE.Mesh(k.merge(), new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.75 }));
  return m;
}
function tie(line: THREE.Object3D, a: THREE.Vector3, b: THREE.Vector3, thick = 0.0011) {
  line.position.copy(a);
  line.quaternion.setFromUnitVectors(X, v3.subVectors(b, a).normalize());
  line.scale.set(max(0.0001, a.distanceTo(b)), thick, thick);
}

/** A fishing line: a curve of short threads from the rod to the float. */
class Line {
  readonly mesh: THREE.InstancedMesh;
  private at = new THREE.Vector3();
  private to = new THREE.Vector3();
  private bit = new THREE.Object3D();
  constructor() {
    const one = thread();
    this.mesh = new THREE.InstancedMesh(one.geometry, new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.95 }), 12);
    this.mesh.frustumCulled = false;
  }
  /** From `a` to `b`, with its middle `bow` higher than a straight line (or lower, below 0). */
  set(a: THREE.Vector3, b: THREE.Vector3, bow: number, thick: number) {
    const n = this.mesh.count;
    const point = (i: number, out: THREE.Vector3) => {
      out.lerpVectors(a, b, i / n).y += bow * 4 * (i / n) * (1 - i / n);
      return out;
    };
    for (let i = 0; i < n; i++) {
      tie(this.bit, point(i, this.at), point(i + 1, this.to), thick);
      this.bit.updateMatrix();
      this.mesh.setMatrixAt(i, this.bit.matrix);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}

/** One deer that lives here: it grazes at one place for a while, then ambles on to the next. */
class Grazer {
  private walker: Walker;
  private gone = 0;
  /** Seconds at this place, and on the way to the next. */
  private stay: number;
  private way = 0;
  constructor(private ring: Path, private place: number, private size: number, private lag: number) {
    this.walker = new Walker(models.deer(size === 1));
    this.stay = 6 + lag * 5;
    this.walker.go(ring.at(place / PLACES), 0, 1);
  }
  get rig() {
    return this.walker.rig;
  }
  private get next() {
    return (this.place + 1) % PLACES;
  }
  /** Whether it is at a place, or on its way there. */
  holds(place: number) {
    return this.place === place || (this.way > 0 && this.next === place);
  }
  step(t: number, dt: number, boost: number, others: Grazer[]) {
    // Not much larger on a phone, or the clearing would be too small for them.
    const scale = DEER * this.size * min(1.35, boost);
    const stride = DEER_WALK * scale;
    this.gone += dt;
    if (this.way && this.gone > this.stay + this.way) {
      this.place = this.next;
      [this.gone, this.way] = [0, 0];
      this.stay = lerp(10, 24, Math.random());
    } else if (!this.way && this.gone > this.stay) {
      if (others.some((o) => o !== this && o.holds(this.next))) this.stay = this.gone + 3;
      else this.way = this.ring.length / PLACES / stride / 0.7;
    }
    const at = this.ring.at((this.place + (this.way ? trip(this.stay, this.stay + this.way, this.gone, 0.8) : 0)) / PLACES);
    const w = this.walker;
    w.go(at, dt, stride);
    this.rig.position.set(at.x, heightAt(at.x, at.z), at.z);
    this.rig.rotation.set(0, w.turn, 0);
    this.rig.scale.setScalar(scale);
    const calm = clamp01(1 - w.speed / stride / 0.25);
    // Head down most of the time, and up to look round now and then, and before it sets off.
    const listen = during(0.62, 0.86, (t / 13 + this.lag * 0.37) % 1, 0.05);
    const down = calm * ease(0.6, 1.8, this.gone) * (1 - ease(this.stay - 1.6, this.stay - 0.6, this.gone)) * (1 - listen);
    if (down > 0.01) motion.graze(this.rig, t + this.lag * 2.3, down);
    else motion.deerWalk(this.rig, w.time, min(1, w.speed / stride));
  }
}

/** A pair of birds in one of the woods. They sit in the treetops, and every so often move to another tree. */
class Pair {
  readonly birds: Rig[];
  private seats: [THREE.Vector3, THREE.Vector3][];
  private wait: number;
  private t = 0;
  private long = 0;
  constructor(private trees: THREE.Vector3[], colors: [string, string, string][], first: number) {
    this.birds = colors.map((c) => models.bird(...c));
    this.wait = first;
    this.seats = this.birds.map((_, i) => {
      const seat = trees[Math.floor(((i + 0.5) / this.birds.length) * trees.length)];
      return [seat, seat];
    });
  }
  /** Whether there are trees enough to live in. */
  get ready() {
    return this.trees.length > this.birds.length;
  }
  private leave() {
    const taken = this.seats.map((s) => s[1]);
    const lead = taken[0];
    // Somewhere not too near and not too far, and the other bird close by.
    const pick = (ok: (p: THREE.Vector3) => boolean) => {
      const some = this.trees.filter((p) => !taken.includes(p) && ok(p));
      return some[Math.floor(Math.random() * some.length)];
    };
    const next = pick((p) => p.distanceTo(lead) > 0.12 && p.distanceTo(lead) < 0.34) ?? lead;
    const mate = pick((p) => p !== next && p.distanceTo(next) > 0.035 && p.distanceTo(next) < 0.12) ?? taken[1];
    this.seats = [[lead, next], [taken[1], mate]];
    this.t = 0;
    this.long = 1.2 + max(lead.distanceTo(next), taken[1].distanceTo(mate)) * 9;
  }
  step(time: number, dt: number, boost: number) {
    if (this.long) {
      this.t += dt;
      if (this.t > this.long + 0.5) this.long = 0;
    } else if ((this.wait -= dt) < 0) {
      this.wait = lerp(9, 20, Math.random());
      this.leave();
    }
    this.birds.forEach((b, i) => {
      const [from, to] = this.seats[i];
      const u = this.long ? trip(i * 0.45, this.long + i * 0.45, this.t, 0.6) : 1;
      b.scale.setScalar(BIRD * boost);
      const [dx, dz] = [to.x - from.x, to.z - from.z];
      b.position.lerpVectors(from, to, u);
      if (from !== to) b.rotation.set(0, -Math.atan2(dz, dx), 0);
      if (u <= 0 || u >= 1 || from === to) return motion.perch(b, time + i * 3.1);
      // Up out of the tree, over in a shallow arc to one side, and down onto the next.
      const arc = sin(PI * u);
      b.position.y += arc * (0.03 + 0.12 * from.distanceTo(to)) * boost;
      const side = arc * 0.12;
      b.position.x -= dz * side;
      b.position.z += dx * side;
      motion.flap(b, time + i * 0.4, max(1 - ease(0.15, 0.5, u), ease(0.75, 0.95, u), 0.45 + 0.4 * sin(time * 5)));
    });
  }
}

export class Life {
  readonly root = new THREE.Group();
  private time = 0;
  private spots = new Marks(puffTexture(), 320);
  private rings = new Marks(ringTexture(), 40);
  private clouds: { mesh: THREE.Mesh; skin: THREE.MeshBasicMaterial; x: number; z: number; lane: number }[] = [];
  private boats = SAILS.map((color) => models.sailboat(color));
  private rowboat = models.rowboat();
  private angler = models.person('#f2b134', '#ecd9a0', 'sunhat');
  private fishing = this.makeFishing();
  private herds = HERDS.map(({ ring, sizes }, h) => sizes.map((size, i) => new Grazer(ring, [0, 2, 4][i], size, h * 3 + i)));
  private flocks: Pair[];
  private cabins = [0, 1, 2, 3].map(() => models.cabin());
  private smoke = 0;
  private glint = 0;
  private moments: Record<string, Moment>;
  private bag: string[] = [];
  private now: { name: string; t: number } | null = null;
  private wait = FIRST;
  /** People and animals are drawn larger on small boards, or they would be a pixel or two. */
  private boost = 1;
  private crowd: Crowd | null = null;
  private clock: Record<string, number> = {};

  /** `perches` are the tops of the trees. */
  constructor(perches: THREE.Vector3[]) {
    this.flocks = WOODS.map(([a, b, c, d, colors], i) => new Pair(perches.filter((p) => p.x > a && p.x < b && p.z > c && p.z < d), colors, 4 + i * 5)).filter((f) => f.ready);
    this.root.add(this.spots.mesh, this.rings.mesh, ...this.boats, this.rowboat, this.angler, ...this.fishing.actors, ...this.herds.flat().map((d) => d.rig), ...this.flocks.flatMap((f) => f.birds), ...this.cabins);
    this.makeClouds();
    this.moments = { skiers: this.skiers(), hikers: this.hikers(), birds: this.birds(), balloon: this.balloon(), tractor: this.tractor(), dolphins: this.dolphins(), kite: this.kite() };
    for (const m of Object.values(this.moments))
      for (const a of m.actors) {
        a.visible = false;
        this.root.add(a);
      }
  }

  get names() {
    return Object.keys(this.moments);
  }
  /** The moment playing now, if any. */
  get playing() {
    return this.now?.name ?? null;
  }
  /** `unit` is the size of one landscape unit on screen, in px. */
  fit(unit: number) {
    this.boost = min(1.7, max(1, 250 / unit));
    this.crowd?.fit(this.boost * CROWD);
  }
  /** Crowds cheer for the champion's color once the game is over, and evening falls on the clouds. */
  celebrate(color: string | null) {
    this.crowd?.dispose();
    this.crowd = color ? new Crowd(color) : null;
    if (this.crowd) this.root.add(this.crowd.root);
    this.crowd?.fit(this.boost * CROWD);
    this.clouds.forEach((c) => c.skin.color.set(color ? '#6f7aa3' : '#ffffff'));
  }
  /** Start a moment now (for reviewing them). */
  play(name: string) {
    this.end();
    const m = this.moments[name];
    if (!m) return;
    this.now = { name, t: 0 };
    this.clock = {};
    m.run(0, 0);
  }
  private end() {
    if (this.now) for (const a of this.moments[this.now.name].actors) a.visible = false;
    this.now = null;
    this.wait = lerp(GAP[0], GAP[1], Math.random());
  }

  /** `near` is how far a street-level drive has come down: its own sky takes over from these clouds. */
  step(dt: number, near = 0) {
    this.time += dt;
    this.stepClouds(dt, near);
    this.crowd?.step(this.time);
    this.stepBoats(dt);
    this.fishing.run(this.time, dt);
    for (const herd of this.herds) for (const d of herd) d.step(this.time, dt, this.boost, herd);
    for (const f of this.flocks) f.step(this.time, dt, this.boost);
    this.stepLift();
    if ((this.smoke -= dt) < 0) {
      this.smoke = 0.9;
      const x = Math.random() < 0.5 ? 0.6 : 0.63;
      this.spots.add(x, 0.64, 0.009, '#f2f0ec', 4.5, { y: heightAt(x, 0.64) + 0.145, rise: 0.015, drift: 0.018, grow: 0.007, alpha: 0.5 });
    }
    if ((this.glint -= dt) < 0) {
      // Light catching a small wave: a thin bright line somewhere on the lake, there and gone.
      this.glint = 0.22;
      const [x, z] = [lerp(-0.82, 0.36, Math.random()), lerp(-0.12, 0.78, Math.random())];
      if (inWater(x, z, 0.03)) this.spots.add(x, z, 0.0019, '#ffffff', 2.6, { y: LEVEL + 0.003, long: lerp(5, 9, Math.random()), drift: 0.006, alpha: 0.6 });
    }
    if (this.now && dt) {
      const m = this.moments[this.now.name];
      this.now.t += dt;
      if (this.now.t >= m.long) this.end();
      else m.run(this.now.t, dt);
    } else if (!this.now && (this.wait -= dt) < 0) {
      // Every moment gets its turn before any repeats.
      if (!this.bag.length) this.bag = this.names.sort(() => Math.random() - 0.5);
      this.play(this.bag.pop()!);
    }
    this.spots.step(dt);
    this.rings.step(dt);
  }

  dispose() {
    this.root.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
  }

  /** True once every `gap` seconds of a moment, for tracks and ripples. */
  private every(key: string, gap: number, dt: number) {
    this.clock[key] = (this.clock[key] ?? gap) + dt;
    if (this.clock[key] < gap) return false;
    this.clock[key] = 0;
    return true;
  }
  /** True the first time it is asked in a moment. */
  private once(key: string) {
    return !this.clock[key] && !!(this.clock[key] = 1);
  }
  /** Place something. At scale 0 it is gone, and costs nothing. */
  private put(o: THREE.Object3D, x: number, y: number, z: number, turn: number, scale = 1, boost = this.boost) {
    o.visible = scale > 0.01;
    o.position.set(x, y, z);
    o.rotation.set(0, turn, 0, 'YXZ');
    o.scale.setScalar(max(0.001, scale * boost));
  }
  /** Someone walks (or runs, if they must hurry) to `at`. */
  private walk(w: Walker, at: Spot, dt: number, scale: number, look?: number) {
    const stride = WALK * this.boost;
    w.go(at, dt, stride, look);
    this.put(w.rig, at.x, heightAt(at.x, at.z), at.z, w.turn, scale);
    if (w.rig.visible) motion.walk(w.rig, w.time, w.speed / stride);
  }
  private ripple(x: number, z: number, size = 0.004, grow = 0.022, life = 1.8, alpha = 0.7) {
    this.rings.add(x, z, size, '#ffffff', life, { y: LEVEL + 0.004, grow, alpha });
  }
  /** Two lines of foam from behind a boat. */
  private wake(p: Spot, back: number, side: number, alpha: number) {
    const [c, s] = [cos(p.turn), sin(p.turn)];
    for (const k of [-1, 1]) this.spots.add(p.x - c * back + s * k * side, p.z + s * back + c * k * side, 0.004, '#ffffff', 2.4, { y: LEVEL + 0.003, grow: 0.004, alpha });
  }

  // ---------------------------------------------------------------- always there
  private makeClouds() {
    for (const [lane, [z, , , x]] of LANES.entries()) {
      const map = cloudTexture(lane);
      const skin = new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false });
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(0.42, 0.21).rotateX(-PI / 2), skin);
      mesh.renderOrder = 5;
      mesh.castShadow = true;
      // Only its thicker parts throw a shadow.
      mesh.customDepthMaterial = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map, alphaTest: 0.4, side: THREE.DoubleSide });
      this.root.add(mesh);
      this.clouds.push({ mesh, skin, x, z, lane });
    }
  }
  private stepClouds(dt: number, near: number) {
    for (const c of this.clouds) {
      const [z, size, speed] = LANES[c.lane];
      c.x += speed * dt;
      if (c.x > 0.84) {
        c.x = -0.84;
        c.z = z + (Math.random() - 0.5) * 0.06;
      }
      // They form and melt away inside the landscape, rather than slide under the tiles.
      const there = ease(0.84, 0.58, abs(c.x)) * (1 - clamp01(near * 4));
      c.mesh.visible = there > 0.01;
      if (!c.mesh.visible) continue;
      c.mesh.position.set(c.x, CLOUD_Y, c.z + sin(this.time * 0.1 + c.lane * 3) * 0.015);
      c.mesh.scale.setScalar(size * (0.35 + 0.65 * there));
      c.skin.opacity = 0.8 * there;
    }
  }
  /** How far round the lake a boat is, 0 to 1. */
  private lap(i: number) {
    return ((this.time * SAIL_PACE) / SAIL.length + i / SAILS.length + 0.02) % 1;
  }
  private stepBoats(dt: number) {
    const big = this.boost * BOAT;
    const foam = this.every('wake', 0.3, dt);
    this.boats.forEach((b, i) => {
      const t = this.time + i * 2.1;
      const p = SAIL.at(this.lap(i));
      this.put(b, p.x, LEVEL + sin(t * 1.3) * 0.0012, p.z, p.turn + sin(t * 0.35) * 0.05, BOAT);
      // Heeling away from the wind, which blows from the left.
      b.rotation.x = sin(t * 1.1) * 0.035 + 0.14 * sin(p.turn);
      motion.sailing(b, t, 0.85);
      if (foam) this.wake(p, 0.022 * big, 0.006 * big, 0.3);
    });
  }
  /**
   * Someone in a rowboat, going round a small loop in the bay. They row a little, then drift and fish: one cast that
   * brings nothing, and another that lands a fish. Then they row on.
   */
  private makeFishing() {
    const { angler, rowboat } = this;
    const [rod, fish, line] = [models.rod(), models.fish(), new Line()];
    const k = new Kit('#ffffff');
    k.ball(0.0042, '#ff4b3a', 0, 0.001, 0, 0.3);
    k.ball(0.0028, '#ffffff', 0, 0.004, 0, 0.2);
    const float = new THREE.Mesh(k.merge(), material);
    /** Rod out, first cast, reeling in, second cast, the bite, the catch, rod away, and rowing until the end. */
    const [out, one, reel, two, bite, land, away, long] = [0.4, 2.2, 13, 16.5, 27, 28.4, 31, 43];
    /** From the flick of the rod until the float lands. */
    const FLY = 1.1;
    const [tip, dip, end] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
    const run = (time: number, dt: number) => {
      const t = time % long;
      const B = min(1.9, this.boost * BOAT);
      // Each turn covers half the loop: a slow drift along one side while fishing, then the oars round the end.
      const half = Math.floor(time / long) % 2;
      const u = -0.09 + 0.16 * (min(t, away) / away) + 0.34 * trip(away + 0.6, long, max(t, away + 0.6), 2);
      const p = ROW.at((u + half / 2 + 1) % 1);
      const bob = LEVEL + sin(time * 1.7) * 0.001;
      const tug = during(bite, land, t, 0.25);
      this.put(rowboat, p.x, bob, p.z, p.turn, B, 1);
      rowboat.rotation.x = sin(time * 1.4) * 0.03 + tug * sin(t * 19) * 0.03;
      const [c, s] = [cos(p.turn), -sin(p.turn)];
      // They sit just ahead of the oars and look back over the stern, as rowers do.
      const [sx, sz] = [p.x + c * 0.0145 * B, p.z + s * 0.0145 * B];
      this.put(angler, sx, bob, sz, p.turn + PI, B, 1);
      const oars = during(away, long, t, 0.7);
      motion.rowing(rowboat, angler, time, oars);
      if (oars > 0.8 && this.every('stroke', 1.7, dt)) for (const k of [-1, 1]) this.ripple(p.x - s * k * 0.034 * B, p.z + c * k * 0.034 * B, 0.003, 0.011, 1.3, 0.45);

      const hold = during(out, away, t, 0.5);
      this.put(rod, sx - c * 0.0125 * B, bob + 0.0165 * B, sz - s * 0.0125 * B, p.turn + PI, hold * B, 1);
      const cast = t < reel + 2 ? one : two;
      const fly = clamp01((t - cast) / FLY);
      const leap = clamp01((t - land) / 1.1);
      const hooked = leap > 0 && leap < 1;
      const wound = t < reel + 2 ? ease(reel, reel + 1.8, t) : 0;
      const lit = t > out + 0.5 && t < land;
      line.mesh.visible = float.visible = fish.visible = false;
      if (hold < 0.01) return;

      // The rod swings up and back, then flicks forward, and the line sails out over the water to where the float lands.
      const wind = ease(cast - 1.1, cast - 0.15, t) * (1 - ease(cast, cast + 0.25, t));
      const lift = max(wind, 0.5 * during(reel, reel + 2, t, 0.5), ease(bite + 0.3, land, t) * (1 - ease(land + 1.1, away - 0.8, t)));
      const a = motion.angle(angler, rod, t, lift, tug);
      const reach = (0.0125 + 0.045 * cos(a)) * B;
      tip.set(sx - c * reach, bob + (0.0165 + 0.045 * sin(a)) * B, sz - s * reach);
      const far = 0.065 * B + 0.035;
      const nibble = t > bite - 1.6 ? abs(sin(t * 9)) * 0.003 * during(bite - 1.6, bite + 0.6, t, 0.2) : 0;
      // Before the cast it hangs from the rod, swinging back with it. Reeled in, it comes home over the water.
      const hang = 0.022 * B;
      const back = sin(ease(cast - 1.1, cast - 0.2, t) * PI * 0.5) * 0.03 * B;
      v1.set(tip.x + c * back, tip.y - hang * (1 - 0.7 * wind), tip.z + s * back);
      v2.set(sx - c * far, LEVEL + 0.0015 - nibble, sz - s * far);
      const gone = fly * (1 - wound);
      dip.lerpVectors(v1, v2, fly < 1 ? 1 - (1 - fly) ** 1.6 : gone);
      if (fly > 0 && fly < 1) dip.y += sin(PI * fly) * 0.045 * B;
      if (tug > 0) dip.x += sin(t * 8) * 0.004 * tug;
      if (lit) this.put(float, dip.x, dip.y, dip.z, 0, B * 0.8, 1);
      if (hooked) {
        // The fish leaps out where the float was, and lands in the boat.
        end.set(lerp(v2.x, p.x, leap), LEVEL + 0.006 * leap + sin(PI * leap) * 0.05 * B, lerp(v2.z, p.z, leap));
        this.put(fish, end.x, end.y, end.z, p.turn, 1.1 * B, 1);
        fish.rotation.z = lerp(1.1, -1.1, leap);
        motion.swim(fish, t, 1 - 2 * leap);
      }
      if (lit || hooked) {
        // In the air it bows up in a loop. On the water it hangs a little slack, and is taut with a fish on.
        const bow = fly > 0 && fly < 1 ? sin(PI * fly) * 0.024 * B : -0.007 * B * gone * (1 - tug);
        line.mesh.visible = true;
        line.set(tip, hooked ? end : dip, hooked ? 0 : bow, 0.0011 * B);
      }
      const floating = fly >= 1 && !wound;
      if (floating && t < cast + FLY + 0.3 && this.every('plop', 0.35, dt)) this.ripple(dip.x, dip.z, 0.004, 0.024, 1.5, 0.85);
      if (floating && t < bite - 1.6 && this.every('float', 2.6, dt)) this.ripple(dip.x, dip.z, 0.003, 0.01, 1.8, 0.5);
      if (t > bite - 1.6 && t < land + 0.2 && this.every('bite', 0.45, dt)) this.ripple(v2.x, v2.z, 0.004, 0.024, 1.3, 0.8);
    };
    return { actors: [rod, float, fish, line.mesh], run };
  }
  private stepLift() {
    this.cabins.forEach((c, i) => {
      // Up one side of the cable, round the wheel, and down the other.
      const u = (this.time * 0.03 + i / 4) % 1;
      const at = u < 0.5 ? u * 2 : 2 - u * 2;
      const n = min(4, Math.floor(at * 5));
      const side = -THREE.MathUtils.clamp(sin(u * PI * 2) * 8, -1, 1) * 0.007;
      c.position.set(0.482 + at * 0.15 + side, lerp(PYLONS[n], PYLONS[n + 1], at * 5 - n), -0.09 - at * 0.25);
      c.rotation.y = 1.03;
      motion.sway(c, this.time + i * 1.7);
    });
  }

  // ---------------------------------------------------------------- moments
  /** Two skiers leave the top of the lift, carve down the far side of the mountain, and glide in among the pines. */
  private skiers(): Moment {
    const pair = [models.person('#ff4d6d', '#ffffff', 'skis'), models.person('#1fa2ff', '#ffd23f', 'skis')];
    const path = new Path([[0.595, -0.368], [0.56, -0.385], [0.5, -0.4], [0.445, -0.43], [0.45, -0.468], [0.51, -0.485], [0.585, -0.49], [0.665, -0.51]]);
    const BENDS = 5;
    const down = 10;
    return {
      long: 15,
      actors: pair,
      run: (t, dt) =>
        pair.forEach((s, i) => {
          const from = 1.4 + i * 2.2;
          const v = clamp01((t - from) / down);
          // Off slowly, faster and faster, and a long glide out.
          const u = lerp(v * v * (3 - 2 * v), v, 0.45);
          const p = path.at(u);
          const room = ease(0, 0.12, u) * (1 - ease(0.55, 0.75, u));
          const a = u * PI * 2 * BENDS + i * 1.2;
          const off = sin(a) * 0.013 * room;
          const x = p.x + sin(p.turn) * off;
          const z = p.z + cos(p.turn) * off;
          // Their way across the path, in distance along it.
          const slip = (cos(a) * 0.013 * room * PI * 2 * BENDS) / path.length;
          const turn = p.turn - Math.atan(slip);
          this.put(s, x, heightAt(x, z), z, turn, during(i * 1.2, from + down, t, 0.6));
          if (!s.visible) return;
          const [dx, dz] = [cos(turn) * 0.012 * this.boost, -sin(turn) * 0.012 * this.boost];
          s.rotation.z = Math.atan2(heightAt(x + dx, z + dz) - heightAt(x - dx, z - dz), 0.024 * this.boost) * 0.9;
          motion.ski(s, -0.8 * sin(a) * room, 0.35 * during(0.05, 0.75, v, 0.2));
          if (v > 0 && v < 1 && this.every(`ski${i}`, 0.07, dt)) this.spots.add(x, z, 0.0038, '#7d9cc4', 7, { alpha: 0.7 });
        }),
    };
  }

  /** Two hikers come out of the woods, zigzag up the red mountain, wave a flag on the summit, and head back. */
  private hikers(): Moment {
    const pair = [new Walker(models.person('#ffffff', '#e03131', 'pack')), new Walker(models.person('#7bd34f', '#2d3446', 'pack'))];
    const flag = models.flag('#ffd23f');
    const path = new Path([[-0.357, -0.612], [-0.378, -0.572], [-0.43, -0.565], [-0.5, -0.603], [-0.585, -0.6], [-0.635, -0.565], [-0.575, -0.55], [-0.49, -0.555], [-0.46, -0.52], [-0.515, -0.505]]);
    const top = path.at(1);
    const [tx, tz] = [top.x, top.z];
    const [summit, leave, long] = [12, 17, 27];
    return {
      long,
      actors: [...pair.map((h) => h.rig), flag],
      run: (t, dt) => {
        pair.forEach((h, i) => {
          const lag = i * 0.9;
          const u = t < leave ? trip(lag, summit + lag * 0.6, t, 1) : 1 - trip(leave + 0.3 + (1 - i) * 0.9, long - 0.9 * i, t, 1);
          // The second stops a step short of the first.
          this.walk(h, path.at(u * (1 - i * 0.055)), dt, during(lag, long - 0.9 * i, t, 0.4), -PI / 2 + (i ? 0.5 : -0.4));
          const joy = during(summit + 1.2 + i * 0.3, leave - 0.5, t, 0.5);
          if (joy > 0) motion.cheer(h.rig, t + i * 0.25, joy);
          if (h.speed > 0.02 && t < leave && this.every(`foot${i}`, 0.3, dt)) this.spots.add(h.rig.position.x, h.rig.position.z, 0.0026, '#5a4a4a', 6, { alpha: 0.45 });
        });
        const [fx, fz] = [tx - 0.024 * this.boost, tz - 0.01 * this.boost];
        this.put(flag, fx, heightAt(fx, fz), fz, PI - 0.3, during(summit + 0.6, leave + 0.7, t, 0.6));
        if (flag.visible) motion.wave(flag, this.time);
      },
    };
  }

  /** A few birds rise out of the autumn woods, go round over the hills, the city and the bay, and settle in the palms. */
  private birds(): Moment {
    const flock = [0, 1, 2, 3, 4].map(() => models.bird());
    const path = new Path([[-0.3, -0.72], [-0.12, -0.66], [0.15, -0.58], [0.48, -0.56], [0.76, -0.32], [0.76, 0.05], [0.62, 0.4], [0.25, 0.6], [-0.2, 0.64], [-0.56, 0.6], [-0.7, 0.4], [-0.68, 0.2]]);
    const long = 23;
    return {
      long,
      actors: flock,
      run: (t) =>
        flock.forEach((b, i) => {
          const row = Math.ceil(i / 2);
          const u = trip(row * 0.22, long - 1 + row * 0.22, t, 2);
          const p = path.at(u);
          const open = during(0, 1, u, 0.16);
          const off = (i % 2 ? 1 : -1) * row * 0.027 * open * this.boost;
          const up = 0.05 + 0.3 * ease(0, 0.14, u) * (1 - ease(0.84, 1, u));
          this.put(b, p.x + sin(p.turn) * off, up + sin(this.time * 1.2 + i * 1.9) * 0.006 * open, p.z + cos(p.turn) * off, p.turn, during(row * 0.22, long - 1 + row * 0.22, t, 0.5), this.boost * 1.15);
          if (!b.visible) return;
          b.rotation.x = 0.25 * bank(path, u) * open;
          // Hard work going up, then beats with rests between.
          motion.flap(b, this.time + i * 0.37, max(1 - ease(0.1, 0.25, u), 0.25 + 0.6 * ease(-0.2, 0.7, sin(this.time * 1.1 - row * 0.5))));
        }),
    };
  }

  /** A balloon fills on the meadow, drifts out over the bay, and comes down on the near shore. */
  private balloon(): Moment {
    const b = models.balloon();
    const path = new Path([[0.38, 0.52], [0.24, 0.56], [0.0, 0.58], [-0.25, 0.6], [-0.42, 0.65], [-0.38, 0.745], [-0.18, 0.755], [0.0, 0.665]]);
    const [lift, down, long] = [4.5, 26.5, 31];
    return {
      long,
      actors: [b],
      run: (t) => {
        const p = path.at(trip(lift, down, t, 5));
        const up = ease(lift, lift + 7, t) * (1 - ease(down - 7, down, t));
        const fill = ease(0.4, lift - 0.3, t) * (1 - ease(down + 0.6, long - 0.3, t));
        // On the ground it lies away from trees and water: towards the viewer first, and away at the end.
        const turn = lerp(PI / 2, -PI / 2, ease(lift, down, t));
        this.put(b, p.x, heightAt(p.x, p.z) * (1 - up) + up * (0.27 + sin(this.time * 0.8) * 0.004), p.z, turn, during(0, long, t, 0.6), 0.85 * min(1.35, this.boost));
        b.rotation.x = sin(this.time * 0.9) * 0.04 * up;
        const burst = t < lift + 6 ? during(0.8, lift + 6, t, 0.4) : ease(0.55, 0.75, sin(t * 0.9)) * (1 - ease(down - 4, down - 3, t));
        motion.inflate(b, fill, burst * (0.8 + 0.2 * sin(t * 23)));
      },
    };
  }

  /** A tractor comes out of the mill yard, works the field in rows, and goes home. */
  private tractor(): Moment {
    const tractor = models.tractor();
    const path = new Path([[0.43, 0.612], [0.4, 0.635], [0.35, 0.645], [0.3, 0.64], [0.17, 0.64], [0.135, 0.65], [0.128, 0.672], [0.14, 0.695], [0.17, 0.704], [0.25, 0.704], [0.27, 0.71], [0.27, 0.73], [0.25, 0.736], [0.17, 0.736], [0.135, 0.725], [0.128, 0.704], [0.14, 0.68], [0.17, 0.672], [0.28, 0.67], [0.34, 0.655], [0.39, 0.64], [0.43, 0.612]]);
    const long = 23;
    return {
      long,
      actors: [tractor],
      run: (t, dt) => {
        const u = trip(0, long, t, 1.5);
        const p = path.at(u);
        const [c, s] = [cos(p.turn) * 0.015, -sin(p.turn) * 0.015];
        const [front, rear] = [heightAt(p.x + c, p.z + s), heightAt(p.x - c, p.z - s)];
        this.put(tractor, p.x, (front + rear) / 2, p.z, p.turn, during(0, long, t, 0.7), min(1.3, this.boost));
        tractor.rotation.z = Math.atan2(front - rear, 0.03);
        motion.drive(tractor, u * path.length);
        const working = p.x > 0.155 && p.x < 0.325 && u > 0.1 && u < 0.9;
        if (working && this.every('row', 0.09, dt)) this.spots.add(p.x - c, p.z - s, 0.0065, '#4d3517', 8, { y: rear + 0.001, alpha: 0.45 });
        if (this.every('puff', 0.8, dt)) this.spots.add(p.x + c, p.z + s, 0.0035, '#e4e4e4', 1.5, { y: tractor.position.y + 0.035, rise: 0.02, grow: 0.007, alpha: 0.4 });
      },
    };
  }

  /** Two dolphins come through the bay in long, low leaps, in the gap between two of the boats. */
  private dolphins(): Moment {
    const pair = [models.dolphin(), models.dolphin()];
    /** Where on the boats' loop they come up, and how far they get. */
    let start = 0;
    const FAR = 0.13;
    const [HOPS, HOP] = [4, 1.75];
    return {
      long: HOPS * HOP + 1.6,
      actors: pair,
      run: (t, dt) => {
        if (!dt) {
          // They follow the boat that has most recently come out into the bay, and stop short of it.
          const ahead = SAILS.map((_, i) => (this.lap(i) + 1 - 0.2) % 1).sort((a, b) => a - b)[0] + 0.2;
          start = ahead - FAR - 0.03;
        }
        pair.forEach((d, i) => {
          const s = max(0, t - 0.4 - i * 0.6);
          const n = Math.floor(s / HOP);
          const f = (s / HOP - n) / 0.6; // out of the water for the first part of each hop
          const air = s > 0 && n < HOPS && f < 1;
          const p = SAIL.at((start + (FAR * (n + min(1, f) * 0.6 + max(0, f - 1) * 0.6)) / HOPS + 1) % 1);
          const off = (i - 0.5) * 0.045;
          const [x, z] = [p.x + sin(p.turn) * off, p.z + cos(p.turn) * off];
          this.put(d, x, LEVEL - 0.012 * this.boost + sin(PI * clamp01(f)) * 0.045 * this.boost, z, p.turn, air ? 1 : 0);
          if (!air) return;
          d.rotation.z = lerp(0.8, -0.8, f);
          motion.swim(d, t + i, sin(PI * f));
          for (const [key, when, ahead] of [['up', 0.08, 0.012], ['down', 0.88, 0.016]] as const)
            if (f >= when && this.once(`${key}${i}${n}`)) {
              const [ax, az] = [x + cos(p.turn) * ahead * this.boost, z - sin(p.turn) * ahead * this.boost];
              this.ripple(ax, az, 0.005, 0.026, 1.6, 0.7);
              this.spots.add(ax, az, 0.008, '#ffffff', 0.7, { y: LEVEL + 0.005, grow: 0.014, alpha: 0.65 });
            }
        });
      },
    };
  }

  /** Someone runs out onto the sand with a kite, lets it climb, and runs home with it. */
  private kite(): Moment {
    const kid = new Walker(models.person('#ff7a1a', '#5a3a22'));
    const [kite, string] = [models.kite(), thread()];
    /** Out, home, which way the kite lies from its flyer, and its heading. */
    const way = (out: P[], home: P[], wind: P, turn: number) => ({ out: new Path(out), home: new Path([out[out.length - 1], ...home, out[0]]), wind, turn });
    const beach = way([[-0.698, 0.15], [-0.65, 0.105], [-0.605, 0.085], [-0.575, 0.11]], [[-0.585, 0.142], [-0.64, 0.14]], [0.005, -0.065], 1.45);
    // The turn panel hides that beach on a phone, so there they play on the sandy point across the bay.
    const point = way([[0.033, 0.495], [0.01, 0.535], [-0.06, 0.54], [-0.1, 0.51]], [[-0.095, 0.47], [-0.03, 0.455], [0.02, 0.468]], [0.09, 0.125], -0.95);
    const [there, back, long] = [2, 13, 15];
    const hand = new THREE.Vector3();
    /** Where the wind holds the kite at time w, weaving. */
    const aloft = ([x, z]: P, w: number, high: number, out: THREE.Vector3) =>
      out.set(hand.x + (x + sin(w * 0.9) * 0.035) * high, hand.y + (0.15 + sin(w * 1.3) * 0.012) * high, hand.z + (z - sin(w * 1.7) * 0.02) * high);
    return {
      long,
      actors: [kid.rig, kite, string],
      run: (t, dt) => {
        const { out, home, wind, turn } = this.boost > 1.2 ? point : beach;
        const show = during(0, long, t, 0.4);
        this.walk(kid, t < back ? out.at(trip(0, there, t, 0.5)) : home.at(trip(back, long, t, 0.5)), dt, show, turn);
        kid.rig.parts.armR.rotation.set(-0.1, 0, 2.1 + sin(t * 3) * 0.15);
        const high = during(1, long - 0.3, t, 3);
        const { position: at } = kid.rig;
        hand.set(at.x, at.y + 0.042 * this.boost * show, at.z);
        aloft(wind, this.time, high, v1);
        aloft(wind, this.time + 0.2, high, v2);
        // Nose up into the wind and a little the way it is going.
        this.put(kite, v1.x, v1.y, v1.z, turn + Math.sign(turn) * THREE.MathUtils.clamp((v1.x - v2.x) * 40, -0.7, 0.7), during(0.7, long - 0.2, t, 0.8));
        kite.rotation.x = 0.35;
        if (kite.visible) motion.fly(kite, this.time, high);
        string.visible = kite.visible;
        if (string.visible) tie(string, hand, v1, 0.0007 * this.boost);
      },
    };
  }
}
/** How sharply a path bends at `u`, -1 to 1: positive to the right. */
function bank(path: Path, u: number) {
  const a = path.at(u - 0.02).turn;
  return THREE.MathUtils.clamp((a - path.at(u + 0.02).turn) * 2, -1, 1);
}
/** Well out on the lake, at least `room` from the shore. */
function inWater(x: number, z: number, room: number) {
  return heightAt(x, z) <= LEVEL && heightAt(x - room, z) <= LEVEL && heightAt(x + room, z) <= LEVEL && heightAt(x, z - room) <= LEVEL && heightAt(x, z + room) <= LEVEL;
}

/** Draws life on a canvas of its own, over the picture of the landscape and under the board's tiles. */
export class LifeLayer {
  readonly life: Life;
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private sun = new THREE.DirectionalLight('#ffffff', 2.4);
  private sky = new THREE.HemisphereLight('#fff6e8', '#2a3350', 1.5);
  private land = new THREE.Group();
  private owed = 0;
  /** Time between pictures, in seconds: small and slow things don't need every frame. */
  private gap = 1 / 31;
  private slow = { frames: 0, time: 0 };
  private shown = true;

  /** `lake` gets moving light, `terrain` catches shadows, and `whole` (the terrain with its trees) hides what is behind it. Birds sit on `perches`. */
  constructor(canvas: HTMLCanvasElement, terrain: THREE.BufferGeometry, whole: THREE.BufferGeometry, lake: THREE.BufferGeometry, perches: THREE.Vector3[]) {
    this.life = new Life(perches);
    this.renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true });
    this.renderer.shadowMap.enabled = true;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.15;
    const hide = new THREE.Mesh(whole, new THREE.MeshBasicMaterial({ colorWrite: false, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 }));
    hide.renderOrder = -1;
    const shade = new THREE.Mesh(terrain, new THREE.ShadowMaterial({ opacity: 0.2, depthWrite: false }));
    shade.receiveShadow = true;
    const light = new THREE.Mesh(lake, shimmer());
    light.renderOrder = 1;
    this.land.add(hide, shade, light);
    this.sun.castShadow = true;
    this.sun.position.set(-0.5, 1, -0.25);
    this.sun.shadow.mapSize.set(1024, 1024);
    this.sun.shadow.radius = 3;
    this.sun.shadow.normalBias = 0.002;
    this.scene.add(this.sky, this.sun, this.sun.target, this.land, this.life.root);
  }

  /** Match the board's size. `unit` is the px size of a landscape unit. */
  resize(W: number, H: number, ratio: number, unit: number) {
    this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(W, H, false);
    this.land.scale.setScalar(unit);
    this.life.root.scale.setScalar(unit);
    this.life.fit(unit);
    this.sun.position.set(-0.5, 1, -0.25).multiplyScalar(unit * 2);
    const sc = this.sun.shadow.camera;
    sc.left = sc.bottom = -unit * 1.2;
    sc.right = sc.top = unit * 1.2;
    sc.near = unit * 0.1;
    sc.far = unit * 4;
    sc.updateProjectionMatrix();
    this.owed = 0;
  }

  /** The party when the game is over, in the champion's color, or null for an ordinary day. */
  celebrate(color: string | null) {
    this.life.celebrate(color);
    this.sun.intensity = color ? 1 : 2.4;
    this.sky.intensity = color ? 0.9 : 1.5;
  }

  /** Have the graphics card prepare everything, so that the first picture is quick. */
  async prepare(camera: THREE.Camera) {
    await this.renderer.compileAsync(this.scene, camera);
    this.renderer.render(this.scene, camera);
  }
  get canvas() {
    return this.renderer.domElement;
  }

  /** `street` is the landscape in the main scene while a drive shows it: life carries on over there. */
  step(dt: number, camera: THREE.Camera, street: THREE.Object3D | null, near: number, real = 0) {
    const { root } = this.life;
    if (street) {
      if (root.parent !== street) {
        street.add(root);
        root.scale.setScalar(1);
        this.shown = false;
      }
      return this.life.step(dt, near);
    }
    if (!this.shown) {
      this.scene.add(root);
      root.scale.copy(this.land.scale);
      this.shown = true;
      this.owed = this.gap;
    }
    this.easeOff(real);
    this.owed += dt;
    if (this.owed < this.gap) return;
    this.life.step(this.owed);
    this.owed = 0;
    this.renderer.render(this.scene, camera);
  }

  /** When the page can't keep up, draw less sharply first, then less often. `real` is the last frame's time. */
  private easeOff(real: number) {
    if (real <= 0 || real > 0.25) return; // the page was hidden
    this.slow.time += real;
    if (++this.slow.frames < 90) return;
    if (this.slow.time / 90 > 1 / 45) {
      if (this.renderer.getPixelRatio() > 1) this.renderer.setPixelRatio(1);
      else this.gap = 1 / 16;
    }
    this.slow = { frames: 0, time: 0 };
  }

  dispose() {
    this.life.root.removeFromParent();
    this.life.dispose();
    this.renderer.dispose();
  }
}
