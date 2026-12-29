import * as THREE from 'three';
import { Kit, material } from './hoods';

/**
 * The tiny people, animals, boats and machines that live in the landscape (see life.ts), in jointed
 * parts so life-motion.ts can pose them. Models face +x with y up and their feet or waterline at y = 0.
 *
 * Every part turns about its own origin, its joint. `userData.rest` holds where that joint sits at rest.
 * Parts hang off each other, so moving one carries the next:
 *   person: head and arms on the body (which bends at the hips), forearms on the arms, and legs on the rig, each
 *     with a shin below the knee and a foot below that
 *   deer: everything on the body · fish, dolphin, bird: tail or wings on the body
 *   sailboat, rowboat: sail or oars on the hull · kite: tail0 on the kite, then each bow on the one before
 *   tractor, balloon, flag: all parts side by side on the rig
 */
export interface Rig extends THREE.Group {
  parts: Record<string, THREE.Object3D>;
}
export type Gear = 'none' | 'pack' | 'skis' | 'sunhat';

type P = [number, number];
const SKIN = '#f0bd92';
const WOOD = '#9a6238';

const rig = () => Object.assign(new THREE.Group(), { parts: {} }) as Rig;

/** Add a part to `r`, with its joint at x, y, z of `on` (another part's name; the rig itself if left out). */
function part(r: Rig, name: string, [x, y, z]: [number, number, number], build: (k: Kit) => void, on?: string) {
  const k = new Kit('#ffffff');
  build(k);
  const m = new THREE.Mesh(k.merge(), material);
  m.castShadow = true;
  m.name = name;
  m.position.set(x, y, z);
  m.userData.rest = m.position.clone();
  (on ? r.parts[on] : r).add(m);
  r.parts[name] = m;
}

