import * as THREE from 'three';
import { wind } from './surfaces';

/**
 * Paints the landscape's ground: grass, rock, snow, sand, crops, streets and water. The fine grain is worked out
 * by a shader, once, into two pictures that the ground then wears: its color, and its bumps
 * (with how shiny it is in the alpha). So the detail costs nothing while the board is in use.
 */
const SIZE = 2048;

const NOISE = /* glsl */ `
  float grain(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
    return mix(mix(grain(i), grain(i + vec2(1, 0)), f.x), mix(grain(i + vec2(0, 1)), grain(i + vec2(1, 1)), f.x), f.y);
  }
  const mat2 TURN = mat2(0.8, 0.6, -0.6, 0.8);
  float fbm(vec2 p) {
    float v = 0.0, a = 0.5;
    for (int i = 0; i < 5; i++) { v += a * noise(p); p = TURN * p * 2.03 + 17.0; a *= 0.5; }
    return v / 0.97;
  }
  float cracks(vec2 p) {
    float v = 0.0, a = 0.55;
    for (int i = 0; i < 4; i++) { v += a * (1.0 - abs(noise(p) * 2.0 - 1.0)); p = TURN * p * 2.1 + 9.0; a *= 0.5; }
    return v;
  }`;

const VERTEX = /* glsl */ `
  attribute vec4 lie, kind;
  attribute vec3 color;
  varying vec3 vSoil, vNormal;
  varying vec4 vLie, vKind;
  varying vec2 vAt;
  void main() {
    vSoil = color; vLie = lie; vKind = kind; vNormal = normal; vAt = position.xz;
    gl_Position = vec4(uv * 2.0 - 1.0, 0.0, 1.0);
  }`;

