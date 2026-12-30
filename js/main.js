import * as THREE from 'three';
import { CONFIG } from './config.js?v=rigged2';
import { createGameTextures } from './textures.js';
import { World } from './world.js';
import { Player } from './player.js?v=rigged2';
import { PoliceChaser } from './police.js';
import { ObstacleManager } from './obstacles.js';
import { Controls } from './controls.js';
import { SoundManager } from './audio.js';

const BEST_SCORE_STORAGE_KEY = 'wildwood_rails_best_score';

class Game {
  constructor() {
    // DOM references
    this.container = document.getElementById('game-container');
    this.canvas = document.getElementById('game-canvas');
    this.scoreEl = document.getElementById('score-value');
    this.distanceEl = document.getElementById('distance-value');
    this.multiplierEl = document.getElementById('multiplier-value');
    this.coinsEl = document.getElementById('coins-value');
    this.magnetMeterEl = document.getElementById('magnet-meter');
    this.magnetFillEl = document.getElementById('magnet-fill');
    this.pauseBtn = document.getElementById('pause-btn');
    this.soundBtn = document.getElementById('sound-btn');
    this.viewToggleBtn = document.getElementById('view-toggle-btn');
    this.glbInput = document.getElementById('glb-file-input');
    this.charStatusEl = document.getElementById('character-status');

    this.finalScoreEl = document.getElementById('final-score');
    this.finalBestEl = document.getElementById('final-best');
    this.finalDistanceEl = document.getElementById('final-distance');
    this.finalCoinsEl = document.getElementById('final-coins');

    this.startScreen = document.getElementById('start-screen');
    this.pauseScreen = document.getElementById('pause-screen');
    this.gameOverScreen = document.getElementById('gameover-screen');

    // Full Native Retina / High-DPI resolution on mobile & desktop (1080p / 1440p+)
    this.isMobileDevice =
      (navigator.maxTouchPoints || 0) > 0 || window.matchMedia('(max-width: 820px)').matches;
    this.maxTargetDpr = this.isMobileDevice ? CONFIG.MOBILE_MAX_DPR : CONFIG.DESKTOP_MAX_DPR;
    this.currentDpr = Math.min(window.devicePixelRatio || 1, this.maxTargetDpr);

    // Gameplay state: 'START' | 'PLAYING' | 'PAUSED' | 'CAUGHT' | 'GAMEOVER'
    this.state = 'START';
    this.speed = CONFIG.START_SPEED;
    this.rawDistance = 0;
    this.meters = 0;
    this.rawScore = 0;
    this.score = 0;
    this.multiplier = 1;
    this.coins = 0;
    this.magnetTimer = 0;
    this.bestScore = this.loadBestScore();
    this.shakeTimer = 0;
    this.caughtSequenceTimer = 0;
    this.stumbleCooldown = 0;

    // Sound & ambience engine
    this.sound = new SoundManager();
    this.syncSoundButtonIcon();

    this.initThree();

    // Generate 512px PBR textures, AO maps & PMREM forest canopy IBL once
    this.textures = createGameTextures(this.renderer);

    // Build 3-track forest railway, explorer character, chasing police officer, and trains/coins
    // Keep crisp 2048x2048 soft shadow map on both mobile and desktop for sharp rail & canopy shadows
    this.world = new World(this.scene, this.textures);

    this.player = new Player(this.scene, this.textures, {
      onFootstep: () => this.sound.playFootstep(),
      onLand: () => this.sound.playLand(),
    });
    if (this.player.readyPromise && this.charStatusEl) {
      this.charStatusEl.textContent = `Loading ${CONFIG.CHARACTER_NAME || '3D Character'}...`;
      this.player.readyPromise.then((res) => {
        if (res && res.ok && this.charStatusEl) {
          this.charStatusEl.classList.add('loaded');
          this.charStatusEl.textContent = res.animated
            ? `Main Character: ${res.name} (Rigged 3D Humanoid — Run, Jump & Slide active)`
            : `Main Character: ${res.name} (2K PBR 3D Model loaded)`;
        }
      });
    }
    this.police = new PoliceChaser(this.scene, this.textures);
    this.obstacles = new ObstacleManager(this.scene, this.textures);
    this.obstacles.reset(true);

    this.initUIAndControls();
    this.handleResize();
    window.addEventListener('resize', () => this.handleResize());
    if (window.visualViewport) {
      window.visualViewport.addEventListener('resize', () => this.handleResize());
    }
    if (typeof ResizeObserver !== 'undefined') {
      new ResizeObserver(() => this.handleResize()).observe(this.container);
    }

    this.clock = new THREE.Clock();
    this.renderer.setAnimationLoop(() => this.tick());
  }

