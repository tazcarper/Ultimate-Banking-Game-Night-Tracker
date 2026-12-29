import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/**
 * Low-poly, toy-like token models, built from primitives so there are no asset files.
 * Every model is about 1 unit long, sits on y = 0 and points its nose along +x.
 * Parts that animate on their own (rotors, wheels, landing gear) are tagged in `userData`.
 */

const mat = (color: THREE.ColorRepresentation, opts: Partial<THREE.MeshStandardMaterialParameters> = {}) =>
  new THREE.MeshStandardMaterial({ color, roughness: 0.42, metalness: 0.05, ...opts });

const GLASS = () => mat('#9fd3ff', { roughness: 0.12, metalness: 0.2, emissive: '#1d4f7a', emissiveIntensity: 0.25 });
const GLASS_BLUE = mat('#4f86b8', { roughness: 0.15, metalness: 0.2 });
const TYRE = () => mat('#1a1a1f', { roughness: 0.8 });
const CHROME = () => mat('#d9dee7', { roughness: 0.2, metalness: 0.7 });

function mesh(geo: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, z = 0) {
  const o = new THREE.Mesh(geo, m);
  o.position.set(x, y, z);
  o.castShadow = true;
  return o;
}

/** Extrude a side view (x = forward, y = up) to `width`, centered on z = 0, with softened edges. */
function profile(shape: THREE.Shape, width: number, bevel = 0.03) {
  const geo = new THREE.ExtrudeGeometry(shape, { depth: width - bevel * 2, bevelEnabled: true, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 4, curveSegments: 14 });
  geo.translate(0, 0, -(width - bevel * 2) / 2);
  return geo;
}
/** Body of revolution around the x axis, from [x, radius] points. */
function turned(points: [number, number][], segments = 24) {
  const geo = new THREE.LatheGeometry(points.map(([x, r]) => new THREE.Vector2(r, x)), segments);
  geo.rotateZ(-Math.PI / 2);
  return geo;
}
const poly = (pts: [number, number][]) => new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x, y)));

/** Join a group's direct child meshes into one mesh per material, so detail costs few draw calls. */
function bake(g: THREE.Group) {
  const by = new Map<THREE.Material, THREE.BufferGeometry[]>();
  for (const o of [...g.children]) {
    const m = o as THREE.Mesh;
    if (!m.isMesh) continue;
    m.updateMatrix();
    const geo = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone();
    geo.deleteAttribute('uv');
    geo.applyMatrix4(m.matrix);
    const list = by.get(m.material as THREE.Material) ?? [];
    list.push(geo);
    by.set(m.material as THREE.Material, list);
    g.remove(m);
  }
  for (const [m, geos] of by) g.add(mesh(mergeGeometries(geos), m));
  return g;
}