/** A solid with the same outline (x, z) at every level, each level scaled in or out: [scale, y], in order. `ring` leaves off the two ends. */
function loft(outline: P[], levels: P[], ring = false) {
  const flat = outline.map(([x, z]) => new THREE.Vector2(x, z));
  if (THREE.ShapeUtils.isClockWise(flat)) flat.reverse();
  const n = flat.length;
  const pos: number[] = [];
  const put = (i: number, l: number) => pos.push(flat[i % n].x * levels[l][0], levels[l][1], flat[i % n].y * levels[l][0]);
  for (let l = 0; l < levels.length - 1; l++)
    for (let i = 0; i < n; i++) {
      put(i, l), put(i, l + 1), put(i + 1, l);
      put(i + 1, l), put(i, l + 1), put(i + 1, l + 1);
    }
  for (const [a, b, c] of ring ? [] : THREE.ShapeUtils.triangulateShape(flat, [])) {
    put(a, 0), put(b, 0), put(c, 0);
    put(a, levels.length - 1), put(c, levels.length - 1), put(b, levels.length - 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}
/** A flat cutout lying in x, z, `h` thick. */
const sheet = (outline: P[], h = 0.0012) => loft(outline, [[1, -h / 2], [1, h / 2]]);
/** A small ball with few faces. */
const dot = (k: Kit, r: number, color: string, x: number, y: number, z: number, glow = 0) => k.add(new THREE.SphereGeometry(r, 6, 4), color, x, y, z, glow);
/** A round rod from a to b. */
function stick(k: Kit, r: number, color: string, a: [number, number, number], b: [number, number, number], end = r) {
  const [from, to] = [new THREE.Vector3(...a), new THREE.Vector3(...b)];
  const d = to.clone().sub(from);
  const m = k.add(new THREE.CylinderGeometry(end, r, d.length(), 6), color, 0, 0, 0);
  m.position.copy(from).addScaledVector(d, 0.5);
  m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
  return m;
}
/** Seen from above: pointed bow at +x, square stern. */
const boatPlan = (l: number, w: number): P[] => [[l * 0.52, 0], [l * 0.36, w * 0.27], [l * 0.12, w * 0.47], [-l * 0.2, w * 0.5], [-l * 0.48, w * 0.38], [-l * 0.48, -w * 0.38], [-l * 0.2, -w * 0.5], [l * 0.12, -w * 0.47], [l * 0.36, -w * 0.27]];

/** About 0.05 tall. Seen mostly from above, so shoulders, hat and arms do the talking. */
export function person(jacket: string, hat: string, gear: Gear = 'none'): Rig {
  const r = rig();
  const skier = gear === 'skis';
  part(r, 'body', [0, 0.018, 0], (k) => {
    k.ball(0.0074, '#2d3a55', 0, 0.001, 0).scale.set(0.8, 0.6, 1);
    k.ball(0.01, jacket, 0, 0.0085, 0).scale.set(0.76, 1.05, 0.98);
    k.ball(0.0062, jacket, 0, 0.0138, 0).scale.set(0.9, 0.6, 1.5);
    if (gear === 'pack') {
      k.box(0.009, 0.015, 0.014, '#2f6fe0', -0.011, 0.002, 0);
      k.cyl(0.0028, 0.016, '#ffd23f', -0.011, 0.0115, 0).rotation.x = Math.PI / 2;
    }
  });
  part(r, 'head', [0, 0.018, 0], (k) => {
    k.ball(0.0074, SKIN, 0.0006, 0.0062, 0);
    if (gear === 'sunhat') {
      k.cyl(0.0135, 0.0016, hat, 0, 0.0088, 0);
      k.cyl(0.0074, 0.0052, hat, 0, 0.0098, 0, 0.0058);
      k.cyl(0.0077, 0.0018, '#d8453a', 0, 0.0102, 0);
    } else {
      k.ball(0.0084, hat, -0.0006, 0.0098, 0).scale.set(1, 0.72, 1);
      if (skier) k.box(0.003, 0.003, 0.0105, '#20263a', 0.0064, 0.005, 0);
      if (gear === 'none') k.cyl(0.0062, 0.0014, hat, 0.0055, 0.0084, 0);
      else k.ball(0.0028, '#ffffff', -0.0006, 0.0162, 0);
    }
  }, 'body');
  for (const [side, s] of [['L', -1], ['R', 1]] as const) {
    part(r, `arm${side}`, [0, 0.0142, s * 0.0098], (k) => {
      dot(k, 0.0038, jacket, 0, 0, 0);
      stick(k, 0.0034, jacket, [0, 0, 0], [0.0007, -0.0055, s * 0.0032], 0.0031);
      dot(k, 0.0031, jacket, 0.0007, -0.0055, s * 0.0032);
    }, 'body');
    // The forearm, from the elbow. Positions are from the shoulder, less where the elbow is.
    part(r, `fore${side}`, [0.0007, -0.0055, s * 0.0032], (k) => {
      stick(k, 0.003, jacket, [0, 0, 0], [0.0008, -0.005, s * 0.003], 0.0026);
      dot(k, 0.0031, skier ? '#20263a' : SKIN, 0.0013, -0.0065, s * 0.0038);
      if (skier) {
        stick(k, 0.0009, '#e9edf5', [0.0043, -0.0035, s * 0.0044], [-0.0167, -0.0245, s * 0.0063]);
        k.cyl(0.0026, 0.0008, '#ff9d2e', -0.0142, -0.0225, s * 0.006);
      }
    }, `arm${side}`);
    part(r, `leg${side}`, [0, 0.0185, s * 0.0046], (k) => {
      stick(k, 0.0042, '#2d3a55', [0, 0, 0], [0, -0.0079, 0], 0.0037);
    });
    // Knee, then ankle.
    part(r, `shin${side}`, [0, -0.0079, 0], (k) => {
      dot(k, 0.0038, '#2d3a55', 0.0002, 0, 0);
      stick(k, 0.0036, '#2d3a55', [0, 0, 0], [0, -0.0076, 0], 0.003);
    }, `leg${side}`);
    part(r, `foot${side}`, [0, -0.0079, 0], (k) => {
      k.box(0.0105, 0.0042, 0.0064, '#5a3420', 0.0018, -0.0027, 0);
      if (skier) {
        k.add(new THREE.BoxGeometry(0.036, 0.0016, 0.0048), '#ffd23f', 0.002, -0.0024, s * 0.0014);
        k.add(new THREE.BoxGeometry(0.008, 0.0016, 0.0048), '#ff7a1a', 0.0235, -0.001, s * 0.0014).rotation.z = 0.4;
      }
    }, `shin${side}`);
  }
  return r;
}

export function sailboat(sail: string): Rig {
  const r = rig();
  part(r, 'hull', [0, 0, 0], (k) => {
    k.add(loft(boatPlan(0.047, 0.019), [[0.72, -0.004], [1, 0.0085]]), '#a9552f', 0, 0, 0);
    k.add(loft(boatPlan(0.049, 0.0205), [[1, 0.0065], [1, 0.0088]]), '#ffffff', 0, 0, 0);
    k.add(loft(boatPlan(0.042, 0.0155), [[1, 0.008], [1, 0.0096]]), '#dba463', 0, 0, 0);
    k.box(0.012, 0.0055, 0.0095, '#ffffff', -0.0005, 0.0092, 0);
    k.box(0.0085, 0.0008, 0.0068, '#3f8fd0', -0.0005, 0.0147, 0);
    k.box(0.0095, 0.001, 0.0095, '#6d4023', -0.0135, 0.0094, 0);
    // The jib, a small sail between the mast and the bow.
    k.add(tri([0.0225, 0.011, 0], [0.009, 0.012, 0.0065], [0.0075, 0.046, 0]), '#ffffff', 0, 0, 0, 0.3);
    k.cyl(0.0014, 0.059, '#f3efe4', 0.006, 0.0088, 0, 0.001);
    k.add(tri([0.006, 0.068, 0], [0.006, 0.0635, 0], [-0.003, 0.0655, 0.002]), '#e03131', 0, 0, 0);
  });
  part(r, 'sail', [0.006, 0.016, 0], (k) => {
    stick(k, 0.0011, WOOD, [0, 0.0008, 0], [-0.027, 0.0008, 0]);
    k.add(canvas(0.026, 0.046, 0.007), sail, -0.0012, 0.0022, 0, 0.3);
  }, 'hull');
  // Let out a little, so the sail shows from above.
  r.parts.sail.rotation.y = 0.45;
  return r;
}
/** One flat triangle with two sides, thick enough to catch light. */
function tri(a: number[], b: number[], c: number[], t = 0.0008) {
  const n = new THREE.Vector3(...(b as [number, number, number])).sub(new THREE.Vector3(...(a as [number, number, number])));
  n.cross(new THREE.Vector3(c[0] - a[0], c[1] - a[1], c[2] - a[2])).normalize().multiplyScalar(t / 2);
  const up = [a, b, c].map((p) => [p[0] + n.x, p[1] + n.y, p[2] + n.z]);
  const dn = [a, b, c].map((p) => [p[0] - n.x, p[1] - n.y, p[2] - n.z]);
  const pos = [...up, dn[0], dn[2], dn[1]];
  for (const [i, j] of [[0, 1], [1, 2], [2, 0]]) pos.push(up[i], dn[i], up[j], up[j], dn[i], dn[j]);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos.flat(), 3));
  g.computeVertexNormals();
  return g;
}
/** A mainsail from the mast (x = 0) back along -x, bellied out to one side by `belly`. */
function canvas(w: number, h: number, belly: number) {
  const g = new THREE.BoxGeometry(1, 1, 0.0008, 6, 6, 1);
  const p = g.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    const v = p.getY(i) + 0.5;
    const u = (0.5 - p.getX(i)) * (1 - v * 0.94);
    p.setXYZ(i, -u * w, v * h, p.getZ(i) + Math.sin(Math.PI * Math.min(1, u * 1.15)) * belly * (1 - v * 0.6));
  }
  g.computeVertexNormals();
  return g;
}

