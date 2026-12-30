import * as THREE from 'three';
import { fbm2 } from './noise.js';

/**
 * Generates 512x512 procedural PBR texture sets (Albedo, Sobel Tangent-Space Normal,
 * Roughness, and true Ambient Occlusion `aoMap` DataTextures), plus a soft Contact AO
 * ground shadow decal and baked PMREM woodland canopy environment map.
 */
export function createGameTextures(renderer) {
  // Use the GPU's full hardware anisotropic filtering (typically 16x) so tracks stay razor-sharp to the horizon
  const maxAniso = renderer ? renderer.capabilities.getMaxAnisotropy() : 16;

  return {
    environment: createForestEnvironment(renderer),
    skyBackdrop: makeSkyTexture(),
    ballast: makeBallastPBR(maxAniso),
    wood: makeWoodPBR(maxAniso),
    bark: makeBarkPBR(maxAniso),
    railIron: makeRailIronPBR(maxAniso),
    foliageCard: makeLeafClusterPBR(maxAniso),
    coach: makeCoachPBR(maxAniso),
    locoIron: makeLocomotiveIronPBR(maxAniso),
    coin: makeCoinPBR(maxAniso),
    contactAO: makeContactAOTexture(),
    steamPuff: makeSteamPuffTexture(),
  };
}

function createCanvas(w, h) {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  return { canvas, ctx: canvas.getContext('2d') };
}

function hash2D(ix, iy, seed = 1) {
  let n = ix * 374761393 + iy * 668265263 + seed * 1442695041;
  n = (n ^ (n >> 13)) * 1274126177;
  return ((n ^ (n >> 16)) >>> 0) / 4294967295;
}

function valueNoiseTileable(x, y, periodX, periodY, seed = 1) {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const u = xf * xf * (3 - 2 * xf);
  const v = yf * yf * (3 - 2 * yf);

  const x0 = ((xi % periodX) + periodX) % periodX;
  const x1 = (x0 + 1) % periodX;
  const y0 = ((yi % periodY) + periodY) % periodY;
  const y1 = (y0 + 1) % periodY;

  const a = hash2D(x0, y0, seed);
  const b = hash2D(x1, y0, seed);
  const c = hash2D(x0, y1, seed);
  const d = hash2D(x1, y1, seed);

  return (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v;
}

function fbmTileable(u, v, freqX, freqY, octaves = 4, seed = 1) {
  let sum = 0;
  let amp = 0.5;
  let fx = freqX;
  let fy = freqY;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += amp * valueNoiseTileable(u * fx, v * fy, fx, fy, seed + i * 17);
    norm += amp;
    amp *= 0.5;
    fx *= 2;
    fy *= 2;
  }
  return sum / norm;
}

/**
 * Converts [0..1] height, roughness, and cavity AO arrays into tileable PBR DataTextures:
 * - Tangent-space Sobel NormalMap
 * - RoughnessMap
 * - Ambient Occlusion `aoMap` (attenuates indirect environment light in crevices & recesses)
 */
