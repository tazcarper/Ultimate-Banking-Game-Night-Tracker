import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { Kit, material } from './hoods';
import { GroundPaint } from './land-paint';
import { grow, treetops, type Plant } from './land-plants';

/**
 * The landscape filling the middle of the board. Each region belongs to the neighborhood on its
 * edge and melts into the next one, all around a central lake that opens to the sea:
 *
 *   top left      red: autumn woods          top right     yellow: golden coastal hills
 *   left          orange: desert, mesas and a snow-capped peak
 *   right         green: alpine mountains with ski runs, a lift and chalets
 *   lower left    pink: palm beach           lower right   dark blue: city and its park
 *   bottom left   light blue: rocky coast    bottom right  brown: farmland and an old mill
 *
 * Units: the inner area runs from -1 to 1 both ways, with +z towards the viewer. The outer edge
 * stays flat, because the rent tags sit there.
 *
 * This file shapes the ground and says what stands where. land-paint.ts paints the ground's grass, rock,
 * snow, sand and water, and land-plants.ts grows the trees.
 */
interface Region {
  x: number;
  z: number;
  ground: [string, string];
}
const REGIONS: Record<string, Region> = {
  autumn: { x: -0.35, z: -0.85, ground: ['#7d7a38', '#94702f'] },
  desert: { x: -0.85, z: -0.4, ground: ['#c99a63', '#b57c48'] },
  beach: { x: -0.9, z: 0.42, ground: ['#d9c592', '#c4b178'] },
  coast: { x: -0.4, z: 0.9, ground: ['#6b8553', '#86866a'] },
  farm: { x: 0.45, z: 0.88, ground: ['#858a42', '#6f7d3a'] },
  city: { x: 0.88, z: 0.5, ground: ['#5f8a4c', '#728059'] },
  alpine: { x: 0.85, z: -0.32, ground: ['#4f7544', '#5d7a4a'] },
  hills: { x: 0.42, z: -0.88, ground: ['#ab9447', '#8c8a42'] },
  middle: { x: 0.05, z: 0.0, ground: ['#587f3f', '#6d8f4a'] },
};
/** Mountains and hills: center, radius, height, and how craggy. */
const PEAKS: [number, number, number, number, number][] = [
  [0.62, -0.34, 0.3, 0.34, 1],
  [0.42, -0.42, 0.24, 0.22, 1],
  [0.7, -0.08, 0.2, 0.2, 1],
  [-0.56, -0.5, 0.3, 0.32, 1],
  [-0.4, -0.36, 0.2, 0.13, 0.8],
  [0.18, -0.68, 0.2, 0.07, 0.2],
  [0.44, -0.72, 0.16, 0.06, 0.2],
  [-0.12, -0.62, 0.2, 0.06, 0.2],
  [0.3, 0.62, 0.2, 0.035, 0.1],
];
const MESAS: [number, number, number, number][] = [
  [-0.7, -0.12, 0.085, 0.1],
  [-0.5, -0.08, 0.05, 0.075],
  [-0.76, -0.3, 0.05, 0.12],
];
/** Water: the lake, and the bay it runs into. [x, z, radius x, radius z] */
const WATER: [number, number, number, number][] = [
  [0.02, 0.06, 0.36, 0.25],
  [-0.3, 0.32, 0.22, 0.17],
  [-0.56, 0.58, 0.3, 0.22],
  [-0.2, 0.68, 0.26, 0.13],
];
export const LEVEL = 0.012;