  initThree() {
    this.scene = new THREE.Scene();

    const aspect = this.container.clientWidth / Math.max(1, this.container.clientHeight);
    this.camera = new THREE.PerspectiveCamera(64, aspect, 0.2, 175);
    this.camera.position.set(0, 4.45, 9.8);
    this.camera.lookAt(0, 1.7, -16);

    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      antialias: true, // Always enable hardware MSAA so rails, wires & foliage stay razor-sharp on mobile
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(this.currentDpr);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.06;
  }

  syncSoundButtonIcon() {
    if (!this.soundBtn) return;
    this.soundBtn.innerHTML = this.sound.muted ? '&#128263;' : '&#128266;';
    this.soundBtn.title = this.sound.muted ? 'Unmute Sound' : 'Mute Sound';
  }

  initUIAndControls() {
    document.getElementById('start-btn').addEventListener('click', () => this.startRun());
    document.getElementById('restart-btn').addEventListener('click', () => this.startRun());
    document.getElementById('hud-restart-btn').addEventListener('click', () => this.startRun());
    document.getElementById('pause-restart-btn').addEventListener('click', () => this.startRun());
    document.getElementById('resume-btn').addEventListener('click', () => this.togglePause());
    this.pauseBtn.addEventListener('click', () => this.togglePause());

    if (this.soundBtn) {
      this.soundBtn.addEventListener('click', () => {
        this.sound.toggleMute();
        this.syncSoundButtonIcon();
      });
    }

    if (this.viewToggleBtn) {
      this.viewToggleBtn.addEventListener('click', () => {
        const isWide = this.container.classList.toggle('wide-mode');
        this.viewToggleBtn.textContent = isWide ? 'Portrait View' : 'Wide View';
        requestAnimationFrame(() => this.handleResize());
        setTimeout(() => this.handleResize(), 240);
      });
    }

    // 1-Click & Drag-and-Drop Meshy .glb Character Loader
    const handleGLBFile = async (file) => {
      if (!file) return;
      if (this.charStatusEl) {
        this.charStatusEl.textContent = `Loading "${file.name}"...`;
      }
      const blobUrl = URL.createObjectURL(file);
      const res = await this.player.loadGLBCharacter(blobUrl, file.name);
      if (this.charStatusEl) {
        if (res && res.ok) {
          this.charStatusEl.classList.add('loaded');
          this.charStatusEl.textContent = res.animated
            ? `Loaded "${file.name}" (rigged animation active!)`
            : `Loaded "${file.name}" (using procedural sprint motion — tip: export with Run animation in Meshy for full limb animation)`;
        } else {
          this.charStatusEl.textContent = `Could not load "${file.name}". Make sure it is a valid .glb file.`;
        }
      }
    };

    if (this.glbInput) {
      this.glbInput.addEventListener('change', (e) => {
        const file = e.target.files && e.target.files[0];
        if (file) handleGLBFile(file);
      });
    }

    window.addEventListener('dragover', (e) => e.preventDefault());
    window.addEventListener('drop', (e) => {
      e.preventDefault();
      const file = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
      if (file && /\.(glb|gltf)$/i.test(file.name)) {
        handleGLBFile(file);
      }
    });

    this.controls = new Controls({
      canvas: this.canvas,
      buttons: {
        left: document.getElementById('btn-left'),
        right: document.getElementById('btn-right'),
        jump: document.getElementById('btn-jump'),
        slide: document.getElementById('btn-slide'),
      },
      onLeft: () => {
        if (this.state === 'PLAYING' && this.player.moveLeft()) {
          this.sound.playLaneSwitch();
        }
      },
      onRight: () => {
        if (this.state === 'PLAYING' && this.player.moveRight()) {
          this.sound.playLaneSwitch();
        }
      },
      onJump: () => {
        if (this.state === 'PLAYING' && this.player.jump()) {
          this.sound.playJump();
        }
      },
      onSlide: () => {
        if (this.state === 'PLAYING' && this.player.slide()) {
          this.sound.playSlide();
        }
      },
      onQuickStart: () => {
        if (this.state === 'START' || this.state === 'GAMEOVER') {
          this.startRun();
          return true;
        }
        return false;
      },
      onPauseToggle: () => this.togglePause(),
    });
  }

  handleResize() {
    const width = this.container.clientWidth;
    const height = Math.max(1, this.container.clientHeight);
    const aspect = width / height;

    if (aspect < 0.52) {
      this.camera.fov = 72;
    } else if (aspect < 0.8) {
      this.camera.fov = 66;
    } else {
      this.camera.fov = 58;
    }

    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();

    // Always track live native devicePixelRatio so mobile renders at true full-screen Retina resolution
    this.currentDpr = Math.min(window.devicePixelRatio || 1, this.maxTargetDpr);
    this.renderer.setPixelRatio(this.currentDpr);
    this.renderer.setSize(width, height, false);
  }