function buildPBRMaps(heightMap, roughMap, aoArray, width, height, strength, aniso, repeatX, repeatY) {
  const normalData = new Uint8Array(width * height * 4);
  const roughData = new Uint8Array(width * height * 4);
  const aoData = new Uint8Array(width * height * 4);

  for (let y = 0; y < height; y++) {
    const ym = (y - 1 + height) % height;
    const yp = (y + 1) % height;
    for (let x = 0; x < width; x++) {
      const xm = (x - 1 + width) % width;
      const xp = (x + 1) % width;

      const tl = heightMap[ym * width + xm];
      const t = heightMap[ym * width + x];
      const tr = heightMap[ym * width + xp];
      const l = heightMap[y * width + xm];
      const c = heightMap[y * width + x];
      const r = heightMap[y * width + xp];
      const bl = heightMap[yp * width + xm];
      const b = heightMap[yp * width + x];
      const br = heightMap[yp * width + xp];

      const dX = (tr + 2 * r + br - (tl + 2 * l + bl)) * strength;
      const dY = (bl + 2 * b + br - (tl + 2 * t + tr)) * strength;

      let nx = -dX;
      let ny = -dY;
      let nz = 1.0;
      const invLen = 1.0 / Math.sqrt(nx * nx + ny * ny + nz * nz);
      nx *= invLen;
      ny *= invLen;
      nz *= invLen;

      const idx = (y * width + x) * 4;
      normalData[idx] = Math.round((nx * 0.5 + 0.5) * 255);
      normalData[idx + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      normalData[idx + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      normalData[idx + 3] = 255;

      const rv = Math.max(0, Math.min(255, Math.round(roughMap[y * width + x] * 255)));
      roughData[idx] = rv;
      roughData[idx + 1] = rv;
      roughData[idx + 2] = rv;
      roughData[idx + 3] = 255;

      // Combine explicit AO with local Laplacian cavity occlusion
      const avgNeighbors = (tl + t + tr + l + r + bl + b + br) * 0.125;
      const cavity = Math.max(0, avgNeighbors - c) * 2.2;
      const baseAO = aoArray ? aoArray[y * width + x] : 1.0;
      const aoVal = Math.max(0.12, Math.min(1.0, baseAO * (1.0 - cavity)));
      const aov = Math.round(aoVal * 255);
      aoData[idx] = aov;
      aoData[idx + 1] = aov;
      aoData[idx + 2] = aov;
      aoData[idx + 3] = 255;
    }
  }

  const configureDataTex = (arr) => {
    const tex = new THREE.DataTexture(arr, width, height, THREE.RGBAFormat);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repeatX, repeatY);
    tex.anisotropy = aniso;
    tex.generateMipmaps = true;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.needsUpdate = true;
    return tex;
  };

  return {
    normalMap: configureDataTex(normalData),
    roughnessMap: configureDataTex(roughData),
    aoMap: configureDataTex(aoData),
  };
}

function makeColorTexture(canvas, aniso, repeatX = 1, repeatY = 1) {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = aniso;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/* ==========================================================================
   Baked Woodland Canopy IBL Environment (PMREM)
   ========================================================================== */

function createForestEnvironment(renderer) {
  if (!renderer) return null;

  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();

  const envScene = new THREE.Scene();

  const skyGeo = new THREE.SphereGeometry(30, 20, 14);
  const pos = skyGeo.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  const cTop = new THREE.Color(0xdff2cc);
  const cCanopy = new THREE.Color(0x6e8f56);
  const cHorizon = new THREE.Color(0xa6c28c);
  const cGround = new THREE.Color(0x25301a);
  const tmp = new THREE.Color();

  for (let i = 0; i < pos.count; i++) {
    const vx = pos.getX(i);
    const vy = pos.getY(i) / 30;
    const vz = pos.getZ(i);
    if (vy >= 0) {
      const canopyDapple = fbm2(vx * 0.18, vz * 0.18, 3);
      tmp.copy(cHorizon).lerp(cTop, Math.pow(vy, 0.65));
      tmp.lerp(cCanopy, canopyDapple * 0.35 * (1 - vy * 0.4));
    } else {
      tmp.copy(cHorizon).lerp(cGround, Math.min(1, -vy * 1.7));
    }
    colors[i * 3] = tmp.r;
    colors[i * 3 + 1] = tmp.g;
    colors[i * 3 + 2] = tmp.b;
  }
  skyGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  envScene.add(
    new THREE.Mesh(skyGeo, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide }))
  );

  // Warm sun highlight for crisp specular glints on steel rails, brass domes & gold coins
  const sunDisc = new THREE.Mesh(
    new THREE.SphereGeometry(3.5, 12, 10),
    new THREE.MeshBasicMaterial({ color: 0xfff7dc })
  );
  sunDisc.position.set(-11, 18, -11);
  envScene.add(sunDisc);

  const envRT = pmrem.fromScene(envScene, 0.03);
  pmrem.dispose();
  skyGeo.dispose();

  return envRT.texture;
}

/* ==========================================================================
   1. Crushed Railway Ballast Gravel & Mossy Woodland Soil PBR + AO (512x512)
   ========================================================================== */

