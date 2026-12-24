# NIGHTFOLD — Asset Credits

## Textures (CC0)
Downloaded from Poly Haven (https://polyhaven.com), license CC0 1.0
(https://polyhaven.com/license). 1K JPG maps, stored in `assets/textures/`:

- **Snow 02** — https://polyhaven.com/a/snow_02
  - `snow_02_diff_1k.jpg`, `snow_02_nor_gl_1k.jpg`, `snow_02_rough_1k.jpg`
  - Used on: ground, snowbank curbs.
- **Snow 01** — https://polyhaven.com/a/snow_01
  - `snow_01_diff_1k.jpg`, `snow_01_nor_gl_1k.jpg`, `snow_01_rough_1k.jpg`
  - Used on: road, snow-covered roofs.

## Sound (synthesized, no external assets)
All audio is generated procedurally at runtime with the WebAudio API in
`src/main.js`: wind (filtered noise), snow crunch footsteps (noise bursts),
a distant bell (sine partials), and a music box melody that adds one layer
per echo. No audio files are shipped and no third-party recordings are used.

## Engine
- Three.js 0.170.0 (MIT) via CDN, including the EffectComposer /
  UnrealBloomPass addons for gentle bloom.
