/**
 * Deterministic 2D & 3D Gradient Perlin Noise, Fractal Brownian Motion (FBM),
 * and Ridged Multifractal Noise for terrain, rocks, PBR textures, and instancing density.
 */

const PERM = new Uint8Array(512);
const GRAD3 = [
  [1, 1, 0], [-1, 1, 0], [1, -1, 0], [-1, -1, 0],
  [1, 0, 1], [-1, 0, 1], [1, 0, -1], [-1, 0, -1],
  [0, 1, 1], [0, -1, 1], [0, 1, -1], [0, -1, -1],
];

(function initPermutation() {
  const p = new Uint8Array(256);
  for (let i = 0; i < 256; i++) p[i] = i;
  let seed = 1337;
  for (let i = 255; i > 0; i--) {
    seed = (seed * 16807) % 2147483647;
    const j = seed % (i + 1);
    const tmp = p[i];
    p[i] = p[j];
    p[j] = tmp;
  }
  for (let i = 0; i < 512; i++) {
    PERM[i] = p[i & 255];
  }
})();

function fade(t) {
  return t * t * t * (t * (t * 6 - 15) + 10);
}

function lerp(a, b, t) {
  return a + t * (b - a);
}

function dot2(g, x, y) {
  return g[0] * x + g[1] * y;
}

function dot3(g, x, y, z) {
  return g[0] * x + g[1] * y + g[2] * z;
}

/**
 * Classic 2D Gradient Perlin Noise in roughly [-1, 1].
 */
export function perlin2(x, y) {
  const X = Math.floor(x) & 255;
  const Y = Math.floor(y) & 255;
  const xf = x - Math.floor(x);
  const yf = y - Math.floor(y);

  const u = fade(xf);
  const v = fade(yf);

  const aa = PERM[PERM[X] + Y] % 12;
  const ab = PERM[PERM[X] + Y + 1] % 12;
  const ba = PERM[PERM[X + 1] + Y] % 12;
  const bb = PERM[PERM[X + 1] + Y + 1] % 12;

  const x1 = lerp(dot2(GRAD3[aa], xf, yf), dot2(GRAD3[ba], xf - 1, yf), u);
  const x2 = lerp(dot2(GRAD3[ab], xf, yf - 1), dot2(GRAD3[bb], xf - 1, yf - 1), u);
  return lerp(x1, x2, v);
}

/**
 * Classic 3D Gradient Perlin Noise in roughly [-1, 1].
 */
export function perlin3(x, y, z) {
  const X = Math.floor(x) & 255;
  const Y = Math.floor(y) & 255;
  const Z = Math.floor(z) & 255;

  const xf = x - Math.floor(x);
  const yf = y - Math.floor(y);
  const zf = z - Math.floor(z);

  const u = fade(xf);
  const v = fade(yf);
  const w = fade(zf);

  const A = PERM[X] + Y;
  const AA = PERM[A] + Z;
  const AB = PERM[A + 1] + Z;
  const B = PERM[X + 1] + Y;
  const BA = PERM[B] + Z;
  const BB = PERM[B + 1] + Z;

  const x1 = lerp(
    dot3(GRAD3[PERM[AA] % 12], xf, yf, zf),
    dot3(GRAD3[PERM[BA] % 12], xf - 1, yf, zf),
    u
  );
  const x2 = lerp(
    dot3(GRAD3[PERM[AB] % 12], xf, yf - 1, zf),
    dot3(GRAD3[PERM[BB] % 12], xf - 1, yf - 1, zf),
    u
  );
  const y1 = lerp(x1, x2, v);

  const x3 = lerp(
    dot3(GRAD3[PERM[AA + 1] % 12], xf, yf, zf - 1),
    dot3(GRAD3[PERM[BA + 1] % 12], xf - 1, yf, zf - 1),
    u
  );
  const x4 = lerp(
    dot3(GRAD3[PERM[AB + 1] % 12], xf, yf - 1, zf - 1),
    dot3(GRAD3[PERM[BB + 1] % 12], xf - 1, yf - 1, zf - 1),
    u
  );
  const y2 = lerp(x3, x4, v);

  return lerp(y1, y2, w);
}

/**
 * Multi-octave 2D Fractal Brownian Motion normalized to [0, 1].
 */
export function fbm2(x, y, octaves = 4, lacunarity = 2.0, gain = 0.5) {
  let sum = 0;
  let amp = 0.5;
  let freq = 1.0;
  let maxAmp = 0;
  for (let i = 0; i < octaves; i++) {
    sum += amp * perlin2(x * freq, y * freq);
    maxAmp += amp;
    freq *= lacunarity;
    amp *= gain;
  }
  return Math.max(0, Math.min(1, (sum / maxAmp) * 0.5 + 0.5));
}

/**
 * Multi-octave 3D Fractal Brownian Motion normalized to [0, 1].
 */
export function fbm3(x, y, z, octaves = 4, lacunarity = 2.0, gain = 0.5) {
  let sum = 0;
  let amp = 0.5;
  let freq = 1.0;
  let maxAmp = 0;
  for (let i = 0; i < octaves; i++) {
    sum += amp * perlin3(x * freq, y * freq, z * freq);
    maxAmp += amp;
    freq *= lacunarity;
    amp *= gain;
  }
  return Math.max(0, Math.min(1, (sum / maxAmp) * 0.5 + 0.5));
}

/**
 * Ridged Multifractal 3D Noise in [0, 1] for sharp rock fractures & bark crevices.
 */
export function ridged3(x, y, z, octaves = 3) {
  let sum = 0;
  let amp = 0.5;
  let freq = 1.0;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    const n = 1.0 - Math.abs(perlin3(x * freq, y * freq, z * freq));
    sum += n * n * amp;
    norm += amp;
    freq *= 2.1;
    amp *= 0.5;
  }
  return sum / norm;
}