const hash = (x: number, z: number) => {
  const s = Math.sin(x * 127.1 + z * 311.7) * 43758.5453;
  return s - Math.floor(s);
};
const ease = (a: number, b: number, v: number) => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
export function noise(x: number, z: number) {
  const [i, j] = [Math.floor(x), Math.floor(z)];
  const [u, v] = [ease(0, 1, x - i), ease(0, 1, z - j)];
  return (hash(i, j) * (1 - u) + hash(i + 1, j) * u) * (1 - v) + (hash(i, j + 1) * (1 - u) + hash(i + 1, j + 1) * u) * v;
}
/** 1 deep in the water, 0 at the shore, negative on land. */
function wet(x: number, z: number) {
  const wobble = (noise(x * 6, z * 6) - 0.5) * 0.36 + (noise(x * 15, z * 15) - 0.5) * 0.1;
  // A soft maximum, so the pools flow into one another as one lake.
  const pools = WATER.reduce((sum, [a, b, rx, rz]) => sum + Math.exp(7 * (1 - Math.hypot((x - a) / rx, (z - b) / rz))), 0);
  return Math.log(pools) / 7 - 0.06 + wobble;
}
/** Sharp crests with gullies between them, 0 to 1, as rain and ice leave a mountain. */
function ridges(x: number, z: number) {
  const [wx, wz] = [x + (noise(x * 9, z * 9) - 0.5) * 0.07, z + (noise(x * 9 + 31, z * 9) - 0.5) * 0.07];
  let [sum, size, carry] = [0, 0.66, 1];
  for (let f = 7; f < 50; f *= 2.2) {
    const crest = (1 - Math.abs(noise(wx * f + f, wz * f) * 2 - 1)) ** 1.6;
    sum += crest * size * carry;
    carry = 0.35 + 0.65 * crest; // the small ridges run along the large ones
    size *= 0.52;
  }
  return Math.min(1, sum * 1.15);
}
/** Ground height, before water is filled in. */
function ground(x: number, z: number) {
  let y = 0.02 + noise(x * 5, z * 5) * 0.018;
  let rocky = -1;
  for (const [a, b, r, h, crag] of PEAKS) {
    const d = Math.hypot(x - a, z - b) / r;
    if (d >= 1) continue;
    if (crag > 0.5 && rocky < 0) rocky = ridges(x, z);
    y += h * (1 - d) ** 1.35 * (1 - crag * (crag > 0.5 ? 0.78 * (1 - rocky) : 0.45 * (1 - noise(x * 13 + a, z * 13))) * ease(0, 0.25, d + 0.07));
  }
  for (const [a, b, r, h] of MESAS) {
    // Sheer near the top, with a skirt of fallen rock.
    const d = Math.hypot(x - a, z - b) / r + (noise(x * 20, z * 20) - 0.5) * 0.3 + (noise(x * 55, z * 55) - 0.5) * 0.1;
    y += h * (0.72 * ease(1.1, 0.92, d) + 0.28 * ease(1.6, 0.95, d));
  }
  const edge = ease(1, 0.8, Math.max(Math.abs(x), Math.abs(z)));
  return y * (0.12 + 0.88 * edge);
}
/** The ground slopes down gently to the shore, so the beach never stands up like a cliff. */
export function heightAt(x: number, z: number) {
  const land = -wet(x, z);
  return land < 0 ? LEVEL : LEVEL + Math.max(0.002, ground(x, z) - LEVEL) * ease(0, 0.22, land);
}

const NAMES = Object.keys(REGIONS);
const PLACES = Object.values(REGIONS);
const SOIL = PLACES.map((r) => r.ground.map((c) => new THREE.Color(c)));
const [DESERT, BEACH, COAST, CITY, ALPINE, MIDDLE] = ['desert', 'beach', 'coast', 'city', 'alpine', 'middle'].map((n) => NAMES.indexOf(n));
/** How much of each region there is at a point, in the order of `REGIONS`. The sum is 1. */
function weights(x: number, z: number) {
  const jitter = (noise(x * 6 + 40, z * 6) - 0.5) * 0.25;
  const w = PLACES.map((r) => Math.exp(-(((Math.hypot(x - r.x, z - r.z) + jitter) / 0.3) ** 2)));
  const sum = w.reduce((s, v) => s + v, 1e-6);
  return w.map((v) => v / sum);
}

/** Squares along one side of the ground. Even, because life.ts gets a copy at half the detail. */
const N = 192;
const SIDE = N + 1;

/**
 * The ground as a smooth grid, with what land-paint.ts needs to know at each point:
 * `color` the soil, `lie` (depth of water, height, slope, shade) and `kind` (desert, sand, alpine, city).
 */