function makeBallastPBR(aniso) {
  const size = 512;
  const { canvas, ctx } = createCanvas(size, size);
  const img = ctx.createImageData(size, size);
  const data = img.data;
  const heightMap = new Float32Array(size * size);
  const roughMap = new Float32Array(size * size);
  const aoMapArr = new Float32Array(size * size);

  const cellGrid = 42;
  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;

      // Three distinct ballast strips matching Left, Center, Right tracks across the 30m terrain width
      const worldX = (u - 0.5) * 30.0;
      const dTrack = Math.min(
        Math.abs(worldX + 3.2),
        Math.abs(worldX),
        Math.abs(worldX - 3.2)
      );
      const mossNoise = fbmTileable(u, v, 8, 8, 4, 41);
      const forestMix = THREE.MathUtils.smoothstep(
        dTrack + (mossNoise - 0.5) * 0.42,
        1.15,
        1.68
      );

      // Voronoi angular crushed granite ballast stones
      const gx = u * cellGrid;
      const gy = v * cellGrid;
      const ix = Math.floor(gx);
      const iy = Math.floor(gy);
      let d1 = 9;
      let d2 = 9;
      let stoneId = 0;

      for (let oy = -1; oy <= 1; oy++) {
        for (let ox = -1; ox <= 1; ox++) {
          const cx = ((ix + ox) % cellGrid + cellGrid) % cellGrid;
          const cy = ((iy + oy) % cellGrid + cellGrid) % cellGrid;
          const px = ix + ox + 0.16 + hash2D(cx, cy, 11) * 0.68;
          const py = iy + oy + 0.16 + hash2D(cx, cy, 23) * 0.68;
          const dist = Math.hypot(gx - px, gy - py);
          if (dist < d1) {
            d2 = d1;
            d1 = dist;
            stoneId = hash2D(cx, cy, 37);
          } else if (dist < d2) {
            d2 = dist;
          }
        }
      }

      const edge = Math.min(1, (d2 - d1) * 2.6);
      const micro = fbmTileable(u, v, 52, 52, 2, 77);
      const stoneH = Math.pow(edge, 0.52) * (0.62 + stoneId * 0.38) + micro * 0.1;
      const soilH = fbmTileable(u, v, 16, 16, 4, 91) * 0.56 + micro * 0.16;

      heightMap[y * size + x] = THREE.MathUtils.lerp(stoneH, soilH, forestMix);

      // Deep crevice Ambient Occlusion between ballast stones
      const stoneAO = 0.28 + 0.72 * Math.min(1, Math.pow(edge * 1.4, 0.75));
      const soilAO = 0.55 + 0.45 * soilH;
      const ao = THREE.MathUtils.lerp(stoneAO, soilAO, forestMix);
      aoMapArr[y * size + x] = ao;

      const baseGrey = 104 + stoneId * 58 + (micro - 0.5) * 22;
      let sr = (baseGrey + (stoneId > 0.68 ? 15 : 0)) * (0.55 + 0.45 * stoneAO);
      let sg = (baseGrey - 2) * (0.55 + 0.45 * stoneAO);
      let sb = (baseGrey - 8) * (0.55 + 0.45 * stoneAO);

      // Rich woodland moss & humus in inter-track shoulders & outer banks
      const humusTone = fbmTileable(u, v, 18, 18, 4, 109);
      const fr = THREE.MathUtils.lerp(42, 78, humusTone) + (micro - 0.5) * 16;
      const fg = THREE.MathUtils.lerp(64, 112, humusTone) + (micro - 0.5) * 18;
      const fb = THREE.MathUtils.lerp(28, 46, humusTone);

      const pIdx = (y * size + x) * 4;
      data[pIdx] = Math.max(0, Math.min(255, Math.round(THREE.MathUtils.lerp(sr, fr, forestMix))));
      data[pIdx + 1] = Math.max(0, Math.min(255, Math.round(THREE.MathUtils.lerp(sg, fg, forestMix))));
      data[pIdx + 2] = Math.max(0, Math.min(255, Math.round(THREE.MathUtils.lerp(sb, fb, forestMix))));
      data[pIdx + 3] = 255;

      roughMap[y * size + x] = THREE.MathUtils.lerp(0.6 + (1 - stoneAO) * 0.32, 0.88, forestMix);
    }
  }

  ctx.putImageData(img, 0, 0);
  const maps = buildPBRMaps(heightMap, roughMap, aoMapArr, size, size, 3.6, aniso, 1, 3.5);
  return {
    map: makeColorTexture(canvas, aniso, 1, 3.5),
    ...maps,
  };
}