export function rowboat(): Rig {
  const r = rig();
  const plan = boatPlan(0.054, 0.026);
  part(r, 'hull', [0, 0, 0], (k) => {
    k.add(loft(plan, [[0.72, -0.004], [1, 0.009]], true), '#d8432f', 0, 0, 0);
    k.add(loft(plan, [[1.03, 0.0085], [1.03, 0.0105], [0.87, 0.0105], [0.85, 0.0035]], true), '#ffffff', 0, 0, 0);
    k.add(loft(plan, [[0.8, 0.002], [0.86, 0.0036]]), '#e0b177', 0, 0, 0);
    for (const [x, w] of [[-0.0165, 0.018], [0, 0.0215], [0.0145, 0.014]]) k.box(0.005, 0.0016, w, '#8a5430', x, 0.0068, 0);
    for (const s of [-1, 1]) k.cyl(0.0016, 0.0035, '#3a3f4a', 0.006, 0.01, s * 0.0118);
  });
  for (const [side, s] of [['L', -1], ['R', 1]] as const)
    part(r, `oar${side}`, [0.006, 0.0135, s * 0.0118], (k) => {
      stick(k, 0.0011, '#f0dcb0', [0, 0.0015, s * -0.009], [0, -0.006, s * 0.027]);
      k.add(sheet([[-0.0028, 0], [0.0028, 0], [0.0034, 0.011], [-0.0034, 0.011]], 0.0012), '#ffffff', 0, -0.0056, s * 0.0255 - (s < 0 ? 0.011 : 0)).rotation.x = s * 0.2;
    }, 'hull');
  return r;
}

