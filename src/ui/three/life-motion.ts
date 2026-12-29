import * as THREE from 'three';
import type { Rig } from './life-models';

/**
 * How everything alive in the landscape moves. Each function poses a rig's parts for one moment in time and
 * remembers nothing, so any time and any amount can be asked for in any order. The rig itself (where it stands,
 * which way it faces, how big it is) belongs to the caller and is only read here.
 *
 * Models face +x with y up, so: a limb swings forward with +z rotation, a body leans forward with -z, and +x
 * rotation leans towards their right (+z). Give each of a group its own offset in `t`, or they move in step.
 */
const { sin, cos, abs, max, min, PI } = Math;
const TAU = PI * 2;
const clamp = (v: number, a = 0, b = 1) => min(b, max(a, v));
const lerp = THREE.MathUtils.lerp;
const ease = (a: number, b: number, v: number) => {
  const t = clamp((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const frac = (v: number) => v - Math.floor(v);
/** Now and then: mostly 0, with a smooth bump to 1 lasting `share` of every `period` seconds. */
const blip = (t: number, period: number, share: number) => {
  const u = frac(t / period) / share;
  return u < 1 ? sin(PI * u) ** 2 : 0;
};

// ---------------------------------------------------------------- parts
interface Rest {
  p: THREE.Vector3;
  q: THREE.Quaternion;
  s: THREE.Vector3;
  /** The joint, seen from the whole rig. */
  at: THREE.Vector3;
  /** What it hangs from: the rig's main part, the rig itself, or some other part. */
  on: 'main' | 'rig' | 'part';
  box: THREE.Box3;
}
const rests = new WeakMap<Rig, Record<string, Rest>>();
/** Every part as it was built, noted the first time a rig is posed. */
function rest(r: Rig, main: string) {
  let all = rests.get(r);
  if (all) return all;
  all = {};
  const inside = (o: THREE.Object3D | null, of: THREE.Object3D): boolean => !!o && (o === of || inside(o.parent, of));
  const parts = Object.values(r.parts);
  for (const [name, o] of Object.entries(r.parts)) {
    const at = new THREE.Vector3();
    for (let n: THREE.Object3D | null = o; n && n !== r; n = n.parent) {
      n.updateMatrix();
      at.applyMatrix4(n.matrix);
    }
    const box = new THREE.Box3();
    o.traverse((c) => {
      const g = (c as THREE.Mesh).geometry;
      if (!g || (c !== o && parts.includes(c))) return;
      g.computeBoundingBox();
      box.union(g.boundingBox!);
    });
    const nested = parts.some((q) => q !== o && q !== r.parts[main] && inside(o.parent, q));
    all[name] = { p: o.position.clone(), q: o.quaternion.clone(), s: o.scale.clone(), at, on: nested ? 'part' : inside(o.parent, r.parts[main]) ? 'main' : 'rig', box };
  }
  rests.set(r, all);
  return all;
}

const eul = new THREE.Euler();
const turn = new THREE.Quaternion();
const back = new THREE.Quaternion();
const move = new THREE.Vector3();
/** The main part first: turned by x, y, z (radians), moved, and squashed (sy taller, both sides thinner). */
function main(r: Rig, name: string, x = 0, y = 0, z = 0, dx = 0, dy = 0, dz = 0, sy = 1) {
  const o = r.parts[name];
  const b = rest(r, name)[name];
  o.quaternion.setFromEuler(eul.set(x, y, z, 'YZX')).multiply(b.q);
  o.position.copy(b.p).add(move.set(dx, dy, dz));
  const side = 1 / Math.sqrt(sy);
  o.scale.set(b.s.x * side, b.s.y * sy, b.s.z * side);
}
/**
 * Then what is attached to it. The joint stays on the main part, however the rig is nested. With `free` the turn
 * is seen from the rig, not the main part, which is what legs on the ground need.
 */
function attach(r: Rig, on: string, name: string, x = 0, y = 0, z = 0, dx = 0, dy = 0, dz = 0, free = false, order: THREE.EulerOrder = 'XYZ') {
  const o = r.parts[name];
  if (!o) return;
  const all = rest(r, on);
  const [b, m, body] = [all[name], all[on], r.parts[on]];
  turn.setFromEuler(eul.set(x, y, z, order));
  move.set(dx, dy, dz);
  back.copy(m.q).invert().premultiply(body.quaternion);
  if (b.on === 'rig') {
    o.position.copy(b.at).sub(m.p);
    if (!free) o.position.add(move);
    o.position.applyQuaternion(back).add(body.position);
    if (free) o.position.add(move);
    if (!free) turn.premultiply(back);
  } else {
    if (free && b.on === 'main') {
      back.invert();
      turn.premultiply(back);
      move.applyQuaternion(back);
    }
    o.position.copy(b.p).add(move);
  }
  o.quaternion.copy(turn).multiply(b.q);
  o.scale.copy(b.s);
}

// ---------------------------------------------------------------- people
/** A whole figure. Angles in radians, lengths in leg lengths. Arms: `Z` forward, `X` out from the side. `up` bends a knee, by how much shorter that makes the leg. */
const STAND = {
  lean: 0, roll: 0, twist: 0, dx: 0, dy: 0, dz: 0, tall: 1,
  headX: 0, headY: 0, headZ: 0,
  legL: 0, legR: 0, upL: 0, upR: 0, outL: 0, outR: 0, slideL: 0, slideR: 0,
  armLZ: 0.1, armRZ: 0.1, armLX: 0, armRX: 0,
};
type Pose = typeof STAND;
const pose = (p: Partial<Pose>): Pose => ({ ...STAND, ...p });
const mix = (a: Pose, b: Pose, k: number): Pose => {
  if (k <= 0) return a;
  if (k >= 1) return b;
  const out = { ...a };
  for (const key of Object.keys(a) as (keyof Pose)[]) out[key] = lerp(a[key], b[key], k);
  return out;
};
const leg = (r: Rig) => rest(r, 'body').legL.at.y;

function show(r: Rig, p: Pose) {
  const H = leg(r);
  main(r, 'body', p.roll, p.twist, p.lean, p.dx * H, p.dy * H, p.dz * H, p.tall);
  attach(r, 'body', 'head', p.headX, p.headY, p.headZ);
  attach(r, 'body', 'legL', p.outL, 0, p.legL, p.slideL * H, 0, 0, true);
  attach(r, 'body', 'legR', -p.outR, 0, p.legR, p.slideR * H, 0, 0, true);
  // Thigh forward, shin back by twice as much, and the foot level with where the leg points.
  for (const [side, up] of [['L', p.upL], ['R', p.upR]] as const) {
    const bend = Math.acos(1 - clamp(up, 0, 0.7));
    r.parts[`leg${side}`].rotateZ(bend);
    r.parts[`shin${side}`].rotation.z = -2 * bend;
    r.parts[`foot${side}`].rotation.z = bend;
  }
  attach(r, 'body', 'armL', p.armLX, 0, p.armLZ);
  attach(r, 'body', 'armR', -p.armRX, 0, p.armRZ);
  // An elbow is never quite straight, and folds as the arm comes forward.
  for (const [side, z] of [['L', p.armLZ], ['R', p.armRZ]] as const) r.parts[`fore${side}`].rotation.z = 0.18 + 0.75 * ease(-0.2, 1.3, z) * (1 - ease(1.6, 2.3, abs(z)));
}

/** Standing about: breathing, shifting weight, and a look to one side now and then. */
function idle(t: number): Pose {
  const breath = sin(t * 2.1);
  const look = blip(t, 5.3, 0.4) - blip(t + 2.9, 7.1, 0.35);
  return pose({
    tall: 1 + breath * 0.022, roll: sin(t * 0.8) * 0.045, twist: look * 0.18, lean: -0.02,
    headY: look * 0.7, headX: sin(t * 0.8 - 0.5) * -0.04, headZ: breath * 0.03,
    armLX: breath * 0.04, armRX: breath * 0.04, armLZ: 0.08 + sin(t * 0.8) * 0.06, armRZ: 0.08 - sin(t * 0.8) * 0.06,
  });
}
function walking(t: number): Pose {
  const a = t * 9.2;
  const [s, c] = [sin(a), cos(a)];
  const swing = 0.62 * s;
  return pose({
    // Rigid legs, so the hips sink as the feet part: that is the bounce in the step.
    legL: swing, legR: -swing, upL: max(0, c) * 0.2, upR: max(0, -c) * 0.2,
    dy: cos(swing) - 1 + 0.05 * c * c, tall: 1 + 0.045 * cos(2 * a - 0.5),
    lean: -0.13 + 0.05 * cos(2 * a + 0.6), roll: 0.13 * c, twist: 0.3 * s,
    headY: -0.24 * s, headX: -0.1 * cos(a - 0.4), headZ: 0.08 + 0.07 * cos(2 * a - 0.9),
    // Arms trail a beat behind the opposite leg.
    armLZ: 0.12 - 0.95 * sin(a - 0.3), armRZ: 0.12 + 0.95 * sin(a - 0.3),
    armLX: 0.08 + 0.1 * c, armRX: 0.08 - 0.1 * c,
  });
}
function running(t: number): Pose {
  const a = t * 12.5;
  const [s, c] = [sin(a), cos(a)];
  return pose({
    legL: 0.98 * s + 0.08, legR: -0.98 * s + 0.08, upL: max(0, c) * 0.4, upR: max(0, -c) * 0.4,
    dy: -0.08 + 0.34 * s * s, tall: 1 + 0.08 * -cos(2 * a + 0.5),
    lean: -0.36 + 0.07 * cos(2 * a), roll: 0.12 * c, twist: 0.42 * s,
    headY: -0.34 * s, headX: -0.08 * c, headZ: 0.26 + 0.1 * cos(2 * a - 0.9),
    armLZ: 0.4 - 1.3 * sin(a - 0.25), armRZ: 0.4 + 1.3 * sin(a - 0.25),
    armLX: 0.2 + 0.14 * c, armRX: 0.2 - 0.14 * c,
  });
}
const gait = (t: number, pace: number) =>
  pace > 1 ? mix(walking(t), running(t), ease(1, 1.5, pace)) : mix(idle(t), walking(t), clamp(pace));

/** `pace` 0 stands and breathes, 1 walks, 1.5 and up runs. The step's bounce is included. */
export function walk(r: Rig, t: number, pace: number) {
  show(r, gait(t, pace));
}

/** Hopping for joy: dip, spring, arms flung out and up, a soft landing. */
export function cheer(r: Rig, t: number, amount: number) {
  const u = frac(t / 0.72);
  const air = u > 0.3 && u < 0.86 ? sin((PI * (u - 0.3)) / 0.56) : 0;
  // Down before the jump, and again on landing.
  const dip = sin(PI * clamp(u / 0.3)) + 0.7 * sin(PI * clamp((u - 0.86) / 0.14));
  const fling = 0.5 - 0.5 * cos(TAU * (u - 0.1));
  const wag = sin((t * TAU) / 0.72 / 2);
  const joy = pose({
    dy: 0.62 * air - 0.24 * dip, upL: 0.24 * dip + 0.12 * air, upR: 0.24 * dip + 0.12 * air,
    tall: 1 + 0.12 * air - 0.13 * dip, lean: -0.22 * dip + 0.08 * air, roll: 0.13 * wag,
    legL: -0.45 * air * (0.6 + 0.4 * wag), legR: -0.45 * air * (0.6 - 0.4 * wag), outL: 0.3 * air, outR: 0.3 * air,
    headZ: 0.28 - 0.3 * dip, headX: -0.16 * wag,
    armLX: 0.95 + 0.85 * fling + 0.2 * wag, armRX: 0.95 + 0.85 * fling - 0.2 * wag, armLZ: 0.25, armRZ: 0.25,
  });
  show(r, mix(idle(t), joy, clamp(amount)));
}

/** Dancing on the spot: hips from side to side, a bounce on every beat, and the arms pumping up in turn. `beat` is in beats. */
export function dance(r: Rig, beat: number, amount: number) {
  const a = beat * PI;
  const [s, bounce] = [sin(a), abs(cos(a))];
  const up = (v: number) => 0.7 + 1.5 * ease(-0.5, 0.9, v);
  const groove = pose({
    dy: -0.14 * bounce, upL: 0.14 * bounce + 0.16 * max(0, s), upR: 0.14 * bounce + 0.16 * max(0, -s), dz: 0.22 * s,
    tall: 1 + 0.07 * (1 - bounce), roll: 0.24 * s, twist: 0.45 * s, lean: -0.08,
    headX: -0.24 * s, headZ: 0.12 * bounce, outL: 0.16, outR: 0.16,
    armLX: up(s), armRX: up(-s), armLZ: 0.5, armRZ: 0.5,
  });
  show(r, mix(idle(beat), groove, clamp(amount)));
}

/** On a low seat, legs out in front, hands on knees. The seat is 0.0085 above the rig's origin, as in the rowboat. */
const SIT = pose({ dy: -0.3, legL: 1.3, legR: 1.3, outL: 0.1, outR: 0.1, lean: 0.03, armLZ: 0.75, armRZ: 0.75, armLX: -0.2, armRX: -0.2 });
export function sit(r: Rig) {
  show(r, SIT);
}

const spot = new THREE.Vector3();
const m1 = new THREE.Matrix4();
/** A point on another rig, seen from `r`. The answer is overwritten by the next call. Both hang from the same parent, or `other` carries `r`. */
function seen(r: Rig, other: Rig, x: number, y: number, z: number) {
  spot.set(x, y, z);
  if (r.parent !== other) {
    other.updateMatrix();
    spot.applyMatrix4(other.matrix);
  }
  r.updateMatrix();
  return spot.applyMatrix4(m1.copy(r.matrix).invert());
}
const arm = new THREE.Vector3();
/** Point an arm so its hand lands on `to` (in the rig's space). It stretches a little if it must. */
function reach(r: Rig, name: 'armL' | 'armR', to: THREE.Vector3, k: number) {
  if (k <= 0) return;
  const all = rest(r, 'body');
  const [b, body] = [all[name], r.parts.body];
  arm.copy(to).sub(body.position).applyQuaternion(back.copy(body.quaternion).invert());
  arm.sub(move.copy(b.at).sub(all.body.p));
  const long = arm.length() || 1;
  // Where the hand is on the arm as built: near its low, outer end.
  move.set(0.002, b.box.min.y * 0.8, (name === 'armL' ? b.box.min.z : b.box.max.z) * 0.7);
  const built = move.length();
  const o = r.parts[name];
  turn.setFromUnitVectors(move.divideScalar(built), arm.divideScalar(long));
  if (b.on === 'rig') turn.premultiply(body.quaternion);
  o.quaternion.slerp(turn.multiply(b.q), k);
  o.scale.copy(b.s).multiplyScalar(lerp(1, clamp(long / built, 0.8, 1.35), k));
}

/**
 * Oars and rower as one. `amount` 0 lays the oars back along the hull and frees the hands. Place both rigs first:
 * the hands go to the oars' handles from wherever the rower sits. Good seats are x = 0 facing the bow, or x = 0.0145
 * facing the stern, as rowers really do (times the boat's scale).
 */
export function rowing(boat: Rig, rower: Rig, t: number, amount: number) {
  const k = clamp(amount);
  const u = frac(t / 1.7);
  // Quick bite, long pull with the blades under, then a lazier swing forward with them flat and high.
  const pull = ease(0.02, 0.46, u) - ease(0.5, 1, u);
  const sweep = lerp(-1.2, 0.72 - 1.44 * pull, k);
  const under = ease(-0.04, 0.05, u) * (1 - ease(0.42, 0.52, u)) + ease(0.96, 1.05, u);
  const dip = lerp(0.06, lerp(-0.2, 0.3, under), k);
  const flat = lerp(0, 1 - under, k);
  const surge = sin(TAU * (u - 0.2));
  main(boat, 'hull', 0, 0, 0.025 * surge * k, 0, 0, 0);
  attach(boat, 'hull', 'oarL', -dip, -sweep, flat * 0.9, 0, 0, 0, false, 'YXZ');
  attach(boat, 'hull', 'oarR', dip, sweep, flat * 0.9, 0, 0, 0, false, 'YXZ');

  const parts = rest(boat, 'hull');
  const grip = (s: 1 | -1) => {
    const o = parts[s < 0 ? 'oarL' : 'oarR'];
    const inboard = s < 0 ? o.box.max.z : -o.box.min.z;
    const out = -s * max(0, inboard * 0.9);
    return seen(rower, boat, o.at.x + sin(s * sweep) * cos(dip) * out, o.at.y - sin(s * dip) * out, o.at.z + cos(sweep) * cos(dip) * out);
  };
  // The back follows the hands: folded over the knees when they are far, leaning away when they are close.
  const near = grip(1).x;
  const facing = near - seen(rower, boat, parts.oarR.at.x, parts.oarR.at.y, parts.oarR.at.z).x;
  const lean = clamp(facing / (max(0.001, -parts.oarR.box.min.z) * 0.6), -1, 1);
  show(rower, mix(SIT, pose({ ...SIT, lean: -0.12 - 0.42 * lean, headZ: 0.1 + 0.25 * lean, tall: 1 + 0.05 * surge }), k));
  // Facing the stern, the left hand is on the boat's right side.
  const cross = seen(rower, boat, 0, 0, 1).z - seen(rower, boat, 0, 0, 0).z < 0;
  reach(rower, 'armL', grip(cross ? 1 : -1), k);
  reach(rower, 'armR', grip(cross ? -1 : 1), k);
}

/**
 * Seated with a rod, both hands on its grip. Place both rigs first, the rod's origin about 0.011
 * ahead of the angler and 0.0185 up (times their scale). The hands
 * let go as the rod shrinks away. Returns the rod's angle above level.
 */
export function angle(r: Rig, rod: Rig, t: number, lift: number, tug: number): number {
  const [up, pull] = [clamp(lift), clamp(tug)];
  const shake = pull * (sin(t * 23) * 0.6 + sin(t * 37) * 0.4);
  const a = lerp(0.3, 1.25, up) - 0.16 * pull + shake * 0.09 + sin(t * 1.3) * 0.025;
  main(rod, 'rod', 0, shake * 0.06, a);
  const hold = rod.visible ? clamp(rod.scale.x / max(1e-6, r.scale.x)) : 0;
  const breath = sin(t * 2.1);
  show(r, mix(SIT, pose({
    ...SIT, lean: -0.1 + 0.36 * up + 0.14 * pull + shake * 0.05, twist: 0.08 + shake * 0.06, tall: 1 + breath * 0.02,
    legL: 1.3 + 0.12 * pull, legR: 1.3 + 0.12 * pull, headZ: -0.08 - 0.2 * up, headY: 0.35 * blip(t, 4.7, 0.4) * (1 - pull),
  }), hold));
  const [c, s] = [cos(a), sin(a)];
  reach(r, 'armR', seen(r, rod, 0.001 * c, 0.001 * s, 0.001), hold);
  reach(r, 'armL', seen(r, rod, 0.005 * c, 0.005 * s, -0.001), hold);
  return a;
}

/** `turn` 1 carves to their right and -1 to their left, leaning in with the skis on edge. `tuck` is the crouch. */
export function ski(r: Rig, turn: number, tuck: number) {
  const [s, k] = [clamp(turn, -1, 1), clamp(tuck)];
  const edge = s * lerp(0.62, 0.42, k);
  const crouch = 0.14 + 0.2 * abs(s) + 0.2 * k;
  const roll = edge * 0.8;
  // The hips tilt with the lean, so the inside knee bends more to keep both skis on the snow.
  const even = 0.25 * sin(roll);
  show(r, pose({
    // Hips swing inside the turn, the feet stay on the line.
    dz: sin(edge) * (1 - crouch), dy: cos(edge) * (1 - crouch) - 1 + 0.08 * abs(s), upL: crouch - even, upR: crouch + even,
    outL: edge, outR: -edge, slideL: 0.3 * s, slideR: -0.3 * s,
    roll, lean: -0.3 - 0.6 * k, twist: -0.25 * s, headX: -edge * 0.6, headY: -0.3 * s, headZ: 0.2 + 0.55 * k,
    // The outside arm goes wide and high, the inside one drops towards the snow.
    armLX: lerp(0.4 + 0.5 * s, 0.05, k), armRX: lerp(0.4 - 0.5 * s, 0.05, k),
    armLZ: lerp(0.6 + 0.35 * s, 1.9, k), armRZ: lerp(0.6 - 0.35 * s, 1.9, k),
  }));
}

// ---------------------------------------------------------------- boats
/** `wind` 0 lets the sail flap about the middle, 1 swings it out and holds it full. */
export function sailing(boat: Rig, t: number, wind: number) {
  const w = clamp(wind);
  main(boat, 'hull', 0.025 * sin(t * 1.2) + 0.05 * w, 0, 0.03 * sin(t * 1.5 + 1));
  const slack = -0.12 + sin(t * 1.1) * 0.16 + sin(t * 2.7) * 0.05;
  const full = 0.28 + 0.09 * sin(t * 0.7) + 0.02 * sin(t * 9);
  attach(boat, 'hull', 'sail', 0.06 * w, lerp(slack, full, w), 0);
  const o = boat.parts.sail;
  o.scale.x *= 1 + 0.05 * w * sin(t * 1.9);
  o.scale.z *= 1 + w * (0.5 + 0.3 * sin(t * 1.9));
}

// ---------------------------------------------------------------- animals
/** `bend` 1 arches the back with nose and tail down, -1 curls them up. Fish wag side to side, dolphins up and down. */
export function swim(r: Rig, t: number, bend: number) {
  const b = clamp(bend, -1, 1);
  const { box } = rest(r, 'body').tail;
  const flat = box.max.z - box.min.z > box.max.y - box.min.y;
  const beat = sin(t * (flat ? 11 : 24));
  const lag = sin(t * (flat ? 11 : 24) + 1.2);
  if (flat) {
    main(r, 'body', 0, 0, -0.14 * b + 0.07 * lag, 0, 0, 0, 1 + 0.05 * b);
    attach(r, 'body', 'tail', 0, 0, 0.75 * b - 0.45 * beat);
  } else {
    main(r, 'body', 0, 0.22 * lag, -0.14 * b);
    attach(r, 'body', 'tail', 0, -0.75 * beat, 0.5 * b);
  }
}

/** `power` 0 glides, 1 beats hard: a fast, deep downstroke that lifts the body, and wings half folded on the way up. */
export function flap(r: Rig, t: number, power: number) {
  const k = clamp(power);
  const a = t * 14;
  const p = a - 0.35 * cos(a);
  const up = cos(p);
  const rising = max(0, -sin(p)) * k;
  const lift = lerp(0.14 + 0.05 * sin(t * 2.3), 0.12 + 0.95 * up, k);
  main(r, 'body', 0.05 * sin(t * 1.7) * (1 - k), 0, 0.1 * k * sin(p), 0, -0.0028 * k * up, 0);
  const sweep = 0.1 + 0.45 * rising;
  attach(r, 'body', 'wingL', lift, -sweep, 0, 0, 0, 0, false, 'YXZ');
  attach(r, 'body', 'wingR', -lift, sweep, 0, 0, 0, 0, false, 'YXZ');
  for (const w of [r.parts.wingL, r.parts.wingR]) w.scale.z *= 1 - 0.28 * rising;
}

/** Sitting in a treetop with folded wings: looking about, and a shuffle of the feathers now and then. */
export function perch(r: Rig, t: number) {
  const look = blip(t, 2.7, 0.3) - blip(t + 1.1, 3.9, 0.3);
  const fluff = blip(t, 8.3, 0.08);
  main(r, 'body', 0, 0.9 * look, 0.45 - 0.35 * blip(t + 2, 4.7, 0.12), 0, 0.0035, 0);
  for (const [side, s] of [['L', 1], ['R', -1]] as const) {
    attach(r, 'body', `wing${side}`, s * (-0.25 + 0.5 * fluff), s * (1.3 - 0.3 * fluff), 0, 0, 0, 0, false, 'YXZ');
    r.parts[`wing${side}`].scale.z *= 0.6;
  }
}

interface Beast { dy: number; pitch: number; roll: number; neck: number; look: number; tail: number; wag: number; FL: number; FR: number; BL: number; BR: number; upFL: number; upFR: number; upBL: number; upBR: number }
const blend = (a: Beast, b: Beast, k: number): Beast => {
  const out = { ...a };
  for (const key of Object.keys(a) as (keyof Beast)[]) out[key] = lerp(a[key], b[key], clamp(k));
  return out;
};
function beast(r: Rig, p: Beast) {
  const H = rest(r, 'body').legFL.at.y;
  main(r, 'body', p.roll, 0, p.pitch, 0, p.dy * H, 0);
  attach(r, 'body', 'neck', 0, p.look, p.neck);
  attach(r, 'body', 'tail', 0, p.wag, p.tail);
  for (const l of ['FL', 'FR', 'BL', 'BR'] as const) {
    attach(r, 'body', `leg${l}`, 0, 0, p[l], 0, 0, 0, true);
    r.parts[`leg${l}`].scale.y *= 1 - p[`up${l}`];
  }
}
/** Alert and still, but for an ear, a glance and a flick of the tail. */
function resting(t: number): Beast {
  const flick = blip(t, 3.1, 0.22) * sin(t * 26);
  const look = blip(t, 5.9, 0.4) - blip(t + 3.2, 7.3, 0.35);
  return {
    dy: 0.01 * sin(t * 2), pitch: 0, roll: 0.02 * sin(t * 0.9), neck: 0.04 * sin(t * 2 - 0.6), look: 0.65 * look,
    tail: -0.7 * blip(t, 3.1, 0.22), wag: 0.7 * flick, FL: 0, FR: 0, BL: 0, BR: 0, upFL: 0, upFR: 0, upBL: 0, upBR: 0,
  };
}
function stepping(t: number): Beast {
  // Four beats: back left, front left, back right, front right.
  const a = t * 7;
  const at = (o: number) => ({ z: 0.5 * sin(a + o), up: max(0, cos(a + o)) * 0.22 });
  const [BL, FL, BR, FR] = [at(0), at(-PI / 2), at(-PI), at(-PI * 1.5)];
  return {
    dy: -0.06 + 0.03 * cos(2 * a), pitch: 0.035 * sin(2 * a), roll: 0.05 * cos(a), neck: -0.1 + 0.16 * sin(2 * a - 0.8), look: 0.08 * sin(a),
    tail: 0.1 * sin(2 * a), wag: 0.3 * sin(a - 0.7), FL: FL.z, FR: FR.z, BL: BL.z, BR: BR.z, upFL: FL.up, upFR: FR.up, upBL: BL.up, upBR: BR.up,
  };
}
function bounding(t: number): Beast {
  // Gather, spring off the back legs, stretch out in the air, land on the front ones.
  const u = frac(t / 0.62);
  const a = TAU * u;
  const air = u > 0.12 && u < 0.82 ? sin((PI * (u - 0.12)) / 0.7) : 0;
  const open = sin(a - 0.5);
  return {
    dy: 0.95 * air - 0.12 * (1 - air) * (0.5 + 0.5 * cos(a)), pitch: 0.42 * cos(a - 0.35), roll: 0,
    neck: -0.3 * cos(a - 1.1) - 0.1, look: 0, tail: -1.1 - 0.25 * sin(a), wag: 0.2 * sin(2 * a),
    FL: 0.25 + 1.0 * open, FR: 0.12 + 0.95 * sin(a - 0.75), BL: -0.25 - 1.0 * open, BR: -0.12 - 0.95 * sin(a - 0.75),
    upFL: 0.18 * air, upFR: 0.18 * air, upBL: 0.12 * air, upBR: 0.12 * air,
  };
}
/** `pace` 0 stands alert, 1 steps, 2 bounds away (the leap's height is included). */
export function deerWalk(r: Rig, t: number, pace: number) {
  beast(r, pace > 1 ? blend(stepping(t), bounding(t), ease(1, 2, pace)) : blend(resting(t), stepping(t), pace));
}

/** Head down to the grass, tugging at it, with a pause to chew. `amount` 0 is the same as standing. */
export function graze(r: Rig, t: number, amount: number) {
  const k = clamp(amount);
  const still = resting(t);
  const busy = ease(-0.3, 0.3, sin(t * 0.9));
  const nibble = sin(t * 11) * 0.06 * busy + sin(t * 2.2) * 0.05;
  beast(r, blend(still, { ...still, pitch: -0.1, neck: -1.85 + nibble, look: 0.22 * sin(t * 0.7), dy: -0.05, FL: 0.24, FR: -0.12, upFL: 0.02 }, k));
}

// ---------------------------------------------------------------- things
/**
 * The envelope lies flat behind the basket at `fill` 0, rounds out, then swings upright and settles by 1. `burn` is
 * the flame: change it from frame to frame and it flickers.
 */
export function inflate(r: Rig, fill: number, burn: number) {
  const f = clamp(fill);
  const b = clamp(burn);
  main(r, 'basket');
  const { p } = rest(r, 'basket').bag;
  // As it rounds out it rests on its belly, so its mouth tips down. Then upright, with one swing past and back.
  const u = clamp((f - 0.45) / 0.55);
  const stand = ease(0, 0.62, u) + 0.09 * sin(PI * clamp((u - 0.45) / 0.55) * 2) * (1 - u);
  const round = ease(0.05, 0.7, f);
  attach(r, 'basket', 'bag', 0, 0, (1 - stand) * (1.5 - 0.62 * round), -0.014 * (1 - stand), -p.y * 0.75 * (1 - ease(0, 0.6, u)), 0);
  const puff = 1 + 0.02 * b;
  const o = r.parts.bag;
  o.scale.x *= lerp(0.12, 1, round) * puff;
  o.scale.z *= lerp(0.55, 1, ease(0, 0.55, f)) * puff;
  o.scale.y *= lerp(0.45, 1, ease(0, 0.5, f)) * (1 + 0.03 * sin(PI * round));
  attach(r, 'basket', 'flame', 0, 0, 0.12 * sin(b * 47));
  const lick = b < 0.02 ? 0.001 : b * (1 + 0.22 * sin(b * 61));
  r.parts.flame.scale.multiply(move.set(0.6 * b + 0.4 * lick, 1.25 * lick, 0.6 * b + 0.4 * lick).clampScalar(0.001, 2));
}

/** Rolls the wheels for the distance covered, so they never slip. The engine's shake is in the distance too. */
export function drive(r: Rig, travelled: number) {
  const d = travelled / max(1e-6, r.scale.x);
  const jolt = sin(d * 420) * 0.6 + sin(d * 263) * 0.4;
  main(r, 'body', 0.035 * sin(d * 131), 0, 0.03 * jolt, 0, 0.0008 * abs(jolt), 0);
  const all = rest(r, 'body');
  for (const n of ['wheelFL', 'wheelFR', 'wheelBL', 'wheelBR']) {
    // Wheels stay on the ground while the body rocks above them.
    const [o, b] = [r.parts[n], all[n]];
    o.position.copy(b.p);
    o.quaternion.setFromEuler(eul.set(0, 0, -((d / b.at.y) % TAU), 'XYZ')).multiply(b.q);
  }
}
/** Dips and rolls on the wind while a wave runs down the tail. */
export function fly(r: Rig, t: number, wind: number) {
  const w = clamp(wind);
  const roll = (0.12 + 0.3 * w) * sin(t * 2.3) + 0.07 * w * sin(t * 13);
  const yaw = (0.08 + 0.2 * w) * sin(t * 1.7 + 0.6);
  main(r, 'kite', roll, yaw, (0.1 + 0.08 * w) * sin(t * 3.1));
  for (let i = 0; i < 4; i++) {
    // Each bow turns on the one before, so the bends add up.
    const a = t * 6.5 - i * 1.05;
    attach(r, 'kite', `tail${i}`, 0.18 * w * sin(a + 0.8), (0.25 + 0.25 * w) * sin(a) - yaw * (i ? 0 : 0.7), 0.12 * sin(a + 0.6));
  }
}

/** The cloth swings round its pole with a quick ripple on top, and shortens as it folds. */
export function wave(r: Rig, t: number) {
  main(r, 'pole');
  const ripple = sin(t * 7.5);
  attach(r, 'pole', 'cloth', 0.12 * sin(t * 7.5 - 0.9), 0.32 * sin(t * 2.1) + 0.24 * ripple, -0.05 + 0.07 * sin(t * 4.3), 0, 0, 0, false, 'YXZ');
  r.parts.cloth.scale.x *= 0.94 + 0.08 * cos(t * 7.5);
}

/** A cabin rocking under its cable. */
export function sway(r: Rig, t: number) {
  main(r, 'body', 0.13 * sin(t * 1.9) + 0.04 * sin(t * 4.1), 0.05 * sin(t * 1.1), 0.09 * sin(t * 1.5 + 0.8));
}