const FRAGMENT = /* glsl */ `
  precision highp float;
  varying vec3 vSoil, vNormal;
  varying vec4 vLie, vKind;
  varying vec2 vAt;
  uniform vec4 fields[4];
  uniform float turns[4];
  uniform bool bumps;
  ${NOISE}

  /** How much of the ground is rock and snow here, from its lie. */
  float rockAt(vec2 p) { return smoothstep(0.42, 0.85, vLie.z + (fbm(p * 26.0) - 0.5) * 0.7 + vKind.x * 0.05); }
  float snowAt(vec2 p) {
    float line = 0.172 - vKind.z * 0.085 + (fbm(p * 17.0) - 0.5) * 0.075;
    return smoothstep(-0.006, 0.014, vLie.y - line) * (1.0 - smoothstep(1.7, 2.7, vLie.z + (fbm(p * 45.0 + 5.0) - 0.5) * 1.5));
  }
  float shoreAt(vec2 p) { return vLie.x + (fbm(p * 30.0) - 0.5) * 0.035; }
  /** Crops: x how far inside a field, y across its rows, z which field. */
  vec3 fieldAt(vec2 p) {
    vec3 found = vec3(0.0);
    for (int i = 0; i < 4; i++) {
      vec2 d = p - fields[i].xy;
      float c = cos(turns[i]), s = sin(turns[i]);
      d = vec2(d.x * c + d.y * s, d.y * c - d.x * s);
      vec2 room = fields[i].zw - abs(d);
      float in1 = smoothstep(0.0, 0.004, min(room.x, room.y) + (noise(p * 160.0) - 0.5) * 0.004) * smoothstep(-0.05, -0.09, vLie.x);
      if (in1 > found.x) found = vec3(in1, d.y, float(i));
    }
    return found;
  }
  /** Streets of the city: 1 on a street, and how much this is city at all. */
  vec2 streetAt(vec2 p) {
    vec2 room = vec2(0.147, 0.143) - abs(p - vec2(0.66, 0.405));
    vec2 g = abs(fract((p - vec2(0.585, 0.335)) / vec2(0.075, 0.07) + 0.5) - 0.5) * 0.07;
    return vec2(1.0 - smoothstep(0.0065, 0.008, min(g.x, g.y)), smoothstep(0.0, 0.008, min(room.x, room.y)));
  }
  float waves(vec2 p) {
    p += (vec2(noise(p * 9.0), noise(p * 9.0 + 40.0)) - 0.5) * 0.05;
    return noise(p * vec2(55.0, 95.0)) * 0.55 + noise(TURN * p * vec2(130.0, 190.0)) * 0.3 + noise(p.yx * 330.0) * 0.15;
  }

  /** Small bumps, in land units. */
  float bump(vec2 p) {
    float shore = shoreAt(p);
    if (shore > 0.0) return waves(p) * 0.0022 * smoothstep(0.0, 0.12, shore);
    float rock = rockAt(p), snow = snowAt(p);
    float grass = fbm(p * 95.0) * 0.0035 + noise(p * 420.0) * 0.0009;
    float stone = cracks(p * 24.0) * 0.022 + fbm(p * 130.0) * 0.006;
    float sand = noise(p * vec2(60.0, 210.0) + fbm(p * 20.0) * 5.0) * 0.0011;
    float h = mix(grass, sand, clamp(vKind.x * 0.8 + smoothstep(-0.16, -0.06, shore) * vKind.y, 0.0, 1.0));
    h = mix(h, stone, rock);
    h = mix(h, stone * 0.35 + fbm(p * 40.0) * 0.004, snow);
    vec3 field = fieldAt(p);
    h = mix(h, sin(field.y * 900.0) * 0.0009 + noise(p * 300.0) * 0.0006, field.x);
    vec2 street = streetAt(p);
    return mix(h, street.x > 0.5 ? 0.0 : 0.0006, street.y);
  }

  vec3 paint(vec2 p) {
    float fine = noise(p * 420.0), mid = fbm(p * 60.0), broad = fbm(p * 13.0 + 3.0);
    float shore = shoreAt(p);
    float light = 1.0 - 0.72 * vLie.w;

    // Meadow: patches of lush and dry, and blades too small to tell apart.
    vec3 soil = vSoil * (0.62 + 0.42 * mid + 0.3 * fine);
    soil = mix(soil, soil * vec3(0.72, 0.9, 0.62), smoothstep(0.45, 0.7, broad) * (1.0 - vKind.x));
    soil = mix(soil, soil * vec3(1.25, 1.12, 0.85), smoothstep(0.5, 0.25, broad) * 0.7);

    // Rock: layers in the desert, cracked and lichen-grey elsewhere.
    float crack = cracks(p * 24.0);
    float layer = noise(vec2(vLie.y * 230.0 + fbm(p * 16.0) * 3.0, 2.0)) * 0.6 + noise(vec2(vLie.y * 620.0, 7.0)) * 0.4;
    vec3 grey = mix(vec3(0.115, 0.108, 0.102), vec3(0.34, 0.325, 0.305), fbm(p * 55.0) * 0.6 + crack * 0.45);
    vec3 red = mix(vec3(0.29, 0.105, 0.05), vec3(0.62, 0.31, 0.16), layer) * (0.7 + 0.5 * mid);
    vec3 c = mix(soil, mix(grey, red, vKind.x), rockAt(p));

    // Fields, each with its own crop.
    vec3 field = fieldAt(p);
    float row = 0.5 + 0.5 * sin(field.y * 900.0);
    vec3 earth = vec3(0.17, 0.095, 0.045);
    vec3 crop = field.z < 0.5 ? vec3(0.34, 0.25, 0.07) : field.z < 1.5 ? vec3(0.13, 0.2, 0.045) : field.z < 2.5 ? vec3(0.42, 0.31, 0.09) : vec3(0.18, 0.25, 0.06);
    c = mix(c, mix(earth, crop, 0.25 + 0.75 * row) * (0.75 + 0.5 * mid), field.x);

    vec2 street = streetAt(p);
    vec3 paved = mix(vec3(0.33, 0.32, 0.3) * (0.85 + 0.3 * fine), vec3(0.075, 0.078, 0.085), street.x);
    c = mix(c, paved, street.y);

    // Sand along the water, dark where the waves reach it.
    vec3 sand = vec3(0.68, 0.53, 0.33) * (0.78 + 0.24 * mid + 0.16 * fine);
    float sandy = smoothstep(-0.15, -0.05, shore + (broad - 0.5) * 0.08) * vKind.y;
    c = mix(c, sand, sandy * (1.0 - street.y));
    c = mix(c, c * vec3(0.5, 0.47, 0.44), smoothstep(-0.035, -0.008, shore));

    vec3 snow = vec3(0.86, 0.9, 0.96) * (0.9 + 0.1 * mid);
    c = mix(c, snow, snowAt(p));
    c *= light;

    // Water: the sandy bed shows through where it is shallow.
    if (shore > -0.002) {
      vec3 shallow = vec3(0.15, 0.36, 0.33), lake = vec3(0.022, 0.13, 0.175), deep = vec3(0.01, 0.06, 0.105);
      vec3 water = mix(sand * vec3(0.55, 0.72, 0.62), shallow, smoothstep(0.0, 0.055, shore));
      water = mix(water, lake, smoothstep(0.04, 0.2, shore + (broad - 0.5) * 0.08));
      water = mix(water, deep, smoothstep(0.2, 0.55, shore));
      water *= 0.9 + 0.2 * waves(p);
      // A broken line of foam.
      float edge = exp(-pow((shore - 0.007) / 0.006, 2.0)) + 0.45 * exp(-pow((shore - 0.032 - 0.012 * mid) / 0.004, 2.0));
      water = mix(water, vec3(0.8, 0.86, 0.86), clamp(edge * smoothstep(0.4, 0.6, fbm(p * 80.0)) * 0.75, 0.0, 1.0));
      c = mix(c, water, smoothstep(-0.002, 0.002, shore));
    }
    return c;
  }

  void main() {
    if (!bumps) { gl_FragColor = vec4(paint(vAt), 1.0); return; }
    float e = 1.0 / ${SIZE}.0;
    vec2 slope = vec2(bump(vAt + vec2(e, 0)) - bump(vAt - vec2(e, 0)), bump(vAt + vec2(0, e)) - bump(vAt - vec2(0, e))) / (2.0 * e);
    vec3 n = normalize(vNormal);
    n = normalize(n / max(n.y, 0.05) - vec3(slope.x, 0.0, slope.y));
    float water = smoothstep(-0.002, 0.004, shoreAt(vAt));
    float rough = mix(mix(0.95, 0.7, snowAt(vAt)), 0.16, water);
    gl_FragColor = vec4(n * 0.5 + 0.5, rough);
  }`;

