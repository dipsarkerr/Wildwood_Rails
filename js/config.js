/**
 * Central game configuration for Wildwood Rails.
 * Uses realistic standard-gauge railway proportions (1.44m rail gauge, 3.2m track spacing,
 * ~4.3m tall locomotives & passenger carriages relative to our 1.68m human runner).
 */
export const CONFIG = {
  // Three realistic standard-gauge railway tracks: Left (-3.2), Center (0), Right (+3.2)
  LANE_WIDTH: 3.2,
  LANES: [-3.2, 0, 3.2],
  RAIL_GAUGE_HALF: 0.72, // 1.44m standard railway gauge between rails

  // Forward running speed (units/meters per second)
  START_SPEED: 18.5,
  MAX_SPEED: 36,
  SPEED_ACCELERATION: 0.36,

  // Player movement & jump/slide physics
  LANE_SWITCH_SPEED: 15.0,
  JUMP_FORCE: 12.6,
  GRAVITY: -32,
  FAST_FALL_SPEED: -26,
  SLIDE_DURATION: 0.64,

  // Collectibles & power-ups
  COIN_SCORE_BONUS: 25,
  MAGNET_DURATION: 8.0,
  MAGNET_PULL_RADIUS: 13.5,

  // Spawning range along Z (extended horizon for full-size 15m trains emerging from mist)
  SPAWN_Z: -122,
  DESPAWN_Z: 22,

  // Native High-DPI / Retina resolution settings (up to 3x DPR for full 1080p/1440p mobile clarity)
  MOBILE_MAX_DPR: 3.0,
  DESKTOP_MAX_DPR: 3.0,

  // ---------------------------------------------------------------------------
  // Main Rigged & Animated 3D Character (.glb)
  // Configured to load rigged Humano_Posed_2608-000-Woman_01 (15-bone armature + 2K PBR)
  // ---------------------------------------------------------------------------
  CHARACTER_MODEL_URL: './assets/humano_woman_2608.glb?v=rigged2',
  CHARACTER_NAME: 'Humano Woman 2608',
  CHARACTER_IDLE_CLIP: 'Idle',
  CHARACTER_RUN_CLIP: 'Run',
  CHARACTER_JUMP_CLIP: 'Jump',
  CHARACTER_SLIDE_CLIP: 'Slide',
  CHARACTER_CAUGHT_CLIP: 'Caught',
  CHARACTER_SCALE: 1.0,
  CHARACTER_ROTATION_Y: Math.PI,
};
