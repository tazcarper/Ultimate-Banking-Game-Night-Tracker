import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { SHAPES, type Plant } from './land-plants';
import { PART } from './land-leaves';
import { material, surfaceId, type Surface } from './surfaces';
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
  private parts: { mesh: THREE.Mesh; color: THREE.Color; surface: Surface; plant?: boolean }[] = [];
  /** What `walls` and the roofs are made of. */
  wall: Surface = 'plain';
  roof: Surface = 'shingle';
  /** Surfaces by color: anything in one of these colors is made of that. */
  private known = new Map<string, Surface>();
  /** Chimney tops, where smoke comes out. */
  readonly vents: THREE.Vector3[] = [];
  /** `fine` is for small models: how many times finer their bricks and boards are drawn. */
  constructor(
    readonly accent: string,
    private fine = 1,
  ) {}

  paint(surfaces: Record<string, Surface>) {
    for (const [color, surface] of Object.entries(surfaces)) this.known.set(color, surface);
  }
  /** `glow` brightens a color past white, for lamps and signs. */
  add(geo: THREE.BufferGeometry, color: string, x: number, y: number, z: number, glow = 0, surface: Surface = this.known.get(color) ?? 'plain') {
    const mesh = new THREE.Mesh(geo);
    mesh.position.set(x, y, z);
    this.parts.push({ mesh, color: new THREE.Color(color).multiplyScalar(1 + glow), surface });
    return mesh;
  }
  /** Everything so far as one geometry, with the `wear` that surfaces.ts needs. */
  merge(): THREE.BufferGeometry {
    const geos = this.parts.map(({ mesh, color, surface, plant }, part) => {
      mesh.updateMatrix();
      const size = (mesh.geometry as THREE.BoxGeometry).parameters;
      const round = mesh.geometry.type === 'CylinderGeometry' ? (mesh.geometry as THREE.CylinderGeometry).parameters : null;
      const g = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone();
      const own = { pos: g.getAttribute('position').clone(), nor: g.getAttribute('normal').clone(), uv: g.getAttribute('uv') };
      const [tone, leaf] = [g.getAttribute('color'), g.getAttribute('leaf')];
      if (!plant) mesh.geometry.dispose();
      g.applyMatrix4(mesh.matrix);
      const [pos, n] = [g.getAttribute('position'), g.getAttribute('position').count];
      const [c, uv, wear] = [new Float32Array(n * 3), new Float32Array(n * 2), new Float32Array(n * 4)];
      const chance = (part * 0.618034) % 1;
      const plain = [(PART.plain[0] + PART.plain[2]) / 2, (PART.plain[1] + PART.plain[3]) / 2];
      const [p, face, along, up, a, b] = [0, 0, 0, 0, 0, 0].map(() => new THREE.Vector3());
      for (let i = 0; i < n; i++) {
        if (plant) {
          // Its own light and dark, and its own picture. Bark keeps its color.
          const kind = leaf.getX(i);
          const bark = kind > 0.2 && kind < 0.8;
          c.set([tone.getX(i) * (bark ? 1 : color.r), tone.getY(i) * (bark ? 1 : color.g), tone.getZ(i) * (bark ? 1 : color.b)], i * 3);
          uv.set([own.uv.getX(i), own.uv.getY(i)], i * 2);
          wear.set([own.pos.getY(i), 0, surfaceId(kind > 0.8 ? 'leaf' : bark ? 'bark' : 'plain'), chance], i * 4);
          continue;
        }
        color.toArray(c, i * 3);
        uv.set(plain, i * 2);
        let [u, v] = [0, 0];
        if (surface === 'window' || surface === 'door') {
          const side = Math.abs(own.nor.getX(i)) > 0.5;
          u = (side ? own.pos.getZ(i) / size.depth : own.pos.getX(i) / size.width) + 0.5;
          v = own.pos.getY(i) / size.height + 0.5;
        } else if (surface === 'cloth') [u, v] = [own.uv.getX(i), own.uv.getY(i)];
        else if (round && round.radialSegments > 4 && Math.abs(own.nor.getY(i)) < 0.9) {
          u = own.uv.getX(i) * Math.PI * 2 * Math.max(round.radiusTop, round.radiusBottom);
          v = pos.getY(i);
        } else {
          // Along the face: level one way, and up the slope the other.
          if (i % 3 === 0) {
            const [p0, p1, p2] = [0, 1, 2].map((k) => new THREE.Vector3().fromBufferAttribute(pos, i + k));
            face.crossVectors(a.subVectors(p1, p0), b.subVectors(p2, p0)).normalize();
            along.set(face.z, 0, -face.x);
            if (along.lengthSq() < 0.001) along.set(1, 0, 0);
            up.crossVectors(face, along.normalize());
          }
          p.fromBufferAttribute(pos, i);
          u = p.dot(along);
          v = p.dot(up);
        }
        const k = surface === 'window' || surface === 'door' || surface === 'cloth' ? 1 : this.fine;
        wear.set([u * k, v * k, surfaceId(surface), chance], i * 4);
      }
      for (const name of Object.keys(g.attributes)) if (!['position', 'normal'].includes(name)) g.deleteAttribute(name);
      g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
      g.setAttribute('color', new THREE.BufferAttribute(c, 3));
      g.setAttribute('wear', new THREE.BufferAttribute(wear, 4));
      return g;
    });
    const out = mergeGeometries(geos);
    geos.forEach((g) => g.dispose());
    return out;
  }
  /** Box standing on height y. */
  box(w: number, h: number, d: number, color: string, x = 0, y = 0, z = 0, surface?: Surface) {
    return this.add(new THREE.BoxGeometry(w, h, d), color, x, y + h / 2, z, 0, surface);
  }
  /** A building's main walls: a box with `rows` floors of windows on the back and both ends. */
  walls(w: number, h: number, d: number, color: string, x = 0, y = 0, z = 0, rows = 2, trim = this.accent) {
    this.known.set(color, this.wall);
    this.box(w, h, d, color, x, y, z);
    // A stone footing, and a band under the eaves.
    if (y === 0) this.box(w + 0.014, 0.03, d + 0.014, '#8f897e', x, 0, z, 'stone');
    const fh = h / rows;
    const wh = fh * 0.5;
    const glass = '#ffe2a0';
    for (let r = 0; r < rows; r++) {
      const wy = y + fh * (r + 0.52);
      const n = Math.max(1, Math.round(w / 0.2));
      for (let i = 0; i < n; i++) {
        const wx = x + ((i + 0.5) / n - 0.5) * w;
        this.box(0.1, wh + 0.025, 0.02, trim, wx, wy - wh / 2 - 0.0125, z - d / 2);
        this.box(0.115, 0.012, 0.035, trim, wx, wy - wh / 2 - 0.016, z - d / 2);
        this.add(new THREE.BoxGeometry(0.076, wh, 0.02), glass, wx, wy, z - d / 2 - 0.004, 0.2, 'window');
      }
      const m = Math.max(1, Math.round(d / 0.2));
      for (const s of [-1, 1])
        for (let i = 0; i < m; i++) {
          const wz = z + ((i + 0.5) / m - 0.5) * d;
          this.box(0.02, wh + 0.025, 0.1, trim, x + (s * w) / 2, wy - wh / 2 - 0.0125, wz);
          this.box(0.035, 0.012, 0.115, trim, x + (s * w) / 2, wy - wh / 2 - 0.016, wz);
          this.add(new THREE.BoxGeometry(0.02, wh, 0.076), glass, x + s * (w / 2 + 0.004), wy, wz, 0.2, 'window');
        }
    }
  }
  /** `sides` is how many faces it has round. */
  cyl(r: number, h: number, color: string, x = 0, y = 0, z = 0, top = r, sides = r > 0.09 ? 24 : r > 0.03 ? 14 : 8) {
    return this.add(new THREE.CylinderGeometry(top, r, h, sides), color, x, y + h / 2, z);
  }
  cone(r: number, h: number, color: string, x = 0, y = 0, z = 0, sides?: number) {
    const m = this.cyl(r, h, color, x, y, z, 0, sides);
    if (r > 0.15) this.parts[this.parts.length - 1].surface = this.roof;
    return m;
  }
  ball(r: number, color: string, x: number, y: number, z: number, glow = 0) {
    return this.add(new THREE.SphereGeometry(r, r > 0.03 ? 14 : 9, r > 0.03 ? 10 : 7), color, x, y, z, glow);
  }
  ring(r: number, thick: number, color: string, x: number, y: number, z: number) {
    return this.add(new THREE.TorusGeometry(r, thick, 5, 18), color, x, y, z);
  }
  /** Pitched roof. `front` puts the triangular gable towards the viewer. */
  gable(w: number, h: number, d: number, color: string, x = 0, y = 0, z = 0, front = false) {
    const [span, run] = front ? [w, d] : [d, w];
    const s = new THREE.Shape([new THREE.Vector2(-span / 2, 0), new THREE.Vector2(span / 2, 0), new THREE.Vector2(0, h)]);
    const geo = new THREE.ExtrudeGeometry(s, { depth: run, bevelEnabled: false });
    geo.translate(0, 0, -run / 2);
    if (!front) geo.rotateY(Math.PI / 2);
    const surface = this.known.get(color) ?? (color === this.accent ? 'plain' : this.roof);
    if (surface === this.roof && span > 0.2) {
      // White boards along the slopes, a ridge cap, and gutters.
      const slope = Math.hypot(span / 2, h);
      const lean = Math.atan2(h, span / 2);
      for (const end of [-1, 1])
        for (const s2 of [-1, 1]) {
          const [across, out] = [(s2 * span) / 4, (end * run) / 2];
          const m = front ? this.box(slope, 0.018, 0.012, '#efeae0', x + across, y + h / 2 - 0.013, z + out) : this.box(0.012, 0.018, slope, '#efeae0', x + out, y + h / 2 - 0.013, z + across);
          if (front) m.rotation.z = -s2 * lean;
          else m.rotation.x = s2 * lean;
        }
      if (front) this.box(0.022, 0.014, run + 0.01, color, x, y + h - 0.008, z, 'plain');
      else this.box(run + 0.01, 0.014, 0.022, color, x, y + h - 0.008, z, 'plain');
      for (const s2 of [-1, 1]) {
        if (front) this.box(0.016, 0.014, run, '#d9d5cb', x + (s2 * span) / 2, y - 0.004, z);
        else this.box(run, 0.014, 0.016, '#d9d5cb', x, y - 0.004, z + (s2 * span) / 2);
      }
    }
    return this.add(geo, color, x, y, z, 0, surface);
  }
  /** Four-sided roof; `top` is how much of it stays flat (0 = a point). */
  hip(w: number, h: number, d: number, color: string, x = 0, y = 0, z = 0, top = 0) {
    const geo = new THREE.CylinderGeometry(top * Math.SQRT1_2, Math.SQRT1_2, h, 4, 1);
    geo.rotateY(Math.PI / 4);
    geo.scale(w, 1, d);
    const m = this.add(geo.toNonIndexed(), color, x, y + h / 2, z, 0, this.known.get(color) ?? this.roof);
    m.geometry.computeVertexNormals();
    this.box(w * 1.01, 0.016, d * 1.01, '#e6dfd0', x, y - 0.008, z);
    return m;
  }
  /** Window on a wall facing the viewer at z: a frame, a sill, and glass. */
  win(x: number, y: number, z: number, w = 0.07, h = 0.1, trim = '#ffffff', glass = '#ffe2a0') {
    this.box(w + 0.026, h + 0.026, 0.02, trim, x, y - 0.013, z);
    this.box(w + 0.042, 0.012, 0.036, trim, x, y - 0.018, z + 0.004);
    this.box(w + 0.036, 0.012, 0.03, trim, x, y + h + 0.008, z + 0.002);
    this.add(new THREE.BoxGeometry(w, h, 0.02), glass, x, y + h / 2, z + 0.004, 0.2, 'window');
  }
  wins(cols: number, rows: number, x: number, y: number, z: number, dx: number, dy: number, w?: number, h?: number, trim?: string, glass?: string) {
    for (let c = 0; c < cols; c++) for (let r = 0; r < rows; r++) this.win(x + (c - (cols - 1) / 2) * dx, y + r * dy, z, w, h, trim, glass);
  }
  door(x: number, z: number, w = 0.09, h = 0.16, y = 0, trim = '#ffffff') {
    this.box(w + 0.03, h + 0.018, 0.02, trim, x, y, z);
    this.box(w + 0.05, 0.014, 0.034, trim, x, y + h + 0.014, z + 0.004);
    this.box(w, h, 0.03, this.accent, x, y, z + 0.003, 'door');
  }
  /** A doorway with a round top. */
  arch(w: number, h: number, color: string, x: number, y: number, z: number) {
    this.box(w, h, 0.02, color, x, y, z);
    this.cyl(w / 2, 0.02, color, x, y + h - 0.01, z).rotation.x = Math.PI / 2;
  }
  flag(x: number, y: number, z: number, s = 0.16) {
    this.cyl(0.006, s * 1.5, '#e9e5da', x, y, z, 0.004);
    this.ball(0.011, '#d8b04a', x, y + s * 1.5, z);
    this.add(new THREE.PlaneGeometry(s, s * 0.6, 10, 3), this.accent, x + s / 2, y + s * 1.18, z, 0, 'cloth');
  }
  /** Cloth hanging from its top edge, or a pennant from its pole. */
  cloth(w: number, h: number, color: string, x: number, y: number, z: number) {
    return this.add(new THREE.PlaneGeometry(w, h, 4, 3), color, x, y + h / 2, z, 0, 'cloth');
  }
  awning(x: number, y: number, z: number, w = 0.14) {
    // Striped canvas with a scalloped edge.
    const n = Math.max(3, Math.round(w / 0.024) | 1);
    for (let i = 0; i < n; i++) {
      const [sx, color] = [x + ((i + 0.5) / n - 0.5) * w, i % 2 ? '#f4eee2' : this.accent];
      this.box(w / n, 0.01, 0.1, color, sx, y + 0.01, z + 0.045).rotation.x = 0.55;
      this.box(w / n, 0.02, 0.005, color, sx, y - 0.03, z + 0.088);
    }
  }
  chimney(w: number, h: number, d: number, color: string, x: number, y: number, z: number) {
    this.box(w, h, d, color, x, y, z);
    this.box(w + 0.018, 0.016, d + 0.018, '#b9b0a2', x, y + h, z);
    this.cyl(w * 0.24, 0.035, '#a65f42', x, y + h + 0.016, z, w * 0.2);
    this.vents.push(new THREE.Vector3(x, y + h + 0.06, z));
  }
  /** A rail on thin posts, along x. */
  rail(w: number, x: number, y: number, z: number, color = '#ffffff', h = 0.065) {
    this.box(w, 0.008, 0.01, color, x, y + h, z);
    this.box(w, 0.005, 0.006, color, x, y + 0.012, z);
    const n = Math.max(2, Math.round(w / 0.03));
    for (let i = 0; i <= n; i++) this.box(0.005, h, 0.005, color, x + (i / n - 0.5) * w, y, z);
  }
  /** Air conditioning on a roof. */
  unit(x: number, y: number, z: number) {
    this.box(0.09, 0.05, 0.07, '#b9bcbc', x, y, z, 'ribs');
    this.cyl(0.026, 0.008, '#4c5052', x, y + 0.05, z);
  }
  lantern(x: number, y: number, z: number) {
    this.box(0.012, 0.022, 0.014, '#2a2723', x, y, z);
    this.add(new THREE.BoxGeometry(0.009, 0.014, 0.012), '#ffd98a', x, y + 0.01, z + 0.005, 0.4, 'lamp');
  }
  lounger(x: number, y: number, z: number) {
    this.box(0.034, 0.01, 0.075, '#f4efe4', x, y + 0.014, z);
    this.box(0.034, 0.009, 0.042, this.accent, x, y + 0.026, z - 0.045).rotation.x = 0.7;
    for (const s of [-1, 1]) this.box(0.004, 0.014, 0.07, '#8a7a66', x + s * 0.013, y, z);
  }
  /** Something green, from the same nursery as the landscape. `s` is about its height. */
  plant(type: Plant['type'], x: number, z: number, s: number, color: string, y = 0) {
    const all = SHAPES[type];
    const pick = this.parts.length;
    const geo = (grown[`${type}${pick % all.length}`] ??= all[pick % all.length]());
    const mesh = this.add(geo, color, x, y, z);
    this.parts[this.parts.length - 1].plant = true;
    mesh.scale.setScalar(s);
    mesh.rotation.y = pick * 2.4;
    return mesh;
  }
  tree(x: number, z: number, s = 0.2, color = '#4f7a3a') {
    this.plant('leafy', x, z, s * 1.55, color);
  }
  pine(x: number, z: number, s = 0.4) {
    this.plant('pine', x, z, s, '#2d5a38');
  }
  palm(x: number, z: number, s = 0.5) {
    this.plant('palm', x, z, s * 1.1, '#4c8038');
  }
  hedge(w: number, x: number, z: number, h = 0.06) {
    const n = Math.max(2, Math.round(w / (h * 1.1)));
    for (let i = 0; i < n; i++) this.plant('bush', x + ((i + 0.5) / n - 0.5) * w, z, h * 1.75, '#466f38').scale.y *= 0.85;
  }
  pool(w: number, d: number, x: number, z: number) {
    this.box(w + 0.06, 0.02, d + 0.06, '#e9e1d0', x, 0, z, 'stone');
    this.box(w, 0.004, d, '#3fb6d6', x, 0.019, z, 'water');
    for (const s of [0, 0.022]) this.box(0.004, 0.045, 0.004, '#cfd6da', x + w / 2 - 0.03 - s, 0.02, z - d / 2);
  }
  /** Row of battlements along a wall top. */
  merlons(w: number, x: number, y: number, z: number, color: string, n: number) {
    for (let i = 0; i < n; i++) this.box((w / n) * 0.55, 0.05, 0.05, color, x + ((i + 0.5) / n - 0.5) * w, y, z);
  }
}
/** Plants already grown, by kind: they are copied into each model. */
const grown: Record<string, THREE.BufferGeometry> = {};

