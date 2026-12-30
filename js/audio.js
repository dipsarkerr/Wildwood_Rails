/**
 * Zero-dependency Web Audio API Sound & Woodland Ambience Engine.
 * Synthesizes crisp low-latency sound effects (gravel footsteps, whooshes, jump, gravel slide,
 * coin chimes, magnet chord, distant steam train whistle, police pea-whistle, stumble/capture)
 * plus a gentle forest wind & birdsong ambient bed — with zero external audio downloads.
 */
export class SoundManager {
  constructor() {
    this.ctx = null;
    this.masterGain = null;
    this.ambienceGain = null;
    this.noiseBuffer = null;
    this.muted = this.loadMutePref();
    this.isAmbiencePlaying = false;
    this.birdTimer = 1.5;
    this.footToggle = false;
    this.coinStreak = 0;
    this.lastCoinTime = 0;
  }

  /**
   * Unlocks and initializes the Web Audio context on the first user tap/click/keypress.
   */
  unlock() {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;

      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : 0.82;
      this.masterGain.connect(this.ctx.destination);

      this.noiseBuffer = this.createNoiseBuffer(2.0);
      this.startForestAmbience();
    }

    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  toggleMute() {
    this.muted = !this.muted;
    try {
      localStorage.setItem('wildwood_rails_muted', this.muted ? '1' : '0');
    } catch {
      // Ignore storage restrictions
    }
    this.unlock();
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.muted ? 0 : 0.82, this.ctx.currentTime, 0.03);
    }
    return this.muted;
  }

  loadMutePref() {
    try {
      return localStorage.getItem('wildwood_rails_muted') === '1';
    } catch {
      return false;
    }
  }

  createNoiseBuffer(durationSeconds) {
    const sampleRate = this.ctx.sampleRate;
    const length = Math.floor(sampleRate * durationSeconds);
    const buffer = this.ctx.createBuffer(1, length, sampleRate);
    const data = buffer.getChannelData(0);
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      // Soft pink-ish noise shaping for natural gravel, wind, and steam textures
      b0 = 0.99765 * b0 + white * 0.099046;
      b1 = 0.963 * b1 + white * 0.2965164;
      b2 = 0.57 * b2 + white * 1.0526913;
      data[i] = Math.max(-1, Math.min(1, (b0 + b1 + b2 + white * 0.18) * 0.22));
    }
    return buffer;
  }

  /**
   * Continuous gentle woodland breeze through tree leaves.
   */
  startForestAmbience() {
    if (!this.ctx || this.isAmbiencePlaying) return;
    this.isAmbiencePlaying = true;

    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.loop = true;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 460;
    filter.Q.value = 0.85;

    // Slow breeze swell LFO
    const lfo = this.ctx.createOscillator();
    const lfoGain = this.ctx.createGain();
    lfo.frequency.value = 0.18;
    lfoGain.gain.value = 180;
    lfo.connect(lfoGain);
    lfoGain.connect(filter.frequency);

    this.ambienceGain = this.ctx.createGain();
    this.ambienceGain.gain.value = 0.09;

    src.connect(filter);
    filter.connect(this.ambienceGain);
    this.ambienceGain.connect(this.masterGain);

    src.start();
    lfo.start();
  }

  /**
   * Updates occasional woodland birdsong chirps during active runs.
   */
  update(dt, isPlaying) {
    if (!this.ctx || this.muted) return;

    if (this.ambienceGain) {
      const target = isPlaying ? 0.11 : 0.045;
      this.ambienceGain.gain.setTargetAtTime(target, this.ctx.currentTime, 0.2);
    }

    if (isPlaying) {
      this.birdTimer -= dt;
      if (this.birdTimer <= 0) {
        this.birdTimer = 3.2 + Math.random() * 4.5;
        this.playBirdChirp();
      }
    }
  }

  playBirdChirp() {
    if (!this.ctx || this.muted) return;
    const now = this.ctx.currentTime;
    const notes = 2 + Math.floor(Math.random() * 2);

    for (let i = 0; i < notes; i++) {
      const t0 = now + i * 0.11;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      const baseF = 2300 + Math.random() * 800;
      osc.frequency.setValueAtTime(baseF, t0);
      osc.frequency.exponentialRampToValueAtTime(baseF * 1.28, t0 + 0.05);
      osc.frequency.exponentialRampToValueAtTime(baseF * 0.92, t0 + 0.09);

      gain.gain.setValueAtTime(0.0001, t0);
      gain.gain.linearRampToValueAtTime(0.032, t0 + 0.018);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.095);

      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(t0);
      osc.stop(t0 + 0.1);
    }
  }

  /**
   * Crisp alternating footstep crunch on railway gravel & oak sleepers.
   */
  playFootstep() {
    if (!this.ctx || this.muted) return;
    const now = this.ctx.currentTime;
    this.footToggle = !this.footToggle;

    // Short gravel crunch
    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;

    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = this.footToggle ? 1050 : 920;
    bp.Q.value = 1.4;

    const nGain = this.ctx.createGain();
    nGain.gain.setValueAtTime(0.001, now);
    nGain.gain.linearRampToValueAtTime(0.11, now + 0.008);
    nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.065);

    noise.connect(bp);
    bp.connect(nGain);
    nGain.connect(this.masterGain);
    noise.start(now, Math.random() * 0.8, 0.08);

    // Subtle wooden sleeper thud
    const thud = this.ctx.createOscillator();
    const tGain = this.ctx.createGain();
    thud.type = 'triangle';
    thud.frequency.setValueAtTime(this.footToggle ? 125 : 112, now);
    thud.frequency.exponentialRampToValueAtTime(52, now + 0.055);

    tGain.gain.setValueAtTime(0.09, now);
    tGain.gain.exponentialRampToValueAtTime(0.001, now + 0.06);

    thud.connect(tGain);
    tGain.connect(this.masterGain);
    thud.start(now);
    thud.stop(now + 0.065);
  }

  /**
   * Snappy track-switch air whoosh.
   */
  playLaneSwitch() {
    this.unlock();
    if (!this.ctx || this.muted) return;
    const now = this.ctx.currentTime;

    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.value = 2.0;
    filter.frequency.setValueAtTime(380, now);
    filter.frequency.exponentialRampToValueAtTime(1350, now + 0.055);
    filter.frequency.exponentialRampToValueAtTime(480, now + 0.13);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.22, now + 0.03);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.135);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    src.start(now, Math.random() * 0.5, 0.15);
  }

  /**
   * Athletic jump launch sound.
   */
  playJump() {
    this.unlock();
    if (!this.ctx || this.muted) return;
    const now = this.ctx.currentTime;

    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(175, now);
    osc.frequency.exponentialRampToValueAtTime(490, now + 0.14);

    gain.gain.setValueAtTime(0.18, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);

    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.17);

    this.playLaneSwitch();
  }

  /**
   * Heavy boot landing thud on gravel & timber sleepers.
   */
  playLand() {
    if (!this.ctx || this.muted) return;
    const now = this.ctx.currentTime;

    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(140, now);
    osc.frequency.exponentialRampToValueAtTime(44, now + 0.09);

    gain.gain.setValueAtTime(0.22, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.1);

    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.11);

    this.playFootstep();
  }

  /**
   * Gravel & cloth friction skid when sliding under railway arches.
   */
  playSlide() {
    this.unlock();
    if (!this.ctx || this.muted) return;
    const now = this.ctx.currentTime;

    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.value = 1.1;
    filter.frequency.setValueAtTime(1450, now);
    filter.frequency.exponentialRampToValueAtTime(520, now + 0.46);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.24, now + 0.03);
    gain.gain.setValueAtTime(0.18, now + 0.22);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.48);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    src.start(now, 0.1, 0.5);
  }

  /**
   * Sparkling golden star coin chime with ascending streak pitch.
   */
  playCoin() {
    if (!this.ctx || this.muted) return;
    const now = this.ctx.currentTime;

    if (now - this.lastCoinTime < 0.45) {
      this.coinStreak = Math.min(10, this.coinStreak + 1);
    } else {
      this.coinStreak = 0;
    }
    this.lastCoinTime = now;

    const semitoneBoost = Math.pow(2, (this.coinStreak * 0.7) / 12);
    const f1 = 987.77 * semitoneBoost; // B5
    const f2 = 1318.51 * semitoneBoost; // E6

    for (const [freq, delay, dur] of [
      [f1, 0, 0.12],
      [f2, 0.045, 0.22],
    ]) {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + delay);

      gain.gain.setValueAtTime(0.001, now + delay);
      gain.gain.linearRampToValueAtTime(0.17, now + delay + 0.008);
      gain.gain.exponentialRampToValueAtTime(0.0008, now + delay + dur);

      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(now + delay);
      osc.stop(now + delay + dur + 0.01);
    }
  }

  /**
   * Shimmering rising chord for Horseshoe Magnet power-up pickup.
   */
  playMagnet() {
    if (!this.ctx || this.muted) return;
    const now = this.ctx.currentTime;
    const notes = [523.25, 659.25, 783.99, 1046.5];

    notes.forEach((freq, i) => {
      const t0 = now + i * 0.055;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, t0);

      gain.gain.setValueAtTime(0.001, t0);
      gain.gain.linearRampToValueAtTime(0.18, t0 + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.001, t0 + 0.32);

      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(t0);
      osc.stop(t0 + 0.34);
    });
  }

  /**
   * Vintage multi-chime steam locomotive whistle when a locomotive approaches ahead.
   */
  playTrainWhistle() {
    if (!this.ctx || this.muted) return;
    const now = this.ctx.currentTime;
    const chord = [293.66, 369.99, 440.0]; // Warm D-major steam whistle triad

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 1350;
    filter.connect(this.masterGain);

    for (const freq of chord) {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(freq * 0.98, now);
      osc.frequency.linearRampToValueAtTime(freq, now + 0.08);

      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.042, now + 0.09);
      gain.gain.setValueAtTime(0.038, now + 0.42);
      gain.gain.exponentialRampToValueAtTime(0.0008, now + 0.72);

      osc.connect(gain);
      gain.connect(filter);
      osc.start(now);
      osc.stop(now + 0.74);
    }
  }

  /**
   * Authentic British/Victorian brass constable pea-whistle ("TWEEEET!").
   */
  playPoliceWhistle(doubleBlast = false) {
    this.unlock();
    if (!this.ctx || this.muted) return;
    const now = this.ctx.currentTime;

    const blasts = doubleBlast
      ? [
          [0, 0.16],
          [0.21, 0.36],
        ]
      : [[0, 0.34]];

    for (const [offset, duration] of blasts) {
      const t0 = now + offset;
      const carrier = this.ctx.createOscillator();
      const peaLfo = this.ctx.createOscillator();
      const peaDepth = this.ctx.createGain();
      const gain = this.ctx.createGain();

      carrier.type = 'sine';
      carrier.frequency.setValueAtTime(2680, t0);
      carrier.frequency.linearRampToValueAtTime(2820, t0 + 0.04);

      // Rapid 42 Hz rolling pea-whistle trill modulation
      peaLfo.type = 'sine';
      peaLfo.frequency.value = 42;
      peaDepth.gain.value = 135;
      peaLfo.connect(peaDepth);
      peaDepth.connect(carrier.frequency);

      gain.gain.setValueAtTime(0.001, t0);
      gain.gain.linearRampToValueAtTime(0.16, t0 + 0.025);
      gain.gain.setValueAtTime(0.15, t0 + duration - 0.05);
      gain.gain.exponentialRampToValueAtTime(0.0008, t0 + duration);

      carrier.connect(gain);
      gain.connect(this.masterGain);

      carrier.start(t0);
      peaLfo.start(t0);
      carrier.stop(t0 + duration + 0.01);
      peaLfo.stop(t0 + duration + 0.01);
    }
  }

  /**
   * Heavy crash / stumble impact sound when hitting or scraping a train or barrier.
   */
  playImpact(heavy = true) {
    if (!this.ctx || this.muted) return;
    const now = this.ctx.currentTime;

    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(heavy ? 135 : 165, now);
    osc.frequency.exponentialRampToValueAtTime(34, now + (heavy ? 0.28 : 0.16));

    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 420;

    gain.gain.setValueAtTime(heavy ? 0.36 : 0.24, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + (heavy ? 0.3 : 0.18));

    osc.connect(lp);
    lp.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.32);

    // Metallic/timber crunch burst
    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    const nGain = this.ctx.createGain();
    nGain.gain.setValueAtTime(heavy ? 0.28 : 0.18, now);
    nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
    noise.connect(nGain);
    nGain.connect(this.masterGain);
    noise.start(now, 0, 0.22);
  }
}
