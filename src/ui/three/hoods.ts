import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { COLOR_HEX, DEED_BY_ID, SET_MEMBERS, type ColorSet } from '../../data/game';

/**
 * A small 3D neighborhood for every property. It stands on the color strip, along the inner edge
 * of the tile, and faces outward: away from the middle of the board, over the street the tokens use.
 *
 * Each color set has its own architecture, and `step` (0 = first property of the set) makes each
 * property a little grander than the one before. The set color is used for accents: doors, trim,
 * awnings, roofs and flags. Buildings are made of primitives, so there are no asset files, and each
 * property is merged into one mesh, so the whole ring costs 22 draw calls.
 *
 * Models are finished on every side, because the camera sees the backs of some of them.
 * While building: x runs along the street, y is up, and +z is the front. Sizes are relative:
 * `hoodModel` fits the result to the lot.
 */
export class Kit {
  private parts: { mesh: THREE.Mesh; color: THREE.Color }[] = [];
  constructor(readonly accent: string) {}

  /** `glow` brightens a color past white, for lamps, lit windows and water. */
  add(geo: THREE.BufferGeometry, color: string, x: number, y: number, z: number, glow = 0) {
    const mesh = new THREE.Mesh(geo);
    mesh.position.set(x, y, z);
    this.parts.push({ mesh, color: new THREE.Color(color).multiplyScalar(1 + glow) });
    return mesh;
  }
  /** Everything so far as one vertex-colored geometry. */
  merge(): THREE.BufferGeometry {
    const geos = this.parts.map(({ mesh, color }) => {
      mesh.updateMatrix();
      const g = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone();
      mesh.geometry.dispose();
      g.deleteAttribute('uv');
      g.applyMatrix4(mesh.matrix);
      const n = g.getAttribute('position').count;
      const c = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) color.toArray(c, i * 3);
      g.setAttribute('color', new THREE.BufferAttribute(c, 3));
      return g;
    });
    const out = mergeGeometries(geos);
    geos.forEach((g) => g.dispose());
    return out;
  }
  /** Box standing on height y. */
  box(w: number, h: number, d: number, color: string, x = 0, y = 0, z = 0) {
    return this.add(new THREE.BoxGeometry(w, h, d), color, x, y + h / 2, z);
  }
  /** A building's main walls: a box with `rows` floors of windows on the back and both ends. */
  walls(w: number, h: number, d: number, color: string, x = 0, y = 0, z = 0, rows = 2, trim = this.accent) {
    this.box(w, h, d, color, x, y, z);
    const fh = h / rows;
    const wh = fh * 0.5;
    const glass = '#ffe2a0';
    for (let r = 0; r < rows; r++) {
      const wy = y + fh * (r + 0.52);
      const n = Math.max(1, Math.round(w / 0.2));
      for (let i = 0; i < n; i++) {
        const wx = x + ((i + 0.5) / n - 0.5) * w;
        this.box(0.11, wh + 0.03, 0.02, trim, wx, wy - wh / 2 - 0.015, z - d / 2);
        this.add(new THREE.BoxGeometry(0.075, wh, 0.02), glass, wx, wy, z - d / 2 - 0.008, 0.3);
      }
      const m = Math.max(1, Math.round(d / 0.2));
      for (const s of [-1, 1])
        for (let i = 0; i < m; i++) {
          const wz = z + ((i + 0.5) / m - 0.5) * d;
          this.box(0.02, wh + 0.03, 0.11, trim, x + (s * w) / 2, wy - wh / 2 - 0.015, wz);
          this.add(new THREE.BoxGeometry(0.02, wh, 0.075), glass, x + s * (w / 2 + 0.008), wy, wz, 0.3);
        }
    }
  }
  cyl(r: number, h: number, color: string, x = 0, y = 0, z = 0, top = r) {
    return this.add(new THREE.CylinderGeometry(top, r, h, 12), color, x, y + h / 2, z);
  }
  cone(r: number, h: number, color: string, x = 0, y = 0, z = 0) {
    return this.cyl(r, h, color, x, y, z, 0);
  }
  ball(r: number, color: string, x: number, y: number, z: number, glow = 0) {
    return this.add(new THREE.SphereGeometry(r, 9, 7), color, x, y, z, glow);
  }
  /** Pitched roof. `front` puts the triangular gable towards the viewer. */
  gable(w: number, h: number, d: number, color: string, x = 0, y = 0, z = 0, front = false) {
    const [span, run] = front ? [w, d] : [d, w];
    const s = new THREE.Shape([new THREE.Vector2(-span / 2, 0), new THREE.Vector2(span / 2, 0), new THREE.Vector2(0, h)]);
    const geo = new THREE.ExtrudeGeometry(s, { depth: run, bevelEnabled: false });
    geo.translate(0, 0, -run / 2);
    if (!front) geo.rotateY(Math.PI / 2);
    return this.add(geo, color, x, y, z);
  }
  /** Four-sided roof; `top` is how much of it stays flat (0 = a point). */
  hip(w: number, h: number, d: number, color: string, x = 0, y = 0, z = 0, top = 0) {
    const geo = new THREE.CylinderGeometry(top * Math.SQRT1_2, Math.SQRT1_2, h, 4, 1);
    geo.rotateY(Math.PI / 4);
    geo.scale(w, 1, d);
    const m = this.add(geo.toNonIndexed(), color, x, y + h / 2, z);
    m.geometry.computeVertexNormals();
    return m;
  }
  /** Window on a wall facing the viewer at z, with a trim surround. */
  win(x: number, y: number, z: number, w = 0.07, h = 0.1, trim = '#ffffff', glass = '#ffe2a0') {
    this.box(w + 0.03, h + 0.03, 0.02, trim, x, y - 0.015, z);
    this.add(new THREE.BoxGeometry(w, h, 0.02), glass, x, y + h / 2, z + 0.008, 0.45);
  }
  wins(cols: number, rows: number, x: number, y: number, z: number, dx: number, dy: number, w?: number, h?: number, trim?: string, glass?: string) {
    for (let c = 0; c < cols; c++) for (let r = 0; r < rows; r++) this.win(x + (c - (cols - 1) / 2) * dx, y + r * dy, z, w, h, trim, glass);
  }
  door(x: number, z: number, w = 0.09, h = 0.16, y = 0, trim = '#ffffff') {
    this.box(w + 0.035, h + 0.02, 0.02, trim, x, y, z);
    this.box(w, h, 0.03, this.accent, x, y, z + 0.005);
  }
  flag(x: number, y: number, z: number, s = 0.16) {
    this.cyl(0.009, s * 1.5, '#f3efe4', x, y, z);
    const f = new THREE.Shape([new THREE.Vector2(0, 0), new THREE.Vector2(s, -s * 0.3), new THREE.Vector2(0, -s * 0.62)]);
    this.add(new THREE.ExtrudeGeometry(f, { depth: 0.012, bevelEnabled: false }), this.accent, x, y + s * 1.5, z);
  }
  awning(x: number, y: number, z: number, w = 0.14) {
    this.box(w, 0.025, 0.1, this.accent, x, y, z + 0.045).rotation.x = 0.55;
  }
  tree(x: number, z: number, s = 0.2, color = '#4f8a45') {
    this.cyl(s * 0.1, s * 0.6, '#6b4a30', x, 0, z);
    this.ball(s * 0.5, color, x, s * 0.9, z);
    this.ball(s * 0.36, color, x + s * 0.28, s * 0.68, z + 0.02);
  }
  pine(x: number, z: number, s = 0.4) {
    this.cyl(s * 0.05, s * 0.25, '#5a3f2a', x, 0, z);
    for (let i = 0; i < 3; i++) this.cone(s * (0.26 - i * 0.06), s * 0.42, '#23583a', x, s * (0.16 + i * 0.24), z);
  }
  palm(x: number, z: number, s = 0.5) {
    this.cyl(s * 0.045, s, '#9a7650', x, 0, z, s * 0.03).rotation.z = 0.06;
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * Math.PI * 2;
      const leaf = this.add(new THREE.SphereGeometry(s * 0.2, 8, 6), '#3f9a58', x + Math.cos(a) * s * 0.17 - s * 0.03, s * 0.98, z + Math.sin(a) * s * 0.17);
      leaf.scale.set(1, 0.16, 0.34);
      leaf.rotation.set(0, -a, -0.45, 'YXZ');
    }
  }
  hedge(w: number, x: number, z: number, h = 0.06) {
    this.box(w, h, 0.07, '#3c7a45', x, 0, z);
  }
  pool(w: number, d: number, x: number, z: number) {
    this.box(w + 0.05, 0.02, d + 0.05, '#f4efe2', x, 0, z);
    this.add(new THREE.BoxGeometry(w, 0.02, d), '#37c3e6', x, 0.02, z, 0.35);
  }
  /** Row of battlements along a wall top. */
  merlons(w: number, x: number, y: number, z: number, color: string, n: number) {
    for (let i = 0; i < n; i++) this.box((w / n) * 0.55, 0.05, 0.05, color, x + ((i + 0.5) / n - 0.5) * w, y, z);
  }
}

