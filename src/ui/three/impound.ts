import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { BAYS, LOT_SHIFT, LOT_WIDTH } from '../jailSpots';
import { Kit, material } from './hoods';

/**
 * The police impound on the Jail corner: a fenced lot, open to the sky so that every piece inside can be
 * seen. Each piece has a painted bay and a wheel clamp of its own. It stands there only while someone is
 * locked up. One unit is the lot's width, and +z is towards the viewer.
 */

/** Height of the ground that the pieces stand on. */
const FLOOR = 0.026;
const RISE = 0.45;
const CLAMP = 0.22;
/** Share of the square it takes at street level, tucked into the inner corner, clear of the road. */
const STREET_WIDTH = 0.42;

const lamp = (color: string, opacity: number) =>
  // Adds light without covering the page under the canvas.
  new THREE.MeshBasicMaterial({
    color,
    transparent: true,
    opacity,
    depthWrite: false,
    toneMapped: false,
    blending: THREE.CustomBlending,
    blendSrc: THREE.SrcAlphaFactor,
    blendDst: THREE.OneFactor,
    blendSrcAlpha: THREE.ZeroFactor,
    blendDstAlpha: THREE.OneFactor,
  });

/** One link of the fence, to repeat. */
function wireTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 32;
  const x = c.getContext('2d')!;
  x.strokeStyle = '#dfe7ee';
  x.lineWidth = 3;
  x.beginPath();
  x.moveTo(0, 16);
  x.lineTo(16, 0);
  x.lineTo(32, 16);
  x.lineTo(16, 32);
  x.closePath();
  x.stroke();
  return new THREE.CanvasTexture(c);
}

/** A piece in the lot: where it is and how big, in the scene's units. */
export interface Inmate {
  id: number;
  x: number;
  z: number;
  size: number;
  /** Still on its way: no clamp yet. */
  moving: boolean;
}

export class Impound {
  readonly root = new THREE.Group();
  private up = 0;
  private open = false;
  private bays: THREE.Group[] = [];
  private lights: { bulb: THREE.MeshBasicMaterial; pool: THREE.MeshBasicMaterial; color: THREE.Color }[] = [];
  private clamps = new Map<number, { g: THREE.Group; on: number }>();
  private clampModel: THREE.Group;
  private building: THREE.Mesh;
  private own = new Map<THREE.Material, { opacity: number; clear: boolean }>();
  private still = false;
  private square = { x: 0, z: 0, size: 1 };

  constructor(glow: THREE.Texture) {
    this.building = this.build();
    this.addLights(glow);
    this.paintBays();
    this.clampModel = this.makeClamp();
    this.root.traverse((o) => {
      const m = (o as THREE.Mesh).material as THREE.Material | undefined;
      if (m && m !== material) this.own.set(m, { opacity: m.opacity, clear: m.transparent });
    });
  }

