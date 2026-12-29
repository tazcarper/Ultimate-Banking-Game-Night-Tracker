import * as THREE from 'three';
import { leafPicture } from './land-leaves';
import { DEEDS } from '../../data/game';

/**
 * What the buildings are made of. Every model built with Kit (hoods.ts) shares one material, and each of its
 * triangles says which surface it is: brick, clapboard, roof tiles, window glass and so on. The shader draws
 * the bricks and boards, gives them relief, and fades them to an even tone when they get too small to see.
 *
 * The `wear` attribute carries (u, v, surface, chance). u and v run along the surface in the model's own units; on
 * windows, doors and flags they run from 0 to 1. `chance` differs from part to part.
 */
export const SURFACES = ['plain', 'brick', 'siding', 'shingle', 'tile', 'stucco', 'wood', 'stone', 'metal', 'ribs', 'window', 'glass', 'curtain', 'door', 'cloth', 'water', 'leaf', 'bark', 'lamp', 'lawn'] as const;
export type Surface = (typeof SURFACES)[number];
export const surfaceId = (s: Surface) => SURFACES.indexOf(s);

/** Seconds, for everything that moves in the wind. The scene keeps it going. */
export const wind = { value: 0 };

/**
 * How lived-in each property is, by deed: 0 with nobody home and every window dark, 1 with the lights on.
 * Buildings say which is theirs with a `home` attribute. Everything else shares number 0, which stays at -1:
 * a few lights on, always.
 */
export const homes = { value: new Float32Array(DEEDS.length + 1).fill(-1) };
/** 1 while properties that nobody owns are shown without color. */
export const pale = { value: 1 };

const GLSL_NAMES = SURFACES.map((s, i) => `#define S_${s.toUpperCase()} ${i}`).join('\n');