type Builder = (k: Kit, step: number) => void;

/** Brown: a run-down edge of town. Mobile homes, then a tired brick walk-up. */
const brown: Builder = (k, step) => {
  const c = k.accent;
  if (step === 0) {
    const trailer = (x: number, z: number, wall: string) => {
      k.box(0.72, 0.05, 0.24, '#5b5147', x, 0, z);
      k.walls(0.76, 0.26, 0.28, wall, x, 0.05, z, 1, '#b8ad98');
      k.box(0.77, 0.06, 0.29, c, x, 0.09, z);
      k.box(0.8, 0.035, 0.32, '#77716a', x, 0.31, z);
      k.door(x + 0.06, z + 0.145, 0.1, 0.19, 0.05, '#cfc5b2');
      k.win(x - 0.2, 0.18, z + 0.145, 0.13, 0.08, '#b8ad98', '#d9c58c');
      k.win(x + 0.25, 0.18, z + 0.145, 0.09, 0.08, '#b8ad98', '#6d7476');
      k.box(0.14, 0.04, 0.08, '#857a6b', x + 0.06, 0, z + 0.19);
    };
    trailer(0.12, -0.32, '#b6b09c');
    trailer(-0.1, 0.14, '#d3c8ae');
    k.cyl(0.05, 0.12, '#8d9296', 0.42, 0, 0.22);
    k.box(0.09, 0.1, 0.08, '#5d6257', 0.54, 0, 0.26);
    k.cyl(0.012, 0.5, '#5a4431', -0.55, 0, -0.15);
    k.box(0.2, 0.014, 0.014, '#5a4431', -0.55, 0.44, -0.15);
  } else {
    const wall = '#a08a78';
    k.walls(0.92, 0.66, 0.4, wall, 0, 0, -0.12, 3, c);
    k.box(0.97, 0.05, 0.45, c, 0, 0.66, -0.12);
    k.wins(4, 2, 0, 0.28, 0.085, 0.22, 0.19, 0.09, 0.1, '#cabda8', '#e6cd8c');
    k.wins(2, 1, 0, 0.07, 0.085, 0.66, 0, 0.09, 0.1, '#cabda8', '#6d7476');
    k.door(0, 0.09, 0.13, 0.19, 0, '#cabda8');
    k.box(0.22, 0.03, 0.12, c, 0, 0.21, 0.13);
    // Fire escape and rooftop water tank.
    for (const y of [0.25, 0.44]) k.box(0.36, 0.018, 0.09, '#4a3527', 0.22, y, 0.13);
    k.box(0.02, 0.3, 0.02, '#4a3527', 0.39, 0.2, 0.17);
    k.cyl(0.1, 0.15, '#6f5a49', -0.25, 0.7, -0.15);
    k.cone(0.12, 0.08, '#4a3a2e', -0.25, 0.85, -0.15);
    k.box(0.16, 0.05, 0.12, '#5d6257', 0.5, 0, 0.32);
    k.tree(-0.55, 0.2, 0.2, '#75803f');
  }
};