function* terrain(plants: Plant[], skip: number): Generator<void, THREE.BufferGeometry> {
  const count = SIDE * SIDE;
  const [pos, nor, col] = [0, 1, 2].map(() => new Float32Array(count * 3));
  const [lie, kind] = [0, 1].map(() => new Float32Array(count * 4));
  const uv = new Float32Array(count * 2);
  const y = new Float32Array(count);
  const step = 2 / N;
  for (let i = 0; i < count; i++) {
    if (i % (8 * SIDE) === 0) yield;
    y[i] = heightAt((i % SIDE) * step - 1, Math.floor(i / SIDE) * step - 1);
  }
  const high = (i: number, j: number) => y[Math.min(N, Math.max(0, j)) * SIDE + Math.min(N, Math.max(0, i))];

  // Under the trees the ground is dark.
  const shade = new Float32Array(count);
  for (const p of plants) {
    const reach = p.size * 0.5;
    const [ci, cj, r] = [(p.x + 1) / step, (p.z + 1) / step, Math.ceil(reach / step) + 1];
    for (let j = Math.max(0, Math.floor(cj) - r); j <= Math.min(N, cj + r); j++)
      for (let i = Math.max(0, Math.floor(ci) - r); i <= Math.min(N, ci + r); i++) {
        const d = (Math.hypot(i - ci, j - cj) * step) / reach;
        if (d < 1) shade[j * SIDE + i] = Math.min(1, shade[j * SIDE + i] + (1 - d) * 0.7);
      }
  }

  const n = new THREE.Vector3();
  const c = new THREE.Color();
  const mix = new THREE.Color();
  for (let j = 0; j < SIDE; j++) {
    if (j % 8 === 0) yield;
    for (let i = 0; i < SIDE; i++) {
      const at = j * SIDE + i;
      const [x, z, h] = [i * step - 1, j * step - 1, y[at]];
      pos.set([x, h, z], at * 3);
      uv.set([i / N, j / N], at * 2);
      n.set(high(i - 1, j) - high(i + 1, j), 2 * step, high(i, j - 1) - high(i, j + 1)).normalize();
      n.toArray(nor, at * 3);
      const w = weights(x, z);
      const patch = noise(x * 11, z * 11);
      c.setRGB(0, 0, 0);
      SOIL.forEach(([a, b], k) => c.add(mix.copy(a).lerp(b, patch).multiplyScalar(w[k])));
      c.toArray(col, at * 3);
      // Valleys see less of the sky.
      let shut = 0;
      for (const r of [2, 5, 10])
        for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1], [0.7, 0.7], [-0.7, 0.7], [0.7, -0.7], [-0.7, -0.7]])
          shut += Math.max(0, high(i + Math.round(dx * r), j + Math.round(dz * r)) - h) / (r * step) / 24;
      lie.set([wet(x, z), h, Math.sqrt(1 - n.y * n.y) / Math.max(0.05, n.y), Math.min(1, shade[at] * 0.6 + shut * 1.1)], at * 4);
      kind.set([ease(0.25, 0.6, w[DESERT]), 0.35 + 0.65 * Math.min(1, w[BEACH] + w[COAST] * 0.4 + w[MIDDLE] * 0.4), w[ALPINE], w[CITY]], at * 4);
    }
  }
  const g = new THREE.BufferGeometry();
  for (const [name, data, size] of [['position', pos, 3], ['normal', nor, 3], ['uv', uv, 2], ['color', col, 3], ['lie', lie, 4], ['kind', kind, 4]] as const)
    g.setAttribute(name, new THREE.BufferAttribute(data, size));
  g.setIndex(squares(skip));
  return g;
}
/** Two triangles for every `skip` by `skip` squares of the grid. */
function squares(skip: number) {
  const index: number[] = [];
  for (let j = 0; j < N; j += skip)
    for (let i = 0; i < N; i += skip) {
      const [a, b] = [j * SIDE + i, (j + skip) * SIDE + i];
      index.push(a, b, b + skip, a, b + skip, a + skip);
    }
  return index;
}