/** From the hand at the origin along +x, 0.045 long. */
export function rod(): Rig {
  const r = rig();
  part(r, 'rod', [0, 0, 0], (k) => {
    stick(k, 0.0015, '#c98d4e', [-0.005, 0, 0], [0.008, 0, 0]);
    stick(k, 0.0011, '#3a2a20', [0.008, 0, 0], [0.045, 0, 0], 0.0006);
    k.cyl(0.0024, 0.003, '#e03131', 0.008, -0.0038, -0.0015).rotation.x = Math.PI / 2;
  });
  return r;
}

export function fish(): Rig {
  const r = rig();
  part(r, 'body', [0, 0, 0], (k) => {
    k.ball(0.007, '#ff9b45', 0, 0, 0, 0.1).scale.set(1.5, 0.8, 0.6);
    k.ball(0.0058, '#fff1dc', 0.001, -0.0018, 0).scale.set(1.5, 0.68, 0.6);
    k.add(tri([0.003, 0.005, 0], [-0.006, 0.0035, 0], [-0.004, 0.0095, 0]), '#e8642a', 0, 0, 0);
    for (const s of [-1, 1]) dot(k, 0.0012, '#20242c', 0.0066, 0.0012, s * 0.0029);
  });
  part(r, 'tail', [-0.0088, 0, 0], (k) => {
    k.add(tri([0.002, 0, 0], [-0.0085, 0.0062, 0], [-0.0055, 0, 0], 0.0014), '#e8642a', 0, 0, 0);
    k.add(tri([0.002, 0, 0], [-0.0055, 0, 0], [-0.0085, -0.0062, 0], 0.0014), '#e8642a', 0, 0, 0);
  }, 'body');
  return r;
}