  private build() {
    const g = this.root;
    const lot = new THREE.Mesh(new RoundedBoxGeometry(1, 0.02, 1, 4, 0.009), new THREE.MeshStandardMaterial({ color: '#3a3f48', roughness: 0.9 }));
    lot.position.y = 0.01;
    lot.receiveShadow = true;
    g.add(lot);
    const k = new Kit('#1f5fd0');
    k.paint({ '#c9d3dc': 'metal' });
    // Fence: posts and rails, with wire between.
    const link = wireTexture();
    const h = 0.17;
    const wire = (w: number, x: number, z: number, turn: number) => {
      const t = link.clone();
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.repeat.set(w * 26, h * 26);
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: t, transparent: true, opacity: 0.75, side: THREE.DoubleSide, depthWrite: false }));
      m.position.set(x, 0.02 + h / 2, z);
      m.rotation.y = turn;
      g.add(m);
    };
    const e = 0.485;
    wire(2 * e, 0, -e, 0);
    wire(2 * e, -e, 0, Math.PI / 2);
    wire(2 * e, e, 0, Math.PI / 2);
    wire(0.5, -0.235, e, 0);
    for (let i = 0; i <= 4; i++) {
      const p = -e + (i / 4) * 2 * e;
      for (const s of [-1, 1]) {
        k.cyl(0.014, h + 0.03, '#c9d3dc', p, 0.02, s * e);
        k.cyl(0.014, h + 0.03, '#c9d3dc', s * e, 0.02, p);
      }
    }
    k.box(2 * e, 0.014, 0.014, '#c9d3dc', 0, h + 0.02, -e);
    for (const s of [-1, 1]) k.box(0.014, 0.014, 2 * e, '#c9d3dc', s * e, h + 0.02, 0);
    k.box(0.48, 0.014, 0.014, '#c9d3dc', -0.24, h + 0.02, e);
    // The barrier across the way out.
    k.box(0.05, 0.1, 0.05, '#f5c518', 0.03, 0.02, e);
    for (let i = 0; i < 8; i++) k.box(0.055, 0.026, 0.026, i % 2 ? '#e03131' : '#ffffff', 0.06 + i * 0.055, 0.095, e);
    // The booth, blue with a pale roof.
    k.box(0.17, 0.17, 0.15, '#1f5fd0', -0.37, 0.02, -0.375);
    k.box(0.175, 0.06, 0.155, '#bfe3ff', -0.37, 0.1, -0.375);
    k.box(0.21, 0.025, 0.19, '#f2f5f8', -0.37, 0.19, -0.375);
    k.box(0.12, 0.012, 0.035, '#1f5fd0', -0.37, 0.215, -0.375);
    const body = (w: number, hh: number, d: number, col: string, x: number, y: number, z: number, r = 0.02) => k.add(new RoundedBoxGeometry(w, hh, d, 3, r), col, x, y, z);
    // The tow truck, side on: yellow cab, flat bed, a boom and hook.
    const [tx, tz] = [-0.06, -0.36];
    body(0.13, 0.1, 0.14, '#f5b301', tx - 0.085, 0.095, tz);
    body(0.05, 0.05, 0.125, '#27405c', tx - 0.105, 0.135, tz);
    body(0.06, 0.06, 0.13, '#f5b301', tx - 0.16, 0.075, tz);
    k.box(0.19, 0.035, 0.135, '#4a5160', tx + 0.075, 0.055, tz);
    for (const s of [-1, 1]) k.box(0.19, 0.03, 0.014, '#f5b301', tx + 0.075, 0.085, tz + s * 0.062);
    const boom = k.box(0.2, 0.022, 0.03, '#e9edf2', tx + 0.09, 0.12, tz);
    boom.rotation.z = 0.3;
    k.cyl(0.005, 0.09, '#20242e', tx + 0.185, 0.06, tz);
    for (const wx of [-0.12, 0.03, 0.12]) for (const s of [-1, 1]) k.cyl(0.032, 0.02, '#101216', tx + wx, 0.04, tz + s * 0.066).rotation.x = Math.PI / 2;
    // The patrol car, side on.
    const px = 0.31;
    body(0.27, 0.055, 0.125, '#f5f7fa', px, 0.06, tz);
    body(0.09, 0.045, 0.129, '#161a22', px - 0.095, 0.062, tz);
    body(0.08, 0.045, 0.129, '#161a22', px + 0.1, 0.062, tz);
    body(0.13, 0.05, 0.11, '#27405c', px + 0.01, 0.105, tz);
    k.box(0.09, 0.012, 0.1, '#f5f7fa', px + 0.01, 0.126, tz);
    for (const wx of [-0.085, 0.085]) for (const s of [-1, 1]) k.cyl(0.028, 0.02, '#101216', px + wx, 0.04, tz + s * 0.058).rotation.x = Math.PI / 2;
    const all = new THREE.Mesh(k.merge(), material);
    all.castShadow = all.receiveShadow = true;
    g.add(all);
    return all;
  }

  /** Red and blue on the patrol car, amber on the tow truck. */
  private addLights(glow: THREE.Texture) {
    for (const [color, x, y, z, r] of [
      ['#ff2436', 0.32, 0.145, -0.388, 0.13],
      ['#2f6bff', 0.32, 0.145, -0.332, 0.13],
      ['#ffa51f', -0.135, 0.165, -0.36, 0.11],
    ] as const) {
      const bulb = new THREE.MeshBasicMaterial({ color, toneMapped: false });
      const b = new THREE.Mesh(new RoundedBoxGeometry(0.035, 0.028, 0.045, 2, 0.01), bulb);
      b.position.set(x, y, z);
      const pool = lamp(color, 0.6);
      pool.map = glow;
      const p = new THREE.Mesh(new THREE.PlaneGeometry(r * 2, r * 2).rotateX(-Math.PI / 2), pool);
      p.position.set(x, y + 0.016, z);
      this.root.add(b, p);
      this.lights.push({ bulb, pool, color: new THREE.Color(color) });
    }
  }

  /** The lines for one piece, for two, and for more. */
  private paintBays() {
    const paint = new THREE.MeshStandardMaterial({ color: '#f7d438', roughness: 0.8 });
    for (const count of [1, 2, 4]) {
      const b = new THREE.Group();
      const line = (w: number, d: number, x: number, z: number) => {
        const m = new THREE.Mesh(new THREE.BoxGeometry(w, 0.004, d), paint);
        m.position.set(x, 0.022, z);
        m.receiveShadow = true;
        b.add(m);
      };
      const rows = count > 2 ? 2 : 1;
      const cols = count === 1 ? 1 : 2;
      const w = count === 1 ? 0.44 : BAYS.across * 2;
      const d = count > 2 ? BAYS.down * 2 : 0.56;
      for (let i = 0; i <= cols; i++) line(0.014, d * rows, BAYS.x + (i - cols / 2) * w, BAYS.y);
      for (let i = 0; i < rows; i++) line(w * cols, 0.014, BAYS.x, BAYS.y + (i - rows / 2) * d);
      this.root.add(b);
      this.bays.push(b);
    }
  }

  /** Yellow, around a front wheel. Drawn for a piece of size 1 in the middle, nose away from the viewer. */
  private makeClamp() {
    const mat = new THREE.MeshStandardMaterial({ color: '#ffd400', roughness: 0.45, emissive: '#5a4300' });
    this.own.set(mat, { opacity: 1, clear: false });
    const g = new THREE.Group();
    const add = (geo: THREE.BufferGeometry, x: number, y: number, z: number) => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x - 0.33, y + 0.13, z - 0.27);
      m.castShadow = true;
      g.add(m);
    };
    add(new THREE.CylinderGeometry(0.13, 0.13, 0.07, 16).rotateZ(Math.PI / 2), 0, 0, 0);
    add(new THREE.BoxGeometry(0.09, 0.07, 0.34), 0, 0.12, 0);
    for (const z of [-0.14, 0.14]) add(new THREE.BoxGeometry(0.2, 0.06, 0.07), 0.07, 0.12, z);
    return g;
  }

  /** The Jail square, in the scene's units. */
  place(x: number, z: number, size: number) {
    this.square = { x, z, size };
  }
  /** Someone is locked up, or the last one is out. `still` skips the animation. */
  set(open: boolean, still = false) {
    this.open = open;
    if (!still) return;
    this.still = true;
    this.up = open ? 1 : 0;
  }
  get standing() {
    return this.open || this.up > 0;
  }
  /** How high the pieces inside stand. */
  get floor() {
    return FLOOR * this.square.size * LOT_WIDTH * this.up;
  }

  /** Where the lot is, for a camera at the board (0) or on the street (1), where it makes way for the road. */
  private pose(near: number) {
    const { x, z, size } = this.square;
    const width = THREE.MathUtils.lerp(LOT_WIDTH, STREET_WIDTH, near);
    const shift = THREE.MathUtils.lerp(LOT_SHIFT, 0.5 - STREET_WIDTH / 2, near);
    return { x: x + shift * size, z: z - shift * size, width: width * size };
  }
  /** Where something in the lot goes when the lot makes way for the road, and how much it shrinks. */
  streetSpot(x: number, z: number, near: number) {
    const [a, b] = [this.pose(0), this.pose(near)];
    const k = b.width / a.width;
    return { x: b.x + (x - a.x) * k, z: b.z + (z - a.z) * k, k };
  }

  /** `solid` is the material for the building, and `opacity` how much of everything shows, while an Event card is played. */
  step(dt: number, time: number, near: number, inmates: Inmate[], solid: THREE.Material, opacity: number, sound: (s: 'clank' | 'click') => void) {
    const before = this.up;
    this.up = THREE.MathUtils.clamp(this.up + (this.open ? dt : -dt) / RISE, 0, 1);
    if (before < 1 && this.up === 1) sound('clank');
    this.root.visible = this.up > 0;
    if (!this.root.visible) {
      for (const { g } of this.clamps.values()) g.removeFromParent();
      this.clamps.clear();
      this.still = false;
      return;
    }
    const { x, z, width } = this.pose(near);
    // It pops up a little too high, then settles.
    const u = this.up;
    const pop = u * u * (3 - 2 * u) + (this.open ? Math.sin(u * Math.PI) * 0.16 * u : 0);
    this.root.position.set(x, 0, z);
    this.root.scale.set(width * (0.8 + 0.2 * Math.min(1, pop)), width * Math.max(0.001, pop), width * (0.8 + 0.2 * Math.min(1, pop)));

    if (inmates.length) this.bays.forEach((b, i) => (b.visible = i === Math.min(inmates.length, 3) - 1));
    this.lights.forEach((l, i) => {
      const on = i === 2 ? 0.35 + 0.65 * Math.max(0, Math.sin(time * 3)) : (time * 0.9 + i * 0.5) % 1 < 0.5 ? 1 : 0.1;
      l.bulb.color.copy(l.color).multiplyScalar(0.4 + on);
      l.pool.opacity = on * 0.6 * opacity;
    });
    this.stepClamps(dt, inmates, width, sound);

    this.building.material = solid;
    const faint = opacity < 1;
    for (const [m, was] of this.own) {
      if (this.lights.some((l) => l.pool === m)) continue;
      if (m.transparent !== (was.clear || faint)) {
        m.transparent = was.clear || faint;
        m.needsUpdate = true;
      }
      m.opacity = was.opacity * opacity;
    }
    this.still = false;
  }

  /** A clamp drops onto each piece once it has parked, and flies off when the piece is let go. */
  private stepClamps(dt: number, inmates: Inmate[], width: number, sound: (s: 'click') => void) {
    for (const p of inmates) {
      let c = this.clamps.get(p.id);
      if (!c && p.moving) continue;
      if (!c) {
        c = { g: this.clampModel.clone(), on: this.still ? 1 : 0 };
        this.root.add(c.g);
        this.clamps.set(p.id, c);
      }
      c.g.position.set((p.x - this.root.position.x) / width, 0.02, (p.z - this.root.position.z) / width);
      c.g.scale.setScalar(p.size / width);
    }
    for (const [id, c] of this.clamps) {
      const held = inmates.some((p) => p.id === id && !p.moving);
      const before = c.on;
      c.on = THREE.MathUtils.clamp(c.on + (held ? dt : -dt) / CLAMP, 0, 1);
      if (before < 1 && c.on === 1) sound('click');
      if (before === 1 && c.on < 1) sound('click');
      c.g.position.y = 0.02 + (1 - c.on * c.on) * 0.9;
      if (!held && c.on === 0) {
        c.g.removeFromParent();
        this.clamps.delete(id);
      }
    }
  }

  dispose() {
    this.root.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
    this.clampModel.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
    for (const m of this.own.keys()) m.dispose();
  }
}