/** Light blue: a New England fishing village. Weathered shingle, white trim, blue shutters. */
const lightBlue: Builder = (k, step) => {
  const c = k.accent;
  const cottage = (x: number, z: number, w: number, h: number, wall: string, front: boolean) => {
    k.walls(w, h, 0.34, wall, x, 0, z, h > 0.4 ? 2 : 1, c);
    k.gable(w + 0.08, 0.24, 0.42, '#6d747c', x, h, z, front);
    if (front) k.gable(w - 0.04, 0.17, 0.36, wall, x, h, z + 0.04, true);
    k.door(x, z + 0.175, 0.09, 0.17);
    for (const s of [-1, 1]) {
      const wx = x + s * w * 0.32;
      k.win(wx, 0.09, z + 0.175, 0.07, 0.09);
      for (const t of [-1, 1]) k.box(0.028, 0.12, 0.025, c, wx + t * 0.062, 0.075, z + 0.178);
    }
    if (h > 0.4) k.wins(2, 1, x, 0.33, z + 0.175, w * 0.5, 0, 0.08, 0.09, c);
    k.box(0.07, 0.2, 0.07, '#a4654f', x + w * 0.3, h + 0.08, z - 0.06);
  };
  if (step === 0) {
    cottage(-0.18, -0.12, 0.56, 0.28, '#aaa394', false);
    k.box(0.2, 0.2, 0.2, '#bdb5a5', 0.36, 0, -0.1);
    k.gable(0.25, 0.13, 0.26, c, 0.36, 0.2, -0.1, true);
  } else if (step === 1) {
    cottage(0.08, -0.12, 0.62, 0.36, '#b5ad9c', true);
    k.box(0.5, 0.025, 0.14, c, 0.08, 0.24, 0.12);
    for (const x of [-0.14, 0.3]) k.box(0.025, 0.24, 0.025, '#ffffff', x, 0, 0.17);
    k.tree(-0.5, -0.1, 0.32, '#5f9560');
  } else {
    cottage(0.18, -0.14, 0.72, 0.5, '#c3bbaa', false);
    k.box(0.72, 0.025, 0.15, c, 0.18, 0.27, 0.11);
    for (const x of [-0.14, 0.04, 0.32, 0.5]) k.box(0.025, 0.27, 0.025, '#ffffff', x, 0, 0.17);
    // Striped lighthouse.
    for (let i = 0; i < 5; i++) k.cyl(0.13 - i * 0.012, 0.14, i % 2 ? c : '#ffffff', -0.42, i * 0.14, -0.1, 0.118 - i * 0.012);
    k.cyl(0.1, 0.02, '#46515c', -0.42, 0.7, -0.1);
    k.add(new THREE.CylinderGeometry(0.055, 0.055, 0.1, 14), '#ffe07a', -0.42, 0.77, -0.1, 1);
    k.cone(0.085, 0.09, '#46515c', -0.42, 0.82, -0.1);
  }
  for (let i = 0; i < 9; i++) if (i !== 4) k.box(0.05, 0.09, 0.015, '#ffffff', -0.56 + i * 0.14, 0, 0.34);
  // Rowing boat pulled up on the sand.
  if (step < 2) {
    const bx = step ? -0.42 : 0.38;
    k.box(0.24, 0.05, 0.1, c, bx, 0.02, 0.22);
    k.box(0.2, 0.012, 0.07, '#8a6a48', bx, 0.066, 0.22);
    for (const e of [-1, 1]) k.box(0.075, 0.05, 0.075, c, bx + e * 0.12, 0.022, 0.22).rotation.y = Math.PI / 4;
  }
};

