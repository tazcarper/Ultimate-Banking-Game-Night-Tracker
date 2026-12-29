import * as THREE from 'three';
import { heightAt } from './land';
import * as models from './life-models';
import * as motion from './life-motion';

/**
 * The party behind the final scoreboard, on a loop: soft fireworks and confetti over the board, and small
 * crowds cheering in the landscape. It is a backdrop, so bursts are few, dim and slow to fade.
 *
 * Every spark is one point. Where it is follows from its burst's start time alone, worked out on the
 * graphics card, so the page only has to say when and where the next burst goes off.
 */

export interface Party {
  /** The champion, whose piece hops for joy, and whose color leads the show. */
  winner: number;
  color: string;
  /** Spaces the champion owns: confetti goes up from there. */
  homes: number[];
  /** What is in front of the board, which bursts keep clear of when they can. */
  front: () => DOMRect | undefined;
}

const { random, min, max, sin, PI } = Math;
const range = (a: number, b: number) => a + (b - a) * random();
const pickOf = <T>(list: T[]) => list[Math.floor(random() * list.length)];

/** Bursts that can be in the air at once, for each kind. */
const SLOTS = 6;
/** Seconds: a rocket's climb, and how long its sparks take to fade. */
const RISE = 1.1;
const GLOW = 2.4;
/** Seconds confetti takes to come down. */
const FLUTTER = 4.5;
/** Seconds between bursts. */
const ROCKET_GAP = [0.7, 1.7] as const;
const PAPER_GAP = [2.2, 4.2] as const;
const PAPERS = ['#f5d90a', '#ff8a5c', '#56b4e9', '#4fd08b', '#e58bc0'];
const LIGHTS = ['#ffd98a', '#ffd98a', '#ff9d7a', '#9fd4ff', '#b9f0c4', '#e9b3ff'];

const HEAD = /* glsl */ `
  uniform float uTime, uSize;
  uniform vec4 uFrom[${SLOTS}]; // where it starts, and when
  uniform vec4 uTo[${SLOTS}]; // where it opens, and how wide
  uniform vec3 uColor[${SLOTS}];
  attribute vec4 aSpark; // slot, lag behind the head of its trail, random, 1 for the rocket itself
  varying vec3 vColor;
  varying float vAlpha;
  void hide() { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = 0.0; vAlpha = 0.0; }
`;
const FIREWORK = /* glsl */ `${HEAD}
  void main() {
    int slot = int(aSpark.x + 0.5);
    vec4 from = uFrom[slot], to = uTo[slot];
    float t = uTime - from.w - aSpark.y * 0.42;
    float s = t - ${RISE.toFixed(2)};
    vColor = uColor[slot];
    if (t < 0.0 || s > ${GLOW.toFixed(2)} || (s < 0.0 && aSpark.w < 0.5)) { hide(); return; }
    float trail = 1.0 - aSpark.y;
    vec3 p;
    float size;
    if (s < 0.0) {
      float u = 1.0 - t / ${RISE.toFixed(2)};
      p = mix(to.xyz, from.xyz, u * u);
      size = 0.7 * trail;
      vAlpha = 0.4 * trail;
    } else {
      float open = 1.0 - exp(-1.9 * s);
      float fade = 1.0 - s / ${GLOW.toFixed(2)};
      p = to.xyz + position * to.w * open * (0.8 + 0.2 * aSpark.z);
      p.y -= to.w * 0.13 * s * s;
      size = (0.5 + 0.5 * fade) * (0.45 + 0.55 * trail);
      float twinkle = 0.75 + 0.25 * sin(uTime * 14.0 + aSpark.z * 90.0);
      vAlpha = 0.85 * (0.15 + 0.85 * open) * fade * trail * mix(1.0, twinkle, 1.0 - fade);
      vColor = mix(vec3(1.0, 0.97, 0.9), vColor, smoothstep(0.0, 0.35, s));
      if (aSpark.w > 0.5) {
        // The rocket becomes the soft light in the middle of its burst.
        if (aSpark.y > 0.0) { hide(); return; }
        p = to.xyz;
        size = 30.0;
        vAlpha = 0.3 * smoothstep(0.0, 0.12, s) * pow(fade, 3.0);
      }
    }
    gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
    gl_PointSize = uSize * size;
  }
`;
const PAPER = /* glsl */ `${HEAD}
  void main() {
    int slot = int(aSpark.x + 0.5);
    vec4 from = uFrom[slot], to = uTo[slot];
    float t = uTime - from.w;
    float r = aSpark.z;
    if (t < 0.0 || t > ${FLUTTER.toFixed(2)}) { hide(); return; }
    // Thrown up fast, then it drifts down swaying.
    float up = 1.0 - exp(-3.0 * t);
    vec3 p = from.xyz + (to.xyz - from.xyz) * up * (0.55 + 0.45 * r);
    p.xz += position.xz * to.w * up;
    p.y -= to.w * (0.32 + 0.2 * r) * max(0.0, t - 0.5);
    p.x += sin(t * (2.0 + 2.0 * r) + r * 40.0) * to.w * 0.1 * min(1.0, t);
    if (p.y < 0.0) { hide(); return; }
    float turn = abs(cos(t * (4.0 + 5.0 * r) + r * 60.0));
    vColor = uColor[int(mod(r * 97.0, ${SLOTS.toFixed(1)}))] * (0.55 + 0.45 * turn);
    vAlpha = 0.85 * (1.0 - smoothstep(${(FLUTTER * 0.65).toFixed(2)}, ${FLUTTER.toFixed(2)}, t));
    gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
    gl_PointSize = uSize * (0.55 + 0.45 * turn);
  }
`;
const ROUND = /* glsl */ `
  varying vec3 vColor;
  varying float vAlpha;
  void main() {
    float d = 1.0 - min(1.0, length(gl_PointCoord - 0.5) * 2.0);
    gl_FragColor = vec4(vColor, vAlpha * d * (0.4 + 0.6 * d));
  }
`;
const SQUARE = /* glsl */ `
  varying vec3 vColor;
  varying float vAlpha;
  void main() { gl_FragColor = vec4(vColor, vAlpha); }
`;

