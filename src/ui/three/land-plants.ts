import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { PART, dice, leafPicture } from './land-leaves';
import { wind } from './surfaces';

/**
 * Trees, bushes, cactus and boulders for the landscape. There are over a thousand, so each kind is a few low
 * shapes drawn many times over. A tree is a trunk with limbs, and small flat cards that each carry a sprig, a bough or
 * a frond from the picture in land-leaves.ts. The cards are lit as if they were the surface of the whole crown,
 * so that it looks full and round.
 *
 * Shapes stand on y = 0 and are about 1 tall. Their vertex colors are only light and dark, and the plant's own
 * color multiplies them, except on bark.
 */
export interface Plant {
  type: 'leafy' | 'pine' | 'palm' | 'bush' | 'cactus' | 'rock' | 'cypress';
  x: number;
  y: number;
  z: number;
  size: number;
  color: string;
  turn: number;
  /** Lighter or darker than its neighbors, 1 = as it is. */
  tone: number;
}

type V3 = [number, number, number];
const { sin, cos, PI, max, min, sqrt } = Math;
const UP = new THREE.Vector3(0, 1, 0);
/** What a surface is, for the shader. */
const [STONE, PLAIN, BARK, LEAF] = [-1, 0, 0.5, 1];

/** Gathers a plant's triangles. */
class Shape {
  private pos: number[] = [];
  private nor: number[] = [];
  private uv: number[] = [];
  private col: number[] = [];
  private leaf: number[] = [];

  /** Four corners, in the order of the picture's: top left, top right, bottom right, bottom left. `light` is per corner. */
  card(corners: THREE.Vector3[], normals: THREE.Vector3[], part: readonly number[], light: number[], kind = LEAF) {
    const [l, t, r, b] = part;
    const uvs = [
      [l, t],
      [r, t],
      [r, b],
      [l, b],
    ];
    for (const i of [0, 2, 1, 0, 3, 2]) {
      this.pos.push(...corners[i].toArray());
      this.nor.push(...normals[i].toArray());
      this.uv.push(...uvs[i]);
      this.col.push(light[i], light[i], light[i]);
      this.leaf.push(kind);
    }
  }
  /** Any solid shape, darker at the foot (`low`) than at the top (`high`). `hue` colors it on its own. */
  solid(geo: THREE.BufferGeometry, low: number, high: number, kind = PLAIN, hue: V3 = [1, 1, 1]) {
    const g = geo.index ? geo.toNonIndexed() : geo;
    g.computeBoundingBox();
    const { min: from, max: to } = g.boundingBox!;
    const [p, n, uv] = ['position', 'normal', 'uv'].map((name) => g.getAttribute(name));
    const [l, t, r, b] = kind === BARK ? PART.bark : PART.plain;
    for (let i = 0; i < p.count; i++) {
      const v = low + (high - low) * ((p.getY(i) - from.y) / (to.y - from.y || 1));
      this.pos.push(p.getX(i), p.getY(i), p.getZ(i));
      this.nor.push(n.getX(i), n.getY(i), n.getZ(i));
      this.uv.push(l + (r - l) * uv.getX(i), t + (b - t) * uv.getY(i));
      this.col.push(v * hue[0], v * hue[1], v * hue[2]);
      this.leaf.push(kind);
    }
  }
  /** A limb from one point to another. */
  limb(a: V3, b: V3, thick: number, thin: number, sides = 5, hue: V3 = [0.3, 0.21, 0.145]) {
    const [from, to] = [new THREE.Vector3(...a), new THREE.Vector3(...b)];
    const way = to.clone().sub(from);
    const g = new THREE.CylinderGeometry(thin, thick, way.length(), sides, 1, true);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(UP, way.clone().normalize()));
    this.solid(g.translate(...from.add(to).multiplyScalar(0.5).toArray()), 0.8, 1, BARK, hue);
  }
  build() {
    const g = new THREE.BufferGeometry();
    for (const [name, data, size] of [
      ['position', this.pos, 3],
      ['normal', this.nor, 3],
      ['uv', this.uv, 2],
      ['color', this.col, 3],
      ['leaf', this.leaf, 1],
    ] as const)
      g.setAttribute(name, new THREE.Float32BufferAttribute(data, size));
    return g;
  }
}