/** Pink: Miami Beach art deco. White curves, pink bands, neon fins and palms. */
const pink: Builder = (k, step) => {
  const c = k.accent;
  const floors = 2 + step;
  const fh = 0.19;
  const h = floors * fh;
  const w = 0.95 + step * 0.12;
  k.walls(w, h, 0.4, '#fdf4ea', 0, 0, -0.14, floors, '#8fe0d0');
  // Rounded end towers and wrap-around color bands.
  for (const s of [-1, 1]) k.cyl(0.2, h, '#fdf4ea', (s * w) / 2, 0, -0.14);
  for (let i = 1; i <= floors; i++) {
    k.box(w, 0.035, 0.44, c, 0, i * fh - 0.02, -0.14);
    for (const s of [-1, 1]) k.cyl(0.22, 0.035, c, (s * w) / 2, i * fh - 0.02, -0.14);
  }
  // White roof deck, so from above the hotel is white with a pink edge.
  k.box(w, 0.02, 0.36, '#fdf4ea', 0, h + 0.012, -0.14);
  for (const s of [-1, 1]) k.cyl(0.18, 0.02, '#fdf4ea', (s * w) / 2, h + 0.012, -0.14);
  k.box(0.2, 0.05, 0.14, '#a9eadc', w * 0.3, h + 0.03, -0.18);
  for (const s of [-1, 1])
    for (let i = 0; i < floors; i++) {
      k.wins(2, 1, s * (0.17 + w * 0.13), 0.045 + i * fh, 0.065, 0.15, 0, 0.1, 0.085, '#8fe0d0', '#c7f3ff');
      k.win(s * (w / 2 + 0.03), 0.045 + i * fh, 0.055, 0.12, 0.085, '#8fe0d0', '#c7f3ff');
    }
  // Stepped center with a neon fin.
  k.box(0.26, h + 0.1, 0.1, '#ffffff', 0, 0, 0.06);
  k.box(0.17, h + 0.17, 0.12, '#a9eadc', 0, 0, 0.07);
  k.add(new THREE.BoxGeometry(0.06, h + 0.12, 0.05), c, 0, (h + 0.12) / 2 + 0.14, 0.14, 0.7);
  k.door(0, 0.135, 0.12, 0.13);
  k.box(0.36, 0.03, 0.16, c, 0, 0.16, 0.17);
  if (step > 0) for (const s of [-1, 1]) k.flag((s * w) / 2, h, -0.14, 0.13);
  k.palm(-0.74, 0.22, 0.46);
  k.palm(0.78, 0.2, 0.5 + step * 0.04);
  if (step > 0) k.palm(-0.92, 0.08, 0.6);
  if (step === 2) k.pool(0.4, 0.13, 0.55, 0.32);
  for (const x of step === 2 ? [-0.62, -0.4] : [-0.5]) {
    k.cyl(0.008, 0.14, '#ffffff', x, 0, 0.3);
    k.cone(0.09, 0.06, c, x, 0.12, 0.3);
  }
};

const TERRACOTTA = '#b4532f';

/** Orange: Santa Fe adobe growing into a Spanish mission villa with terracotta roofs. */
const orange: Builder = (k, step) => {
  const c = k.accent;
  const wall = '#f3e2c2';
  const arch = (x: number, z: number, w = 0.1, h = 0.15) => {
    k.box(w, h, 0.02, '#6b3f22', x, 0, z);
    const top = k.cyl(w / 2, 0.02, '#6b3f22', x, h - 0.01, z);
    top.rotation.x = Math.PI / 2;
  };
  const cactus = (x: number, z: number, s = 0.3) => {
    k.cyl(s * 0.1, s, '#4d8a55', x, 0, z);
    k.ball(s * 0.1, '#4d8a55', x, s, z);
    for (const t of [-1, 1]) {
      k.box(s * 0.28, s * 0.13, s * 0.13, '#4d8a55', x + t * s * 0.17, s * (0.4 + t * 0.08), z);
      k.cyl(s * 0.07, s * 0.3, '#4d8a55', x + t * s * 0.3, s * (0.42 + t * 0.08), z);
    }
  };
  if (step === 0) {
    k.walls(0.9, 0.3, 0.42, wall, -0.1, 0, -0.12, 1);
    k.box(0.5, 0.26, 0.34, '#e2c08d', -0.2, 0.3, -0.16);
    k.box(0.42, 0.22, 0.36, '#e2c08d', 0.52, 0, -0.06);
    for (const [w, d, y, x, z] of [[0.92, 0.44, 0.29, -0.1, -0.12], [0.52, 0.36, 0.55, -0.2, -0.16], [0.44, 0.38, 0.21, 0.52, -0.06]]) {
      k.box(w, 0.03, d, c, x, y, z);
      k.box(w - 0.06, 0.03, d - 0.06, '#d8b384', x, y + 0.006, z);
    }
    for (let i = 0; i < 6; i++) k.cyl(0.016, 0.09, '#7a4b2b', -0.46 + i * 0.145, 0.23, 0.11).rotation.x = Math.PI / 2;
    k.door(-0.1, 0.095, 0.12, 0.18, 0, '#8a5630');
    k.wins(2, 1, -0.1, 0.09, 0.095, 0.5, 0, 0.09, 0.08, c);
    k.wins(2, 1, -0.2, 0.38, 0.015, 0.24, 0, 0.08, 0.08, c);
    k.win(0.54, 0.08, 0.125, 0.1, 0.08, c);
  } else {
    k.walls(1.1, 0.34, 0.34, wall, 0, 0, -0.18, 1);
    k.hip(1.2, 0.17, 0.46, TERRACOTTA, 0, 0.34, -0.18, 0.45);
    for (let i = 0; i < 5; i++) arch(-0.36 + i * 0.18, 0.0);
    k.box(1.0, 0.03, 0.14, c, 0, 0.22, 0.04).rotation.x = 0.3;
    for (const s of step === 1 ? [1] : [-1, 1]) {
      k.walls(0.36, 0.46, 0.4, '#f5e2bf', s * 0.62, 0, -0.08, 2);
      k.hip(0.46, 0.17, 0.5, TERRACOTTA, s * 0.62, 0.46, -0.08);
      k.win(s * 0.62, 0.28, 0.125, 0.1, 0.1, c);
      k.box(0.18, 0.03, 0.06, '#7a4b2b', s * 0.62, 0.235, 0.15);
      k.door(s * 0.62, 0.125, 0.1, 0.16, 0, '#8a5630');
    }
    if (step === 2) {
      // Bell tower and a courtyard fountain.
      k.box(0.26, 0.68, 0.26, '#fbeed2', 0, 0, -0.26);
      k.box(0.3, 0.03, 0.3, c, 0, 0.66, -0.26);
      k.box(0.1, 0.12, 0.02, '#6b3f22', 0, 0.52, -0.125);
      k.ball(0.04, '#e8b84a', 0, 0.58, -0.11, 0.3);
      k.hip(0.34, 0.15, 0.34, TERRACOTTA, 0, 0.69, -0.26);
      k.cyl(0.14, 0.05, '#f5e2bf', 0, 0, 0.28);
      k.add(new THREE.CylinderGeometry(0.115, 0.115, 0.02, 20), '#4cc6e0', 0, 0.055, 0.28, 0.3);
      k.cyl(0.025, 0.13, '#f5e2bf', 0, 0.03, 0.28);
    } else {
      k.win(-0.36, 0.2, 0.0, 0.1, 0.08, c);
      k.flag(0.62, 0.6, -0.08, 0.13);
    }
  }
  cactus(-0.78, 0.24, 0.34 + step * 0.04);
  if (step === 0) cactus(0.8, 0.22, 0.26);
  else for (const x of [0.88, 0.99]) k.cone(0.06, 0.48, '#3f6f45', x, 0, 0.02);
};