/** A 1950s-style coupe: round wings over the wheels, wraparound glass, chrome grille and bumpers. */
function car() {
  const g = new THREE.Group();
  const red = mat('#d92b2b', { roughness: 0.22, metalness: 0.15 });
  const dark = mat('#1b1d24', { roughness: 0.7 });
  const chrome = CHROME();
  const glass = mat('#7fb9e6', { roughness: 0.08, metalness: 0.3, emissive: '#1d4f7a', emissiveIntensity: 0.2 });
  const cream = mat('#fff1d6', { roughness: 0.3 });

  // Body: long bonnet, short tail, with the wheel arches cut out of the side view.
  const body = new THREE.Shape();
  body.moveTo(-0.46, 0.12);
  body.lineTo(-0.41, 0.12);
  body.absarc(-0.28, 0.13, 0.135, Math.PI, 0, true);
  body.lineTo(0.16, 0.12);
  body.absarc(0.3, 0.13, 0.135, Math.PI, 0, true);
  body.lineTo(0.47, 0.13);
  body.quadraticCurveTo(0.51, 0.24, 0.45, 0.3);
  body.quadraticCurveTo(0.33, 0.35, 0.14, 0.36);
  body.lineTo(-0.3, 0.36);
  body.quadraticCurveTo(-0.48, 0.33, -0.48, 0.22);
  g.add(mesh(profile(body, 0.4, 0.05), red));
  g.add(mesh(new THREE.BoxGeometry(0.84, 0.08, 0.3), dark, 0, 0.14, 0));
  // Wings bulge out over each wheel.
  for (const z of [-0.2, 0.2])
    for (const x of [-0.28, 0.3]) {
      const arch = mesh(new THREE.TorusGeometry(0.145, 0.032, 10, 20, Math.PI), red, x, 0.13, z);
      g.add(arch);
    }
  g.add(mesh(new RoundedBoxGeometry(0.34, 0.03, 0.13, 3, 0.014), red, 0.27, 0.355, 0)); // bonnet scoop
  // Cabin: glass all round under a cream roof.
  g.add(mesh(profile(poly([[-0.27, 0.34], [0.14, 0.34], [0.03, 0.5], [-0.19, 0.5]]), 0.35, 0.03), glass));
  g.add(mesh(profile(poly([[-0.2, 0.5], [0.03, 0.5], [0.0, 0.535], [-0.17, 0.535]]), 0.36, 0.02), cream));
  for (const z of [-0.17, 0.17]) {
    const pillar = (x0: number, x1: number) => {
      const p = mesh(new THREE.BoxGeometry(0.022, Math.hypot(x1 - x0, 0.17), 0.022), cream, (x0 + x1) / 2, 0.43, z);
      p.rotation.z = Math.atan2(x0 - x1, 0.17);
      g.add(p);
    };
    pillar(0.15, 0.03);
    pillar(-0.06, -0.06);
    pillar(-0.28, -0.19);
    const s = Math.sign(z);
    g.add(mesh(new THREE.BoxGeometry(0.62, 0.014, 0.01), chrome, 0.0, 0.27, s * 0.205)); // side trim
    g.add(mesh(new THREE.BoxGeometry(0.05, 0.012, 0.015), chrome, -0.03, 0.315, s * 0.203)); // door handle
    g.add(mesh(new RoundedBoxGeometry(0.03, 0.035, 0.05, 2, 0.01), chrome, 0.13, 0.385, s * 0.215)); // mirror
    g.add(mesh(new THREE.SphereGeometry(0.046, 14, 10), mat('#fff3b0', { emissive: '#ffd84a', emissiveIntensity: 0.9 }), 0.51, 0.255, s * 0.135));
    const rim = mesh(new THREE.TorusGeometry(0.046, 0.01, 8, 18), chrome, 0.525, 0.255, s * 0.135);
    rim.rotation.y = Math.PI / 2;
    g.add(rim);
    g.add(mesh(new RoundedBoxGeometry(0.03, 0.08, 0.05, 2, 0.012), mat('#ff2a2a', { emissive: '#ff0000', emissiveIntensity: 0.6 }), -0.522, 0.26, s * 0.14));
    const pipe = mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.08, 10), chrome, -0.53, 0.105, s * 0.1);
    pipe.rotation.z = Math.PI / 2;
    g.add(pipe);
  }
  for (const y of [0.18, 0.205, 0.23]) g.add(mesh(new THREE.BoxGeometry(0.02, 0.01, 0.17), chrome, 0.54, y, 0)); // grille
  g.add(mesh(new RoundedBoxGeometry(0.04, 0.045, 0.44, 3, 0.018), chrome, 0.55, 0.135, 0));
  g.add(mesh(new RoundedBoxGeometry(0.04, 0.045, 0.44, 3, 0.018), chrome, -0.545, 0.15, 0));
  bake(g);

  const wheels: THREE.Object3D[] = [];
  for (const x of [-0.28, 0.3])
    for (const z of [-0.2, 0.2]) {
      const w = new THREE.Group();
      const tyre = TYRE();
      const out = Math.sign(z);
      const ring = mesh(new THREE.TorusGeometry(0.088, 0.034, 10, 24), tyre);
      ring.rotation.x = Math.PI / 2;
      w.add(ring);
      w.add(mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.05, 20), tyre));
      const wall = mesh(new THREE.TorusGeometry(0.075, 0.009, 6, 24), cream, 0, out * 0.03, 0); // white-wall tyre
      wall.rotation.x = Math.PI / 2;
      w.add(wall);
      w.add(mesh(new THREE.CylinderGeometry(0.062, 0.062, 0.065, 18), chrome));
      for (let i = 0; i < 5; i++) {
        const spoke = mesh(new THREE.BoxGeometry(0.1, 0.012, 0.014), tyre, 0, out * 0.034, 0);
        spoke.rotation.y = (i / 5) * Math.PI;
        w.add(spoke);
      }
      w.add(mesh(new THREE.SphereGeometry(0.02, 10, 8), chrome, 0, out * 0.036, 0));
      w.position.set(x, 0.125, z);
      w.rotation.x = Math.PI / 2;
      wheels.push(bake(w));
      g.add(w);
    }
  g.userData.wheels = wheels;
  return g;
}