export class GroundPaint {
  readonly material: THREE.MeshStandardMaterial;
  private color: THREE.WebGLRenderTarget;
  private bumps: THREE.WebGLRenderTarget;
  private again = () => this.paint();

  constructor(
    private renderer: THREE.WebGLRenderer,
    private ground: THREE.BufferGeometry,
    private fields: [number, number, number, number, number][],
  ) {
    const picture = (colorSpace: THREE.ColorSpace) =>
      new THREE.WebGLRenderTarget(SIZE, SIZE, { colorSpace, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, anisotropy: Math.min(8, renderer.capabilities.getMaxAnisotropy()), depthBuffer: false });
    this.color = picture(THREE.SRGBColorSpace);
    this.bumps = picture(THREE.NoColorSpace);
    this.paint();
    // A phone may throw the pictures away while the page is in the background.
    renderer.domElement.addEventListener('webglcontextrestored', this.again);

    this.material = new THREE.MeshStandardMaterial({ map: this.color.texture, normalMap: this.bumps.texture, normalMapType: THREE.ObjectSpaceNormalMap });
    this.material.onBeforeCompile = (shader) => {
      shader.uniforms.uWind = wind;
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform float uWind;')
        .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = texture2D(normalMap, vNormalMapUv).a;')
        .replace(
          '#include <opaque_fragment>',
          `// Water mirrors the sky, most of all from low down.
          float mirror = smoothstep(0.5, 0.2, roughnessFactor);
          if (mirror > 0.0) {
            vec3 eye = normalize(vViewPosition);
            // Ripples that travel, on top of the painted ones.
            vec2 p = vMapUv * 620.0;
            vec3 rippled = normalize(normal + 0.045 * vec3(sin(p.x * 0.8 + p.y * 0.5 + uWind * 1.7) + sin(p.x * -0.4 + p.y * 1.3 - uWind * 2.1), 0.0, sin(p.y * 0.9 - p.x * 0.3 + uWind * 1.4)));
            vec3 up = inverseTransformDirection(reflect(-eye, rippled), viewMatrix);
            vec3 sky = mix(vec3(0.62, 0.74, 0.82), vec3(0.16, 0.36, 0.66), clamp(up.y * 1.1, 0.0, 1.0));
            outgoingLight = mix(outgoingLight, sky, mirror * (0.05 + 0.75 * pow(1.0 - clamp(dot(rippled, eye), 0.0, 1.0), 4.0)));
          }
          #include <opaque_fragment>`,
        );
    };
  }