  startRun() {
    this.sound.unlock();
    this.sound.playPoliceWhistle(true);

    this.state = 'PLAYING';
    this.speed = CONFIG.START_SPEED;
    this.rawDistance = 0;
    this.meters = 0;
    this.rawScore = 0;
    this.score = 0;
    this.multiplier = 1;
    this.coins = 0;
    this.magnetTimer = 0;
    this.shakeTimer = 0;
    this.caughtSequenceTimer = 0;
    this.stumbleCooldown = 0;

    this.scoreEl.textContent = '000000';
    this.distanceEl.textContent = '0000';
    this.multiplierEl.textContent = 'x1';
    this.coinsEl.textContent = '0';
    this.pauseBtn.innerHTML = '&#10074;&#10074;';
    this.updateMagnetHUD();

    this.player.reset();
    this.police.reset(true);
    this.obstacles.reset(true);

    this.startScreen.classList.add('hidden');
    this.pauseScreen.classList.add('hidden');
    this.gameOverScreen.classList.add('hidden');
    this.clock.getDelta();
  }

  togglePause() {
    if (this.state === 'PLAYING') {
      this.state = 'PAUSED';
      this.pauseBtn.innerHTML = '&#9654;';
      this.pauseScreen.classList.remove('hidden');
    } else if (this.state === 'PAUSED') {
      this.sound.unlock();
      this.state = 'PLAYING';
      this.pauseBtn.innerHTML = '&#10074;&#10074;';
      this.pauseScreen.classList.add('hidden');
      this.clock.getDelta();
    }
  }

  /**
   * Begins the 3D Police Apprehension sequence when the character gets stuck!
   */
  triggerPoliceCapture() {
    if (this.state === 'CAUGHT' || this.state === 'GAMEOVER') return;

    this.state = 'CAUGHT';
    this.caughtSequenceTimer = 1.25;
    this.shakeTimer = 0.34;

    this.sound.playImpact(true);
    this.sound.playPoliceWhistle(true);

    this.player.triggerCaught();
    this.police.triggerCapture();
  }

  showGameOverScreen() {
    this.state = 'GAMEOVER';

    if (this.score > this.bestScore) {
      this.bestScore = this.score;
      this.saveBestScore(this.bestScore);
    }

    this.finalScoreEl.textContent = this.score.toLocaleString();
    this.finalBestEl.textContent = this.bestScore.toLocaleString();
    this.finalDistanceEl.textContent = `${this.meters} m`;
    this.finalCoinsEl.textContent = String(this.coins);
    this.gameOverScreen.classList.remove('hidden');
  }

  updateMagnetHUD() {
    if (this.magnetTimer > 0) {
      this.magnetMeterEl.classList.add('active');
      const pct = Math.max(0, Math.min(100, (this.magnetTimer / CONFIG.MAGNET_DURATION) * 100));
      this.magnetFillEl.style.width = `${pct.toFixed(1)}%`;
    } else {
      this.magnetMeterEl.classList.remove('active');
      this.magnetFillEl.style.width = '0%';
    }
  }

