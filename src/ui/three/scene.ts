import * as THREE from 'three';
import { houseModel, puffTexture, tokenModel } from './models';

/**
 * The 3D layer over the board. A perspective camera looks straight down, sized so the
 * ground plane (y = 0) lines up pixel-for-pixel with the DOM board underneath: one world
 * unit is one CSS pixel, x to the right, z downwards on screen. Lifting a token towards the
 * camera makes it larger and shows its sides, which is where the depth comes from.
 *
 * Motion techniques, per vehicle:
 * - Car: drives along the ground. Body pitches back on launch and dives on braking
 *   (weight transfer), rolls out of corners, wheels spin, small bumps between spaces,
 *   exhaust puffs on launch.
 * - Ship: sails with a slow bob and roll, the bow rises as it gets going, foam wake behind.
 * - Jet: takes off, banks into every corner, leaves a contrail, flares and touches down.
 * - Helicopter: rotor spins up first (anticipation), lifts, tilts nose-down to fly forward,
 *   blows a ring of dust on take-off and landing.
 * All of it is driven by damped springs for squash and stretch and follow-through.
 */

export interface TokenInfo {
  id: number;
  token: string;
  color: string;
  current: boolean;
  /** Board space the token stands on, and the heading (deg, screen space) it rests at. */
  space: number;
  facing: number;
  /** Screen-space centre and diameter of the token's slot, relative to the board. */
  x: number;
  y: number;
  size: number;
  visible: boolean;
}

export interface Pt {
  x: number;
  y: number;
}

interface Spring {
  x: number;
  v: number;
}
/** Damped spring step (semi-implicit Euler). freq in Hz; zeta 1 = no overshoot. */
function spring(s: Spring, target: number, dt: number, freq: number, zeta: number) {
  const w = 2 * Math.PI * freq;
  // Sub-step so slow frames (or a busy phone) can't make the spring blow up.
  const n = Math.max(1, Math.ceil(dt / (1 / 240)));
  const h = dt / n;
  for (let i = 0; i < n; i++) {
    s.v += (-2 * zeta * w * s.v - w * w * (s.x - target)) * h;
    s.x += s.v * h;
  }
  if (!Number.isFinite(s.x) || !Number.isFinite(s.v)) {
    s.x = target;
    s.v = 0;
  }
}

const clamp01 = (t: number) => Math.min(1, Math.max(0, t));
const smooth = (t: number) => t * t * (3 - 2 * t);
const smoother = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const D2R = Math.PI / 180;
/** Unwrap `to` so that it is the closest angle (deg) to `from`. */
const near = (from: number, to: number) => from + ((((to - from) % 360) + 540) % 360) - 180;

interface Trip {
  pts: Pt[];
  cum: number[];
  length: number;
  fly: boolean;
  start: number;
  dur: number;
  pre: number; // anticipation before leaving
  post: number; // settle after arriving
  ticks: number; // spaces already passed (for step sounds)
  onDone?: () => void;
  landed: boolean;
}

interface Tok {
  info: TokenInfo;
  root: THREE.Group; // ground position + heading
  lift: THREE.Group; // height, pitch, bank
  squash: THREE.Group; // squash and stretch
  model: THREE.Group;
  ring: THREE.Mesh;
  heading: Spring;
  px: Spring;
  pz: Spring;
  sq: Spring; // 1 = neutral; <1 squashed
  pitch: Spring;
  bank: Spring;
  rotorSpeed: number;
  trip: Trip | null;
  phase: number;
  lastHeading: number;
  trailClock: number;
}

interface Particle {
  sprite: THREE.Sprite;
  vel: THREE.Vector3;
  age: number;
  life: number;
  s0: number;
  s1: number;
  a0: number;
  drag: number;
  rise: number;
}

interface Build {
  group: THREE.Group;
  parts: THREE.Object3D[];
  x: number;
  z: number;
  size: number;
  start: number;
  up: boolean;
  marks: Set<string>;
  smokeClock: number;
  onImpact?: () => void;
  sound: (s: 'pop' | 'thud' | 'down') => void;
}

