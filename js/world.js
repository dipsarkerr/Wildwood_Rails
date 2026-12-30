import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { CONFIG } from './config.js';
import { perlin2, fbm2, ridged3 } from './noise.js';

/**
 * Normalizes and merges an array of BufferGeometries into a single BufferGeometry.
 * Copies `uv` to `uv1` so Three.js PBR `aoMap` always samples cleanly.
 */
function mergeNormalized(geometries, useVertexColors = false) {
  const prepared = geometries.map((geo) => {
    const nonIndexed = geo.index ? geo.toNonIndexed() : geo.clone();
    const count = nonIndexed.attributes.position.count;

    if (!nonIndexed.attributes.normal) {
      nonIndexed.computeVertexNormals();
    }
    if (!nonIndexed.attributes.uv) {
      nonIndexed.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2));
    }
    nonIndexed.setAttribute('uv1', nonIndexed.attributes.uv);

    if (useVertexColors && !nonIndexed.attributes.color) {
      const white = new Float32Array(count * 3).fill(1);
      nonIndexed.setAttribute('color', new THREE.BufferAttribute(white, 3));
    }

    for (const key of Object.keys(nonIndexed.attributes)) {
      const keep =
        key === 'position' ||
        key === 'normal' ||
        key === 'uv' ||
        key === 'uv1' ||
        (useVertexColors && key === 'color');
      if (!keep) {
        nonIndexed.deleteAttribute(key);
      }
    }
    geo.dispose();
    return nonIndexed;
  });

  const merged = mergeGeometries(prepared, false);
  for (const g of prepared) g.dispose();
  return merged;
}

