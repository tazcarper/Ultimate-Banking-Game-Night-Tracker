import * as THREE from 'three';
import { Kit, material } from './hoods';
import { person, type Rig } from './life-models';
import * as motion from './life-motion';
import { COLOR_HEX, type ColorSet } from '../../data/game';

/**
 * A block party, for when one player gets a whole color group. The neighbors run out of their houses,
 * dance in the street under bunting and confetti, let their balloons go, and are home again in five seconds.
 *
 * It is a pure function of time: `show` places everybody for one moment and remembers nothing. Everything is
 * drawn with one BatchedMesh. Only a few figures are ever built, and each is posed for one dancer after another.
 *
 * On its street, x runs along the edge of the board and +z faces out from it, in px. Figures face +x.
 */

/** One property's stretch of street: its middle, which way is out, and its size in px. */
export interface Street {
  x: number;
  z: number;
  turn: number;
  /** Length along the edge of the board, and the depth of the whole tile. */
  along: number;
  deep: number;
  /** Where a piece is standing on it, if one is: the party goes round it. */
  taken: { x: number; z: number } | null;
}

/** In seconds. */
export const PARTY = 5;
/** Beats per second. */
const BEAT = 2.3;
const [OUT, HOME] = [0.75, 4.2];
const BURSTS = [0.9, 2.5];
const RELEASE = 3.5;
const CONFETTI = 22;
const HUES = ['#ffd23f', '#ff4d6d', '#19b5c9', '#ffffff'];
/** Jacket and hat. */
const CLOTHES = [['#ff4d6d', '#ffffff'], ['#ffd23f', '#7a3fd0'], ['#19b5c9', '#ffd23f'], ['#f7f7f2', '#e8392b'], ['#7bd34f', '#2d3446']];
/** Height of a figure in its own units (see life-models.ts). */
const TALL = 0.043;