/* ==========================================================================
   2. Creosote Oak Railway Sleeper PBR + AO (256x256)
   ========================================================================== */

function makeWoodPBR(aniso) {
  const size = 256;
  const { canvas, ctx } = createCanvas(size, size);
  const img = ctx.createImageData(size, size);
  const data = img.data;
  const heightMap = new Float32Array(size * size);
  const roughMap = new Float32Array(size * size);
  const aoArr = new Float32Array(size * size);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const fiber = fbmTileable(u, v, 4, 44, 4, 211);
      const split = Math.pow(fbmTileable(u, v, 3, 26, 3, 233), 2.4);
      const moss = fbmTileable(u, v, 6, 6, 3, 251);

      const inCrack = split < 0.14;
      const hVal = inCrack ? fiber * 0.25 : 0.35 + fiber * 0.65;
      heightMap[y * size + x] = hVal;
      aoArr[y * size + x] = inCrack ? 0.32 : 0.68 + fiber * 0.32;
      roughMap[y * size + x] = 0.72 + (1 - hVal) * 0.24;

      let r = 56 + fiber * 46;
      let g = 42 + fiber * 34;
      let b = 30 + fiber * 24;
      if (inCrack) {
        r *= 0.48;
        g *= 0.48;
        b *= 0.48;
      }
      if (moss > 0.62) {
        const m = (moss - 0.62) * 1.6;
        r = THREE.MathUtils.lerp(r, 58, m);
        g = THREE.MathUtils.lerp(g, 84, m);
        b = THREE.MathUtils.lerp(b, 38, m);
      }

      const idx = (y * size + x) * 4;
      data[idx] = Math.round(r);
      data[idx + 1] = Math.round(g);
      data[idx + 2] = Math.round(b);
      data[idx + 3] = 255;
    }
  }

  ctx.putImageData(img, 0, 0);
  const maps = buildPBRMaps(heightMap, roughMap, aoArr, size, size, 3.0, aniso, 1, 1);
  return { map: makeColorTexture(canvas, aniso, 1, 1), ...maps };
}

/* ==========================================================================
   3. Ridged Mossy Forest Bark PBR + AO (512x512)
   ========================================================================== */

function makeBarkPBR(aniso) {
  const size = 512;
  const { canvas, ctx } = createCanvas(size, size);
  const img = ctx.createImageData(size, size);
  const data = img.data;
  const heightMap = new Float32Array(size * size);
  const roughMap = new Float32Array(size * size);
  const aoArr = new Float32Array(size * size);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const warp = (fbmTileable(u, v, 4, 4, 3, 307) - 0.5) * 0.09;
      const furrow = Math.abs(Math.sin((u + warp) * Math.PI * 16));
      const detail = fbmTileable(u, v, 26, 12, 4, 313);
      const mossPatch = fbmTileable(u, v, 6, 5, 3, 331);

      const hVal = Math.pow(furrow, 0.62) * 0.68 + detail * 0.32;
      heightMap[y * size + x] = hVal;

      const ao = 0.26 + 0.74 * Math.pow(hVal, 0.85);
      aoArr[y * size + x] = ao;

      let r = (76 + detail * 38) * (0.45 + 0.55 * ao);
      let g = (62 + detail * 32) * (0.45 + 0.55 * ao);
      let b = (46 + detail * 24) * (0.45 + 0.55 * ao);

      const mossAmt = THREE.MathUtils.smoothstep(mossPatch, 0.53, 0.73);
      r = THREE.MathUtils.lerp(r, 54 + detail * 26, mossAmt);
      g = THREE.MathUtils.lerp(g, 90 + detail * 38, mossAmt);
      b = THREE.MathUtils.lerp(b, 36 + detail * 16, mossAmt);

      roughMap[y * size + x] = THREE.MathUtils.lerp(0.76 + (1 - hVal) * 0.2, 0.92, mossAmt);

      const idx = (y * size + x) * 4;
      data[idx] = Math.max(0, Math.min(255, Math.round(r)));
      data[idx + 1] = Math.max(0, Math.min(255, Math.round(g)));
      data[idx + 2] = Math.max(0, Math.min(255, Math.round(b)));
      data[idx + 3] = 255;
    }
  }

  ctx.putImageData(img, 0, 0);
  const maps = buildPBRMaps(heightMap, roughMap, aoArr, size, size, 3.8, aniso, 2, 3);
  return { map: makeColorTexture(canvas, aniso, 2, 3), ...maps };
}