/** Bursts of one kind, all in one draw call. */
class Bursts {
  readonly points: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private next = 0;
  private from = Array.from({ length: SLOTS }, () => new THREE.Vector4(0, 0, 0, -99));
  private to = Array.from({ length: SLOTS }, () => new THREE.Vector4());
  private colors = Array.from({ length: SLOTS }, () => new THREE.Vector3(1, 1, 1));

  constructor(sparks: number, trail: number, vertexShader: string, fragmentShader: string, look: THREE.ShaderMaterialParameters) {
    const [dirs, info]: [number[], number[]] = [[], []];
    const d = new THREE.Vector3();
    for (let slot = 0; slot < SLOTS; slot++)
      for (let i = 0; i < sparks; i++) {
        d.randomDirection();
        const r = random();
        for (let k = 0; k < trail; k++) {
          dirs.push(d.x, d.y, d.z);
          info.push(slot, k / trail, r, i ? 0 : 1);
        }
      }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(dirs, 3));
    g.setAttribute('aSpark', new THREE.Float32BufferAttribute(info, 4));
    const uniforms = { uTime: { value: 0 }, uSize: { value: 6 }, uFrom: { value: this.from }, uTo: { value: this.to }, uColor: { value: this.colors } };
    this.points = new THREE.Points(g, new THREE.ShaderMaterial({ uniforms, vertexShader, fragmentShader, transparent: true, depthWrite: false, ...look }));
    this.points.frustumCulled = false;
    this.points.renderOrder = 9;
  }
  /** Colors are used as they look on the page, not worked out in light. */
  paint(slot: number, color: string) {
    const c = new THREE.Color(color).convertLinearToSRGB();
    this.colors[slot].set(c.r, c.g, c.b);
  }
  fire(time: number, from: THREE.Vector3, to: THREE.Vector3, reach: number, color?: string) {
    const slot = this.next++ % SLOTS;
    this.from[slot].set(from.x, from.y, from.z, time);
    this.to[slot].set(to.x, to.y, to.z, reach);
    if (color) this.paint(slot, color);
  }
  step(time: number, size: number) {
    const { uniforms } = this.points.material;
    uniforms.uTime.value = time;
    uniforms.uSize.value = size;
  }
  dispose() {
    this.points.geometry.dispose();
    this.points.material.dispose();
  }
}

/** Fireworks and confetti. Units are the board's: 1 is a pixel, with the board's middle at 0. */
export class Fireworks {
  readonly root = new THREE.Group();
  private time = 0;
  private rocketIn = 0.7;
  private paperIn = 1.4;
  // Sparks add their light to the page and cover nothing.
  private rockets = new Bursts(90, 12, FIREWORK, ROUND, {
    blending: THREE.CustomBlending,
    blendSrc: THREE.SrcAlphaFactor,
    blendDst: THREE.OneFactor,
    blendSrcAlpha: THREE.ZeroFactor,
    blendDstAlpha: THREE.OneFactor,
  });
  private paper = new Bursts(46, 1, PAPER, SQUARE, {});

  constructor(private party: Party) {
    this.root.add(this.rockets.points, this.paper.points);
    [party.color, ...PAPERS].forEach((c, i) => this.paper.paint(i, c));
  }

