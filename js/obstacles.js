import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { CONFIG } from './config.js';
import { ridged3 } from './noise.js';

function mergeParts(geometries, useVertexColors = false) {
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
      // Bake subtle vertical undercarriage Ambient Occlusion by height Y
      const pos = nonIndexed.attributes.position;
      const cols = new Float32Array(count * 3);
      for (let i = 0; i < count; i++) {
        const y = pos.getY(i);
        const ao = THREE.MathUtils.clamp(0.46 + y * 0.34, 0.44, 1.0);
        cols[i * 3] = ao;
        cols[i * 3 + 1] = ao;
        cols[i * 3 + 2] = ao;
      }
      nonIndexed.setAttribute('color', new THREE.BufferAttribute(cols, 3));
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

/**
 * Manages pooled, realistically scaled standard-gauge railway obstacles & collectibles:
 * - 15.2m x 2.68m x 4.42m Heavy Steam Locomotive + 8-Wheel Coal Tender (with 1.48m spoked
 *   driving wheels, 13-bar cowcatcher, volumetric headlamp beam, rising steam puffs, and Contact AO)
 * - 15.8m x 2.74m x 4.16m Weathered Mossy Victorian Passenger Carriage (with 3D pilasters,
 *   clerestory skylight roof, end vestibules, 4-wheel bogies, and Contact AO)
 * - Standard-gauge Timber Track Barricades & Cast-Iron Signal Gantries
 * - Beveled PBR Golden Star Medallions & Horseshoe Magnet Power-Ups
 */
export class ObstacleManager {
  constructor(scene, textures) {
    this.scene = scene;
    this.textures = textures;

    this.activeObstacles = [];
    this.obstaclePools = {
      locomotive: [],
      carriage: [],
      low: [],
      high: [],
    };

    this.coinPool = [];
    this.activeCoins = [];

    this.magnetPool = [];
    this.activeMagnets = [];

    this.sparklePool = [];
    this.activeSparkles = [];

    this.distanceUntilNextWave = 0;
    this.elapsedTime = 0;

    this.setupPrototypesAndPools();
  }

  setupPrototypesAndPools() {
    const t = this.textures;

    this.mats = {
      locoIron: new THREE.MeshStandardMaterial({
        map: t.locoIron.map,
        normalMap: t.locoIron.normalMap,
        normalScale: new THREE.Vector2(1.3, 1.3),
        roughnessMap: t.locoIron.roughnessMap,
        aoMap: t.locoIron.aoMap,
        aoMapIntensity: 1.0,
        vertexColors: true,
        roughness: 0.56,
        metalness: 0.76,
      }),
      coalMat: new THREE.MeshStandardMaterial({
        color: 0x17191c,
        normalMap: t.ballast.normalMap,
        roughness: 0.82,
        metalness: 0.18,
      }),
      crimsonIron: new THREE.MeshStandardMaterial({
        color: 0x94291e,
        normalMap: t.railIron.normalMap,
        normalScale: new THREE.Vector2(0.85, 0.85),
        aoMap: t.railIron.aoMap,
        vertexColors: true,
        roughness: 0.52,
        metalness: 0.4,
      }),
      brass: new THREE.MeshStandardMaterial({
        color: 0xdca938,
        roughness: 0.22,
        metalness: 0.92,
      }),
      steelBright: new THREE.MeshStandardMaterial({
        color: 0xd8e0e6,
        roughness: 0.2,
        metalness: 0.94,
      }),
      headlampGlow: new THREE.MeshBasicMaterial({ color: 0xfff5c2 }),
      volumetricBeam: new THREE.MeshBasicMaterial({
        color: 0xfff0b5,
        transparent: true,
        opacity: 0.14,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
      steamPuff: new THREE.MeshBasicMaterial({
        map: t.steamPuff,
        transparent: true,
        opacity: 0.48,
        depthWrite: false,
      }),
      contactAO: new THREE.MeshBasicMaterial({
        map: t.contactAO,
        transparent: true,
        opacity: 0.9,
        depthWrite: false,
      }),
      coachBody: new THREE.MeshStandardMaterial({
        map: t.coach.map,
        normalMap: t.coach.normalMap,
        normalScale: new THREE.Vector2(1.15, 1.15),
        roughnessMap: t.coach.roughnessMap,
        aoMap: t.coach.aoMap,
        aoMapIntensity: 1.0,
        roughness: 0.68,
        metalness: 0.24,
      }),
      coachDarkIron: new THREE.MeshStandardMaterial({
        color: 0x242b26,
        normalMap: t.locoIron.normalMap,
        aoMap: t.locoIron.aoMap,
        vertexColors: true,
        roughness: 0.64,
        metalness: 0.58,
      }),
      foliageVine: new THREE.MeshStandardMaterial({
        map: t.foliageCard.map,
        normalMap: t.foliageCard.normalMap,
        roughness: 0.54,
        alphaTest: 0.4,
        side: THREE.DoubleSide,
      }),
      wood: new THREE.MeshStandardMaterial({
        map: t.wood.map,
        normalMap: t.wood.normalMap,
        roughnessMap: t.wood.roughnessMap,
        aoMap: t.wood.aoMap,
        vertexColors: true,
        roughness: 0.86,
        metalness: 0.05,
      }),
      creamPaint: new THREE.MeshStandardMaterial({
        color: 0xf0e6d2,
        normalMap: t.wood.normalMap,
        roughness: 0.64,
        metalness: 0.05,
      }),
      coinRim: new THREE.MeshStandardMaterial({
        color: 0xffc619,
        roughness: 0.16,
        metalness: 0.95,
      }),
      coinFace: new THREE.MeshStandardMaterial({
        map: t.coin.map,
        normalMap: t.coin.normalMap,
        normalScale: new THREE.Vector2(1.5, 1.5),
        roughnessMap: t.coin.roughnessMap,
        aoMap: t.coin.aoMap,
        roughness: 0.2,
        metalness: 0.92,
        emissive: 0x291700,
      }),
      magnetRed: new THREE.MeshStandardMaterial({
        color: 0xd93829,
        roughness: 0.32,
        metalness: 0.48,
      }),
      sparkle: new THREE.MeshBasicMaterial({ color: 0xfff6ad }),
    };

    this.prototypes = {
      locomotive: this.buildLocomotivePrototype(),
      carriage: this.buildCarriagePrototype(),
      low: this.buildLowBarrierPrototype(),
      high: this.buildHighArchPrototype(),
    };

    const poolCounts = { locomotive: 5, carriage: 6, low: 6, high: 6 };
    for (const [type, count] of Object.entries(poolCounts)) {
      for (let i = 0; i < count; i++) {
        this.obstaclePools[type].push(this.createObstacleInstance(type));
      }
    }

    const coinProto = this.buildCoinPrototype();
    for (let i = 0; i < 52; i++) {
      const mesh = coinProto.clone();
      mesh.visible = false;
      this.scene.add(mesh);
      this.coinPool.push({ mesh, x: 0, y: 0, z: 0, phase: 0 });
    }

    const magnetProto = this.buildMagnetPrototype();
    for (let i = 0; i < 3; i++) {
      const mesh = magnetProto.clone();
      mesh.visible = false;
      this.scene.add(mesh);
      this.magnetPool.push({ mesh, x: 0, y: 0, z: 0 });
    }

    const sparkGeo = new THREE.OctahedronGeometry(0.12, 0);
    for (let i = 0; i < 18; i++) {
      const mesh = new THREE.Mesh(sparkGeo, this.mats.sparkle);
      mesh.visible = false;
      this.scene.add(mesh);
      this.sparklePool.push({ mesh, vx: 0, vy: 0, vz: 0, life: 0 });
    }
  }

  buildCoinPrototype() {
    const group = new THREE.Group();
    const discGeo = new THREE.CylinderGeometry(0.42, 0.42, 0.095, 20);
    discGeo.rotateX(Math.PI / 2);
    group.add(
      new THREE.Mesh(discGeo, [this.mats.coinRim, this.mats.coinFace, this.mats.coinFace])
    );
    group.add(new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.048, 8, 20), this.mats.coinRim));
    return group;
  }

  /**
   * Builds a realistic 3D spoked driving wheel or rail wheel at (x, railTopY + radius, z).
   */
  addSpokedWheel(steelParts, crimsonParts, brassParts, x, z, radius, spokeCount = 10) {
    const cy = 0.315 + radius;

    // Bright steel flanged tread ring
    const tire = new THREE.CylinderGeometry(radius, radius, 0.13, 20, 1, true);
    tire.rotateZ(Math.PI / 2);
    tire.translate(x, cy, z);
    steelParts.push(tire);

    const flange = new THREE.CylinderGeometry(radius + 0.045, radius + 0.045, 0.035, 20);
    flange.rotateZ(Math.PI / 2);
    flange.translate(x - Math.sign(x) * 0.055, cy, z);
    steelParts.push(flange);

    // Outer crimson wheel rim + 3D radial spokes + counterweight crescent
    const rim = new THREE.TorusGeometry(radius - 0.06, 0.055, 6, 18);
    rim.rotateY(Math.PI / 2);
    rim.translate(x, cy, z);
    crimsonParts.push(rim);

    for (let s = 0; s < spokeCount; s++) {
      const a = (s / spokeCount) * Math.PI * 2;
      const spoke = new THREE.BoxGeometry(0.06, (radius - 0.12) * 1.9, 0.045);
      spoke.rotateX(a);
      spoke.translate(x, cy, z);
      crimsonParts.push(spoke);
    }

    const counterweight = new THREE.CylinderGeometry(
      radius - 0.08,
      radius - 0.08,
      0.08,
      10,
      1,
      false,
      0,
      1.2
    );
    counterweight.rotateZ(Math.PI / 2);
    counterweight.translate(x, cy, z);
    crimsonParts.push(counterweight);

    const hub = new THREE.CylinderGeometry(0.16, 0.16, 0.19, 12);
    hub.rotateZ(Math.PI / 2);
    hub.translate(x, cy, z);
    brassParts.push(hub);
  }

  /**
   * Realistic Full-Scale Standard-Gauge Steam Locomotive + 8-Wheel Coal Tender
   * (15.2m long x 2.68m wide x 4.42m tall — over 2.4x taller than our 1.68m explorer!).
   */
  buildLocomotivePrototype() {
    const ironParts = [];
    const crimsonParts = [];
    const brassParts = [];
    const steelParts = [];

    // 1. Heavy steel chassis frame, smokebox saddle & side running boards
    const mainFrame = new THREE.BoxGeometry(1.32, 0.56, 10.2);
    mainFrame.translate(0, 1.02, 1.25);
    ironParts.push(mainFrame);

    const saddle = new THREE.BoxGeometry(1.75, 0.68, 1.85);
    saddle.translate(0, 1.48, 5.05);
    ironParts.push(saddle);

    for (const side of [-1, 1]) {
      // Full-length steel running boards flanking the boiler
      const board = new THREE.BoxGeometry(0.42, 0.08, 7.6);
      board.translate(side * 1.12, 1.78, 2.35);
      ironParts.push(board);

      const trimEdge = new THREE.BoxGeometry(0.05, 0.1, 7.62);
      trimEdge.translate(side * 1.33, 1.78, 2.35);
      crimsonParts.push(trimEdge);

      // Brass boiler handrail
      const handrail = new THREE.CylinderGeometry(0.024, 0.024, 6.2, 6);
      handrail.rotateX(Math.PI / 2);
      handrail.translate(side * 1.02, 2.78, 2.7);
      brassParts.push(handrail);

      // Massive outside steam cylinders + valve chest + piston rods + connecting drive rods
      const steamCyl = new THREE.CylinderGeometry(0.35, 0.35, 1.38, 14);
      steamCyl.rotateX(Math.PI / 2);
      steamCyl.translate(side * 1.08, 0.94, 5.05);
      ironParts.push(steamCyl);

      const valveChest = new THREE.CylinderGeometry(0.19, 0.19, 1.26, 10);
      valveChest.rotateX(Math.PI / 2);
      valveChest.translate(side * 1.04, 1.36, 5.05);
      ironParts.push(valveChest);

      const cylCap = new THREE.CylinderGeometry(0.36, 0.36, 0.06, 14);
      cylCap.rotateX(Math.PI / 2);
      cylCap.translate(side * 1.08, 0.94, 5.75);
      brassParts.push(cylCap);

      const pistonRod = new THREE.CylinderGeometry(0.055, 0.055, 2.2, 8);
      pistonRod.rotateX(Math.PI / 2);
      pistonRod.translate(side * 1.06, 0.96, 3.4);
      steelParts.push(pistonRod);

      const sideRod = new THREE.BoxGeometry(0.06, 0.12, 3.8);
      sideRod.translate(side * 0.86, 0.98, 0.85);
      steelParts.push(sideRod);

      const mainRod = new THREE.BoxGeometry(0.06, 0.13, 3.4);
      mainRod.rotateX(-0.04);
      mainRod.translate(side * 0.96, 0.97, 2.55);
      steelParts.push(mainRod);

      // Diagonal smokebox brace struts down to front buffer beam
      const strut = new THREE.CylinderGeometry(0.045, 0.045, 1.65, 8);
      strut.rotateX(0.62);
      strut.translate(side * 0.72, 1.72, 5.85);
      ironParts.push(strut);
    }

    // 2. Monumental Riveted Boiler (diameter = 1.88m, center y = 2.46m -> top at y = 3.40m!)
    const boilerBarrel = new THREE.CylinderGeometry(0.94, 0.94, 5.5, 22);
    boilerBarrel.rotateX(Math.PI / 2);
    boilerBarrel.translate(0, 2.46, 1.55);
    ironParts.push(boilerBarrel);

    // Extended front smokebox (slightly wider riveted wrapper) + bulging hinged smokebox door
    const smokebox = new THREE.CylinderGeometry(0.97, 0.97, 1.95, 22);
    smokebox.rotateX(Math.PI / 2);
    smokebox.translate(0, 2.46, 5.22);
    ironParts.push(smokebox);

    const smokeDoor = new THREE.SphereGeometry(0.88, 18, 14);
    smokeDoor.scale(1, 1, 0.34);
    smokeDoor.translate(0, 2.46, 6.18);
    ironParts.push(smokeDoor);

    // Brass boiler bands, locking wheel, number plate, bell & safety valves
    for (const bz of [-0.6, 0.6, 1.8, 3.0, 4.22, 5.95]) {
      const r = bz > 4.2 ? 0.985 : 0.955;
      const band = new THREE.CylinderGeometry(r, r, 0.065, 22);
      band.rotateX(Math.PI / 2);
      band.translate(0, 2.46, bz);
      brassParts.push(band);
    }

    const doorWheel = new THREE.TorusGeometry(0.16, 0.028, 6, 12);
    doorWheel.translate(0, 2.46, 6.49);
    brassParts.push(doorWheel);

    const numPlate = new THREE.BoxGeometry(0.46, 0.2, 0.05);
    numPlate.translate(0, 2.1, 6.44);
     crimsonParts.push(numPlate);

    // Flared Victorian Crown Smokestack (top reaches y = 4.42m!)
    const stackBase = new THREE.CylinderGeometry(0.34, 0.42, 0.24, 16);
    stackBase.translate(0, 3.48, 5.25);
    ironParts.push(stackBase);

    const stackShaft = new THREE.CylinderGeometry(0.31, 0.23, 0.85, 16);
    stackShaft.translate(0, 3.92, 5.25);
    ironParts.push(stackShaft);

    const stackCrown = new THREE.CylinderGeometry(0.28, 0.39, 0.2, 16);
    stackCrown.translate(0, 4.35, 5.25);
    brassParts.push(stackCrown);

    // Large Steam Dome & Sand Dome + Brass Bell
    for (const [dz, dr, dh] of [
      [3.15, 0.4, 0.46],
      [1.25, 0.44, 0.52],
    ]) {
      const dBody = new THREE.CylinderGeometry(dr, dr * 1.1, dh, 16);
      dBody.translate(0, 3.48, dz);
      ironParts.push(dBody);

      const dTop = new THREE.SphereGeometry(dr, 16, 12);
      dTop.translate(0, 3.48 + dh * 0.5, dz);
      brassParts.push(dTop);
    }

    const bell = new THREE.ConeGeometry(0.18, 0.26, 12);
    bell.translate(0, 3.62, 4.18);
    brassParts.push(bell);

    // 3. Heavy Riveted Crimson Front Buffer Beam + Sprung Buffers + 13-Bar Forged Cowcatcher
    const frontBeam = new THREE.BoxGeometry(2.68, 0.44, 0.34);
    frontBeam.translate(0, 1.14, 6.32);
    crimsonParts.push(frontBeam);

    const pilotShoe = new THREE.BoxGeometry(2.42, 0.1, 0.18);
    pilotShoe.translate(0, 0.38, 7.22);
    crimsonParts.push(pilotShoe);

    const pilotNose = new THREE.CylinderGeometry(0.05, 0.05, 0.86, 8);
    pilotNose.rotateX(0.68);
    pilotNose.translate(0, 0.74, 7.02);
    ironParts.push(pilotNose);

    for (let s = -6; s <= 6; s++) {
      const ratio = Math.abs(s) / 6;
      const topX = s * 0.18;
      const botX = s * 0.195;
      const botZ = 7.52 - ratio * 0.58;
      const slat = new THREE.CylinderGeometry(0.032, 0.032, 0.96, 6);
      slat.rotateX(0.74);
      slat.translate((topX + botX) * 0.5, 0.73, (6.42 + botZ) * 0.5);
      ironParts.push(slat);
    }

    for (const side of [-1, 1]) {
      const bufHousing = new THREE.CylinderGeometry(0.1, 0.13, 0.36, 10);
      bufHousing.rotateX(Math.PI / 2);
      bufHousing.translate(side * 0.88, 1.14, 6.62);
      ironParts.push(bufHousing);

      const bufDisc = new THREE.CylinderGeometry(0.21, 0.21, 0.06, 14);
      bufDisc.rotateX(Math.PI / 2);
      bufDisc.translate(side * 0.88, 1.14, 6.82);
      steelParts.push(bufDisc);
    }

    // 4. Wheels: 4-Wheel Front Pilot Truck + 6 Huge 1.48m Spoked Driving Wheels!
    for (const side of [-1, 1]) {
      const rx = side * CONFIG.RAIL_GAUGE_HALF;
      // Front pilot bogie wheels (0.80m diameter)
      this.addSpokedWheel(steelParts, crimsonParts, brassParts, rx, 5.85, 0.4, 8);
      this.addSpokedWheel(steelParts, crimsonParts, brassParts, rx, 4.65, 0.4, 8);

      // Three pairs of monumental 1.48m-diameter spoked driving wheels
      this.addSpokedWheel(steelParts, crimsonParts, brassParts, rx, 2.65, 0.74, 10);
      this.addSpokedWheel(steelParts, crimsonParts, brassParts, rx, 0.95, 0.74, 10);
      this.addSpokedWheel(steelParts, crimsonParts, brassParts, rx, -0.75, 0.74, 10);

      // Four tender bogie wheels (0.88m diameter)
      this.addSpokedWheel(steelParts, crimsonParts, brassParts, rx, -4.65, 0.44, 8);
      this.addSpokedWheel(steelParts, crimsonParts, brassParts, rx, -5.75, 0.44, 8);
      this.addSpokedWheel(steelParts, crimsonParts, brassParts, rx, -6.85, 0.44, 8);
    }

    // 5. Full-Scale Engineer Cab (width = 2.68m, roof height = 4.12m!)
    const cabLower = new THREE.BoxGeometry(2.66, 1.42, 2.65);
    cabLower.translate(0, 1.88, -2.45);
    ironParts.push(cabLower);

    const cabBelt = new THREE.BoxGeometry(2.7, 0.14, 2.68);
    cabBelt.translate(0, 1.22, -2.45);
    crimsonParts.push(cabBelt);

    const cabFrontWall = new THREE.BoxGeometry(2.64, 1.28, 0.16);
    cabFrontWall.translate(0, 3.2, -1.2);
    ironParts.push(cabFrontWall);

    for (const side of [-1, 1]) {
      for (const pz of [-1.25, -2.45, -3.68]) {
        const pillar = new THREE.BoxGeometry(0.16, 1.28, 0.22);
        pillar.translate(side * 1.24, 3.2, pz);
        ironParts.push(pillar);
      }
      const grab = new THREE.CylinderGeometry(0.028, 0.028, 1.55, 6);
      grab.translate(side * 1.36, 2.1, -3.76);
      brassParts.push(grab);
    }

    const cabRoof = new THREE.CylinderGeometry(1.46, 1.46, 3.05, 16, 1, false, -1.12, 2.24);
    cabRoof.rotateX(Math.PI / 2);
    cabRoof.scale(1.0, 0.36, 1.0);
    cabRoof.translate(0, 3.64, -2.45);
    crimsonParts.push(cabRoof);

    // 6. Attached Riveted Coal Tender (z = -4.0 to -7.45, width = 2.56m, height = 3.22m)
    const tenderChassis = new THREE.BoxGeometry(2.42, 0.36, 3.55);
    tenderChassis.translate(0, 1.06, -5.75);
    ironParts.push(tenderChassis);

    const tenderTank = new THREE.BoxGeometry(2.54, 1.72, 3.4);
    tenderTank.translate(0, 2.1, -5.75);
    ironParts.push(tenderTank);

    const tenderFlare = new THREE.BoxGeometry(2.64, 0.24, 3.5);
    tenderFlare.translate(0, 3.06, -5.75);
    crimsonParts.push(tenderFlare);

    const rearBeam = new THREE.BoxGeometry(2.62, 0.36, 0.24);
    rearBeam.translate(0, 1.12, -7.52);
    crimsonParts.push(rearBeam);

    // Brass Headlamp Housing at top of smokebox
    const lampBox = new THREE.BoxGeometry(0.42, 0.46, 0.38);
    lampBox.translate(0, 3.52, 6.08);
    brassParts.push(lampBox);

    const lampHood = new THREE.CylinderGeometry(0.22, 0.22, 0.14, 14);
    lampHood.rotateX(Math.PI / 2);
    lampHood.translate(0, 3.52, 6.3);
    brassParts.push(lampHood);

    // Sculpted 3D Anthracite Coal Mound heaped inside the tender
    const coalGeo = new THREE.IcosahedronGeometry(1.15, 2);
    const cPos = coalGeo.attributes.position;
    for (let i = 0; i < cPos.count; i++) {
      const vx = cPos.getX(i);
      const vy = cPos.getY(i);
      const vz = cPos.getZ(i);
      const lump = 0.8 + ridged3(vx * 2.4, vy * 2.4, vz * 2.4, 2) * 0.36;
      cPos.setXYZ(i, vx * 0.96 * lump, Math.max(-0.2, vy * 0.48 * lump), vz * 1.25 * lump);
    }
    coalGeo.computeVertexNormals();
    coalGeo.translate(0, 3.05, -5.75);

    // Assemble Locomotive Group
    const group = new THREE.Group();

    // Under-Train Contact Ambient Occlusion ground shadow
    const aoPlane = new THREE.Mesh(new THREE.PlaneGeometry(3.35, 16.2), this.mats.contactAO);
    aoPlane.rotation.x = -Math.PI / 2;
    aoPlane.position.set(0, 0.155, -0.1);
    group.add(aoPlane);

    const ironMesh = new THREE.Mesh(mergeParts(ironParts, true), this.mats.locoIron);
    ironMesh.castShadow = true;
    ironMesh.receiveShadow = true;
    group.add(ironMesh);

    const crimsonMesh = new THREE.Mesh(mergeParts(crimsonParts, true), this.mats.crimsonIron);
    crimsonMesh.castShadow = true;
    group.add(crimsonMesh);

    const brassMesh = new THREE.Mesh(mergeParts(brassParts, false), this.mats.brass);
    group.add(brassMesh);

    const steelMesh = new THREE.Mesh(mergeParts(steelParts, false), this.mats.steelBright);
    group.add(steelMesh);

    const coalMesh = new THREE.Mesh(coalGeo, this.mats.coalMat);
    group.add(coalMesh);

    // Glowing headlamp glass + Volumetric Headlamp Light Cone cutting forward into the mist
    const lens = new THREE.Mesh(new THREE.CircleGeometry(0.18, 14), this.mats.headlampGlow);
    lens.position.set(0, 3.52, 6.375);
    group.add(lens);

    const beamConeGeo = new THREE.ConeGeometry(1.85, 8.8, 16, 1, true);
    beamConeGeo.rotateX(Math.PI / 2);
    beamConeGeo.translate(0, -0.45, 4.4);
    const beamCone = new THREE.Mesh(beamConeGeo, this.mats.volumetricBeam);
    beamCone.position.set(0, 3.52, 6.38);
    group.add(beamCone);

    // 3 Billowing Steam Puffs chugging above the smokestack
    const puffs = [];
    const puffGeo = new THREE.PlaneGeometry(1.35, 1.35);
    for (let p = 0; p < 3; p++) {
      const puff = new THREE.Mesh(puffGeo, this.mats.steamPuff);
      puff.position.set(0, 4.65 + p * 0.65, 5.25 - p * 0.45);
      puff.userData.phase = p / 3;
      group.add(puff);
      puffs.push(puff);
    }
    group.userData.steamPuffs = puffs;

    return {
      group,
      hitbox: { halfW: 1.24, minY: 0, maxY: 4.35, halfD: 7.35 },
    };
  }

  /**
   * Realistic Full-Scale Weathered Victorian Passenger Carriage
   * (15.8m long x 2.74m wide x 4.16m tall — 8 recessed windows, 3D pilasters, clerestory roof,
   * open end vestibules with steps & brass handrails, dual 4-wheel bogies, and Contact AO).
   */
  buildCarriagePrototype() {
    const darkIronParts = [];
    const brassParts = [];
    const steelParts = [];
    const vineParts = [];
    const woodTrimParts = [];

    // 1. Heavy steel underframe, queen-post truss equipment & dual 4-wheel passenger bogies
    const underframe = new THREE.BoxGeometry(2.52, 0.3, 15.1);
    underframe.translate(0, 1.12, 0);
    darkIronParts.push(underframe);

    const brakeTank = new THREE.CylinderGeometry(0.24, 0.24, 1.6, 10);
    brakeTank.rotateZ(Math.PI / 2);
    brakeTank.translate(0, 0.78, 0.8);
    darkIronParts.push(brakeTank);

    const batteryBox = new THREE.BoxGeometry(0.95, 0.42, 1.3);
    batteryBox.translate(0, 0.78, -1.1);
    darkIronParts.push(batteryBox);

    for (const bogieZ of [-4.85, 4.85]) {
      const bolster = new THREE.BoxGeometry(2.1, 0.24, 2.55);
      bolster.translate(0, 0.74, bogieZ);
      darkIronParts.push(bolster);

      for (const side of [-1, 1]) {
        const sideFrame = new THREE.BoxGeometry(0.14, 0.32, 2.68);
        sideFrame.translate(side * (CONFIG.RAIL_GAUGE_HALF + 0.14), 0.74, bogieZ);
        darkIronParts.push(sideFrame);

        for (const axleOff of [-0.88, 0.88]) {
          this.addSpokedWheel(
            steelParts,
            darkIronParts,
            brassParts,
            side * CONFIG.RAIL_GAUGE_HALF,
            bogieZ + axleOff,
            0.46,
            8
          );
        }
      }
    }

    // 2. Main Textured Passenger Cabin (2.72m wide, y = 1.27m to 3.45m, length = 13.6m)
    const cabinGeo = new THREE.BoxGeometry(2.72, 2.18, 13.6);
    cabinGeo.translate(0, 2.36, 0);

    // 3D Architectural Window Pilasters, Waist Belt-Rail & Eave Fascia for real 3D relief
    for (const side of [-1, 1]) {
      const beltRail = new THREE.BoxGeometry(0.06, 0.1, 13.66);
      beltRail.translate(side * 1.37, 2.1, 0);
      woodTrimParts.push(beltRail);

      const eaveRail = new THREE.BoxGeometry(0.08, 0.14, 13.7);
      eaveRail.translate(side * 1.37, 3.38, 0);
      darkIronParts.push(eaveRail);

      for (let w = 0; w <= 8; w++) {
        const pz = -6.72 + w * (13.44 / 8);
        const pilaster = new THREE.BoxGeometry(0.055, 1.3, 0.16);
        pilaster.translate(side * 1.37, 2.75, pz);
        woodTrimParts.push(pilaster);
      }
    }

    // 3. Recessed End Vestibules (z = ±6.8 to ±7.65), Boarding Steps, Brass Handrails & Buffers
    for (const endSide of [-1, 1]) {
      const vestWall = new THREE.BoxGeometry(2.1, 2.1, 0.85);
      vestWall.translate(0, 2.32, endSide * 7.18);
      darkIronParts.push(vestWall);

      const doorArch = new THREE.BoxGeometry(0.88, 1.82, 0.12);
      doorArch.translate(0, 2.18, endSide * 7.62);
      woodTrimParts.push(doorArch);

      const platform = new THREE.BoxGeometry(2.68, 0.12, 0.92);
      platform.translate(0, 1.2, endSide * 7.22);
      darkIronParts.push(platform);

      const endBeam = new THREE.BoxGeometry(2.74, 0.34, 0.22);
      endBeam.translate(0, 1.12, endSide * 7.66);
      darkIronParts.push(endBeam);

      for (const side of [-1, 1]) {
        // Two boarding step treads descending toward the track ballast
        for (let st = 0; st < 2; st++) {
          const step = new THREE.BoxGeometry(0.32, 0.05, 0.62);
          step.translate(side * 1.24, 0.92 - st * 0.26, endSide * 7.22);
          darkIronParts.push(step);
        }

        const handrail = new THREE.CylinderGeometry(0.024, 0.024, 1.48, 6);
        handrail.translate(side * 1.34, 1.88, endSide * 7.56);
        brassParts.push(handrail);

        const stanchion = new THREE.CylinderGeometry(0.032, 0.032, 2.18, 6);
        stanchion.translate(side * 1.26, 2.35, endSide * 7.58);
        darkIronParts.push(stanchion);

        const bufShank = new THREE.CylinderGeometry(0.09, 0.12, 0.32, 10);
        bufShank.rotateX(Math.PI / 2);
        bufShank.translate(side * 0.88, 1.12, endSide * 7.88);
        darkIronParts.push(bufShank);

        const bufPad = new THREE.CylinderGeometry(0.19, 0.19, 0.055, 12);
        bufPad.rotateX(Math.PI / 2);
        bufPad.translate(side * 0.88, 1.12, endSide * 8.06);
        steelParts.push(bufPad);
      }
    }

    // 4. Two-Tier Clerestory Skylight Roof (reaches y = 4.16m!) + Torpedo Ventilators
    const mainRoof = new THREE.CylinderGeometry(1.44, 1.44, 15.45, 16);
    mainRoof.rotateX(Math.PI / 2);
    mainRoof.scale(1.0, 0.28, 1.0);
    mainRoof.translate(0, 3.46, 0);
    darkIronParts.push(mainRoof);

    const monitorDeck = new THREE.BoxGeometry(1.42, 0.3, 13.2);
    monitorDeck.translate(0, 3.84, 0);
    woodTrimParts.push(monitorDeck);

    const monitorCap = new THREE.CylinderGeometry(0.76, 0.76, 13.5, 12);
    monitorCap.rotateX(Math.PI / 2);
    monitorCap.scale(1.0, 0.24, 1.0);
    monitorCap.translate(0, 4.0, 0);
    darkIronParts.push(monitorCap);

    for (const vz of [-4.8, -2.9, -1.0, 1.0, 2.9, 4.8]) {
      const vent = new THREE.CylinderGeometry(0.11, 0.08, 0.18, 8);
      vent.translate(0, 4.18, vz);
      darkIronParts.push(vent);
    }

    // 5. Overgrown Woodland Moss & Trailing Ivy Boughs Clinging to the Roof Eaves
    const vinePlacements = [
      [-1.25, 3.48, 3.6, -0.52],
      [1.26, 3.48, -2.4, 0.52],
      [1.18, 3.65, 4.9, 0.38],
      [-1.15, 3.62, -5.1, -0.42],
      [0.95, 3.92, 0.8, 0.25],
    ];
    for (const [vx, vy, vz, tilt] of vinePlacements) {
      const vine = new THREE.PlaneGeometry(2.1, 1.75);
      vine.rotateX(-Math.PI * 0.3);
      vine.rotateZ(tilt);
      vine.translate(vx, vy, vz);
      vineParts.push(vine);
    }

    const group = new THREE.Group();

    const aoPlane = new THREE.Mesh(new THREE.PlaneGeometry(3.4, 16.8), this.mats.contactAO);
    aoPlane.rotation.x = -Math.PI / 2;
    aoPlane.position.set(0, 0.155, 0);
    group.add(aoPlane);

    const cabinMesh = new THREE.Mesh(cabinGeo, this.mats.coachBody);
    cabinMesh.castShadow = true;
    cabinMesh.receiveShadow = true;
    group.add(cabinMesh);

    const ironMesh = new THREE.Mesh(mergeParts(darkIronParts, true), this.mats.coachDarkIron);
    ironMesh.castShadow = true;
    group.add(ironMesh);

    const woodMesh = new THREE.Mesh(mergeParts(woodTrimParts, true), this.mats.wood);
    group.add(woodMesh);

    const brassMesh = new THREE.Mesh(mergeParts(brassParts, false), this.mats.brass);
    group.add(brassMesh);

    const steelMesh = new THREE.Mesh(mergeParts(steelParts, false), this.mats.steelBright);
    group.add(steelMesh);

    const vineMesh = new THREE.Mesh(mergeParts(vineParts, false), this.mats.foliageVine);
    group.add(vineMesh);

    return {
      group,
      hitbox: { halfW: 1.26, minY: 0, maxY: 4.16, halfD: 7.75 },
    };
  }

  /**
   * Standard-Gauge Timber & Iron Railway Maintenance Barricade (Jump over!).
   */
  buildLowBarrierPrototype() {
    const woodParts = [];
    const redParts = [];
    const creamParts = [];
    const ironParts = [];

    for (const side of [-1, 1]) {
      const foot = new THREE.BoxGeometry(0.24, 0.12, 0.96);
      foot.translate(side * 0.96, 0.2, 0);
      woodParts.push(foot);

      const legA = new THREE.BoxGeometry(0.15, 0.96, 0.15);
      legA.rotateX(0.3);
      legA.translate(side * 0.96, 0.58, -0.16);
      woodParts.push(legA);

      const legB = new THREE.BoxGeometry(0.15, 0.96, 0.15);
      legB.rotateX(-0.3);
      legB.translate(side * 0.96, 0.58, 0.16);
      woodParts.push(legB);

      const strap = new THREE.BoxGeometry(0.19, 0.16, 0.28);
      strap.translate(side * 0.96, 0.92, 0);
      ironParts.push(strap);
    }

    const lowerTie = new THREE.BoxGeometry(2.42, 0.16, 0.16);
    lowerTie.translate(0, 0.48, 0);
    woodParts.push(lowerTie);

    for (let i = -3; i <= 3; i++) {
      const seg = new THREE.BoxGeometry(0.36, 0.26, 0.17);
      seg.translate(i * 0.36, 0.9, 0);
      if (Math.abs(i) % 2 === 0) redParts.push(seg);
      else creamParts.push(seg);
    }

    const group = new THREE.Group();

    const aoPlane = new THREE.Mesh(new THREE.PlaneGeometry(2.8, 1.4), this.mats.contactAO);
    aoPlane.rotation.x = -Math.PI / 2;
    aoPlane.position.set(0, 0.155, 0);
    group.add(aoPlane);

    const woodMesh = new THREE.Mesh(mergeParts(woodParts, true), this.mats.wood);
    woodMesh.castShadow = true;
    group.add(woodMesh);

    const redMesh = new THREE.Mesh(mergeParts(redParts, true), this.mats.crimsonIron);
    redMesh.castShadow = true;
    group.add(redMesh);

    const creamMesh = new THREE.Mesh(mergeParts(creamParts, false), this.mats.creamPaint);
    creamMesh.castShadow = true;
    group.add(creamMesh);

    group.add(new THREE.Mesh(mergeParts(ironParts, true), this.mats.locoIron));

    const lantern = new THREE.Mesh(
      new THREE.CylinderGeometry(0.08, 0.1, 0.18, 10),
      this.mats.brass
    );
    lantern.position.set(0, 1.12, 0);
    group.add(lantern);

    const glow = new THREE.Mesh(new THREE.SphereGeometry(0.065, 8, 6), this.mats.headlampGlow);
    glow.position.set(0, 1.14, 0);
    group.add(glow);

    return {
      group,
      hitbox: { halfW: 1.08, minY: 0, maxY: 0.98, halfD: 0.3 },
    };
  }

  /**
   * Standard-Gauge Cast-Iron Victorian Railway Signal Bridge with Hanging Vines (Slide under!).
   */
  buildHighArchPrototype() {
    const ironParts = [];
    const woodParts = [];
    const redParts = [];
    const vineParts = [];

    for (const side of [-1, 1]) {
      const plinth = new THREE.BoxGeometry(0.36, 0.38, 0.38);
      plinth.translate(side * 1.34, 0.28, 0);
      ironParts.push(plinth);

      const stanchion = new THREE.CylinderGeometry(0.11, 0.14, 3.1, 10);
      stanchion.translate(side * 1.34, 1.92, 0);
      ironParts.push(stanchion);

      const brace = new THREE.BoxGeometry(0.55, 0.1, 0.14);
      brace.rotateZ(side * 0.65);
      brace.translate(side * 1.08, 1.52, 0);
      ironParts.push(brace);
    }

    const lowerDeck = new THREE.BoxGeometry(2.92, 0.26, 0.44);
    lowerDeck.translate(0, 1.54, 0);
    ironParts.push(lowerDeck);

    const upperDeck = new THREE.BoxGeometry(2.86, 0.22, 0.36);
    upperDeck.translate(0, 2.76, 0);
    ironParts.push(upperDeck);

    for (let k = -3; k <= 3; k++) {
      const lattice = new THREE.BoxGeometry(0.08, 1.12, 0.22);
      lattice.rotateZ(k % 2 === 0 ? 0.36 : -0.36);
      lattice.translate(k * 0.38, 2.15, 0);
      woodParts.push(lattice);
    }

    const semaphore = new THREE.BoxGeometry(2.2, 0.24, 0.48);
    semaphore.translate(0, 1.34, 0);
    redParts.push(semaphore);

    for (const vx of [-0.88, 0.0, 0.92]) {
      const vine = new THREE.PlaneGeometry(1.35, 1.25);
      vine.rotateY(vx * 0.35);
      vine.translate(vx, 2.28, 0.24);
      vineParts.push(vine);
    }

    const group = new THREE.Group();
    const ironMesh = new THREE.Mesh(mergeParts(ironParts, true), this.mats.locoIron);
    ironMesh.castShadow = true;
    group.add(ironMesh);

    group.add(new THREE.Mesh(mergeParts(woodParts, true), this.mats.wood));
    group.add(new THREE.Mesh(mergeParts(redParts, true), this.mats.crimsonIron));
    group.add(new THREE.Mesh(mergeParts(vineParts, false), this.mats.foliageVine));

    const signalLamp = new THREE.Mesh(
      new THREE.CircleGeometry(0.14, 12),
      this.mats.headlampGlow
    );
    signalLamp.position.set(0, 2.15, 0.24);
    group.add(signalLamp);

    return {
      group,
      // 1.20m clearance underneath lets a sliding runner (0.82m tall) glide cleanly beneath
      hitbox: { halfW: 1.14, minY: 1.2, maxY: 3.1, halfD: 0.32 },
    };
  }

  buildMagnetPrototype() {
    const group = new THREE.Group();
    const arch = new THREE.Mesh(
      new THREE.TorusGeometry(0.32, 0.105, 10, 18, Math.PI),
      this.mats.magnetRed
    );
    arch.position.y = 0.14;
    group.add(arch);

    for (const side of [-1, 1]) {
      const leg = new THREE.Mesh(
        new THREE.CylinderGeometry(0.105, 0.105, 0.24, 10),
        this.mats.magnetRed
      );
      leg.position.set(side * 0.32, 0.02, 0);
      group.add(leg);

      const tip = new THREE.Mesh(
        new THREE.CylinderGeometry(0.11, 0.11, 0.13, 10),
        this.mats.steelBright
      );
      tip.position.set(side * 0.32, -0.16, 0);
      group.add(tip);
    }
    return group;
  }

  createObstacleInstance(type) {
    const proto = this.prototypes[type];
    const mesh = proto.group.clone(true);

    // Re-link steam puff references when cloning a locomotive
    if (type === 'locomotive') {
      const puffs = [];
      mesh.traverse((child) => {
        if (child.isMesh && child.material === this.mats.steamPuff) {
          puffs.push(child);
        }
      });
      mesh.userData.steamPuffs = puffs;
    }

    mesh.visible = false;
    this.scene.add(mesh);
    return {
      type,
      laneIndex: 1,
      x: 0,
      z: 0,
      mesh,
      hitbox: proto.hitbox,
    };
  }

  acquireObstacle(type, laneIndex, zPos) {
    let item = this.obstaclePools[type].pop();
    if (!item) item = this.createObstacleInstance(type);

    item.laneIndex = laneIndex;
    item.x = CONFIG.LANES[laneIndex];
    item.z = zPos;
    item.whistlePlayed = zPos > -42; // Don't blast whistle immediately for pre-seeded start-screen train
    item.mesh.position.set(item.x, 0, zPos);
    item.mesh.visible = true;
    this.activeObstacles.push(item);
    return item;
  }

  releaseObstacle(index) {
    const item = this.activeObstacles[index];
    item.mesh.visible = false;
    this.obstaclePools[item.type].push(item);
    this.activeObstacles.splice(index, 1);
  }

  spawnCoin(x, y, z) {
    const coin = this.coinPool.pop();
    if (!coin) return;

    coin.x = x;
    coin.y = y;
    coin.z = z;
    coin.phase = z * 0.24 + x * 0.4;
    coin.mesh.position.set(x, y, z);
    coin.mesh.rotation.set(0, 0, 0);
    coin.mesh.visible = true;
    this.activeCoins.push(coin);
  }

  spawnCoinTrail(laneIndex, startZ, count = 5, mode = 'flat', targetLaneIndex = laneIndex) {
    const startX = CONFIG.LANES[laneIndex];
    const endX = CONFIG.LANES[targetLaneIndex];
    const spacing = 2.35;

    for (let i = 0; i < count; i++) {
      const t = count > 1 ? i / (count - 1) : 0;
      const smoothT = t * t * (3 - 2 * t);
      const x = THREE.MathUtils.lerp(startX, endX, smoothT);
      const z = startZ + (i - (count - 1) / 2) * spacing;

      let y = 0.92;
      if (mode === 'arc') {
        y = 0.92 + Math.sin(t * Math.PI) * 1.45;
      } else if (mode === 'slide') {
        y = 0.56;
      }
      this.spawnCoin(x, y, z);
    }
  }

  spawnMagnet(laneIndex, zPos) {
    const mag = this.magnetPool.pop();
    if (!mag) return;

    mag.x = CONFIG.LANES[laneIndex];
    mag.y = 1.18;
    mag.z = zPos;
    mag.mesh.position.set(mag.x, mag.y, mag.z);
    mag.mesh.visible = true;
    this.activeMagnets.push(mag);
  }

  emitCoinSparkles(x, y, z) {
    for (let i = 0; i < 4; i++) {
      const sp = this.sparklePool.pop();
      if (!sp) break;
      const angle = (i / 4) * Math.PI * 2 + Math.random() * 0.6;
      sp.vx = Math.cos(angle) * 2.8;
      sp.vy = 2.0 + Math.random() * 2.2;
      sp.vz = Math.sin(angle) * 2.2;
      sp.life = 0.28;
      sp.mesh.position.set(x, y, z);
      sp.mesh.scale.setScalar(1);
      sp.mesh.visible = true;
      this.activeSparkles.push(sp);
    }
  }

  reset(seedOpeningTrack = true) {
    while (this.activeObstacles.length > 0) {
      this.releaseObstacle(this.activeObstacles.length - 1);
    }
    while (this.activeCoins.length > 0) {
      const c = this.activeCoins.pop();
      c.mesh.visible = false;
      this.coinPool.push(c);
    }
    while (this.activeMagnets.length > 0) {
      const m = this.activeMagnets.pop();
      m.mesh.visible = false;
      this.magnetPool.push(m);
    }
    while (this.activeSparkles.length > 0) {
      const s = this.activeSparkles.pop();
      s.mesh.visible = false;
      this.sparklePool.push(s);
    }

    this.distanceUntilNextWave = 28;

    if (seedOpeningTrack) {
      // Iconic opening vista: full-scale 15m Steam Locomotive on Left track,
      // 15.8m Mossy Passenger Carriage on Right track, and twin S-curve coin trails!
      this.spawnCoinTrail(0, -14, 4, 'flat', 1);
      this.spawnCoinTrail(2, -14, 4, 'flat', 1);
      this.acquireObstacle('locomotive', 0, -34);
      this.acquireObstacle('carriage', 2, -31);
      this.spawnCoinTrail(1, -34, 6, 'flat', 1);

      this.acquireObstacle('low', 1, -68);
      this.spawnCoinTrail(1, -68, 5, 'arc', 1);
    }
  }

  spawnWave(currentSpeed, magnetActive) {
    const lanes = [0, 1, 2];
    for (let i = lanes.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [lanes[i], lanes[j]] = [lanes[j], lanes[i]];
    }

    const roll = Math.random();
    const obstacleCount = roll < 0.34 ? 1 : roll < 0.86 ? 2 : 3;
    const zPos = CONFIG.SPAWN_Z;
    let hasLongTrain = false;

    const types = ['locomotive', 'carriage', 'low', 'high'];

    for (let i = 0; i < obstacleCount; i++) {
      const lane = lanes[i];
      let type = types[Math.floor(Math.random() * types.length)];

      if (obstacleCount === 3 && i === 0) {
        type = Math.random() < 0.5 ? 'low' : 'high';
      }

      this.acquireObstacle(type, lane, zPos + (i === 1 ? -3.5 : 0));

      if (type === 'locomotive' || type === 'carriage') {
        hasLongTrain = true;
      }

      if (i === 0 && type === 'low') {
        this.spawnCoinTrail(lane, zPos, 5, 'arc', lane);
      } else if (i === 0 && type === 'high') {
        this.spawnCoinTrail(lane, zPos, 5, 'slide', lane);
      }
    }

    if (obstacleCount < 3) {
      const openLane = lanes[obstacleCount];
      const nextOpenLane = obstacleCount === 1 ? lanes[2] : openLane;

      if (!magnetActive && Math.random() < 0.14) {
        this.spawnMagnet(openLane, zPos + 6);
      } else {
        this.spawnCoinTrail(openLane, zPos, 6, 'flat', nextOpenLane);
      }
    }

    // Generous spacing accounts for 15.8m full-size train lengths so lane switches are always comfortable
    const baseGap = hasLongTrain ? 28 : 16;
    this.distanceUntilNextWave = baseGap + currentSpeed * 0.58 + Math.random() * 5;
  }

  update(dt, speed, player, magnetActive) {
    this.elapsedTime += dt;
    const step = speed * dt;
    this.distanceUntilNextWave -= step;

    if (this.distanceUntilNextWave <= 0) {
      this.spawnWave(speed, magnetActive);
    }

    let locomotiveWhistle = false;

    for (let i = this.activeObstacles.length - 1; i >= 0; i--) {
      const obs = this.activeObstacles[i];
      obs.z += step;
      obs.mesh.position.z = obs.z;

      if (obs.type === 'locomotive' && !obs.whistlePlayed && obs.z > -48 && obs.z < -20) {
        obs.whistlePlayed = true;
        locomotiveWhistle = true;
      }

      // Animate billowing steam puffs above active steam locomotives
      if (obs.type === 'locomotive' && obs.mesh.userData.steamPuffs) {
        const puffs = obs.mesh.userData.steamPuffs;
        for (let p = 0; p < puffs.length; p++) {
          const puff = puffs[p];
          const cycle = (this.elapsedTime * 0.85 + p / puffs.length) % 1.0;
          puff.position.y = 4.48 + cycle * 1.85;
          puff.position.z = 5.25 - cycle * 1.4;
          puff.position.x = Math.sin(this.elapsedTime * 2.2 + p * 2.0) * 0.22 * cycle;
          puff.scale.setScalar(0.65 + cycle * 1.35);
        }
      }

      if (obs.z > CONFIG.DESPAWN_Z) {
        this.releaseObstacle(i);
      }
    }

    let coinsCollected = 0;
    const targetY = player.y + (player.isSliding ? 0.52 : 1.02);

    for (let i = this.activeCoins.length - 1; i >= 0; i--) {
      const coin = this.activeCoins[i];
      coin.z += step;

      if (magnetActive) {
        const dx = player.x - coin.x;
        const dy = targetY - coin.y;
        const dz = -coin.z;
        const distSq = dx * dx + dy * dy + dz * dz;
        if (distSq < CONFIG.MAGNET_PULL_RADIUS * CONFIG.MAGNET_PULL_RADIUS && coin.z < 3.5) {
          const pull = Math.min(1, 13.5 * dt);
          coin.x += dx * pull;
          coin.y += dy * pull;
          coin.z += dz * pull * 0.65;
        }
      }

      coin.mesh.position.set(
        coin.x,
        coin.y + Math.sin(this.elapsedTime * 4 + coin.phase) * 0.05,
        coin.z
      );
      coin.mesh.rotation.y = Math.sin(this.elapsedTime * 3.2 + coin.phase) * 0.52;

      if (
        Math.abs(coin.z) < 0.95 &&
        Math.abs(coin.x - player.x) < 0.85 &&
        Math.abs(coin.y - targetY) < 1.05
      ) {
        coinsCollected += 1;
        this.emitCoinSparkles(coin.x, coin.y, coin.z);
        coin.mesh.visible = false;
        this.coinPool.push(coin);
        this.activeCoins.splice(i, 1);
        continue;
      }

      if (coin.z > CONFIG.DESPAWN_Z) {
        coin.mesh.visible = false;
        this.coinPool.push(coin);
        this.activeCoins.splice(i, 1);
      }
    }

    let magnetCollected = false;
    for (let i = this.activeMagnets.length - 1; i >= 0; i--) {
      const mag = this.activeMagnets[i];
      mag.z += step;
      mag.mesh.position.set(mag.x, mag.y + Math.sin(this.elapsedTime * 4.5) * 0.1, mag.z);
      mag.mesh.rotation.y += dt * 2.8;

      if (
        Math.abs(mag.z) < 0.95 &&
        Math.abs(mag.x - player.x) < 0.9 &&
        Math.abs(mag.y - targetY) < 1.15
      ) {
        magnetCollected = true;
        this.emitCoinSparkles(mag.x, mag.y, mag.z);
        mag.mesh.visible = false;
        this.magnetPool.push(mag);
        this.activeMagnets.splice(i, 1);
        continue;
      }

      if (mag.z > CONFIG.DESPAWN_Z) {
        mag.mesh.visible = false;
        this.magnetPool.push(mag);
        this.activeMagnets.splice(i, 1);
      }
    }

    for (let i = this.activeSparkles.length - 1; i >= 0; i--) {
      const sp = this.activeSparkles[i];
      sp.life -= dt;
      if (sp.life <= 0) {
        sp.mesh.visible = false;
        this.sparklePool.push(sp);
        this.activeSparkles.splice(i, 1);
        continue;
      }
      sp.mesh.position.x += sp.vx * dt;
      sp.mesh.position.y += sp.vy * dt;
      sp.mesh.position.z += (sp.vz + speed * 0.4) * dt;
      sp.mesh.scale.setScalar(sp.life / 0.28);
    }

    return { coinsCollected, magnetCollected, locomotiveWhistle };
  }

  /**
   * Checks collision and distinguishes a lane-change side-scrape against a passing train
   * ('side_stumble') from getting blocked/stuck head-on ('stuck').
   */
  checkCollision(playerBox) {
    for (const obs of this.activeObstacles) {
      if (Math.abs(obs.z) > obs.hitbox.halfD + 0.6) continue;

      const minX = obs.x - obs.hitbox.halfW;
      const maxX = obs.x + obs.hitbox.halfW;
      const minY = obs.hitbox.minY;
      const maxY = obs.hitbox.maxY;
      const minZ = obs.z - obs.hitbox.halfD;
      const maxZ = obs.z + obs.hitbox.halfD;

      if (
        playerBox.minX <= maxX &&
        playerBox.maxX >= minX &&
        playerBox.minY <= maxY &&
        playerBox.maxY >= minY &&
        playerBox.minZ <= maxZ &&
        playerBox.maxZ >= minZ
      ) {
        const isLongTrain = obs.type === 'locomotive' || obs.type === 'carriage';
        // If the front buffer beam (maxZ) is already well past the player, they swiped into the train's side
        const kind = isLongTrain && maxZ > 1.35 ? 'side_stumble' : 'stuck';
        return { obstacle: obs, kind };
      }
    }
    return null;
  }
}