/* ==========================================================================
   4. Rusted Rail Iron PBR + AO (256x256)
   ========================================================================== */

function makeRailIronPBR(aniso) {
  const size = 256;
  const { canvas, ctx } = createCanvas(size, size);
  const img = ctx.createImageData(size, size);
  const data = img.data;
  const heightMap = new Float32Array(size * size);
  const roughMap = new Float32Array(size * size);
  const aoArr = new Float32Array(size * size);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const pit = fbmTileable(u, v, 16, 16, 4, 401);
      const streak = fbmTileable(u, v, 6, 32, 2, 419);
      const hVal = pit * 0.7 + streak * 0.3;
      heightMap[y * size + x] = hVal;
      aoArr[y * size + x] = 0.55 + 0.45 * hVal;

      const rustMix = THREE.MathUtils.smoothstep(pit, 0.42, 0.68);
      const idx = (y * size + x) * 4;
      data[idx] = Math.round(THREE.MathUtils.lerp(62, 118, rustMix));
      data[idx + 1] = Math.round(THREE.MathUtils.lerp(56, 70, rustMix));
      data[idx + 2] = Math.round(THREE.MathUtils.lerp(52, 46, rustMix));
      data[idx + 3] = 255;

      roughMap[y * size + x] = THREE.MathUtils.lerp(0.44, 0.86, rustMix);
    }
  }

  ctx.putImageData(img, 0, 0);
  const maps = buildPBRMaps(heightMap, roughMap, aoArr, size, size, 2.2, aniso, 1, 4);
  return { map: makeColorTexture(canvas, aniso, 1, 4), ...maps };
}

/* ==========================================================================
   5. Botanical Woodland Leaf Cluster Alpha-Cutout PBR (256x256)
   ========================================================================== */

function makeLeafClusterPBR(aniso) {
  const size = 512;
  const { canvas, ctx } = createCanvas(size, size);
  ctx.clearRect(0, 0, size, size);

  ctx.save();
  ctx.scale(2, 2);
  ctx.strokeStyle = '#3b2e20';
  ctx.lineWidth = 4;
  ctx.lineCap = 'round';
  for (const [x1, y1, x2, y2] of [
    [128, 238, 128, 40],
    [128, 190, 50, 84],
    [128, 186, 208, 82],
    [128, 128, 66, 44],
    [128, 130, 194, 46],
  ]) {
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
  }

  let seed = 505;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  const palette = ['#213d16', '#2c4f1d', '#3a6626', '#4d7f31', '#64963d', '#7db049'];
  for (let i = 0; i < 66; i++) {
    const angle = rand() * Math.PI * 2;
    const radius = Math.pow(rand(), 0.62) * 98;
    const lx = 128 + Math.cos(angle) * radius;
    const ly = 124 + Math.sin(angle) * radius * 0.92;
    const leafLen = 24 + rand() * 18;
    const leafWid = 10 + rand() * 6;
    const rot = Math.atan2(ly - 150, lx - 128) + (rand() - 0.5) * 0.9;

    ctx.save();
    ctx.translate(lx, ly);
    ctx.rotate(rot);

    ctx.fillStyle = palette[Math.min(palette.length - 1, Math.floor((i / 66) * palette.length))];
    ctx.beginPath();
    ctx.moveTo(-leafLen * 0.45, 0);
    ctx.quadraticCurveTo(0, -leafWid, leafLen * 0.55, 0);
    ctx.quadraticCurveTo(0, leafWid, -leafLen * 0.45, 0);
    ctx.fill();

    ctx.strokeStyle = 'rgba(185, 225, 125, 0.5)';
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.moveTo(-leafLen * 0.38, 0);
    ctx.lineTo(leafLen * 0.44, 0);
    ctx.stroke();
    ctx.restore();
  }
  ctx.restore();

  const pixels = ctx.getImageData(0, 0, size, size).data;
  const heightMap = new Float32Array(size * size);
  const roughMap = new Float32Array(size * size);
  const aoArr = new Float32Array(size * size);

  for (let i = 0; i < size * size; i++) {
    const a = pixels[i * 4 + 3] / 255;
    const lum = (pixels[i * 4] * 0.3 + pixels[i * 4 + 1] * 0.59 + pixels[i * 4 + 2] * 0.11) / 255;
    heightMap[i] = a > 0.2 ? lum : 0;
    roughMap[i] = 0.42 + (1 - lum) * 0.24;
    aoArr[i] = 0.5 + lum * 0.5;
  }

  const maps = buildPBRMaps(heightMap, roughMap, aoArr, size, size, 2.2, aniso, 1, 1);
  const map = new THREE.CanvasTexture(canvas);
  map.anisotropy = aniso;
  map.colorSpace = THREE.SRGBColorSpace;

  return { map, ...maps };
}