  /** `w` is the board's width, `ratio` the dots per pixel, and `homes` where confetti can go up. */
  step(dt: number, w: number, ratio: number, camera: THREE.Camera, canvas: HTMLCanvasElement, homes: THREE.Vector3[]) {
    this.time += dt;
    if ((this.rocketIn -= dt) < 0) {
      this.rocketIn = range(...ROCKET_GAP);
      const at = this.place(camera, canvas, () => new THREE.Vector3(range(-0.5, 0.5), range(0.1, 0.24), range(-0.5, 0.45)).multiplyScalar(w));
      const from = new THREE.Vector3(at.x + range(-0.03, 0.03) * w, 0, at.z);
      this.rockets.fire(this.time, from, at, w * range(0.065, 0.11), random() < 0.35 ? this.party.color : pickOf(LIGHTS));
    }
    if (homes.length && (this.paperIn -= dt) < 0) {
      this.paperIn = range(...PAPER_GAP);
      const from = this.place(camera, canvas, () => pickOf(homes).clone());
      this.paper.fire(this.time, from, from.clone().add(new THREE.Vector3(0, w * range(0.09, 0.13), 0)), w * 0.045);
    }
    this.rockets.step(this.time, max(4, w * 0.0075) * ratio);
    this.paper.step(this.time, max(2.5, w * 0.0034) * ratio);
  }

  /** Somewhere in the window and beside the scoreboard, if a few tries find it. */
  private place(camera: THREE.Camera, canvas: HTMLCanvasElement, make: () => THREE.Vector3) {
    const box = canvas.getBoundingClientRect();
    const front = this.party.front();
    const edge = min(window.innerWidth, window.innerHeight) * 0.05;
    let fair: THREE.Vector3 | null = null;
    let at = make();
    for (let i = 0; i < 40; i++, at = make()) {
      const p = at.clone().project(camera);
      const x = box.left + ((p.x + 1) / 2) * box.width;
      const y = box.top + ((1 - p.y) / 2) * box.height;
      if (x < edge || y < edge || x > window.innerWidth - edge || y > window.innerHeight - edge) continue;
      if (!front || x < front.left - edge / 2 || x > front.right + edge / 2 || y < front.top || y > front.bottom) return at;
      fair = at;
    }
    return fair ?? at;
  }

  dispose() {
    this.root.removeFromParent();
    this.rockets.dispose();
    this.paper.dispose();
  }
}

/** Where people gather, in the landscape's units: flat ground near its rim, in sight beside the scoreboard. */
const CROWDS: [number, number, number][] = [
  [-0.9, -0.62, 3],
  [-0.9, 0.06, 4],
  [-0.88, 0.74, 3],
  [0.91, -0.7, 3],
  [0.91, 0.12, 4],
  [0.9, 0.78, 3],
  [0.03, -0.7, 3],
  [0.3, -0.84, 3],
];
const JACKETS = ['#e5533d', '#2f8fe0', '#f2b134', '#46b26b', '#c065c9', '#f4f1e8'];
const HATS = ['#ffd23f', '#d8453a', '#3f6fd8', '#ffffff', '#3aa676'];

/** Small groups hopping and waving the champion's flag, some resting while others cheer. */
export class Crowd {
  readonly root = new THREE.Group();
  private fans: { rig: models.Rig; lag: number; group: number }[] = [];
  private flags: models.Rig[] = [];

  constructor(color: string) {
    CROWDS.forEach(([x, z, n], group) => {
      for (let i = 0; i < n; i++) {
        const rig = models.person(i ? JACKETS[(group * 2 + i) % JACKETS.length] : color, HATS[(group + i) % HATS.length]);
        // In a loose arc, facing the viewer.
        this.put(rig, x + (i - (n - 1) / 2) * 0.036, z + (i % 2) * 0.026, -PI / 2 + (random() - 0.5) * 0.9);
        this.fans.push({ rig, lag: random() * 9, group });
      }
      const flag = models.flag(color);
      this.put(flag, x + (n / 2) * 0.036 + 0.004, z - 0.012, 0);
      this.flags.push(flag);
    });
    // Tiny, and already in dusk: their shadows would cost more than they show.
    this.root.traverse((o) => (o.castShadow = false));
  }
  private put(o: THREE.Object3D, x: number, z: number, turn: number) {
    o.position.set(x, heightAt(x, z), z);
    o.rotation.y = turn;
    this.root.add(o);
  }
  /** People are drawn larger on small boards. */
  fit(boost: number) {
    this.root.children.forEach((o) => o.scale.setScalar(boost));
  }
  step(time: number) {
    for (const { rig, lag, group } of this.fans) motion.cheer(rig, time * 0.8 + lag, 0.35 + 0.85 * sin(time * 0.45 + group * 1.9 + lag * 0.12));
    this.flags.forEach((f, i) => motion.wave(f, time * 0.7 + i));
  }
  dispose() {
    this.root.removeFromParent();
    this.root.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
  }
}
