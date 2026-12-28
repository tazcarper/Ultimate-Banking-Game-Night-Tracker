import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/**
 * Trees, bushes, cactus and boulders for the landscape. There are a couple of thousand, so each kind is one
 * low shape drawn many times over, and the leaves are made in the shader: it breaks the crown up
 * into light and dark clusters and frays its outline.
 *
 * Shapes stand on y = 0 and are about 1 tall. Their vertex colors are only light and dark (and brown for
 * trunks): the plant's own color multiplies them.
 */
export interface Plant {
  type: 'leafy' | 'pine' | 'palm' | 'bush' | 'cactus' | 'rock';
  x: number;
  y: number;
  z: number;
  size: number;
  color: string;
  turn: number;
  /** Lighter or darker than its neighbors, 1 = as it is. */
  tone: number;
}

const wave = (x: number, y: number, z: number) => Math.sin(x * 9 + y * 4) * Math.sin(y * 8 + z * 5 + 1) * Math.sin(z * 9 - x * 3 + 2);

/** Color a shape from `low` at its foot to `high` at its top. `leaf` is how much the shader frays it. */
function tint(g: THREE.BufferGeometry, low: number, high: number, leaf: number, brown = false) {
  g.computeBoundingBox();
  const { min, max } = g.boundingBox!;
  const pos = g.getAttribute('position');
  const [col, leafy] = [new Float32Array(pos.count * 3), new Float32Array(pos.count).fill(leaf)];
  for (let i = 0; i < pos.count; i++) {
    const v = low + (high - low) * ((pos.getY(i) - min.y) / (max.y - min.y || 1));
    col.set(brown ? [v * 1.1, v * 0.75, v * 0.55] : [v, v, v], i * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setAttribute('leaf', new THREE.BufferAttribute(leafy, 1));
  g.deleteAttribute('uv');
  return g;
}
/** A lumpy ball. */
function lump(r: number, y: number, tall: number, rough: number, across = 9, down = 6) {
  const g = new THREE.SphereGeometry(r, across, down);
  const p = g.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    const [x, h, z] = [p.getX(i) / r, p.getY(i) / r, p.getZ(i) / r];
    // The seam's two copies of a point get the same push.
    const k = 1 + wave(x, h, z) * rough;
    p.setXYZ(i, x * k * r, y + h * k * r * tall, z * k * r);
  }
  g.computeVertexNormals();
  return g;
}
const trunk = (r: number, h: number) => tint(new THREE.CylinderGeometry(r * 0.7, r, h, 5, 1, true).translate(0, h / 2, 0), 0.25, 0.4, 0, true);

function leafy() {
  const parts = [trunk(0.05, 0.5), tint(lump(0.33, 0.66, 1, 0.55, 9, 6), 0.45, 1.2, 1)];
  for (const [x, y, z, r] of [[0.19, 0.55, 0.08, 0.2], [-0.15, 0.52, 0.16, 0.21], [-0.05, 0.56, -0.2, 0.2]]) parts.push(tint(lump(r, 0, 0.9, 0.5, 6, 4).translate(x, y, z), 0.45, 1.05, 1));
  return mergeGeometries(parts);
}
function pine() {
  const parts = [trunk(0.035, 0.3)];
  const TIERS = 5;
  for (let i = 0; i < TIERS; i++) {
    const u = i / TIERS;
    // Boughs: the rim goes in and out, and hangs down.
    const g = new THREE.ConeGeometry(0.27 * (1 - u * 0.78), 0.34 * (1 - u * 0.25), 12, 1, true);
    const p = g.getAttribute('position');
    for (let n = 0; n < p.count; n++)
      if (p.getY(n) < 0) {
        const k = n % 2 ? 1 : 0.62;
        p.setXYZ(n, p.getX(n) * k, p.getY(n) + (n % 2 ? -0.02 : 0.04), p.getZ(n) * k);
      }
    g.computeVertexNormals();
    parts.push(tint(g.rotateY(i * 1.3).translate(0, 0.27 + u * 0.72, 0), 0.75 + u * 0.3, 0.42 + u * 0.7, 0.6));
  }
  return mergeGeometries(parts);
}
function palm() {
  const lean = (y: number) => 0.13 * y * y;
  const stem = new THREE.CylinderGeometry(0.018, 0.034, 0.85, 6, 4, true).translate(0, 0.425, 0);
  const p = stem.getAttribute('position');
  for (let i = 0; i < p.count; i++) p.setX(i, p.getX(i) + lean(p.getY(i)));
  const parts = [tint(stem, 0.75, 0.95, 0, true)];
  const FRONDS = 11;
  for (let f = 0; f < FRONDS; f++) {
    // A frond arches up, out and down, folded along its middle.
    const pos: number[] = [];
    const STEPS = 5;
    const row = (u: number) => [0.42 * u, 0.13 * Math.sin(u * 2.2) - 0.26 * u * u * (f % 3 ? 1 : 0.4), 0.062 * Math.sin(Math.PI * Math.min(1, u * 0.9 + 0.12)) ** 0.7];
    for (let i = 0; i < STEPS; i++) {
      const [[x0, y0, w0], [x1, y1, w1]] = [row(i / STEPS), row((i + 1) / STEPS)];
      for (const s of [-1, 1]) {
        const quad = [[x0, y0, 0], [x1, y1, 0], [x1, y1 - w1 * 0.5, w1 * s], [x0, y0, 0], [x1, y1 - w1 * 0.5, w1 * s], [x0, y0 - w0 * 0.5, w0 * s]];
        // Both halves face up.
        for (const c of s < 0 ? quad : [quad[0], quad[2], quad[1], quad[3], quad[5], quad[4]]) pos.push(...c);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.computeVertexNormals();
    g.setIndex([...Array(pos.length / 3).keys()]);
    parts.push(tint(g.rotateY((f / FRONDS) * Math.PI * 2 + (f % 3) * 0.12).translate(lean(0.85), 0.85, 0), 0.6, 1.25, 0));
  }
  return mergeGeometries(parts);
}
function cactus() {
  const rod = (r: number, h: number, x: number, y: number) => tint(new THREE.CapsuleGeometry(r, h, 2, 8).translate(x, y + h / 2, 0), 0.65, 1.1, 0);
  const elbow = (x: number, y: number) => tint(new THREE.CapsuleGeometry(0.05, 0.12, 1, 6).rotateZ(Math.PI / 2).translate(x, y, 0), 0.7, 0.8, 0);
  return mergeGeometries([rod(0.08, 0.85, 0, 0), elbow(0.13, 0.42), rod(0.05, 0.26, 0.22, 0.42), elbow(-0.12, 0.56), rod(0.05, 0.2, -0.2, 0.56)]);
}
const SHAPES: Record<Plant['type'], () => THREE.BufferGeometry> = {
  leafy,
  pine,
  palm,
  cactus,
  bush: () => tint(lump(0.5, 0.25, 0.75, 0.6, 8, 5), 0.45, 1.15, 1),
  rock: () => tint(lump(0.55, 0.15, 0.7, 0.9, 7, 5), 0.6, 1.05, -1),
};

/** Leaves: `leaf` 1 is a crown of leaves, 0 smooth, -1 bare stone. */
const skin = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, side: THREE.DoubleSide });
skin.onBeforeCompile = (shader) => {
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', '#include <common>\nattribute float leaf;\nvarying float vLeaf;\nvarying vec3 vSpot;')
    .replace('#include <begin_vertex>', '#include <begin_vertex>\nvLeaf = leaf;\nvSpot = position * 11.0 + instanceMatrix[3].xyz * 91.0;');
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
      vec3 q = vSpot + 40.0;
      float leaves = clump(q) * 0.6 + clump(q * 2.3) * 0.4;
      float rough = abs(vLeaf);
      // Ragged at the rim, where the sky shows between the leaves.
      if (vLeaf > 0.5 && (!gl_FrontFacing || dot(normal, normalize(vViewPosition)) < leaves * 0.62 - 0.16)) discard;
      normal = normalize(normal + (vec3(clump(q * 1.7 + 9.0), clump(q * 1.7 + 27.0), clump(q * 1.7 + 51.0)) - 0.5) * 1.3 * rough);
      diffuseColor.rgb *= mix(1.0, 0.42 + 1.16 * leaves, rough);`,
    );
};

/** The plants as one mesh per kind, and `stand`: a few triangles for each, to hide things behind. */
export function grow(plants: Plant[]): { meshes: THREE.InstancedMesh[]; stand: THREE.BufferGeometry } {
  const [m, q, up, at, size, c] = [new THREE.Matrix4(), new THREE.Quaternion(), new THREE.Vector3(0, 1, 0), new THREE.Vector3(), new THREE.Vector3(), new THREE.Color()];
  const meshes: THREE.InstancedMesh[] = [];
  const stands: THREE.BufferGeometry[] = [];
  for (const type of Object.keys(SHAPES) as Plant['type'][]) {
    const list = plants.filter((p) => p.type === type);
    if (!list.length) continue;
    const mesh = new THREE.InstancedMesh(SHAPES[type](), skin, list.length);
    mesh.name = type;
    list.forEach((p, i) => {
      const wide = 0.88 + ((p.turn * 7) % 1) * 0.24;
      m.compose(at.set(p.x, p.y - p.size * 0.03, p.z), q.setFromAxisAngle(up, p.turn), size.set(p.size * wide, p.size * (0.9 + ((p.turn * 13) % 1) * 0.25), p.size * wide));
      mesh.setMatrixAt(i, m);
      mesh.setColorAt(i, c.set(p.color).multiplyScalar(p.tone));
      if (type !== 'leafy' && type !== 'pine') return;
      const g = type === 'pine' ? new THREE.ConeGeometry(0.22, 0.85, 5, 1, true).translate(0, 0.62, 0) : new THREE.OctahedronGeometry(0.36).translate(0, 0.62, 0);
      stands.push((g.index ? g.toNonIndexed() : g).applyMatrix4(m));
    });
    mesh.computeBoundingSphere();
    meshes.push(mesh);
  }
  const stand = mergeGeometries(stands);
  stand.deleteAttribute('uv');
  stand.setAttribute('color', new THREE.BufferAttribute(new Float32Array(stand.getAttribute('position').count * 3), 3));
  stands.forEach((g) => g.dispose());
  return { meshes, stand };
}