export { material };

type Builder = (k: Kit, step: number) => void;

/** Brown: a run-down edge of town. Mobile homes, then a tired brick walk-up. */
const brown: Builder = (k, step) => {
  const c = k.accent;
  k.paint({ '#77716a': 'ribs', '#5a4431': 'wood', '#8d9296': 'metal' });
  if (step === 0) {
    k.wall = 'ribs';
    const trailer = (x: number, z: number, wall: string) => {
      k.box(0.72, 0.05, 0.24, '#5b5147', x, 0, z);
      // Wheels under the skirt, a tow bar, a roof vent, and the gas bottles.
      for (const wx of [-0.08, 0.08]) k.cyl(0.045, 0.02, '#1d1c1c', x + wx, 0.035, z + 0.14).rotation.x = Math.PI / 2;
      k.box(0.12, 0.015, 0.03, '#3c3a38', x + 0.43, 0.06, z);
      k.box(0.09, 0.035, 0.09, '#9b968d', x + 0.2, 0.345, z);
      k.cyl(0.012, 0.06, '#5b5147', x - 0.24, 0.34, z);
      for (const wz of [-0.03, 0.03]) k.cyl(0.024, 0.09, '#d8d4c8', x + 0.42, 0.075, z + wz, 0.02);
      k.awning(x - 0.2, 0.285, z + 0.14, 0.2);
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
    // Washing on the line, an old tire, and a path of slabs.
    k.cyl(0.01, 0.34, '#5a4431', -0.86, 0, 0.1);
    k.cyl(0.01, 0.34, '#5a4431', -0.52, 0, 0.1);
    k.box(0.34, 0.004, 0.004, '#d9d5ca', -0.69, 0.32, 0.1);
    for (const [i, hue] of ['#c9d3da', '#a5553f', '#7c8fa3'].entries()) k.cloth(0.075, 0.12, hue, -0.82 + i * 0.1, 0.2, 0.1);
    k.add(new THREE.TorusGeometry(0.035, 0.014, 6, 12), '#232222', -0.42, 0.016, 0.33).rotation.x = Math.PI / 2;
    for (let i = 0; i < 3; i++) k.box(0.1, 0.008, 0.05, '#9d978b', -0.04 + i * 0.012, 0, 0.36 + i * 0.065);
    k.plant('bush', 0.62, -0.1, 0.12, '#77803f');
  } else {
    const wall = '#9a6f58';
    k.wall = 'brick';
    k.paint({ '#6f5a49': 'wood' });
    k.walls(0.92, 0.66, 0.4, wall, 0, 0, -0.12, 3, c);
    k.box(0.97, 0.05, 0.45, c, 0, 0.66, -0.12);
    k.wins(4, 2, 0, 0.28, 0.085, 0.22, 0.19, 0.09, 0.1, '#cabda8', '#e6cd8c');
    k.wins(2, 1, 0, 0.07, 0.085, 0.66, 0, 0.09, 0.1, '#cabda8', '#6d7476');
    k.door(0, 0.09, 0.13, 0.19, 0, '#cabda8');
    k.box(0.22, 0.03, 0.12, c, 0, 0.21, 0.13);
    // Fire escape and rooftop water tank.
    for (const y of [0.25, 0.44]) k.box(0.36, 0.018, 0.09, '#4a3527', 0.22, y, 0.13);
    k.box(0.02, 0.3, 0.02, '#4a3527', 0.39, 0.2, 0.17);
    // Ladders, railings and dentils under the cornice.
    for (const y of [0.268, 0.458]) {
      k.box(0.36, 0.006, 0.006, '#4a3527', 0.22, y + 0.055, 0.172);
      for (let i = 0; i < 8; i++) k.box(0.004, 0.055, 0.004, '#4a3527', 0.05 + i * 0.0485, y, 0.172);
    }
    for (const y of [0.05, 0.27]) for (const e of [0, 0.045]) k.box(0.006, 0.2, 0.006, '#4a3527', 0.08 + e, y, 0.165).rotation.x = -0.1;
    for (let i = 0; i < 9; i++) k.box(0.0457, 0.004, 0.005, '#4a3527', 0.1025, 0.07 + i * 0.044, 0.167);
    for (let i = 0; i < 16; i++) k.box(0.026, 0.028, 0.02, '#cabda8', -0.435 + i * 0.058, 0.63, 0.09);
    k.box(0.88, 0.02, 0.36, '#4b4744', 0, 0.705, -0.12);
    for (const [x, z] of [[0.24, -0.2], [0.05, -0.05]]) k.unit(x, 0.72, z);
    for (const x of [-0.33, -0.17]) k.box(0.012, 0.06, 0.012, '#3b2c22', x, 0.7, -0.09);
    k.cyl(0.1, 0.15, '#6f5a49', -0.25, 0.7, -0.15);
    for (const y of [0.74, 0.8]) k.cyl(0.103, 0.006, '#2f2723', -0.25, y, -0.15);
    k.cone(0.12, 0.08, '#4a3a2e', -0.25, 0.85, -0.15);
    k.box(0.16, 0.05, 0.12, '#5d6257', 0.5, 0, 0.32);
    k.tree(-0.55, 0.2, 0.2, '#75803f');
  }
};

/** Light blue: a New England fishing village. Weathered shingle, white trim, blue shutters. */
const lightBlue: Builder = (k, step) => {
  const c = k.accent;
  k.wall = 'siding';
  k.paint({ '#a4654f': 'brick', '#8a6a48': 'wood' });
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
    k.chimney(0.07, 0.2, 0.07, '#a4654f', x + w * 0.3, h + 0.08, z - 0.06);
    k.lantern(x + 0.08, 0.19, z + 0.185);
    for (const s of [-1, 1]) k.plant('bush', x + s * w * 0.32, z + 0.225, 0.075, s > 0 ? '#6c8d5e' : '#7d8fb0');
    for (let i = 0; i < 3; i++) k.box(0.09, 0.006, 0.045, '#bdb6a6', x, 0, z + 0.25 + i * 0.06);
  };
  if (step === 0) {
    cottage(-0.18, -0.12, 0.56, 0.28, '#aaa394', false);
    k.box(0.2, 0.2, 0.2, '#bdb5a5', 0.36, 0, -0.1);
    k.gable(0.25, 0.13, 0.26, c, 0.36, 0.2, -0.1, true);
    k.box(0.12, 0.15, 0.012, '#8a6a48', 0.36, 0, 0.002);
    k.ring(0.028, 0.009, '#e8e2d4', 0.36, 0.215, 0.034);
  } else if (step === 1) {
    cottage(0.08, -0.12, 0.62, 0.36, '#b5ad9c', true);
    k.box(0.5, 0.025, 0.14, c, 0.08, 0.24, 0.12).rotation.x = 0.12;
    k.box(0.48, 0.018, 0.14, '#8a6a48', 0.08, 0, 0.12);
    for (const x of [-0.055, 0.215]) k.rail(0.17, x, 0.018, 0.172);
    for (const x of [-0.14, 0.3]) k.box(0.025, 0.24, 0.025, '#ffffff', x, 0, 0.17);
    k.tree(-0.5, -0.1, 0.32, '#5f9560');
  } else {
    cottage(0.18, -0.14, 0.72, 0.5, '#c3bbaa', false);
    k.box(0.72, 0.025, 0.15, c, 0.18, 0.27, 0.11).rotation.x = 0.12;
    k.box(0.7, 0.018, 0.15, '#8a6a48', 0.18, 0, 0.11);
    for (const x of [-0.05, 0.41]) k.rail(0.17, x, 0.018, 0.172);
    // Dormers in the roof.
    for (const x of [0.02, 0.32]) {
      k.box(0.12, 0.1, 0.12, '#c3bbaa', x, 0.55, 0.0);
      k.gable(0.15, 0.06, 0.16, '#6d747c', x, 0.65, 0.0, true);
      k.win(x, 0.565, 0.062, 0.06, 0.07);
    }
    for (const x of [-0.14, 0.04, 0.32, 0.5]) k.box(0.025, 0.27, 0.025, '#ffffff', x, 0, 0.17);
    // Striped lighthouse.
    for (let i = 0; i < 5; i++) k.cyl(0.13 - i * 0.012, 0.14, i % 2 ? c : '#ffffff', -0.42, i * 0.14, -0.1, 0.118 - i * 0.012);
    k.cyl(0.1, 0.02, '#46515c', -0.42, 0.7, -0.1);
    for (let i = 0; i < 12; i++) k.box(0.004, 0.035, 0.004, '#46515c', -0.42 + Math.cos(i * 0.5236) * 0.093, 0.72, -0.1 + Math.sin(i * 0.5236) * 0.093);
    k.ring(0.093, 0.003, '#46515c', -0.42, 0.757, -0.1).rotation.x = Math.PI / 2;
    for (const y of [0.2, 0.44]) k.win(-0.42, y, 0.016, 0.035, 0.06);
    k.door(-0.42, 0.028, 0.07, 0.13);
    k.add(new THREE.CylinderGeometry(0.055, 0.055, 0.1, 14), '#ffe07a', -0.42, 0.77, -0.1, 1, 'lamp');
    for (let i = 0; i < 6; i++) k.box(0.005, 0.1, 0.005, '#46515c', -0.42 + Math.cos(i * 1.047) * 0.058, 0.72, -0.1 + Math.sin(i * 1.047) * 0.058);
    k.ball(0.014, '#46515c', -0.42, 0.915, -0.1);
    k.cone(0.085, 0.09, '#46515c', -0.42, 0.82, -0.1);
  }
  // Picket fence, open at the gate.
  for (let i = 0; i < 23; i++) {
    const x = -0.6 + i * 0.0545;
    if (Math.abs(x) < 0.08) continue;
    k.box(0.026, 0.08, 0.008, '#ffffff', x, 0, 0.34);
    k.cone(0.0185, 0.018, '#ffffff', x, 0.08, 0.34, 4).rotation.y = Math.PI / 4;
  }
  for (const s of [-1, 1]) for (const y of [0.025, 0.058]) k.box(0.52, 0.01, 0.006, '#ffffff', s * 0.345, y, 0.333);
  // Rowing boat pulled up on the sand.
  if (step < 2) {
    const bx = step ? -0.42 : 0.38;
    k.box(0.24, 0.05, 0.1, c, bx, 0.02, 0.22);
    k.box(0.2, 0.012, 0.07, '#8a6a48', bx, 0.066, 0.22);
    for (const e of [-1, 1]) k.box(0.075, 0.05, 0.075, c, bx + e * 0.12, 0.022, 0.22).rotation.y = Math.PI / 4;
    for (const o of [-0.05, 0.05]) k.box(0.02, 0.008, 0.09, '#d9b98a', bx + o, 0.072, 0.22);
    // Lobster pots and floats.
    const px = bx > 0 ? 0.62 : -0.66;
    for (const [y, z] of [[0, 0.1], [0, 0.18], [0.05, 0.14]]) k.box(0.08, 0.045, 0.055, '#8a6a48', px, y, z);
    for (const [i, hue] of ['#d8453a', '#ffffff', c].entries()) k.ball(0.018, hue, px + 0.06, 0.018, 0.09 + i * 0.045);
  }
};

