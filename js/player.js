import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { CONFIG } from './config.js?v=rigged2';

/**
 * Player controller:
 * - Smooth lane switching across the 3 railway tracks, jumping, fast-falling, and sliding
 * - Realistic un-squashed athletic baseball/parkour slide pose with gravel skid dust puffs
 * - Stumble recovery & stuck/caught recoil pose when apprehended by the Railway Police
 * - 1-line drop-in replacement with a rigged .glb character + running animation
 */
export class Player {
  constructor(scene, textures, callbacks = {}) {
    this.scene = scene;
    this.textures = textures;
    this.onFootstep = callbacks.onFootstep || null;
    this.onLand = callbacks.onLand || null;

    this.group = new THREE.Group();
    this.scene.add(this.group);

    this.visualGroup = new THREE.Group();
    this.group.add(this.visualGroup);

    // Soft Contact Ambient Occlusion shadow resting flush on the sleepers (y = 0.145)
    const shadowGeo = new THREE.PlaneGeometry(1.1, 1.1);
    shadowGeo.rotateX(-Math.PI / 2);
    const shadowMat = new THREE.MeshBasicMaterial({
      map: textures ? textures.contactAO : null,
      color: textures ? 0xffffff : 0x090f08,
      transparent: true,
      opacity: 0.74,
      depthWrite: false,
    });
    this.shadowDisc = new THREE.Mesh(shadowGeo, shadowMat);
    this.shadowDisc.position.y = 0.148;
    this.group.add(this.shadowDisc);

    this.laneIndex = 1;
    this.prevLaneIndex = 1;
    this.x = CONFIG.LANES[1];
    this.y = 0;
    this.velocityY = 0;
    this.isJumping = false;
    this.isSliding = false;
    this.pendingSlide = false;
    this.slideTimer = 0;
    this.slideBlend = 0; // Smooth 0..1 pose blend for realistic athletic slide
    this.stumbleTimer = 0;
    this.isCaught = false;
    this.caughtTimer = 0;
    this.runCycle = 0;

    this.usingGLB = false;
    this.isPlayingNow = false;
    this.lastRunStepHalf = -1;
    this.mixer = null;
    this.actions = { idle: null, run: null, jump: null, slide: null, caught: null };
    this.activeAction = null;

    this.rig = this.buildExplorerCharacter();
    this.visualGroup.add(this.rig.root);

    // Pooled gravel dust puffs kicked up during athletic ground slides
    this.dustPuffs = [];
    this.dustSpawnTimer = 0;
    this.setupSlideDustPool();

    this.readyPromise = null;
    if (CONFIG.CHARACTER_MODEL_URL) {
      // Hide procedural fallback while default .glb character loads to avoid a 1-frame pop
      this.rig.root.visible = false;
      this.visualGroup.rotation.y = Math.PI * 0.85;
      this.readyPromise = this.loadGLBCharacter(
        CONFIG.CHARACTER_MODEL_URL,
        CONFIG.CHARACTER_NAME || CONFIG.CHARACTER_MODEL_URL
      );
    }
  }

  setupSlideDustPool() {
    const puffGeo = new THREE.PlaneGeometry(0.46, 0.46);
    const puffMat = new THREE.MeshBasicMaterial({
      map: this.textures ? this.textures.steamPuff : null,
      color: 0xc8bca4,
      transparent: true,
      opacity: 0.46,
      depthWrite: false,
    });

    for (let i = 0; i < 8; i++) {
      const mesh = new THREE.Mesh(puffGeo, puffMat);
      mesh.visible = false;
      this.scene.add(mesh);
      this.dustPuffs.push({ mesh, life: 0, maxLife: 0.32, vx: 0, vy: 0, vz: 0 });
    }
  }

  emitSlideDust() {
    const slot = this.dustPuffs.find((p) => p.life <= 0);
    if (!slot) return;
    slot.life = slot.maxLife;
    slot.vx = (Math.random() - 0.5) * 1.4;
    slot.vy = 0.8 + Math.random() * 0.9;
    slot.vz = 2.8 + Math.random() * 2.0;
    slot.mesh.position.set(
      this.x + (Math.random() - 0.5) * 0.35,
      0.24,
      0.15 + Math.random() * 0.25
    );
    slot.mesh.scale.setScalar(0.5);
    slot.mesh.visible = true;
  }