const PATTERNS = /* glsl */ `
${GLSL_NAMES}
varying vec4 vWear;
varying float vHome;
uniform float uWind;
float hash2(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float smooth2(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash2(i), hash2(i + vec2(1, 0)), f.x), mix(hash2(i + vec2(0, 1)), hash2(i + vec2(1, 1)), f.x), f.y);
}
/** 1 while a pattern with cells of this size can be seen, 0 when it is finer than the screen. */
float visibleAt(vec2 uv, vec2 cell) { vec2 f = fwidth(uv) / cell; return 1.0 - smoothstep(0.22, 0.6, max(f.x, f.y)); }
vec3 skyTowards(vec3 way) { return mix(vec3(0.74, 0.82, 0.88), vec3(0.2, 0.42, 0.74), clamp(way.y * 1.4, 0.0, 1.0)) * mix(0.35, 1.0, smoothstep(-0.25, 0.08, way.y)); }

/** Colors a surface, and returns its relief in model units. */
float dress(int kind, vec2 uv, float chance, inout vec3 c, inout float rough) {
  float relief = 0.0;
  if (kind == S_BRICK) {
    vec2 cell = vec2(0.04, 0.0165);
    float seen = visibleAt(uv, cell);
    vec2 at = uv / cell;
    at.x += 0.5 * mod(floor(at.y), 2.0);
    vec2 id = floor(at), f = abs(fract(at) - 0.5) * cell;
    float joint = smoothstep(0.0, 0.0022, min(cell.x * 0.5 - f.x, cell.y * 0.5 - f.y) - 0.0008);
    float tone = 0.72 + 0.56 * hash2(id + chance * 31.0);
    c *= mix(1.0, mix(1.0, tone, joint), seen) * (0.86 + 0.28 * smooth2(uv * 9.0));
    c = mix(c, mix(vec3(0.42, 0.39, 0.35), c, joint), seen * 0.75);
    relief = joint * 0.0035 * seen;
    rough = 0.92;
  } else if (kind == S_SIDING) {
    float row = uv.y / 0.03, seen = visibleAt(uv.yy, vec2(0.03));
    // The shadow under each board is never thinner than a pixel, or it would break up into dashes.
    float f = fract(row), w = max(0.1, fwidth(row) * 0.75);
    float line = 1.0 - smoothstep(0.0, w, abs(fract(row + 0.5) - 0.5));
    c *= mix(0.96, (1.0 - 0.45 * line) * (0.95 + 0.1 * hash2(vec2(floor(row), chance * 9.0))), seen);
    c *= 0.95 + 0.1 * smooth2(uv * vec2(60.0, 200.0));
    c *= 1.0 + 0.06 * (0.5 - f) * seen;
    rough = 0.8;
  } else if (kind == S_SHINGLE) {
    vec2 cell = vec2(0.036, 0.034);
    float seen = visibleAt(uv, cell);
    vec2 at = uv / cell;
    at.x += 0.5 * mod(floor(at.y), 2.0) + 0.16 * hash2(vec2(floor(at.y), 3.0));
    vec2 id = floor(at), f = fract(at);
    float gap = smoothstep(0.0, 0.07, min(f.x, 1.0 - f.x));
    float tone = 0.7 + 0.6 * hash2(id + chance * 17.0);
    c *= mix(0.95, tone * (0.5 + 0.5 * smoothstep(0.0, 0.2, f.y)) * (0.6 + 0.4 * gap), seen) * (0.88 + 0.24 * smooth2(uv * 6.0));
    relief = ((1.0 - f.y) * smoothstep(0.0, 0.25, f.y) * 0.005 + gap * 0.0012) * seen;
    rough = 0.93;
  } else if (kind == S_TILE) {
    vec2 cell = vec2(0.045, 0.06);
    float seen = visibleAt(uv, cell);
    vec2 at = uv / cell;
    float wave = abs(fract(at.x) - 0.5) * 2.0;
    float f = fract(at.y);
    float tone = 0.72 + 0.5 * hash2(floor(at) + chance * 13.0);
    c *= mix(0.92, tone * (0.45 + 0.55 * sqrt(1.0 - wave * wave * 0.95)) * (0.62 + 0.38 * smoothstep(0.0, 0.14, f)), seen);
    relief = (sqrt(1.0 - wave * wave * 0.95) * 0.013 + (1.0 - f) * smoothstep(0.0, 0.25, f) * 0.004) * seen;
    rough = 0.85;
  } else if (kind == S_STUCCO) {
    float seen = visibleAt(uv, vec2(0.02));
    c *= 0.9 + 0.16 * smooth2(uv * 7.0 + chance * 5.0) - 0.07 * smoothstep(0.55, 0.9, smooth2(uv * vec2(26.0, 3.0)));
    relief = smooth2(uv * 90.0) * 0.0022 * seen;
    rough = 0.95;
  } else if (kind == S_WOOD) {
    float seen = visibleAt(uv.yy, vec2(0.032));
    float row = uv.y / 0.032, f = fract(row);
    float gap = smoothstep(0.0, 0.09, min(f, 1.0 - f));
    float grain = smooth2(vec2(uv.x * 14.0 + hash2(vec2(floor(row))) * 40.0, uv.y * 420.0));
    c *= mix(0.95, (0.72 + 0.4 * hash2(vec2(floor(row), chance * 7.0 + 1.0))) * (0.78 + 0.4 * grain) * (0.4 + 0.6 * gap), seen);
    relief = gap * 0.003 * seen;
    rough = 0.7;
  } else if (kind == S_STONE) {
    float row = floor(uv.y / 0.05);
    vec2 cell = vec2(0.07 + 0.05 * hash2(vec2(row, 5.0)), 0.05);
    float seen = visibleAt(uv, cell);
    vec2 at = vec2(uv.x / cell.x + hash2(vec2(row, 1.0)), uv.y / 0.05), f = abs(fract(at) - 0.5) * cell;
    float joint = smoothstep(0.0, 0.006, min(cell.x * 0.5 - f.x, cell.y * 0.5 - f.y) - 0.001 + 0.003 * smooth2(uv * 90.0));
    c *= mix(0.95, mix(0.5, 0.75 + 0.45 * hash2(floor(at) + 3.0), joint), seen) * (0.85 + 0.3 * smooth2(uv * 40.0));
    relief = (joint * 0.006 + smooth2(uv * 60.0) * 0.003) * seen;
    rough = 0.9;
  } else if (kind == S_RIBS) {
    float seen = visibleAt(uv.xx, vec2(0.024));
    float w = 0.5 + 0.5 * sin(uv.x * 261.8);
    c *= mix(0.92, 0.72 + 0.36 * w, seen) * (0.86 + 0.26 * smooth2(uv * vec2(24.0, 5.0)));
    relief = w * 0.004 * seen;
    rough = 0.5;
  } else if (kind == S_DOOR) {
    // Four sunk panels and a brass knob.
    vec2 p = abs(fract(vec2(uv.x, uv.y * 0.98) * 2.0) - 0.5);
    float panel = smoothstep(0.31, 0.37, max(p.x, p.y * 0.92));
    c *= 0.72 + 0.28 * panel;
    relief = panel * 0.003;
    float knob = smoothstep(0.06, 0.03, length((uv - vec2(0.87, 0.46)) * vec2(1.0, 1.7)));
    c = mix(c, vec3(0.75, 0.55, 0.2), knob);
    rough = 0.45;
  } else if (kind == S_LAWN) {
    c *= 0.66 + 0.45 * smooth2(uv * 34.0) + 0.35 * smooth2(uv * 160.0) * visibleAt(uv, vec2(0.006));
    rough = 0.95;
  } else if (kind == S_CLOTH) {
    c *= 0.88 + 0.22 * sin(uv.x * 9.0 - uWind * 5.0 + chance * 6.0);
    rough = 0.9;
  } else if (kind == S_METAL) {
    rough = 0.28;
  } else if (kind == S_PLAIN) {
    c *= 0.95 + 0.1 * smooth2(uv * 22.0);
  }
  return relief;
}`;