/* ==========================================================================
   6. Detailed Victorian Passenger Coach & Cast-Iron Steam Locomotive PBR + AO
   ========================================================================== */

function makeCoachPBR(aniso) {
  const w = 512;
  const h = 256;
  const { canvas, ctx } = createCanvas(w, h);

  // Weathered Victorian olive-sage painted steel & timber coach panels
  const baseGrad = ctx.createLinearGradient(0, 0, 0, h);
  baseGrad.addColorStop(0, '#3e5344');
  baseGrad.addColorStop(0.52, '#4c6352');
  baseGrad.addColorStop(0.56, '#36483b');
  baseGrad.addColorStop(1, '#26332a');
  ctx.fillStyle = baseGrad;
  ctx.fillRect(0, 0, w, h);

  // Raised waist molding & tarnished gold rail stripe
  ctx.fillStyle = '#a3823c';
  ctx.fillRect(0, 140, w, 4);
  ctx.fillStyle = '#243028';
  ctx.fillRect(0, 145, w, 5);
  ctx.fillStyle = '#4f3526';
  ctx.fillRect(0, 232, w, 24);

  // 8 recessed Victorian arched windows along the 15.4m carriage side
  const winCount = 8;
  const step = w / winCount;
  for (let i = 0; i < winCount; i++) {
    const sx = Math.round(i * step);
    ctx.fillStyle = '#232f27';
    ctx.fillRect(sx, 0, 3, h);

    // Lower raised wainscot panel rectangle under each window
    ctx.strokeStyle = '#253229';
    ctx.lineWidth = 3;
    ctx.strokeRect(sx + 9, 158, step - 18, 62);

    const wx = sx + 10;
    const wy = 32;
    const ww = Math.round(step - 20);
    const wh = 94;

    ctx.fillStyle = '#3b2618';
    ctx.beginPath();
    ctx.roundRect(wx - 4, wy - 4, ww + 8, wh + 8, [11, 11, 2, 2]);
    ctx.fill();

    const glassGrad = ctx.createLinearGradient(wx, wy, wx + ww, wy + wh);
    glassGrad.addColorStop(0, '#162422');
    glassGrad.addColorStop(0.42, '#2c423e');
    glassGrad.addColorStop(0.55, '#111b1a');
    glassGrad.addColorStop(1, '#0b1211');
    ctx.fillStyle = glassGrad;
    ctx.beginPath();
    ctx.roundRect(wx, wy, ww, wh, [8, 8, 2, 2]);
    ctx.fill();

    // Upper transom bar inside window
    ctx.fillStyle = '#3b2618';
    ctx.fillRect(wx, wy + 24, ww, 3);
  }

  const img = ctx.getImageData(0, 0, w, h);
  const d = img.data;
  const heightMap = new Float32Array(w * h);
  const roughMap = new Float32Array(w * h);
  const aoArr = new Float32Array(w * h);

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const u = x / w;
      const v = y / h;
      const idx = (y * w + x) * 4;
      const patina = fbmTileable(u, v, 20, 10, 4, 607);
      const isGlass = d[idx + 2] >= d[idx] && d[idx + 1] < 70 && y > 30 && y < 128;

      if (isGlass) {
        heightMap[y * w + x] = 0.14;
        roughMap[y * w + x] = 0.1;
        aoArr[y * w + x] = 0.78;
      } else {
        heightMap[y * w + x] = 0.64 + (patina - 0.5) * 0.24;
        roughMap[y * w + x] = 0.52 + patina * 0.36;
        // Darken AO near roof eaves (top) and undercarriage sill (bottom)
        const edgeAO = Math.min(1, Math.min(y / 26, (h - y) / 32));
        aoArr[y * w + x] = 0.45 + 0.55 * edgeAO * (0.8 + patina * 0.2);

        if (patina > 0.63) {
          const m = (patina - 0.63) * 1.45;
          d[idx] = Math.round(THREE.MathUtils.lerp(d[idx], 70, m));
          d[idx + 1] = Math.round(THREE.MathUtils.lerp(d[idx + 1], 88, m));
          d[idx + 2] = Math.round(THREE.MathUtils.lerp(d[idx + 2], 40, m));
        }
      }
    }
  }
  ctx.putImageData(img, 0, 0);

  const maps = buildPBRMaps(heightMap, roughMap, aoArr, w, h, 2.6, aniso, 1, 1);
  return { map: makeColorTexture(canvas, aniso, 1, 1), ...maps };
}

