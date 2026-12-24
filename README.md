# NIGHTFOLD — Hollow Street (Step 2: Atmosphere)

A browser-based 3D stealth-puzzle prototype built with JavaScript and Three.js. This first build contains the grey-box street, one 75-second time loop, deterministic echo recordings, lantern-cone detection, a pressure plate/gate, and three gift drop points.

## Run it

The project uses a pinned Three.js ES module from jsDelivr. It needs an internet connection to load Three.js and the optional Google Fonts. No build step or backend is required.

1. Extract `nightfold-step1.zip`.
2. Open the `nightfold-step1` folder.
3. On Windows, double-click `run-nightfold.bat`. It starts the local server and opens the game in your browser.
4. Select **BEGIN NIGHT**.

**Manual method:** open a terminal in the project folder and run `py -m http.server 8000` (or `python -m http.server 8000`). Then visit <http://localhost:8000>.

Do not double-click `index.html` to open it as a `file://` URL. Browsers block JavaScript ES modules in that mode. The start screen now displays a warning when it detects this mistake.

## Controls

- **WASD** or **Arrow keys** — move
- **Shift** — run
- **E** — deliver a gift when close to its marker
- **R** — restart after being caught or after clearing the level
- Touch devices — on-screen directional pad, run, and deliver controls

## Step 1 systems

- **Fixed-step simulation:** gameplay advances at 30 ticks per second. Each 75-second segment records 2,250 player states.
- **Exact echo playback:** a run stores position, facing direction, and run state per tick. On rewind, the stored states are replayed in order. Echoes do not re-simulate movement physics.
- **Lantern detection:** each echo checks range, cone angle, and line of sight against building blockers. Entering a visible echo cone fails the level.
- **Echo pressure:** echoes replay over the same timeline and can press the street plate. The plate opens the gate for a short window; the player can also press it.
- **Delivery:** approach each of the three gift markers and press **E**. Deliveries persist across rewinds within the level.
- **Local progress:** delivered gifts and completed echo tapes are saved in `localStorage` under `nightfold.step1.hollowStreet`. After a refresh, the game resumes at the start of the current 75-second segment with saved deliveries and echoes; movement from the interrupted segment is not retained.

## Included and not included

This is intentionally Step 1 only. It does not yet include final PBR materials, authored snow gusts, persistent footprints, dog AI, sound, all five story levels, Endless Night, Daily Route, or Witness mode. Those belong to later build steps.

The street, houses, courier, gifts, gate, plate, snow points, and echo visuals are generated from Three.js geometry in code. There are no downloaded models, textures, HDRIs, animations, or sound files in this step.

## Credits and licences

- **Three.js 0.170.0** — loaded from the pinned jsDelivr package URL in `index.html`. Three.js is distributed under the MIT License: <https://github.com/mrdoob/three.js/blob/r170/LICENSE>.
- **DM Mono** and **Manrope** — optional Google Fonts loaded by `index.html`; their upstream families are distributed under the SIL Open Font License. The game falls back to system fonts if the font request is unavailable.
- All game geometry and prototype visuals — generated in this project; no third-party art assets used.

## Performance notes

The renderer caps device pixel ratio at 1.7 and uses a 1,024-square directional shadow map. If performance is poor on a low-end device, disable hardware-heavy browser tabs and test in a current Chrome, Edge, or Firefox build. A user-facing quality toggle is planned for the later polish step.

## Step 2: atmosphere

Step 2 changes presentation only. Movement, the 75-second loop, 3-second
grace, 0.7-second warning meter, lantern detection and the level layout are
unchanged from Step 1.

- Moonlit blue night, warm emissive windows with light spill, soft shadows,
  light fog and gentle bloom (UnrealBloomPass).
- Snow-covered ground, road and roofs use CC0 PBR textures from Poly Haven
  (Snow 01 / Snow 02, 1K diffuse/normal/roughness in `assets/textures/`).
  See `CREDITS.md`.
- Falling snow, and footprints that stay behind the courier. Running leaves
  bigger, darker prints.
- Procedural WebAudio sound (no audio files): wind, snow-crunch footsteps,
  a distant bell, and a music box that adds one layer per echo. Sound starts
  after BEGIN NIGHT and can be muted with the SOUND toggle.
- Buildings fade when they hide the courier, an echo, the pressure plate or
  a gift. The whole level fits on screen at any aspect ratio, and the
  courier has a faint pale outline plus a warm ground ring.
- QUALITY HIGH/LOW toggle: LOW turns bloom off, lowers pixel ratio, halves
  shadow resolution and reduces snowfall, for a steady 60 fps on weaker GPUs.