/** Red: Boston brick row houses. Bay fronts, slate roofs, red doors, steps and awnings. */
const red: Builder = (k, step) => {
  const c = k.accent;
  const bricks = ['#8c5a49', '#a06a54', '#7a5046'];
  const n = step === 2 ? 2 : 3;
  const w = 1.14 / n;
  const h = 0.52 + step * 0.05;
  for (let i = 0; i < n; i++) {
    const x = (i - (n - 1) / 2) * w;
    const wall = bricks[(i + step) % 3];
    k.walls(w - 0.012, h, 0.4, wall, x, 0, -0.16, 3, c);
    k.box(w, 0.035, 0.44, '#f1e9da', x, h, -0.16);
    k.hip(w - 0.02, 0.13, 0.4, '#4b515c', x, h + 0.035, -0.16, 0.72);
    k.box(0.07, 0.14, 0.08, '#6d4438', x + w * 0.36, h + 0.1, -0.2);
    const doorX = x - w * 0.24;
    const bayX = x + w * 0.2;
    // Rounded bay the height of the house.
    k.cyl(w * 0.23, h - 0.04, wall, bayX, 0, 0.04);
    k.cyl(w * 0.25, 0.035, step ? c : '#f1e9da', bayX, h - 0.05, 0.04);
    for (let f = 0; f < 3; f++) {
      k.win(bayX, 0.07 + f * 0.165, 0.04 + w * 0.23, 0.08, 0.1, '#f1e9da');
      if (f) k.win(doorX, 0.07 + f * 0.165, 0.045, 0.07, 0.1, '#f1e9da');
    }
    k.door(doorX, 0.05, 0.1, 0.17, 0.05, '#f1e9da');
    k.box(0.14, 0.05, 0.12, '#cfc7ba', doorX, 0, 0.1);
    k.box(0.14, 0.025, 0.07, '#cfc7ba', doorX, 0, 0.18);
    if (step) k.awning(doorX, 0.25, 0.05, 0.15);
    k.box(0.09, 0.03, 0.05, c, bayX, 0.21, 0.05 + w * 0.23); // flower box
  }
  if (step === 2) {
    // Corner turret with a red dome.
    k.cyl(0.16, 0.74, '#a06a54', 0.46, 0, 0.0);
    k.cyl(0.18, 0.035, '#f1e9da', 0.46, 0.74, 0);
    k.add(new THREE.SphereGeometry(0.165, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2), c, 0.46, 0.77, 0);
    for (let f = 0; f < 4; f++) k.win(0.46, 0.07 + f * 0.17, 0.155, 0.08, 0.1, '#f1e9da');
    k.flag(-0.28, h + 0.14, -0.1, 0.17);
  }
  k.cyl(0.01, 0.26, '#22262c', -0.6, 0, 0.3);
  k.ball(0.032, '#ffe9a8', -0.6, 0.28, 0.3, 0.9);
  if (step) k.tree(0.62, 0.3, 0.2, '#6d9a4c');
};