/** Sprigs all over a lump of a crown. `heart` is the middle of the whole crown, which it is lit around. */
function foliage(s: Shape, [x, y, z]: V3, r: number, count: number, size: number, heart: THREE.Vector3, reach: number, rand: () => number) {
  for (let i = 0; i < count; i++) {
    // Evenly spread directions, a little shaken. Few point straight down.
    const h = 1 - ((i + 0.5) / count) * 1.72;
    const a = i * 2.39996 + rand() * 0.7;
    const flat = sqrt(max(0, 1 - h * h));
    const out = new THREE.Vector3(cos(a) * flat, h, sin(a) * flat);
    const at = out
      .clone()
      .multiplyScalar(r * (0.72 + rand() * 0.32))
      .add(new THREE.Vector3(x, y, z));
    // It faces outwards, tipped at random, so that some are seen edge-on from any side.
    const face = out
      .clone()
      .add(new THREE.Vector3(rand() - 0.5, rand() - 0.5, rand() - 0.5).multiplyScalar(1.5))
      .normalize();
    const right = new THREE.Vector3(rand() - 0.5, rand() - 0.5, rand() - 0.5).cross(face).normalize();
    const down = right.clone().cross(face);
    const half = (size * (0.8 + rand() * 0.45)) / 2;
    const corners = [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ].map(([u, v]) =>
      at
        .clone()
        .addScaledVector(right, u * half)
        .addScaledVector(down, v * half),
    );
    const tone = 0.88 + rand() * 0.28;
    s.card(
      corners,
      corners.map((c) => c.clone().sub(heart).normalize().multiplyScalar(0.75).addScaledVector(out, 0.4).normalize()),
      PART.leaves,
      // Deep inside the crown, and under it, little light gets in.
      corners.map((c) => tone * min(1.25, max(0.46, 0.22 + (c.distanceTo(heart) / reach) * 0.75 + ((c.y - heart.y) / reach) * 0.4))),
    );
  }
}
/** The dark inside of a crown, which shows between the leaves. */
const inside = (s: Shape, [x, y, z]: V3, r: number, tall = 1) => s.solid(new THREE.IcosahedronGeometry(r, 0).scale(1, tall, 1).translate(x, y, z), 0.3, 0.5);

/** A broad tree. `lumps` make up its crown: where, how large, and how many sprigs. */
const broad = (seed: number, fork: number, lumps: [number, number, number, number, number][]) => () => {
  const s = new Shape();
  const rand = dice(seed);
  const heart = new THREE.Vector3(0, 0.6, 0);
  s.limb([0, 0, 0], [0.01, fork, 0], 0.042, 0.028, 6);
  for (const [x, y, z, r, count] of lumps) {
    s.limb([0.01, fork - 0.02, 0], [x * 0.85, y - r * 0.2, z * 0.85], 0.022, 0.007, 4);
    inside(s, [x, y, z], r * 0.62);
    foliage(s, [x, y, z], r, count, 0.23, heart, 0.42, rand);
  }
  return s.build();
};

function pine() {
  const s = new Shape();
  const rand = dice(5);
  s.limb([0, 0, 0], [0, 1.02, 0], 0.028, 0.004, 5, [0.25, 0.17, 0.12]);
  s.solid(new THREE.ConeGeometry(0.055, 0.75, 6, 1, true).translate(0, 0.58, 0), 0.16, 0.3);
  const TIERS = 9;
  for (let t = 0; t < TIERS; t++) {
    const u = t / (TIERS - 1);
    const many = t < 5 ? 6 : t < 8 ? 5 : 4;
    for (let i = 0; i < many; i++) {
      const a = (i / many) * PI * 2 + t * 1.1 + rand() * 0.35;
      const long = (0.3 * (1 - u) ** 0.85 + 0.055) * (0.85 + rand() * 0.3);
      const y = 0.17 + u * 0.79 + (rand() - 0.5) * 0.03;
      const [out, side] = [new THREE.Vector3(cos(a), 0, sin(a)), new THREE.Vector3(-sin(a), 0, cos(a))];
      // Low boughs hang and the top ones reach up. Each is a ridge, so it shows from the side as well.
      const rise = -0.42 + u * 0.95;
      const [root, tip] = [new THREE.Vector3(0, y, 0), new THREE.Vector3(0, y + rise * long, 0).addScaledVector(out, long)];
      const wide = long * 0.5;
      const [near, far] = [0.4 + u * 0.35, 0.95 + u * 0.3].map((v) => v * (0.88 + rand() * 0.24));
      const [l, top, r, bottom] = PART.bough;
      for (const k of [-1, 1]) {
        const edge = (p: THREE.Vector3) =>
          p
            .clone()
            .addScaledVector(side, k * wide)
            .add(new THREE.Vector3(0, -wide * 0.62, 0));
        const n = out
          .clone()
          .multiplyScalar(0.55)
          .addScaledVector(side, k * 0.45)
          .add(new THREE.Vector3(0, 0.75, 0))
          .normalize();
        const corners = [root, tip, edge(tip), edge(root)];
        s.card(corners, [n, n, n, n], [l, (top + bottom) / 2, r, k > 0 ? bottom : top], [near, far, far, near]);
      }
    }
  }
  return s.build();
}