/** A classic ocean liner: flared bow, portholes, three decks, lifeboats and two banded funnels. */
function ship() {
  const g = new THREE.Group();
  const blue = mat('#1f5fbd', { roughness: 0.35 });
  const white = mat('#ffffff', { roughness: 0.4 });
  const redM = mat('#d8372f');
  const wood = mat('#c99a63', { roughness: 0.7 });
  const black = mat('#1b1d24');
  const lit = mat('#ffe9a8', { emissive: '#ffc94a', emissiveIntensity: 0.5 });
  // One plan view, sliced into layers that narrow towards the keel and flare at the bow.
  const plan = (len: number, beam: number, bow: number) => {
    const s = new THREE.Shape();
    s.moveTo(-0.5 * len, -beam * 0.62);
    s.quadraticCurveTo(-0.42 * len, -beam, -0.3 * len, -beam);
    s.lineTo(0.12 * len, -beam);
    s.quadraticCurveTo(0.4 * len, -beam * 0.8, bow, 0);
    s.quadraticCurveTo(0.4 * len, beam * 0.8, 0.12 * len, beam);
    s.lineTo(-0.3 * len, beam);
    s.quadraticCurveTo(-0.42 * len, beam, -0.5 * len, beam * 0.62);
    s.quadraticCurveTo(-0.54 * len, 0, -0.5 * len, -beam * 0.62);
    return s;
  };
  const layer = (len: number, beam: number, bow: number, y: number, h: number, m: THREE.Material) => {
    const geo = new THREE.ExtrudeGeometry(plan(len, beam, bow), { depth: h, bevelEnabled: false, curveSegments: 10 });
    geo.rotateX(-Math.PI / 2);
    g.add(mesh(geo, m, 0, y, 0));
  };
  layer(0.92, 0.125, 0.47, 0, 0.06, redM); // below the waterline
  layer(0.945, 0.138, 0.49, 0.06, 0.012, white);
  for (let i = 0; i < 4; i++) layer(0.95 + i * 0.012, 0.142 + i * 0.006, 0.5 + i * 0.018, 0.072 + i * 0.036, 0.037, blue);
  layer(1.0, 0.168, 0.565, 0.216, 0.014, white);
  layer(0.97, 0.155, 0.54, 0.222, 0.012, mat('#4d94ff', { roughness: 0.5 })); // deck, blue so the piece keeps its color from above
  // Raised bow.
  g.add(mesh(profile(poly([[0.36, 0.2], [0.53, 0.2], [0.565, 0.25], [0.4, 0.225]]), 0.1, 0.02), blue));
  for (const s of [-1, 1]) {
    for (let i = 0; i < 8; i++) {
      const p = mesh(new THREE.CylinderGeometry(0.013, 0.013, 0.012, 10), lit, -0.36 + i * 0.075, 0.155, s * 0.158);
      p.rotation.x = Math.PI / 2;
      g.add(p);
    }
    for (let i = 0; i < 4; i++) {
      const boat = mesh(new THREE.CapsuleGeometry(0.017, 0.05, 4, 8), white, -0.27 + i * 0.105, 0.375, s * 0.135);
      boat.rotation.z = Math.PI / 2;
      g.add(boat);
      g.add(mesh(new THREE.BoxGeometry(0.07, 0.008, 0.03), redM, -0.27 + i * 0.105, 0.39, s * 0.135));
    }
    g.add(mesh(new THREE.BoxGeometry(0.66, 0.006, 0.006), white, -0.12, 0.27, s * 0.155)); // railing
    for (let i = 0; i < 10; i++) g.add(mesh(new THREE.BoxGeometry(0.005, 0.045, 0.005), white, -0.44 + i * 0.071, 0.25, s * 0.155));
  }
  // Decks, each shorter than the one below, with a strip of lit windows.
  for (const [x, y, w, d] of [[-0.1, 0.234, 0.62, 0.25], [-0.09, 0.304, 0.5, 0.21], [-0.07, 0.374, 0.38, 0.16]]) {
    g.add(mesh(new RoundedBoxGeometry(w, 0.066, d, 3, 0.02), white, x, y + 0.033, 0));
    g.add(mesh(new THREE.BoxGeometry(w + 0.03, 0.008, d + 0.03), white, x, y + 0.068, 0));
    const n = Math.round(w / 0.055);
    for (const s of [-1, 1]) for (let i = 0; i < n; i++) g.add(mesh(new THREE.BoxGeometry(0.026, 0.024, 0.006), GLASS_BLUE, x + ((i + 0.5) / n - 0.5) * (w - 0.05), y + 0.036, s * (d / 2 + 0.001)));
  }
  g.add(mesh(new RoundedBoxGeometry(0.1, 0.06, 0.2, 3, 0.015), white, 0.1, 0.473, 0)); // bridge
  g.add(mesh(new THREE.BoxGeometry(0.008, 0.024, 0.17), GLASS_BLUE, 0.151, 0.478, 0));
  const stacks: THREE.Object3D[] = [];
  for (const x of [-0.2, -0.05]) {
    const lean = (m: THREE.Mesh) => {
      m.rotation.z = 0.12;
      g.add(m);
    };
    lean(mesh(new THREE.CylinderGeometry(0.044, 0.05, 0.19, 18), redM, x, 0.53, 0));
    lean(mesh(new THREE.CylinderGeometry(0.0475, 0.0485, 0.03, 18), white, x - 0.003, 0.555, 0));
    lean(mesh(new THREE.CylinderGeometry(0.048, 0.048, 0.035, 18), black, x - 0.012, 0.63, 0));
    const top = new THREE.Object3D(); // where funnel smoke comes out
    top.position.set(x - 0.014, 0.66, 0);
    g.add(top);
    stacks.push(top);
  }
  g.add(mesh(new THREE.CylinderGeometry(0.006, 0.009, 0.3, 8), wood, 0.3, 0.38, 0)); // mast
  g.add(mesh(new THREE.BoxGeometry(0.008, 0.008, 0.11), wood, 0.3, 0.47, 0));
  g.add(mesh(new THREE.CylinderGeometry(0.005, 0.005, 0.13, 8), wood, -0.47, 0.3, 0));
  g.add(mesh(new THREE.BoxGeometry(0.075, 0.05, 0.005), redM, -0.508, 0.34, 0));
  bake(g);
  g.userData.stacks = stacks;
  return g;
}

