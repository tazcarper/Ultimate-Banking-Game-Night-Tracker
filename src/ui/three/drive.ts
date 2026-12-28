import * as THREE from 'three';
import { BOARD, COLOR_HEX, DEED_BY_ID } from '../../data/game';

/**
 * The street-level drive: the camera swoops from the normal view down to the kerb, follows the
 * token side-on along its street, then pulls back out to the board.
 *
 * Depth comes from real distance, not from sliding pictures. Each layer below stands at its own
 * distance from the camera, so everything passes at its own speed:
 *   1 bushes and a rail fence between the camera and the road (fastest)
 *   2 the road and the token
 *   3 things standing in each property's front yard
 *   4 the neighborhoods themselves
 *   5 the landscape in the middle of the board: shore, lake, woods, desert, mountains
 *   6 the far side of the board, seen from behind and enlarged so it reads as a skyline
 *   7 hills   8 clouds (slowest)
 *
 * PROTOTYPE: only the bottom side of the board (GO to Jail) so far. Nothing in the game uses it yet.
 */
export interface DriveStage {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  sun: THREE.DirectionalLight;
  hoods: Map<number, THREE.Mesh>;
  /** The token's model, with its `userData.wheels`. */
  model: THREE.Object3D;
  /** The inner landscape, sized to the board. */
  land: THREE.Mesh;
  /** Board size in px. */
  w: number;
  h: number;
  /** Picture of the flat board, so the zoom starts and ends on the board the players know. */
  board: THREE.Texture;
}

const IN = 1.5;
const OUT = 1.6;
const PULL_AWAY = 1.1; // the token sets off while the camera is still coming down
const SKY = '#bfe3f7';
const clamp01 = (t: number) => Math.min(1, Math.max(0, t));
const smoother = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
/** Repeatable scatter, so the scenery is the same on every drive. */
const rand = (n: number) => {
  const s = Math.sin(n * 127.1 + 11.7) * 43758.5453;
  return s - Math.floor(s);
};

interface Shot {
  target: THREE.Vector3;
  /** Lean from straight down (rad), eye distance, and world height filling the frame. */
  lean: number;
  dist: number;
  frame: number;
}

export class StreetDrive {
  readonly duration: number;
  private root = new THREE.Group();
  private fades: THREE.MeshStandardMaterial[] = [];
  private mats = new Map<string, THREE.MeshStandardMaterial>();
  private dust: { m: THREE.Mesh; mat: THREE.MeshStandardMaterial }[] = [];
  private lane: number;
  private driveTime: number;
  private from: number;
  private to: number;
  private wheelR: number;
  private landY = 1;
  private farY = new Map<THREE.Mesh, number>();
  private fog = new THREE.Fog(SKY, 480, 2300);

  constructor(
    private s: DriveStage,
    fromX: number,
    toX: number,
    private size = 46,
  ) {
    this.from = fromX;
    this.to = toX;
    this.lane = s.h / 2 - 27;
    this.driveTime = Math.max(2.2, Math.abs(toX - fromX) / 118);
    this.duration = PULL_AWAY + this.driveTime + OUT * 0.75;
    this.wheelR = size * 0.122;
    this.build();
    s.scene.add(this.root);
    // The far side of the board.
    for (const [space, m] of s.hoods) if (space > 9) this.farY.set(m, m.scale.y);
  }

