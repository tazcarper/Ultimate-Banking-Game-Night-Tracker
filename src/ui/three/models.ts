import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';

/**
 * Low-poly, toy-like token models, built from primitives so there are no asset files.
 * Every model is about 1 unit long, sits on y = 0 and points its nose along +x.
 * Parts that animate on their own (rotors, wheels) are tagged in `userData`.
 */

const mat = (color: THREE.ColorRepresentation, opts: Partial<THREE.MeshStandardMaterialParameters> = {}) =>
  new THREE.MeshStandardMaterial({ color, roughness: 0.42, metalness: 0.05, ...opts });

const GLASS = () => mat('#9fd3ff', { roughness: 0.12, metalness: 0.2, emissive: '#1d4f7a', emissiveIntensity: 0.25 });
const TYRE = () => mat('#1a1a1f', { roughness: 0.8 });
const CHROME = () => mat('#d9dee7', { roughness: 0.2, metalness: 0.7 });

function mesh(geo: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, z = 0) {
  const o = new THREE.Mesh(geo, m);
  o.position.set(x, y, z);
  o.castShadow = true;
  return o;
}

function car() {
  const g = new THREE.Group();
  const red = mat('#e23b3b');
  g.add(mesh(new RoundedBoxGeometry(1, 0.26, 0.5, 4, 0.1), red, 0, 0.2, 0));
  // Cabin sits back from the nose, so the long bonnet says "front".
  const cabin = mesh(new RoundedBoxGeometry(0.46, 0.22, 0.44, 4, 0.09), mat('#ff6f61'), -0.1, 0.4, 0);
  g.add(cabin);
  g.add(mesh(new THREE.BoxGeometry(0.06, 0.15, 0.38), GLASS(), 0.14, 0.41, 0)); // windscreen
  g.add(mesh(new THREE.BoxGeometry(0.05, 0.13, 0.36), GLASS(), -0.33, 0.41, 0)); // rear window
  for (const z of [-0.23, 0.23]) g.add(mesh(new THREE.BoxGeometry(0.3, 0.12, 0.02), GLASS(), -0.1, 0.42, z)); // side windows
  const wheels: THREE.Object3D[] = [];
  for (const x of [-0.3, 0.3])
    for (const z of [-0.25, 0.25]) {
      const w = mesh(new THREE.CylinderGeometry(0.13, 0.13, 0.1, 14), TYRE(), x, 0.13, z);
      w.rotation.x = Math.PI / 2;
      wheels.push(w);
      g.add(w);
      const hub = mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.11, 10), CHROME(), x, 0.13, z);
      hub.rotation.x = Math.PI / 2;
      g.add(hub);
    }
  for (const z of [-0.16, 0.16])
    g.add(mesh(new THREE.SphereGeometry(0.05, 10, 8), mat('#fff3b0', { emissive: '#ffd84a', emissiveIntensity: 0.9 }), 0.5, 0.22, z));
  for (const z of [-0.17, 0.17])
    g.add(mesh(new THREE.BoxGeometry(0.03, 0.05, 0.08), mat('#ff2a2a', { emissive: '#ff0000', emissiveIntensity: 0.6 }), -0.5, 0.24, z));
  g.userData.wheels = wheels;
  return g;
}

function ship() {
  const g = new THREE.Group();
  const hullShape = new THREE.Shape();
  hullShape.moveTo(-0.5, -0.2);
  hullShape.lineTo(0.18, -0.2);
  hullShape.quadraticCurveTo(0.44, -0.18, 0.56, 0);
  hullShape.quadraticCurveTo(0.44, 0.18, 0.18, 0.2);
  hullShape.lineTo(-0.5, 0.2);
  hullShape.quadraticCurveTo(-0.56, 0, -0.5, -0.2);
  const hull = new THREE.ExtrudeGeometry(hullShape, { depth: 0.2, bevelEnabled: true, bevelSize: 0.03, bevelThickness: 0.03, bevelSegments: 2 });
  hull.rotateX(Math.PI / 2); // shape XY → ground XZ, extruded downwards
  hull.translate(0, 0.25, 0);
  g.add(mesh(hull, mat('#1f4e8c')));
  const deck = hull.clone();
  deck.scale(0.92, 0.1, 0.85);
  deck.translate(0, 0.25, 0);
  g.add(mesh(deck, mat('#efe8d8')));
  g.add(mesh(new RoundedBoxGeometry(0.46, 0.18, 0.26, 3, 0.05), mat('#ffffff'), -0.1, 0.36, 0));
  g.add(mesh(new RoundedBoxGeometry(0.16, 0.12, 0.22, 3, 0.04), mat('#ffffff'), 0.12, 0.47, 0));
  g.add(mesh(new THREE.BoxGeometry(0.02, 0.05, 0.2), GLASS(), 0.205, 0.49, 0));
  const stacks: THREE.Object3D[] = [];
  for (const x of [-0.24, -0.06]) {
    g.add(mesh(new THREE.CylinderGeometry(0.06, 0.07, 0.2, 14), mat('#e23b3b'), x, 0.53, 0));
    g.add(mesh(new THREE.CylinderGeometry(0.062, 0.062, 0.05, 14), mat('#1a1a1f'), x, 0.64, 0));
    const top = new THREE.Object3D(); // where funnel smoke comes out
    top.position.set(x, 0.68, 0);
    g.add(top);
    stacks.push(top);
  }
  g.userData.stacks = stacks;
  return g;
}