export function dolphin(): Rig {
  const r = rig();
  const back = '#54789a';
  part(r, 'body', [0, 0, 0], (k) => {
    // Nose to tail: [x, half thickness].
    const side = [[-0.021, 0.0001], [-0.0205, 0.0026], [-0.012, 0.0062], [0, 0.0092], [0.01, 0.0088], [0.0175, 0.006], [0.0195, 0.003], [0.0265, 0.0021], [0.0275, 0.0001]];
    const turned = () => new THREE.LatheGeometry(side.map(([x, y]) => new THREE.Vector2(y, x)), 12).rotateZ(-Math.PI / 2);
    k.add(turned(), back, 0, 0, 0).scale.set(1, 1, 0.88);
    k.add(turned(), '#e6f0f6', 0.0008, -0.0022, 0).scale.set(0.93, 0.84, 0.78);
    k.add(tri([0.004, 0.0075, 0], [-0.007, 0.0065, 0], [-0.0085, 0.0165, 0], 0.0016), '#41637f', 0, 0, 0);
    for (const s of [-1, 1]) {
      k.add(sheet([[0.009, 0], [0.003, 0], [-0.004, s * 0.0125]], 0.0014), '#41637f', 0, -0.003, s * 0.0055).rotation.x = s * 0.35;
      dot(k, 0.0011, '#1d2733', 0.0165, 0.0012, s * 0.0053);
    }
  });
  part(r, 'tail', [-0.0195, 0, 0], (k) => {
    stick(k, 0.0028, back, [0.001, 0, 0], [-0.008, 0, 0], 0.0016);
    k.add(sheet([[-0.0045, 0], [-0.0135, 0.0125], [-0.0105, 0], [-0.0135, -0.0125]], 0.0016), '#41637f', 0, 0, 0);
  }, 'body');
  return r;
}

/** A gull, unless other colors are given for its body and wings. */
export function bird(coat = '#ffffff', wing = '#fbfdff', tip = '#4c5a70'): Rig {
  const r = rig();
  part(r, 'body', [0, 0, 0], (k) => {
    k.ball(0.0038, coat, 0, 0, 0, 0.1).scale.set(2.1, 0.85, 0.85);
    k.ball(0.003, coat, 0.0072, 0.0012, 0, 0.1);
    k.cone(0.0013, 0.004, '#ffa62b', 0.0112, -0.001, 0).rotation.z = -Math.PI / 2;
    k.add(sheet([[-0.005, 0.0015], [-0.005, -0.0015], [-0.013, -0.004], [-0.0115, 0], [-0.013, 0.004]]), coat === '#ffffff' ? '#e8eef6' : tip, 0, 0, 0);
  });
  for (const [side, s] of [['L', -1], ['R', 1]] as const)
    part(r, `wing${side}`, [0.001, 0.0012, s * 0.0018], (k) => {
      k.add(sheet([[0.0045, 0], [0.0062, s * 0.009], [0.001, s * 0.0185], [-0.0035, s * 0.0095], [-0.0045, 0]], 0.001), wing, 0, 0, 0, 0.1);
      k.add(sheet([[0.001, s * 0.0185], [0.0035, s * 0.0136], [-0.0014, s * 0.0138], [-0.0055, s * 0.0235]], 0.0012), tip, 0, 0, 0);
    }, 'body');
  return r;
}

