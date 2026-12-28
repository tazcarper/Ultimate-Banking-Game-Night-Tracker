import * as THREE from 'three';

/**
 * One picture with everything the plants wear: a sprig of leaves, a pine bough, a palm frond, and bark next to
 * plain white. It is drawn in light and dark only, and the plant's own color multiplies it.
 */
const SIZE = 1024;
const CELL = SIZE / 2;
/** Corners of each part in the picture: left, top, right, bottom. */
export const PART = {
  leaves: [0.004, 0.004, 0.496, 0.496],
  bough: [0.504, 0.004, 0.996, 0.496],
  frond: [0.004, 0.504, 0.496, 0.996],
  bark: [0.51, 0.51, 0.74, 0.99],
  plain: [0.8, 0.6, 0.95, 0.9],
} as const;

/** Repeatable random numbers. */
export function dice(seed: number) {
  let s = seed;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}

function draw(): Uint8ClampedArray {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = SIZE;
  const g = canvas.getContext('2d', { willReadFrequently: true })!;
  const rand = dice(77);
  const { PI, cos, sin, sqrt } = Math;
  const gray = (v: number, warm = 0) => `rgb(${v * (1 + warm)},${v},${v * (1 - warm * 1.6)})`;
  const line = (x: number, y: number, to: number, ty: number, wide: number, color: string) => {
    g.strokeStyle = color;
    g.lineWidth = wide;
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(to, ty);
    g.stroke();
  };
  g.lineCap = 'round';

  // A sprig: twigs, then leaves from the shaded ones at the back to the sunlit ones in front.
  const mid = CELL / 2;
  for (let i = 0; i < 9; i++) line(mid, mid, mid + cos(i * 0.7) * 170, mid + sin(i * 0.7) * 170, 5, gray(70, 0.15));
  const LEAVES = 150;
  for (let i = 0; i < LEAVES; i++) {
    const front = i / LEAVES;
    const a = rand() * PI * 2;
    const r = sqrt(rand()) * 205 * (1 - front * 0.15);
    const [long, bright] = [40 + rand() * 24, 88 + front * 105 + rand() * 50];
    g.save();
    g.translate(mid + cos(a) * r, mid + sin(a) * r);
    g.rotate(a + (rand() - 0.5) * 2.2);
    const warm = (rand() - 0.4) * 0.16;
    for (const side of [-1, 1]) {
      // Each half catches the light differently.
      g.fillStyle = gray(bright * (side > 0 ? 1 : 0.8), warm);
      g.beginPath();
      g.moveTo(-long / 2, 0);
      g.bezierCurveTo(-long * 0.2, side * long * 0.36, long * 0.2, side * long * 0.28, long / 2, 0);
      g.fill();
    }
    line(-long * 0.62, 0, long * 0.4, 0, 1.6, gray(Math.min(255, bright * 1.18), warm));
    g.restore();
  }

  // A bough, growing to the right: side twigs, all thick with needles.
  g.save();
  g.translate(CELL, 0);
  const twig = (x: number, y: number, a: number, long: number) => {
    const [dx, dy] = [cos(a), sin(a)];
    for (let d = 0; d < long; d += 2.6)
      for (const side of [-1, 1]) {
        const lean = a + side * (0.55 + rand() * 0.45);
        const n = 17 + rand() * 13;
        line(x + dx * d, y + dy * d, x + dx * d + cos(lean) * n, y + dy * d + sin(lean) * n, 2.5, gray(95 + rand() * 120 + (d / long) * 35, 0.02));
      }
    line(x, y, x + dx * long, y + dy * long, 4, gray(85, 0.2));
  };
  for (let x = 40; x < 440; x += 27) for (const side of [-1, 1]) twig(x, mid, side * (0.85 - x / 1500), Math.max(18, 195 * (1 - x / 500) ** 0.75 * (0.8 + rand() * 0.35)));
  twig(8, mid, 0, 465);
  g.restore();

  // A frond, growing to the right: long leaflets from a stiff rib.
  g.save();
  g.translate(0, CELL);
  for (let x = 14; x < 490; x += 9.5)
    for (const side of [-1, 1]) {
      const long = 235 * sin(PI * Math.min(1, 0.17 + (x / 500) * 0.8)) ** 0.6 * (0.88 + rand() * 0.14);
      const a = side * (1.08 - (x / 500) * 0.62 + rand() * 0.1);
      const [tx, ty] = [Math.min(505, x + cos(a) * long), mid + sin(a) * long];
      g.fillStyle = gray(120 + rand() * 110, 0.05);
      g.beginPath();
      g.moveTo(x - 4, mid);
      g.quadraticCurveTo((x + tx) / 2 - 7, (mid + ty) / 2, tx, ty);
      g.quadraticCurveTo((x + tx) / 2 + 7, (mid + ty) / 2, x + 5, mid);
      g.fill();
    }
  line(0, mid, 490, mid, 6, gray(225, 0.1));
  g.restore();

  // Bark, furrowed upwards, and plain white.
  g.fillStyle = gray(150);
  g.fillRect(CELL, CELL, CELL / 2, CELL);
  for (let i = 0; i < 420; i++) {
    const [x, y] = [CELL + rand() * (CELL / 2 - 8) + 4, CELL + rand() * CELL * 0.9];
    line(x, y, x + (rand() - 0.5) * 9, y + 25 + rand() * 60, 1.5 + rand() * 4, gray(rand() < 0.55 ? 70 + rand() * 45 : 170 + rand() * 70, 0.05));
  }
  g.fillStyle = '#fff';
  g.fillRect(CELL * 1.5, CELL, CELL / 2, CELL);
  return g.getImageData(0, 0, SIZE, SIZE).data;
}