/** Yellow: San Francisco Victorians. Steep gables, bay windows, turrets, fancy yellow trim. */
const yellow: Builder = (k, step) => {
  const c = k.accent;
  const house = (x: number, z: number, w: number, h: number, wall: string, roof = '#5d5a78') => {
    k.walls(w, h, 0.4, wall, x, 0, z, 2);
    k.gable(w + 0.07, 0.3, 0.44, c, x, h, z, true);
    k.gable(w + 0.09, 0.32, 0.38, roof, x, h, z, true);
    k.gable(w - 0.05, 0.22, 0.47, wall, x, h + 0.005, z, true);
    k.win(x, h + 0.05, z + 0.235, 0.07, 0.08, c);
    k.box(w + 0.05, 0.03, 0.43, c, x, h - 0.015, z);
    k.box(w + 0.03, 0.025, 0.42, c, x, 0.26, z);
    // Two-storey bay window.
    const bx = x + w * 0.2;
    k.box(w * 0.42, h - 0.05, 0.1, wall, bx, 0.02, z + 0.23);
    k.box(w * 0.48, 0.03, 0.13, c, bx, h - 0.05, z + 0.23);
    for (const y of [0.1, 0.33]) k.win(bx, y, z + 0.285, w * 0.26, 0.11, c);
    k.door(x - w * 0.25, z + 0.205, 0.09, 0.17, 0.04, '#ffffff');
    k.win(x - w * 0.25, 0.33, z + 0.205, 0.06, 0.11, c);
    k.box(0.13, 0.04, 0.12, '#e8e2d6', x - w * 0.25, 0, z + 0.26);
  };
  if (step === 0) {
    house(-0.29, -0.14, 0.5, 0.48, '#8fa7c9');
    house(0.29, -0.14, 0.5, 0.48, '#e9e4f2');
  } else if (step === 1) {
    house(-0.27, -0.14, 0.54, 0.54, '#7f9f94');
    house(0.31, -0.14, 0.52, 0.5, '#f2e7dc');
    k.flag(-0.27, 0.82, -0.05, 0.12);
  } else {
    // One grand corner house with a turret and a wrap-around porch.
    house(0.16, -0.18, 0.72, 0.56, '#7c8fc4');
    k.cyl(0.19, 0.68, '#a9b7df', -0.36, 0, -0.04);
    for (const y of [0.24, 0.45, 0.66]) k.cyl(0.205, 0.035, c, -0.36, y, -0.04);
    k.cone(0.24, 0.32, '#5d5a78', -0.36, 0.69, -0.04);
    k.ball(0.035, c, -0.36, 1.01, -0.04);
    for (const y of [0.3, 0.51]) k.win(-0.36, y, 0.145, 0.09, 0.1, '#ffffff');
    k.box(0.98, 0.03, 0.2, c, 0.04, 0.23, 0.18);
    for (let i = 0; i < 6; i++) k.box(0.025, 0.23, 0.025, '#ffffff', -0.42 + i * 0.184, 0, 0.26);
  }
  k.hedge(0.44, 0.38, 0.4);
  k.hedge(0.4, -0.42, 0.4);
};