export function deer(antlers: boolean): Rig {
  const r = rig();
  const coat = antlers ? '#a8683a' : '#c98a52';
  part(r, 'body', [0, 0.02, 0], (k) => {
    k.ball(0.0085, coat, 0, 0.002, 0).scale.set(1.65, 0.85, 0.78);
    k.ball(0.007, '#f0dcbc', -0.001, -0.0008, 0).scale.set(1.5, 0.75, 0.75);
    k.ball(0.0062, coat, 0.0085, 0.0035, 0).scale.set(1, 1, 0.9);
    if (!antlers) for (const [x, z] of [[-0.006, 0.0028], [0, 0.0035], [0.005, 0.0026], [-0.003, -0.0032], [0.003, -0.0032], [-0.0085, -0.002]]) dot(k, 0.0012, '#fff4e0', x, 0.0085, z);
  });
  part(r, 'neck', [0.0105, 0.005, 0], (k) => {
    stick(k, 0.0044, coat, [-0.001, -0.001, 0], [0.006, 0.0125, 0], 0.0029);
    k.ball(0.0044, coat, 0.0075, 0.0135, 0).scale.set(1.25, 0.95, 0.9);
    stick(k, 0.0028, '#ecd3ae', [0.0095, 0.013, 0], [0.0145, 0.0112, 0], 0.0019);
    dot(k, 0.0014, '#2b2018', 0.0149, 0.0118, 0);
    for (const s of [-1, 1]) {
      dot(k, 0.0028, coat, 0.0045, 0.0165, s * 0.0052).scale.set(0.6, 0.6, 1.4);
      if (antlers) {
        const horn = '#f6e6c4';
        stick(k, 0.0011, horn, [0.0055, 0.0165, s * 0.0015], [0.001, 0.0235, s * 0.0075]);
        stick(k, 0.001, horn, [0.001, 0.0235, s * 0.0075], [0.0065, 0.0295, s * 0.0105], 0.0006);
        stick(k, 0.001, horn, [0.0015, 0.0228, s * 0.007], [-0.0055, 0.027, s * 0.01], 0.0006);
        stick(k, 0.0009, horn, [0.0035, 0.02, s * 0.0042], [0.0095, 0.0238, s * 0.0055], 0.0006);
      }
    }
  }, 'body');
  for (const [name, x, s] of [['FL', 0.0088, -1], ['FR', 0.0088, 1], ['BL', -0.0088, -1], ['BR', -0.0088, 1]] as const)
    part(r, `leg${name}`, [x, 0, s * 0.0036], (k) => {
      dot(k, 0.0034, coat, 0, 0, 0);
      stick(k, 0.0026, coat, [0, 0, 0], [0, -0.0165, 0], 0.0015);
      k.cyl(0.0019, 0.0035, '#3a2a20', 0, -0.02, 0, 0.0016);
    }, 'body');
  part(r, 'tail', [-0.0128, 0.0045, 0], (k) => {
    k.ball(0.003, '#ffffff', -0.0018, -0.0005, 0, 0.1).scale.set(1.2, 0.9, 0.8);
  }, 'body');
  return r;
}

export function balloon(): Rig {
  const r = rig();
  part(r, 'bag', [0, 0.034, 0], (k) => {
    // [radius, height] from the mouth to the crown.
    const side: P[] = [[0.0115, 0], [0.024, 0.017], [0.0385, 0.035], [0.05, 0.054], [0.0555, 0.073], [0.0535, 0.089], [0.044, 0.104], [0.028, 0.1135], [0.011, 0.1175], [0, 0.118]];
    const n = 12;
    const slice = (pts: P[], i: number) => new THREE.LatheGeometry(pts.map(([a, b]) => new THREE.Vector2(a, b)), 2, (i / n) * Math.PI * 2, (Math.PI * 2) / n);
    const colors = ['#e5322d', '#ffc928', '#ffffff', '#1fa6c9'];
    for (let i = 0; i < n; i++) {
      k.add(slice(side.slice(0, 5), i), colors[i % 4], 0, 0, 0);
      k.add(slice(side.slice(4, 6), i), colors[(i + 1) % 4], 0, 0, 0);
      k.add(slice(side.slice(5), i), colors[i % 4], 0, 0, 0);
    }
    k.cyl(0.0125, 0.003, '#e5322d', 0, -0.001, 0);
    k.cyl(0.0075, 0.0015, '#ffffff', 0, 0.1172, 0);
  });
  part(r, 'basket', [0, 0, 0], (k) => {
    k.box(0.0185, 0.0125, 0.0185, '#a06a3a', 0, 0, 0);
    k.box(0.0155, 0.001, 0.0155, '#4a2f1c', 0, 0.0122, 0);
    k.box(0.0195, 0.0014, 0.0195, '#c98d4e', 0, 0.0045, 0);
    for (const s of [-1, 1]) {
      k.box(0.0215, 0.0028, 0.003, '#5f3a20', 0, 0.0118, s * 0.0093);
      k.box(0.003, 0.0028, 0.0215, '#5f3a20', s * 0.0093, 0.0118, 0);
      for (const q of [-1, 1]) stick(k, 0.0006, '#5f3a20', [s * 0.009, 0.013, q * 0.009], [s * 0.0078, 0.034, q * 0.0078]);
    }
    // Someone leaning out for the view, and waving.
    k.ball(0.0046, '#7a3fd0', 0.0035, 0.0165, 0.002).scale.set(0.85, 1, 1);
    k.ball(0.0038, SKIN, 0.0045, 0.0232, 0.002);
    k.ball(0.0041, '#ffd23f', 0.004, 0.0246, 0.002).scale.y = 0.65;
    stick(k, 0.0014, '#7a3fd0', [0.004, 0.0185, 0.006], [0.0095, 0.0235, 0.0105]);
    dot(k, 0.0017, SKIN, 0.0099, 0.0239, 0.0108);
    k.cyl(0.0028, 0.004, '#8d96a5', -0.0025, 0.0262, -0.001);
  });
  part(r, 'flame', [-0.0025, 0.03, -0.001], (k) => {
    k.cone(0.0036, 0.013, '#ff8a1f', 0, 0, 0);
    k.cone(0.0021, 0.0085, '#ffe66b', 0, -0.0004, 0);
  });
  return r;
}