const { sin, cos, abs, max, min, PI } = Math;
const clamp01 = (t: number) => min(1, max(0, t));
const ease = (a: number, b: number, v: number) => {
  const t = clamp01((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};
/** The same "random" number (0 to 1) every time, for each pair. */
const chance = (a: number, b: number) => {
  const v = sin(a * 127.1 + b * 311.7) * 43758.5453;
  return v - Math.floor(v);
};

export class BlockParty {
  readonly mesh: THREE.BatchedMesh;
  private cast: { rig: Rig; parts: THREE.Object3D[]; ids: number[] }[];
  private props: Record<'pole' | 'flag' | 'bulb' | 'paper' | 'balloon' | 'speaker', number>;
  private used = 0;
  private frame = new THREE.Group();
  private prop = new THREE.Object3D();
  private tint = new THREE.Color();

  constructor() {
    this.cast = CLOTHES.map(([jacket, hat]) => {
      const rig = person(jacket, hat);
      return { rig, parts: Object.values(rig.parts), ids: [] };
    });
    const model = (build: (k: Kit) => void) => {
      const k = new Kit('#ffffff');
      build(k);
      return k.merge();
    };
    // Each about one unit big, and white where it takes a color.
    const props = {
      pole: model((k) => {
        k.cyl(0.03, 1, '#f3efe4', 0, 0, 0);
        k.ball(0.06, '#ffd23f', 0, 1.02, 0);
      }),
      flag: model((k) => {
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, 0, 0, 0, -1, 0.25, 0.5, 0, 0], 3));
        g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 0, 0, 0, 0], 2));
        g.computeVertexNormals();
        k.add(g, '#ffffff', 0, 0, 0);
      }),
      bulb: model((k) => k.add(new THREE.SphereGeometry(0.5, 8, 6), '#ffdf8a', 0, 0, 0, 0.3, 'lamp')),
      paper: model((k) => k.box(1, 0.12, 0.6, '#ffffff', 0, -0.06, 0)),
      balloon: model((k) => {
        k.ball(0.5, '#ffffff', 0, 0, 0).scale.y = 1.15;
        k.cyl(0.02, 1.1, '#ffffff', 0, -1.65, 0);
      }),
      speaker: model((k) => {
        k.box(0.9, 1.2, 0.6, '#2a2f3a', 0, 0, 0);
        k.box(0.94, 0.06, 0.64, '#ff4d6d', 0, 1.2, 0);
        for (const [y, r] of [[0.38, 0.32], [0.92, 0.18]]) {
          k.cyl(r, 0.05, '#c9ced8', 0, y, 0.29).rotation.x = PI / 2;
          k.cyl(r * 0.45, 0.07, '#ffd23f', 0, y, 0.29).rotation.x = PI / 2;
        }
      }),
    };
    const shapes = [...this.cast.flatMap((c) => c.parts.map((p) => (p as THREE.Mesh).geometry)), ...Object.values(props)];
    const most = 3 * (6 * 13 + 2 + 7 + 6 + CONFETTI * BURSTS.length + 3 + 1);
    this.mesh = new THREE.BatchedMesh(most, shapes.reduce((n, g) => n + g.getAttribute('position').count, 0), 0, material);
    for (const c of this.cast) c.ids = c.parts.map((p) => this.mesh.addGeometry((p as THREE.Mesh).geometry));
    this.props = Object.fromEntries(Object.entries(props).map(([name, g]) => [name, this.mesh.addGeometry(g)])) as typeof this.props;
    Object.values(props).forEach((g) => g.dispose());
    this.tint.set('#ffffff');
    for (let i = 0; i < most; i++) {
      this.mesh.addInstance(this.props.pole);
      this.mesh.setColorAt(i, this.tint);
      this.mesh.setVisibleAt(i, false);
    }
    this.mesh.castShadow = true;
    this.mesh.frustumCulled = this.mesh.perObjectFrustumCulled = this.mesh.sortObjects = false;
    this.frame.add(this.prop);
    this.mesh.visible = false;
  }

  dispose() {
    this.cast.forEach((c) => c.parts.forEach((p) => (p as THREE.Mesh).geometry.dispose()));
    this.mesh.dispose();
  }

  /** The party at `t` seconds. `size` shrinks everything, for leaving early. */
  show(t: number, color: ColorSet, streets: Street[], size = 1) {
    this.used = 0;
    this.mesh.visible = t >= 0 && t < PARTY && size > 0.01;
    if (!this.mesh.visible) return;
    const hues = [COLOR_HEX[color], ...HUES];
    streets.forEach((s, n) => {
      this.frame.position.set(s.x, 0, s.z);
      this.frame.rotation.y = s.turn;
      this.decorate(t, s, n, hues, size);
      const crowd = streets.length > 2 ? 5 : 6;
      for (let i = 0; i < crowd; i++) this.dancer(t, s, n, i, crowd, size);
    });
    for (let i = this.used; i < this.mesh.instanceCount; i++) this.mesh.setVisibleAt(i, false);
  }

  private put(shape: number, at: THREE.Matrix4, color = '#ffffff') {
    const i = this.used++;
    this.mesh.setGeometryIdAt(i, shape);
    this.mesh.setMatrixAt(i, at);
    this.mesh.setColorAt(i, this.tint.set(color));
    this.mesh.setVisibleAt(i, true);
  }
  private set(shape: number, x: number, y: number, z: number, size: number, color?: string, turn: [number, number, number] = [0, 0, 0], tall = size) {
    if (size < 0.01) return;
    this.prop.position.set(x, y, z);
    this.prop.rotation.set(...turn);
    this.prop.scale.set(size, tall, size);
    this.frame.updateMatrixWorld(true);
    this.put(shape, this.prop.matrixWorld, color);
  }

  /** Where someone dances, `t` seconds in, and which way they look (undefined: where they are going). */
  private spot(t: number, s: Street, n: number, i: number, crowd: number): [number, number, number | undefined] {
    if (s.taken || n % 3 === 0) {
      // Hand in hand round the piece, or round nothing in particular.
      const a = (i / crowd) * PI * 2 + t * 0.9;
      const { x, z } = s.taken ?? { x: 0, z: s.deep * 0.02 };
      return [x + cos(a) * s.along * 0.38, z + sin(a) * s.deep * 0.22, undefined];
    }
    if (n % 3 === 1) {
      // A conga line, in a figure of eight.
      const a = t * 1.5 - i * 0.42;
      return [sin(a) * s.along * 0.34, sin(a * 2) * s.deep * 0.13 + s.deep * 0.04, undefined];
    }
    // A crowd in front of the speaker. Now and then one of them spins.
    const u = (i + 0.5) / crowd - 0.5;
    const spin = ease(1.6 + i * 0.4, 2.3 + i * 0.4, t) * PI * 2;
    return [u * s.along * 0.76, (i % 2 ? 0.13 : -0.02) * s.deep, PI / 2 + u + spin];
  }

  private dancer(t: number, s: Street, n: number, i: number, crowd: number, size: number) {
    const { rig, parts, ids } = this.cast[(i + n * 2) % this.cast.length];
    const tall = max(9.5, s.deep * 0.155);
    const late = chance(i, n) * 0.35;
    const [door, front] = [((i % 3) - 1) * s.along * 0.14, s.deep * -0.24];
    const place = (at: number) => {
      const k = ease(late, late + OUT, at) * (1 - ease(HOME + late * 0.6, HOME + late * 0.6 + 0.55, at));
      const [x, z, look] = this.spot(at, s, n, i, crowd);
      return { k, x: door + (x - door) * k, z: front + (z - front) * k, look };
    };
    const [now, next] = [place(t), place(t + 0.03)];
    const [dx, dz] = [next.x - now.x, next.z - now.z];
    const scale = (tall / TALL) * size * ease(late, late + 0.15, t) * (1 - ease(HOME + late * 0.6 + 0.4, HOME + late * 0.6 + 0.55, t));
    if (scale < 0.01) return;
    this.frame.add(rig);
    rig.position.set(now.x, 0, now.z);
    rig.scale.setScalar(scale);
    const heading = Math.atan2(-dz, dx);
    const settled = ease(0.85, 1, now.k);
    const look = now.look ?? heading;
    rig.rotation.y = heading + Math.atan2(sin(look - heading), cos(look - heading)) * settled + (now.look === undefined ? 0 : settled ? now.look - look : 0);
    const beat = t * BEAT + i * 0.12;
    if (now.k < 0.96) motion.walk(rig, t * 1.1 + i, 1.6);
    else if ((i + n) % 3 === 2) motion.cheer(rig, (t * BEAT * 0.72) / 2 + i * 0.13, 1);
    else motion.dance(rig, beat, 1);
    this.frame.updateMatrixWorld(true);
    parts.forEach((p, j) => this.put(ids[j], p.matrixWorld));
    this.frame.remove(rig);
  }

  private decorate(t: number, s: Street, n: number, hues: string[], size: number) {
    const { props } = this;
    const up = (at: number) => ease(at, at + 0.35, t) * (1 - ease(PARTY - 0.45, PARTY - 0.1, t)) * size;
    const [w, z, high] = [s.along * 0.45, s.deep * 0.25, s.deep * 0.26];
    const rise = up(n * 0.08);
    // Two poles at the kerb, with bunting and lights on a slack line between them.
    for (const e of [-1, 1]) this.set(props.pole, e * w, 0, z, high * (rise ? 1 : 0), undefined, [0, 0, 0], high * rise);
    const line = (u: number): [number, number] => [u * w, high * (rise - 0.32 * (1 - u * u))];
    const strung = up(0.25 + n * 0.08);
    for (let i = 0; i < 7; i++) {
      const [x, y] = line((i + 0.5) / 3.5 - 1);
      this.set(props.flag, x, y, z, w * 0.24 * strung, hues[i % hues.length], [-0.5 + 0.25 * sin(t * 5 + i), 0, 0]);
    }
    for (let i = 0; i < 6; i++) {
      const [x, y] = line((i + 1) / 3.5 - 1);
      this.set(props.bulb, x, y, z, w * 0.1 * strung * (1 + 0.3 * sin(t * BEAT * PI + i * PI)));
    }
    if (!s.taken && n % 3 === 2) this.set(props.speaker, 0, 0, s.deep * -0.16, s.deep * 0.11 * up(0.1) * (1 + 0.09 * abs(cos(t * BEAT * PI))));

    // Balloons on the poles, until someone lets them go.
    for (let i = 0; i < 3; i++) {
      const away = max(0, t - RELEASE - i * 0.17);
      const e = i === 1 ? -1 : 1;
      const r = s.deep * 0.085;
      const x = e * w + (i === 2 ? r * 1.1 * -e : 0) + sin(t * 1.7 + i * 2) * r * 0.25 + away * away * r * 0.7 * e;
      this.set(props.balloon, x, high + r * (1.7 + (i === 2 ? 0.7 : 0)) + away * away * s.deep * 0.75, z - away * r, r * 1.5 * ease(0.3, 0.7, t) * (1 - ease(PARTY - 0.6, PARTY, t)) * size, hues[(i + n) % 3], [0, 0, 0.12 * sin(t * 2.1 + i)]);
    }

    // Confetti goes up fast from both poles, hangs, and flutters down.
    BURSTS.forEach((from, b) => {
      const age = t - from - n * 0.12;
      if (age <= 0 || age > 2.2) return;
      for (let i = 0; i < CONFETTI; i++) {
        const [p, q, r] = [chance(i, n + b * 7), chance(i + 50, n + b * 7), chance(i + 99, n + b * 7)];
        const e = i % 2 ? 1 : -1;
        const push = 1 - Math.exp(-age * 4);
        const y = high * rise + s.deep * (0.25 + 0.45 * p) * push - s.deep * 0.3 * max(0, age - 0.25) * (0.7 + 0.5 * q);
        const x = e * w * (1 - push * (0.2 + 1.2 * q)) + sin(age * 5 + i) * s.deep * 0.02;
        this.set(props.paper, x, max(0.6, y), z + (r - 0.75) * s.deep * 0.55 * push, s.deep * 0.032 * ease(0, 0.08, age) * (1 - ease(1.6, 2.2, age)) * size, hues[i % hues.length], y > 0.6 ? [age * (5 + 6 * p), i, age * (4 + 5 * q)] : [0, i, 0]);
      }
    });
  }
}
