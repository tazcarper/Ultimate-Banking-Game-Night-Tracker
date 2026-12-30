import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { Kit, material } from './hoods';

/** Mock-ups only. 1 unit = the width of the enclosure; +z is towards the viewer. */
export interface Idea { g: THREE.Group; step: (t: number) => void; floor: number }
const solid = (k: Kit) => { const m = new THREE.Mesh(k.merge(), material); m.castShadow = m.receiveShadow = true; return m; };
const glowMat = (color: string, opacity: number) => new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor, side: THREE.DoubleSide, toneMapped: false });
/** A flat fan of light on the ground, fading along its length. */
function fan(len: number, half: number, color: string, opacity: number) {
  const n = 18, pos: number[] = [], col: number[] = [], c = new THREE.Color(color);
  for (let i = 0; i < n; i++) {
    const [a, b] = [i, i + 1].map((j) => ((j / n) * 2 - 1) * half);
    const e = (x: number) => 1 - (Math.abs(x) / half) ** 3;
    pos.push(0, 0, 0, Math.sin(a) * len, 0, Math.cos(a) * len, Math.sin(b) * len, 0, Math.cos(b) * len);
    for (const s of [Math.max(e(a), e(b)), 0.12 * e(a), 0.12 * e(b)]) col.push(c.r * s, c.g * s, c.b * s);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  const m = glowMat('#ffffff', opacity); m.vertexColors = true;
  return new THREE.Mesh(g, m);
}
function pool(r: number, color: string, opacity: number) {
  const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d')!;
  const g = x.createRadialGradient(32, 32, 0, 32, 32, 32); g.addColorStop(0, '#fff'); g.addColorStop(1, '#000'); x.fillStyle = g; x.fillRect(0, 0, 64, 64);
  const m = glowMat(color, opacity); m.map = new THREE.CanvasTexture(c);
  const p = new THREE.Mesh(new THREE.PlaneGeometry(r * 2, r * 2).rotateX(-Math.PI / 2), m); return p;
}
function slab(color: string, h: number, r = 0.07, w = 1) {
  const m = new THREE.Mesh(new RoundedBoxGeometry(w, h, w, 4, Math.min(r, h / 2 - 0.001)), new THREE.MeshStandardMaterial({ color, roughness: 0.9 }));
  m.position.y = h / 2; m.receiveShadow = true; return m;
}

/** 1. Prison yard: four walls with razor wire, a cell block, a watchtower with a sweeping searchlight. */
function yard(): Idea {
  const g = new THREE.Group(); const k = new Kit('#f39a1f');
  k.paint({ '#b5afa2': 'stone', '#a49d8f': 'stone', '#8d9296': 'metal', '#7d7a74': 'ribs' });
  k.box(1, 0.02, 1, '#8b8880', 0, 0, 0);
  // A painted court.
  const line = '#efe9da';
  for (const s of [-1, 1]) { k.box(0.62, 0.004, 0.014, line, -0.02, 0.02, 0.1 + s * 0.27); k.box(0.014, 0.004, 0.55, line, -0.02 + s * 0.31, 0.02, 0.1); }
  k.box(0.014, 0.004, 0.55, line, -0.02, 0.02, 0.1);
  k.add(new THREE.TorusGeometry(0.1, 0.007, 4, 28), line, -0.02, 0.022, 0.1).rotation.x = Math.PI / 2;
  const w = 0.055, h = 0.2;
  for (const s of [-1, 1]) { k.box(w, h, 1, '#b5afa2', s * (0.5 - w / 2), 0, 0); k.box(1, h, w, '#b5afa2', 0, 0, s * (0.5 - w / 2)); }
  for (const s of [-1, 1]) { k.box(w + 0.02, 0.02, 1.02, '#d8d2c4', s * (0.5 - w / 2), h, 0); k.box(1.02, 0.02, w + 0.02, '#d8d2c4', 0, h, s * (0.5 - w / 2)); }
  // Razor wire.
  for (let i = 0; i < 15; i++) { const p = -0.47 + (i / 14) * 0.94;
    for (const s of [-1, 1]) { const a = k.add(new THREE.TorusGeometry(0.036, 0.007, 4, 12), '#e4e9ee', p, h + 0.05, s * 0.472); a.rotation.y = 1.1; const b = k.add(new THREE.TorusGeometry(0.036, 0.007, 4, 12), '#e4e9ee', s * 0.472, h + 0.05, p); b.rotation.y = 0.45; } }
  // The cell block along the back.
  k.box(0.68, 0.36, 0.22, '#a49d8f', -0.12, 0, -0.35); k.box(0.72, 0.03, 0.26, '#6d6a64', -0.12, 0.36, -0.35);
  k.box(0.2, 0.05, 0.1, '#7d7a74', -0.25, 0.39, -0.36);
  for (let i = 0; i < 5; i++) { const x = -0.38 + i * 0.13; k.box(0.085, 0.15, 0.02, '#20242e', x, 0.12, -0.238); for (const b of [-0.025, 0, 0.025]) k.box(0.009, 0.15, 0.012, '#dfe3e8', x + b, 0.12, -0.226); }
  // The gate, in the front wall.
  k.box(0.2, 0.17, 0.07, '#33394a', 0, 0, 0.4725); for (let i = 0; i < 6; i++) k.box(0.01, 0.17, 0.08, '#aeb6c4', -0.08 + i * 0.032, 0, 0.4725);
  // The watchtower.
  k.cyl(0.075, 0.44, '#a49d8f', 0.37, 0, -0.37); k.cyl(0.115, 0.03, '#d8d2c4', 0.37, 0.44, -0.37); k.cyl(0.085, 0.09, '#28405c', 0.37, 0.47, -0.37); k.cone(0.13, 0.09, '#f39a1f', 0.37, 0.56, -0.37);
  g.add(solid(k));
  const beam = fan(1.0, 0.3, '#fff0b0', 0.75); beam.position.set(0.33, 0.032, -0.33); g.add(beam);
  const spot = pool(0.24, '#ffe9a0', 0.55); g.add(spot);
  return { g, floor: 0.026, step: (t) => { const a = -0.78 + Math.sin(t * 0.7) * 0.55; beam.rotation.y = a; spot.position.set(0.33 + Math.sin(a) * 0.62, 0.034, -0.33 + Math.cos(a) * 0.62); } };
}

/** 2. The Rock: an island in cold water, with a lighthouse, a cell house and sharks. */
function rock(): Idea {
  const g = new THREE.Group(); const k = new Kit('#d8372f');
  k.paint({ '#d5cdbb': 'stucco', '#857d72': 'stone', '#6f685f': 'stone' });
  const sea = slab('#0f4f78', 0.05, 0.1); (sea.material as THREE.MeshStandardMaterial).roughness = 0.35; g.add(sea);
  const foam: THREE.Mesh[] = [];
  const shape = (r: number, wob: number) => { const s = new THREE.Shape(); for (let i = 0; i <= 40; i++) { const a = (i / 40) * Math.PI * 2; const q = r * (1 + wob * (Math.sin(a * 3 + 1) * 0.5 + Math.sin(a * 5) * 0.35)); s[i ? 'lineTo' : 'moveTo'](Math.cos(a) * q * 1.08, Math.sin(a) * q); } return s; };
  for (const r of [0.375, 0.41]) { const m = new THREE.Mesh(new THREE.ShapeGeometry(shape(r, 0.1)).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#bfe9f5', transparent: true, opacity: 0.35, depthWrite: false })); m.position.y = 0.053; foam.push(m); g.add(m); }
  const isle = (r: number, h: number, y: number, color: string) => { const geo = new THREE.ExtrudeGeometry(shape(r, 0.1), { depth: h, bevelEnabled: true, bevelSize: 0.025, bevelThickness: 0.02, bevelSegments: 2 }).rotateX(-Math.PI / 2); const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color, roughness: 0.95, flatShading: true })); m.position.y = y; m.castShadow = m.receiveShadow = true; g.add(m); };
  isle(0.345, 0.04, 0.04, '#7d7468'); isle(0.29, 0.04, 0.09, '#a89d84');
  for (let i = 0; i < 16; i++) { const a = (i / 16) * Math.PI * 2 + 0.2; if (Math.sin(a) > 0.86) continue; const m = k.add(new THREE.DodecahedronGeometry(0.035 + ((i * 7) % 5) * 0.006), '#857d72', Math.cos(a) * 0.36, 0.1, Math.sin(a) * 0.335); m.rotation.set(i, i * 2, i * 3); }
  const y = 0.14;
  k.box(0.36, 0.2, 0.15, '#d5cdbb', -0.06, y, -0.2); k.box(0.39, 0.025, 0.18, '#6f685f', -0.06, y + 0.2, -0.2); k.box(0.12, 0.07, 0.1, '#d5cdbb', -0.06, y + 0.22, -0.2); k.box(0.14, 0.015, 0.12, '#6f685f', -0.06, y + 0.29, -0.2);
  for (let i = 0; i < 4; i++) { const x = -0.19 + i * 0.087; k.box(0.055, 0.1, 0.02, '#20242e', x, y + 0.06, -0.123); for (const b of [-0.014, 0.014]) k.box(0.008, 0.1, 0.012, '#dfe3e8', x + b, y + 0.06, -0.112); }
  // Lighthouse: red and white.
  for (let i = 0; i < 4; i++) k.cyl(0.062 - i * 0.006, 0.09, i % 2 ? '#d8372f' : '#f6f2e8', 0.225, y + i * 0.09, -0.17, 0.056 - i * 0.006, 20);
  k.cyl(0.058, 0.014, '#2a2e38', 0.225, y + 0.36, -0.17); k.add(new THREE.CylinderGeometry(0.03, 0.03, 0.05, 14), '#ffe48a', 0.225, y + 0.4, -0.17, 0.8, 'lamp'); k.cone(0.05, 0.05, '#d8372f', 0.225, y + 0.425, -0.17);
  // The jetty.
  k.box(0.09, 0.02, 0.2, '#8a6a48', -0.02, 0.1, 0.4); for (const s of [-1, 1]) for (const z of [0.36, 0.48]) k.cyl(0.01, 0.12, '#5f452d', -0.02 + s * 0.045, 0.03, z);
  g.add(solid(k));
  const beams = [0, Math.PI].map((r) => { const b = fan(0.5, 0.24, '#ffeaa0', 0.75); b.position.set(0.225, y + 0.4, -0.17); b.userData.r = r; g.add(b); return b; });
  const sharks = [0, 1, 2].map((i) => {
    const s = new THREE.Group();
    const body = new THREE.Shape(); body.moveTo(0.075, 0); body.quadraticCurveTo(0.03, 0.026, -0.05, 0.006); body.lineTo(-0.085, 0.03); body.lineTo(-0.072, 0); body.lineTo(-0.085, -0.03); body.lineTo(-0.05, -0.006); body.quadraticCurveTo(0.03, -0.026, 0.075, 0);
    const b = new THREE.Mesh(new THREE.ShapeGeometry(body).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#072a43', transparent: true, opacity: 0.85, side: THREE.DoubleSide })); b.position.y = 0.056;
    const f = new THREE.Shape(); f.moveTo(0.03, 0); f.quadraticCurveTo(0.0, 0.05, -0.03, 0.065); f.quadraticCurveTo(-0.018, 0.03, -0.022, 0);
    const fin = new THREE.Mesh(new THREE.ExtrudeGeometry(f, { depth: 0.012, bevelEnabled: false }), new THREE.MeshStandardMaterial({ color: '#8fa3b2', roughness: 0.5 })); fin.position.set(0, 0.055, -0.006); fin.castShadow = true;
    s.add(b, fin); s.scale.setScalar(1.45); s.userData.a = i * 2.1; g.add(s); return s; });
  return { g, floor: y + 0.012, step: (t) => {
    beams.forEach((b) => (b.rotation.y = b.userData.r + t * 0.8));
    foam.forEach((f, i) => { const q = 1 + Math.sin(t * 1.3 + i * 2) * 0.02; f.scale.set(q, 1, q); (f.material as THREE.MeshBasicMaterial).opacity = 0.3 + Math.sin(t * 1.3 + i) * 0.1; });
    sharks.forEach((s) => { const a = s.userData.a + t * 0.35; const p = (x: number) => { const c = Math.cos(x), z = Math.sin(x); const q = 0.435 / (Math.abs(c) ** 4 + Math.abs(z) ** 4) ** 0.25; return [c * q, z * q]; }; const [x, z] = p(a), [x2, z2] = p(a + 0.05); s.position.set(x, 0, z); s.rotation.y = -Math.atan2(z2 - z, x2 - x) + Math.sin(t * 5 + s.userData.a) * 0.12; });
  } };
}

/** 3. Dollhouse cell: a cell with its roof off. Bunk, toilet, barred front, one bare bulb. */
function cell(): Idea {
  const g = new THREE.Group(); const k = new Kit('#f39a1f');
  k.paint({ '#9c968a': 'brick', '#c9b48c': 'cloth' });
  k.box(1, 0.02, 1, '#77736b', 0, 0, 0);
  for (let i = 0; i < 6; i++) for (let j = 0; j < 6; j++) k.box(0.148, 0.004, 0.148, (i + j) % 2 ? '#cfc8b8' : '#8f9a94', -0.375 + i * 0.15, 0.02, -0.375 + j * 0.15);
  const w = 0.085, h = 0.4;
  for (const s of [-1, 1]) { k.box(w, h, 0.93, '#9c968a', s * (0.5 - w / 2), 0, -0.035); k.box(w + 0.012, 0.02, 0.94, '#ddd6c6', s * (0.5 - w / 2), h, -0.035); }
  k.box(1, h, w, '#9c968a', 0, 0, -0.5 + w / 2); k.box(1.01, 0.02, w + 0.012, '#ddd6c6', 0, h, -0.5 + w / 2);
  // A barred window in the back wall, with daylight behind it.
  k.add(new THREE.BoxGeometry(0.24, 0.17, 0.02), '#bfe3ff', 0.12, 0.26, -0.41, 0.5, 'lamp'); for (let i = 0; i < 4; i++) k.box(0.014, 0.17, 0.014, '#2a2e38', 0.045 + i * 0.05, 0.175, -0.395);
  // Bunk, pillow, blanket; toilet; tally marks.
  k.box(0.2, 0.09, 0.46, '#5a6375', -0.3, 0.02, -0.17); k.box(0.19, 0.03, 0.45, '#efe9dc', -0.3, 0.11, -0.17); k.box(0.2, 0.035, 0.27, '#e07b1c', -0.3, 0.112, -0.08); k.box(0.14, 0.035, 0.09, '#ffffff', -0.3, 0.14, -0.34);
  k.box(0.13, 0.15, 0.05, '#f4f6f8', 0.31, 0.02, -0.38); k.cyl(0.06, 0.1, '#f4f6f8', 0.31, 0.02, -0.29); k.cyl(0.04, 0.006, '#7fb6d6', 0.31, 0.12, -0.29);
  // The front: bars, standing up, with a door and its lock.
  const steel = '#3c4558';
  for (const y of [0.02, 0.36]) k.box(1, 0.03, 0.035, steel, 0, y, 0.46);
  for (let i = 0; i <= 12; i++) k.cyl(0.012, 0.36, steel, -0.48 + i * 0.08, 0.02, 0.46);
  k.box(0.09, 0.09, 0.05, '#e0a92a', 0.2, 0.17, 0.485);
  for (const x of [-0.12, 0.2]) k.box(0.028, 0.38, 0.045, steel, x, 0.02, 0.46);
  g.add(solid(k));
  const lamp = pool(0.45, '#ffd98a', 0.4); lamp.position.set(0.05, 0.03, 0.08); g.add(lamp);
  return { g, floor: 0.026, step: (t) => { (lamp.material as THREE.MeshBasicMaterial).opacity = 0.4 - (Math.sin(t * 23) * Math.sin(t * 3.1) > 0.82 ? 0.22 : 0); } };
}

/** 4. Busted: no building at all. Police cars close in, lights flashing, behind tape. */
function busted(): Idea {
  const g = new THREE.Group();
  const road = slab('#2b3038', 0.02, 0.009); g.add(road);
  const mk = () => { const k = new Kit('#1c3f94'); k.paint({});
    k.add(new RoundedBoxGeometry(0.15, 0.06, 0.31, 3, 0.025), '#f5f7fa', 0, 0.055, 0); k.add(new RoundedBoxGeometry(0.154, 0.05, 0.1, 3, 0.02), '#161a22', 0, 0.057, -0.105); k.add(new RoundedBoxGeometry(0.154, 0.05, 0.09, 3, 0.02), '#161a22', 0, 0.057, 0.112);
    k.add(new RoundedBoxGeometry(0.128, 0.055, 0.15, 3, 0.022), '#27405c', 0, 0.105, -0.012); k.box(0.118, 0.012, 0.1, '#f5f7fa', 0, 0.128, -0.012);
    for (const x of [-1, 1]) { for (const z of [-0.095, 0.095]) k.cyl(0.03, 0.022, '#101216', x * 0.07, 0.02, z).rotation.z = Math.PI / 2; k.add(new THREE.SphereGeometry(0.013, 8, 6), '#fff3c0', x * 0.05, 0.06, 0.155, 0.8, 'lamp'); }
    k.box(0.11, 0.016, 0.03, '#d9dde3', 0, 0.138, -0.012);
    const c = new THREE.Group(); c.add(solid(k));
    const bulbs = ['#ff2436', '#2f6bff'].map((col, i) => { const m = new THREE.Mesh(new RoundedBoxGeometry(0.05, 0.03, 0.032, 2, 0.01), new THREE.MeshBasicMaterial({ color: col, toneMapped: false })); m.position.set(i ? 0.029 : -0.029, 0.16, -0.012); c.add(m); const p = pool(0.3, col, 0.8); p.position.set(i ? 0.09 : -0.09, 0.168, -0.01); c.add(p); const gr = pool(0.42, col, 0.7); gr.position.set(i ? 0.12 : -0.12, 0.024, 0.04); c.add(gr); return { m, p, gr, col: new THREE.Color(col) }; });
    c.userData.bulbs = bulbs; return c; };
  const at: [number, number, number][] = [[-0.3, -0.3, 0.85], [0.31, -0.28, -0.75], [0.32, 0.3, -2.3]];
  const cars = at.map(([x, z, r]) => { const c = mk(); c.position.set(x, 0, z); c.rotation.y = r; g.add(c); return c; });
  // Tape between cones, and a barrier across the front.
  const k = new Kit('#f39a1f');
  const post = (x: number, z: number) => { k.cone(0.035, 0.1, '#f2701d', x, 0.02, z, 14); k.cyl(0.024, 0.02, '#ffffff', x, 0.05, z, 0.017); k.box(0.075, 0.012, 0.075, '#f2701d', x, 0.02, z); };
  for (const [x, z] of [[-0.45, 0.02], [-0.45, 0.45], [0.06, 0.45], [-0.0, -0.45]] as const) post(x, z);
  const tape = (x: number, z: number, x2: number, z2: number) => { const n = 9; const len = Math.hypot(x2 - x, z2 - z); for (let i = 0; i < n; i++) { const q = (i + 0.5) / n; const m = k.box(len / n, 0.028, 0.008, i % 2 ? '#15171c' : '#ffd21f', x + (x2 - x) * q, 0.105, z + (z2 - z) * q); m.rotation.y = -Math.atan2(z2 - z, x2 - x); m.rotation.order = 'YXZ'; m.rotation.x = 0.9; } };
  tape(-0.45, 0.02, -0.45, 0.45); tape(-0.45, 0.45, 0.06, 0.45);
  g.add(solid(k));
  const spot = pool(0.27, '#fff3cf', 0.6); spot.position.set(-0.06, 0.026, 0.08); g.add(spot);
  return { g, floor: 0.026, step: (t) => cars.forEach((c, n) => c.userData.bulbs.forEach((b: { m: THREE.Mesh; p: THREE.Mesh; gr: THREE.Mesh; col: THREE.Color }, i: number) => { const u = (t * 1.5 + n * 0.37 + i * 0.5) % 1; const on = u < 0.5 ? (Math.sin(u * Math.PI * 8) > -0.3 ? 1 : 0.35) : 0.08; (b.m.material as THREE.MeshBasicMaterial).color.copy(b.col).multiplyScalar(0.35 + on * 1.2); (b.p.material as THREE.MeshBasicMaterial).opacity = on * 0.75; (b.gr.material as THREE.MeshBasicMaterial).opacity = on * 0.6; })) };
}
export const IDEAS: Record<string, () => Idea> = { yard, rock, cell, busted };
/** Where the pieces stand in each: centre x, z, and the room there is. */
export const SPOT: Record<string, [number, number, number]> = { yard: [0, 0.12, 0.62], rock: [-0.02, 0.07, 0.5], cell: [0.1, 0.1, 0.62], busted: [-0.06, 0.08, 0.5] };
