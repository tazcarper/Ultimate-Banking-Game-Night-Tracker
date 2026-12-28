import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { Kit, material } from './hoods';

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
 */
interface Region {
  x: number;
  z: number;
  ground: [string, string];
}
const REGIONS: Record<string, Region> = {
  autumn: { x: -0.35, z: -0.85, ground: ['#a9a04a', '#c08a3e'] },
  desert: { x: -0.85, z: -0.4, ground: ['#d9a765', '#c98a4e'] },
  beach: { x: -0.9, z: 0.42, ground: ['#ecd9a4', '#e2c98c'] },
  coast: { x: -0.4, z: 0.9, ground: ['#8ea878', '#a5a08a'] },
  farm: { x: 0.45, z: 0.88, ground: ['#a6a052', '#8d9348'] },
  city: { x: 0.88, z: 0.5, ground: ['#7fb06a', '#93a08f'] },
  alpine: { x: 0.85, z: -0.32, ground: ['#6f9a63', '#5f8a5c'] },
  hills: { x: 0.42, z: -0.88, ground: ['#d3b355', '#b9a94f'] },
  middle: { x: 0.05, z: 0.0, ground: ['#7fb562', '#8cbf6d'] },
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
const LEVEL = 0.012;
const SNOW = 0.17;

const hash = (x: number, z: number) => {
  const s = Math.sin(x * 127.1 + z * 311.7) * 43758.5453;
  return s - Math.floor(s);
};
const ease = (a: number, b: number, v: number) => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
function noise(x: number, z: number) {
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
/** Ground height, before water is filled in. */
function ground(x: number, z: number) {
  let y = 0.02 + noise(x * 5, z * 5) * 0.018;
  for (const [a, b, r, h, crag] of PEAKS) {
    const d = Math.hypot(x - a, z - b) / r;
    if (d < 1) y += h * (1 - d) ** 1.35 * (1 - crag * 0.45 * (1 - noise(x * 13 + a, z * 13)));
  }
  for (const [a, b, r, h] of MESAS) y += h * ease(1.25, 0.9, Math.hypot(x - a, z - b) / r + (noise(x * 20, z * 20) - 0.5) * 0.25);
  const edge = ease(1, 0.8, Math.max(Math.abs(x), Math.abs(z)));
  return y * (0.12 + 0.88 * edge);
}
/** The ground slopes down gently to the shore, so the beach never stands up like a cliff. */
export function heightAt(x: number, z: number) {
  const land = -wet(x, z);
  return land < 0 ? LEVEL : LEVEL + Math.max(0.002, ground(x, z) - LEVEL) * ease(0, 0.22, land);
}

function weights(x: number, z: number) {
  const jitter = (noise(x * 6 + 40, z * 6) - 0.5) * 0.25;
  const w = Object.entries(REGIONS).map(([name, r]) => [name, Math.exp(-(((Math.hypot(x - r.x, z - r.z) + jitter) / 0.3) ** 2))] as const);
  const sum = w.reduce((s, [, v]) => s + v, 1e-6);
  return Object.fromEntries(w.map(([n, v]) => [n, v / sum]));
}

const rgb = (hex: string) => new THREE.Color(hex);
const ROCK = rgb('#8a8580');
const RED_ROCK = rgb('#b5653a');
const WHITE = rgb('#f6fafd');
const SHORE = rgb('#ead9ac');
const SHALLOW = rgb('#5fd0dc');
const DEEP = rgb('#2f86bf');

function paint(x: number, z: number, y: number, slope: number, out: THREE.Color) {
  const depth = wet(x, z);
  if (depth > 0) return out.copy(SHALLOW).lerp(DEEP, ease(0.02, 0.4, depth));
  const w = weights(x, z);
  out.setRGB(0, 0, 0);
  const n = noise(x * 11, z * 11);
  const c = new THREE.Color();
  for (const [name, r] of Object.entries(REGIONS)) out.add(c.set(r.ground[0]).lerp(rgb(r.ground[1]), n).multiplyScalar(w[name] * 0.74)); // the sun is bright: start darker
  const dry = ease(0.25, 0.6, w.desert);
  out.lerp(c.copy(ROCK).lerp(RED_ROCK, dry), ease(0.45, 1.0, slope) * 0.9);
  // Snow lies on high ground, and lower down in the ski area.
  out.lerp(WHITE, ease(-0.02, 0.025, y - (SNOW - w.alpine * 0.09) + (n - 0.5) * 0.05));
  return out.lerp(SHORE, ease(-0.13, -0.02, depth) * (0.35 + 0.6 * (w.beach + w.coast + w.middle)));
}

function terrain(): THREE.BufferGeometry {
  const N = 104;
  const pos: number[] = [];
  const col: number[] = [];
  const c = new THREE.Color();
  // Nudge the grid points so the facets look carved rather than woven.
  const at = (i: number, j: number) => {
    const rim = i === 0 || j === 0 || i === N || j === N;
    const x = ((i + (rim ? 0 : (hash(i, j) - 0.5) * 0.55)) / N) * 2 - 1;
    const z = ((j + (rim ? 0 : (hash(j, i + 9) - 0.5) * 0.55)) / N) * 2 - 1;
    return new THREE.Vector3(x, heightAt(x, z), z);
  };
  const grid = Array.from({ length: N + 1 }, (_, i) => Array.from({ length: N + 1 }, (_, j) => at(i, j)));
  const face = (a: THREE.Vector3, b: THREE.Vector3, d: THREE.Vector3) => {
    const nrm = b.clone().sub(a).cross(d.clone().sub(a)).normalize();
    const [x, y, z] = [(a.x + b.x + d.x) / 3, (a.y + b.y + d.y) / 3, (a.z + b.z + d.z) / 3];
    paint(x, z, y, Math.sqrt(1 - nrm.y * nrm.y) / Math.max(0.05, nrm.y), c);
    for (const p of [a, b, d]) {
      pos.push(p.x, p.y, p.z);
      col.push(c.r, c.g, c.b);
    }
  };
  for (let i = 0; i < N; i++)
    for (let j = 0; j < N; j++) {
      const [a, b, d, e] = [grid[i][j], grid[i][j + 1], grid[i + 1][j + 1], grid[i + 1][j]];
      face(a, b, d);
      face(a, d, e);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.computeVertexNormals();
  return g;
}

/** Trees, cactus, boats, chalets and the rest, scattered by region. */
function scenery(): THREE.BufferGeometry {
  const k = new Kit('#1c64d9');
  const on = (x: number, z: number, fn: (y: number) => void) => fn(heightAt(x, z));
  const pine = (x: number, y: number, z: number, s: number, snowy: boolean) => {
    k.cyl(s * 0.07, s * 0.3, '#5a3f2a', x, y, z);
    for (let i = 0; i < 3; i++) k.cone(s * (0.32 - i * 0.07), s * 0.42, snowy && i ? '#dfeaf0' : '#2c6442', x, y + s * (0.18 + i * 0.24), z);
  };
  const round = (x: number, y: number, z: number, s: number, color: string) => {
    k.cyl(s * 0.08, s * 0.5, '#6b4a30', x, y, z);
    k.ball(s * 0.36, color, x, y + s * 0.7, z);
  };
  const cactus = (x: number, y: number, z: number, s: number) => {
    k.cyl(s * 0.12, s, '#4d8a55', x, y, z);
    for (const t of [-1, 1]) {
      k.box(s * 0.3, s * 0.13, s * 0.13, '#4d8a55', x + t * s * 0.2, y + s * (0.4 + t * 0.1), z);
      k.cyl(s * 0.08, s * 0.32, '#4d8a55', x + t * s * 0.33, y + s * (0.42 + t * 0.1), z);
    }
  };
  const palm = (x: number, y: number, z: number, s: number) => {
    k.cyl(s * 0.06, s, '#9a7650', x, y, z, s * 0.04);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const leaf = k.ball(s * 0.26, '#3f9a58', x + Math.cos(a) * s * 0.22, y + s * 0.98, z + Math.sin(a) * s * 0.22);
      leaf.scale.set(1, 0.18, 0.36);
      leaf.rotation.set(0, -a, -0.4, 'YXZ');
    }
  };
  const FALL = ['#c8502c', '#dd8a2e', '#b8402f', '#d9a838'];
  for (let i = 0; i < 1500; i++) {
    const x = hash(i, 1) * 1.76 - 0.88;
    const z = hash(i, 2) * 1.76 - 0.88;
    const pick = hash(i, 3);
    const s = 0.045 + hash(i, 4) * 0.03;
    if (wet(x, z) > -0.09) continue;
    // Leave the very middle open: the turn panel sits there.
    if (Math.abs(x) < 0.42 && Math.abs(z) < 0.2) continue;
    const y = heightAt(x, z);
    const w = weights(x, z);
    const [name, share] = Object.entries(w).reduce((a, b) => (b[1] > a[1] ? b : a));
    if (share < 0.35) continue;
    const high = y > 0.13;
    if (name === 'alpine' && y < 0.2 && pick < 0.3) {
      const run = Math.abs(x - 0.5 - (z + 0.4) * 0.35) < 0.05; // ski run stays clear
      if (!run) pine(x, y, z, s * 1.35, y > 0.08);
    } else if (high) continue;
    else if (name === 'autumn' && pick < 0.42) round(x, y, z, s * 1.2, FALL[i % 4]);
    else if (name === 'desert' && pick < 0.1) cactus(x, y, z, s);
    else if (name === 'desert' && pick < 0.17) k.ball(s * 0.2, '#b5653a', x, y + s * 0.06, z);
    else if (name === 'beach' && pick < 0.2) palm(x, y, z, s * 1.4);
    else if (name === 'coast' && pick < 0.12) round(x, y, z, s, '#5f8f63');
    else if (name === 'coast' && pick < 0.22) k.ball(s * 0.28, '#8d8a86', x, y + s * 0.08, z);
    else if (name === 'farm' && pick < 0.07) round(x, y, z, s, '#7d8a3f');
    else if (name === 'hills' && pick < 0.12) round(x, y, z, s * 1.05, '#5d8a4a');
    else if (name === 'city' && pick < 0.12) round(x, y, z, s, '#4f9150');
    else if (name === 'middle' && pick < 0.13) round(x, y, z, s, i % 2 ? '#5d9a55' : '#79ad5b');
  }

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
      k.box(0.018, 0.012, 0.008, '#d8372f', mid.x, mid.y - 0.018, mid.z);
    }
    last = p;
  }
  // City: a cluster of towers behind Park Place and Boardwalk.
  for (const [i, [x, z, h]] of ([[0.62, 0.3, 0.16], [0.7, 0.36, 0.22], [0.56, 0.4, 0.12], [0.66, 0.47, 0.17], [0.74, 0.5, 0.13], [0.58, 0.54, 0.09], [0.74, 0.25, 0.12]] as const).entries())
    on(x, z, (y) => {
      const c = ['#7f9cc4', '#a9bedb', '#5f82b8', '#d5dde8'][i % 4];
      k.box(0.05, h, 0.05, c, x, y, z);
      for (let f = 1; f < h / 0.022; f++) k.box(0.052, 0.004, 0.052, '#eef2f8', x, y + f * 0.022, z);
      k.box(0.03, 0.015, 0.03, '#eef2f8', x, y + h, z);
    });
  // Farmland: ploughed strips, a barn, and an old mill with chimneys.
  for (let i = 0; i < 4; i++) k.box(0.17, 0.006, 0.022, i % 2 ? '#c9b04f' : '#8c7a3c', 0.24, heightAt(0.24, 0.72) + 0.012, 0.64 + i * 0.032);
  on(0.5, 0.66, (y) => {
    k.box(0.15, 0.05, 0.07, '#8b5a46', 0.5, y, 0.66);
    for (let i = 0; i < 4; i++) k.gable(0.036, 0.022, 0.07, '#5d534c', 0.443 + i * 0.038, y + 0.05, 0.66, true);
    for (const x of [0.6, 0.63]) k.cyl(0.011, 0.14, '#9a6a52', x, y, 0.64, 0.008);
  });
  // On the water: sailboats, a jetty, and a lighthouse on the point.
  for (const [x, z, c] of [[-0.5, 0.55, '#8fd3f4'], [-0.66, 0.5, '#d63fa0'], [-0.24, 0.64, '#ffffff'], [0.2, 0.12, '#f39a1f'], [-0.22, 0.02, '#e03131']] as const) {
    k.box(0.045, 0.01, 0.018, '#8a5a34', x, LEVEL, z);
    k.box(0.003, 0.06, 0.003, '#f3efe4', x, LEVEL, z);
    const sail = new THREE.Shape([new THREE.Vector2(0.004, 0.012), new THREE.Vector2(0.03, 0.012), new THREE.Vector2(0.004, 0.058)]);
    k.add(new THREE.ExtrudeGeometry(sail, { depth: 0.002, bevelEnabled: false }), c, x, LEVEL, z);
  }
  on(-0.08, 0.84, (y) => {
    for (let i = 0; i < 4; i++) k.cyl(0.02 - i * 0.002, 0.03, i % 2 ? '#8fd3f4' : '#ffffff', -0.08, y + i * 0.03, 0.84);
    k.cone(0.02, 0.02, '#46515c', -0.08, y + 0.12, 0.84);
  });
  // A red-orange suspension bridge over the lake's far shore, by the golden hills.
  for (const x of [-0.08, 0.14]) for (const z of [-0.155, -0.125]) k.box(0.008, 0.1, 0.008, '#c8502c', x, LEVEL, z);
  k.box(0.42, 0.006, 0.032, '#c8502c', 0.03, LEVEL + 0.034, -0.14);
  for (const z of [-0.155, -0.125])
    for (let i = 0; i < 12; i++) {
      const u = (i + 0.5) / 12;
      k.box(0.0205, 0.004, 0.003, '#c8502c', -0.08 + u * 0.22, LEVEL + 0.046 + (2 * u - 1) ** 2 * 0.05, z);
    }
  return k.merge();
}

/** The whole landscape as one mesh, 2 units across. */
export function landModel(): THREE.Mesh {
  const mesh = new THREE.Mesh(mergeGeometries([terrain(), scenery()]), material);
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
}