/** Green: modern luxury homes. White volumes, warm timber, walls of glass, pools and big garages. */
const green: Builder = (k, step) => {
  const c = k.accent;
  const white = '#fbfaf5';
  const timber = '#a8703f';
  const frame = '#2f3a38';
  /** A room with a glass front between two solid ends, under a thin overhanging roof. */
  const room = (w: number, h: number, d: number, x: number, y: number, z: number, wall = white) => {
    k.walls(w, h, d, wall, x, y, z, 1, frame);
    k.add(new THREE.BoxGeometry(w * 0.8, h * 0.8, 0.02), '#ffe0a3', x, y + h * 0.5, z + d / 2 + 0.004, 0.35);
    const n = Math.max(2, Math.round(w / 0.16));
    for (let i = 0; i <= n; i++) k.box(0.014, h * 0.8, 0.02, frame, x + (i / n - 0.5) * w * 0.8, y + h * 0.1, z + d / 2 + 0.012);
    k.box(w + 0.1, 0.035, d + 0.12, white, x, y + h, z + 0.03);
    k.box(w + 0.1, 0.02, 0.02, c, x, y + h + 0.008, z + d / 2 + 0.095); // roof edge in the set color
  };
  const garage = (x: number, z: number, doors: number) => {
    const w = doors * 0.19 + 0.05;
    k.box(w, 0.23, 0.34, timber, x, 0, z);
    k.box(w + 0.06, 0.03, 0.42, white, x, 0.23, z);
    for (let i = 0; i < doors; i++) {
      const gx = x + (i - (doors - 1) / 2) * 0.19;
      k.box(0.16, 0.16, 0.02, c, gx, 0, z + 0.175);
      for (const y of [0.05, 0.1]) k.box(0.16, 0.008, 0.02, white, gx, y, z + 0.18);
    }
  };
  const lounger = (x: number, z: number) => k.box(0.05, 0.03, 0.11, c, x, 0.01, z);
  if (step === 0) {
    // Single-slope roof over a tall living room.
    room(0.62, 0.3, 0.42, 0.24, 0, -0.14);
    const roof = k.box(0.78, 0.04, 0.56, '#4a524f', 0.24, 0.42, -0.12);
    roof.rotation.z = 0.16;
    k.box(0.6, 0.1, 0.36, timber, 0.26, 0.33, -0.14);
    k.box(0.16, 0.52, 0.3, '#b9b2a4', -0.12, 0, -0.12); // stone chimney wall
    garage(-0.46, -0.08, 2);
    k.door(-0.12, 0.035, 0.1, 0.19, 0, frame);
    k.pool(0.4, 0.13, 0.34, 0.3);
  } else if (step === 1) {
    // Upper floor turned across the lower one, hanging over the terrace.
    room(0.9, 0.25, 0.38, 0.06, 0, -0.18);
    room(0.46, 0.25, 0.62, 0.32, 0.285, -0.08, timber);
    for (const x of [0.13, 0.51]) k.box(0.02, 0.285, 0.02, frame, x, 0, 0.2);
    k.box(0.36, 0.025, 0.3, c, -0.16, 0.29, -0.18); // roof garden
    k.ball(0.05, '#4f8a45', -0.26, 0.35, -0.2);
    k.ball(0.04, '#6d9a4c', -0.1, 0.34, -0.14);
    garage(-0.58, -0.1, 2);
    k.door(-0.28, 0.02, 0.1, 0.18, 0, frame);
    k.pool(0.52, 0.13, 0.26, 0.31);
    lounger(-0.1, 0.3);
    lounger(-0.18, 0.3);
  } else {
    // Three staggered floors, a rooftop terrace and a pool that spans the front.
    room(1.1, 0.25, 0.4, 0.02, 0, -0.18);
    room(0.72, 0.25, 0.46, 0.26, 0.285, -0.12);
    room(0.44, 0.23, 0.36, 0.12, 0.57, -0.18, timber);
    k.box(0.13, 0.94, 0.24, '#b9b2a4', -0.16, 0, -0.2);
    k.box(0.32, 0.025, 0.3, c, -0.38, 0.29, -0.18);
    k.ball(0.055, '#4f8a45', -0.46, 0.35, -0.2);
    k.ball(0.045, '#6d9a4c', -0.32, 0.345, -0.12);
    k.add(new THREE.BoxGeometry(0.22, 0.06, 0.01), '#bfe9ff', 0.5, 0.63, 0.1, 0.2); // glass balustrade
    k.cyl(0.006, 0.14, white, 0.5, 0.605, -0.06);
    k.cone(0.09, 0.045, c, 0.5, 0.73, -0.06);
    garage(-0.7, -0.08, 2);
    k.door(-0.32, 0.03, 0.11, 0.18, 0, frame);
    k.pool(0.78, 0.14, 0.28, 0.32);
    for (const x of [-0.2, -0.28, -0.36]) lounger(x, 0.32);
  }
  k.hedge(0.24, -0.62, 0.36);
  k.pine(0.88, -0.24, 0.5);
  k.pine(-0.86, -0.34, 0.56);
};