  private paint() {
    const { renderer } = this;
    const brush = new THREE.ShaderMaterial({
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      side: THREE.DoubleSide,
      depthTest: false,
      uniforms: { fields: { value: this.fields.map(([x, z, w, d]) => new THREE.Vector4(x, z, w, d)) }, turns: { value: this.fields.map((f) => f[4]) }, bumps: { value: false } },
    });
    const mesh = new THREE.Mesh(this.ground, brush);
    mesh.frustumCulled = false;
    const [scene, camera, before] = [new THREE.Scene(), new THREE.Camera(), renderer.getRenderTarget()];
    scene.add(mesh);
    for (const target of [this.color, this.bumps]) {
      brush.uniforms.bumps.value = target === this.bumps;
      renderer.setRenderTarget(target);
      renderer.render(scene, camera);
    }
    renderer.setRenderTarget(before);
    brush.dispose();
  }

  dispose() {
    this.renderer.domElement.removeEventListener('webglcontextrestored', this.again);
    this.color.dispose();
    this.bumps.dispose();
    this.material.dispose();
  }
}

/**
 * Moving light on the lake, for life.ts to lay over the still picture: thin bright lines that drift and break up, and a
 * line of foam that comes and goes along the shore. It is drawn on `terrain`, which needs its `lie`.
 */
export function shimmer(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
    uniforms: { uWind: wind },
    vertexShader: `
      attribute vec4 lie;
      varying vec2 vAt;
      varying float vDepth;
      void main() { vAt = position.xz; vDepth = lie.x; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `
      varying vec2 vAt;
      varying float vDepth;
      uniform float uWind;
      ${NOISE}
      void main() {
        vec2 p = vAt * vec2(34.0, 58.0);
        float t = uWind * 0.32;
        float a = noise(p + vec2(t, t * 0.7)), b = noise(TURN * p * 1.35 - vec2(t * 0.8, -t));
        float net = pow(1.0 - abs(a - b), 14.0) * smoothstep(0.45, 0.75, noise(vAt * 9.0 + t * 0.25));
        float shore = vDepth + (noise(vAt * 40.0) - 0.5) * 0.02;
        float lap = 0.014 + 0.011 * sin(uWind * 0.8 + noise(vAt * 7.0) * 9.0);
        float foam = exp(-pow((shore - lap) / 0.005, 2.0)) * smoothstep(0.35, 0.65, noise(vAt * 90.0 + t));
        gl_FragColor = vec4(vec3(0.9, 0.97, 1.0), clamp(net * 0.15 * smoothstep(0.02, 0.1, vDepth) + foam * 0.5, 0.0, 0.6));
      }`,
  });
}
