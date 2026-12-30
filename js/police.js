import * as THREE from 'three';

/**
 * Chasing Railway Police Constable:
 * - Sprints closely behind the main character at the start of every run and whenever
 *   the player stumbles / scrapes a train side.
 * - Eases back just behind the camera when the player runs cleanly for several seconds.
 * - When the main character gets stuck on any obstacle (or stumbles twice while the
 *   officer is right on his heels), rushes forward and grabs/apprehends him!
 */
export class PoliceChaser {
  constructor(scene, textures) {
    this.scene = scene;
    this.textures = textures;

    this.group = new THREE.Group();
    this.scene.add(this.group);

    this.visualGroup = new THREE.Group();
    this.group.add(this.visualGroup);

    // Contact AO ground shadow under the officer's boots
    const shadowGeo = new THREE.PlaneGeometry(1.15, 1.15);
    shadowGeo.rotateX(-Math.PI / 2);
    const shadowMat = new THREE.MeshBasicMaterial({
      map: textures ? textures.contactAO : null,
      color: 0xffffff,
      transparent: true,
      opacity: 0.74,
      depthWrite: false,
    });
    this.shadowDisc = new THREE.Mesh(shadowGeo, shadowMat);
    this.shadowDisc.position.y = 0.148;
    this.group.add(this.shadowDisc);

    this.rig = this.buildPoliceCharacter();
    this.visualGroup.add(this.rig.root);

    this.x = 0;
    this.y = 0;
    this.z = 2.4;
    this.hotPursuitTimer = 0;
    this.isCapturing = false;
    this.hasGrabbed = false;
    this.runCycle = 0.9;
    this.captureElapsed = 0;

    this.reset(false);
  }