function jet() {
  const g = new THREE.Group();
  const white = mat('#f2f5fa');
  const wingM = mat('#c3cfdd');
  const body = mesh(new THREE.CapsuleGeometry(0.09, 0.8, 6, 14), white, 0, 0.3, 0);
  body.rotation.z = Math.PI / 2;
  g.add(body);
  const nose = mesh(new THREE.SphereGeometry(0.09, 14, 10), white, 0.45, 0.3, 0);
  nose.scale.set(1.5, 1, 1);
  g.add(nose);
  const cockpit = mesh(new THREE.SphereGeometry(0.06, 12, 8), GLASS(), 0.4, 0.36, 0);
  cockpit.scale.set(1.6, 0.6, 0.9);
  g.add(cockpit);
  const wing = new THREE.Shape();
  wing.moveTo(0.12, 0);
  wing.lineTo(-0.1, 0.52);
  wing.lineTo(-0.2, 0.52);
  wing.lineTo(-0.12, 0);
  const wingGeo = new THREE.ExtrudeGeometry(wing, { depth: 0.03, bevelEnabled: false });
  for (const side of [1, -1]) {
    const w = mesh(wingGeo, wingM, 0, 0.27, 0);
    w.rotation.x = side === 1 ? Math.PI / 2 : -Math.PI / 2;
    w.position.y = side === 1 ? 0.29 : 0.26;
    g.add(w);
    const eng = mesh(new THREE.CylinderGeometry(0.045, 0.04, 0.16, 12), mat('#8792a3', { metalness: 0.5, roughness: 0.3 }), 0.02, 0.24, 0.22 * side);
    eng.rotation.z = Math.PI / 2;
    g.add(eng);
  }
  const tail = new THREE.Shape();
  tail.moveTo(-0.34, 0);
  tail.lineTo(-0.47, 0.2);
  tail.lineTo(-0.53, 0.2);
  tail.lineTo(-0.5, 0);
  const tailGeo = new THREE.ExtrudeGeometry(tail, { depth: 0.025, bevelEnabled: false });
  for (const side of [1, -1]) {
    const t = mesh(tailGeo, wingM, 0, 0.31, 0);
    t.rotation.x = side === 1 ? Math.PI / 2 : -Math.PI / 2;
    g.add(t);
  }
  const fin = mesh(tailGeo, mat('#e23b3b'), 0, 0.32, -0.012);
  g.add(fin);
  const stripe = mesh(new THREE.BoxGeometry(0.7, 0.02, 0.02), mat('#e23b3b'), 0, 0.36, 0.085);
  g.add(stripe);
  const stripe2 = stripe.clone();
  stripe2.position.z = -0.085;
  g.add(stripe2);
  return g;
}

function helicopter() {
  const g = new THREE.Group();
  const yellow = mat('#f4c21b');
  const body = mesh(new THREE.SphereGeometry(0.24, 18, 14), yellow, 0.06, 0.34, 0);
  body.scale.set(1.25, 0.95, 0.9);
  g.add(body);
  const canopy = mesh(new THREE.SphereGeometry(0.2, 18, 12, 0, Math.PI), GLASS(), 0.14, 0.38, 0);
  canopy.rotation.y = Math.PI / 2;
  canopy.rotation.z = -0.25;
  canopy.scale.set(0.85, 0.85, 0.85);
  g.add(canopy);
  const boom = mesh(new THREE.CylinderGeometry(0.035, 0.06, 0.5, 10), yellow, -0.38, 0.4, 0);
  boom.rotation.z = Math.PI / 2 - 0.12;
  g.add(boom);
  g.add(mesh(new THREE.BoxGeometry(0.1, 0.16, 0.02), mat('#d99f00'), -0.6, 0.48, 0));
  const tailRotor = new THREE.Group();
  tailRotor.position.set(-0.6, 0.5, 0.04);
  tailRotor.add(mesh(new THREE.BoxGeometry(0.26, 0.03, 0.01), mat('#333')));
  g.add(tailRotor);
  for (const z of [-0.17, 0.17]) {
    const skid = mesh(new THREE.CapsuleGeometry(0.018, 0.5, 4, 8), mat('#3a3f4a'), 0.04, 0.06, z);
    skid.rotation.z = Math.PI / 2;
    g.add(skid);
    for (const x of [-0.08, 0.18]) g.add(mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.16, 6), mat('#3a3f4a'), x, 0.13, z * 0.85));
  }
  g.add(mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.12, 8), mat('#333'), 0.04, 0.6, 0));
  const rotor = new THREE.Group();
  rotor.position.set(0.04, 0.66, 0);
  const blade = new THREE.BoxGeometry(1.15, 0.015, 0.06);
  const bm = mat('#2a2d35');
  rotor.add(mesh(blade, bm));
  const b2 = mesh(blade, bm);
  b2.rotation.y = Math.PI / 2;
  rotor.add(b2);
  rotor.add(mesh(new THREE.SphereGeometry(0.045, 10, 8), mat('#555')));
  g.add(rotor);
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

  // Padlock hangs on the bottom edge of the grate (front, as seen on screen).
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
  lock.position.set(0.52, 0.06, 0);
  lock.rotation.y = Math.PI / 2;
  lock.scale.setScalar(1.5);
  g.add(lock);
  g.userData = { grate, lock, shackle };
  return g;
}