/** Where people and animals go about their business in life.ts: nothing grows there. */
const PATHS: [number, number][][] = [
  [[0.595, -0.368], [0.5, -0.4], [0.445, -0.43], [0.45, -0.468], [0.51, -0.485], [0.585, -0.49], [0.665, -0.51]],
  [[-0.357, -0.612], [-0.378, -0.572], [-0.43, -0.565], [-0.5, -0.603], [-0.585, -0.6], [-0.635, -0.565], [-0.49, -0.555], [-0.515, -0.505]],
  [[-0.232, -0.6], [-0.19, -0.632], [-0.14, -0.62], [-0.112, -0.592], [-0.1, -0.64], [-0.13, -0.705], [-0.18, -0.745], [-0.225, -0.758]],
  [[-0.698, 0.15], [-0.65, 0.105], [-0.605, 0.085], [-0.575, 0.11], [-0.585, 0.142], [-0.64, 0.14]],
  [[0.033, 0.495], [0.01, 0.535], [-0.06, 0.54], [-0.1, 0.51], [-0.095, 0.47], [-0.03, 0.455]],
  // Where the deer graze by the pines.
  [[0.5, -0.665], [0.56, -0.625], [0.63, -0.635], [0.62, -0.69], [0.55, -0.71], [0.5, -0.665]],
  [[0.38, 0.52], [0.38, 0.58]],
  [[0, 0.665], [0, 0.63]],
  [[0.43, 0.612], [0.35, 0.645], [0.3, 0.64]],
  // The ski run, under the lift.
  [[0.47, -0.09], [0.53, -0.19], [0.62, -0.34]],
  // Chalets.
  [[0.56, -0.02], [0.57, -0.02]],
  [[0.44, -0.1], [0.45, -0.1]],
  [[0.355, -0.2], [0.365, -0.2]],
  // The mill and its chimneys.
  [[0.42, 0.66], [0.64, 0.65]],
  [[-0.08, 0.84], [-0.08, 0.85]],
];
function toSegment(x: number, z: number, [ax, az]: [number, number], [bx, bz]: [number, number]) {
  const [dx, dz] = [bx - ax, bz - az];
  const t = Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)));
  return Math.hypot(x - ax - dx * t, z - az - dz * t);
}
const inTheWay = (x: number, z: number, room: number) => PATHS.some((p) => p.some((a, i) => i > 0 && toSegment(x, z, p[i - 1], a) < room));

/** Fields in the farmland: middle, half width and depth, turn. Crops in rows along x. The tractor works the first. */
export const FIELDS: [number, number, number, number, number][] = [
  [0.24, 0.69, 0.095, 0.07, 0],
  [0.36, 0.785, 0.1, 0.045, 0.12],
  [0.6, 0.79, 0.1, 0.055, -0.08],
  [0.16, 0.84, 0.075, 0.045, 0.1],
];
const inField = (x: number, z: number, room: number) =>
  FIELDS.some(([a, b, w, d, turn]) => {
    const [dx, dz, c, s] = [x - a, z - b, Math.cos(turn), Math.sin(turn)];
    return Math.abs(dx * c + dz * s) < w + room && Math.abs(dz * c - dx * s) < d + room;
  });

/** Towers behind Park Place and Boardwalk: place, height, width. */
const TOWERS: [number, number, number, number][] = [
  [0.62, 0.3, 0.16, 0.046], [0.7, 0.37, 0.23, 0.05], [0.55, 0.37, 0.12, 0.044], [0.62, 0.44, 0.18, 0.046], [0.77, 0.44, 0.14, 0.046],
  [0.55, 0.51, 0.085, 0.044], [0.7, 0.3, 0.13, 0.04], [0.7, 0.51, 0.15, 0.044], [0.77, 0.37, 0.1, 0.04], [0.62, 0.37, 0.1, 0.05],
  [0.7, 0.44, 0.11, 0.048], [0.62, 0.51, 0.07, 0.05], [0.55, 0.44, 0.06, 0.05], [0.77, 0.51, 0.065, 0.048], [0.77, 0.3, 0.08, 0.044], [0.55, 0.3, 0.07, 0.044],
];