/** A twin-engine airliner: tapered fuselage, swept wings with winglets, turbofans and folding landing gear. */
function jet() {
  const g = new THREE.Group();
  const legs: GearLeg[] = [];
  const white = mat('#f4f7fb', { roughness: 0.28 });
  const wingM = mat('#cbd5e1', { roughness: 0.35 });
  const redM = mat('#d8372f', { roughness: 0.3 });
  const dark = mat('#1b2333', { roughness: 0.4 });
  const steel = mat('#8b96a8', { metalness: 0.55, roughness: 0.3 });
  const Y = 0.27;
  g.add(mesh(turned([[-0.54, 0.004], [-0.5, 0.026], [-0.36, 0.062], [-0.22, 0.084], [0.3, 0.086], [0.4, 0.078], [0.47, 0.055], [0.515, 0.026], [0.53, 0.001]]), white, 0, Y, 0));
  // Cockpit glass wraps the nose.
  for (const s of [-1, 1]) {
    const w = mesh(new RoundedBoxGeometry(0.05, 0.026, 0.03, 2, 0.008), dark, 0.425, Y + 0.047, s * 0.035);
    w.rotation.set(s * 0.65, -s * 0.35, -0.45);
    g.add(w);
    for (let i = 0; i < 13; i++) g.add(mesh(new THREE.BoxGeometry(0.018, 0.022, 0.006), dark, -0.24 + i * 0.045, Y + 0.022, s * 0.082));
    const stripe = mesh(new THREE.BoxGeometry(0.62, 0.014, 0.006), redM, 0.04, Y - 0.008, s * 0.084);
    g.add(stripe);
    // Wing: swept, slightly raised at the tip, with a red winglet.
    const wing = new THREE.ExtrudeGeometry(poly([[0.15, 0], [-0.1, 0.5], [-0.19, 0.5], [-0.15, 0.18], [-0.14, 0]]), { depth: 0.012, bevelEnabled: true, bevelSize: 0.006, bevelThickness: 0.006, bevelSegments: 2 });
    wing.rotateX(Math.PI / 2);
    if (s < 0) wing.scale(1, 1, -1);
    if (s < 0) flip(wing);
    const wm = mesh(wing, wingM, 0, Y - 0.035, 0);
    wm.rotation.x = -s * 0.09;
    g.add(wm);
    const wl = mesh(new THREE.ExtrudeGeometry(poly([[0.03, 0], [-0.05, 0.09], [-0.09, 0.09], [-0.06, 0]]), { depth: 0.01, bevelEnabled: false }), redM, -0.12, Y + 0.0, s * 0.498 - 0.005);
    g.add(wl);
    // Turbofan slung under the wing.
    g.add(mesh(turned([[-0.09, 0.026], [-0.03, 0.042], [0.05, 0.046], [0.085, 0.042], [0.085, 0.034], [0.05, 0.03]], 18), white, 0.07, Y - 0.095, s * 0.2));
    g.add(mesh(turned([[0.03, 0.036], [0.055, 0.034], [0.085, 0.001]], 14), dark, 0.055, Y - 0.095, s * 0.2));
    g.add(mesh(turned([[0.072, 0.045], [0.09, 0.04], [0.088, 0.034]], 18), steel, 0.07, Y - 0.095, s * 0.2));
    g.add(mesh(new THREE.BoxGeometry(0.09, 0.05, 0.012), wingM, 0.03, Y - 0.05, s * 0.2));
    // Tailplane.
    const tail = new THREE.ExtrudeGeometry(poly([[-0.37, 0], [-0.48, 0.19], [-0.54, 0.19], [-0.5, 0]]), { depth: 0.01, bevelEnabled: false });
    tail.rotateX(Math.PI / 2);
    if (s < 0) {
      tail.scale(1, 1, -1);
      flip(tail);
    }
    g.add(mesh(tail, wingM, 0, Y + 0.03, 0));
    // Main wheels: two on each leg, which swings inwards into the belly.
    const leg = new THREE.Group();
    leg.position.set(-0.05, Y - 0.045, s * 0.09);
    leg.add(mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.185, 8), steel, 0, -0.0925, 0));
    for (const x of [-0.025, 0.025]) {
      const tyre = mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.03, 14), dark, x, -0.195, 0);
      tyre.rotation.x = Math.PI / 2;
      leg.add(tyre);
    }
    legs.push({ leg: bake(leg), axis: 'x', stowed: (s * Math.PI) / 2, fit: 0.5 });
  }
  // The nose wheel folds back into the nose.
  const front = new THREE.Group();
  front.position.set(0.36, Y - 0.045, 0);
  front.add(mesh(new THREE.CylinderGeometry(0.007, 0.007, 0.19, 8), steel, 0, -0.095, 0));
  const nose = mesh(new THREE.CylinderGeometry(0.026, 0.026, 0.035, 14), dark, 0, -0.199, 0);
  nose.rotation.x = Math.PI / 2;
  front.add(nose);
  legs.push({ leg: bake(front), axis: 'z', stowed: -Math.PI / 2, fit: 1 });
  g.add(mesh(new THREE.ExtrudeGeometry(poly([[-0.3, 0.05], [-0.44, 0.28], [-0.53, 0.28], [-0.5, 0.02]]), { depth: 0.018, bevelEnabled: true, bevelSize: 0.005, bevelThickness: 0.004, bevelSegments: 2 }), redM, 0, Y, -0.009));
  g.add(mesh(new THREE.BoxGeometry(0.11, 0.022, 0.03), white, -0.455, Y + 0.2, 0));
  bake(g);
  legs.forEach(({ leg }) => g.add(leg));
  g.userData.gear = legs;
  return g;
}