/** Make a material draw all of the above. */
export function dressUp<M extends THREE.MeshStandardMaterial>(m: M): M {
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uWind = wind;
    shader.uniforms.uHomes = homes;
    shader.uniforms.uPale = pale;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\nattribute vec4 wear;\nattribute float home;\nvarying vec4 vWear;\nvarying float vHome;\nvarying float vRise;\nuniform float uWind;\nuniform float uHomes[${homes.value.length}];\n${GLSL_NAMES}`)
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vWear = wear;
        vHome = uHomes[int(home + 0.5)];
        vRise = clamp(position.y / 1.6, 0.0, 1.0);
        int surface = int(wear.z + 0.5);
        if (surface == S_CLOTH) {
          // The pole holds one edge; waves run out along the cloth and grow.
          float along = wear.x;
          float t = uWind * 5.0 + wear.w * 6.0;
          transformed += normal * (sin(along * 7.0 - t) * 0.026 + sin(along * 13.0 - t * 1.7 + wear.y * 2.0) * 0.009) * along;
          transformed.y -= along * along * (0.018 + 0.01 * sin(uWind * 0.9 + wear.w * 9.0));
        } else if (surface == S_LEAF) {
          float gust = 0.6 + 0.4 * sin(uWind * 0.43 + position.x);
          transformed.xz += vec2(sin(uWind * 1.5 + position.x * 2.0 + wear.w * 6.0), cos(uWind * 1.2 + position.z * 3.0 + wear.w * 6.0)) * wear.x * wear.x * 0.012 * gust;
          transformed += normal * sin(uWind * 4.1 + position.x * 37.0 + position.y * 23.0) * 0.0025 * gust;
        }`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nuniform float uPale;\nvarying float vRise;\n${PATTERNS}`)
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
        int surface = int(vWear.z + 0.5);
        if (surface == S_LEAF) {
          normal *= faceDirection; // a leaf is lit the same on both sides
          diffuseColor.rgb *= 2.1;
        }
        // The top of a glass tower is a gravel roof.
        bool flatTop = inverseTransformDirection(normal, viewMatrix).y > 0.7;
        if (surface == S_CURTAIN && flatTop) diffuseColor.rgb = vec3(0.3, 0.3, 0.29) * (0.8 + 0.4 * smooth2(vWear.xy * 60.0));
        float relief = dress(surface, vWear.xy, vWear.w, diffuseColor.rgb, roughnessFactor);
        {
          vec3 sx = dFdx(vViewPosition), sy = dFdy(vViewPosition);
          float unit = length(sx) / max(length(dFdx(vWear.xy)), 1e-6);
          vec2 lift = vec2(dFdx(relief), dFdy(relief)) * min(unit, 1e4) * 0.6;
          vec3 a = cross(sy, normal), b = cross(normal, sx);
          float area = dot(sx, a);
          if (relief > 0.0) normal = normalize(abs(area) * normal + sign(area) * (lift.x * a + lift.y * b));
        }`,
      )
      .replace(
        '#include <opaque_fragment>',
        `if (surface == S_LEAF) outgoingLight += diffuseColor.rgb * vec3(0.3, 0.32, 0.16);
        if (surface == S_WINDOW || surface == S_GLASS || (surface == S_CURTAIN && !flatTop) || surface == S_WATER || surface == S_METAL) {
          vec3 eye = normalize(vViewPosition), n = normal;
          vec2 uv = vWear.xy;
          float lit = 0.0;
          vec3 inside = vec3(0.035, 0.045, 0.06);
          float shine = 0.42;
          // Lights that are on: all of them where nobody in particular lives, none in an empty house.
          float on = vHome < 0.0 ? 1.0 : vHome;
          float cosy = max(vHome, 0.0);
          if (surface == S_WINDOW) {
            // Someone is home behind some of them, and others have a blind half down.
            // As people move in, one window after another lights up.
            lit = smoothstep(0.0, 0.04, vWear.w - (vHome < 0.0 ? 0.6 : 1.0 - 0.9 * vHome));
            float blind = step(uv.y, 1.0) * smoothstep(0.02, 0.0, 0.45 + fract(vWear.w * 7.3) * 0.5 - uv.y);
            inside = mix(inside, vColor.rgb * vec3(0.95, 0.72, 0.42) * (0.65 + 0.35 * uv.y), lit);
            inside = mix(inside, vec3(0.62, 0.57, 0.48) * (0.35 + 0.4 * lit), blind * 0.8);
            inside *= mix(vec3(1.0), vec3(1.85, 1.35, 0.72), cosy * lit);
            shine = 0.34 - (0.2 + 0.08 * cosy) * lit;
          } else if (surface == S_CURTAIN) {
            // Every pane of a tower hangs a hair out of line, so each mirrors its own bit of sky.
            vec2 pane = uv / vec2(0.05, 0.1), id = floor(pane);
            float seen = visibleAt(uv, vec2(0.05, 0.1));
            vec2 tip = (vec2(hash2(id), hash2(id + 50.0)) - 0.5) * 0.14 * seen;
            n = normalize(n + vec3(tip, 0.0));
            vec2 f = abs(fract(pane) - 0.5);
            float bar = max(smoothstep(0.44, 0.47, f.x), smoothstep(0.46, 0.48, f.y)) * seen;
            inside = vColor.rgb * (0.4 + 0.45 * hash2(id + 9.0) * seen) * (1.0 - 0.6 * bar);
            float awake = step(1.0 - 0.6 * cosy, hash2(id + 27.0)) * seen * (1.0 - bar);
            inside = mix(inside, vec3(1.25, 0.86, 0.42) * (0.7 + 0.5 * hash2(id + 4.0)), awake);
            shine = 0.4 * (1.0 - 0.7 * bar) * (1.0 - 0.7 * awake);
          } else if (surface == S_WATER) {
            vec2 p = uv * 26.0;
            n = normalize(n + vec3(smooth2(p + uWind * 0.7) - 0.5, 0.0, smooth2(p.yx - uWind * 0.6 + 9.0) - 0.5) * 0.35);
            float net = smooth2(p * 1.3 + uWind * 0.5) + smooth2(p.yx * 1.7 - uWind * 0.45);
            inside = vColor.rgb * (0.62 + 0.55 * smoothstep(0.16, 0.0, abs(net - 1.0)));
            shine = 0.16;
          } else if (surface == S_GLASS) {
            // A lit room: brighter under the ceiling lamps, with dark shapes of furniture low down.
            float room = smooth2(uv * vec2(17.0, 8.0));
            inside = mix(vec3(0.05, 0.06, 0.07), vColor.rgb * vec3(0.85, 0.58, 0.32), (0.18 + 0.75 * room * room) * on);
            inside += vec3(0.85, 0.55, 0.24) * cosy * (0.45 + 0.5 * room);
            shine = 0.38 - 0.24 * cosy;
          } else {
            inside = outgoingLight * 0.8;
            shine = 0.3;
          }
          vec3 way = inverseTransformDirection(reflect(-eye, n), viewMatrix);
          float edge = pow(1.0 - clamp(dot(n, eye), 0.0, 1.0), 4.0);
          vec3 sky = skyTowards(way);
          if (surface == S_METAL) sky *= diffuseColor.rgb * 1.7;
          else if (surface == S_CURTAIN) sky *= mix(vec3(1.0), vColor.rgb * 1.9, 0.7);
          // A soft picture of clouds and rooftops in the glass.
          else if (surface != S_WATER) sky *= 0.8 + 0.4 * smooth2(way.xy * 5.0 + way.z * 3.0);
          vec3 glint = reflectedLight.directSpecular * 1.5;
          outgoingLight = mix(inside * (0.75 + 0.25 * lit), sky, clamp(shine + edge * 0.5, 0.0, 0.95)) + glint;
          if (surface == S_WINDOW) {
            // Glazing bars, and the shadow of the frame.
            vec2 seen = vec2(1.0) - smoothstep(vec2(0.06), vec2(0.2), fwidth(uv));
            float bars = max(smoothstep(0.035, 0.02, abs(uv.x - 0.5)) * seen.x, smoothstep(0.03, 0.016, abs(uv.y - 0.52)) * seen.y);
            outgoingLight *= 0.55 + 0.45 * smoothstep(0.0, 0.13, min(1.0 - uv.y, uv.x));
            outgoingLight = mix(outgoingLight, vec3(0.62, 0.61, 0.58), bars * 0.85);
          }
        }
        if (surface == S_LAMP) outgoingLight = vColor.rgb * mix(0.3, 1.05 + 0.35 * sin(uWind * 1.4 + vWear.w * 6.0), vHome < 0.0 ? 1.0 : vHome);
        if (vHome >= 0.0 && surface != S_LAMP) {
          // An empty house stands in the shade; porch and garden lights warm a lived-in one.
          float grey = dot(outgoingLight, vec3(0.3, 0.59, 0.11));
          vec3 empty = mix(vec3(grey), outgoingLight, 0.72) * vec3(0.56, 0.6, 0.7);
          outgoingLight = mix(empty, outgoingLight * vec3(1.1, 1.02, 0.9), vHome);
        }
        if (vHome >= 0.0 && uPale > 0.0) {
          // Like an architect's white model, until someone buys it. Then the color comes up from the ground.
          float grey = dot(outgoingLight, vec3(0.3, 0.59, 0.11));
          float filled = smoothstep(vRise, vRise + 0.25, vHome * 1.25);
          outgoingLight = mix(outgoingLight, vec3(0.93, 0.95, 1.0) * (0.1 + 0.62 * pow(max(grey, 0.0), 0.6)), uPale * (1.0 - filled));
        }
        #include <opaque_fragment>`,
      );
  };
  return m;
}