function palm() {
  const s = new Shape();
  const rand = dice(9);
  const lean = (y: number) => 0.13 * y * y;
  for (let i = 0; i < 5; i++) s.limb([lean(i * 0.17), i * 0.17, 0], [lean((i + 1) * 0.17), (i + 1) * 0.17, 0], 0.032 - i * 0.003, 0.026 - i * 0.003, 6, [0.5, 0.4, 0.29]);
  const crown = new THREE.Vector3(lean(0.85), 0.85, 0);
  const FRONDS = 15;
  const STEPS = 4;
  const [l, top, r, bottom] = PART.frond;
  const middle = (top + bottom) / 2;
  for (let f = 0; f < FRONDS; f++) {
    // Young fronds stand up in the middle, old ones hang.
    const age = f / (FRONDS - 1);
    const a = f * 2.39996 + rand() * 0.2;
    const [out, side] = [new THREE.Vector3(cos(a), 0, sin(a)), new THREE.Vector3(-sin(a), 0, cos(a))];
    const long = 0.4 + rand() * 0.08;
    const rise = 0.34 - age * 0.34;
    const rib = (u: number) =>
      crown
        .clone()
        .addScaledVector(out, long * u * (0.72 + age * 0.28))
        .add(new THREE.Vector3(0, rise * sin(u * 2) - (0.1 + age * 0.26) * u * u, 0));
    for (let i = 0; i < STEPS; i++) {
      const [u0, u1] = [i / STEPS, (i + 1) / STEPS];
      const [p0, p1] = [rib(u0), rib(u1)];
      for (const k of [-1, 1]) {
        const edge = (p: THREE.Vector3) =>
          p
            .clone()
            .addScaledVector(side, k * 0.115)
            .add(new THREE.Vector3(0, -0.055, 0));
        const n = side
          .clone()
          .multiplyScalar(k * 0.35)
          .addScaledVector(out, 0.2)
          .add(UP)
          .normalize();
        const [v0, v1] = [0.55 + u0 * 0.6, 0.55 + u1 * 0.6].map((v) => v * (1.05 - age * 0.25));
        s.card([p0, p1, edge(p1), edge(p0)], [n, n, n, n], [l + (r - l) * u0, middle, l + (r - l) * u1, k > 0 ? bottom : top], [v0, v1, v1, v0]);
      }
    }
  }
  return s.build();
}
function cactus() {
  const s = new Shape();
  const rod = (r: number, h: number, x: number, y: number) => s.solid(new THREE.CapsuleGeometry(r, h, 2, 8).translate(x, y + h / 2, 0), 0.65, 1.1);
  const elbow = (x: number, y: number) => s.solid(new THREE.CapsuleGeometry(0.05, 0.12, 1, 6).rotateZ(PI / 2).translate(x, y, 0), 0.7, 0.8);
  rod(0.08, 0.85, 0, 0);
  elbow(0.13, 0.42);
  rod(0.05, 0.26, 0.22, 0.42);
  elbow(-0.12, 0.56);
  rod(0.05, 0.2, -0.2, 0.56);
  return s.build();
}
function bush() {
  const s = new Shape();
  const heart = new THREE.Vector3(0, 0.12, 0);
  inside(s, [0, 0.2, 0], 0.34, 0.7);
  foliage(s, [0, 0.2, 0], 0.42, 22, 0.46, heart, 0.52, dice(21));
  return s.build();
}
function cypress() {
  const s = new Shape();
  const [rand, heart] = [dice(41), new THREE.Vector3(0, 0.45, 0)];
  s.limb([0, 0, 0], [0, 0.2, 0], 0.03, 0.02);
  s.solid(new THREE.ConeGeometry(0.075, 0.8, 6, 1, true).translate(0, 0.48, 0), 0.12, 0.24);
  for (const [y, r] of [[0.16, 0.085], [0.32, 0.1], [0.48, 0.095], [0.64, 0.075], [0.8, 0.05]]) foliage(s, [0, y, 0], r, 9, 0.17, heart, 0.42, rand);
  return s.build();
}
function rock() {
  const s = new Shape();
  const g = new THREE.SphereGeometry(0.55, 7, 5);
  const p = g.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    const [x, y, z] = [p.getX(i), p.getY(i), p.getZ(i)].map((v) => v / 0.55);
    // The seam's two copies of a point get the same push.
    const k = 0.55 * (1 + sin(x * 9 + y * 4) * sin(y * 8 + z * 5 + 1) * sin(z * 9 - x * 3 + 2) * 0.9);
    p.setXYZ(i, x * k, 0.15 + y * k * 0.7, z * k);
  }
  g.computeVertexNormals();
  s.solid(g, 0.6, 1.05, STONE);
  return s.build();
}
/** The shapes each kind comes in. */
export const SHAPES: Record<Plant['type'], (() => THREE.BufferGeometry)[]> = {
  leafy: [
    // Round and full; tall; and wide with gaps between its limbs.
    broad(11, 0.32, [
      [0, 0.74, 0, 0.21, 17],
      [0.17, 0.6, 0.07, 0.18, 13],
      [-0.14, 0.58, 0.14, 0.18, 13],
      [-0.05, 0.6, -0.17, 0.18, 13],
    ]),
    broad(23, 0.34, [
      [0.01, 0.86, 0, 0.16, 13],
      [0.1, 0.68, 0.06, 0.18, 14],
      [-0.1, 0.66, -0.04, 0.18, 14],
      [0.02, 0.52, -0.08, 0.19, 14],
    ]),
    broad(37, 0.3, [
      [0.05, 0.72, -0.05, 0.18, 14],
      [0.24, 0.58, 0.02, 0.15, 11],
      [-0.2, 0.62, 0.07, 0.17, 13],
      [0.02, 0.56, 0.22, 0.15, 10],
      [-0.06, 0.55, -0.22, 0.15, 10],
    ]),
  ],
  pine: [pine],
  palm: [palm],
  cactus: [cactus],
  bush: [bush],
  rock: [rock],
  cypress: [cypress],
};