/** Everything that grows, and boulders: most in woods and clumps, a few on their own. */
function* plant(tries: number): Generator<void, Plant[]> {
  const out: Plant[] = [];
  const FALL = ['#a8431f', '#c4752a', '#8f3322', '#bd8f33', '#7d6a2c', '#b5561f'];
  for (let i = 0; i < tries; i++) {
    if (i % 300 === 0) yield;
    const [x, z] = [hash(i, 1) * 1.84 - 0.92, hash(i, 2) * 1.84 - 0.92];
    const depth = wet(x, z);
    if (depth > -0.07) continue;
    const w = weights(x, z);
    const best = w.indexOf(Math.max(...w));
    if (w[best] < 0.3) continue;
    const name = NAMES[best];
    const y = heightAt(x, z);
    const [pick, r, tone] = [hash(i, 3), hash(i, 4), hash(i, 5)];
    // Woods here, clearings there.
    const wood = ease(0.42, 0.68, noise(x * 7 + 3, z * 7 + 8) * 0.7 + noise(x * 17, z * 17) * 0.3);
    const slope = Math.hypot(heightAt(x + 0.01, z) - y, heightAt(x, z + 0.01) - y) / 0.01;
    if (inTheWay(x, z, 0.034) || (name === 'farm' && inField(x, z, 0.015))) continue;
    if (TOWERS.some(([a, b, , s]) => Math.max(Math.abs(x - a), Math.abs(z - b)) < s / 2 + 0.012)) continue;
    const add = (type: Plant['type'], size: number, color: string) => out.push({ type, x, y, z, size, color, turn: r * 6.28, tone: 0.82 + tone * 0.36 });
    const s = 0.044 + r * 0.03;
    if (name === 'alpine') {
      // Pines thin out towards the tree line.
      if (y < 0.19 && slope < 1.5 && pick < (0.14 + 0.62 * wood) * ease(0.2, 0.08, y)) add('pine', s * 1.25, y > 0.1 ? '#4d6b5c' : '#2d5334');
      else if (pick > 0.985) add('rock', s * 0.4, '#8b8984');
    } else if (y > 0.13 || slope > 1.1) {
      if (pick > 0.95 && y < 0.2) add('rock', s * 0.35, w[DESERT] > 0.3 ? '#a2643f' : '#8b8984');
    } else if (name === 'autumn') {
      if (pick < 0.12 + 0.75 * wood) add('leafy', s * 1.1, FALL[Math.floor(tone * 5.99)]);
      else if (pick > 0.93) add('bush', s * 0.5, '#86602c');
    } else if (name === 'desert') {
      if (pick < 0.055) add('cactus', s * 0.95, '#56784a');
      else if (pick < 0.16) add('bush', s * 0.36, tone < 0.5 ? '#83824f' : '#94834f');
      else if (pick < 0.24) add('rock', s * (0.2 + 0.35 * tone), '#a8653d');
    } else if (name === 'beach') {
      if (pick < 0.03 + 0.24 * wood) add('palm', s * 1.35, '#4c8038');
      else if (pick > 0.93) add('bush', s * 0.4, '#6d8a45');
    } else if (name === 'coast') {
      if (pick < 0.03 + 0.3 * wood) add(tone < 0.5 ? 'pine' : 'leafy', s, tone < 0.5 ? '#35573c' : '#4c6f3b');
      else if (pick > 0.86) add('rock', s * (0.25 + 0.4 * tone), '#87847d');
    } else if (name === 'farm') {
      if (pick < 0.02 + 0.2 * wood) add('leafy', s, '#64752f');
      else if (pick > 0.95) add('bush', s * 0.45, '#6e7a37');
    } else if (name === 'hills') {
      if (pick < 0.02 + 0.3 * wood) add('leafy', s * 1.05, '#55702f');
      else if (pick > 0.93) add('bush', s * 0.42, '#7c7f3b');
    } else if (name === 'city') {
      if (pick < 0.05 + 0.24 * wood) add('leafy', s * 0.9, '#48743a');
    } else if (pick < 0.03 + 0.42 * wood) add('leafy', s, tone < 0.4 ? '#4d7434' : '#5b7f3a');
    else if (pick > 0.95) add('bush', s * 0.45, '#587f3c');
  }
  // Hedges and a few trees along the edges of the fields.
  for (const [n, [a, b, w, d, turn]] of FIELDS.entries())
    for (let i = 0; n && i < 16; i++) {
      const [u, v] = i < 10 ? [((i + 0.5) / 10) * 2 - 1, 1] : [1, ((i - 9.5) / 6) * 2 - 1];
      const [lx, lz, c, s] = [u * (w + 0.006), v * (d + 0.006), Math.cos(turn), Math.sin(turn)];
      const [x, z] = [a + lx * c - lz * s, b + lx * s + lz * c];
      if (wet(x, z) > -0.07 || Math.max(Math.abs(x), Math.abs(z)) > 0.93) continue;
      const tall = hash(i, n + 60) < 0.2;
      out.push({ type: tall ? 'leafy' : 'bush', x, y: heightAt(x, z), z, size: tall ? 0.05 : 0.026, color: '#536b2f', turn: i, tone: 0.85 + hash(i, n) * 0.3 });
    }
  return out;
}