  tick() {
    const dt = Math.min(this.clock.getDelta(), 0.05);
    this.sound.update(dt, this.state === 'PLAYING');

    if (this.state === 'PLAYING') {
      this.speed = Math.min(CONFIG.MAX_SPEED, this.speed + CONFIG.SPEED_ACCELERATION * dt);
      if (this.stumbleCooldown > 0) {
        this.stumbleCooldown = Math.max(0, this.stumbleCooldown - dt);
      }

      if (this.magnetTimer > 0) {
        this.magnetTimer = Math.max(0, this.magnetTimer - dt);
        this.updateMagnetHUD();
      }

      this.world.update(dt, this.speed);
      this.player.update(dt, this.speed, true);
      this.police.update(dt, this.speed, this.player, true);

      const { coinsCollected, magnetCollected, locomotiveWhistle } = this.obstacles.update(
        dt,
        this.speed,
        this.player,
        this.magnetTimer > 0
      );

      if (locomotiveWhistle) {
        this.sound.playTrainWhistle();
      }

      if (magnetCollected) {
        this.magnetTimer = CONFIG.MAGNET_DURATION;
        this.updateMagnetHUD();
        this.sound.playMagnet();
      }

      this.rawDistance += this.speed * dt * 0.72;
      const nextMeters = Math.floor(this.rawDistance);
      if (nextMeters !== this.meters) {
        this.meters = nextMeters;
        this.distanceEl.textContent = String(this.meters).padStart(4, '0');

        const nextMult = Math.min(32, 1 + Math.floor(this.meters / 180));
        if (nextMult !== this.multiplier) {
          this.multiplier = nextMult;
          this.multiplierEl.textContent = `x${this.multiplier}`;
        }
      }

      if (coinsCollected > 0) {
        this.coins += coinsCollected;
        this.coinsEl.textContent = String(this.coins);
        this.rawScore += coinsCollected * CONFIG.COIN_SCORE_BONUS * this.multiplier;
        this.sound.playCoin();
      }

      this.rawScore += this.speed * dt * 1.4 * this.multiplier;
      const nextScore = Math.floor(this.rawScore);
      if (nextScore !== this.score) {
        this.score = nextScore;
        this.scoreEl.textContent = String(this.score).padStart(6, '0');
      }

      // Check obstacle collisions (side-scrape stumble vs stuck head-on)
      const hit = this.obstacles.checkCollision(this.player.getHitbox());
      if (hit) {
        if (hit.kind === 'side_stumble' && this.stumbleCooldown <= 0) {
          if (this.police.isCloseBehind()) {
            // Stumbling again while the Police Officer is right on your heels -> Caught!
            this.triggerPoliceCapture();
          } else {
            // First side-scrape: bounce back into safe lane as Police Officer surges up behind you!
            this.stumbleCooldown = 0.65;
            this.shakeTimer = 0.24;
            this.player.triggerSideStumble();
            this.police.triggerHotPursuit();
            this.sound.playImpact(false);
            this.sound.playPoliceWhistle(false);
          }
        } else if (hit.kind === 'stuck') {
          // Character stuck on obstacle -> Police Officer rushes in and grabs him!
          this.triggerPoliceCapture();
        }
      }
    } else if (this.state === 'CAUGHT') {
      // Animate the stuck explorer & the Police Officer rushing up to grab him before showing Game Over
      this.world.windUniform.value += dt;
      this.player.update(dt, 0, true);
      this.police.update(dt, 0, this.player, true);

      this.caughtSequenceTimer -= dt;
      if (this.caughtSequenceTimer <= 0) {
        this.showGameOverScreen();
      }
    } else if (this.state === 'START') {
      this.world.windUniform.value += dt;
      this.obstacles.elapsedTime += dt;
      for (const obs of this.obstacles.activeObstacles) {
        if (obs.type === 'locomotive' && obs.mesh.userData.steamPuffs) {
          const puffs = obs.mesh.userData.steamPuffs;
          for (let p = 0; p < puffs.length; p++) {
            const puff = puffs[p];
            const cycle = (this.obstacles.elapsedTime * 0.7 + p / puffs.length) % 1.0;
            puff.position.y = 4.48 + cycle * 1.85;
            puff.position.z = 5.25 - cycle * 1.2;
            puff.scale.setScalar(0.65 + cycle * 1.35);
          }
        }
      }
      this.player.update(dt, 0, false);
      this.police.update(dt, 0, this.player, false);
    }

    if (this.state !== 'PAUSED') {
      this.updateCamera(dt);
    }

    this.renderer.render(this.scene, this.camera);
  }

  updateCamera(dt) {
    const isCaptureView = this.state === 'CAUGHT' || this.state === 'GAMEOVER';
    const targetCamX = this.player.x * (isCaptureView ? 0.55 : 0.42);
    const targetCamY = isCaptureView ? 3.65 : 4.45 + this.player.y * 0.24;
    const targetCamZ = isCaptureView ? 7.4 : 9.8;

    this.camera.position.x = THREE.MathUtils.lerp(this.camera.position.x, targetCamX, 8 * dt);
    this.camera.position.y = THREE.MathUtils.lerp(this.camera.position.y, targetCamY, 8 * dt);
    this.camera.position.z = THREE.MathUtils.lerp(this.camera.position.z, targetCamZ, 6 * dt);

    if (this.shakeTimer > 0) {
      this.shakeTimer = Math.max(0, this.shakeTimer - dt);
      const amt = this.shakeTimer * 0.75;
      this.camera.position.x += (Math.random() - 0.5) * amt;
      this.camera.position.y += (Math.random() - 0.5) * amt;
    }

    const lookZ = isCaptureView ? -4.5 : -16;
    const lookY = isCaptureView ? 1.35 : 1.7;
    this.camera.lookAt(this.player.x * 0.3, lookY, lookZ);
  }

  loadBestScore() {
    try {
      const saved = Number(localStorage.getItem(BEST_SCORE_STORAGE_KEY));
      return Number.isFinite(saved) && saved > 0 ? Math.floor(saved) : 0;
    } catch {
      return 0;
    }
  }

  saveBestScore(value) {
    try {
      localStorage.setItem(BEST_SCORE_STORAGE_KEY, String(value));
    } catch {
      // Ignore restricted storage environments
    }
  }
}

window.addEventListener('DOMContentLoaded', () => {
  new Game();
});