function makeLocomotiveIronPBR(aniso) {
  const size = 256;
  const { canvas, ctx } = createCanvas(size, size);
  const img = ctx.createImageData(size, size);
  const data = img.data;
  const heightMap = new Float32Array(size * size);
  const roughMap = new Float32Array(size * size);
  const aoArr = new Float32Array(size * size);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const noise = fbmTileable(u, v, 14, 14, 4, 701);

      const onSeam = Math.abs(y - 64) < 5 || Math.abs(y - 192) < 5;
      const rivetX = (x % 14) - 7;
      const rivetY = Math.abs(y - 64) < 5 ? y - 64 : y - 192;
      const isRivet = onSeam && Math.hypot(rivetX, rivetY) < 3.1;

      let hVal = 0.46 + noise * 0.2;
      if (onSeam) hVal = 0.72;
      if (isRivet) hVal = 0.98;
      heightMap[y * size + x] = hVal;
      aoArr[y * size + x] = onSeam && !isRivet ? 0.58 : 0.72 + noise * 0.28;

      const rust = THREE.MathUtils.smoothstep(noise, 0.52, 0.76);
      const soot = 34 + noise * 22 + (isRivet ? 18 : 0);
      const idx = (y * size + x) * 4;
      data[idx] = Math.round(THREE.MathUtils.lerp(soot, 108, rust));
      data[idx + 1] = Math.round(THREE.MathUtils.lerp(soot + 1, 64, rust));
      data[idx + 2] = Math.round(THREE.MathUtils.lerp(soot + 3, 44, rust));
      data[idx + 3] = 255;

      roughMap[y * size + x] = THREE.MathUtils.lerp(0.34 + noise * 0.2, 0.85, rust);
    }
  }

  ctx.putImageData(img, 0, 0);
  const maps = buildPBRMaps(heightMap, roughMap, aoArr, size, size, 2.8, aniso, 2, 2);
  return { map: makeColorTexture(canvas, aniso, 2, 2), ...maps };
}

/* ==========================================================================
   7. Embossed Golden Star Coin PBR + Contact AO Shadow + Steam Puff Textures
   ========================================================================== */