  /**
   * Builds an original sculpted PBR Railway Police Officer (midnight-navy buttoned tunic,
   * brass epaulettes & badge, peaked officer cap, duty belt with truncheon baton, boots).
   */
  buildPoliceCharacter() {
    const root = new THREE.Group();
    const woodNormal = this.textures ? this.textures.wood.normalMap : null;

    const navyMat = new THREE.MeshStandardMaterial({
      color: 0x132038,
      normalMap: woodNormal,
      normalScale: new THREE.Vector2(0.22, 0.22),
      roughness: 0.76,
      metalness: 0.08,
    });
    const trouserMat = new THREE.MeshStandardMaterial({
      color: 0x101a2e,
      roughness: 0.8,
      metalness: 0.05,
    });
    const leatherMat = new THREE.MeshStandardMaterial({
      color: 0x161618,
      roughness: 0.3,
      metalness: 0.18,
    });
    const brassMat = new THREE.MeshStandardMaterial({
      color: 0xe6b842,
      roughness: 0.22,
      metalness: 0.92,
    });
    const silverMat = new THREE.MeshStandardMaterial({
      color: 0xd8e2ec,
      roughness: 0.25,
      metalness: 0.88,
    });
    const skinMat = new THREE.MeshStandardMaterial({
      color: 0xd8aa88,
      roughness: 0.62,
    });
    const batonWoodMat = new THREE.MeshStandardMaterial({
      color: 0x422614,
      roughness: 0.48,
    });

    const torsoPivot = new THREE.Group();
    torsoPivot.position.y = 0.94;
    root.add(torsoPivot);

    // Broad-shouldered constable tunic coat
    const chest = new THREE.Mesh(new THREE.CapsuleGeometry(0.2, 0.32, 8, 14), navyMat);
    chest.scale.set(1.28, 1.0, 0.82);
    chest.position.y = 0.24;
    chest.castShadow = true;
    torsoPivot.add(chest);

    const coatSkirt = new THREE.Mesh(new THREE.CylinderGeometry(0.21, 0.245, 0.22, 14), navyMat);
    coatSkirt.scale.set(1.12, 1.0, 0.82);
    coatSkirt.position.y = 0.01;
    coatSkirt.castShadow = true;
    torsoPivot.add(coatSkirt);

    // Duty belt, brass buckle & rear coat-tail brass buttons
    const belt = new THREE.Mesh(new THREE.CylinderGeometry(0.218, 0.218, 0.065, 14), leatherMat);
    belt.scale.set(1.14, 1.0, 0.84);
    belt.position.y = 0.09;
    torsoPivot.add(belt);

    for (const bx of [-0.055, 0.055]) {
      const tailBtn = new THREE.Mesh(new THREE.SphereGeometry(0.018, 8, 6), brassMat);
      tailBtn.position.set(bx, 0.08, 0.185);
      torsoPivot.add(tailBtn);
    }

    // Brass shoulder epaulettes + officer shield badge
    for (const side of [-1, 1]) {
      const epaulette = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.025, 0.08), brassMat);
      epaulette.position.set(side * 0.24, 0.48, 0);
      epaulette.rotation.z = -side * 0.15;
      torsoPivot.add(epaulette);
    }

    const badge = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.036, 0.02, 6), brassMat);
    badge.rotation.x = Math.PI / 2;
    badge.position.set(-0.11, 0.34, -0.155);
    torsoPivot.add(badge);

    // Neck, Head & Peaked Police Officer Cap
    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.074, 0.084, 0.11, 10), skinMat);
    neck.position.y = 0.58;
    torsoPivot.add(neck);

    const headGroup = new THREE.Group();
    headGroup.position.y = 0.72;
    torsoPivot.add(headGroup);

    const head = new THREE.Mesh(new THREE.SphereGeometry(0.16, 16, 12), skinMat);
    head.scale.set(0.96, 1.06, 0.98);
    head.castShadow = true;
    headGroup.add(head);

    // Peaked Officer Cap (band + flared flat octagon/circle crown + glossy black visor + cap badge)
    const capBand = new THREE.Mesh(new THREE.CylinderGeometry(0.166, 0.162, 0.075, 16), leatherMat);
    capBand.position.set(0, 0.085, 0);
    headGroup.add(capBand);

    const capSilverTrim = new THREE.Mesh(
      new THREE.CylinderGeometry(0.168, 0.168, 0.022, 16),
      silverMat
    );
    capSilverTrim.position.set(0, 0.095, 0);
    headGroup.add(capSilverTrim);

    const capCrown = new THREE.Mesh(new THREE.CylinderGeometry(0.215, 0.166, 0.085, 16), navyMat);
    capCrown.position.set(0, 0.155, -0.01);
    capCrown.rotation.x = -0.08;
    capCrown.castShadow = true;
    headGroup.add(capCrown);

    const capVisor = new THREE.Mesh(
      new THREE.CylinderGeometry(0.175, 0.175, 0.02, 14, 1, false, Math.PI * 0.62, Math.PI * 0.76),
      leatherMat
    );
    capVisor.position.set(0, 0.055, -0.045);
    capVisor.rotation.x = 0.25;
    headGroup.add(capVisor);

    const capBadge = new THREE.Mesh(new THREE.SphereGeometry(0.028, 8, 6), brassMat);
    capBadge.position.set(0, 0.13, -0.175);
    headGroup.add(capBadge);

    // Articulated Uniformed Arms (+ Police Truncheon Baton in Right Hand!)
    const makeArm = (side, withBaton = false) => {
      const shoulder = new THREE.Group();
      shoulder.position.set(side * 0.31, 0.43, 0);

      const upper = new THREE.Mesh(new THREE.CapsuleGeometry(0.074, 0.18, 6, 10), navyMat);
      upper.position.y = -0.11;
      upper.castShadow = true;
      shoulder.add(upper);

      const elbow = new THREE.Group();
      elbow.position.y = -0.23;
      shoulder.add(elbow);

      const lower = new THREE.Mesh(new THREE.CapsuleGeometry(0.062, 0.17, 6, 10), navyMat);
      lower.position.y = -0.11;
      lower.castShadow = true;
      elbow.add(lower);

      const cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.066, 0.066, 0.03, 10), silverMat);
      cuff.position.y = -0.19;
      elbow.add(cuff);

      const hand = new THREE.Mesh(new THREE.SphereGeometry(0.056, 8, 8), skinMat);
      hand.position.y = -0.24;
      elbow.add(hand);

      if (withBaton) {
        const baton = new THREE.Mesh(
          new THREE.CylinderGeometry(0.024, 0.028, 0.42, 8),
          batonWoodMat
        );
        baton.rotation.x = Math.PI / 2 + 0.25;
        baton.position.set(0, -0.25, -0.16);
        baton.castShadow = true;
        elbow.add(baton);
      }

      torsoPivot.add(shoulder);
      return { shoulder, elbow };
    };

    // Articulated Uniformed Legs + Polished Black Constable Boots
    const makeLeg = (side) => {
      const hip = new THREE.Group();
      hip.position.set(side * 0.128, 0.88, 0);

      const thigh = new THREE.Mesh(new THREE.CapsuleGeometry(0.092, 0.26, 6, 12), trouserMat);
      thigh.position.y = -0.19;
      thigh.castShadow = true;
      hip.add(thigh);

      const knee = new THREE.Group();
      knee.position.y = -0.41;
      hip.add(knee);

      const calf = new THREE.Mesh(new THREE.CapsuleGeometry(0.076, 0.23, 6, 10), trouserMat);
      calf.position.y = -0.17;
      calf.castShadow = true;
      knee.add(calf);

      const bootShaft = new THREE.Mesh(
        new THREE.CylinderGeometry(0.074, 0.08, 0.16, 10),
        leatherMat
      );
      bootShaft.position.y = -0.34;
      knee.add(bootShaft);

      const bootFoot = new THREE.Mesh(new THREE.CapsuleGeometry(0.066, 0.12, 6, 10), leatherMat);
      bootFoot.rotation.x = Math.PI / 2;
      bootFoot.scale.set(1.06, 1.0, 0.84);
      bootFoot.position.set(0, -0.41, -0.038);
      bootFoot.castShadow = true;
      knee.add(bootFoot);

      root.add(hip);
      return { hip, knee };
    };

    return {
      root,
      torsoPivot,
      headGroup,
      leftArm: makeArm(-1, false),
      rightArm: makeArm(1, true),
      leftLeg: makeLeg(-1),
      rightLeg: makeLeg(1),
    };
  }

  /**
   * Resets police position. On run start, surges right behind the explorer in hot pursuit!
   */
  reset(activeRun = true) {
    this.isCapturing = false;
    this.hasGrabbed = false;
    this.captureElapsed = 0;
    this.x = 0;
    this.y = 0;

    if (activeRun) {
      this.z = 4.6;
      this.hotPursuitTimer = 5.2; // Visible sprinting right behind the explorer for first 5.2s
      this.group.visible = true;
    } else {
      // On Start Screen, stand poised right behind the explorer ready to give chase
      this.z = 2.6;
      this.hotPursuitTimer = 0;
      this.group.visible = true;
    }

    this.group.position.set(this.x, 0, this.z);
    this.visualGroup.position.set(0, 0.145, 0);
    this.visualGroup.rotation.set(0, 0, 0);
    this.rig.root.rotation.set(0, 0, 0);
    this.rig.headGroup.rotation.set(0, 0, 0);
    this.rig.leftArm.shoulder.rotation.set(0, 0, 0);
    this.rig.rightArm.shoulder.rotation.set(0, 0, 0);
  }

  /**
   * Returns true if the Police Officer is currently right on the player's heels.
   */
  isCloseBehind() {
    return this.hotPursuitTimer > 0 || this.z < 3.4;
  }

  /**
   * Called when the player stumbles: officer blows whistle and surges right up behind them!
   */
  triggerHotPursuit() {
    this.hotPursuitTimer = 7.5;
  }

  /**
   * Called when the player gets stuck on an obstacle (or stumbles while officer is right behind).
   */
  triggerCapture() {
    this.isCapturing = true;
    this.hasGrabbed = false;
    this.captureElapsed = 0;
    this.group.visible = true;
  }

  update(dt, speed, player, isPlaying = true) {
    const { torsoPivot, headGroup, leftArm, rightArm, leftLeg, rightLeg } = this.rig;
    const sleeperBaseY = 0.145;

    if (!isPlaying && !this.isCapturing) {
      // Alert idle stance behind the player on the Start Screen
      this.runCycle += dt * 2.0;
      this.group.position.set(0.45, 0, 2.5);
      this.visualGroup.position.y = sleeperBaseY + Math.sin(this.runCycle) * 0.014;
      torsoPivot.rotation.set(-0.06, 0.14, 0);
      leftLeg.hip.rotation.x = 0.12;
      rightLeg.hip.rotation.x = -0.12;
      leftLeg.knee.rotation.x = 0;
      rightLeg.knee.rotation.x = 0;
      leftArm.shoulder.rotation.set(0.15, 0, 0);
      rightArm.shoulder.rotation.set(0.35, 0, 0);
      leftArm.elbow.rotation.x = 0.4;
      rightArm.elbow.rotation.x = 0.75;
      return;
    }

    // --- APPREHEND / CAPTURE SEQUENCE (Player is stuck!) ---
    if (this.isCapturing) {
      this.captureElapsed += dt;

      // Rush straight up to the stuck explorer's shoulder (z = +0.92m)
      const targetX = player.x + 0.34;
      const targetZ = 0.92;
      this.x = THREE.MathUtils.lerp(this.x, targetX, Math.min(1, 11 * dt));
      this.z = THREE.MathUtils.lerp(this.z, targetZ, Math.min(1, 10 * dt));
      this.y = THREE.MathUtils.lerp(this.y, 0, Math.min(1, 12 * dt));
      this.group.position.set(this.x, 0, this.z);

      const distRemaining = Math.hypot(this.x - targetX, this.z - targetZ);

      if (distRemaining > 0.28) {
        // Closing sprint steps toward the stuck runner
        this.runCycle += dt * 20;
        const s = Math.sin(this.runCycle);
        this.visualGroup.position.y = sleeperBaseY + Math.abs(Math.cos(this.runCycle)) * 0.06;
        torsoPivot.rotation.set(-0.22, 0, 0);
        leftLeg.hip.rotation.x = s * 0.9;
        rightLeg.hip.rotation.x = -s * 0.9;
        leftLeg.knee.rotation.x = -0.45;
        rightLeg.knee.rotation.x = -0.45;
        leftArm.shoulder.rotation.x = 0.95;
        rightArm.shoulder.rotation.x = -s * 0.8;
      } else {
        // Grabbed him! Left hand grips explorer's shoulder/collar, right arm raises truncheon baton!
        this.hasGrabbed = true;
        const grabBlend = Math.min(1, dt * 12);
        this.visualGroup.position.y = THREE.MathUtils.lerp(
          this.visualGroup.position.y,
          sleeperBaseY,
          grabBlend
        );
        torsoPivot.rotation.x = THREE.MathUtils.lerp(torsoPivot.rotation.x, -0.24, grabBlend);
        torsoPivot.rotation.y = THREE.MathUtils.lerp(torsoPivot.rotation.y, 0.28, grabBlend);
        headGroup.rotation.x = -0.15;

        leftLeg.hip.rotation.x = THREE.MathUtils.lerp(leftLeg.hip.rotation.x, 0.38, grabBlend);
        leftLeg.knee.rotation.x = THREE.MathUtils.lerp(leftLeg.knee.rotation.x, -0.35, grabBlend);
        rightLeg.hip.rotation.x = THREE.MathUtils.lerp(rightLeg.hip.rotation.x, -0.32, grabBlend);
        rightLeg.knee.rotation.x = THREE.MathUtils.lerp(rightLeg.knee.rotation.x, -0.15, grabBlend);

        // Left arm reaches forward onto the stuck character's shoulder to take him
        leftArm.shoulder.rotation.x = THREE.MathUtils.lerp(leftArm.shoulder.rotation.x, 1.25, grabBlend);
        leftArm.shoulder.rotation.y = 0.22;
        leftArm.elbow.rotation.x = THREE.MathUtils.lerp(leftArm.elbow.rotation.x, 0.28, grabBlend);

        // Right arm waves police truncheon baton in authority
        const batonWave = Math.sin(this.captureElapsed * 9) * 0.22;
        rightArm.shoulder.rotation.x = THREE.MathUtils.lerp(
          rightArm.shoulder.rotation.x,
          2.15 + batonWave,
          grabBlend
        );
        rightArm.elbow.rotation.x = THREE.MathUtils.lerp(rightArm.elbow.rotation.x, 0.55, grabBlend);
      }
      return;
    }

    // --- NORMAL / HOT-PURSUIT CHASE ---
    if (this.hotPursuitTimer > 0) {
      this.hotPursuitTimer = Math.max(0, this.hotPursuitTimer - dt);
    }

    // Target Z behind runner: 1.95m when in hot pursuit, easing back to 6.6m when player runs cleanly
    const targetZ = this.hotPursuitTimer > 0 ? 1.95 : 6.6;
    const zLerpRate = this.hotPursuitTimer > 0 ? 4.2 : 1.1;
    this.z = THREE.MathUtils.lerp(this.z, targetZ, Math.min(1, zLerpRate * dt));

    // Follow player's lane with slight human reaction lag
    const prevX = this.x;
    this.x = THREE.MathUtils.lerp(this.x, player.x, Math.min(1, 8.2 * dt));
    this.y = THREE.MathUtils.lerp(this.y, player.y * 0.85, Math.min(1, 10 * dt));

    this.group.position.set(this.x, 0, this.z);
    const latVel = (this.x - prevX) / Math.max(dt, 0.001);
    this.visualGroup.rotation.z = THREE.MathUtils.lerp(
      this.visualGroup.rotation.z,
      THREE.MathUtils.clamp(-latVel * 0.025, -0.2, 0.2),
      10 * dt
    );

    // vigorous police chase sprint animation
    this.runCycle += dt * speed * 0.72;
    const phase = this.runCycle;
    const sinL = Math.sin(phase);
    const sinR = Math.sin(phase + Math.PI);
    const bob = this.y > 0.15 ? 0 : Math.abs(Math.cos(phase)) * 0.07;

    this.visualGroup.position.y = sleeperBaseY + this.y + bob;
    this.shadowDisc.scale.setScalar(Math.max(0.45, 1 - this.y * 0.2));

    torsoPivot.rotation.x = -0.2; // Aggressive forward chase lean
    torsoPivot.rotation.y = sinL * 0.1;

    leftLeg.hip.rotation.x = sinL * 0.92;
    rightLeg.hip.rotation.x = sinR * 0.92;
    leftLeg.knee.rotation.x = -Math.max(0, -Math.cos(phase) * 1.12 + 0.25);
    rightLeg.knee.rotation.x = -Math.max(0, -Math.cos(phase + Math.PI) * 1.12 + 0.25);

    // Right hand pumps baton while sprinting
    leftArm.shoulder.rotation.x = sinR * 0.85;
    rightArm.shoulder.rotation.x = sinL * 0.75 + 0.25;
    leftArm.elbow.rotation.x = 0.92;
    rightArm.elbow.rotation.x = 0.98;
  }
}