/** A landing gear leg, hung from its hinge. `fit` is how short it gets to fit inside once `stowed` (radians). */
interface GearLeg {
  leg: THREE.Group;
  axis: 'x' | 'z';
  stowed: number;
  fit: number;
}
/** Fold a jet's landing gear: 0 = wheels down, 1 = tucked away out of sight. */
export function foldGear(model: THREE.Object3D, up: number) {
  (model.userData.gear as GearLeg[] | undefined)?.forEach(({ leg, axis, stowed, fit }) => {
    leg.rotation[axis] = stowed * up;
    leg.scale.y = 1 + (fit - 1) * up;
    leg.visible = up < 1;
  });
}

/** Mirroring a geometry turns its faces inside out; swap two corners of every triangle to undo that. */
function flip(geo: THREE.BufferGeometry) {
  for (const name of ['position', 'normal', 'uv']) {
    const a = geo.getAttribute(name) as THREE.BufferAttribute | undefined;
    if (!a) continue;
    const n = a.itemSize;
    const v = a.array;
    for (let i = 0; i < a.count; i += 3)
      for (let k = 0; k < n; k++) {
        const t = v[(i + 1) * n + k];
        v[(i + 1) * n + k] = v[(i + 2) * n + k];
        v[(i + 2) * n + k] = t;
      }
  }
}