export class BoardScene {
  readonly renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(50, 1, 1, 5000);
  private sun: THREE.DirectionalLight;
  private ground: THREE.Mesh;
  private toks = new Map<number, Tok>();
  private particles: Particle[] = [];
  private builds: Build[] = [];
  private w = 0;
  private h = 0;
  private raf = 0;
  private last = performance.now();
  private now = 0;
  onStep: () => void = () => {};
  /** Called every few frames to pick up layout changes the app didn't re-render for. */
  provider?: () => TokenInfo[];
  private frame = 0;

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.15;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;

    this.scene.add(new THREE.HemisphereLight('#fff6e8', '#2a3350', 1.5));
    this.sun = new THREE.DirectionalLight('#ffffff', 2.4);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.radius = 4;
    this.sun.shadow.bias = -0.0005;
    this.scene.add(this.sun, this.sun.target);
    const rim = new THREE.DirectionalLight('#8fb8ff', 0.6);
    rim.position.set(600, 400, 600);
    this.scene.add(rim);

    this.ground = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.ShadowMaterial({ opacity: 0.42 }));
    this.ground.rotation.x = -Math.PI / 2;
    this.ground.receiveShadow = true;
    this.scene.add(this.ground);

    this.camera.up.set(0, 0, -1);
    this.loop = this.loop.bind(this);
    this.raf = requestAnimationFrame(this.loop);
  }

  dispose() {
    cancelAnimationFrame(this.raf);
    this.renderer.dispose();
  }

  resize(w: number, h: number) {
    if (w === this.w && h === this.h) return;
    this.w = w;
    this.h = h;
    this.renderer.setSize(w, h, false);
    const fov = 50;
    const dist = h / 2 / Math.tan((fov / 2) * D2R);
    this.camera.fov = fov;
    this.camera.aspect = w / h;
    this.camera.position.set(0, dist, 0);
    this.camera.near = dist * 0.3;
    this.camera.far = dist * 1.5;
    this.camera.lookAt(0, 0, 0);
    this.camera.updateProjectionMatrix();
    this.ground.scale.set(w, h, 1);
    // Key light from the top-left, like the rest of the UI's shadows.
    this.sun.position.set(-w * 0.35, dist * 0.9, -h * 0.5);
    const sc = this.sun.shadow.camera;
    sc.left = -w * 0.75;
    sc.right = w * 0.75;
    sc.top = h * 0.75;
    sc.bottom = -h * 0.75;
    sc.near = 1;
    sc.far = dist * 2;
    sc.updateProjectionMatrix();
  }

  private wx = (x: number) => x - this.w / 2;
  private wz = (y: number) => y - this.h / 2;

  /** Bring the token set in line with the game, and update every token's resting slot. */
  sync(infos: TokenInfo[]) {
    const seen = new Set<number>();
    for (const info of infos) {
      seen.add(info.id);
      let t = this.toks.get(info.id);
      if (!t || t.info.token !== info.token) {
        if (t) this.scene.remove(t.root);
        t = this.makeTok(info);
        this.toks.set(info.id, t);
      }
      if (t.info.color !== info.color) (t.ring.material as THREE.MeshBasicMaterial).color.set(info.color);
      t.info = info;
    }
    for (const [id, t] of this.toks)
      if (!seen.has(id)) {
        this.scene.remove(t.root);
        this.toks.delete(id);
      }
  }

  private makeTok(info: TokenInfo): Tok {
    const root = new THREE.Group();
    const lift = new THREE.Group();
    const squash = new THREE.Group();
    const model = tokenModel(info.token);
    squash.add(model);
    lift.add(squash);
    root.add(lift);
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.62, 0.74, 40),
      new THREE.MeshBasicMaterial({ color: info.color, transparent: true, opacity: 0.9, depthWrite: false }),
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.5;
    root.add(ring);
    this.scene.add(root);
    const x = this.wx(info.x);
    const z = this.wz(info.y);
    root.position.set(x, 0, z);
    return {
      info,
      root,
      lift,
      squash,
      model,
      ring,
      heading: { x: info.facing, v: 0 },
      px: { x, v: 0 },
      pz: { x: z, v: 0 },
      sq: { x: 1, v: 0 },
      pitch: { x: 0, v: 0 },
      bank: { x: 0, v: 0 },
      rotorSpeed: 3,
      trip: null,
      phase: Math.random() * 10,
      lastHeading: info.facing,
      trailClock: 0,
    };
  }

  tripMs(steps: number, fly: boolean) {
    return BoardScene.tripMs(steps, fly);
  }

  isBusy(id: number) {
    return !!this.toks.get(id)?.trip;
  }

  /** Time the trip will take, so other effects can wait for it. */
  static tripMs(steps: number, fly: boolean) {
    if (fly) return 1000;
    return 260 + Math.min(1900, 380 + steps * 62) + 320;
  }

  /** Move a token along screen points (cell centres), ending in its resting slot. */
  move(id: number, pts: Pt[], fly: boolean, onDone?: () => void) {
    const t = this.toks.get(id);
    if (!t || pts.length < 2) return onDone?.();
    const steps = pts.length - 1;
    const pre = fly ? 220 : 260;
    const post = fly ? 260 : 320;
    const total = BoardScene.tripMs(steps, fly);
    const cum = [0];
    for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y));
    t.trip = { pts, cum, length: cum[cum.length - 1], fly, start: this.now, dur: total - pre - post, pre, post, ticks: 0, onDone, landed: false };
  }

  /** Construct (or, going down a level, knock down) a house on a cell. */
  build(at: Pt, cell: number, color: string, level: number, up: boolean, delay: number, onImpact: () => void, sound: Build['sound']) {
    const size = cell * 0.52;
    const group = houseModel(color, level);
    group.position.set(this.wx(at.x), 0, this.wz(at.y));
    group.scale.setScalar(size);
    group.rotation.y = -0.12;
    // Parts in build order: walls, door/windows, roof, chimney, badge.
    const parts = group.children.slice();
    parts.forEach((p) => (p.visible = !up));
    this.scene.add(group);
    this.builds.push({ group, parts, x: at.x, z: at.y, size, start: this.now + delay, up, marks: new Set(), smokeClock: 0, onImpact, sound });
  }

  // ---------------------------------------------------------------- particles
  puff(x: number, y: number, z: number, opts: { n?: number; size?: number; spread?: number; up?: number; life?: number; color?: string; opacity?: number; ring?: boolean } = {}) {
    const { n = 6, size = 10, spread = 30, up = 10, life = 0.7, color = '#f4efe6', opacity = 0.9, ring = false } = opts;
    for (let i = 0; i < n; i++) {
      const a = ring ? (i / n) * Math.PI * 2 : Math.random() * Math.PI * 2;
      const sp = spread * (ring ? 1 : 0.4 + Math.random() * 0.6);
      const m = new THREE.SpriteMaterial({ map: puffTexture(), color, transparent: true, depthWrite: false, opacity });
      const s = new THREE.Sprite(m);
      s.position.set(x, y, z);
      this.scene.add(s);
      this.particles.push({
        sprite: s,
        vel: new THREE.Vector3(Math.cos(a) * sp, up * (0.6 + Math.random() * 0.8), Math.sin(a) * sp),
        age: 0,
        life: life * (0.75 + Math.random() * 0.5),
        s0: size * (0.6 + Math.random() * 0.4),
        s1: size * (1.8 + Math.random() * 0.8),
        a0: opacity,
        drag: 3,
        rise: up * 0.5,
      });
    }
  }

  private stepParticles(dt: number) {
    this.particles = this.particles.filter((p) => {
      p.age += dt;
      const k = p.age / p.life;
      if (k >= 1) {
        this.scene.remove(p.sprite);
        p.sprite.material.dispose();
        return false;
      }
      p.vel.multiplyScalar(Math.exp(-p.drag * dt));
      p.vel.y += p.rise * dt;
      p.sprite.position.addScaledVector(p.vel, dt);
      const s = lerp(p.s0, p.s1, 1 - (1 - k) ** 3);
      p.sprite.scale.set(s, s, 1);
      p.sprite.material.opacity = p.a0 * (1 - k) ** 1.5;
      return true;
    });
  }

  // ---------------------------------------------------------------- frame
  private loop(now: number) {
    this.raf = requestAnimationFrame(this.loop);
    const dt = Math.min(0.05, (now - this.last) / 1000);
    this.last = now;
    this.now = now;
    if (!this.w) return;
    if (this.provider && this.frame++ % 6 === 0) this.sync(this.provider());
    for (const t of this.toks.values()) this.stepTok(t, dt);
    this.stepBuilds(dt);
    this.stepParticles(dt);
    this.renderer.render(this.scene, this.camera);
  }

  private stepTok(t: Tok, dt: number) {
    const { info } = t;
    t.root.visible = info.visible || !!t.trip;
    const size = info.size;
    t.model.scale.setScalar(size * 0.95);
    const idle = (this.now / 1000 + t.phase) * Math.PI * 2;
    let targetX = this.wx(info.x);
    let targetZ = this.wz(info.y);
    let heading = info.facing;
    let height = 0;
    let pitch = 0;
    let bank = 0;
    let rotor = info.token === 'helicopter' ? (info.current ? 5 : 2) : 0;
    let wheelSpin = 0;
    let spin = false; // heading set directly (the Jail spin), not via the follow spring
    const trip = t.trip;

    if (trip) {
      const el = this.now - trip.start;
      const { pts, cum, length, fly } = trip;
      const dist = (s: number) => {
        // Point and segment direction at a distance along the path.
        let i = 1;
        while (i < cum.length - 1 && cum[i] < s) i++;
        const seg = cum[i] - cum[i - 1] || 1;
        const k = clamp01((s - cum[i - 1]) / seg);
        const a = pts[i - 1];
        const b = pts[i];
        return { x: lerp(a.x, b.x, k), y: lerp(a.y, b.y, k), dir: Math.atan2(b.y - a.y, b.x - a.x) / D2R, i };
      };
      const lastPt = pts[pts.length - 1];
      if (fly) {
        // Off to Jail: crouch, a big looping hop with a full spin, a heavy landing.
        const u = clamp01((el - trip.pre) / trip.dur);
        if (el < trip.pre) {
          t.lastHeading = t.heading.x;
          t.sq.x = lerp(t.sq.x, 0.72, 0.3);
          targetX = this.wx(pts[0].x);
          targetZ = this.wz(pts[0].y);
        } else {
          const e = smooth(u);
          targetX = this.wx(lerp(pts[0].x, lastPt.x, e));
          targetZ = this.wz(lerp(pts[0].y, lastPt.y, e));
          height = Math.sin(Math.PI * u) * size * 3.2;
          heading = t.lastHeading + 720 * smoother(u);
          spin = true;
          pitch = Math.sin(Math.PI * 2 * u) * 25;
          if (u < 1) t.sq.x = lerp(t.sq.x, 1.15, 0.2);
        }
        t.px.x = targetX;
        t.pz.x = targetZ;
        if (u >= 1 && !trip.landed) this.land(t, trip, true);
      } else {
        const moveEl = el - trip.pre;
        const u = clamp01(moveEl / trip.dur);
        const s = smoother(u) * length;
        const p = dist(s);
        const flying = info.token === 'jet' || info.token === 'helicopter';
        if (el < trip.pre) {
          // Anticipation.
          const a = el / trip.pre;
          targetX = this.wx(pts[0].x);
          targetZ = this.wz(pts[0].y);
          heading = near(t.heading.x, dist(1).dir);
          if (info.token === 'car') pitch = -6 * a; // squat on the rear wheels
          if (info.token === 'helicopter') rotor = lerp(rotor, 28, a);
          if (info.token === 'jet') height = size * 0.1 * a;
          t.sq.x = lerp(t.sq.x, 0.82, 0.25);
          if (a > 0.6 && trip.ticks === 0) {
            trip.ticks = -1;
            if (info.token === 'car') this.puff(this.wx(pts[0].x) - Math.cos(heading * D2R) * size * 0.5, 4, this.wz(pts[0].y) - Math.sin(heading * D2R) * size * 0.5, { n: 4, size: size * 0.25, spread: 25, up: 8, color: '#c9c4bb' });
            if (info.token === 'helicopter') this.puff(targetX, 2, targetZ, { n: 10, ring: true, size: size * 0.3, spread: size * 2.4, up: 2, life: 0.6 });
          }
        } else {
          targetX = this.wx(p.x);
          targetZ = this.wz(p.y);
          heading = near(t.heading.x, p.dir);
          const speed = 30 * u * (1 - u) * 4; // 0..30, peaks mid-trip
          const accel = u < 0.5 ? 1 - u * 2 : -(u - 0.5) * 2; // + speeding up, - braking
          // Step sound and a bump each time the token crosses into a new space.
          const crossed = Math.max(0, p.i - 1);
          if (crossed > trip.ticks) {
            trip.ticks = crossed;
            this.onStep();
            if (info.token === 'car') t.sq.v -= 1.8;
          }
          if (info.token === 'car') {
            pitch = accel * -7; // weight transfer: nose up launching, dives braking
            wheelSpin = speed;
            height = Math.abs(Math.sin(s / 14)) * size * 0.05;
          } else if (info.token === 'ship') {
            pitch = -accel * 5 + Math.sin(idle * 1.3) * 2;
            bank = Math.sin(idle * 0.9) * 5;
            t.trailClock += dt;
            if (t.trailClock > 0.05 && u < 0.97) {
              t.trailClock = 0;
              const back = (heading + 180) * D2R;
              this.puff(targetX + Math.cos(back) * size * 0.5, 2, targetZ + Math.sin(back) * size * 0.5, { n: 2, size: size * 0.22, spread: size * 0.8, up: 1, life: 0.55, opacity: 0.75, color: '#e9f6ff' });
            }
          } else if (flying) {
            const alt = info.token === 'jet' ? size * 1.15 : size * 0.95;
            const up = smooth(clamp01(u / 0.22));
            const down = smooth(clamp01((1 - u) / 0.22));
            height = alt * Math.min(up, down);
            if (info.token === 'jet') pitch = (u < 0.25 ? -10 * (1 - u / 0.25) : 0) + (u > 0.8 ? 8 * ((u - 0.8) / 0.2) : 0);
            else {
              pitch = 14 * Math.min(1, speed / 18); // nose down to fly forward
              rotor = 30;
            }
            t.trailClock += dt;
            if (info.token === 'jet' && t.trailClock > 0.035 && height > size * 0.4) {
              t.trailClock = 0;
              const back = (heading + 180) * D2R;
              for (const side of [-1, 1]) {
                const sx = Math.cos(back) * size * 0.45 + Math.cos(back + Math.PI / 2) * side * size * 0.18;
                const sz = Math.sin(back) * size * 0.45 + Math.sin(back + Math.PI / 2) * side * size * 0.18;
                this.puff(targetX + sx, height + size * 0.25, targetZ + sz, { n: 1, size: size * 0.12, spread: 2, up: 0, life: 0.6, opacity: 0.7, color: '#ffffff' });
              }
            }
          }
          // Banking into turns, from how fast the heading is changing.
          const turnRate = (t.heading.v || 0) / 360; // turns per second
          bank += Math.max(-1, Math.min(1, turnRate)) * (info.token === 'jet' ? 70 : info.token === 'helicopter' ? 30 : info.token === 'car' ? -14 : -10);
          if (u >= 1) {
            // Settle into the resting slot.
            const k = clamp01((el - trip.pre - trip.dur) / trip.post);
            targetX = lerp(this.wx(lastPt.x), this.wx(info.x), smooth(k));
            targetZ = lerp(this.wz(lastPt.y), this.wz(info.y), smooth(k));
            heading = near(t.heading.x, info.facing);
            if (!trip.landed) this.land(t, trip, false);
          }
        }
        t.px.x = targetX;
        t.pz.x = targetZ;
      }
      if (el >= trip.pre + trip.dur + trip.post) {
        t.trip = null;
        trip.onDone?.();
      }
    } else {
      spring(t.px, targetX, dt, 4, 0.8);
      spring(t.pz, targetZ, dt, 4, 0.8);
    }

    // Heading follows with a little overshoot (follow-through on corners).
    if (spin) {
      t.heading.x = heading;
      t.heading.v = 0;
    } else spring(t.heading, near(t.heading.x, heading), dt, trip ? 5 : 3, trip ? 0.55 : 0.7);
    spring(t.pitch, pitch, dt, 5, 0.5);
    spring(t.bank, bank, dt, 4, 0.45);
    spring(t.sq, 1, dt, 5.5, 0.28);
    t.rotorSpeed = lerp(t.rotorSpeed, rotor, Math.min(1, dt * 3));

    // Idle life: the token whose turn it is breathes and bobs; others barely sway.
    const breathe = info.current && !trip ? Math.sin(idle * 0.42) * 0.045 : 0;
    const hover = info.current && !trip && info.token !== 'car' ? (Math.sin(idle * 0.42) * 0.5 + 0.5) * size * 0.12 : 0;
    const shipRock = info.token === 'ship' && !trip ? Math.sin(idle * 0.3) * 4 : 0;

    t.root.position.set(t.px.x, 0, t.pz.x);
    t.root.rotation.y = -t.heading.x * D2R;
    t.lift.position.y = height + hover;
    t.lift.rotation.z = -t.pitch.x * D2R; // positive pitch = nose down
    t.lift.rotation.x = (t.bank.x + shipRock) * D2R;
    const sq = t.sq.x + breathe;
    t.squash.scale.set(1 / Math.sqrt(Math.max(0.3, sq)), sq, 1 / Math.sqrt(Math.max(0.3, sq)));

    const rotorObj = t.model.userData.rotor as THREE.Object3D | undefined;
    if (rotorObj) rotorObj.rotation.y += t.rotorSpeed * dt;
    const tailRotor = t.model.userData.tailRotor as THREE.Object3D | undefined;
    if (tailRotor) tailRotor.rotation.z += t.rotorSpeed * 1.6 * dt;
    const wheels = t.model.userData.wheels as THREE.Object3D[] | undefined;
    if (wheels) for (const w of wheels) w.rotation.y += wheelSpin * dt;

    // Current-turn ring: pulses outward on the ground.
    const ring = t.ring;
    ring.visible = info.current && !trip;
    if (ring.visible) {
      const k = ((this.now / 1000 + t.phase) % 1.6) / 1.6;
      ring.scale.setScalar(size * (0.85 + k * 0.6));
      (ring.material as THREE.MeshBasicMaterial).opacity = 0.85 * (1 - k);
    }
  }

  private land(t: Tok, trip: Trip, heavy: boolean) {
    trip.landed = true;
    const size = t.info.size;
    t.sq.v -= heavy ? 9 : 5;
    const x = t.root.position.x;
    const z = t.root.position.z;
    this.puff(x, 3, z, { n: heavy ? 12 : 8, ring: true, size: size * 0.28, spread: size * (heavy ? 3 : 2), up: 4, life: heavy ? 0.8 : 0.6 });
    this.onLand?.(heavy);
  }
  onLand?: (heavy: boolean) => void;

  private stepBuilds(dt: number) {
    this.builds = this.builds.filter((b) => {
      const el = (this.now - b.start) / 1000;
      if (el < 0) return true;
      const g = b.group;
      const [walls, door, win1, win2, roof, chimney, badge] = [
        b.parts[0],
        b.parts[3],
        b.parts[4],
        b.parts[5],
        b.parts[1],
        b.parts[2],
        b.parts[6],
      ];
      const once = (key: string, fn: () => void) => {
        if (!b.marks.has(key)) {
          b.marks.add(key);
          fn();
        }
      };
      const S = b.size;
      const X = this.wx(b.x);
      const Z = this.wz(b.z);
      const pop = (k: number) => {
        // Overshooting pop-in: 0 → 1.18 → 0.94 → 1.
        if (k <= 0) return 0;
        if (k >= 1) return 1;
        return 1 + Math.sin(k * Math.PI * 1.5) * Math.exp(-k * 3.2) * 0.5 - (1 - k) ** 6;
      };
      if (b.up) {
        // Quick construction: walls rise out of the ground, door and windows pop on, the roof
        // drops and lands with a squash, chimney pops, puffs smoke, level badge spins on.
        const wk = clamp01(el / 0.24);
        walls.visible = wk > 0;
        walls.scale.set(1 + (1 - wk) * 0.15, Math.max(0.001, pop(wk)), 1 + (1 - wk) * 0.15);
        walls.position.y = 0.25 * walls.scale.y;
        once('walls', () => {
          b.sound('pop');
          this.puff(X, 2, Z, { n: 8, ring: true, size: S * 0.22, spread: S * 1.6, up: 3, life: 0.5, color: '#e6dccb' });
        });
        [door, win1, win2].forEach((p, i) => {
          const k = clamp01((el - 0.2 - i * 0.05) / 0.16);
          p.visible = k > 0;
          p.scale.setScalar(Math.max(0.001, pop(k)));
        });
        const rk = clamp01((el - 0.3) / 0.22);
        roof.visible = rk > 0;
        const fall = 1 - rk * rk;
        roof.position.y = 0.7 + fall * 1.6;
        roof.rotation.z = fall * 0.4;
        if (rk >= 1) {
          once('roof', () => {
            b.sound('thud');
            b.onImpact?.();
            this.puff(X, S * 0.45, Z, { n: 10, ring: true, size: S * 0.3, spread: S * 2.2, up: 6, life: 0.7 });
            this.puff(X, 2, Z, { n: 6, size: S * 0.2, spread: S * 1.5, up: 12, life: 0.6, color: '#d8cdb8' });
          });
          const k = clamp01((el - 0.52) / 0.4);
          const sq = 1 - Math.sin(k * Math.PI * 2.5) * Math.exp(-k * 5) * 0.35;
          roof.scale.set(1 / Math.sqrt(sq), sq, 1 / Math.sqrt(sq));
          walls.scale.y = lerp(1, sq, 0.5);
          walls.position.y = 0.25 * walls.scale.y;
          roof.position.y = 0.5 * walls.scale.y + 0.2 * sq;
        }
        const ck = clamp01((el - 0.58) / 0.16);
        chimney.visible = ck > 0;
        chimney.scale.setScalar(Math.max(0.001, pop(ck)));
        if (ck >= 1) {
          b.smokeClock += dt;
          if (b.smokeClock > 0.12 && el < 1.5) {
            b.smokeClock = 0;
            const c = new THREE.Vector3();
            chimney.getWorldPosition(c);
            this.puff(c.x, c.y + S * 0.1, c.z, { n: 1, size: S * 0.16, spread: S * 0.15, up: S * 0.9, life: 0.9, opacity: 0.8, color: '#f0ece6' });
          }
        }
        const bk = clamp01((el - 0.7) / 0.25);
        badge.visible = bk > 0;
        badge.scale.setScalar(Math.max(0.001, pop(bk)));
        badge.rotation.z = Math.PI / 2 + (1 - bk) * Math.PI * 2;
        once('pop2', () => el > 0.7 && b.sound('pop'));
        // Hold, then tuck down into the cell's level pips.
        const out = clamp01((el - 1.45) / 0.3);
        if (out > 0) {
          const s = 1 - smooth(out);
          g.scale.set(b.size * (1 + out * 0.2) * Math.max(0.001, s), b.size * Math.max(0.001, s * (1 - out * 0.3)), b.size * Math.max(0.001, s));
        }
        if (el >= 1.75) {
          this.scene.remove(g);
          return false;
        }
      } else {
        // Knocked down a level: the roof slides off, the walls collapse into dust.
        const rk = clamp01(el / 0.45);
        roof.position.x = rk * rk * 0.9;
        roof.position.y = 0.7 + Math.sin(rk * Math.PI) * 0.3 - rk * rk * 0.6;
        roof.rotation.z = -rk * 1.4;
        once('crack', () => b.sound('down'));
        const wk = clamp01((el - 0.25) / 0.35);
        walls.scale.y = Math.max(0.001, 1 - smooth(wk));
        walls.position.y = 0.25 * walls.scale.y;
        [door, win1, win2, chimney, badge].forEach((p) => (p.visible = wk < 0.3));
        if (wk > 0.2) once('dust', () => this.puff(X, 3, Z, { n: 14, size: S * 0.3, spread: S * 2.4, up: 10, life: 0.9, color: '#b9a48a' }));
        roof.visible = rk < 1;
        if (el >= 1) {
          this.scene.remove(g);
          return false;
        }
      }
      return true;
    });
  }
}