/** What people have built: chalets, the lift, the mill, the lighthouse and the bridge. */
function buildings(): THREE.BufferGeometry {
  const k = new Kit('#1c64d9', 7);
  k.paint({ '#8a5a34': 'wood', '#7d5140': 'brick', '#8a5f49': 'brick', '#544b45': 'ribs' });
  const on = (x: number, z: number, fn: (y: number) => void) => fn(heightAt(x, z));
  // Alpine: chalets at the foot of the run, and a chairlift up it.
  for (const [x, z] of [[0.56, -0.02], [0.44, -0.1], [0.36, -0.2]])
    on(x, z, (y) => {
      k.box(0.06, 0.035, 0.045, '#8a5a34', x, y, z);
      k.gable(0.08, 0.035, 0.065, '#f4f8fb', x, y + 0.035, z, true);
      k.win(x, y + 0.008, z + 0.023, 0.02, 0.016, '#5b3a22');
    });
  let last: THREE.Vector3 | null = null;
  for (let i = 0; i <= 5; i++) {
    const x = 0.47 + i * 0.03;
    const z = -0.09 - i * 0.05;
    const y = heightAt(x, z);
    k.box(0.006, 0.06, 0.006, '#4a4f5a', x, y, z);
    k.box(0.03, 0.005, 0.006, '#4a4f5a', x, y + 0.058, z);
    const p = new THREE.Vector3(x + 0.012, y + 0.058, z);
    if (last) {
      const mid = last.clone().add(p).multiplyScalar(0.5);
      const wire = k.add(new THREE.CylinderGeometry(0.0016, 0.0016, last.distanceTo(p), 5), '#30343c', mid.x, mid.y, mid.z);
      wire.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), p.clone().sub(last).normalize());
    }
    last = p;
  }
  // The old mill, with a saw-tooth roof and two chimneys.
  on(0.5, 0.66, (y) => {
    k.box(0.15, 0.05, 0.07, '#7d5140', 0.5, y, 0.66);
    for (let i = 0; i < 4; i++) k.gable(0.036, 0.022, 0.07, '#544b45', 0.443 + i * 0.038, y + 0.05, 0.66, true);
    for (let i = 0; i < 6; i++) k.win(0.44 + i * 0.024, y + 0.015, 0.696, 0.01, 0.016, '#5d3b2f', '#c9b98a');
    for (const x of [0.6, 0.63]) k.cyl(0.011, 0.14, '#8a5f49', x, y, 0.64, 0.008);
  });
  // A lighthouse on the point. The boats and the lift's cabins move, so they are in life.ts.
  on(-0.08, 0.84, (y) => {
    for (let i = 0; i < 4; i++) k.cyl(0.02 - i * 0.002, 0.03, i % 2 ? '#8fd3f4' : '#ffffff', -0.08, y + i * 0.03, 0.84);
    k.cone(0.02, 0.02, '#46515c', -0.08, y + 0.12, 0.84);
  });
  // A red-orange suspension bridge over the lake's far shore, by the golden hills.
  const RED = '#b04a2c';
  for (const x of [-0.08, 0.14])
    for (const z of [-0.155, -0.125]) {
      k.box(0.008, 0.104, 0.007, RED, x, LEVEL, z);
      for (const y of [0.06, 0.092]) k.box(0.005, 0.005, 0.03, RED, x, LEVEL + y, -0.14);
    }
  k.box(0.42, 0.005, 0.032, RED, 0.03, LEVEL + 0.032, -0.14);
  k.box(0.42, 0.001, 0.025, '#4a4b4e', 0.03, LEVEL + 0.037, -0.14);
  // The cables hang from tower to tower, and run down to the banks.
  const cable = (x: number) => {
    const u = (x - 0.03) / 0.11;
    return LEVEL + 0.043 + (Math.abs(u) < 1 ? u * u * 0.058 : 0.058 * Math.max(0, 1 - (Math.abs(u) - 1) / 0.9));
  };
  for (const z of [-0.155, -0.125])
    for (let i = 0; i < 28; i++) {
      const [x, next] = [i, i + 1].map((n) => -0.179 + (n / 28) * 0.418);
      const [y, to] = [cable(x), cable(next)];
      k.box(Math.hypot(next - x, to - y), 0.0022, 0.0022, RED, (x + next) / 2, (y + to) / 2 - 0.0011, z).rotation.z = Math.atan2(to - y, next - x);
      if (i) k.box(0.0008, Math.max(0.001, y - LEVEL - 0.036), 0.0008, RED, x, LEVEL + 0.036, z);
    }
  return k.merge();
}
function towers(): THREE.BufferGeometry {
  const k = new Kit('#1c64d9', 5);
  for (const [i, [x, z, h, s]] of TOWERS.entries()) {
    const y = heightAt(x, z) - 0.004;
    const c = ['#6d89ab', '#c3c8cc', '#4f6d94', '#b7a995', '#8fa3b5'][i % 5];
    // The tall ones step back on the way up.
    const steps = h > 0.13 ? [[1, 0.62], [0.78, 0.28], [0.52, 0.1]] : [[1, 1]];
    let from = y;
    for (const [wide, part] of steps) {
      k.box(s * wide, h * part, s * wide, c, x, from, z, 'curtain');
      from += h * part;
    }
    const top = s * steps[steps.length - 1][0];
    k.box(top * 0.4, 0.007, top * 0.5, '#9aa0a6', x + top * 0.12, from, z);
    if (h > 0.17) k.cyl(0.0016, 0.035, '#d5d9dd', x, from, z);
  }
  return k.merge();
}

