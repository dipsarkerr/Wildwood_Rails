# Wildwood Rails — Mobile-Optimized 3D Forest Endless Runner (Three.js)

An original 3D endless runner built with **Three.js** for mobile web browsers, featuring a standard-gauge woodland railway, full-scale steam locomotives & mossy Victorian passenger coaches, a chasing Railway Police Constable, realistic 3D sky & volumetric god-rays, procedural Web Audio sound effects, and mobile 60 FPS optimizations.

## Visual, Audio & Gameplay Highlights

- **Web Audio API Sound & Woodland Ambience (`js/audio.js`):** Procedural forest wind & birdsong ambience, rhythmic gravel-and-sleeper footsteps, lane-switch whooshes, jump & landing thuds, gravel slide skids, ascending coin chimes, magnet power-up chords, approaching steam locomotive whistles, impact crashes, and brass police pea-whistle blasts (with a HUD `🔊 / 🔇` mute button).
- **Chasing Railway Police Constable (`js/police.js`):** Sprints behind the explorer in uniform (peaked cap, brass badge & buttons, truncheon baton). Scraping the side of a train causes a stumble that brings the officer surging onto your heels; getting stuck against any obstacle triggers a 3D apprehension sequence where the officer rushes up and grabs the character.
- **Un-Squashed Athletic Parkour/Baseball Slide (`js/player.js`):** Smoothly reclines into a realistic figure-4 ground slide (extended lead leg, tucked trailing leg, upright head tuck, and gravel dust puffs) with zero vertical pancake squashing.
- **Realistic 3D Atmospheric Sky & Volumetric Light (`js/world.js`):** 3D Rayleigh/Mie sky dome with a solar disc & corona, wispy cirrus streaks, self-shadowed cumulus clouds with golden silver linings, distant woodland mountain ridges, and custom GLSL volumetric light shafts.
- **Full-Scale Standard-Gauge Trains & PBR (`js/obstacles.js`, `js/textures.js`):** `15.2m × 4.42m` steam locomotives with coal tenders, volumetric headlamps, and rising steam puffs; `15.8m × 4.16m` Victorian passenger carriages; 512px PBR textures (`map`, `normalMap`, `roughnessMap`, `aoMap`) + `PCFSoftShadowMap` soft shadows + Contact AO decals + `THREE.InstancedMesh` grass & wildflowers beside all rail lines.

## How to Run Locally

```powershell
cd C:\Users\dip01\.gemini\antigravity\scratch\endless-runner
python -m http.server 8000
```

Open **http://localhost:8000** in your browser (or run `python -m http.server 8000 --bind 0.0.0.0` and open `http://<YOUR-PC-IP>:8000` on your phone over Wi-Fi).

## Replacing the Explorer with Your Own Rigged `.glb` Character

1. Place your `.glb` character inside `assets/` (for example `assets/runner.glb`).
2. In `js/config.js`, set:
   ```js
   CHARACTER_MODEL_URL: './assets/runner.glb',
   CHARACTER_RUN_CLIP: 'Run',
   ```
3. Refresh the browser — `js/player.js` aligns the model's feet to the sleepers, enables shadows, swaps out the procedural explorer, and loops its running animation clip.