  private mat(color: string) {
    let m = this.mats.get(color);
    if (!m) {
      m = new THREE.MeshStandardMaterial({ color, roughness: 0.85, transparent: true });
      this.mats.set(color, m);
      this.fades.push(m);
    }
    return m;
  }
  private put(geo: THREE.BufferGeometry, color: string, x: number, y: number, z: number, shadow = true) {
    const m = new THREE.Mesh(geo, this.mat(color));
    m.position.set(x, y, z);
    m.castShadow = shadow;
    m.receiveShadow = true;
    this.root.add(m);
    return m;
  }
  private slab(w: number, d: number, color: string, x: number, y: number, z: number) {
    const m = this.put(new THREE.PlaneGeometry(w, d), color, x, y, z, false);
    m.rotation.x = -Math.PI / 2;
    return m;
  }
  private bush(x: number, z: number, r: number, color: string) {
    this.put(new THREE.SphereGeometry(r, 10, 8), color, x, r * 0.55, z);
    this.put(new THREE.SphereGeometry(r * 0.7, 10, 8), color, x + r * 0.9, r * 0.4, z + r * 0.2);
  }
  private lamp(x: number, z: number, h: number, banner?: string) {
    this.put(new THREE.CylinderGeometry(h * 0.012, h * 0.02, h, 8), '#2b3140', x, h / 2, z);
    this.put(new THREE.BoxGeometry(h * 0.2, h * 0.018, h * 0.02), '#2b3140', x - h * 0.09, h, z);
    this.put(new THREE.SphereGeometry(h * 0.035, 10, 8), '#ffe9a8', x - h * 0.18, h * 0.975, z);
    if (banner) this.put(new THREE.BoxGeometry(h * 0.12, h * 0.26, 0.6), banner, x + h * 0.075, h * 0.72, z);
  }