/** The landscape, 2 units across, and simpler shapes of it for life.ts to hide things behind and cast shadows on. */
export interface Land extends THREE.Group {
  userData: { terrain: THREE.BufferGeometry; whole: THREE.BufferGeometry; lake: THREE.BufferGeometry; perches: THREE.Vector3[]; dispose: () => void };
}
/** `light` is for small boards: fewer trees and larger triangles, which don't show at that size, so a phone keeps up. */
export function landModel(renderer: THREE.WebGLRenderer, light = false): Land {
  const work = landInSteps(renderer, light);
  for (;;) {
    const { done, value } = work.next();
    if (done) return value;
  }
}
/** The same, stopping every few ms so that the caller can let the page draw. */
export function* landInSteps(renderer: THREE.WebGLRenderer, light: boolean): Generator<void, Land> {
  const plants = yield* plant(light ? 4200 : 6500);
  const ground = yield* terrain(plants, light ? 2 : 1);
  const [built, tall] = [buildings(), towers()];
  yield;
  const paint = new GroundPaint(renderer, ground, FIELDS);
  const root = new THREE.Group();
  const add = (mesh: THREE.Mesh) => {
    mesh.castShadow = mesh.receiveShadow = true;
    root.add(mesh);
    return mesh;
  };
  add(new THREE.Mesh(ground, paint.material));
  add(new THREE.Mesh(built, material));
  add(new THREE.Mesh(tall, material));
  yield;
  const { meshes, stand } = grow(plants);
  yield;
  meshes.forEach(add);
  for (const m of meshes) if (m.name === 'bush') m.castShadow = false; // too low to throw one worth the cost

  const terrainLite = new THREE.BufferGeometry();
  for (const name of ['position', 'normal', 'color']) terrainLite.setAttribute(name, ground.getAttribute(name));
  terrainLite.setIndex(squares(2));
  const bare = [terrainLite.toNonIndexed(), built, tall, stand].map((g) => new THREE.BufferGeometry().setAttribute('position', g.getAttribute('position')));
  const whole = mergeGeometries(bare);
  // Only the squares with water in them, for the light that plays on the lake.
  const lake = new THREE.BufferGeometry();
  for (const name of ['position', 'lie']) lake.setAttribute(name, ground.getAttribute(name));
  const index = squares(2);
  const depth = ground.getAttribute('lie');
  const wetOnes: number[] = [];
  for (let i = 0; i < index.length; i += 3) if (index.slice(i, i + 3).some((v) => depth.getX(v) > -0.01)) wetOnes.push(...index.slice(i, i + 3));
  lake.setIndex(wetOnes);
  const dispose = () => {
    paint.dispose();
    for (const g of [ground, built, tall, terrainLite, lake, whole, stand, ...meshes.map((m) => m.geometry)]) g.dispose();
    meshes.forEach((m) => m.dispose());
  };
  return Object.assign(root, { userData: { terrain: terrainLite, whole, lake, perches: treetops(plants), dispose } });
}
