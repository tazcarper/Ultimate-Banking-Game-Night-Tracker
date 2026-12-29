import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { BOARD } from '../../data/game';
import { SWING, W, at, heading, routeTo } from './drive';

/** Seconds a sign takes to come up, and to flip to SOLD and pop away. */
const PLANT = 0.35;
const SOLD = 1.5;
const POP = SOLD * 0.86;
/** Where a sign stands: a little past the middle of its lot, in the front yard. */
const ALONG = 27;
const SETBACK = -37;
/** On the board, signs lie back to face the viewer (rad), a little larger. */
const RECLINE = 1.05;
const LARGER = 1.7;
/**
 * There they stand just inside the ring of tiles, where an owned property has its rent, so that they
 * cover neither the house nor the price. How far in, by side: signs are upright on screen, so the top
 * side needs the most room.
 */
const INSIDE = [-108, -106, -122, -106];
const DOWN = 21;
const UP = 34;
/** Left and right signs next to a corner move along their side, clear of the ones round the corner. */
const NUDGE: Record<number, number> = { 10: 30, 17: -50, 28: 50, 35: -30 };

const clamp01 = (t: number) => Math.min(1, Math.max(0, t));
const smooth = (t: number) => t * t * (3 - 2 * t);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** The lettering, with a strip of plain paint at the bottom for the posts. */
function picture(words: [string, string] = ['FOR', 'SALE'], color = '#b80f18') {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 448;
  const g = c.getContext('2d')!;
  g.fillStyle = '#fffdf6';
  g.fillRect(0, 0, 512, 448);
  g.fillStyle = color;
  g.fillRect(16, 16, 480, 352);
  g.fillStyle = '#fffdf6';
  g.textAlign = 'center';
  g.textBaseline = 'alphabetic';
  g.font = '900 150px "Arial Black", Arial, Helvetica, sans-serif';
  if (words[0]) g.fillText(words[0], 256, 172, 430);
  g.fillText(words[1], 256, words[0] ? 330 : 246, 440);
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  return map;
}

/** One sign, standing on y = 0 and facing +z, in the drive's units: all of it, or without its back, or only the back. */
function model(part: 'whole' | 'front' | 'back' = 'whole') {
  const paint = (geo: THREE.BufferGeometry) => {
    const uv = geo.getAttribute('uv');
    for (let i = 0; i < uv.count; i++) uv.setXY(i, 0.5, 0.06);
    return geo;
  };
  const face = (turn: number) => {
    const geo = new THREE.PlaneGeometry(21, 15.75).rotateY(turn).translate(0, 15.4, turn ? -0.62 : 0.62);
    const uv = geo.getAttribute('uv');
    for (let i = 0; i < uv.count; i++) uv.setY(i, (64 + uv.getY(i) * 384) / 448);
    return geo;
  };
  if (part === 'back') return face(Math.PI);
  const posts = [-8.4, 8.4].map((x) => paint(new THREE.BoxGeometry(1.3, 24.4, 1).translate(x, 12.2, 0)));
  return mergeGeometries([...posts, paint(new THREE.BoxGeometry(21, 15.75, 1.2).translate(0, 15.4, 0)), face(0), ...(part === 'whole' ? [face(Math.PI)] : [])]);
}

const paper = (map: THREE.Texture) => new THREE.MeshStandardMaterial({ map, roughness: 0.7, emissive: '#ffffff', emissiveMap: map, emissiveIntensity: 0.05 });

interface Lot {
  space: number;
  /** How far it is out of the ground, 0 to 1. */
  up: number;
  wanted: boolean;
  /** When the last change is due, on the scene's clock. */
  since: number;
  dx: number;
  dz: number;
  hidden: boolean;
  /** Seconds into its farewell, once sold. */
  leaving: number | null;
}

/** A For Sale sign in front of every property that nobody owns yet. */
export class Signs {
  readonly mesh: THREE.InstancedMesh;
  /** Signs that have just been sold leave as one of these, with SOLD on the back. */
  readonly root = new THREE.Group();
  /** Told when a sold sign pops, and where. */
  onPop?: (x: number, z: number, size: number, space: number) => void;
  private farewells = new Map<number, THREE.Group>();
  private front = model('front');
  private back = model('back');
  private sold = paper(picture(['', 'SOLD'], '#0f7a37'));
  private paper = paper(picture());
  private lots: Lot[] = BOARD.flatMap((s, space) => (s.kind === 'property' ? [{ space, up: 0, wanted: false, since: 0, dx: 0, dz: 0, hidden: false, leaving: null }] : []));
  /** 0 on the board, 1 in a street-level drive. */
  private street = 0;
  private stale = true;
  private k = 1;

  constructor() {
    this.mesh = new THREE.InstancedMesh(model(), this.paper, this.lots.length);
    this.root.add(this.mesh);
    this.mesh.castShadow = this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;
    this.pose();
  }