/** Dark blue: downtown luxury towers in blue glass, with gold crowns and glowing lobbies. */
const darkBlue: Builder = (k, step) => {
  const c = k.accent;
  const gold = '#f2c14e';
  const pale = '#eef2f8';
  const pane = '#6fa8ea';
  /** One tier of a tower: glass on all four sides, floor bands and upright fins. */
  const tier = (w: number, h: number, d: number, x: number, y: number, z: number, glass: string, fin = pale) => {
    k.box(w, h, d, glass, x, y, z);
    const floors = Math.max(2, Math.round(h / 0.1));
    for (let f = 1; f < floors; f++) k.box(w + 0.012, 0.012, d + 0.012, pale, x, y + (f / floors) * h, z);
    const n = Math.max(2, Math.round(w / 0.1));
    for (let i = 0; i <= n; i++) for (const s of [-1, 1]) k.box(0.016, h, 0.016, fin, x + (i / n - 0.5) * w, y, z + (s * d) / 2);
    const m = Math.max(2, Math.round(d / 0.1));
    for (let i = 1; i < m; i++) for (const s of [-1, 1]) k.box(0.016, h, 0.016, fin, x + (s * w) / 2, y, z + (i / m - 0.5) * d);
    // A few lit apartments on the front and the back.
    for (let f = 0; f < floors; f++)
      for (const s of [-1, 1]) {
        const i = (f * 2 + (s > 0 ? 1 : 0)) % n;
        k.add(new THREE.BoxGeometry((w / n) * 0.72, (h / floors) * 0.6, 0.012), '#ffe2a0', x + ((i + 0.5) / n - 0.5) * w, y + ((f + 0.5) / floors) * h, z + s * (d / 2 + 0.002), 0.4);
      }
    // Gold parapet around a blue roof, so the tower still reads as blue from above.
    k.box(w + 0.05, 0.03, d + 0.05, gold, x, y + h, z);
    k.box(w - 0.01, 0.03, d - 0.01, glass === c ? pane : c, x, y + h + 0.004, z);
  };
  const lobby = (w: number, d: number, x: number, z: number) => {
    k.box(w, 0.17, d, pale, x, 0, z);
    for (const s of [-1, 1]) k.add(new THREE.BoxGeometry(w * 0.86, 0.11, 0.02), '#ffe2a0', x, 0.075, z + (s * d) / 2, 0.5);
    k.box(w + 0.05, 0.03, d + 0.05, c, x, 0.17, z);
  };
  const awnings = (x: number, z: number) => {
    k.box(0.26, 0.025, 0.14, c, x, 0.13, z + 0.06);
    k.box(0.26, 0.012, 0.145, gold, x, 0.155, z + 0.06);
    k.box(0.1, 0.12, 0.02, c, x, 0, z + 0.012);
    k.box(0.12, 0.008, 0.2, c, x, 0, z + 0.12); // carpet
  };
  if (step === 0) {
    // Twin apartment towers of different heights, joined by a sky bridge.
    lobby(1.12, 0.46, 0, -0.08);
    tier(0.36, 0.95, 0.34, -0.3, 0.2, -0.1, pane);
    tier(0.36, 1.25, 0.34, 0.3, 0.2, -0.1, c);
    k.box(0.3, 0.08, 0.16, pale, 0, 0.78, -0.1);
    k.add(new THREE.BoxGeometry(0.3, 0.045, 0.17), '#ffe2a0', 0, 0.82, -0.1, 0.4);
    k.add(new THREE.BoxGeometry(0.24, 0.02, 0.2), '#37c3e6', -0.3, 1.2, -0.1, 0.35); // rooftop pool
    k.box(0.24, 0.1, 0.22, pale, 0.3, 1.48, -0.1);
    k.flag(0.3, 1.58, -0.1, 0.16);
    awnings(0, 0.15);
  } else {
    // The tallest building on the board: three setbacks, a sky garden and a gold spire.
    lobby(1.2, 0.56, 0, -0.06);
    for (const s of [-1, 1]) {
      tier(0.24, 0.5, 0.36, s * 0.46, 0.2, -0.08, pane);
      k.box(0.2, 0.02, 0.3, '#4f9a58', s * 0.46, 0.73, -0.08);
      k.ball(0.05, '#3f8a4c', s * 0.46, 0.78, -0.02);
      k.ball(0.04, '#6d9a4c', s * 0.44, 0.77, -0.16);
    }
    tier(0.56, 0.85, 0.46, 0, 0.2, -0.08, c);
    tier(0.42, 0.55, 0.34, 0, 1.08, -0.08, pane);
    tier(0.28, 0.32, 0.22, 0, 1.66, -0.08, c);
    k.hip(0.28, 0.14, 0.22, gold, 0, 2.01, -0.08, 0.3);
    k.cyl(0.016, 0.34, gold, 0, 2.13, -0.08, 0.004);
    awnings(0, 0.22);
    for (const s of [-1, 1]) k.flag(s * 0.3, 0.2, 0.18, 0.13);
  }
  for (const s of [-1, 1]) {
    k.cone(0.055, 0.2, '#2f6b3d', s * 0.36, 0, 0.32);
    k.cone(0.055, 0.2, '#2f6b3d', s * 0.54, 0, 0.32);
    k.tree(s * 0.76, 0.08, 0.26);
  }
};

const BUILDERS: Record<ColorSet, Builder> = { brown, lightBlue, pink, orange, red, yellow, green, darkBlue };

/** Lot size: the color strip is 2 units along the street and 1 deep, whatever the tile's size. */
const LOT = { w: 1.9, d: 1 };
/** Height of the cheapest and the dearest property: the skyline climbs with the price. */
const HEIGHT = [0.75, 1.45];
/** The skyscrapers stand above that scale, so they tower over the rest of the board. */
const TOWERS = 4;

export const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75 });

function finish(geo: THREE.BufferGeometry) {
  const mesh = new THREE.Mesh(geo, material);
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
}

/** A strip of trees for Event and Location spaces, so the neighborhoods join up all the way round. */
export function parkModel(): THREE.Mesh {
  const kit = new Kit('#ffffff');
  for (const [x, z, s] of [[-0.72, 0, 0.42], [-0.3, 0.05, 0.3], [0.34, -0.02, 0.44], [0.76, 0.04, 0.32]]) kit.tree(x, z, s, s > 0.4 ? '#4f8a45' : '#6d9a4c');
  kit.hedge(1.9, 0, 0.16, 0.08);
  return finish(kit.merge());
}

/** One property's neighborhood, standing on y = 0, centered on its lot, with its front towards +z. */
export function hoodModel(deed: number): THREE.Mesh {
  const { color, price } = DEED_BY_ID[deed];
  const kit = new Kit(COLOR_HEX[color]);
  BUILDERS[color](kit, SET_MEMBERS[color].indexOf(deed));
  const geo = kit.merge();
  geo.computeBoundingBox();
  const b = geo.boundingBox!;
  const [w, h, d] = [b.max.x - b.min.x, b.max.y, b.max.z - b.min.z];
  const sx = Math.min(LOT.w / w, (LOT.d / d) * 1.25);
  const sz = Math.min(LOT.d / d, sx * 1.4);
  // Halfway between the model's natural height and one set by the price, so nothing looks squashed.
  const rich = (price - 60) / (400 - 60);
  geo.translate(-(b.min.x + b.max.x) / 2, 0, -(b.min.z + b.max.z) / 2);
  const target = HEIGHT[0] + (HEIGHT[1] - HEIGHT[0]) * rich * (color === 'darkBlue' ? TOWERS : 1);
  geo.scale(sx, Math.sqrt(target * h * sx * 1.25) / h, sz);
  return finish(geo);
}