/** Pink: Miami Beach art deco. White curves, pink bands, neon fins and palms. */
const pink: Builder = (k, step) => {
  const c = k.accent;
  const floors = 2 + step;
  const fh = 0.19;
  const h = floors * fh;
  const w = 0.95 + step * 0.12;
  k.wall = 'stucco';
  k.paint({ '#a9eadc': 'stucco', '#ffffff': 'stucco' });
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
  k.unit(-w * 0.3, h + 0.022, -0.2);
  for (let i = 0; i < 3; i++) k.lounger(-w * 0.12 - i * 0.07, h + 0.022, -0.1);
  // Thin sun shades over each floor, and rails round the roof.
  for (let i = 0; i < floors; i++) for (const s of [-1, 1]) k.box(w * 0.36, 0.008, 0.05, '#fdf4ea', s * (0.17 + w * 0.13), 0.143 + i * fh, 0.085);
  k.rail(w, 0, h + 0.02, 0.055, '#fdf4ea');
  for (const s of [-1, 1])
    for (let i = 0; i < floors; i++) {
      k.wins(2, 1, s * (0.17 + w * 0.13), 0.045 + i * fh, 0.065, 0.15, 0, 0.1, 0.085, '#8fe0d0', '#c7f3ff');
      k.win(s * (w / 2 + 0.03), 0.045 + i * fh, 0.055, 0.12, 0.085, '#8fe0d0', '#c7f3ff');
    }
  // Stepped center with a neon fin.
  k.box(0.26, h + 0.1, 0.1, '#ffffff', 0, 0, 0.06);
  k.box(0.17, h + 0.17, 0.12, '#a9eadc', 0, 0, 0.07);
  k.add(new THREE.BoxGeometry(0.06, h + 0.12, 0.05), c, 0, (h + 0.12) / 2 + 0.14, 0.14, 0.7, 'lamp');
  // Speed lines either side of the fin.
  for (const s of [-1, 1]) for (let i = 0; i < 3; i++) k.box(0.008, h * 0.7, 0.01, '#ffffff', s * (0.045 + i * 0.017), 0.24, 0.132);
  k.door(0, 0.135, 0.12, 0.13);
  k.box(0.36, 0.03, 0.16, c, 0, 0.16, 0.17);
  for (const s of [-1, 1]) k.cyl(0.008, 0.16, '#fdf4ea', s * 0.15, 0, 0.235);
  k.box(0.2, 0.006, 0.2, '#d9c9b8', 0, 0, 0.26);
  for (const s of [-1, 1]) for (let i = 0; i < 3; i++) k.plant('bush', s * (0.2 + i * 0.1), 0.12, 0.07, i % 2 ? '#c2477f' : '#5d9147');
  if (step > 0) for (const s of [-1, 1]) k.flag((s * w) / 2, h, -0.14, 0.13);
  k.palm(-0.74, 0.22, 0.46);
  k.palm(0.78, 0.2, 0.5 + step * 0.04);
  if (step > 0) k.palm(-0.92, 0.08, 0.6);
  if (step === 2) k.pool(0.4, 0.13, 0.55, 0.32);
  for (const x of step === 2 ? [-0.62, -0.4] : [-0.5]) {
    k.cyl(0.008, 0.14, '#ffffff', x, 0, 0.3);
    k.cone(0.09, 0.06, c, x, 0.12, 0.3, 8);
    k.lounger(x + 0.07, 0, 0.33);
  }
};