let made: THREE.MeshStandardMaterial | null = null;
/** What all plants are made of. The `leaf` attribute tells leaves, bark, stone and smooth surfaces apart. */
function skin() {
  if (made) return made;
  made = new THREE.MeshStandardMaterial({ map: leafPicture(), alphaTest: 0.5, vertexColors: true, roughness: 0.85, side: THREE.DoubleSide });
  made.onBeforeCompile = (shader) => {
    shader.uniforms.uWind = wind;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float leaf;\nuniform float uWind;\nvarying float vLeaf;\nvarying vec3 vSpot;')
      .replace('#include <color_vertex>', '#include <color_vertex>\nif (leaf > 0.2 && leaf < 0.8) vColor.rgb = color;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvLeaf = leaf;\nvSpot = position * 11.0 + instanceMatrix[3].xyz * 91.0;\nif (leaf > 0.2) {\n  vec3 root = instanceMatrix[3].xyz * 9.0;\n  float gust = 0.5 + 0.5 * sin(uWind * 0.5 + root.x);\n  transformed.xz += vec2(sin(uWind * 1.5 + root.x), cos(uWind * 1.2 + root.z)) * position.y * position.y * 0.022 * gust;\n  if (leaf > 0.8) transformed += normal * sin(uWind * 4.1 + position.x * 37.0 + root.z * 5.0 + position.y * 23.0) * 0.003 * gust;\n}');
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying float vLeaf;
        varying vec3 vSpot;
        float grain(vec3 p) { p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.x + p.y) * p.z); }
        float clump(vec3 p) {
          vec3 i = floor(p), f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          return mix(mix(mix(grain(i), grain(i + vec3(1, 0, 0)), f.x), mix(grain(i + vec3(0, 1, 0)), grain(i + vec3(1, 1, 0)), f.x), f.y),
            mix(mix(grain(i + vec3(0, 0, 1)), grain(i + vec3(1, 0, 1)), f.x), mix(grain(i + vec3(0, 1, 1)), grain(i + vec3(1, 1, 1)), f.x), f.y), f.z);
        }`,
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
        // A leaf is lit the same on both sides: it is thin, and stands for the crown's surface.
        if (vLeaf > 0.8) {
          normal *= faceDirection;
          diffuseColor.rgb *= 2.1; // the picture is dark, to leave room for its highlights
        }
        if (vLeaf < -0.5) {
          vec3 q = vSpot + 40.0;
          normal = normalize(normal + (vec3(clump(q * 1.7 + 9.0), clump(q * 1.7 + 27.0), clump(q * 1.7 + 51.0)) - 0.5) * 1.3);
          diffuseColor.rgb *= 0.42 + 0.7 * clump(q) + 0.46 * clump(q * 2.3);
        }`,
      );
    // Sunlight comes through leaves too, so their shaded side glows a little.
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <opaque_fragment>',
      'if (vLeaf > 0.8) outgoingLight += diffuseColor.rgb * vec3(0.3, 0.32, 0.16);\n#include <opaque_fragment>',
    );
  };
  return made;
}