/** A sightseeing helicopter: bubble canopy, engine housing, slim boom with fin, and landing skids. */
function helicopter() {
  const g = new THREE.Group();
  const greenM = mat('#26a24c', { roughness: 0.28 });
  const deep = mat('#17733a', { roughness: 0.35 });
  const white = mat('#f5f7f2', { roughness: 0.35 });
  const dark = mat('#23262e', { roughness: 0.6 });
  const steel = mat('#8b96a8', { metalness: 0.55, roughness: 0.3 });
  const glass = mat('#8fcdf5', { roughness: 0.06, metalness: 0.3, emissive: '#1d4f7a', emissiveIntensity: 0.25 });
  // Cabin, with the glass nose as the front of the same egg shape.
  const cabin = mesh(turned([[-0.24, 0.03], [-0.18, 0.11], [-0.08, 0.165], [0.05, 0.185], [0.12, 0.183]], 28), greenM, 0.06, 0.32, 0);
  g.add(cabin);
  g.add(mesh(turned([[0.12, 0.183], [0.2, 0.17], [0.28, 0.13], [0.33, 0.075], [0.345, 0.001]], 28), glass, 0.06, 0.32, 0));
  g.add(mesh(turned([[0.108, 0.186], [0.13, 0.19], [0.135, 0.18]], 28), white, 0.06, 0.32, 0));
  const floor = mesh(new THREE.SphereGeometry(0.17, 20, 10, 0, Math.PI * 2, Math.PI * 0.62, Math.PI * 0.38), deep, 0.12, 0.325, 0);
  floor.scale.set(1.55, 1.06, 1.0);
  g.add(floor);
  for (const s of [-1, 1]) {
    g.add(mesh(new RoundedBoxGeometry(0.14, 0.12, 0.02, 3, 0.02), glass, 0.07, 0.365, s * 0.178)); // door window
    g.add(mesh(new THREE.BoxGeometry(0.18, 0.016, 0.012), white, 0.05, 0.275, s * 0.18));
    // Skid with a turned-up toe and two struts.
    const curve = new THREE.CatmullRomCurve3([new THREE.Vector3(-0.22, 0.022, 0), new THREE.Vector3(0, 0.02, 0), new THREE.Vector3(0.24, 0.022, 0), new THREE.Vector3(0.33, 0.045, 0), new THREE.Vector3(0.36, 0.085, 0)]);
    g.add(mesh(new THREE.TubeGeometry(curve, 16, 0.014, 8), dark, 0.02, 0, s * 0.19));
    for (const x of [-0.08, 0.17]) {
      const strut = mesh(new THREE.CylinderGeometry(0.01, 0.01, 0.17, 8), steel, x, 0.095, s * 0.15);
      strut.rotation.x = -s * 0.5;
      g.add(strut);
    }
    const ex = mesh(new THREE.CylinderGeometry(0.022, 0.026, 0.07, 12), steel, -0.14, 0.5, s * 0.05);
    ex.rotation.z = 1.25;
    g.add(ex);
  }
  g.add(mesh(new RoundedBoxGeometry(0.28, 0.1, 0.15, 4, 0.04), deep, -0.01, 0.51, 0)); // engine
  const boom = mesh(new THREE.CylinderGeometry(0.022, 0.06, 0.46, 14), greenM, -0.37, 0.375, 0);
  boom.rotation.z = Math.PI / 2 - 0.1;
  g.add(boom);
  const band = mesh(new THREE.CylinderGeometry(0.035, 0.038, 0.05, 14), white, -0.45, 0.383, 0);
  band.rotation.z = Math.PI / 2 - 0.1;
  g.add(band);
  g.add(mesh(profile(poly([[-0.53, 0.37], [-0.6, 0.55], [-0.66, 0.55], [-0.63, 0.31], [-0.58, 0.31]]), 0.024, 0.006), deep));
  g.add(mesh(new THREE.BoxGeometry(0.07, 0.012, 0.2), deep, -0.52, 0.395, 0));
  g.add(mesh(new THREE.CylinderGeometry(0.016, 0.022, 0.12, 10), steel, 0.04, 0.6, 0));
  bake(g);

  const tailRotor = new THREE.Group();
  tailRotor.position.set(-0.6, 0.44, 0.03);
  for (const a of [0, Math.PI / 2]) {
    const b = mesh(new THREE.BoxGeometry(0.21, 0.022, 0.008), dark);
    b.rotation.z = a;
    tailRotor.add(b);
  }
  tailRotor.add(mesh(new THREE.SphereGeometry(0.016, 10, 8), steel));
  g.add(bake(tailRotor));

  const rotor = new THREE.Group();
  rotor.position.set(0.04, 0.66, 0);
  const tip = mat('#f2c14e');
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2;
    const put = (geo: THREE.BufferGeometry, m: THREE.Material, r: number) => {
      const b = mesh(geo, m, Math.cos(a) * r, 0, -Math.sin(a) * r);
      b.rotation.y = a;
      rotor.add(b);
    };
    put(new THREE.BoxGeometry(0.5, 0.01, 0.05), dark, 0.31);
    put(new THREE.BoxGeometry(0.04, 0.012, 0.051), tip, 0.55);
    put(new THREE.BoxGeometry(0.1, 0.022, 0.024), steel, 0.05);
  }
  rotor.add(mesh(new THREE.SphereGeometry(0.032, 12, 8), steel));
  g.add(bake(rotor));
  g.userData.rotor = rotor;
  g.userData.tailRotor = tailRotor;
  return g;
}