  private build() {
    const { w, h, board } = this.s;
    const edge = h / 2;
    // The board as the players know it. The painted ground below fades in over it.
    const flat = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: board, toneMapped: false }));
    flat.rotation.x = -Math.PI / 2;
    flat.position.y = -0.6;
    this.root.add(flat);

    // Ground: park, pavement, road, near verge.
    this.slab(9000, 5000, '#93b06a', 0, -0.4, edge - 60 - 2500);
    this.slab(9000, 9, '#d5cfc2', 0, 0.1, edge - 56);
    this.slab(9000, 72, '#4a505c', 0, 0, edge - 16);
    this.slab(9000, 9, '#d5cfc2', 0, 0.1, edge + 24);
    this.slab(9000, 700, '#7fb562', 0, 0, edge + 378);
    for (let i = -50; i < 50; i++) this.slab(13, 1.3, '#f4d35e', i * 28, 0.2, edge - 12);

    // 3: each property's front yard, and lamp posts flying its color.
    const cell = (w - 8) / 10.7;
    for (let i = 1; i < 9; i++) {
      const space = BOARD[i];
      const x = w / 2 - 4 - cell * 1.35 - cell * (i - 0.5);
      const color = space.kind === 'property' ? COLOR_HEX[DEED_BY_ID[space.deed].color] : space.kind === 'event' ? '#f5c84c' : '#56b4e9';
      this.lamp(x + cell * 0.48, edge - 55, 38, color);
      const z = edge - 62;
      if (i % 3 === 0) {
        // Mailbox
        this.put(new THREE.BoxGeometry(1, 7, 1), '#7a5a3c', x - 12, 3.5, z + 3);
        this.put(new THREE.BoxGeometry(5, 3.4, 3), color, x - 12, 8, z + 3);
      } else if (i % 3 === 1) {
        // Fire hydrant
        this.put(new THREE.CylinderGeometry(1.5, 1.8, 6, 10), '#d8372f', x + 16, 3, z + 4);
        this.put(new THREE.SphereGeometry(1.7, 10, 8), '#d8372f', x + 16, 6, z + 4);
      } else {
        // Bench
        this.put(new THREE.BoxGeometry(14, 1, 4), '#a8703f', x - 14, 4, z + 2);
        this.put(new THREE.BoxGeometry(14, 4, 0.8), '#a8703f', x - 14, 7, z);
        for (const s of [-5, 5]) this.put(new THREE.BoxGeometry(1, 4, 3), '#2b3140', x - 14 + s, 2, z + 2);
      }
      this.bush(x + 4, z + 1, 2.6, '#4f8a45');
    }

    // 1: between the camera and the road.
    for (let i = -9; i < 10; i++) {
      this.bush(i * 97 + rand(i) * 40, edge + 92 + rand(i + 50) * 26, 7 + rand(i + 9) * 4, i % 2 ? '#3f7f45' : '#5c9a4d');
      this.bush(i * 151 + rand(i + 20) * 60, edge + 178, 9 + rand(i + 3) * 4, '#356b3b');
    }

    // A low rail fence, streaking past below the token.
    for (let i = -40; i < 41; i++) {
      this.put(new THREE.BoxGeometry(1.8, 8, 1.8), '#f3efe4', i * 22, 4, edge + 66);
      for (const y of [3, 6.4]) this.put(new THREE.BoxGeometry(22, 1.2, 0.8), '#f3efe4', i * 22 + 11, y, edge + 66);
    }

    // 5: the landscape, already part of the scene.
    this.landY = this.s.land.scale.y;

    // 7 and 8: hills and clouds.
    for (let i = -9; i < 10; i++) {
      const hill = this.put(new THREE.SphereGeometry(1, 24, 12), i % 2 ? '#7fae8a' : '#92bd97', i * 290 + rand(i) * 120, -40, -h / 2 - 620 - rand(i + 4) * 260, false);
      hill.scale.set(330, 190 + rand(i + 8) * 130, 120);
      hill.receiveShadow = false;
    }
    const cloudMat = new THREE.MeshBasicMaterial({ color: '#ffffff', fog: false, transparent: true, opacity: 0.92 });
    for (let i = -7; i < 8; i++) {
      const g = new THREE.Group();
      for (const [x, y, r] of [[-46, 0, 30], [0, 12, 44], [48, 2, 32], [84, -6, 20]]) {
        const p = new THREE.Mesh(new THREE.SphereGeometry(r, 14, 10), cloudMat);
        p.position.set(x, y, 0);
        p.scale.y = 0.62;
        g.add(p);
      }
      g.position.set(i * 370 + rand(i) * 160, 430 + rand(i + 2) * 190, -h / 2 - 1150);
      g.scale.setScalar(1 + rand(i + 6) * 0.6);
      g.userData.cloud = true;
      this.root.add(g);
    }
    // Dust kicked up behind the rear wheels.
    for (let i = 0; i < 18; i++) {
      const mat = new THREE.MeshStandardMaterial({ color: '#e9e3d6', transparent: true, depthWrite: false });
      const m = new THREE.Mesh(new THREE.SphereGeometry(1, 9, 7), mat);
      this.root.add(m);
      this.dust.push({ m, mat });
    }
  }

  /** Distance driven (0..1) at time t: a brisk launch, a cruise, and firm braking. */
  private along(t: number) {
    const u = clamp01((t - PULL_AWAY) / this.driveTime);
    const [a, b] = [0.22, 0.2];
    const v = 1 / (1 - a / 2 - b / 2);
    if (u < a) return (v * u * u) / (2 * a);
    if (u <= 1 - b) return v * (u - a / 2);
    const k = 1 - u;
    return 1 - (v * k * k) / (2 * b);
  }
  private x(t: number) {
    return lerp(this.from, this.to, this.along(t));
  }
  /** Height of the road surface: small steady roughness, plus a bump at every property line. */
  private road(x: number) {
    const cell = this.s.w / 10.7;
    const seam = ((x / cell) % 1 + 1) % 1;
    return 0.16 * Math.sin(x * 0.55) + 0.12 * Math.sin(x * 1.27 + 1) + 1.5 * Math.exp(-(((seam - 0.5) * cell) ** 2) / 7);
  }

  /** Pose everything for `t` seconds into the drive, at a camera of the given width / height. */
  frame(t: number, aspect: number, home: Shot) {
    const { s, size } = this;
    const near = smoother(clamp01(t / IN)) * (1 - smoother(clamp01((t - (this.duration - OUT)) / OUT)));
    const x = this.x(t);
    const dt = 1 / 120;
    const v = (this.x(t + dt) - this.x(t - dt)) / (2 * dt); // px per second, negative = leftwards
    const acc = (this.x(t + dt) - 2 * x + this.x(t - dt)) / (dt * dt);
    const dir = Math.sign(this.to - this.from);

    // Token: each axle rides the road, so the body rises and rocks over every bump. The body lags
    // a little behind the wheels, as on real springs, squats on launch and dives on braking.
    const axle = size * 0.29;
    const lag = v * 0.035;
    const front = this.road(x + dir * axle - lag);
    const rear = this.road(x - dir * axle - lag);
    const pitch = Math.atan2(front - rear, axle * 2) * 0.9 + clamp01(Math.abs(v) / 20) * 0.0009 * acc * dir;
    const model = s.model;
    model.position.set(x, (front + rear) * 0.5 + Math.sin(t * 34) * 0.07, this.lane);
    model.rotation.set(Math.sin(t * 9.3) * 0.006 * clamp01(Math.abs(v) / 60), dir < 0 ? Math.PI : 0, pitch, 'YXZ');
    model.scale.setScalar(size);
    const wheels = model.userData.wheels as THREE.Object3D[] | undefined;
    wheels?.forEach((o) => (o.rotation.y = -Math.abs(x - this.from) / this.wheelR));

    this.dust.forEach(({ m, mat }, i) => {
      const life = 0.75;
      const born = t - (((t + (i / this.dust.length) * life) % life) + life) % life;
      const age = t - born;
      const speed = Math.abs(this.x(born + dt) - this.x(born - dt)) / (2 * dt);
      const launch = Math.exp(-(((born - PULL_AWAY - 0.15) / 0.35) ** 2));
      const brake = Math.exp(-(((born - PULL_AWAY - this.driveTime + 0.35) / 0.35) ** 2));
      const k = age / life;
      m.position.set(this.x(born) - dir * (size * 0.42 + k * 9), 1 + k * 7, this.lane + (rand(i) - 0.3) * size * 0.4);
      m.scale.setScalar(1 + k * 5);
      mat.opacity = near * (1 - k) * clamp01(speed / 40) * (0.1 + 0.6 * Math.max(launch, brake));
    });

    // Scenery fades in as the camera comes down. The far side grows into a skyline.
    this.fades.forEach((m) => (m.opacity = smoother(clamp01((near - 0.6) / 0.3))));
    this.root.traverse((o) => {
      if (o.userData.cloud) o.visible = near > 0.6;
    });
    for (const [m, y] of this.farY) m.scale.y = y * lerp(1, 2.6, near);
    s.land.scale.y = this.landY * lerp(1, 1.5, near);
    this.fog.near = lerp(20000, 480, near ** 0.2);
    this.fog.far = lerp(40000, 2300, near ** 0.2);
    s.scene.fog = this.fog;

    // Camera: a little ahead of the token, breathing with the road.
    const look = clamp01(Math.abs(v) / 110);
    const street: Shot = {
      target: new THREE.Vector3(x + dir * 26 * look, 33 + this.road(x) * 0.25, this.lane),
      lean: 1.535,
      dist: 400,
      frame: 128,
    };
    const cam = s.camera;
    const lean = lerp(home.lean, street.lean, near);
    const dist = Math.exp(lerp(Math.log(home.dist), Math.log(street.dist), near));
    const frame = Math.exp(lerp(Math.log(home.frame), Math.log(street.frame), near));
    const target = home.target.clone().lerp(street.target, 1 - (1 - near) ** 1.6);
    cam.up.set(0, 0, -1);
    cam.position.set(target.x, target.y + Math.cos(lean) * dist, target.z + Math.sin(lean) * dist);
    cam.fov = (2 * Math.atan(frame / 2 / dist) * 180) / Math.PI;
    cam.aspect = aspect;
    cam.near = dist * 0.2;
    cam.far = dist + 4200;
    cam.lookAt(target);
    cam.updateProjectionMatrix();

    // Shadows follow the token, tight and sharp up close.
    const reach = lerp(s.w * 0.75, 300, near);
    const c = s.sun.shadow.camera;
    c.left = c.bottom = -reach;
    c.right = c.top = reach;
    c.near = 1;
    c.far = s.w * 2.5;
    c.updateProjectionMatrix();
    s.sun.target.position.set(lerp(0, x, near), 0, lerp(0, this.lane - 60, near));
    s.sun.position.copy(s.sun.target.position).add(new THREE.Vector3(-0.42, 0.8, lerp(-0.25, 0.42, near)).multiplyScalar(s.w));
  }
}