/** The one material of every Kit model. */
export const material = dressUp(new THREE.MeshStandardMaterial({ map: leafPicture(), alphaTest: 0.5, vertexColors: true, roughness: 0.75, side: THREE.DoubleSide, shadowSide: THREE.BackSide }));

/** Break up a flat color with fine grain, for ground that is seen close up. `size` is that of its largest patches. */
export function grain(m: THREE.MeshStandardMaterial, size: number, amount: number) {
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uGrain = { value: new THREE.Vector2(1 / size, amount) };
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vAt;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvAt = position;');
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vAt;
        uniform vec2 uGrain;
        float speck(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
        float patch2(vec2 p) {
          vec2 i = floor(p), f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          return mix(mix(speck(i), speck(i + vec2(1, 0)), f.x), mix(speck(i + vec2(0, 1)), speck(i + vec2(1, 1)), f.x), f.y);
        }`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        {
          vec2 p = vAt.xz * uGrain.x;
          float far = clamp(max(fwidth(p.x), fwidth(p.y)) * 12.0, 0.0, 1.0);
          float g = patch2(p) * 0.4 + patch2(p * 5.3) * 0.3 + mix(patch2(p * 24.0), 0.5, far) * 0.3;
          diffuseColor.rgb *= 1.0 + (g - 0.5) * 2.0 * uGrain.y;
        }`,
      );
  };
}