export function tractor(): Rig {
  const r = rig();
  const red = '#e8392b';
  part(r, 'body', [0, 0.0075, 0], (k) => {
    k.box(0.036, 0.005, 0.0085, '#30343c', 0.001, -0.002, 0);
    k.box(0.0205, 0.0095, 0.0112, red, 0.0115, 0.002, 0);
    k.box(0.0165, 0.0012, 0.0036, '#ffffff', 0.0115, 0.0114, 0);
    k.box(0.0016, 0.0075, 0.0092, '#dfe4ea', 0.0222, 0.0028, 0);
    for (const s of [-1, 1]) {
      dot(k, 0.0017, '#fff0a8', 0.0226, 0.0098, s * 0.0036, 0.4);
      k.box(0.0175, 0.002, 0.0068, red, -0.0095, 0.0125, s * 0.0118);
      for (const x of [-0.0155, 0.0005]) k.box(0.0013, 0.0135, 0.0013, '#ffffff', x, 0.0115, s * 0.0062);
    }
    k.box(0.0165, 0.0095, 0.013, red, -0.0075, 0.002, 0);
    k.box(0.0145, 0.0115, 0.0115, '#8fd0f0', -0.0075, 0.0115, 0);
    k.box(0.0195, 0.0022, 0.0165, '#ffffff', -0.0075, 0.0245, 0);
    stick(k, 0.0013, '#30343c', [0.0125, 0.0112, 0.0036], [0.0125, 0.0225, 0.0036]);
    k.cyl(0.0019, 0.003, '#b9c0ca', 0.0125, 0.0195, 0.0036);
  });
  const wheel = (name: string, x: number, z: number, rad: number, w: number) =>
    part(r, name, [x, rad, z], (k) => {
      const s = Math.sign(z);
      k.cyl(rad * 0.93, w, '#22262e', 0, -w / 2, 0).rotation.x = Math.PI / 2;
      k.cyl(rad * 0.56, w + 0.0016, '#ffd23f', 0, -w / 2 - 0.0008, 0).rotation.x = Math.PI / 2;
      k.cyl(rad * 0.2, w + 0.003, '#c2382c', 0, -w / 2 - 0.0015, 0).rotation.x = Math.PI / 2;
      // Treads, so the wheel can be seen to turn.
      const n = rad > 0.008 ? 10 : 8;
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2;
        k.add(new THREE.BoxGeometry(rad * 0.2, rad * 0.26, w * 1.04), '#3a404b', Math.sin(a) * rad * 0.88, Math.cos(a) * rad * 0.88, 0).rotation.z = -a;
      }
      k.box(rad * 0.18, rad * 0.9, 0.0008, '#ffffff', 0, -rad * 0.45, s * (w / 2 + 0.001));
    });
  for (const [side, s] of [['L', -1], ['R', 1]] as const) {
    wheel(`wheelF${side}`, 0.015, s * 0.0092, 0.0066, 0.005);
    wheel(`wheelB${side}`, -0.0095, s * 0.0118, 0.0112, 0.0066);
  }
  return r;
}