  buildExplorerCharacter() {
    const root = new THREE.Group();
    const woodNormal = this.textures ? this.textures.wood.normalMap : null;

    const vestMat = new THREE.MeshStandardMaterial({
      color: 0x25282e,
      normalMap: woodNormal,
      normalScale: new THREE.Vector2(0.25, 0.25),
      roughness: 0.82,
      metalness: 0.05,
    });
    const shirtMat = new THREE.MeshStandardMaterial({
      color: 0xf2eee4,
      roughness: 0.75,
      metalness: 0.02,
    });
    const pantsMat = new THREE.MeshStandardMaterial({
      color: 0x2b2826,
      normalMap: woodNormal,
      normalScale: new THREE.Vector2(0.2, 0.2),
      roughness: 0.85,
      metalness: 0.04,
    });
    const bootMat = new THREE.MeshStandardMaterial({
      color: 0x3b2314,
      roughness: 0.42,
      metalness: 0.12,
    });
    const soleMat = new THREE.MeshStandardMaterial({
      color: 0x1a120c,
      roughness: 0.7,
    });
    const skinMat = new THREE.MeshStandardMaterial({
      color: 0xdcb08e,
      roughness: 0.62,
      metalness: 0.02,
    });
    const hairMat = new THREE.MeshStandardMaterial({
      color: 0x291a10,
      roughness: 0.68,
      metalness: 0.06,
    });
    const brassMat = new THREE.MeshStandardMaterial({
      color: 0xd4a438,
      roughness: 0.28,
      metalness: 0.88,
    });

    const torsoPivot = new THREE.Group();
    torsoPivot.position.y = 0.92;
    root.add(torsoPivot);

    const chest = new THREE.Mesh(new THREE.CapsuleGeometry(0.18, 0.3, 8, 14), vestMat);
    chest.scale.set(1.25, 1.0, 0.78);
    chest.position.y = 0.24;
    chest.castShadow = true;
    torsoPivot.add(chest);

    const shoulders = new THREE.Mesh(new THREE.CapsuleGeometry(0.13, 0.28, 6, 12), shirtMat);
    shoulders.rotation.z = Math.PI / 2;
    shoulders.scale.set(1.0, 1.0, 0.92);
    shoulders.position.set(0, 0.42, 0);
    shoulders.castShadow = true;
    torsoPivot.add(shoulders);

    const vestOverlay = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.46, 0.265), vestMat);
    vestOverlay.position.set(0, 0.24, 0);
    torsoPivot.add(vestOverlay);

    const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.105, 0.125, 0.085, 12), shirtMat);
    collar.position.y = 0.51;
    torsoPivot.add(collar);

    const cinchStrap = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.045, 0.025), bootMat);
    cinchStrap.position.set(0, 0.12, 0.136);
    torsoPivot.add(cinchStrap);

    const buckle = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.055, 0.03), brassMat);
    buckle.position.set(0, 0.12, 0.14);
    torsoPivot.add(buckle);

    const pelvis = new THREE.Mesh(new THREE.CapsuleGeometry(0.145, 0.14, 6, 12), pantsMat);
    pelvis.rotation.z = Math.PI / 2;
    pelvis.scale.set(0.95, 1.0, 0.86);
    pelvis.position.y = -0.04;
    torsoPivot.add(pelvis);

    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.078, 0.11, 10), skinMat);
    neck.position.y = 0.57;
    torsoPivot.add(neck);

    const headGroup = new THREE.Group();
    headGroup.position.y = 0.71;
    torsoPivot.add(headGroup);

    const head = new THREE.Mesh(new THREE.SphereGeometry(0.155, 16, 14), skinMat);
    head.scale.set(0.94, 1.08, 0.98);
    head.castShadow = true;
    headGroup.add(head);

    const hairCrown = new THREE.Mesh(new THREE.SphereGeometry(0.165, 16, 12), hairMat);
    hairCrown.position.set(0, 0.03, 0.012);
    hairCrown.scale.set(0.98, 0.96, 1.03);
    hairCrown.castShadow = true;
    headGroup.add(hairCrown);

    const hairBack = new THREE.Mesh(new THREE.CapsuleGeometry(0.115, 0.08, 6, 10), hairMat);
    hairBack.position.set(0, -0.01, 0.055);
    hairBack.scale.set(1.12, 1.0, 0.82);
    headGroup.add(hairBack);

    const makeArm = (side) => {
      const shoulder = new THREE.Group();
      shoulder.position.set(side * 0.285, 0.42, 0);

      const upperSleeve = new THREE.Mesh(new THREE.CapsuleGeometry(0.068, 0.16, 6, 10), shirtMat);
      upperSleeve.position.y = -0.11;
      upperSleeve.castShadow = true;
      shoulder.add(upperSleeve);

      const cuff = new THREE.Mesh(new THREE.TorusGeometry(0.062, 0.02, 6, 12), shirtMat);
      cuff.rotation.x = Math.PI / 2;
      cuff.position.y = -0.2;
      shoulder.add(cuff);

      const elbow = new THREE.Group();
      elbow.position.y = -0.22;
      shoulder.add(elbow);

      const forearm = new THREE.Mesh(new THREE.CapsuleGeometry(0.048, 0.17, 6, 10), skinMat);
      forearm.position.y = -0.11;
      forearm.castShadow = true;
      elbow.add(forearm);

      const hand = new THREE.Mesh(new THREE.SphereGeometry(0.052, 8, 8), skinMat);
      hand.scale.set(0.85, 1.15, 0.75);
      hand.position.y = -0.23;
      elbow.add(hand);

      torsoPivot.add(shoulder);
      return { shoulder, elbow };
    };

    const makeLeg = (side) => {
      const hip = new THREE.Group();
      hip.position.set(side * 0.12, 0.86, 0);

      const thigh = new THREE.Mesh(new THREE.CapsuleGeometry(0.086, 0.26, 6, 12), pantsMat);
      thigh.position.y = -0.19;
      thigh.castShadow = true;
      hip.add(thigh);

      const knee = new THREE.Group();
      knee.position.y = -0.4;
      hip.add(knee);

      const calf = new THREE.Mesh(new THREE.CapsuleGeometry(0.072, 0.23, 6, 10), pantsMat);
      calf.position.y = -0.17;
      calf.castShadow = true;
      knee.add(calf);

      const bootShaft = new THREE.Mesh(
        new THREE.CylinderGeometry(0.068, 0.074, 0.14, 10),
        bootMat
      );
      bootShaft.position.set(0, -0.34, 0);
      knee.add(bootShaft);

      const bootFoot = new THREE.Mesh(new THREE.CapsuleGeometry(0.062, 0.11, 6, 10), bootMat);
      bootFoot.rotation.x = Math.PI / 2;
      bootFoot.scale.set(1.05, 1.0, 0.82);
      bootFoot.position.set(0, -0.4, -0.035);
      bootFoot.castShadow = true;
      knee.add(bootFoot);

      const bootSole = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.032, 0.24), soleMat);
      bootSole.position.set(0, -0.445, -0.035);
      knee.add(bootSole);

      root.add(hip);
      return { hip, knee };
    };

    return {
      root,
      torsoPivot,
      headGroup,
      leftArm: makeArm(-1),
      rightArm: makeArm(1),
      leftLeg: makeLeg(-1),
      rightLeg: makeLeg(1),
    };
  }

  async loadGLBCharacter(url, displayName = '') {
    const loader = new GLTFLoader();
    try {
      const gltf = await loader.loadAsync(url);
      const model = gltf.scene;

      // Remove any previously loaded custom GLB before mounting the new one
      if (this.glbModel) {
        this.visualGroup.remove(this.glbModel);
      }
      if (this.mixer) {
        this.mixer.stopAllAction();
        this.mixer = null;
      }
      this.actions = { idle: null, run: null, jump: null, slide: null, caught: null };
      this.activeAction = null;

      model.rotation.set(0, CONFIG.CHARACTER_ROTATION_Y, 0);
      model.scale.setScalar(1);
      model.position.set(0, 0, 0);
      model.updateMatrixWorld(true);

      // Auto-normalize arbitrary Meshy / Mixamo model dimensions to a realistic 1.70m runner height
      const rawBounds = new THREE.Box3().setFromObject(model);
      const rawSize = new THREE.Vector3();
      rawBounds.getSize(rawSize);
      if (rawSize.y > 0.001) {
        const autoScale = (1.7 / rawSize.y) * CONFIG.CHARACTER_SCALE;
        model.scale.setScalar(autoScale);
      }
      model.updateMatrixWorld(true);

      // Center X/Z horizontally and plant feet flush on the wooden sleepers (y = 0.145m)
      const fittedBounds = new THREE.Box3().setFromObject(model);
      const center = new THREE.Vector3();
      fittedBounds.getCenter(center);
      if (Number.isFinite(fittedBounds.min.y)) {
        model.position.set(-center.x, 0.145 - fittedBounds.min.y, -center.z);
      }

      model.traverse((child) => {
        if (child.isMesh) {
          child.castShadow = true;
          child.receiveShadow = true;
          if (child.isSkinnedMesh) {
            child.frustumCulled = false;
          }
          const mats = Array.isArray(child.material) ? child.material : [child.material];
          for (const mat of mats) {
            if (!mat) continue;
            if ('envMapIntensity' in mat) mat.envMapIntensity = 1.05;
            for (const tex of [mat.map, mat.normalMap, mat.roughnessMap]) {
              if (tex) {
                tex.anisotropy = 8;
                tex.needsUpdate = true;
              }
            }
          }
        }
      });

      this.visualGroup.remove(this.rig.root);
      this.visualGroup.add(model);
      this.usingGLB = true;
      this.glbModel = model;

      const hasClips = Boolean(gltf.animations && gltf.animations.length > 0);
      if (hasClips) {
        this.mixer = new THREE.AnimationMixer(model);

        const findClip = (name) =>
          name
            ? gltf.animations.find((clip) =>
                clip.name.toLowerCase().includes(name.toLowerCase())
              )
            : null;

        const idleClip = findClip(CONFIG.CHARACTER_IDLE_CLIP || 'Idle');
        const runClip = findClip(CONFIG.CHARACTER_RUN_CLIP) || gltf.animations[0];
        const jumpClip = findClip(CONFIG.CHARACTER_JUMP_CLIP);
        const slideClip = findClip(CONFIG.CHARACTER_SLIDE_CLIP);
        const caughtClip = findClip(CONFIG.CHARACTER_CAUGHT_CLIP || 'Caught');

        if (idleClip) this.actions.idle = this.mixer.clipAction(idleClip);
        if (runClip) this.actions.run = this.mixer.clipAction(runClip);
        if (jumpClip) {
          this.actions.jump = this.mixer.clipAction(jumpClip);
          this.actions.jump.setLoop(THREE.LoopOnce, 1);
          this.actions.jump.clampWhenFinished = true;
        }
        if (slideClip) {
          this.actions.slide = this.mixer.clipAction(slideClip);
          this.actions.slide.setLoop(THREE.LoopOnce, 1);
          this.actions.slide.clampWhenFinished = true;
        }
        if (caughtClip) {
          this.actions.caught = this.mixer.clipAction(caughtClip);
          this.actions.caught.setLoop(THREE.LoopOnce, 1);
          this.actions.caught.clampWhenFinished = true;
        }

        if (!this.isPlayingNow && this.actions.idle) {
          this.switchAnimation('idle', 0.05);
        } else {
          this.switchAnimation('run', 0.05);
        }
      }

      return { ok: true, animated: hasClips, name: displayName || url };
    } catch (error) {
      this.rig.root.visible = true;
      this.visualGroup.rotation.y = 0;
      console.warn(
        `Could not load GLB character from "${url}". Using procedural explorer instead.`,
        error
      );
      return { ok: false, error };
    }
  }

  switchAnimation(name, fadeDuration = 0.12, forceRestart = false) {
    const nextAction = this.actions[name];
    if (!nextAction) return;
    if (nextAction === this.activeAction) {
      if (forceRestart) {
        nextAction.reset().play();
      }
      return;
    }

    nextAction.reset().fadeIn(fadeDuration).play();
    if (this.activeAction) {
      this.activeAction.fadeOut(fadeDuration);
    }
    this.activeAction = nextAction;
  }

  reset() {
    this.laneIndex = 1;
    this.prevLaneIndex = 1;
    this.x = CONFIG.LANES[1];
    this.y = 0;
    this.velocityY = 0;
    this.isJumping = false;
    this.isSliding = false;
    this.pendingSlide = false;
    this.slideTimer = 0;
    this.slideBlend = 0;
    this.stumbleTimer = 0;
    this.isCaught = false;
    this.caughtTimer = 0;
    this.isPlayingNow = true;
    this.lastRunStepHalf = -1;

    this.group.position.set(this.x, 0, 0);
    this.visualGroup.position.set(0, 0, 0);
    this.visualGroup.rotation.set(0, 0, 0);
    this.visualGroup.scale.set(1, 1, 1);
    this.rig.root.position.set(0, 0, 0);
    this.rig.root.rotation.set(0, 0, 0);

    for (const p of this.dustPuffs) {
      p.life = 0;
      p.mesh.visible = false;
    }

    this.switchAnimation('run', 0.08, true);
  }

  moveLeft() {
    if (this.isCaught) return false;
    if (this.laneIndex > 0) {
      this.prevLaneIndex = this.laneIndex;
      this.laneIndex -= 1;
      return true;
    }
    return false;
  }

  moveRight() {
    if (this.isCaught) return false;
    if (this.laneIndex < CONFIG.LANES.length - 1) {
      this.prevLaneIndex = this.laneIndex;
      this.laneIndex += 1;
      return true;
    }
    return false;
  }

  /**
   * Bounces the runner back into their previous safe lane when side-scraping a train.
   */
  triggerSideStumble() {
    this.laneIndex = this.prevLaneIndex;
    this.stumbleTimer = 0.42;
  }

  /**
   * Puts the runner into a stuck/pinned recoil pose when blocked so the Police Officer can grab him.
   */
  triggerCaught() {
    this.isCaught = true;
    this.caughtTimer = 0;
    this.isSliding = false;
    this.pendingSlide = false;
    this.isJumping = false;
    this.y = 0;
    this.velocityY = 0;
    if (this.actions.caught) {
      this.switchAnimation('caught', 0.1, true);
    }
  }

  jump() {
    if (this.isJumping || this.isCaught) return false;

    this.isSliding = false;
    this.pendingSlide = false;
    this.slideTimer = 0;
    this.isJumping = true;
    this.velocityY = CONFIG.JUMP_FORCE;
    this.switchAnimation('jump', 0.08, true);
    return true;
  }

  slide() {
    if (this.isCaught) return false;

    if (this.isJumping) {
      this.velocityY = Math.min(this.velocityY, CONFIG.FAST_FALL_SPEED);
      this.pendingSlide = true;
      return true;
    }

    const wasSliding = this.isSliding;
    this.isSliding = true;
    this.slideTimer = CONFIG.SLIDE_DURATION;
    this.switchAnimation('slide', 0.09, true);
    return !wasSliding;
  }

  update(dt, currentSpeed, isPlaying = true) {
    // Update gravel skid dust puffs
    for (const p of this.dustPuffs) {
      if (p.life > 0) {
        p.life -= dt;
        if (p.life <= 0) {
          p.mesh.visible = false;
        } else {
          p.mesh.position.x += p.vx * dt;
          p.mesh.position.y += p.vy * dt;
          p.mesh.position.z += p.vz * dt;
          const prog = 1 - p.life / p.maxLife;
          p.mesh.scale.setScalar(0.45 + prog * 0.9);
        }
      }
    }

    if (this.isCaught) {
      this.caughtTimer += dt;
      this.animateCaughtPose(dt);
      return;
    }

    // 1. Lateral lane movement
    const targetX = CONFIG.LANES[this.laneIndex];
    const prevX = this.x;
    this.x = THREE.MathUtils.lerp(this.x, targetX, Math.min(1, CONFIG.LANE_SWITCH_SPEED * dt));
    this.group.position.x = this.x;

    const lateralVel = (this.x - prevX) / Math.max(dt, 0.001);
    let targetTiltZ = THREE.MathUtils.clamp(-lateralVel * 0.028, -0.24, 0.24);
    if (this.usingGLB && !this.mixer && isPlaying && !this.isJumping) {
      targetTiltZ += Math.cos(this.runCycle) * 0.032 * (1 - this.slideBlend);
    }
    if (this.stumbleTimer > 0) {
      this.stumbleTimer = Math.max(0, this.stumbleTimer - dt);
      targetTiltZ += Math.sin(this.stumbleTimer * 38) * 0.22;
    }
    this.visualGroup.rotation.z = THREE.MathUtils.lerp(this.visualGroup.rotation.z, targetTiltZ, 12 * dt);

    // 2. Jump arc & landing detection
    if (this.isJumping) {
      this.y += this.velocityY * dt;
      this.velocityY += CONFIG.GRAVITY * dt;

      if (this.y <= 0) {
        this.y = 0;
        this.velocityY = 0;
        this.isJumping = false;
        if (this.onLand) this.onLand();

        if (this.pendingSlide) {
          this.pendingSlide = false;
          this.isSliding = true;
          this.slideTimer = CONFIG.SLIDE_DURATION;
          this.switchAnimation('slide');
        } else {
          this.switchAnimation('run');
        }
      }
    }

    // 3. Slide timer & smooth athletic slide blend (zero scale.y squashing!)
    if (this.isSliding) {
      this.slideTimer -= dt;
      this.dustSpawnTimer -= dt;
      if (this.dustSpawnTimer <= 0 && !this.isJumping) {
        this.dustSpawnTimer = 0.065;
        this.emitSlideDust();
      }
      if (this.slideTimer <= 0) {
        this.isSliding = false;
        this.slideTimer = 0;
        this.switchAnimation('run');
      }
    }

    const wantSlidePose = this.isSliding && !this.isJumping;
    this.slideBlend = THREE.MathUtils.lerp(this.slideBlend, wantSlidePose ? 1 : 0, Math.min(1, 16 * dt));

    // Stretch ground shadow slightly when reclined in a slide
    const baseShadow = Math.max(0.45, 1 - this.y * 0.2);
    this.shadowDisc.scale.set(
      baseShadow * (1 + this.slideBlend * 0.15),
      baseShadow * (1 + this.slideBlend * 0.55),
      1
    );

    this.isPlayingNow = isPlaying;

    // 4. Character animation update
    if (this.usingGLB) {
      if (this.mixer) {
        if (!isPlaying) {
          if (this.actions.idle && this.activeAction !== this.actions.idle) {
            this.switchAnimation('idle', 0.18);
          }
          this.visualGroup.position.set(0, 0, 0);
          this.visualGroup.rotation.x = THREE.MathUtils.lerp(
            this.visualGroup.rotation.x,
            0,
            Math.min(1, 10 * dt)
          );
          this.visualGroup.rotation.y = THREE.MathUtils.lerp(
            this.visualGroup.rotation.y,
            Math.PI * 0.85,
            Math.min(1, 8 * dt)
          );
          this.mixer.update(dt);
        } else {
          if (
            !this.isJumping &&
            !this.isSliding &&
            this.actions.run &&
            this.activeAction !== this.actions.run
          ) {
            this.switchAnimation('run', 0.1);
          }

          const speedRatio = currentSpeed / CONFIG.START_SPEED;
          if (this.actions.run && this.activeAction === this.actions.run) {
            this.actions.run.timeScale = THREE.MathUtils.clamp(speedRatio * 1.12, 0.85, 1.9);
          }

          this.mixer.update(dt);

          // Trigger gravel footstep SFX synchronized with each skeletal left/right foot strike
          if (
            this.actions.run &&
            this.activeAction === this.actions.run &&
            !this.isJumping &&
            !this.isSliding
          ) {
            const clipDur = Math.max(0.01, this.actions.run.getClip().duration);
            const phase = (this.actions.run.time % clipDur) / clipDur;
            const stepHalf = phase < 0.5 ? 0 : 1;
            if (this.lastRunStepHalf !== -1 && stepHalf !== this.lastRunStepHalf) {
              if (this.onFootstep) this.onFootstep();
            }
            this.lastRunStepHalf = stepHalf;
          }

          this.visualGroup.rotation.y = THREE.MathUtils.lerp(
            this.visualGroup.rotation.y,
            0,
            Math.min(1, 16 * dt)
          );

          if (!this.actions.slide && this.glbModel) {
            this.visualGroup.position.y = this.y + 0.09 * this.slideBlend;
            this.visualGroup.position.z = -0.82 * this.slideBlend;
            this.visualGroup.rotation.x = this.slideBlend * 1.12;
          } else {
            this.visualGroup.position.y = this.y;
            this.visualGroup.position.z = 0;
            this.visualGroup.rotation.x = 0;
          }
        }
      } else {
        // Procedural sprint, jump & un-clipped slide motion for static/scanned 3D .glb characters
        const prevSin = Math.sin(this.runCycle);
        this.runCycle += dt * (isPlaying ? currentSpeed * 0.68 : 2.2);
        const curSin = Math.sin(this.runCycle);

        if (!isPlaying) {
          const idleBob = Math.sin(this.runCycle) * 0.012;
          this.visualGroup.position.set(0, idleBob, 0);
          this.visualGroup.rotation.x = THREE.MathUtils.lerp(
            this.visualGroup.rotation.x,
            0,
            Math.min(1, 10 * dt)
          );
          this.visualGroup.rotation.y = THREE.MathUtils.lerp(
            this.visualGroup.rotation.y,
            Math.PI * 0.85,
            Math.min(1, 8 * dt)
          );
        } else {
          if (
            !this.isJumping &&
            this.slideBlend < 0.35 &&
            ((prevSin < 0 && curSin >= 0) || (prevSin > 0 && curSin <= 0))
          ) {
            if (this.onFootstep) this.onFootstep();
          }

          const sb = this.slideBlend;
          const bob = !this.isJumping ? Math.abs(Math.cos(this.runCycle)) * 0.082 * (1 - sb) : 0;
          const jumpPitch = this.isJumping
            ? THREE.MathUtils.clamp(-this.velocityY * 0.012, -0.18, 0.16)
            : 0;
          const sprintLean = -0.13 + jumpPitch;

          this.visualGroup.position.y = this.y + bob + 0.09 * sb;
          this.visualGroup.position.z = -0.82 * sb;
          this.visualGroup.rotation.x = THREE.MathUtils.lerp(sprintLean, 1.12, sb);
          this.visualGroup.rotation.y = THREE.MathUtils.lerp(
            this.visualGroup.rotation.y,
            curSin * 0.09 * (1 - sb),
            Math.min(1, 16 * dt)
          );
        }
      }
    } else {
      this.animateExplorer(dt, currentSpeed, isPlaying);
    }
  }

  animateExplorer(dt, currentSpeed, isPlaying) {
    const { root, torsoPivot, headGroup, leftArm, rightArm, leftLeg, rightLeg } = this.rig;
    const sleeperBaseY = 0.145;
    const sb = this.slideBlend;

    if (!isPlaying) {
      this.runCycle += dt * 2.2;
      this.visualGroup.position.y = sleeperBaseY + Math.sin(this.runCycle) * 0.015;
      root.position.set(0, 0, 0);
      root.rotation.set(0, 0, 0);
      torsoPivot.rotation.set(-0.04, 0, 0);
      headGroup.rotation.set(0, 0, 0);
      leftLeg.hip.rotation.set(0, 0, 0);
      rightLeg.hip.rotation.set(0, 0, 0);
      leftLeg.knee.rotation.set(0, 0, 0);
      rightLeg.knee.rotation.set(0, 0, 0);
      leftArm.shoulder.rotation.set(0.06, 0, 0);
      rightArm.shoulder.rotation.set(0.06, 0, 0);
      leftArm.elbow.rotation.set(0.22, 0, 0);
      rightArm.elbow.rotation.set(0.22, 0, 0);
      return;
    }

    // Compute upright pose (either mid-air jump or athletic sprint)
    let upBob = 0;
    let torsoRx = -0.15;
    let torsoRy = 0;
    let lHipX = 0;
    let rHipX = 0;
    let lKneeX = 0;
    let rKneeX = 0;
    let lArmX = 0;
    let rArmX = 0;
    let lElbowX = 0.85;
    let rElbowX = 0.85;

    if (this.isJumping) {
      torsoRx = -0.14;
      lHipX = 0.58;
      lKneeX = -0.82;
      rHipX = -0.36;
      rKneeX = -0.48;
      lArmX = 0.68;
      rArmX = -0.42;
      lElbowX = 0.72;
      rElbowX = 0.72;
    } else {
      const prevSin = Math.sin(this.runCycle);
      this.runCycle += dt * currentSpeed * 0.68;
      const curSin = Math.sin(this.runCycle);

      // Fire rhythmic gravel footstep audio on each stride zero-crossing when not sliding
      if (sb < 0.35 && ((prevSin < 0 && curSin >= 0) || (prevSin > 0 && curSin <= 0))) {
        if (this.onFootstep) this.onFootstep();
      }

      const phase = this.runCycle;
      const sinL = curSin;
      const sinR = Math.sin(phase + Math.PI);
      upBob = Math.abs(Math.cos(phase)) * 0.065 * (1 - sb);

      torsoRy = sinL * 0.09;
      lHipX = sinL * 0.86;
      rHipX = sinR * 0.86;
      lKneeX = -Math.max(0, -Math.cos(phase) * 1.1 + 0.25);
      rKneeX = -Math.max(0, -Math.cos(phase + Math.PI) * 1.1 + 0.25);
      lArmX = sinR * 0.76;
      rArmX = sinL * 0.76;
    }

    this.visualGroup.position.y = sleeperBaseY + this.y + upBob;

    // Blend upright pose smoothly into an un-squashed athletic figure-4 baseball/parkour slide!
    // Root drops hips onto sleepers, reclines back 67 deg (feet-first along -Z), and banks onto right hip
    root.position.y = -0.57 * sb;
    root.position.z = -0.18 * sb;
    root.rotation.x = 1.17 * sb;
    root.rotation.y = 0.28 * sb;
    root.rotation.z = -0.17 * sb;

    torsoPivot.rotation.x = THREE.MathUtils.lerp(torsoRx, -0.34, sb);
    torsoPivot.rotation.y = THREE.MathUtils.lerp(torsoRy, -0.22, sb);
    // Tuck chin/head forward so explorer keeps eyes down the track while reclined
    headGroup.rotation.x = -0.76 * sb;
    headGroup.rotation.y = -0.18 * sb;

    // Left leg: extended lead sliding boot skimming forward over sleepers
    leftLeg.hip.rotation.x = THREE.MathUtils.lerp(lHipX, 0.22, sb);
    leftLeg.hip.rotation.z = THREE.MathUtils.lerp(0, 0.08, sb);
    leftLeg.knee.rotation.x = THREE.MathUtils.lerp(lKneeX, -0.14, sb);

    // Right leg: classic figure-4 bent trailing knee tucked underneath
    rightLeg.hip.rotation.x = THREE.MathUtils.lerp(rHipX, -0.18, sb);
    rightLeg.hip.rotation.z = THREE.MathUtils.lerp(0, -0.48, sb);
    rightLeg.knee.rotation.x = THREE.MathUtils.lerp(rKneeX, -1.42, sb);

    // Arms spread cleanly for dynamic slide balance
    leftArm.shoulder.rotation.x = THREE.MathUtils.lerp(lArmX, 0.45, sb);
    leftArm.shoulder.rotation.z = THREE.MathUtils.lerp(0, -0.62, sb);
    leftArm.elbow.rotation.x = THREE.MathUtils.lerp(lElbowX, 0.48, sb);

    rightArm.shoulder.rotation.x = THREE.MathUtils.lerp(rArmX, -0.58, sb);
    rightArm.shoulder.rotation.z = THREE.MathUtils.lerp(0, 0.44, sb);
    rightArm.elbow.rotation.x = THREE.MathUtils.lerp(rElbowX, 0.52, sb);
  }

  /**
   * Stuck / staggered kneeling recoil pose when blocked by an obstacle and caught by police.
   */
  animateCaughtPose(dt) {
    const { root, torsoPivot, headGroup, leftArm, rightArm, leftLeg, rightLeg } = this.rig;
    const blend = Math.min(1, dt * 10);

    this.group.position.z = THREE.MathUtils.lerp(this.group.position.z, 0.35, blend);

    if (this.usingGLB) {
      if (this.mixer) {
        this.mixer.update(this.actions.caught ? dt : dt * 0.25);
      }
      this.visualGroup.position.y = THREE.MathUtils.lerp(this.visualGroup.position.y, 0, blend);
      this.visualGroup.position.z = THREE.MathUtils.lerp(this.visualGroup.position.z, 0, blend);
      const targetRx = this.actions.caught ? 0 : 0.16;
      const targetRy = this.actions.caught ? 0 : -0.48;
      this.visualGroup.rotation.x = THREE.MathUtils.lerp(this.visualGroup.rotation.x, targetRx, blend);
      this.visualGroup.rotation.y = THREE.MathUtils.lerp(this.visualGroup.rotation.y, targetRy, blend);
      return;
    }

    this.visualGroup.position.y = THREE.MathUtils.lerp(this.visualGroup.position.y, 0.145, blend);

    // Drop onto one knee looking back over shoulder as the constable grabs him
    root.position.y = THREE.MathUtils.lerp(root.position.y, -0.28, blend);
    root.rotation.x = THREE.MathUtils.lerp(root.rotation.x, 0.08, blend);
    root.rotation.y = THREE.MathUtils.lerp(root.rotation.y, 0.15, blend);
    root.rotation.z = THREE.MathUtils.lerp(root.rotation.z, 0, blend);

    torsoPivot.rotation.x = THREE.MathUtils.lerp(torsoPivot.rotation.x, 0.12, blend);
    torsoPivot.rotation.y = THREE.MathUtils.lerp(torsoPivot.rotation.y, -0.45, blend);
    headGroup.rotation.x = THREE.MathUtils.lerp(headGroup.rotation.x, 0.05, blend);
    headGroup.rotation.y = THREE.MathUtils.lerp(headGroup.rotation.y, -0.65, blend);

    leftLeg.hip.rotation.x = THREE.MathUtils.lerp(leftLeg.hip.rotation.x, 0.95, blend);
    leftLeg.knee.rotation.x = THREE.MathUtils.lerp(leftLeg.knee.rotation.x, -1.05, blend);
    rightLeg.hip.rotation.x = THREE.MathUtils.lerp(rightLeg.hip.rotation.x, -0.35, blend);
    rightLeg.knee.rotation.x = THREE.MathUtils.lerp(rightLeg.knee.rotation.x, -1.35, blend);

    // Hands raised slightly in surrender/shock
    leftArm.shoulder.rotation.x = THREE.MathUtils.lerp(leftArm.shoulder.rotation.x, 1.1, blend);
    leftArm.shoulder.rotation.z = THREE.MathUtils.lerp(leftArm.shoulder.rotation.z, -0.45, blend);
    leftArm.elbow.rotation.x = THREE.MathUtils.lerp(leftArm.elbow.rotation.x, 1.15, blend);

    rightArm.shoulder.rotation.x = THREE.MathUtils.lerp(rightArm.shoulder.rotation.x, 1.05, blend);
    rightArm.shoulder.rotation.z = THREE.MathUtils.lerp(rightArm.shoulder.rotation.z, 0.45, blend);
    rightArm.elbow.rotation.x = THREE.MathUtils.lerp(rightArm.elbow.rotation.x, 1.15, blend);
  }

  getHitbox() {
    const height = this.isSliding ? 0.78 : 1.72;
    return {
      minX: this.x - 0.3,
      maxX: this.x + 0.3,
      minY: this.y,
      maxY: this.y + height,
      minZ: -0.26,
      maxZ: 0.26,
    };
  }
}