  /** Fit a board `w` px across. */
  resize(w: number) {
    this.k = w / W;
    this.stale = true;
  }
  /** Say which spaces are for sale. A change waits until `when` on the scene's clock, or is made at once without it. */
  set(free: Set<number>, when?: number) {
    for (const l of this.lots) {
      const wanted = free.has(l.space);
      if (when === undefined) {
        l.up = wanted ? 1 : 0;
        l.leaving = null;
      }
      else if (l.wanted !== wanted) l.since = when;
      l.wanted = wanted;
    }
    this.stale = true;
  }
  /** Plant every sign afresh, one after another. */
  plant(now: number) {
    let n = 0;
    for (const l of this.lots) if (l.wanted) Object.assign(l, { up: 0, leaving: null, since: now + 45 * n++ });
    this.stale = true;
  }
  /** Bring waiting changes forward, when a trip has been cut short. */
  pull(now: number, ms: number) {
    for (const l of this.lots) if (l.since > now) l.since = Math.max(now, l.since - ms);
  }
  /** Follow a tile that has moved, or stay out of sight while it is faded. */
  slide(space: number, dx: number, dz: number, hidden: boolean) {
    const l = this.lots.find((o) => o.space === space);
    if (l) Object.assign(l, { dx, dz, hidden });
    this.stale = true;
  }
  /** `street` is how far the camera is into a drive, 0 to 1. */
  step(dt: number, now: number, street: number) {
    if (street !== this.street) this.stale = true;
    this.street = street;
    for (const l of this.lots) {
      if (now < l.since) continue;
      if (l.wanted) {
        l.leaving = null;
        if (l.up === 1) continue;
        l.up = clamp01(l.up + dt / PLANT);
      } else {
        if (!l.up) continue;
        const before = l.leaving ?? 0;
        l.leaving = before + dt;
        if (before < POP && l.leaving >= POP) {
          const at = this.spot(l).position;
          this.onPop?.(at.x, at.z, 21 * this.k, l.space);
        }
        if (l.leaving >= SOLD) {
          l.up = 0;
          l.leaving = null;
        }
      }
      this.stale = true;
    }
    if (this.stale) this.pose();
  }

  /** Where a sign stands, and how it is turned. */
  private spot(l: Lot) {
    const o = new THREE.Object3D();
    const d = routeTo(l.space) + ALONG;
    const board = at(routeTo(l.space) + (NUDGE[l.space] ?? 0), INSIDE[Math.floor(l.space / 9)], UP);
    board.z += DOWN;
    o.position.copy(board.lerp(at(d, SETBACK), this.street)).multiplyScalar(this.k).add(new THREE.Vector3(l.dx, 0, l.dz));
    // In a drive: turned towards whoever is coming down the street. On the board: upright on screen, like the tiles.
    const turn = -heading(d) + SWING * 0.75;
    o.rotation.order = 'YXZ';
    o.rotation.y = Math.atan2(Math.sin(turn), Math.cos(turn)) * this.street;
    o.rotation.x = -RECLINE * (1 - this.street);
    o.scale.setScalar(l.hidden ? 0 : this.k * lerp(LARGER, 1, this.street) * l.up * (2 - l.up));
    return o;
  }

  private pose() {
    const none = new THREE.Matrix4().makeScale(0, 0, 0);
    this.lots.forEach((l, i) => {
      const o = this.spot(l);
      o.updateMatrix();
      this.mesh.setMatrixAt(i, l.leaving === null ? o.matrix : none);
      let g = this.farewells.get(i);
      if (l.leaving === null) {
        if (g) {
          this.root.remove(g);
          this.farewells.delete(i);
        }
        return;
      }
      if (!g) {
        g = new THREE.Group();
        for (const m of [new THREE.Mesh(this.front, this.paper), new THREE.Mesh(this.back, this.sold)]) {
          m.castShadow = true;
          g.add(m);
        }
        this.farewells.set(i, g);
        this.root.add(g);
      }
      // A little hop and a spin round to SOLD, a moment to read it, then it swells and pops.
      const t = l.leaving / SOLD;
      const spin = clamp01(t / 0.34);
      const out = clamp01((t - 0.8) / 0.2);
      g.position.copy(o.position);
      g.position.y += Math.sin(spin * Math.PI) * 14 * this.k;
      g.quaternion.copy(o.quaternion).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), smooth(spin) * Math.PI * 3));
      const wobble = t > 0.34 ? Math.sin((t - 0.34) * 40) * Math.exp(-(t - 0.34) * 11) * 0.22 : 0;
      g.quaternion.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), wobble));
      const swell = 1 + Math.sin(clamp01(out / 0.5) * Math.PI) * 0.18;
      g.scale.copy(o.scale).multiplyScalar(swell * Math.max(0.001, 1 - smooth(clamp01((out - 0.3) / 0.7))));
    });
    this.mesh.instanceMatrix.needsUpdate = true;
    this.stale = false;
  }

  dispose() {
    for (const m of [this.paper, this.sold]) {
      m.map?.dispose();
      m.dispose();
    }
    for (const g of [this.front, this.back, this.mesh.geometry]) g.dispose();
    this.mesh.dispose();
  }
}