export function kite(): Rig {
  const r = rig();
  part(r, 'kite', [0, 0, 0], (k) => {
    const quarter = (x: number, z: number, color: string) => k.add(sheet([[0.006, 0], [x, 0], [0.006, z]], 0.0014), color, 0, 0, 0, 0.1);
    quarter(0.025, 0.018, '#19b5c9');
    quarter(-0.027, 0.018, '#ffd23f');
    quarter(0.025, -0.018, '#ffd23f');
    quarter(-0.027, -0.018, '#ff4d6d');
    k.box(0.052, 0.0012, 0.0013, '#ffffff', -0.001, 0.0005, 0);
    k.box(0.0013, 0.0012, 0.036, '#ffffff', 0.006, 0.0005, 0);
  });
  // Each bow hangs from the one before it, on a bit of string.
  for (let i = 0; i < 4; i++)
    part(r, `tail${i}`, [i ? -0.0125 : -0.026, 0, 0], (k) => {
      const color = ['#ff4d9d', '#ffd23f', '#19b5c9', '#ff4d9d'][i];
      stick(k, 0.0005, '#ffffff', [0, 0, 0], [-0.0125, 0, 0]);
      for (const s of [-1, 1]) k.add(sheet([[-0.0125, 0], [-0.0092, s * 0.006], [-0.0158, s * 0.006]], 0.0014), color, 0, 0, 0, 0.1);
    }, i ? `tail${i - 1}` : 'kite');
  return r;
}

export function flag(color: string): Rig {
  const r = rig();
  part(r, 'pole', [0, 0, 0], (k) => {
    k.cyl(0.0013, 0.05, '#f3efe4', 0, 0, 0);
    dot(k, 0.0024, '#ffd23f', 0, 0.051, 0);
  });
  part(r, 'cloth', [0, 0.0385, 0], (k) => {
    const g = new THREE.BoxGeometry(0.03, 0.019, 0.0012, 8, 1, 1);
    const p = g.getAttribute('position');
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i) + 0.015;
      p.setX(i, x);
      p.setZ(i, p.getZ(i) + Math.sin(x * 230) * 0.0022 * (x / 0.02));
    }
    g.computeVertexNormals();
    k.add(g, color, 0, 0, 0, 0.3);
  });
  return r;
}

/** The ski lift's cabin. The origin is on the cable, and the cabin hangs about 0.022 below it. */
export function cabin(): Rig {
  const r = rig();
  part(r, 'body', [0, 0, 0], (k) => {
    k.box(0.006, 0.0026, 0.0026, '#30343c', 0, -0.0013, 0);
    stick(k, 0.0008, '#30343c', [0, 0, 0], [0, -0.0085, 0]);
    k.box(0.0165, 0.002, 0.0105, '#ffffff', 0, -0.0095, 0);
    k.box(0.0175, 0.0055, 0.0115, '#8fd0f0', 0, -0.015, 0);
    k.box(0.019, 0.007, 0.0125, '#d8372f', 0, -0.022, 0);
    for (const x of [-0.0086, 0, 0.0086]) for (const s of [-1, 1]) k.box(0.0015, 0.0058, 0.0012, '#d8372f', x, -0.0152, s * 0.0056);
  });
  return r;
}