/** The plants as one mesh per kind, and `stand`: a few triangles for each, to hide things behind. */
/** How far a plant's shape, 1 high, is stretched. */
const tallness = (p: Plant) => p.size * (0.9 + ((p.turn * 13) % 1) * 0.25);
/** Where a bird can sit: the top of every tree with a crown. */
export function treetops(plants: Plant[]): THREE.Vector3[] {
  return plants.filter((p) => p.type === 'leafy' || p.type === 'pine').map((p) => new THREE.Vector3(p.x, p.y - p.size * 0.03 + tallness(p) * 0.97, p.z));
}
export function grow(plants: Plant[]): { meshes: THREE.InstancedMesh[]; stand: THREE.BufferGeometry } {
  const [m, q, up, at, size, c] = [new THREE.Matrix4(), new THREE.Quaternion(), new THREE.Vector3(0, 1, 0), new THREE.Vector3(), new THREE.Vector3(), new THREE.Color()];
  const meshes: THREE.InstancedMesh[] = [];
  const stands: THREE.BufferGeometry[] = [];
  for (const type of Object.keys(SHAPES) as Plant['type'][]) {
    const all = plants.filter((p) => p.type === type);
    for (const [n, shape] of SHAPES[type].entries()) {
      const list = all.filter((_, i) => i % SHAPES[type].length === n);
      if (!list.length) continue;
      const mesh = new THREE.InstancedMesh(shape(), skin(), list.length);
      mesh.name = type;
      list.forEach((p, i) => {
        const wide = 0.88 + ((p.turn * 7) % 1) * 0.24;
        m.compose(at.set(p.x, p.y - p.size * 0.03, p.z), q.setFromAxisAngle(up, p.turn), size.set(p.size * wide, tallness(p), p.size * wide));
        mesh.setMatrixAt(i, m);
        mesh.setColorAt(i, c.set(p.color).multiplyScalar(p.tone));
        if (type !== 'leafy' && type !== 'pine') return;
        const g = type === 'pine' ? new THREE.ConeGeometry(0.22, 0.85, 5, 1, true).translate(0, 0.62, 0) : new THREE.OctahedronGeometry(0.36).translate(0, 0.62, 0);
        stands.push((g.index ? g.toNonIndexed() : g).applyMatrix4(m));
      });
      mesh.computeBoundingSphere();
      meshes.push(mesh);
    }
  }
  const stand = stands.length ? mergeGeometries(stands) : new THREE.BufferGeometry();
  stands.forEach((g) => g.dispose());
  return { meshes, stand };
}