const BUILDERS: Record<string, () => THREE.Group> = { car, ship, jet, helicopter };

export function tokenModel(token: string): THREE.Group {
  const model = (BUILDERS[token] ?? car)();
  model.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) (o as THREE.Mesh).castShadow = true;
  });
  return model;
}

/** A chunky toy house in the owner's colour, about 1 unit wide, sitting on y = 0. */
export function houseModel(color: string, level: number): THREE.Group {
  const g = new THREE.Group();
  const wall = mat(new THREE.Color(color).lerp(new THREE.Color('#ffffff'), 0.25));
  const roofM = mat(color, { roughness: 0.5 });
  g.add(mesh(new RoundedBoxGeometry(0.7, 0.5, 0.7, 3, 0.06), wall, 0, 0.25, 0));
  const roof = mesh(new THREE.ConeGeometry(0.62, 0.42, 4, 1), roofM, 0, 0.7, 0);
  roof.rotation.y = Math.PI / 4;
  g.add(roof);
  g.add(mesh(new THREE.BoxGeometry(0.1, 0.22, 0.1), mat('#7a3e2a'), 0.18, 0.82, 0.14)); // chimney
  g.add(mesh(new THREE.BoxGeometry(0.02, 0.26, 0.16), mat('#3b2a20'), 0.355, 0.13, 0)); // door
  for (const z of [-0.2, 0.2]) g.add(mesh(new THREE.BoxGeometry(0.02, 0.12, 0.12), GLASS(), 0.355, 0.32, z));
  // Level badge on the roof ridge, readable from above.
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const x = c.getContext('2d')!;
  x.fillStyle = '#0b1220';
  x.beginPath();
  x.arc(32, 32, 30, 0, Math.PI * 2);
  x.fill();
  x.fillStyle = '#ffffff';
  x.font = 'bold 40px system-ui, sans-serif';
  x.textAlign = 'center';
  x.textBaseline = 'middle';
  x.fillText(String(level), 32, 35);
  const badge = new THREE.Mesh(new THREE.PlaneGeometry(0.34, 0.34), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true }));
  badge.rotation.x = -Math.PI / 2;
  badge.rotation.z = Math.PI / 2;
  badge.position.y = 0.93;
  g.add(badge);
  g.traverse((o) => {
    if ((o as THREE.Mesh).isMesh && o !== badge) (o as THREE.Mesh).castShadow = true;
  });
  return g;
}