const TERRACOTTA = '#b4532f';

/** Orange: Santa Fe adobe growing into a Spanish mission villa with terracotta roofs. */
const orange: Builder = (k, step) => {
  const c = k.accent;
  const wall = '#f3e2c2';
  k.wall = 'stucco';
  k.roof = 'tile';
  k.paint({ '#e2c08d': 'stucco', '#d8b384': 'stucco', '#7a4b2b': 'wood', '#6b3f22': 'wood', '#fbeed2': 'stucco', '#f5e2bf': 'stucco' });
  const arch = (x: number, z: number, w = 0.1, h = 0.15) => {
    k.box(w, h, 0.02, '#6b3f22', x, 0, z);
    const top = k.cyl(w / 2, 0.02, '#6b3f22', x, h - 0.01, z);
    top.rotation.x = Math.PI / 2;
  };
  const cactus = (x: number, z: number, s = 0.3) => k.plant('cactus', x, z, s * 1.15, '#5b7f4d');
  /** A clay pot with something growing in it. */
  const pot = (x: number, z: number, color: string) => {
    k.cyl(0.024, 0.045, TERRACOTTA, x, 0, z, 0.034);
    k.plant('bush', x, z, 0.075, color, 0.04);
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
    for (let i = 0; i < 4; i++) k.cyl(0.014, 0.07, '#7a4b2b', -0.38 + i * 0.12, 0.49, 0.02).rotation.x = Math.PI / 2;
    // A ladder to the roof, a brushwood porch and strings of red peppers.
    for (const e of [0, 0.06]) k.box(0.01, 0.4, 0.01, '#7a4b2b', 0.24 + e, 0, 0.17).rotation.x = -0.22;
    for (let i = 0; i < 7; i++) k.box(0.07, 0.007, 0.007, '#7a4b2b', 0.27, 0.05 + i * 0.05, 0.2 - i * 0.011);
    for (const x of [-0.2, 0]) k.box(0.012, 0.055, 0.012, '#a8321f', x, 0.13, 0.112);
    pot(-0.21, 0.15, '#7d9150');
    pot(0.02, 0.15, '#a85a48');
    k.wins(2, 1, -0.1, 0.09, 0.095, 0.5, 0, 0.09, 0.08, c);
    k.wins(2, 1, -0.2, 0.38, 0.015, 0.24, 0, 0.08, 0.08, c);
    k.win(0.54, 0.08, 0.125, 0.1, 0.08, c);
  } else {
    k.walls(1.1, 0.34, 0.34, wall, 0, 0, -0.18, 1);
    k.hip(1.2, 0.17, 0.46, TERRACOTTA, 0, 0.34, -0.18, 0.45);
    for (let i = 0; i < 5; i++) arch(-0.36 + i * 0.18, 0.0);
    for (let i = 0; i < 6; i++) {
      k.box(0.032, 0.17, 0.032, wall, -0.45 + i * 0.18, 0, 0.09);
      k.box(0.044, 0.014, 0.044, '#e2c08d', -0.45 + i * 0.18, 0.17, 0.09);
    }
    k.box(1.0, 0.01, 0.2, '#c98f63', 0, 0, 0.05);
    for (const [x, hue] of [[-0.27, '#7d9150'], [0.27, '#b0506a']] as const) pot(x, 0.15, hue);
    k.box(1.0, 0.03, 0.14, c, 0, 0.22, 0.04).rotation.x = 0.3;
    for (const s of step === 1 ? [1] : [-1, 1]) {
      k.walls(0.36, 0.46, 0.4, '#f5e2bf', s * 0.62, 0, -0.08, 2);
      k.hip(0.46, 0.17, 0.5, TERRACOTTA, s * 0.62, 0.46, -0.08);
      k.win(s * 0.62, 0.28, 0.125, 0.1, 0.1, c);
      k.box(0.18, 0.03, 0.06, '#7a4b2b', s * 0.62, 0.235, 0.15);
      k.door(s * 0.62, 0.125, 0.1, 0.16, 0, '#8a5630');
      k.rail(0.17, s * 0.62, 0.265, 0.175, '#3a2c22');
      k.lantern(s * 0.62 + 0.08, 0.17, 0.13);
    }
    if (step === 2) {
      // Bell tower and a courtyard fountain.
      k.box(0.26, 0.68, 0.26, '#fbeed2', 0, 0, -0.26);
      k.box(0.3, 0.03, 0.3, c, 0, 0.66, -0.26);
      k.box(0.1, 0.12, 0.02, '#6b3f22', 0, 0.52, -0.125);
      k.ball(0.04, '#e8b84a', 0, 0.58, -0.11, 0.3);
      k.hip(0.34, 0.15, 0.34, TERRACOTTA, 0, 0.69, -0.26);
      k.cyl(0.14, 0.05, '#f5e2bf', 0, 0, 0.28);
      k.add(new THREE.CylinderGeometry(0.115, 0.115, 0.02, 20), '#4cc6e0', 0, 0.055, 0.28, 0, 'water');
      k.cyl(0.05, 0.012, '#f5e2bf', 0, 0.13, 0.28);
      k.arch(0.13, 0.05, '#6b3f22', 0, 0.5, -0.127);
      k.cyl(0.025, 0.13, '#f5e2bf', 0, 0.03, 0.28);
    } else {
      k.win(-0.36, 0.2, 0.0, 0.1, 0.08, c);
      k.flag(0.62, 0.6, -0.08, 0.13);
    }
  }
  cactus(-0.78, 0.24, 0.34 + step * 0.04);
  if (step === 0) cactus(0.8, 0.22, 0.26);
  else for (const x of [0.88, 0.99]) k.plant('cypress', x, 0.02, 0.5, '#3f6240');
};