function makeCoinPBR(aniso) {
  const size = 512;
  const { canvas, ctx } = createCanvas(size, size);
  const cx = 128;
  const cy = 128;

  const hCanvas = createCanvas(size, size);
  const hCtx = hCanvas.ctx;
  hCtx.save();
  hCtx.scale(2, 2);
  ctx.save();
  ctx.scale(2, 2);
  hCtx.fillStyle = '#404040';
  hCtx.fillRect(0, 0, 256, 256);

  hCtx.strokeStyle = '#ececec';
  hCtx.lineWidth = 22;
  hCtx.beginPath();
  hCtx.arc(cx, cy, 106, 0, Math.PI * 2);
  hCtx.stroke();

  const drawStar = (targetCtx, rOuter, rInner) => {
    targetCtx.beginPath();
    for (let i = 0; i < 10; i++) {
      const r = i % 2 === 0 ? rOuter : rInner;
      const a = (i * Math.PI) / 5 - Math.PI / 2;
      const sx = cx + Math.cos(a) * r;
      const sy = cy + Math.sin(a) * r;
      if (i === 0) targetCtx.moveTo(sx, sy);
      else targetCtx.lineTo(sx, sy);
    }
    targetCtx.closePath();
  };

  hCtx.fillStyle = '#ffffff';
  drawStar(hCtx, 68, 30);
  hCtx.fill();

  const grad = ctx.createRadialGradient(92, 86, 14, cx, cy, 126);
  grad.addColorStop(0, '#fff7a8');
  grad.addColorStop(0.5, '#ffd026');
  grad.addColorStop(0.86, '#e39608');
  grad.addColorStop(1, '#b86d00');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);

  ctx.strokeStyle = '#c47800';
  ctx.lineWidth = 9;
  ctx.beginPath();
  ctx.arc(cx, cy, 94, 0, Math.PI * 2);
  ctx.stroke();

  ctx.fillStyle = '#fff08a';
  ctx.strokeStyle = '#ba7000';
  ctx.lineWidth = 5;
  drawStar(ctx, 68, 30);
  ctx.fill();
  ctx.stroke();
  ctx.restore();
  hCtx.restore();

  const hData = hCtx.getImageData(0, 0, size, size).data;
  const heightMap = new Float32Array(size * size);
  const roughMap = new Float32Array(size * size);
  const aoArr = new Float32Array(size * size);
  for (let i = 0; i < size * size; i++) {
    const hv = hData[i * 4] / 255;
    heightMap[i] = hv;
    roughMap[i] = hv > 0.6 ? 0.15 : 0.28;
    aoArr[i] = 0.65 + hv * 0.35;
  }

  const maps = buildPBRMaps(heightMap, roughMap, aoArr, size, size, 3.0, aniso, 1, 1);
  return { map: makeColorTexture(canvas, aniso, 1, 1), ...maps };
}

/**
 * Soft dark Contact Ambient Occlusion ground shadow decal placed beneath heavy trains & barriers.
 */
function makeContactAOTexture() {
  const { canvas, ctx } = createCanvas(128, 256);
  ctx.clearRect(0, 0, 128, 256);

  const grad = ctx.createRadialGradient(64, 128, 12, 64, 128, 64);
  grad.addColorStop(0.0, 'rgba(6, 10, 6, 0.88)');
  grad.addColorStop(0.65, 'rgba(8, 12, 8, 0.62)');
  grad.addColorStop(1.0, 'rgba(10, 14, 10, 0.0)');

  ctx.save();
  ctx.scale(1, 2);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);
  ctx.restore();

  return new THREE.CanvasTexture(canvas);
}

/**
 * Billowing soft steam puff texture for locomotive smokestacks.
 */
function makeSteamPuffTexture() {
  const { canvas, ctx } = createCanvas(64, 64);
  const grad = ctx.createRadialGradient(32, 32, 4, 32, 32, 30);
  grad.addColorStop(0, 'rgba(238, 245, 235, 0.62)');
  grad.addColorStop(0.55, 'rgba(210, 224, 205, 0.26)');
  grad.addColorStop(1, 'rgba(190, 210, 185, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(canvas);
}

function makeSkyTexture() {
  const { canvas, ctx } = createCanvas(64, 256);
  const grad = ctx.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0.0, '#c8e0b6');
  grad.addColorStop(0.34, '#e2efd0');
  grad.addColorStop(0.68, '#a8c292');
  grad.addColorStop(1.0, '#88a376');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 256);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