let puffTex: THREE.Texture | null = null;
/** Soft round sprite texture for smoke and dust. */
export function puffTexture() {
  if (puffTex) return puffTex;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const x = c.getContext('2d')!;
  const grad = x.createRadialGradient(28, 26, 2, 32, 32, 31);
  grad.addColorStop(0, 'rgba(255,252,246,1)');
  grad.addColorStop(0.55, 'rgba(214,208,198,0.85)');
  grad.addColorStop(1, 'rgba(160,152,142,0)');
  x.fillStyle = grad;
  x.fillRect(0, 0, 64, 64);
  puffTex = new THREE.CanvasTexture(c);
  return puffTex;
}

/** A jail grate seen from above (bars across a frame) and a padlock, 1 unit square. */
export function jailModel() {
  const g = new THREE.Group();
  const iron = mat('#4a5263', { metalness: 0.75, roughness: 0.32 });
  const grate = new THREE.Group();
  const frameW = 0.06;
  for (const z of [-0.5, 0.5]) grate.add(mesh(new THREE.BoxGeometry(1.06, 0.06, frameW), iron, 0, 0, z));
  for (const x of [-0.5, 0.5]) grate.add(mesh(new THREE.BoxGeometry(frameW, 0.06, 1.06), iron, x, 0, 0));
  for (let i = 1; i < 6; i++) {
    const bar = mesh(new THREE.CylinderGeometry(0.025, 0.025, 1.0, 10), iron, -0.5 + i / 6, 0.02, 0);
    bar.rotation.x = Math.PI / 2;
    grate.add(bar);
  }
  const cross = mesh(new THREE.BoxGeometry(1.0, 0.04, 0.04), iron, 0, 0.04, 0);
  grate.add(cross);
  for (const x of [-0.5, 0.5]) for (const z of [-0.5, 0.5]) grate.add(mesh(new THREE.SphereGeometry(0.045, 10, 8), iron, x, 0.02, z));
  g.add(grate);

  // Padlock in the middle of the grate, shackle pointing up the screen.
  const lock = new THREE.Group();
  const brass = mat('#e0a92a', { metalness: 0.8, roughness: 0.28 });
  lock.add(mesh(new RoundedBoxGeometry(0.26, 0.08, 0.22, 3, 0.03), brass, 0, 0, 0.08));
  const hole = mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.09, 8), mat('#2a1d08'), 0, 0.005, 0.1);
  lock.add(hole);
  const shackle = new THREE.Group();
  const loop = mesh(new THREE.TorusGeometry(0.085, 0.022, 8, 20, Math.PI), mat('#cfd5df', { metalness: 0.85, roughness: 0.25 }), 0, 0, 0);
  loop.rotation.x = -Math.PI / 2;
  loop.rotation.z = Math.PI;
  shackle.add(loop);
  shackle.position.set(0, 0.01, -0.03);
  lock.add(shackle);
  lock.position.set(0, 0.06, -0.1);
  lock.scale.setScalar(1.5);
  g.add(lock);
  g.userData = { grate, lock, shackle };
  return g;
}

let glowMap: THREE.Texture | null = null;
/** A soft-edged pool of light, brightest where a house stands. */
export function glowTexture() {
  if (glowMap) return glowMap;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  const img = g.createImageData(64, 64);
  for (let y = 0; y < 64; y++)
    for (let x = 0; x < 64; x++) {
      const [u, v] = [Math.abs((x + 0.5) / 32 - 1), Math.abs((y + 0.5) / 32 - 1)];
      const away = Math.min(1, (u ** 3 + v ** 3) ** (1 / 3));
      const k = 1 - away;
      img.data.set([255, 255, 255, 255 * k * k * (3 - 2 * k)], (y * 64 + x) * 4);
    }
  g.putImageData(img, 0, 0);
  return (glowMap = new THREE.CanvasTexture(c));
}