/** Red: Boston brick row houses. Bay fronts, slate roofs, red doors, steps and awnings. */
const red: Builder = (k, step) => {
  const c = k.accent;
  const bricks = ['#8c5a49', '#a06a54', '#7a5046'];
  const n = step === 2 ? 2 : 3;
  k.wall = 'brick';
  k.paint({ '#6d4438': 'brick', '#a06a54': 'brick', '#cfc7ba': 'stucco' });
  const w = 1.14 / n;
  const h = 0.52 + step * 0.05;
  for (let i = 0; i < n; i++) {
    const x = (i - (n - 1) / 2) * w;
    const wall = bricks[(i + step) % 3];
    k.walls(w - 0.012, h, 0.4, wall, x, 0, -0.16, 3, c);
    k.box(w, 0.035, 0.44, '#f1e9da', x, h, -0.16);
    k.hip(w - 0.02, 0.13, 0.4, '#4b515c', x, h + 0.035, -0.16, 0.72);
    k.chimney(0.07, 0.14, 0.08, '#6d4438', x + w * 0.36, h + 0.1, -0.2);
    // Brackets under the cornice, and a dormer in the slate.
    for (let j = 0; j < 7; j++) k.box(0.014, 0.026, 0.02, '#f1e9da', x + ((j + 0.5) / 7 - 0.5) * w * 0.96, h - 0.024, 0.048);
    k.box(0.09, 0.08, 0.1, '#f1e9da', x - w * 0.1, h + 0.045, -0.02);
    k.gable(0.115, 0.04, 0.12, '#4b515c', x - w * 0.1, h + 0.125, -0.02, true);
    k.win(x - w * 0.1, h + 0.06, 0.032, 0.045, 0.05, '#f1e9da');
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
    for (const e of [-1, 1]) {
      k.box(0.005, 0.07, 0.005, '#22262c', doorX + e * 0.066, 0.045, 0.15);
      k.box(0.005, 0.07, 0.005, '#22262c', doorX + e * 0.066, 0.02, 0.21);
      k.box(0.005, 0.005, 0.08, '#22262c', doorX + e * 0.066, 0.1, 0.18).rotation.x = 0.36;
    }
    k.lantern(doorX + 0.075, 0.15, 0.052);
    if (step) k.awning(doorX, 0.25, 0.05, 0.15);
    k.box(0.09, 0.03, 0.05, c, bayX, 0.21, 0.05 + w * 0.23); // flower box
    k.plant('bush', bayX - 0.02, 0.055 + w * 0.23, 0.05, '#b8485a', 0.225);
    k.plant('bush', bayX + 0.022, 0.055 + w * 0.23, 0.045, '#5f8a48', 0.225);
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
  k.add(new THREE.SphereGeometry(0.026, 9, 7), '#ffe9a8', -0.6, 0.28, 0.3, 0.5, 'lamp');
  k.cone(0.034, 0.02, '#22262c', -0.6, 0.298, 0.3);
  k.cyl(0.02, 0.02, '#22262c', -0.6, 0, 0.3);
  k.box(1.3, 0.008, 0.2, '#8d6a58', 0, 0, 0.17);
  if (step) k.tree(0.62, 0.3, 0.2, '#6d9a4c');
};

/** Yellow: San Francisco Victorians. Steep gables, bay windows, turrets, fancy yellow trim. */
const yellow: Builder = (k, step) => {
  const c = k.accent;
  k.wall = 'siding';
  const house = (x: number, z: number, w: number, h: number, wall: string, roof = '#5d5a78') => {
    // Fish-scale shingles in the gable, a sunburst at its peak, brackets, and a finial.
    for (let i = -2; i <= 2; i++) k.box(0.008, 0.055, 0.012, k.accent, x + i * 0.018, h + 0.17, z + 0.243).rotation.z = -i * 0.42;
    k.cyl(0.008, 0.08, k.accent, x, h + 0.29, z + 0.2, 0.002);
    for (let i = 0; i < 9; i++) k.box(0.014, 0.03, 0.022, '#ffffff', x + ((i + 0.5) / 9 - 0.5) * w, h - 0.042, z + 0.21);
    for (const e of [-1, 1]) k.box(0.022, h, 0.02, '#ffffff', x + (e * w) / 2, 0, z + 0.198);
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
    k.box(0.15, 0.014, 0.1, c, x - w * 0.25, 0.235, z + 0.25);
    for (const e of [-1, 1]) k.cyl(0.008, 0.2, '#ffffff', x - w * 0.25 + e * 0.062, 0.035, z + 0.29);
    k.win(x - w * 0.25, 0.33, z + 0.205, 0.06, 0.11, c);
    k.box(0.13, 0.04, 0.12, '#e8e2d6', x - w * 0.25, 0, z + 0.26);
    k.box(0.13, 0.02, 0.06, '#e8e2d6', x - w * 0.25, 0, z + 0.35);
    for (const [i, hue] of ['#b9577e', '#6f8f4c', '#d2a63f'].entries()) k.plant('bush', bx - 0.07 + i * 0.07, z + 0.32, 0.065, hue);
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
    k.paint({ '#a9b7df': 'siding' });
    k.cyl(0.19, 0.68, '#a9b7df', -0.36, 0, -0.04);
    for (const y of [0.24, 0.45, 0.66]) k.cyl(0.205, 0.035, c, -0.36, y, -0.04);
    k.cone(0.24, 0.32, '#5d5a78', -0.36, 0.69, -0.04);
    k.ball(0.035, c, -0.36, 1.01, -0.04);
    k.rail(0.36, -0.26, 0, 0.262);
    k.rail(0.36, 0.3, 0, 0.262);
    for (let i = 0; i < 6; i++) for (const e of [-1, 1]) k.box(0.032, 0.008, 0.012, '#ffffff', -0.42 + i * 0.184 + e * 0.016, 0.205, 0.26).rotation.z = -e * 0.8;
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
  k.wall = 'stucco';
  k.paint({ [timber]: 'wood', '#b9b2a4': 'stone', '#4a524f': 'ribs' });
  k.box(1.9, 0.006, 0.5, '#7fa055', 0, 0, 0.22, 'lawn');
  for (let i = 0; i < 4; i++) k.box(0.1, 0.01, 0.055, '#d8d3c6', -0.24 - (step === 2 ? 0.08 : 0), 0, 0.12 + i * 0.075);
  /** A room with a glass front between two solid ends, under a thin overhanging roof. */
  const room = (w: number, h: number, d: number, x: number, y: number, z: number, wall = white) => {
    k.walls(w, h, d, wall, x, y, z, 1, frame);
    k.add(new THREE.BoxGeometry(w * 0.8, h * 0.8, 0.02), '#ffe0a3', x, y + h * 0.5, z + d / 2 + 0.004, 0.2, 'glass');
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
  const lounger = (x: number, z: number) => k.lounger(x, 0.006, z);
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
    k.plant('bush', -0.26, -0.2, 0.110, '#4f8a45', 0.305);
    k.plant('bush', -0.1, -0.14, 0.088, '#6d9a4c', 0.295);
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
    k.plant('bush', -0.46, -0.2, 0.121, '#4f8a45', 0.305);
    k.plant('bush', -0.32, -0.12, 0.099, '#6d9a4c', 0.300);
    k.add(new THREE.BoxGeometry(0.22, 0.06, 0.01), '#bfe9ff', 0.5, 0.63, 0.1, 0, 'glass'); // glass balustrade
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
  k.paint({ [gold]: 'metal' });
  k.box(1.7, 0.006, 0.62, '#b9b4aa', 0, 0, 0.12, 'stone');
  /** One tier of a tower: glass on all four sides, floor bands and upright fins. */
  const tier = (w: number, h: number, d: number, x: number, y: number, z: number, glass: string, fin = pale) => {
    k.box(w, h, d, glass, x, y, z, 'curtain');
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
        k.add(new THREE.BoxGeometry((w / n) * 0.72, (h / floors) * 0.6, 0.012), '#ffe2a0', x + ((i + 0.5) / n - 0.5) * w, y + ((f + 0.5) / floors) * h, z + s * (d / 2 + 0.002), 0.1, 'glass');
      }
    // Gold parapet around a blue roof, so the tower still reads as blue from above.
    k.box(w + 0.05, 0.03, d + 0.05, gold, x, y + h, z);
    k.box(w - 0.01, 0.03, d - 0.01, glass === c ? pane : c, x, y + h + 0.004, z);
  };
  const lobby = (w: number, d: number, x: number, z: number) => {
    k.box(w, 0.17, d, pale, x, 0, z);
    for (const s of [-1, 1]) k.add(new THREE.BoxGeometry(w * 0.86, 0.11, 0.02), '#ffe2a0', x, 0.075, z + (s * d) / 2, 0.3, 'glass');
    const n = Math.round(w / 0.09);
    for (let i = 0; i <= n; i++) k.box(0.012, 0.17, 0.02, '#d9dde4', x + (i / n - 0.5) * w, 0, z + d / 2 + 0.006);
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
    k.add(new THREE.BoxGeometry(0.3, 0.045, 0.17), '#ffe2a0', 0, 0.82, -0.1, 0.1, 'glass');
    k.add(new THREE.BoxGeometry(0.24, 0.02, 0.2), '#37c3e6', -0.3, 1.2, -0.1, 0, 'water'); // rooftop pool
    k.box(0.24, 0.1, 0.22, pale, 0.3, 1.48, -0.1);
    k.flag(0.3, 1.58, -0.1, 0.16);
    k.unit(0.24, 1.48, 0.03);
    for (const x of [-0.42, -0.18]) k.lounger(x, 1.185, 0.02);
    awnings(0, 0.15);
  } else {
    // The tallest building on the board: three setbacks, a sky garden and a gold spire.
    lobby(1.2, 0.56, 0, -0.06);
    for (const s of [-1, 1]) {
      tier(0.24, 0.5, 0.36, s * 0.46, 0.2, -0.08, pane);
      k.box(0.2, 0.02, 0.3, '#4f9a58', s * 0.46, 0.73, -0.08);
      k.plant('bush', s * 0.46, -0.02, 0.12, '#3f8a4c', 0.735);
      k.plant('bush', s * 0.44, -0.16, 0.088, '#6d9a4c', 0.725);
    }
    tier(0.56, 0.85, 0.46, 0, 0.2, -0.08, c);
    tier(0.42, 0.55, 0.34, 0, 1.08, -0.08, pane);
    tier(0.28, 0.32, 0.22, 0, 1.66, -0.08, c);
    k.hip(0.28, 0.14, 0.22, gold, 0, 2.01, -0.08, 0.3);
    k.cyl(0.016, 0.34, gold, 0, 2.13, -0.08, 0.004);
    k.add(new THREE.SphereGeometry(0.012, 8, 6), '#ff5a4a', 0, 2.475, -0.08, 0.6, 'lamp');
    // Gold eagles' perches at the setbacks.
    for (const [y, x, z] of [[1.08, 0.27, 0.13], [1.66, 0.2, 0.07]]) for (const s of [-1, 1]) k.cone(0.018, 0.09, gold, s * x, y, z, 6);
    awnings(0, 0.22);
    for (const s of [-1, 1]) k.flag(s * 0.3, 0.2, 0.18, 0.13);
  }
  for (const s of [-1, 1]) {
    for (const x of [0.36, 0.54]) {
      k.box(0.07, 0.035, 0.07, '#d9dde4', s * x, 0, 0.32);
      k.plant('cypress', s * x, 0.32, 0.22, '#3b6a41', 0.03);
    }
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

/** Walls are a little darker towards the ground, where less light reaches them. */
function ground(geo: THREE.BufferGeometry) {
  const [pos, nor, col, wear] = ['position', 'normal', 'color', 'wear'].map((n) => geo.getAttribute(n));
  const shy = [surfaceId('leaf'), surfaceId('lamp'), surfaceId('window')];
  for (let i = 0; i < pos.count; i++) {
    if (shy.includes(wear.getZ(i)) || nor.getY(i) > 0.5) continue;
    const k = 0.72 + 0.28 * Math.min(1, pos.getY(i) / 0.22);
    col.setXYZ(i, col.getX(i) * k, col.getY(i) * k, col.getZ(i) * k);
  }
}

function finish(geo: THREE.BufferGeometry) {
  const mesh = new THREE.Mesh(geo, material);
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
}

/** A strip of trees for Event and Location spaces, so the neighborhoods join up all the way round. */
export function parkModel(): THREE.Mesh {
  const kit = new Kit('#ffffff');
  for (const [x, z, s] of [[-0.72, 0, 0.42], [-0.3, 0.05, 0.3], [0.34, -0.02, 0.44], [0.76, 0.04, 0.32]]) kit.tree(x, z, s, s > 0.4 ? '#4b7336' : '#6b8a3d');
  kit.hedge(1.9, 0, 0.16, 0.08);
  return finish(kit.merge());
}

/** One property's neighborhood, standing on y = 0, centered on its lot, with its front towards +z. */
export function hoodModel(deed: number): THREE.Mesh {
  const { color, price } = DEED_BY_ID[deed];
  const kit = new Kit(COLOR_HEX[color]);
  BUILDERS[color](kit, SET_MEMBERS[color].indexOf(deed));
  const geo = kit.merge();
  ground(geo);
  geo.computeBoundingBox();
  const b = geo.boundingBox!;
  const [w, h, d] = [b.max.x - b.min.x, b.max.y, b.max.z - b.min.z];
  const sx = Math.min(LOT.w / w, (LOT.d / d) * 1.25);
  const sz = Math.min(LOT.d / d, sx * 1.4);
  // Halfway between the model's natural height and one set by the price, so nothing looks squashed.
  const rich = (price - 60) / (400 - 60);
  geo.translate(-(b.min.x + b.max.x) / 2, 0, -(b.min.z + b.max.z) / 2);
  const target = HEIGHT[0] + (HEIGHT[1] - HEIGHT[0]) * rich * (color === 'darkBlue' ? TOWERS : 1);
  const sy = Math.sqrt(target * h * sx * 1.25) / h;
  geo.scale(sx, sy, sz);
  geo.setAttribute('home', new THREE.BufferAttribute(new Float32Array(geo.getAttribute('position').count).fill(deed), 1));
  const mesh = finish(geo);
  mesh.userData.deed = deed;
  mesh.userData.vents = kit.vents.map((v) => v.add(new THREE.Vector3(-(b.min.x + b.max.x) / 2, 0, -(b.min.z + b.max.z) / 2)).multiply(new THREE.Vector3(sx, sy, sz)));
  return mesh;
}