/** Half the size. Clear dots don't count towards the color, or leaves would get dark rims. */
function halve(from: Uint8ClampedArray, size: number) {
  const half = size / 2;
  const to = new Uint8ClampedArray(half * half * 4);
  for (let y = 0; y < half; y++)
    for (let x = 0; x < half; x++) {
      let [r, gr, b, a] = [0, 0, 0, 0];
      for (const i of [0, 4, size * 4, size * 4 + 4]) {
        const at = (y * 2 * size + x * 2) * 4 + i;
        const w = from[at + 3] + 0.01;
        r += from[at] * w;
        gr += from[at + 1] * w;
        b += from[at + 2] * w;
        a += w;
      }
      const out = (y * half + x) * 4;
      to[out] = r / a;
      to[out + 1] = gr / a;
      to[out + 2] = b / a;
      to[out + 3] = a / 4;
    }
  return to;
}
/** Share of a cell's dots that are at least `least` opaque, counted from a tally of their alphas. */
function tally(data: Uint8ClampedArray, size: number, cx: number, cy: number) {
  const count = new Uint32Array(256);
  const half = size / 2;
  for (let y = cy * half; y < (cy + 1) * half; y++) for (let x = cx * half; x < (cx + 1) * half; x++) count[data[(y * size + x) * 4 + 3]]++;
  return count;
}

/** The picture, with smaller copies for a distance. Those keep as much leaf as the original, or far trees would go bald. */
export function leafPicture(): THREE.DataTexture {
  return (made ??= build());
}
let made: THREE.DataTexture | null = null;
function build(): THREE.DataTexture {
  const full = draw();
  const levels = [{ data: full, width: SIZE, height: SIZE }];
  const cells = [
    [0, 0],
    [1, 0],
    [0, 1],
  ];
  const share = cells.map(
    ([x, y]) =>
      tally(full, SIZE, x, y)
        .slice(128)
        .reduce((a, b) => a + b, 0) /
      CELL ** 2,
  );
  let last = full;
  for (let size = SIZE / 2; size >= 1; size /= 2) {
    last = halve(last, size * 2);
    const data = last.slice();
    if (size >= 8)
      cells.forEach(([cx, cy], n) => {
        const count = tally(last, size, cx, cy);
        let [cut, sum] = [255, 0];
        while (cut > 8 && (sum += count[cut]) < share[n] * (size / 2) ** 2) cut--;
        const half = size / 2;
        for (let y = cy * half; y < (cy + 1) * half; y++)
          for (let x = cx * half; x < (cx + 1) * half; x++) {
            const at = (y * size + x) * 4 + 3;
            data[at] = (data[at] * 128) / cut;
          }
      });
    levels.push({ data, width: size, height: size });
  }
  const picture = new THREE.DataTexture(full, SIZE, SIZE, THREE.RGBAFormat);
  picture.mipmaps = levels as unknown as THREE.DataTexture['mipmaps'];
  picture.generateMipmaps = false;
  picture.minFilter = THREE.LinearMipmapLinearFilter;
  picture.magFilter = THREE.LinearFilter;
  picture.anisotropy = 4;
  picture.colorSpace = THREE.SRGBColorSpace;
  picture.needsUpdate = true;
  return picture;
}