function paintHeightGradient(geo, minY, maxY, bottomHex, topHex) {
  const cBot = new THREE.Color(bottomHex);
  const cTop = new THREE.Color(topHex);
  const tmp = new THREE.Color();
  const pos = geo.attributes.position;
  const arr = new Float32Array(pos.count * 3);
  const span = Math.max(0.001, maxY - minY);

  for (let i = 0; i < pos.count; i++) {
    const t = THREE.MathUtils.clamp((pos.getY(i) - minY) / span, 0, 1);
    tmp.copy(cBot).lerp(cTop, t);
    arr[i * 3] = tmp.r;
    arr[i * 3 + 1] = tmp.g;
    arr[i * 3 + 2] = tmp.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  return geo;
}

function paintSolidWithSway(geo, hexColor, swayWeight) {
  const c = new THREE.Color(hexColor);
  const count = geo.attributes.position.count;
  const colors = new Float32Array(count * 3);
  const uvs = new Float32Array(count * 2);
  for (let i = 0; i < count; i++) {
    colors[i * 3] = c.r;
    colors[i * 3 + 1] = c.g;
    colors[i * 3 + 2] = c.b;
    uvs[i * 2 + 1] = swayWeight;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  return geo;
}

/**
 * Builds an organic curved 3D tree trunk or bough with sinusoidal root fluting
 * and baked ground-contact vertex Ambient Occlusion at the trunk base.
 */
function buildOrganicBranchTube(points, radiusStart, radiusEnd, radialSegs = 11, flutedBase = false) {
  const curve = new THREE.CatmullRomCurve3(points);
  const rings = points.length * 3;
  const frames = curve.computeFrenetFrames(rings, false);

  const positions = [];
  const uvs = [];
  const colors = [];
  const indices = [];

  for (let i = 0; i <= rings; i++) {
    const t = i / rings;
    const center = curve.getPointAt(t);
    const N = frames.normals[i];
    const B = frames.binormals[i];
    const baseR = THREE.MathUtils.lerp(radiusStart, radiusEnd, Math.pow(t, 0.78));

    for (let j = 0; j <= radialSegs; j++) {
      const u = j / radialSegs;
      const theta = u * Math.PI * 2;
      let r = baseR;
      let fluteCreviceAO = 1.0;

      if (flutedBase) {
        const fluteWave = Math.sin(theta * 5);
        const fluteAmt = Math.pow(1 - t, 2.3) * 0.32;
        r *= 1 + fluteAmt * fluteWave + 0.06 * Math.cos(theta * 3 + t * 6);
        // Darken root hollows between buttress flutes (Ambient Occlusion)
        fluteCreviceAO = 1.0 - Math.max(0, -fluteWave) * Math.pow(1 - t, 1.8) * 0.45;
      }

      const groundAO = flutedBase ? THREE.MathUtils.lerp(0.46, 1.0, Math.min(1, t * 3.2)) : 0.88;
      const ao = groundAO * fluteCreviceAO;

      const cos = Math.cos(theta);
      const sin = Math.sin(theta);
      positions.push(
        center.x + r * (cos * N.x + sin * B.x),
        center.y + r * (cos * N.y + sin * B.y),
        center.z + r * (cos * N.z + sin * B.z)
      );
      uvs.push(u, t * 2.8);
      colors.push(ao, ao, ao);
    }
  }

  const stride = radialSegs + 1;
  for (let i = 0; i < rings; i++) {
    for (let j = 0; j < radialSegs; j++) {
      const a = i * stride + j;
      const b = (i + 1) * stride + j;
      const c = (i + 1) * stride + (j + 1);
      const d = i * stride + (j + 1);
      indices.push(a, b, d, b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setAttribute('uv1', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function buildCurvedBlade(width, height, bendZ, segments = 3) {
  const positions = [];
  const uvs = [];
  const indices = [];

  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    const halfW = width * 0.5 * (1 - Math.pow(t, 1.35));
    const y = height * Math.sin(t * Math.PI * 0.52);
    const z = bendZ * t * t;

    positions.push(-halfW, y, z, halfW, y, z);
    uvs.push(0, t, 1, t);
  }

  for (let i = 0; i < segments; i++) {
    const row = i * 2;
    indices.push(row, row + 1, row + 2, row + 1, row + 3, row + 2);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds and scrolls the standard-gauge 3-track woodland railway using:
 * - THREE.InstancedMesh procedural instancing driven by 2D/3D Perlin & Ridged Multifractal noise
 * - PBR Ambient Occlusion (`aoMap` + baked vertex ground-contact AO)
 * - PCFSoftShadowMap soft dappled canopy shadows
 * - Custom GLSL Volumetric Light Shafts with 3D procedural mist noise & Fresnel falloff
 */
export class World {
  constructor(scene, textures) {
    this.scene = scene;
    this.textures = textures;
    this.segmentLength = 20;
    this.segmentCount = 7; // 140m horizon range
    this.segments = [];
    this.windUniform = { value: 0 };

    this.setupSkyAndSoftShadows();
    this.setupPBRMaterials();
    this.setupInstancedPrototypes();
    this.buildForestRailwaySegments();
    this.setupVolumetricLighting();
  }

  setupSkyAndSoftShadows() {
    this.scene.background = new THREE.Color(0x93ac80);
    if (this.textures.environment) {
      this.scene.environment = this.textures.environment;
      this.scene.environmentIntensity = 0.9;
    }

    // Gentle atmospheric woodland haze (low enough density so distant sky & clouds shine through)
    this.scene.fog = new THREE.FogExp2(0x93ac80, 0.0075);

    // 3D Procedural Atmospheric Sky Dome (Rayleigh/Mie sky, glowing sun corona, and self-shadowed 3D clouds)
    this.skyMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: this.windUniform,
        uSunDir: { value: new THREE.Vector3(-0.36, 0.38, -0.85).normalize() },
        uHorizonColor: { value: new THREE.Color(0x93ac80) },
      },
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      vertexShader: /* glsl */ `
        varying vec3 vWorldDir;
        void main() {
          vWorldDir = position;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform vec3 uSunDir;
        uniform vec3 uHorizonColor;
        varying vec3 vWorldDir;

        float hash21(vec2 p) {
          p = fract(p * vec2(123.34, 456.21));
          p += dot(p, p + 45.32);
          return fract(p.x * p.y);
        }

        float noise2(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          float a = hash21(i);
          float b = hash21(i + vec2(1.0, 0.0));
          float c = hash21(i + vec2(0.0, 1.0));
          float d = hash21(i + vec2(1.0, 1.0));
          return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
        }

        float fbmCloud(vec2 p) {
          float sum = 0.0;
          float amp = 0.52;
          mat2 rot = mat2(0.8, -0.6, 0.6, 0.8);
          for (int i = 0; i < 5; i++) {
            sum += amp * noise2(p);
            p = rot * p * 2.08 + vec2(13.7, 7.3);
            amp *= 0.5;
          }
          return sum;
        }

        void main() {
          vec3 dir = normalize(vWorldDir);
          float elev = max(dir.y, 0.0);

          // 1. Physical Rayleigh + Golden Horizon Atmospheric Sky Gradient
          vec3 zenithBlue = vec3(0.14, 0.39, 0.74);
          vec3 midSkyBlue = vec3(0.40, 0.67, 0.92);
          vec3 warmHorizon = mix(uHorizonColor, vec3(0.88, 0.92, 0.76), 0.45);

          vec3 skyCol = mix(midSkyBlue, zenithBlue, pow(elev, 0.58));
          skyCol = mix(warmHorizon, skyCol, smoothstep(0.0, 0.34, elev));

          // 2. Solar Disc & Atmospheric Mie Scattering Halo
          float sunMu = max(dot(dir, uSunDir), 0.0);
          skyCol += vec3(1.0, 0.88, 0.60) * pow(sunMu, 6.0) * 0.38;
          skyCol += vec3(1.0, 0.96, 0.82) * pow(sunMu, 64.0) * 0.75;
          float sunDisc = smoothstep(0.9982, 0.9994, sunMu);
          skyCol += vec3(1.4, 1.32, 1.1) * sunDisc;

          // 3. Perspective-Projected Cirrus & Self-Shadowed Cumulus Clouds
          if (dir.y > 0.01) {
            vec2 skyUV = dir.xz / (dir.y + 0.16);

            // High wispy cirrus streaks
            float cirrus = fbmCloud(skyUV * 0.55 + vec2(uTime * 0.006, -uTime * 0.003));
            float cirrusMask = smoothstep(0.56, 0.86, cirrus) * smoothstep(0.04, 0.25, dir.y);
            skyCol = mix(skyCol, vec3(0.96, 0.98, 1.0), cirrusMask * 0.28);

            // Volumetric billowing cumulus layer with directional sun self-shadowing
            vec2 cPos = skyUV * 0.85 + vec2(uTime * 0.016, uTime * 0.008);
            float dHere = fbmCloud(cPos);
            float dTowardSun = fbmCloud(cPos + uSunDir.xz * 0.14);

            float cloudAlpha = smoothstep(0.47, 0.74, dHere) * smoothstep(0.02, 0.22, dir.y);
            float sunLit = clamp(0.55 + (dHere - dTowardSun) * 3.2, 0.0, 1.0);

            vec3 shadowBelly = vec3(0.47, 0.57, 0.68);
            vec3 brightTop = vec3(1.0, 0.98, 0.93);
            vec3 cloudCol = mix(shadowBelly, brightTop, sunLit);

            // Golden silver-lining rim near the sun
            cloudCol += vec3(1.0, 0.86, 0.55) * pow(sunMu, 8.0) * (1.0 - dHere * 0.55) * 0.55;

            skyCol = mix(skyCol, cloudCol, cloudAlpha * 0.92);
          }

          // 4. Distant Misty Woodland Mountain Silhouette & Seamless Fog Horizon Blend
          float ridge = fbmCloud(vec2(atan(dir.x, dir.z) * 3.2, 1.5)) * 0.085 + 0.015;
          float ridgeMask = (1.0 - smoothstep(ridge - 0.012, ridge + 0.015, dir.y)) * step(-0.05, dir.y);
          vec3 ridgeCol = mix(uHorizonColor * 0.86, vec3(0.42, 0.53, 0.38), 0.35);
          skyCol = mix(skyCol, ridgeCol, ridgeMask * 0.65);

          // Blend lower hemisphere cleanly into scene fog horizon color
          float horizonBlend = 1.0 - smoothstep(-0.02, 0.09, dir.y);
          skyCol = mix(skyCol, uHorizonColor, horizonBlend);

          gl_FragColor = vec4(skyCol, 1.0);
        }
      `,
    });

    this.skyDome = new THREE.Mesh(new THREE.SphereGeometry(148, 36, 24), this.skyMat);
    this.skyDome.position.set(0, 0, -20);
    this.scene.add(this.skyDome);

    const hemiLight = new THREE.HemisphereLight(0xdff0ff, 0x2d3a1e, 0.98);
    hemiLight.position.set(0, 30, 0);
    this.scene.add(hemiLight);

    // Warm sun casting soft dappled canopy shadows across the 3 railway lines & trains
    this.sunLight = new THREE.DirectionalLight(0xfff1cc, 2.35);
    this.sunLight.position.set(-13, 24, 10);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.width = 2048;
    this.sunLight.shadow.mapSize.height = 2048;
    this.sunLight.shadow.radius = 3.5; // Soft penumbra blur for PCFSoftShadowMap
    this.sunLight.shadow.bias = -0.00035;
    this.sunLight.shadow.normalBias = 0.025;
    this.sunLight.shadow.camera.near = 2;
    this.sunLight.shadow.camera.far = 68;
    this.sunLight.shadow.camera.left = -13;
    this.sunLight.shadow.camera.right = 13;
    this.sunLight.shadow.camera.top = 22;
    this.sunLight.shadow.camera.bottom = -28;
    this.scene.add(this.sunLight);
  }

  setupPBRMaterials() {
    const t = this.textures;

    this.groundMat = new THREE.MeshStandardMaterial({
      map: t.ballast.map,
      normalMap: t.ballast.normalMap,
      normalScale: new THREE.Vector2(1.4, 1.4),
      roughnessMap: t.ballast.roughnessMap,
      aoMap: t.ballast.aoMap,
      aoMapIntensity: 1.0,
      vertexColors: true,
      roughness: 0.92,
      metalness: 0.04,
    });

    this.sleeperMat = new THREE.MeshStandardMaterial({
      map: t.wood.map,
      normalMap: t.wood.normalMap,
      normalScale: new THREE.Vector2(1.3, 1.3),
      roughnessMap: t.wood.roughnessMap,
      aoMap: t.wood.aoMap,
      aoMapIntensity: 1.0,
      vertexColors: true,
      roughness: 0.88,
      metalness: 0.05,
    });

    this.railRustMat = new THREE.MeshStandardMaterial({
      map: t.railIron.map,
      normalMap: t.railIron.normalMap,
      normalScale: new THREE.Vector2(1.15, 1.15),
      roughnessMap: t.railIron.roughnessMap,
      aoMap: t.railIron.aoMap,
      aoMapIntensity: 0.95,
      roughness: 0.72,
      metalness: 0.7,
    });

    this.railTopMat = new THREE.MeshStandardMaterial({
      color: 0xe0e7ec,
      roughness: 0.17,
      metalness: 0.95,
    });

    this.barkMat = new THREE.MeshStandardMaterial({
      map: t.bark.map,
      normalMap: t.bark.normalMap,
      normalScale: new THREE.Vector2(1.65, 1.65),
      roughnessMap: t.bark.roughnessMap,
      aoMap: t.bark.aoMap,
      aoMapIntensity: 1.0,
      vertexColors: true,
      roughness: 0.9,
      metalness: 0.03,
    });

    this.canopyLeafMat = new THREE.MeshStandardMaterial({
      map: t.foliageCard.map,
      normalMap: t.foliageCard.normalMap,
      roughnessMap: t.foliageCard.roughnessMap,
      aoMap: t.foliageCard.aoMap,
      aoMapIntensity: 0.8,
      roughness: 0.54,
      metalness: 0.02,
      alphaTest: 0.4,
      side: THREE.DoubleSide,
    });

    this.rockMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      normalMap: t.bark.normalMap,
      normalScale: new THREE.Vector2(0.85, 0.85),
      aoMap: t.bark.aoMap,
      aoMapIntensity: 0.75,
      roughness: 0.84,
      metalness: 0.06,
    });

    const addInstancedWindShader = (mat, amplitude = 0.075) => {
      const windTime = this.windUniform;
      mat.onBeforeCompile = (shader) => {
        shader.uniforms.uWindTime = windTime;
        shader.vertexShader =
          'uniform float uWindTime;\n' +
          shader.vertexShader.replace(
            '#include <begin_vertex>',
            `#include <begin_vertex>
             vec3 instOrigin = position;
             #ifdef USE_INSTANCING
               instOrigin += instanceMatrix[3].xyz;
             #endif
             float swayWeight = uv.y * uv.y;
             float gust = sin(uWindTime * 2.5 + instOrigin.z * 0.7 + instOrigin.x * 1.15);
             transformed.x += gust * swayWeight * ${amplitude.toFixed(3)};
             transformed.z += cos(uWindTime * 1.9 + instOrigin.x * 0.9) * swayWeight * ${(amplitude * 0.45).toFixed(3)};`
          );
      };
    };

    // Instanced grass, fern, and flower materials with GPU vertex breeze & root AO
    this.grassInstMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.52,
      metalness: 0.02,
      side: THREE.DoubleSide,
    });
    addInstancedWindShader(this.grassInstMat, 0.085);

    this.flowerPetalInstMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.44,
      metalness: 0.02,
      side: THREE.DoubleSide,
    });
    addInstancedWindShader(this.flowerPetalInstMat, 0.07);
  }

  /**
   * Builds shared high-detail prototype geometries used by THREE.InstancedMesh across all chunks.
   */
  setupInstancedPrototypes() {
    // 1. Standard-gauge chamfered oak sleeper (2.46m wide) with underside ground-contact AO
    const tieBase = new THREE.BoxGeometry(2.46, 0.11, 0.26);
    paintHeightGradient(tieBase, -0.055, 0.055, 0x5c5c5c, 0xffffff);
    tieBase.translate(0, 0.055, 0);

    const tieTop = new THREE.BoxGeometry(2.38, 0.032, 0.22);
    paintHeightGradient(tieTop, -0.016, 0.016, 0xd8d8d8, 0xffffff);
    tieTop.translate(0, 0.125, 0);
    this.sleeperProtoGeo = mergeNormalized([tieBase, tieTop], true);

    // 2. Cast-iron tie-plate + dual rail spikes for each rail seat
    const plate = new THREE.BoxGeometry(0.24, 0.022, 0.24);
    plate.translate(0, 0.15, 0);
    const spL = new THREE.BoxGeometry(0.032, 0.048, 0.035);
    spL.translate(-0.086, 0.175, -0.045);
    const spR = new THREE.BoxGeometry(0.032, 0.048, 0.035);
    spR.translate(0.086, 0.175, 0.045);
    this.tiePlateProtoGeo = mergeNormalized([plate, spL, spR], false);

    // 3. Multi-blade 3D grass clump (9 curved tapering blades with dark root AO -> sunlit tip)
    const grassBlades = [];
    for (let b = 0; b < 9; b++) {
      const a = (b / 9) * Math.PI * 2 + (b % 2) * 0.28;
      const h = 0.26 + (b % 3) * 0.09;
      const w = 0.046 + (b % 2) * 0.015;
      const bend = 0.11 + (b % 3) * 0.045;
      const blade = buildCurvedBlade(w, h, bend, 3);
      // Dark root contact AO (0x182e10) grading to bright sunlit green (0xa2d95e)
      paintHeightGradient(blade, 0, h, 0x182e10, 0xa2d95e);
      blade.rotateY(a);
      blade.translate(Math.cos(a) * 0.045, 0, Math.sin(a) * 0.045);
      grassBlades.push(blade);
    }
    this.grassClumpProtoGeo = mergeNormalized(grassBlades, true);

    // 4. Woodland fern rosette (9 graceful fountain-arched fronds)
    const fernFronds = [];
    for (let f = 0; f < 9; f++) {
      const a = (f / 9) * Math.PI * 2;
      const frond = buildCurvedBlade(0.15, 0.54, 0.44, 4);
      paintHeightGradient(frond, 0, 0.54, 0x152b10, 0x76b041);
      frond.rotateX(0.3);
      frond.rotateY(a);
      fernFronds.push(frond);
    }
    this.fernProtoGeo = mergeNormalized(fernFronds, true);

    // 5. Wildflower Stem+Leaves+Center prototype & White-base 6-Petal Blossom prototype
    //    (Blossom petals are tinted per-instance via InstancedMesh.setColorAt!)
    const stemParts = [];
    const blossomParts = [];
    const offsets = [
      [0, 0, 0.31, 0.04, 0.03],
      [-0.09, 0.07, 0.25, -0.1, 0.06],
      [0.08, -0.06, 0.27, 0.09, -0.08],
    ];
    for (const [ox, oz, sh, lx, lz] of offsets) {
      const stem = new THREE.CylinderGeometry(0.011, 0.016, sh, 4, 1, true);
      paintHeightGradient(stem, -sh / 2, sh / 2, 0x182e10, 0x629c38);
      stem.translate(0, sh / 2, 0);
      stem.rotateZ(-lx);
      stem.rotateX(lz);
      stem.translate(ox, 0, oz);
      stemParts.push(stem);

      const hx = ox + Math.sin(lx) * sh;
      const hy = Math.cos(lx) * sh;
      const hz = oz + Math.sin(lz) * sh;

      const bud = new THREE.SphereGeometry(0.033, 6, 5);
      paintSolidWithSway(bud, 0xf5a623, 1.0);
      bud.scale(1, 0.65, 1);
      bud.translate(hx, hy + 0.005, hz);
      stemParts.push(bud);

      for (let p = 0; p < 6; p++) {
        const a = (p / 6) * Math.PI * 2;
        const petal = new THREE.CircleGeometry(0.048, 5);
        paintSolidWithSway(petal, 0xffffff, 1.0);
        petal.scale(0.68, 1.2, 1);
        petal.rotateX(-Math.PI / 2 + 0.24);
        petal.rotateY(a);
        petal.translate(hx + Math.sin(a) * 0.05, hy, hz + Math.cos(a) * 0.05);
        blossomParts.push(petal);
      }
    }
    this.flowerStemProtoGeo = mergeNormalized(stemParts, true);
    this.flowerPetalProtoGeo = mergeNormalized(blossomParts, true);

    // 6. Ridged-Multifractal Noise-Sculpted Mossy Boulder prototype with bottom contact AO
    const rock = new THREE.IcosahedronGeometry(0.65, 2);
    const rPos = rock.attributes.position;
    const rCols = new Float32Array(rPos.count * 3);
    const cDarkAO = new THREE.Color(0x282b25);
    const cGranite = new THREE.Color(0x747a70);
    const cMoss = new THREE.Color(0x4e7331);
    const cTmp = new THREE.Color();

    for (let i = 0; i < rPos.count; i++) {
      let vx = rPos.getX(i);
      let vy = rPos.getY(i);
      let vz = rPos.getZ(i);
      const ridge = ridged3(vx * 1.9 + 3.1, vy * 2.1, vz * 1.9, 3);
      const disp = 0.76 + ridge * 0.42;
      vx *= disp * 1.15;
      vy *= disp * 0.78;
      vz *= disp;
      rPos.setXYZ(i, vx, vy, vz);

      const hNorm = THREE.MathUtils.clamp((vy + 0.45) / 0.9, 0, 1);
      cTmp.copy(cDarkAO).lerp(cGranite, Math.pow(hNorm, 0.7));
      if (hNorm > 0.58) {
        cTmp.lerp(cMoss, (hNorm - 0.58) * 1.9);
      }
      rCols[i * 3] = cTmp.r;
      rCols[i * 3 + 1] = cTmp.g;
      rCols[i * 3 + 2] = cTmp.b;
    }
    rock.setAttribute('color', new THREE.BufferAttribute(rCols, 3));
    rock.computeVertexNormals();
    this.boulderProtoGeo = mergeNormalized([rock], true);

    // 7. Curved 3D Umbrella Botanical Canopy Leaf Bough prototype
    const boughCards = [];
    for (let layer = 0; layer < 2; layer++) {
      const card = new THREE.PlaneGeometry(3.1, 3.1, 2, 2);
      const cp = card.attributes.position;
      for (let v = 0; v < cp.count; v++) {
        const d = Math.hypot(cp.getX(v), cp.getY(v));
        cp.setZ(v, -d * 0.24);
      }
      card.computeVertexNormals();
      card.rotateX(-Math.PI * 0.38 + layer * 0.45);
      card.rotateY(layer * 1.57);
      boughCards.push(card);
    }
    this.canopyBoughProtoGeo = mergeNormalized(boughCards, false);
  }

  getTerrainHeightAt(vx, vz) {
    const absX = Math.abs(vx);
    // Raised trapezoidal ballast crowns under Left (-3.2), Center (0), and Right (+3.2) tracks
    let crown = 0;
    for (const lx of CONFIG.LANES) {
      const d = Math.abs(vx - lx);
      if (d < 1.38) {
        crown = Math.max(crown, (1 - Math.pow(d / 1.38, 2.4)) * 0.08);
      }
    }
    if (absX <= 4.55) {
      return -0.05 + crown;
    }
    // Natural Perlin-noise undulating forest banks outside the outer lines
    const bankDist = absX - 4.55;
    const undulation = perlin2(vx * 0.22, vz * 0.22) * 0.22;
    return -0.05 + Math.pow(bankDist * 0.44, 1.25) + undulation * Math.min(1, bankDist * 0.5);
  }

  buildForestRailwaySegments() {
    const chunkA = this.createProceduralChunk(101);
    const chunkB = this.createProceduralChunk(307);

    for (let i = 0; i < this.segmentCount; i++) {
      const source = i % 2 === 0 ? chunkA : chunkB;
      const chunk = i < 2 ? source : this.cloneProceduralChunk(source);
      chunk.position.z = this.segmentLength - i * this.segmentLength;
      this.scene.add(chunk);
      this.segments.push(chunk);
    }
  }

  /**
   * Builds one 20m railway chunk combining merged track/tree meshes with
   * noise-driven THREE.InstancedMesh grass, wildflowers, ferns, sleepers, boulders, and canopy.
   */
  createProceduralChunk(seedOffset) {
    const group = new THREE.Group();
    const len = this.segmentLength;
    let seed = seedOffset * 977;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };

    const dummy = new THREE.Object3D();
    const colorTmp = new THREE.Color();

    // 1. Terrain mesh with Perlin-noise embankments & baked track/forest-edge Vertex AO
    const terrain = new THREE.PlaneGeometry(30, len, 40, 12);
    terrain.rotateX(-Math.PI / 2);
    const tPos = terrain.attributes.position;
    const tCols = new Float32Array(tPos.count * 3);

    for (let i = 0; i < tPos.count; i++) {
      const vx = tPos.getX(i);
      const vz = tPos.getZ(i);
      const vy = this.getTerrainHeightAt(vx, vz + seedOffset);
      tPos.setY(i, vy);

      // Ambient Occlusion darkening under rail beds and deep outer tree line
      let ao = 1.0;
      for (const lx of CONFIG.LANES) {
        for (const s of [-1, 1]) {
          const dRail = Math.abs(vx - (lx + s * CONFIG.RAIL_GAUGE_HALF));
          if (dRail < 0.25) ao *= 0.72 + (dRail / 0.25) * 0.28;
        }
      }
      if (Math.abs(vx) > 6.5) {
        ao *= Math.max(0.45, 1.0 - (Math.abs(vx) - 6.5) * 0.065);
      }
      tCols[i * 3] = ao;
      tCols[i * 3 + 1] = ao;
      tCols[i * 3 + 2] = ao;
    }
    terrain.setAttribute('color', new THREE.BufferAttribute(tCols, 3));
    terrain.computeVertexNormals();
    const groundMesh = new THREE.Mesh(mergeNormalized([terrain], true), this.groundMat);
    groundMesh.receiveShadow = true;
    group.add(groundMesh);

    // 2. Continuous 3-Part Profiled I-Beam Steel Rails (6 rails)
    const railRustGeos = [];
    const railTopGeos = [];
    for (const laneX of CONFIG.LANES) {
      for (const side of [-1, 1]) {
        const rx = laneX + side * CONFIG.RAIL_GAUGE_HALF;

        const foot = new THREE.BoxGeometry(0.16, 0.026, len);
        foot.translate(rx, 0.172, 0);
        railRustGeos.push(foot);

        const web = new THREE.BoxGeometry(0.052, 0.1, len);
        web.translate(rx, 0.232, 0);
        railRustGeos.push(web);

        const head = new THREE.BoxGeometry(0.086, 0.04, len);
        head.translate(rx, 0.298, 0);
        railTopGeos.push(head);
      }
    }
    const railRustMesh = new THREE.Mesh(mergeNormalized(railRustGeos, false), this.railRustMat);
    railRustMesh.castShadow = true;
    railRustMesh.receiveShadow = true;
    group.add(railRustMesh);

    const railTopMesh = new THREE.Mesh(mergeNormalized(railTopGeos, false), this.railTopMat);
    group.add(railTopMesh);

    // 3. InstancedMesh: 66 Chamfered Sleepers + 132 Cast-Iron Tie-Plates
    const sleeperRows = 22;
    const stepZ = len / sleeperRows;
    const sleeperInst = new THREE.InstancedMesh(
      this.sleeperProtoGeo,
      this.sleeperMat,
      sleeperRows * 3
    );
    sleeperInst.castShadow = true;
    sleeperInst.receiveShadow = true;

    const plateInst = new THREE.InstancedMesh(
      this.tiePlateProtoGeo,
      this.railRustMat,
      sleeperRows * 6
    );

    let sIdx = 0;
    let pIdx = 0;
    for (const laneX of CONFIG.LANES) {
      for (let r = 0; r < sleeperRows; r++) {
        const z = -len / 2 + (r + 0.5) * stepZ;
        const n = fbm2(laneX * 0.7 + seedOffset, z * 0.5, 2);

        dummy.position.set(laneX + (rand() - 0.5) * 0.03, 0.01, z);
        dummy.rotation.set(0, (rand() - 0.5) * 0.025, 0);
        dummy.scale.set(1, 1, 0.96 + rand() * 0.08);
        dummy.updateMatrix();
        sleeperInst.setMatrixAt(sIdx, dummy.matrix);

        const shade = 0.82 + n * 0.32;
        colorTmp.setRGB(shade, shade * 0.98, shade * 0.95);
        sleeperInst.setColorAt(sIdx, colorTmp);
        sIdx++;

        for (const side of [-1, 1]) {
          dummy.position.set(laneX + side * CONFIG.RAIL_GAUGE_HALF, 0.01, z);
          dummy.rotation.set(0, 0, 0);
          dummy.scale.set(1, 1, 1);
          dummy.updateMatrix();
          plateInst.setMatrixAt(pIdx++, dummy.matrix);
        }
      }
    }
    group.add(sleeperInst);
    group.add(plateInst);

    // 4. Procedural Noise-Clustered InstancedMesh Grass, Ferns & Wildflowers Beside ALL Rail Lines!
    const grassTransforms = [];
    const grassTints = [];
    const flowerTransforms = [];
    const flowerTints = [];
    const fernTransforms = [];
    const rockTransforms = [];

    const flowerPalette = [
      0xfffcf2, // Woodland Daisy White
      0xffd426, // Golden Buttercup
      0xf25c46, // Wild Coral Poppy
      0x9e8cff, // Periwinkle Forget-Me-Not
      0xff9ec6, // Wild Briar Rose
    ];

    // Sample candidate coordinates beside BOTH inter-track corridors (x ≈ ±1.60) and outer banks (x ≈ ±4.45..±9.2)
    const strips = [
      { minX: -1.95, maxX: -1.25, maxScale: 0.72, densityBias: 0.08 }, // Between Left & Center lines!
      { minX: 1.25, maxX: 1.95, maxScale: 0.72, densityBias: 0.08 },   // Between Center & Right lines!
      { minX: -9.2, maxX: -4.42, maxScale: 1.35, densityBias: 0.25 },  // Left forest embankment beside outer line!
      { minX: 4.42, maxX: 9.2, maxScale: 1.35, densityBias: 0.25 },    // Right forest embankment beside outer line!
    ];

    for (const strip of strips) {
      const isOuter = Math.abs(strip.minX) > 4;
      const attempts = isOuter ? 120 : 48;

      for (let a = 0; a < attempts; a++) {
        const gx = THREE.MathUtils.lerp(strip.minX, strip.maxX, rand());
        const gz = (rand() - 0.5) * len;
        const density = fbm2((gx + seedOffset) * 0.45, (gz + seedOffset) * 0.45, 3);

        if (density + strip.densityBias > 0.44) {
          const gy = this.getTerrainHeightAt(gx, gz + seedOffset) - 0.02;
          const sc = (0.62 + density * 0.75) * Math.min(1.25, strip.maxScale);
          grassTransforms.push({ x: gx, y: gy, z: gz, rotY: rand() * Math.PI * 2, scale: sc });
          grassTints.push(0.8 + density * 0.38);

          // Cluster wildflowers inside lush Perlin-noise meadows right beside the lines
          if (density > 0.53 && rand() < (isOuter ? 0.46 : 0.42)) {
            const fx = gx + (rand() - 0.5) * 0.24;
            const fz = gz + (rand() - 0.5) * 0.24;
            const fy = this.getTerrainHeightAt(fx, fz + seedOffset) - 0.015;
            const patchNoise = fbm2(fx * 0.35 + 19, fz * 0.35, 2);
            const palIdx = Math.min(
              flowerPalette.length - 1,
              Math.floor(patchNoise * flowerPalette.length)
            );
            flowerTransforms.push({
              x: fx,
              y: fy,
              z: fz,
              rotY: rand() * Math.PI * 2,
              scale: (0.75 + rand() * 0.45) * Math.min(1.1, strip.maxScale + 0.22),
            });
            flowerTints.push(flowerPalette[palIdx]);
          }
        }
      }
    }

    // Outer embankment ferns & ridged-noise mossy boulders/cobbles
    for (const side of [-1, 1]) {
      for (let f = 0; f < 16; f++) {
        const fx = side * (4.7 + rand() * 3.8);
        const fz = (rand() - 0.5) * len;
        const fy = this.getTerrainHeightAt(fx, fz + seedOffset) - 0.02;
        fernTransforms.push({
          x: fx,
          y: fy,
          z: fz,
          rotY: rand() * Math.PI * 2,
          scale: 0.8 + rand() * 0.55,
        });
      }

      for (let rk = 0; rk < 12; rk++) {
        const rx = side * (4.65 + Math.pow(rand(), 1.2) * 4.2);
        const rz = (rand() - 0.5) * len;
        const ry = this.getTerrainHeightAt(rx, rz + seedOffset) + 0.12;
        rockTransforms.push({
          x: rx,
          y: ry,
          z: rz,
          rotX: (rand() - 0.5) * 0.35,
          rotY: rand() * Math.PI * 2,
          scaleX: 0.45 + rand() * 0.95,
          scaleY: 0.38 + rand() * 0.65,
          scaleZ: 0.45 + rand() * 0.9,
        });
      }
    }

    // Build Grass InstancedMesh
    const grassInst = new THREE.InstancedMesh(
      this.grassClumpProtoGeo,
      this.grassInstMat,
      grassTransforms.length
    );
    grassInst.receiveShadow = true;
    for (let i = 0; i < grassTransforms.length; i++) {
      const tr = grassTransforms[i];
      dummy.position.set(tr.x, tr.y, tr.z);
      dummy.rotation.set(0, tr.rotY, 0);
      dummy.scale.set(tr.scale, tr.scale, tr.scale);
      dummy.updateMatrix();
      grassInst.setMatrixAt(i, dummy.matrix);
      const gShade = grassTints[i];
      colorTmp.setRGB(gShade * 0.95, gShade, gShade * 0.88);
      grassInst.setColorAt(i, colorTmp);
    }
    group.add(grassInst);

    // Build Wildflower Stems & Tinted Petals InstancedMeshes
    if (flowerTransforms.length > 0) {
      const stemInst = new THREE.InstancedMesh(
        this.flowerStemProtoGeo,
        this.grassInstMat,
        flowerTransforms.length
      );
      const petalInst = new THREE.InstancedMesh(
        this.flowerPetalProtoGeo,
        this.flowerPetalInstMat,
        flowerTransforms.length
      );

      for (let i = 0; i < flowerTransforms.length; i++) {
        const tr = flowerTransforms[i];
        dummy.position.set(tr.x, tr.y, tr.z);
        dummy.rotation.set(0, tr.rotY, 0);
        dummy.scale.setScalar(tr.scale);
        dummy.updateMatrix();
        stemInst.setMatrixAt(i, dummy.matrix);
        petalInst.setMatrixAt(i, dummy.matrix);

        colorTmp.setHex(flowerTints[i]);
        petalInst.setColorAt(i, colorTmp);
      }
      group.add(stemInst);
      group.add(petalInst);
    }

    // Build Fern InstancedMesh
    const fernInst = new THREE.InstancedMesh(
      this.fernProtoGeo,
      this.grassInstMat,
      fernTransforms.length
    );
    fernInst.receiveShadow = true;
    for (let i = 0; i < fernTransforms.length; i++) {
      const tr = fernTransforms[i];
      dummy.position.set(tr.x, tr.y, tr.z);
      dummy.rotation.set(0, tr.rotY, 0);
      dummy.scale.setScalar(tr.scale);
      dummy.updateMatrix();
      fernInst.setMatrixAt(i, dummy.matrix);
    }
    group.add(fernInst);

    // Build Ridged-Noise Mossy Boulder InstancedMesh
    const boulderInst = new THREE.InstancedMesh(
      this.boulderProtoGeo,
      this.rockMat,
      rockTransforms.length
    );
    boulderInst.castShadow = true;
    boulderInst.receiveShadow = true;
    for (let i = 0; i < rockTransforms.length; i++) {
      const tr = rockTransforms[i];
      dummy.position.set(tr.x, tr.y, tr.z);
      dummy.rotation.set(tr.rotX, tr.rotY, 0);
      dummy.scale.set(tr.scaleX, tr.scaleY, tr.scaleZ);
      dummy.updateMatrix();
      boulderInst.setMatrixAt(i, dummy.matrix);
    }
    group.add(boulderInst);

    // 5. Monumental Ancient Fluted Forest Trees & Instanced Canopy Leaf Boughs
    const barkGeos = [];
    const boughTransforms = [];
    const treeZList = [-len * 0.32, len * 0.18];

    for (const side of [-1, 1]) {
      for (let t = 0; t < treeZList.length; t++) {
        const tz = treeZList[t] + (rand() - 0.5) * 2.0;
        const tx = side * (7.1 + rand() * 1.4);
        const ty = this.getTerrainHeightAt(tx, tz + seedOffset) - 0.2;
        const baseR = 0.95 + rand() * 0.32;

        const trunkPts = [
          new THREE.Vector3(tx, ty, tz),
          new THREE.Vector3(tx - side * 0.35, ty + 3.6, tz + (rand() - 0.5) * 0.4),
          new THREE.Vector3(tx - side * 0.95, ty + 7.4, tz + (rand() - 0.5) * 0.5),
          new THREE.Vector3(tx - side * 1.85, ty + 11.6, tz),
        ];
        barkGeos.push(buildOrganicBranchTube(trunkPts, baseR * 1.3, baseR * 0.46, 11, true));

        // Gnarled buttress roots reaching down the mossy embankment (outside x = ±5.1)
        for (let rt = 0; rt < 4; rt++) {
          const rAngle = -0.85 + rt * 0.56;
          const reachX = tx - side * (1.25 + Math.cos(rAngle) * 0.65);
          const reachZ = tz + Math.sin(rAngle) * 1.75;
          const reachY = this.getTerrainHeightAt(reachX, reachZ + seedOffset) - 0.1;

          barkGeos.push(
            buildOrganicBranchTube(
              [
                new THREE.Vector3(tx - side * 0.2, ty + 1.8, tz),
                new THREE.Vector3((tx + reachX) * 0.5, ty + 0.7, (tz + reachZ) * 0.5),
                new THREE.Vector3(reachX, reachY, reachZ),
              ],
              0.42,
              0.12,
              6,
              false
            )
          );
        }

        // High overarching canopy limbs spanning above the 4.4m-tall trains (y = 8.2m to 11.8m)
        const limbs = [
          { sy: 7.6, mid: [-side * 3.4, 9.6, -1.0], end: [-side * 6.8, 10.4, -1.8], r0: 0.46 },
          { sy: 9.0, mid: [-side * 3.0, 10.8, 1.3], end: [-side * 6.2, 11.4, 2.2], r0: 0.38 },
          { sy: 7.2, mid: [side * 1.2, 9.0, 0.8], end: [side * 3.0, 10.0, 1.5], r0: 0.36 },
        ];

        for (const limb of limbs) {
          const sx = tx - side * 0.85;
          const sy = ty + limb.sy;
          const pts = [
            new THREE.Vector3(sx, sy, tz),
            new THREE.Vector3(sx + limb.mid[0], limb.mid[1], tz + limb.mid[2]),
            new THREE.Vector3(sx + limb.end[0], limb.end[1], tz + limb.end[2]),
          ];
          barkGeos.push(buildOrganicBranchTube(pts, limb.r0, 0.1, 7, false));

          const curve = new THREE.CatmullRomCurve3(pts);
          for (let c = 1; c <= 7; c++) {
            const pt = curve.getPoint(c / 7);
            boughTransforms.push({
              x: pt.x + (rand() - 0.5) * 1.5,
              y: pt.y + (rand() - 0.5) * 0.9,
              z: pt.z + (rand() - 0.5) * 1.5,
              rotX: (rand() - 0.5) * 0.5,
              rotY: rand() * Math.PI * 2,
              rotZ: (rand() - 0.5) * 0.5,
              scale: 0.85 + rand() * 0.5,
            });
          }
        }
      }
    }

    const barkMesh = new THREE.Mesh(mergeNormalized(barkGeos, true), this.barkMat);
    barkMesh.castShadow = true;
    barkMesh.receiveShadow = true;
    group.add(barkMesh);

    const canopyInst = new THREE.InstancedMesh(
      this.canopyBoughProtoGeo,
      this.canopyLeafMat,
      boughTransforms.length
    );
    canopyInst.castShadow = true;
    for (let i = 0; i < boughTransforms.length; i++) {
      const tr = boughTransforms[i];
      dummy.position.set(tr.x, tr.y, tr.z);
      dummy.rotation.set(tr.rotX, tr.rotY, tr.rotZ);
      dummy.scale.setScalar(tr.scale);
      dummy.updateMatrix();
      canopyInst.setMatrixAt(i, dummy.matrix);

      const leafTint = 0.84 + rand() * 0.32;
      colorTmp.setRGB(leafTint, leafTint, leafTint * 0.92);
      canopyInst.setColorAt(i, colorTmp);
    }
    group.add(canopyInst);

    return group;
  }

  /**
   * Clones a procedural chunk while sharing all GPU BufferGeometries, Materials, and instance buffers.
   */
  cloneProceduralChunk(sourceGroup) {
    const cloneGroup = new THREE.Group();
    for (const child of sourceGroup.children) {
      if (child.isInstancedMesh) {
        const inst = new THREE.InstancedMesh(child.geometry, child.material, child.count);
        inst.instanceMatrix.copy(child.instanceMatrix);
        if (child.instanceColor) {
          inst.instanceColor = child.instanceColor.clone();
        }
        inst.castShadow = child.castShadow;
        inst.receiveShadow = child.receiveShadow;
        cloneGroup.add(inst);
      } else if (child.isMesh) {
        const m = new THREE.Mesh(child.geometry, child.material);
        m.castShadow = child.castShadow;
        m.receiveShadow = child.receiveShadow;
        cloneGroup.add(m);
      }
    }
    return cloneGroup;
  }

  /**
   * True GLSL Volumetric Light Shafts (`ShaderMaterial`) with animated 3D procedural noise mist,
   * view-angle Fresnel edge fade, and horizon atmospheric scattering glow.
   */
  setupVolumetricLighting() {
    this.volumetricMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: this.windUniform,
        uSunColor: { value: new THREE.Color(0xfff1be) },
      },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        varying vec3 vWorldPos;
        varying vec3 vWorldNormal;

        void main() {
          vUv = uv;
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldPos = wp.xyz;
          vWorldNormal = normalize(mat3(modelMatrix) * normal);
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform vec3 uSunColor;
        varying vec2 vUv;
        varying vec3 vWorldPos;
        varying vec3 vWorldNormal;

        // Compact 3D procedural value noise for swirling dust & mist inside sunbeams
        float hash31(vec3 p) {
          p = fract(p * 0.1031);
          p += dot(p, p.yzx + 33.33);
          return fract((p.x + p.y) * p.z);
        }

        float noise3(vec3 x) {
          vec3 i = floor(x);
          vec3 f = fract(x);
          f = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(mix(hash31(i), hash31(i + vec3(1,0,0)), f.x),
                mix(hash31(i + vec3(0,1,0)), hash31(i + vec3(1,1,0)), f.x), f.y),
            mix(mix(hash31(i + vec3(0,0,1)), hash31(i + vec3(1,0,1)), f.x),
                mix(hash31(i + vec3(0,1,1)), hash31(i + vec3(1,1,1)), f.x), f.y),
            f.z
          );
        }

        float fbmMist(vec3 p) {
          float v = 0.0;
          v += 0.55 * noise3(p);
          v += 0.30 * noise3(p * 2.1 + 4.7);
          v += 0.15 * noise3(p * 4.3 + 9.2);
          return v;
        }

        void main() {
          vec3 viewDir = normalize(cameraPosition - vWorldPos);
          // Fresnel fade eliminates hard cylinder/cone silhouette edges
          float fresnel = pow(abs(dot(normalize(vWorldNormal), viewDir)), 1.35);

          // Vertical beam attenuation (stronger up near canopy gap, softly diffusing near rails)
          float verticalFade = smoothstep(0.0, 0.25, vUv.y) * (0.35 + 0.65 * vUv.y);

          // Distance fade so shafts never pop or blind the camera up close
          float camDist = length(cameraPosition - vWorldPos);
          float distFade = smoothstep(4.0, 12.0, camDist) * (1.0 - smoothstep(62.0, 96.0, camDist));

          // Animated 3D volumetric mist density swirling through the sunbeam
          vec3 mistCoord = vWorldPos * 0.28 + vec3(uTime * 0.18, -uTime * 0.11, uTime * 0.09);
          float mist = 0.55 + 0.75 * fbmMist(mistCoord);

          float alpha = fresnel * verticalFade * distFade * mist * 0.16;
          gl_FragColor = vec4(uSunColor, alpha);
        }
      `,
    });

    // Open-ended 3D volumetric light cones slanting down through canopy openings
    const beamConeGeo = new THREE.CylinderGeometry(1.1, 3.4, 17, 16, 1, true);
    const beamSpots = [
      [-2.4, 6.8, -16],
      [1.8, 7.0, -34],
      [-0.9, 6.9, -54],
      [2.2, 7.1, -76],
    ];
    for (const [bx, by, bz] of beamSpots) {
      const cone = new THREE.Mesh(beamConeGeo, this.volumetricMat);
      cone.position.set(bx, by, bz);
      cone.rotation.z = -0.42;
      cone.rotation.x = 0.12;
      this.scene.add(cone);
    }

    // Horizon atmospheric Mie-scattering glow where the 3 tracks converge under the forest arch
    const scatterCanvas = document.createElement('canvas');
    scatterCanvas.width = 128;
    scatterCanvas.height = 128;
    const sCtx = scatterCanvas.getContext('2d');
    const sGrad = sCtx.createRadialGradient(64, 64, 4, 64, 64, 62);
    sGrad.addColorStop(0, 'rgba(255, 248, 212, 0.42)');
    sGrad.addColorStop(0.45, 'rgba(215, 235, 185, 0.18)');
    sGrad.addColorStop(1, 'rgba(160, 190, 140, 0.0)');
    sCtx.fillStyle = sGrad;
    sCtx.fillRect(0, 0, 128, 128);

    const horizonGlow = new THREE.Mesh(
      new THREE.PlaneGeometry(36, 22),
      new THREE.MeshBasicMaterial({
        map: new THREE.CanvasTexture(scatterCanvas),
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    horizonGlow.position.set(0, 5.2, -92);
    this.scene.add(horizonGlow);

    // Floating sunlit dust & pollen motes
    const moteCount = 65;
    const positions = new Float32Array(moteCount * 3);
    for (let i = 0; i < moteCount; i++) {
      positions[i * 3] = (Math.random() - 0.5) * 13;
      positions[i * 3 + 1] = 0.5 + Math.random() * 5.8;
      positions[i * 3 + 2] = -Math.random() * 56 + 4;
    }
    this.pollenGeo = new THREE.BufferGeometry();
    this.pollenGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));

    const pollenMat = new THREE.PointsMaterial({
      color: 0xfff5be,
      size: 0.11,
      transparent: true,
      opacity: 0.72,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.scene.add(new THREE.Points(this.pollenGeo, pollenMat));
  }

  setShadowsEnabled(enabled) {
    this.sunLight.castShadow = enabled;
  }

  setMobileShadowResolution(size) {
    if (this.sunLight.shadow.mapSize.width !== size) {
      this.sunLight.shadow.mapSize.set(size, size);
      if (this.sunLight.shadow.map) {
        this.sunLight.shadow.map.dispose();
        this.sunLight.shadow.map = null;
      }
    }
  }

  update(dt, speed) {
    this.windUniform.value += dt;

    const totalLength = this.segmentLength * this.segmentCount;
    const recycleZ = this.segmentLength * 1.45;
    const step = speed * dt;

    for (const chunk of this.segments) {
      chunk.position.z += step;
      if (chunk.position.z > recycleZ) {
        chunk.position.z -= totalLength;
      }
    }

    const arr = this.pollenGeo.attributes.position.array;
    for (let i = 0; i < arr.length; i += 3) {
      arr[i + 2] += step * 0.42;
      arr[i + 1] += Math.sin(arr[i + 2] * 0.35 + this.windUniform.value) * dt * 0.18;
      if (arr[i + 2] > 8) arr[i + 2] = -52;
    }
    this.pollenGeo.attributes.position.needsUpdate = true;
  }
}
