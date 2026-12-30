import * as THREE from "three";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";

// NIGHTFOLD — Step 2: atmosphere over the Step 1 simulation.
// Movement, timing, detection and layout are unchanged from Step 1.
// Simulation runs at 30 fixed steps per second; rendering is independent.

const THREE_VERSION = "0.170.0";
const STEP_HZ = 30;
const FIXED_DT = 1 / STEP_HZ;
const LOOP_SECONDS = 75;
const LOOP_TICKS = STEP_HZ * LOOP_SECONDS;
const PLAYER_START = new THREE.Vector2(-11.2, 0);
const PLAYER_RADIUS = 0.34;
const VISION_RANGE = 7.0;
const VISION_HALF_ANGLE = 0.48;
const STORAGE_KEYS = { 1: "nightfold.step1.hollowStreet", 2: "nightfold.level2.frozenHarbour.v2", 3: "nightfold.level3.blackout", 4: "nightfold.level4.clocktower" };
const BLACKOUT_LAMP_RANGE = 10.5;
const BLACKOUT_DARK_RANGE = 4.8;
let currentLevel = 1;
function storageKey() { return STORAGE_KEYS[currentLevel]; }
const GRACE_TICKS = STEP_HZ * 3;
const WARNING_TICKS = Math.round(STEP_HZ * 0.7);

const canvas = document.querySelector("#game-canvas");
const shell = document.querySelector("#game-shell");
const hud = document.querySelector("#hud");
const timeReadout = document.querySelector("#time-readout");
const echoCountReadout = document.querySelector("#echo-count");
const giftReadout = document.querySelector("#gift-readout");
const playHint = document.querySelector("#play-hint");
const startScreen = document.querySelector("#start-screen");
const caughtScreen = document.querySelector("#caught-screen");
const clearScreen = document.querySelector("#clear-screen");
const touchUI = document.querySelector("#touch-ui");
const toast = document.querySelector("#toast");
const warningMeter = document.querySelector("#warning-meter");
const warningFill = document.querySelector("#warning-fill");
const caughtMessage = document.querySelector("#caught-message");
const qualityButton = document.querySelector("#quality-button");
const soundButton = document.querySelector("#sound-button");
const levelNameEls = document.querySelectorAll(".level-name, .result-kicker");

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x0a1524);
scene.fog = new THREE.FogExp2(0x101f33, 0.011);

const camera = new THREE.OrthographicCamera(-16, 16, 10, -10, 0.1, 100);
camera.position.set(15, 22, 18);
camera.lookAt(0, 0, 0);

const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: "high-performance" });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.7));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;

// Gentle bloom: only the warm windows, lanterns and gifts should glow.
const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
const bloomPass = new UnrealBloomPass(new THREE.Vector2(window.innerWidth, window.innerHeight), 0.38, 0.65, 0.82);
composer.addPass(bloomPass);
composer.addPass(new OutputPass());
const QUALITY_STORAGE_KEY = "nightfold.quality";
const isPhone = window.matchMedia("(pointer: coarse)").matches
  || Math.min(window.innerWidth, window.innerHeight) <= 600;
function initialQualityHigh() {
  try {
    const saved = localStorage.getItem(QUALITY_STORAGE_KEY);
    if (saved === "high") return true;
    if (saved === "low") return false;
  } catch (error) { /* storage unavailable: fall through to device default */ }
  return !isPhone;
}
let qualityHigh = initialQualityHigh();

const hemi = new THREE.HemisphereLight(0x8fb0d8, 0x1a2a3d, 1.25);
scene.add(hemi);
const moon = new THREE.DirectionalLight(0xb4d0f0, 2.3);
moon.position.set(-8, 18, 9);
moon.castShadow = true;
moon.shadow.mapSize.set(2048, 2048);
moon.shadow.camera.left = -18;
moon.shadow.camera.right = 18;
moon.shadow.camera.top = 18;
moon.shadow.camera.bottom = -18;
moon.shadow.bias = -0.00025;
scene.add(moon);

function snowPbr(asset, repeatX, repeatY, tint) {
  const loader = new THREE.TextureLoader();
  const load = (suffix, srgb) => {
    const tex = loader.load(`./assets/textures/${asset}_${suffix}_1k.jpg`);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repeatX, repeatY);
    tex.anisotropy = 4;
    if (srgb) tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  };
  return new THREE.MeshStandardMaterial({
    color: tint,
    map: load("diff", true),
    normalMap: load("nor_gl", false),
    roughnessMap: load("rough", false),
    roughness: 1,
  });
}

const materials = {
  snow: snowPbr("snow_02", 9, 7, 0xb9cfe2),
  road: snowPbr("snow_01", 10, 3, 0x7d95ad),
  roadEdge: snowPbr("snow_02", 12, 1, 0xa9c0d4),
  house: new THREE.MeshStandardMaterial({ color: 0x415a73, roughness: 0.92 }),
  roof: snowPbr("snow_01", 2, 2, 0xb4cbdf),
  door: new THREE.MeshStandardMaterial({ color: 0x1c2a38, roughness: 0.9 }),
  window: new THREE.MeshStandardMaterial({ color: 0xffc37a, emissive: 0xff9a3c, emissiveIntensity: 1.9, roughness: 0.5 }),
  dark: new THREE.MeshStandardMaterial({ color: 0x15212c, roughness: 0.8 }),
  gate: new THREE.MeshStandardMaterial({ color: 0x70828e, roughness: 0.8, metalness: 0.12 }),
  plate: new THREE.MeshStandardMaterial({ color: 0x8b6e50, emissive: 0x5c3820, emissiveIntensity: 0.24, roughness: 0.88 }),
  gift: new THREE.MeshStandardMaterial({ color: 0xc78a55, emissive: 0x6b3516, emissiveIntensity: 0.38, roughness: 0.72 }),
  giftRibbon: new THREE.MeshStandardMaterial({ color: 0xe4c89f, roughness: 0.58 }),
};

const blockers = [];
const visionBlockers = [];
const houseRoots = [];
const giftTargets = [];
const echoes = [];
const keys = new Set();
const raycaster = new THREE.Raycaster();
const tempVecA = new THREE.Vector3();
const tempVecB = new THREE.Vector3();
const tempBlockPos = new THREE.Vector3();

let gameState = "title";
let accumulator = 0;
let previousTime = performance.now();
let loopTick = 0;
let activeTape = [];
let delivered = 0;
let gateOpenUntil = 0;
let gateOpen = false;
let toastTimer = 0;
let player;
let playerModel;
let gateMesh;
let plateMesh;
let gateLight;
let lastRunWasCaught = false;
let warningTicks = 0;
let warningEcho = null;
let lampOn = true;

const LEVELS = {
  1: { name: "HOLLOW STREET", gifts: [
    { x: -6.35, z: -4.55, label: "A" }, { x: -2.45, z: 4.55, label: "B" }, { x: 7.10, z: -4.55, label: "C" },
  ], plate: new THREE.Vector2(-0.35, 2.05) },
  2: { name: "FROZEN HARBOUR", gifts: [], plate: new THREE.Vector2(5.5, -6.0) },
  3: { name: "BLACKOUT", gifts: [
    { x: -6.35, z: -4.55, label: "A" }, { x: 7.10, z: 4.55, label: "B" }, { x: 10.60, z: -4.55, label: "C" },
  ], plate: new THREE.Vector2(-0.35, 2.05) },
  4: { name: "CLOCKTOWER", gifts: [
    { x: -6.35, z: -4.55, label: "A" }, { x: -2.45, z: 4.55, label: "B" }, { x: 7.10, z: -4.55, label: "C" },
  ], plate: new THREE.Vector2(-0.35, 2.05) },
};
let giftLocations = LEVELS[1].gifts;
let platePosition = LEVELS[1].plate;
let levelRoot = null;
const iceTiles = [];
let playerIceTile = null;
const playerIceDamaged = new Set();
let gateBounds = { minX: 1.30, maxX: 1.83, minZ: -4.62, maxZ: 4.62 };
// Frozen Harbour (Level 2 rework): one heavy crate, two bridge plates.
const HARBOUR = {
  crateStart: { x: -8.0, z: 2.6 },
  boat: { x: 10.2, z: 0 },
  plates: [new THREE.Vector2(5.5, -6.0), new THREE.Vector2(5.5, 6.0)],
};
let carryingCrate = false;
let crateMesh = null;
let carriedCrateMesh = null;
let bridgeMesh = null;
let harbourPlateMeshes = [];

function addBox(parent, name, position, size, material, options = {}) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(size[0], size[1], size[2]), material);
  mesh.name = name;
  mesh.position.set(position[0], position[1], position[2]);
  mesh.castShadow = options.castShadow ?? true;
  mesh.receiveShadow = options.receiveShadow ?? true;
  parent.add(mesh);
  return mesh;
}

let spillAlphaTex = null;
function spillAlphaTexture() {
  if (spillAlphaTex) return spillAlphaTex;
  const canvasEl = document.createElement("canvas");
  canvasEl.width = canvasEl.height = 128;
  const ctx = canvasEl.getContext("2d");
  const grad = ctx.createRadialGradient(64, 64, 4, 64, 64, 64);
  grad.addColorStop(0, "rgb(255,255,255)");
  grad.addColorStop(1, "rgb(0,0,0)");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);
  spillAlphaTex = new THREE.CanvasTexture(canvasEl);
  return spillAlphaTex;
}

function addHouse(x, z, width, depth, frontSide) {
  const root = new THREE.Group();
  root.position.set(x, 0, z);
  levelRoot.add(root);
  houseRoots.push(root);

  const bodyHeight = 3.4;
  // Each house owns cloned materials so it can fade when it hides someone.
  const fadeMats = [materials.house, materials.roof, materials.door, materials.window].map((m) => {
    const clone = m.clone();
    clone.transparent = true;
    return clone;
  });
  const [houseMat, roofMat, doorMat, windowMat] = fadeMats;
  root.userData.fadeMats = fadeMats;
  root.userData.opacity = 1;
  const body = addBox(root, "house-body", [0, bodyHeight / 2, 0], [width, bodyHeight, depth], houseMat);
  root.userData.body = body;
  blockers.push(body);
  visionBlockers.push(body);
  addBox(root, "flat-snow-roof", [0, bodyHeight + 0.13, 0], [width + 0.36, 0.3, depth + 0.36], roofMat);

  const frontZ = frontSide === "north" ? depth / 2 + 0.012 : -depth / 2 - 0.012;
  const door = addBox(root, "door", [0, 1.02, frontZ], [0.84, 2.04, 0.11], doorMat);
  // Warm window light spilling onto the snow in front of the house.
  const spill = new THREE.Mesh(
    new THREE.PlaneGeometry(width * 1.15, 3.0),
    new THREE.MeshBasicMaterial({ color: 0xff9a3c, alphaMap: spillAlphaTexture(), transparent: true, opacity: 0.16, blending: THREE.AdditiveBlending, depthWrite: false })
  );
  spill.rotation.x = -Math.PI / 2;
  spill.position.set(0, 0.02, frontZ + (frontSide === "north" ? 1.25 : -1.25));
  spill.renderOrder = 1;
  root.add(spill);
  root.userData.spill = spill;
  // Door geometry sits on the outside face; the building body remains the blocker.
  const windowZ = frontSide === "north" ? frontZ + 0.006 : frontZ - 0.006;
  addBox(root, "window-left", [-width * 0.29, 2.05, windowZ], [0.62, 0.76, 0.08], windowMat, { castShadow: false });
  addBox(root, "window-right", [width * 0.29, 2.05, windowZ], [0.62, 0.76, 0.08], windowMat, { castShadow: false });
  addBox(root, "door-step", [0, 0.12, frontZ + (frontSide === "north" ? 0.32 : -0.32)], [1.2, 0.24, 0.58], materials.roadEdge);
  return door;
}

function createStreet() {
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(34, 28), materials.snow);
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -0.09;
  ground.receiveShadow = true;
  levelRoot.add(ground);

  const road = new THREE.Mesh(new THREE.PlaneGeometry(29, 7.5), materials.road);
  road.rotation.x = -Math.PI / 2;
  road.position.y = -0.035;
  road.receiveShadow = true;
  levelRoot.add(road);

  // Snowbanks edge the street and keep the playable route readable.
  for (const z of [-4.05, 4.05]) {
    const curb = new THREE.Mesh(new THREE.BoxGeometry(29, 0.18, 0.28), materials.roadEdge);
    curb.position.set(0, 0.04, z);
    curb.receiveShadow = true;
    levelRoot.add(curb);
  }

  // Grey-box houses: the narrow gaps create a single readable street.
  addHouse(-8.6, -7.15, 4.1, 4.2, "north");
  addHouse(-2.8, -7.2, 4.0, 4.0, "north");
  addHouse(4.1, -7.25, 4.4, 4.1, "north");
  addHouse(10.0, -7.0, 3.8, 4.3, "north");
  addHouse(-8.4, 7.2, 4.1, 4.1, "south");
  addHouse(-2.7, 7.25, 4.2, 4.0, "south");
  addHouse(4.3, 7.15, 4.4, 4.2, "south");
  addHouse(10.0, 7.1, 3.8, 4.2, "south");

  // Low grey-box boundary blocks prevent wandering off the test street.
  for (const [x, z, sx, sz] of [
    [0, -12.7, 29, 0.5], [0, 12.7, 29, 0.5], [-14.25, 0, 0.5, 25], [14.25, 0, 0.5, 25],
  ]) {
    const boundary = addBox(levelRoot, "boundary", [x, 0.7, z], [sx, 1.4, sz], materials.roof);
    blockers.push(boundary);
    visionBlockers.push(boundary);
  }

  createGate();
  createGiftTargets();
}

function createGate() {
  const gateRoot = new THREE.Group();
  gateRoot.position.set(1.56, 0, 0);
  levelRoot.add(gateRoot);
  gateMesh = addBox(gateRoot, "street-gate", [0, 1.1, 0], [0.34, 2.2, 9.3], materials.gate);
  visionBlockers.push(gateMesh);
  addBox(gateRoot, "gate-post-left", [0, 1.15, -4.75], [0.48, 2.3, 0.42], materials.roof);
  addBox(gateRoot, "gate-post-right", [0, 1.15, 4.75], [0.48, 2.3, 0.42], materials.roof);

  plateMesh = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.09, 1.35), materials.plate);
  plateMesh.position.set(platePosition.x, 0.035, platePosition.y);
  plateMesh.receiveShadow = true;
  levelRoot.add(plateMesh);

  const plateMark = new THREE.Mesh(
    new THREE.RingGeometry(0.42, 0.55, 32),
    new THREE.MeshBasicMaterial({ color: 0xc59a6c, transparent: true, opacity: 0.75, side: THREE.DoubleSide })
  );
  plateMark.rotation.x = -Math.PI / 2;
  plateMark.position.set(platePosition.x, 0.09, platePosition.y);
  levelRoot.add(plateMark);

  gateLight = new THREE.PointLight(0xd9a56b, 0, 4.5, 2);
  gateLight.position.set(1.56, 2.7, 0);
  levelRoot.add(gateLight);
}

function createGiftTargets() {
  for (let i = 0; i < giftLocations.length; i++) {
    const loc = giftLocations[i];
    const root = new THREE.Group();
    root.position.set(loc.x, 0, loc.z);
    levelRoot.add(root);

    const box = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.48, 0.58), materials.gift);
    box.position.y = 0.35;
    box.castShadow = true;
    root.add(box);
    const ribbonA = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.5, 0.61), materials.giftRibbon);
    ribbonA.position.y = 0.35;
    root.add(ribbonA);
    const ribbonB = new THREE.Mesh(new THREE.BoxGeometry(0.61, 0.5, 0.12), materials.giftRibbon);
    ribbonB.position.y = 0.35;
    root.add(ribbonB);

    const halo = new THREE.Mesh(
      new THREE.TorusGeometry(0.55, 0.025, 6, 32),
      new THREE.MeshBasicMaterial({ color: 0xe9bb7f, transparent: true, opacity: 0.5 })
    );
    halo.rotation.x = Math.PI / 2;
    halo.position.y = 0.04;
    root.add(halo);

    giftTargets.push({ root, box, halo, delivered: false, x: loc.x, z: loc.z });
  }
}

function addCrate(x, z, size = 1.1) {
  const crate = addBox(levelRoot, "crate", [x, size / 2, z], [size, size, size],
    new THREE.MeshStandardMaterial({ color: 0x5d4a36, roughness: 0.95 }));
  blockers.push(crate); visionBlockers.push(crate);
  addBox(levelRoot, "crate-snow", [x, size + 0.07, z], [size + 0.14, 0.14, size + 0.14], materials.roof);
}
function addBoat(x, z, flip) {
  const root = new THREE.Group(); root.position.set(x, 0, z); levelRoot.add(root);
  const hullMat = new THREE.MeshStandardMaterial({ color: 0x2e4a5c, roughness: 0.85 });
  const hull = addBox(root, "boat-hull", [0, 0.55, 0], [4.6, 1.1, 1.7], hullMat);
  blockers.push(hull); visionBlockers.push(hull);
  addBox(root, "boat-rim", [0, 1.18, 0], [4.8, 0.18, 1.9], materials.roof);
  addBox(root, "boat-cabin", [-1.2 * flip, 1.75, 0], [1.3, 1.1, 1.2], materials.house);
  addBox(root, "boat-window", [-1.2 * flip, 1.85, 0.62], [0.7, 0.5, 0.06], materials.window, { castShadow: false });
  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.08, 3.6, 6), materials.dark);
  mast.position.set(0.9 * flip, 2.8, 0); mast.castShadow = true; root.add(mast);
}
function addLamp(x, z) {
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.09, 2.6, 6), materials.dark);
  pole.position.set(x, 1.3, z); pole.castShadow = true; levelRoot.add(pole);
  const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.17, 10, 8),
    new THREE.MeshBasicMaterial({ color: 0xffc27c }));
  bulb.position.set(x, 2.7, z); levelRoot.add(bulb);
  const spill = new THREE.Mesh(new THREE.PlaneGeometry(4.2, 4.2),
    new THREE.MeshBasicMaterial({ color: 0xff9a3c, alphaMap: spillAlphaTexture(), transparent: true, opacity: 0.15, blending: THREE.AdditiveBlending, depthWrite: false }));
  spill.rotation.x = -Math.PI / 2; spill.position.set(x, 0.02, z); spill.renderOrder = 1; levelRoot.add(spill);
}
function crackLines(seed, count) {
  const pts = []; let a = seed;
  for (let i = 0; i < count; i++) {
    a = (a * 9301 + 49297) % 233280; const r1 = a / 233280;
    a = (a * 9301 + 49297) % 233280; const r2 = a / 233280;
    const ang = r1 * Math.PI * 2, len = 0.25 + r2 * 0.5;
    pts.push(0, 0, 0, Math.cos(ang) * len, 0, Math.sin(ang) * len);
    pts.push(Math.cos(ang) * len, 0, Math.sin(ang) * len,
      Math.cos(ang + 0.7) * (len + 0.22), 0, Math.sin(ang + 0.7) * (len + 0.22));
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pts, 3));
  return g;
}
function createIce() {
  // North ice floes: the long route across the channel. Two rows of floes.
  for (let ix = 0; ix < 5; ix++) for (let iz = 0; iz < 2; iz++) {
    const x = -2.5 + ix * 1.25, z = -6.8 + iz * 1.25;
    const mat = new THREE.MeshStandardMaterial({ color: 0x9fc6d8, roughness: 0.35, metalness: 0.05, transparent: true, opacity: 0.92 });
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(1.22, 0.07, 1.22), mat);
    mesh.position.set(x, 0.0, z); mesh.receiveShadow = true; levelRoot.add(mesh);
    const light = new THREE.LineSegments(crackLines(ix * 31 + iz * 7 + 3, 3),
      new THREE.LineBasicMaterial({ color: 0xeaf6fb, transparent: true, opacity: 0.85 }));
    light.position.set(x, 0.05, z); light.visible = false; levelRoot.add(light);
    const deep = new THREE.LineSegments(crackLines(ix * 57 + iz * 13 + 11, 7),
      new THREE.LineBasicMaterial({ color: 0x14303f, transparent: true, opacity: 0.95 }));
    deep.position.set(x, 0.055, z); deep.visible = false; levelRoot.add(deep);
    iceTiles.push({ x, z, half: 0.625, damage: 0, broken: false, mesh, mat, light, deep });
  }
}
function iceTileAt(x, z) {
  for (const t of iceTiles) if (Math.abs(x - t.x) <= t.half && Math.abs(z - t.z) <= t.half) return t;
  return null;
}
function damageIce(tile, amount = 1) {
  if (!tile || tile.broken) return;
  tile.damage += amount;
  if (tile.damage >= 1 && tile.damage < 3) { tile.light.visible = true; tile.mat.color.setHex(0x7fa8c0); tile.light.scale.setScalar(1.35); }
  if (tile.damage === 2) { tile.deep.visible = true; tile.mat.color.setHex(0x4f7d99); tile.deep.scale.setScalar(1.45); showToast("ICE CRACKING"); }
  if (tile.damage >= 3) {
    tile.broken = true; tile.mesh.visible = false; tile.light.visible = false; tile.deep.visible = false;
    const hole = new THREE.Mesh(new THREE.PlaneGeometry(1.22, 1.22),
      new THREE.MeshBasicMaterial({ color: 0x06121c }));
    hole.rotation.x = -Math.PI / 2; hole.position.set(tile.x, 0.01, tile.z); levelRoot.add(hole);
    showToast("ICE BROKE");
  }
}
function resetIce() {
  for (const t of iceTiles) {
    t.damage = 0; t.broken = false; t.mesh.visible = true;
    t.light.visible = false; t.deep.visible = false; t.mat.color.setHex(0x9fc6d8);
  }
  playerIceTile = null;
  playerIceDamaged.clear();
  for (const e of echoes) { e.iceTile = null; e.iceDamaged?.clear(); }
}
function addWaterBlocker(minX, maxX, minZ, maxZ) {
  const mesh = new THREE.Mesh(
    new THREE.BoxGeometry(maxX - minX, 1, maxZ - minZ),
    new THREE.MeshBasicMaterial({ visible: false })
  );
  mesh.position.set((minX + maxX) / 2, 0.5, (minZ + maxZ) / 2);
  levelRoot.add(mesh);
  blockers.push(mesh);
}

function createHarbour() {
  // FROZEN HARBOUR rework: west dock, open-water channel, east dock.
  // Nothing reused from the Hollow Street layout: no houses, no street gate,
  // no gift doors. Goal: carry ONE heavy crate to the boat on the east dock.
  // Two routes cross the channel: north ice floes (long; ice breaks under the
  // crate) and a centre bridge that only stays down while BOTH east plates
  // are held, so the carrier needs two earlier runs standing on them.
  gateBounds = { minX: -3.1, maxX: 3.1, minZ: -1.35, maxZ: 1.35 };
  const water = new THREE.Mesh(new THREE.PlaneGeometry(34, 28),
    new THREE.MeshStandardMaterial({ color: 0x0d2436, roughness: 0.25, metalness: 0.1 }));
  water.rotation.x = -Math.PI / 2; water.position.y = -0.16; water.receiveShadow = true; levelRoot.add(water);

  const dockMat = new THREE.MeshStandardMaterial({ color: 0x4a4238, roughness: 1 });
  const snowDockMat = materials.snow;
  for (const [cx, w] of [[-8.6, 11.2], [8.6, 11.2]]) {
    const dock = new THREE.Mesh(new THREE.BoxGeometry(w, 0.32, 23.6), dockMat);
    dock.position.set(cx, -0.16, 0); dock.receiveShadow = true; levelRoot.add(dock);
    const snowTop = new THREE.Mesh(new THREE.PlaneGeometry(w, 23.6), snowDockMat);
    snowTop.rotation.x = -Math.PI / 2; snowTop.position.set(cx, 0.012, 0);
    snowTop.receiveShadow = true; levelRoot.add(snowTop);
    // Dock planks along the water edge.
    for (let z = -11; z <= 11; z += 1.6) {
      addBox(levelRoot, "dock-plank", [cx + (cx < 0 ? w / 2 - 0.35 : -w / 2 + 0.35), 0.05, z],
        [0.7, 0.1, 1.45], new THREE.MeshStandardMaterial({ color: 0x5d4a36, roughness: 0.95 }),
        { castShadow: false });
    }
  }
  // Channel water blocks movement except at the north floes and the bridge.
  addWaterBlocker(-3.1, 3.1, -11.8, -7.45);
  addWaterBlocker(-3.1, 3.1, -4.9, -1.35);
  addWaterBlocker(-3.1, 3.1, 1.35, 11.8);

  for (const [x, z, sx, sz] of [[0,-12.7,29,0.5],[0,12.7,29,0.5],[-14.25,0,0.5,25],[14.25,0,0.5,25]]) {
    const b = addBox(levelRoot, "boundary", [x, 0.7, z], [sx, 1.4, sz], materials.roof);
    blockers.push(b); visionBlockers.push(b);
  }

  createIce();

  // Centre bridge: planks sit raised (impassable) until both plates are held.
  bridgeMesh = new THREE.Group();
  bridgeMesh.position.set(0, 1.15, 0);
  levelRoot.add(bridgeMesh);
  const plankMat = new THREE.MeshStandardMaterial({ color: 0x6b543a, roughness: 0.95 });
  for (let x = -2.9; x <= 2.9; x += 0.72) {
    addBox(bridgeMesh, "bridge-plank", [x, 0, 0], [0.66, 0.12, 2.6], plankMat, { castShadow: false });
  }
  for (const z of [-1.28, 1.28]) {
    addBox(bridgeMesh, "bridge-rail", [0, 0.32, z], [6.2, 0.1, 0.1], materials.dark, { castShadow: false });
  }
  for (const x of [-3.0, 3.0]) for (const z of [-1.45, 1.45]) {
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.13, 2.4, 7), materials.dark);
    post.position.set(x, 1.2, z); post.castShadow = true; levelRoot.add(post);
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.15, 10, 8),
      new THREE.MeshBasicMaterial({ color: 0xffc27c }));
    bulb.position.set(x, 2.5, z); levelRoot.add(bulb);
  }

  // Two bridge plates on the east dock, north and south.
  harbourPlateMeshes = [];
  for (const plate of HARBOUR.plates) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.09, 1.35), materials.plate.clone());
    mesh.position.set(plate.x, 0.05, plate.y);
    mesh.receiveShadow = true;
    levelRoot.add(mesh);
    harbourPlateMeshes.push(mesh);
    const mark = new THREE.Mesh(new THREE.RingGeometry(0.42, 0.55, 32),
      new THREE.MeshBasicMaterial({ color: 0xc59a6c, transparent: true, opacity: 0.8, side: THREE.DoubleSide }));
    mark.rotation.x = -Math.PI / 2;
    mark.position.set(plate.x, 0.11, plate.y);
    levelRoot.add(mark);
  }
  // gateMesh/plateMesh/gateLight stand-ins so shared gate code stays safe.
  gateMesh = bridgeMesh;
  plateMesh = harbourPlateMeshes[0];
  gateLight = new THREE.PointLight(0xd9a56b, 0, 6, 2);
  gateLight.position.set(0, 2.7, 0);
  levelRoot.add(gateLight);

  // The heavy crate waits on the west dock; the boat waits east.
  crateMesh = new THREE.Group();
  crateMesh.position.set(HARBOUR.crateStart.x, 0, HARBOUR.crateStart.z);
  levelRoot.add(crateMesh);
  addBox(crateMesh, "heavy-crate", [0, 0.45, 0], [0.9, 0.9, 0.9],
    new THREE.MeshStandardMaterial({ color: 0x7a5a34, roughness: 0.9 }));
  addBox(crateMesh, "crate-strap-a", [0, 0.45, 0], [0.94, 0.16, 0.94], materials.dark, { castShadow: false });
  addBox(crateMesh, "crate-snow", [0, 0.97, 0], [1.0, 0.14, 1.0], materials.roof);
  const crateHalo = new THREE.Mesh(new THREE.TorusGeometry(0.72, 0.03, 6, 32),
    new THREE.MeshBasicMaterial({ color: 0xe9bb7f, transparent: true, opacity: 0.65 }));
  crateHalo.rotation.x = Math.PI / 2; crateHalo.position.y = 0.05;
  crateMesh.add(crateHalo);

  addBoat(HARBOUR.boat.x, HARBOUR.boat.z, -1);
  const boatHalo = new THREE.Mesh(new THREE.TorusGeometry(1.05, 0.035, 6, 36),
    new THREE.MeshBasicMaterial({ color: 0xe9bb7f, transparent: true, opacity: 0.6 }));
  boatHalo.rotation.x = Math.PI / 2;
  boatHalo.position.set(HARBOUR.boat.x - 3.1, 0.05, HARBOUR.boat.z);
  levelRoot.add(boatHalo);

  // Harbour dressing: warehouses west, crates and lamps on both docks.
  addHouse(-11.5, -7.6, 4.2, 4.4, "north");
  addHouse(-11.5, 7.6, 4.2, 4.4, "south");
  addCrate(-5.2, -3.6); addCrate(-5.2, -2.4, 0.9); addCrate(6.8, 3.8);
  addCrate(12.2, -4.2); addCrate(-12.4, 3.4, 0.9);
  addLamp(-9.5, -3.6); addLamp(-4.2, 4.6); addLamp(4.4, -3.4);
  addLamp(7.6, 5.2); addLamp(12.4, 3.6);
}

function createBlackout() {
  createStreet();
  // The street stays familiar, but every fixed light is out. Pale stones mark
  // the safe route and only read clearly inside the player's lamp radius.
  for (const root of houseRoots) {
    const windowMat = root.userData.fadeMats[3];
    windowMat.color.setHex(0x101820);
    windowMat.emissive.setHex(0x000000);
    windowMat.emissiveIntensity = 0;
    if (root.userData.spill) root.userData.spill.visible = false;
  }
  const stoneMat = new THREE.MeshStandardMaterial({ color: 0x93a9ba, roughness: 0.82 });
  const stoneGeo = new THREE.CylinderGeometry(0.34, 0.4, 0.07, 7);
  const route = [
    [-11.2, 0], [-9.6, -1.2], [-7.9, -2.8], [-6.35, -4.55], [-4.8, -2.5],
    [-3.2, -0.6], [-1.6, 1.0], [-0.35, 2.05], [0.55, 0.7], [2.6, -0.4],
    [4.4, 1.2], [5.8, 3.0], [7.1, 4.55], [8.7, 2.6], [9.8, 0.4],
    [10.6, -2.2], [10.6, -4.55],
  ];
  for (const [x, z] of route) {
    const stone = new THREE.Mesh(stoneGeo, stoneMat);
    stone.position.set(x, 0.035, z);
    stone.receiveShadow = true;
    levelRoot.add(stone);
  }
}

let clockMinuteHand = null;
function createClocktower() {
  createStreet();
  // The tower stands behind the north houses; its minute hand runs backwards.
  const towerMat = new THREE.MeshStandardMaterial({ color: 0x2b3644, roughness: 0.9 });
  const tower = addBox(levelRoot, "clocktower", [0.6, 4.6, -10.6], [2.6, 9.2, 2.6], towerMat);
  visionBlockers.push(tower);
  addBox(levelRoot, "clocktower-roof", [0.6, 9.55, -10.6], [3.1, 0.7, 3.1], materials.roof);
  const face = new THREE.Mesh(
    new THREE.CircleGeometry(1.05, 36),
    new THREE.MeshBasicMaterial({ color: 0xe8dcc0 })
  );
  face.position.set(0.6, 7.6, -9.28);
  levelRoot.add(face);
  const rim = new THREE.Mesh(
    new THREE.RingGeometry(1.05, 1.18, 36),
    new THREE.MeshBasicMaterial({ color: 0xc59a6c, side: THREE.DoubleSide })
  );
  rim.position.copy(face.position);
  levelRoot.add(rim);
  clockMinuteHand = new THREE.Mesh(
    new THREE.BoxGeometry(0.09, 0.92, 0.03),
    new THREE.MeshBasicMaterial({ color: 0x2b3644 })
  );
  clockMinuteHand.geometry.translate(0, 0.4, 0);
  clockMinuteHand.position.set(0.6, 7.6, -9.24);
  levelRoot.add(clockMinuteHand);
  const hourHand = new THREE.Mesh(
    new THREE.BoxGeometry(0.13, 0.6, 0.03),
    new THREE.MeshBasicMaterial({ color: 0x2b3644 })
  );
  hourHand.geometry.translate(0, 0.24, 0);
  hourHand.position.set(0.6, 7.6, -9.24);
  hourHand.rotation.z = -2.1;
  levelRoot.add(hourHand);
}

function applyLevelLighting(level) {
  const blackout = level === 3;
  scene.background.setHex(blackout ? 0x02070d : 0x0a1524);
  scene.fog.color.setHex(blackout ? 0x02070d : 0x101f33);
  scene.fog.density = blackout ? 0.018 : 0.011;
  hemi.intensity = blackout ? 0.1 : 1.25;
  moon.intensity = blackout ? 0.12 : 2.3;
  renderer.toneMappingExposure = blackout ? 0.92 : 1.05;
  updatePlayerLamp();
}

function currentVisionRange() {
  if (currentLevel !== 3) return VISION_RANGE;
  return lampOn ? BLACKOUT_LAMP_RANGE : BLACKOUT_DARK_RANGE;
}

function updatePlayerLamp() {
  if (!playerModel) return;
  const lamp = playerModel.userData.lamp;
  const glow = playerModel.userData.lampGlow;
  const spill = playerModel.userData.lampSpill;
  const blackout = currentLevel === 3;
  const lit = !blackout || lampOn;
  if (lamp) lamp.material.color.setHex(lit ? 0xffc27c : 0x2a333b);
  if (glow) {
    glow.intensity = blackout ? (lampOn ? 22 : 0) : 0.25;
    glow.distance = blackout ? 10.5 : 1.0;
    glow.decay = blackout ? 1.55 : 2;
  }
  if (spill) spill.visible = blackout && lampOn;
  for (const target of giftTargets) {
    if (target.halo) target.halo.material.opacity = blackout ? (lampOn ? 0.5 : 0.1) : 0.5;
  }
  const button = document.querySelector("#touch-lamp");
  if (button) {
    button.setAttribute("aria-pressed", String(lampOn));
    button.textContent = lampOn ? "LAMP ON" : "LAMP OFF";
  }
}

function toggleLamp() {
  if (currentLevel !== 3 || gameState !== "playing") return;
  lampOn = !lampOn;
  updatePlayerLamp();
  showToast(lampOn ? "LAMP ON · ECHOES SEE FARTHER" : "LAMP OFF · ECHOES SEE LESS");
}

function buildLevel(level) {
  currentLevel = level;
  gateBounds = { minX: 1.30, maxX: 1.83, minZ: -4.62, maxZ: 4.62 };
  carryingCrate = false; crateMesh = null; bridgeMesh = null; harbourPlateMeshes = [];
  giftLocations = LEVELS[level].gifts; platePosition = LEVELS[level].plate;
  if (levelRoot) scene.remove(levelRoot);
  blockers.length = 0; visionBlockers.length = 0; houseRoots.length = 0;
  giftTargets.length = 0; iceTiles.length = 0; playerIceTile = null;
  levelRoot = new THREE.Group(); scene.add(levelRoot);
  if (level === 2) createHarbour(); else if (level === 3) createBlackout(); else if (level === 4) createClocktower(); else createStreet();
  applyLevelLighting(level);
  levelNameEls.forEach((el) => { el.textContent = LEVELS[level].name; });
}

function createCharacter({ isEcho = false, reverse = false } = {}) {
  const group = new THREE.Group();
  const bodyMat = isEcho
    ? new THREE.MeshStandardMaterial({ color: 0x9ab7c6, transparent: true, opacity: 0.42, roughness: 0.9, emissive: 0x335a70, emissiveIntensity: 0.28 })
    : new THREE.MeshStandardMaterial({ color: 0x202d38, roughness: 0.96 });
  const hoodMat = isEcho
    ? new THREE.MeshStandardMaterial({ color: 0xc3dce4, transparent: true, opacity: 0.48, roughness: 0.8 })
    : new THREE.MeshStandardMaterial({ color: 0x111a23, roughness: 0.95 });
  const coat = new THREE.Mesh(new THREE.CapsuleGeometry(0.33, 0.62, 4, 8), bodyMat);
  coat.position.y = 0.76;
  coat.castShadow = !isEcho;
  group.add(coat);

  const hood = new THREE.Mesh(new THREE.SphereGeometry(0.29, 12, 10), hoodMat);
  hood.scale.set(1, 1.02, 0.95);
  hood.position.set(0, 1.42, 0.02);
  hood.castShadow = !isEcho;
  group.add(hood);

  const face = new THREE.Mesh(
    new THREE.SphereGeometry(0.16, 10, 8),
    new THREE.MeshStandardMaterial({ color: isEcho ? 0xbfd7e0 : 0x56626b, transparent: isEcho, opacity: isEcho ? 0.6 : 1, roughness: 1 })
  );
  face.scale.set(0.95, 0.73, 0.35);
  face.position.set(0, 1.39, 0.22);
  group.add(face);

  const carried = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.72, 0.72),
    new THREE.MeshStandardMaterial({ color: 0x7a5a34, roughness: 0.9, transparent: isEcho, opacity: isEcho ? 0.55 : 1 }));
  carried.position.set(0, 1.05, 0.52);
  carried.castShadow = !isEcho;
  carried.visible = false;
  group.add(carried);
  group.userData.carriedCrate = carried;
  if (!isEcho) {
    // Faint pale outline so the courier reads against dark houses and snow.
    const outlineMat = new THREE.MeshBasicMaterial({ color: 0xcfe4f2, transparent: true, opacity: 0.32, side: THREE.BackSide, depthWrite: false });
    const coatOutline = new THREE.Mesh(coat.geometry, outlineMat);
    coatOutline.position.copy(coat.position);
    coatOutline.scale.setScalar(1.14);
    group.add(coatOutline);
    const hoodOutline = new THREE.Mesh(hood.geometry, outlineMat);
    hoodOutline.position.copy(hood.position);
    hoodOutline.scale.set(1.14, 1.16, 1.08);
    group.add(hoodOutline);
    const groundRing = new THREE.Mesh(
      new THREE.RingGeometry(0.36, 0.46, 28),
      new THREE.MeshBasicMaterial({ color: 0xffc98a, transparent: true, opacity: 0.55, side: THREE.DoubleSide, depthWrite: false })
    );
    groundRing.rotation.x = -Math.PI / 2;
    groundRing.position.y = 0.045;
    groundRing.renderOrder = 3;
    group.add(groundRing);
  }

  const lamp = new THREE.Mesh(
    new THREE.SphereGeometry(0.105, 10, 8),
    new THREE.MeshBasicMaterial({ color: 0xffc27c })
  );
  lamp.position.set(0.25, 0.98, 0.24);
  group.add(lamp);

  const lampGlow = new THREE.PointLight(0xffb66c, isEcho ? 0.45 : 0.25, isEcho ? 2.0 : 1.0, 2);
  lampGlow.position.copy(lamp.position);
  group.add(lampGlow);
  if (!isEcho) {
    const lampSpill = new THREE.Mesh(
      new THREE.CircleGeometry(4.6, 40),
      new THREE.MeshBasicMaterial({ color: 0xff9a3c, alphaMap: spillAlphaTexture(), transparent: true, opacity: 0.22, blending: THREE.AdditiveBlending, depthWrite: false })
    );
    lampSpill.rotation.x = -Math.PI / 2;
    lampSpill.position.y = 0.025;
    lampSpill.renderOrder = 1;
    lampSpill.visible = false;
    group.add(lampSpill);
    group.userData.lamp = lamp;
    group.userData.lampGlow = lampGlow;
    group.userData.lampSpill = lampSpill;
  }

  if (isEcho) {
    const vision = new THREE.Mesh(
      createVisionGeometry(VISION_RANGE, VISION_HALF_ANGLE),
      new THREE.MeshBasicMaterial({ color: 0xf0c58f, transparent: true, opacity: 0.30, side: THREE.DoubleSide, depthWrite: false })
    );
    vision.position.set(0, 0.06, 0);
    vision.renderOrder = 2;
    group.add(vision);
    group.userData.vision = vision;
    const ring = new THREE.Mesh(
      reverse ? new THREE.RingGeometry(0.24, 0.42, 3) : new THREE.RingGeometry(0.22, 0.38, 20),
      new THREE.MeshBasicMaterial({ color: 0xd8eaf0, transparent: true, opacity: 0.35, side: THREE.DoubleSide })
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.055;
    group.add(ring);
    group.userData.ring = ring;
    if (reverse) {
      // Shape, not colour: a downward triangle over the head marks a reverse echo
      // before the loop starts, and its triangular ground ring matches.
      const marker = new THREE.Mesh(
        new THREE.ConeGeometry(0.36, 0.62, 3),
        new THREE.MeshBasicMaterial({ color: 0xffc98a })
      );
      marker.rotation.x = Math.PI;
      marker.position.y = 2.3;
      group.add(marker);
      group.userData.reverseMarker = marker;
    }
    group.userData.lamp = lamp;
    group.userData.lampGlow = lampGlow;
  }

  scene.add(group);
  return group;
}

function createVisionGeometry(range, halfAngle) {
  // A flat fan is enough for the grey-box cone; the gameplay test uses the same angle and range.
  const segments = 24;
  const positions = [0, 0, 0];
  const indices = [];
  for (let i = 0; i <= segments; i++) {
    const a = -halfAngle + (2 * halfAngle * i) / segments;
    positions.push(Math.sin(a) * range, 0, Math.cos(a) * range);
  }
  for (let i = 1; i <= segments; i++) indices.push(0, i, i + 1);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

function updateVisionCone(echo) {
  const vision = echo.model.userData.vision;
  if (!vision || !echo.state) return;
  const segments = 28;
  const positions = [0, 0, 0];
  const indices = [];
  scene.updateMatrixWorld(true);
  for (let i = 0; i <= segments; i++) {
    const a = -VISION_HALF_ANGLE + (2 * VISION_HALF_ANGLE * i) / segments;
    const worldAngle = (echo.yaw ?? echo.state.yaw) + a;
    tempVecA.set(echo.state.x, 1.0, echo.state.z);
    tempVecB.set(Math.cos(worldAngle), 0, Math.sin(worldAngle));
    raycaster.set(tempVecA, tempVecB);
    const range = currentVisionRange();
    raycaster.far = range;
    const hits = raycaster.intersectObjects(visionBlockers, false);
    const dist = hits.length ? Math.max(0.15, hits[0].distance) : range;
    positions.push(Math.sin(a) * dist, 0, Math.cos(a) * dist);
  }
  for (let i = 1; i <= segments; i++) indices.push(0, i, i + 1);
  vision.geometry.dispose();
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  vision.geometry = geometry;
}

function setCharacterPose(group, x, z, yaw) {
  group.position.set(x, 0, z);
  group.rotation.y = Math.PI / 2 - yaw;
}

function createPlayer() {
  playerModel = createCharacter({ isEcho: false });
  player = { x: PLAYER_START.x, z: PLAYER_START.y, yaw: 0, running: false };
  setCharacterPose(playerModel, player.x, player.z, player.yaw);
}

function circleIntersectsRect(x, z, radius, rect) {
  const closestX = THREE.MathUtils.clamp(x, rect.minX, rect.maxX);
  const closestZ = THREE.MathUtils.clamp(z, rect.minZ, rect.maxZ);
  const dx = x - closestX;
  const dz = z - closestZ;
  return dx * dx + dz * dz < radius * radius;
}

function canOccupy(x, z) {
  if (x < -13.35 || x > 13.35 || z < -11.8 || z > 11.8) return false;
  for (const block of blockers) {
    block.getWorldPosition(tempBlockPos);
    const p = tempBlockPos;
    const halfX = block.geometry.parameters.width / 2;
    const halfZ = block.geometry.parameters.depth / 2;
    const rect = { minX: p.x - halfX, maxX: p.x + halfX, minZ: p.z - halfZ, maxZ: p.z + halfZ };
    if (circleIntersectsRect(x, z, PLAYER_RADIUS, rect)) return false;
  }
  if (!gateOpen && circleIntersectsRect(x, z, PLAYER_RADIUS, gateBounds)) return false;
  for (const t of iceTiles) {
    if (t.broken && circleIntersectsRect(x, z, PLAYER_RADIUS,
      { minX: t.x - t.half, maxX: t.x + t.half, minZ: t.z - t.half, maxZ: t.z + t.half })) return false;
  }
  return true;
}

function movePlayer(dt) {
  const left = keys.has("KeyA") || keys.has("ArrowLeft");
  const right = keys.has("KeyD") || keys.has("ArrowRight");
  const up = keys.has("KeyW") || keys.has("ArrowUp");
  const down = keys.has("KeyS") || keys.has("ArrowDown");
  let dx = Number(right) - Number(left);
  let dz = Number(down) - Number(up);
  const magnitude = Math.hypot(dx, dz);
  player.running = (keys.has("ShiftLeft") || keys.has("ShiftRight") || touchRunHeld) && !carryingCrate;

  if (magnitude > 0) {
    dx /= magnitude;
    dz /= magnitude;
    player.yaw = Math.atan2(dz, dx);
    const speed = carryingCrate ? 2.05 : player.running ? 5.15 : 3.15;
    const nextX = player.x + dx * speed * dt;
    const nextZ = player.z + dz * speed * dt;
    if (canOccupy(nextX, player.z)) player.x = nextX;
    if (canOccupy(player.x, nextZ)) player.z = nextZ;
    maybeLeaveFootprint();
  }
  setCharacterPose(playerModel, player.x, player.z, player.yaw);
}

function updateEchoesForTick(tick) {
  for (const echo of echoes) {
    // Reverse echoes (Clocktower, every second echo) replay the tape backwards:
    // position and lamp state come from the mirrored tick, facing flips so the
    // cone points along its reverse-time heading. Plate and ice stay purely
    // position-based, so a reverse echo presses/damages exactly where it stands.
    const index = echo.reverse
      ? Math.max(0, echo.tape.length - 1 - tick)
      : Math.min(tick, echo.tape.length - 1);
    const state = echo.tape[index];
    if (!state) {
      echo.model.visible = false;
      continue;
    }
    echo.model.visible = true;
    echo.state = state;
    echo.yaw = echo.reverse ? state.yaw + Math.PI : state.yaw;
    if (currentLevel === 3) {
      const echoLampOn = state.lamp !== 0;
      const echoLamp = echo.model.userData.lamp;
      const echoGlow = echo.model.userData.lampGlow;
      if (echoLamp) echoLamp.material.color.setHex(echoLampOn ? 0xffc27c : 0x2a333b);
      if (echoGlow) echoGlow.intensity = echoLampOn ? 0.45 : 0;
    }
    setCharacterPose(echo.model, state.x, state.z, echo.yaw);
    if (echo.model.userData.carriedCrate) {
      echo.model.userData.carriedCrate.visible = state.carrying === 1;
    }
    updateVisionCone(echo);
  }
}

function actorOnPlate(x, z) {
  const dx = x - platePosition.x;
  const dz = z - platePosition.y;
  return dx * dx + dz * dz < 0.84 * 0.84;
}

function harbourPlateHeld(index) {
  const plate = HARBOUR.plates[index];
  const near = (x, z) => {
    const dx = x - plate.x, dz = z - plate.y;
    return dx * dx + dz * dz < 0.84 * 0.84;
  };
  if (near(player.x, player.z)) return true;
  return echoes.some((echo) => echo.state && near(echo.state.x, echo.state.z));
}

function updateGate(tick) {
  if (currentLevel === 2) {
    // The bridge only stays down while BOTH plates are held at once.
    const held = [harbourPlateHeld(0), harbourPlateHeld(1)];
    gateOpen = held[0] && held[1];
    if (bridgeMesh) {
      bridgeMesh.position.y = THREE.MathUtils.damp(bridgeMesh.position.y, gateOpen ? 0.06 : 1.15, 6, FIXED_DT);
    }
    harbourPlateMeshes.forEach((mesh, i) => {
      mesh.material.emissiveIntensity = held[i] ? 0.9 : 0.24;
    });
    if (gateLight) gateLight.intensity = gateOpen ? 1.6 : 0;
    return;
  }
  let platePressed = actorOnPlate(player.x, player.z);
  for (const echo of echoes) {
    if (echo.state && actorOnPlate(echo.state.x, echo.state.z)) platePressed = true;
  }
  if (platePressed) gateOpenUntil = Math.max(gateOpenUntil, tick + STEP_HZ * 7);
  gateOpen = tick < gateOpenUntil;
  gateMesh.position.y = THREE.MathUtils.damp(gateMesh.position.y, gateOpen ? 4.5 : 1.1, 9, FIXED_DT);
  gateMesh.material.color.setHex(gateOpen ? 0x8f9e9f : 0x70828e);
  plateMesh.material.emissiveIntensity = platePressed ? 0.85 : 0.24;
  gateLight.intensity = gateOpen ? 1.6 : 0;
}

function hasLineOfSight(fromX, fromZ, toX, toZ) {
  tempVecA.set(fromX, 1.28, fromZ);
  tempVecB.set(toX, 1.15, toZ);
  const delta = tempVecB.clone().sub(tempVecA);
  const distance = delta.length();
  if (distance <= 0.1) return false;
  raycaster.set(tempVecA, delta.normalize());
  raycaster.far = distance - 0.12;
  const hits = raycaster.intersectObjects(visionBlockers, false);
  return hits.length === 0;
}

function echoSeesPlayer(echo) {
  const state = echo.state;
  if (!state) return false;
  const dx = player.x - state.x;
  const dz = player.z - state.z;
  const distance = Math.hypot(dx, dz);
  if (distance < 0.55 || distance > currentVisionRange()) return false;
  const yaw = echo.yaw ?? state.yaw;
  const forwardX = Math.cos(yaw);
  const forwardZ = Math.sin(yaw);
  const dot = (dx / distance) * forwardX + (dz / distance) * forwardZ;
  if (dot < Math.cos(VISION_HALF_ANGLE)) return false;
  return hasLineOfSight(state.x, state.z, player.x, player.z);
}

function updateWarningMeter() {
  const ratio = warningTicks / WARNING_TICKS;
  warningMeter.hidden = warningTicks <= 0;
  warningFill.style.width = `${Math.min(100, ratio * 100)}%`;
  for (const echo of echoes) {
    const vision = echo.model.userData.vision;
    const ring = echo.model.userData.ring;
    const active = echo === warningEcho && warningTicks > 0;
    if (vision) {
      vision.material.color.setHex(active ? 0xff5a45 : 0xf0c58f);
      vision.material.opacity = active ? 0.58 : (currentLevel === 3 ? 0.42 : 0.30);
    }
    if (ring) ring.material.color.setHex(active ? 0xff5a45 : 0xd8eaf0);
  }
}

function checkDetection() {
  if (loopTick < GRACE_TICKS) {
    warningTicks = 0;
    warningEcho = null;
    updateWarningMeter();
    return false;
  }
  scene.updateMatrixWorld(true);
  let seeing = null;
  for (const echo of echoes) {
    if (echoSeesPlayer(echo)) { seeing = echo; break; }
  }
  if (seeing) {
    warningEcho = seeing;
    warningTicks += 1;
    updateWarningMeter();
    if (warningTicks >= WARNING_TICKS) {
      failRun(seeing);
      return true;
    }
  } else if (warningTicks > 0) {
    warningTicks = Math.max(0, warningTicks - 2);
    if (warningTicks === 0) warningEcho = null;
    updateWarningMeter();
  }
  return false;
}

function deliverGift() {
  if (currentLevel === 2) {
    if (!carryingCrate) {
      const d = Math.hypot(player.x - HARBOUR.crateStart.x, player.z - HARBOUR.crateStart.z);
      if (d > 1.6) { showToast("FIND THE HEAVY CRATE"); return; }
      carryingCrate = true;
      if (crateMesh) crateMesh.visible = false;
      if (playerModel?.userData.carriedCrate) playerModel.userData.carriedCrate.visible = true;
      showToast("CRATE LIFTED · SLOW · ICE WILL BREAK");
      return;
    }
    const dBoat = Math.hypot(player.x - (HARBOUR.boat.x - 3.1), player.z - HARBOUR.boat.z);
    if (dBoat > 1.7) { showToast("TAKE THE CRATE TO THE BOAT"); return; }
    carryingCrate = false;
    if (playerModel?.userData.carriedCrate) playerModel.userData.carriedCrate.visible = false;
    delivered = 1;
    updateGiftHud();
    showToast("CRATE ABOARD");
    completeLevel();
    return;
  }
  let nearest = null;
  let nearestDistance = Infinity;
  for (const target of giftTargets) {
    if (target.delivered) continue;
    const distance = Math.hypot(player.x - target.x, player.z - target.z);
    if (distance < nearestDistance) {
      nearest = target;
      nearestDistance = distance;
    }
  }
  if (!nearest || nearestDistance > 1.45) {
    showToast("TOO FAR");
    return;
  }
  nearest.delivered = true;
  nearest.root.visible = false;
  delivered += 1;
  updateGiftHud();
  persistProgress();
  showToast("GIFT DELIVERED");
  if (delivered === giftTargets.length) completeLevel();
}

function updateGiftHud() {
  const pips = giftReadout.querySelectorAll(".gift-pip");
  pips.forEach((pip, index) => {
    pip.style.display = currentLevel === 2 && index > 0 ? "none" : "";
    pip.classList.toggle("done", index < delivered);
  });
}

function showToast(message) {
  toast.textContent = message;
  toast.classList.add("show");
  toastTimer = 1.1;
}

function addEcho(tape, reverse = null) {
  const isReverse = reverse !== null ? reverse : (currentLevel === 4 && echoes.length % 2 === 1);
  const model = createCharacter({ isEcho: true, reverse: isReverse });
  model.visible = true;
  echoes.push({ tape, model, state: null, reverse: isReverse, yaw: 0, iceDamaged: new Set() });
  if (isReverse) showToast("REVERSE ECHO · TRIANGLE MARKER");
  echoCountReadout.textContent = String(echoes.length);
}

function resetCrate() {
  carryingCrate = false;
  if (crateMesh) crateMesh.visible = true;
  if (playerModel?.userData.carriedCrate) playerModel.userData.carriedCrate.visible = false;
}

function rewindLoop() {
  // Save this complete 75-second run as a deterministic recording.
  if (activeTape.length === LOOP_TICKS) addEcho(activeTape);
  persistProgress();
  activeTape = [];
  loopTick = 0;
  gateOpenUntil = 0;
  gateOpen = false;
  resetCrate();
  resetIce();
  player.x = PLAYER_START.x;
  player.z = PLAYER_START.y;
  player.yaw = 0;
  player.running = false;
  setCharacterPose(playerModel, player.x, player.z, player.yaw);
  warningTicks = 0;
  warningEcho = null;
  updateWarningMeter();
  playerIceTile = null;
  for (const e of echoes) e.iceTile = null;
  updateEchoesForTick(0);
  showToast("TIME REWINDS · 3S GRACE");
  updateHud();
}

function resetLevel() {
  lampOn = true;
  updatePlayerLamp();
  resetCrate();
  resetIce();
  clearFootprints();
  for (const echo of echoes) scene.remove(echo.model);
  echoes.length = 0;
  activeTape = [];
  loopTick = 0;
  delivered = 0;
  gateOpenUntil = 0;
  gateOpen = false;
  lastRunWasCaught = false;
  warningTicks = 0;
  warningEcho = null;
  updateWarningMeter();
  player.x = PLAYER_START.x;
  player.z = PLAYER_START.y;
  player.yaw = 0;
  player.running = false;
  setCharacterPose(playerModel, player.x, player.z, player.yaw);
  for (const target of giftTargets) {
    target.delivered = false;
    target.root.visible = true;
  }
  echoCountReadout.textContent = "0";
  updateGiftHud();
  updateHud();
}

function failRun(seeingEcho) {
  gameState = "caught";
  lastRunWasCaught = true;
  document.querySelector("#caught-heading").textContent = "CAUGHT";
  const index = echoes.indexOf(seeingEcho);
  caughtMessage.textContent = index >= 0
    ? `Echo ${index + 1} saw you. Its lantern cone is marked red.`
    : "The lantern found you.";
  warningEcho = seeingEcho;
  updateWarningMeter();
  persistProgress();
  hud.hidden = true;
  playHint.hidden = true;
  touchUI.hidden = true;
  caughtScreen.hidden = false;
}

function failIce() {
  gameState = "caught"; lastRunWasCaught = true;
  document.querySelector("#caught-heading").textContent = "THROUGH THE ICE";
  caughtMessage.textContent = "The ice broke under you. Watch the cracks and spread your crossings.";
  persistProgress();
  hud.hidden = true; playHint.hidden = true; touchUI.hidden = true;
  caughtScreen.hidden = false;
}
function retryLoop() {
  resetCrate();
  resetIce();
  activeTape = [];
  loopTick = 0;
  gateOpenUntil = 0;
  gateOpen = false;
  warningTicks = 0;
  warningEcho = null;
  updateWarningMeter();
  player.x = PLAYER_START.x;
  player.z = PLAYER_START.y;
  player.yaw = 0;
  player.running = false;
  setCharacterPose(playerModel, player.x, player.z, player.yaw);
  updateEchoesForTick(0);
  gameState = "playing";
  caughtScreen.hidden = true;
  hud.hidden = false;
  playHint.hidden = false;
  touchUI.hidden = false;
  previousTime = performance.now();
  showToast("RETRY · 3S GRACE");
  updateHud();
}

function completeLevel() {
  gameState = "clear";
  document.querySelector("#clear-screen h2").textContent =
    currentLevel === 2 ? "CRATE ABOARD" : "DELIVERED";
  document.querySelector("#clear-screen p").textContent =
    currentLevel === 2 ? "The boat pushes off into the dark." : "The last window goes dark.";
  hud.hidden = true;
  playHint.hidden = true;
  touchUI.hidden = true;
  clearScreen.hidden = false;
  const nextButton = document.querySelector("#next-level-button");
  nextButton.hidden = currentLevel >= 4;
  nextButton.textContent = currentLevel === 1 ? "NEXT · FROZEN HARBOUR" : currentLevel === 2 ? "NEXT · BLACKOUT" : "NEXT · CLOCKTOWER";
  try {
    const stored = JSON.parse(localStorage.getItem(storageKey()) || "{}");
    stored.completed = true;
    stored.inProgress = false;
    stored.echoes = echoes.length;
    delete stored.echoTapes;
    delete stored.delivered;
    stored.completedAt = new Date().toISOString();
    localStorage.setItem(storageKey(), JSON.stringify(stored));
  } catch (error) {
    console.warn("Could not save NIGHTFOLD progress:", error);
  }
}

function persistProgress() {
  try {
    localStorage.setItem(storageKey(), JSON.stringify({
      inProgress: true,
      delivered,
      echoTapes: echoes.map((echo) => echo.tape),
      echoReverse: echoes.map((echo) => echo.reverse ? 1 : 0),
    }));
  } catch (error) {
    console.warn("Could not save NIGHTFOLD progress:", error);
  }
}

function restoreProgress() {
  try {
    const stored = JSON.parse(localStorage.getItem(storageKey()) || "null");
    if (!stored || stored.inProgress !== true) return;
    delivered = THREE.MathUtils.clamp(Number(stored.delivered) || 0, 0, giftTargets.length);
    for (let i = 0; i < delivered; i++) {
      giftTargets[i].delivered = true;
      giftTargets[i].root.visible = false;
    }
    if (Array.isArray(stored.echoTapes)) {
      stored.echoTapes.forEach((tape, i) => {
        if (Array.isArray(tape) && tape.length === LOOP_TICKS) {
          addEcho(tape, Array.isArray(stored.echoReverse) ? stored.echoReverse[i] === 1 : null);
        }
      });
    }
    updateGiftHud();
    updateHud();
  } catch (error) {
    console.warn("Could not restore NIGHTFOLD progress:", error);
  }
}

function startGame(level = currentLevel) {
  initAudio();
  buildLevel(level);
  resetLevel();
  restoreProgress();
  persistProgress();
  gameState = "playing";
  startScreen.hidden = true;
  caughtScreen.hidden = true;
  clearScreen.hidden = true;
  hud.hidden = false;
  playHint.hidden = false;
  playHint.textContent = level === 2
    ? "E LIFT CRATE · CARRYING = SLOW, ICE BREAKS · TWO PLATES HOLD THE BRIDGE"
    : level === 3
    ? "WASD MOVE · SHIFT RUN · E DELIVER · F LAMP"
    : level === 4
      ? "WASD MOVE · SHIFT RUN · E DELIVER · TRIANGLE = REVERSE ECHO"
      : "WASD MOVE · SHIFT RUN · E DELIVER";
  touchUI.hidden = false;
  previousTime = performance.now();
}

function updateHud() {
  const remaining = Math.max(0, LOOP_SECONDS - loopTick / STEP_HZ);
  timeReadout.textContent = remaining.toFixed(1);
  echoCountReadout.textContent = String(echoes.length);
}

function fixedUpdate() {
  if (gameState !== "playing") return;

  updateEchoesForTick(loopTick);
  updateGate(loopTick);
  movePlayer(FIXED_DT);
  updateGate(loopTick);
  if (currentLevel === 2) {
    const pt = iceTileAt(player.x, player.z);
    if (pt !== playerIceTile) {
      if (pt && !playerIceDamaged.has(pt)) { playerIceDamaged.add(pt); damageIce(pt, carryingCrate ? 3 : 1); }
      playerIceTile = pt;
    }
    for (const echo of echoes) {
      if (!echo.state) continue;
      const et = iceTileAt(echo.state.x, echo.state.z);
      if (et !== echo.iceTile) {
        if (et && !echo.iceDamaged?.has(et)) { echo.iceDamaged?.add(et); damageIce(et, echo.state.carrying === 1 ? 3 : 1); }
        echo.iceTile = et;
      }
    }
    const under = iceTileAt(player.x, player.z);
    if (under && under.broken) { failIce(); return; }
  }

  if (checkDetection()) return;

  activeTape.push({
    x: player.x,
    z: player.z,
    yaw: player.yaw,
    running: player.running ? 1 : 0,
    lamp: lampOn ? 1 : 0,
    carrying: carryingCrate ? 1 : 0,
  });

  loopTick += 1;
  updateHud();

  if (loopTick >= LOOP_TICKS) rewindLoop();
}

// ---- Step 2 atmosphere: falling snow ----
let snowPoints = null;
let snowVelocities = null;
const SNOW_COUNT = 900;

function addSnowDots() {
  const positions = new Float32Array(SNOW_COUNT * 3);
  snowVelocities = new Float32Array(SNOW_COUNT * 2);
  for (let i = 0; i < SNOW_COUNT; i++) {
    positions[i * 3] = (Math.random() - 0.5) * 32;
    positions[i * 3 + 1] = Math.random() * 11;
    positions[i * 3 + 2] = (Math.random() - 0.5) * 27;
    snowVelocities[i * 2] = 0.55 + Math.random() * 0.75; // fall speed
    snowVelocities[i * 2 + 1] = Math.random() * Math.PI * 2; // sway phase
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  const material = new THREE.PointsMaterial({ color: 0xeaf2f8, size: 0.075, transparent: true, opacity: 0.8, depthWrite: false });
  snowPoints = new THREE.Points(geometry, material);
  snowPoints.name = "falling-snow";
  scene.add(snowPoints);
}

function updateSnow(dt, now) {
  if (!snowPoints) return;
  const pos = snowPoints.geometry.attributes.position;
  const arr = pos.array;
  for (let i = 0; i < SNOW_COUNT; i++) {
    arr[i * 3 + 1] -= snowVelocities[i * 2] * dt;
    arr[i * 3] += Math.sin(now * 0.0007 + snowVelocities[i * 2 + 1]) * dt * 0.35 - dt * 0.22;
    if (arr[i * 3 + 1] < 0) {
      arr[i * 3 + 1] = 10 + Math.random() * 2;
      arr[i * 3] = (Math.random() - 0.5) * 32;
      arr[i * 3 + 2] = (Math.random() - 0.5) * 27;
    }
  }
  pos.needsUpdate = true;
}

// ---- Footprints that stay (pooled instancing) ----
const FOOTPRINT_MAX = 500;
let footprintMesh = null;
let footprintIndex = 0;
let footprintSide = 1;
let lastPrintX = null;
let lastPrintZ = null;
const printMatrix = new THREE.Matrix4();
const printQuat = new THREE.Quaternion();
const printEuler = new THREE.Euler();
const printScale = new THREE.Vector3();
const printPos = new THREE.Vector3();

function createFootprints() {
  const geometry = new THREE.CircleGeometry(0.5, 12);
  geometry.rotateX(-Math.PI / 2);
  const material = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.55, depthWrite: false });
  footprintMesh = new THREE.InstancedMesh(geometry, material, FOOTPRINT_MAX);
  footprintMesh.renderOrder = 1;
  footprintMesh.count = 0;
  footprintMesh.frustumCulled = false;
  scene.add(footprintMesh);
}

function clearFootprints() {
  footprintIndex = 0;
  lastPrintX = null;
  lastPrintZ = null;
  if (footprintMesh) footprintMesh.count = 0;
}

function maybeLeaveFootprint() {
  if (!footprintMesh) return;
  if (lastPrintX === null) { lastPrintX = player.x; lastPrintZ = player.z; return; }
  const dx = player.x - lastPrintX;
  const dz = player.z - lastPrintZ;
  const stride = player.running ? 0.62 : 0.44;
  if (dx * dx + dz * dz < stride * stride) return;
  lastPrintX = player.x;
  lastPrintZ = player.z;
  footprintSide = -footprintSide;
  const perpX = -Math.sin(player.yaw) * 0.14 * footprintSide;
  const perpZ = Math.cos(player.yaw) * 0.14 * footprintSide;
  const depth = player.running ? 1.5 : 1.0; // running prints are bigger and darker
  printEuler.set(0, -player.yaw, 0);
  printQuat.setFromEuler(printEuler);
  printPos.set(player.x + perpX, 0.015, player.z + perpZ);
  printScale.set(0.26 * depth, 1, 0.44 * depth);
  printMatrix.compose(printPos, printQuat, printScale);
  const slot = footprintIndex % FOOTPRINT_MAX;
  footprintMesh.setMatrixAt(slot, printMatrix);
  footprintMesh.setColorAt(slot, new THREE.Color(player.running ? 0x5f7f9e : 0xa8c2d8));
  footprintIndex += 1;
  footprintMesh.count = Math.min(footprintIndex, FOOTPRINT_MAX);
  footprintMesh.instanceMatrix.needsUpdate = true;
  if (footprintMesh.instanceColor) footprintMesh.instanceColor.needsUpdate = true;
  playCrunch(player.running);
}

// ---- Fade buildings that hide a character or switch ----
const fadeRaycaster = new THREE.Raycaster();
function updateBuildingFade(dt) {
  const targets = [];
  if (player) targets.push([player.x, player.z]);
  for (const echo of echoes) if (echo.state && echo.model.visible) targets.push([echo.state.x, echo.state.z]);
  targets.push([platePosition.x, platePosition.y]);
  for (const root of houseRoots) {
    let blocked = false;
    for (const [tx, tz] of targets) {
      tempVecA.set(tx, 1.0, tz);
      tempVecB.copy(tempVecA).sub(camera.position);
      const dist = tempVecB.length();
      fadeRaycaster.set(camera.position, tempVecB.normalize());
      fadeRaycaster.far = dist - 0.6;
      if (fadeRaycaster.intersectObject(root.userData.body, false).length) { blocked = true; break; }
    }
    const target = blocked ? 0.30 : 1;
    root.userData.opacity += (target - root.userData.opacity) * Math.min(1, dt * 7);
    const opacity = root.userData.opacity;
    for (const mat of root.userData.fadeMats) {
      mat.opacity = opacity;
      mat.depthWrite = opacity > 0.92;
    }
    if (root.userData.spill && currentLevel !== 3) root.userData.spill.material.opacity = 0.16 * opacity;
  }
}

// ---- Procedural sound (WebAudio, no external audio assets) ----
let audioCtx = null;
let audioMaster = null;
let audioMuted = false;
let musicStep = 0;
let musicTimer = null;
let bellTimer = null;
const MUSIC_MELODY = [659.25, 783.99, 880.0, 783.99, 659.25, 587.33, 523.25, 587.33,
                      659.25, 783.99, 1046.5, 987.77, 880.0, 783.99, 659.25, 0];
const MUSIC_ROOTS = [261.63, 220.0, 174.61, 196.0];

function noiseBuffer(seconds) {
  const buffer = audioCtx.createBuffer(1, audioCtx.sampleRate * seconds, audioCtx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  return buffer;
}

function initAudio() {
  if (audioCtx) { if (audioCtx.state === "suspended" && !audioMuted) audioCtx.resume(); return; }
  const Ctx = window.AudioContext || window.webkitAudioContext;
  if (!Ctx) return;
  audioCtx = new Ctx();
  audioMaster = audioCtx.createGain();
  audioMaster.gain.value = audioMuted ? 0 : 0.9;
  audioMaster.connect(audioCtx.destination);
  // Wind: looping filtered noise with a slow swell.
  const wind = audioCtx.createBufferSource();
  wind.buffer = noiseBuffer(3);
  wind.loop = true;
  const windFilter = audioCtx.createBiquadFilter();
  windFilter.type = "lowpass";
  windFilter.frequency.value = 420;
  const windGain = audioCtx.createGain();
  windGain.gain.value = 0.05;
  const lfo = audioCtx.createOscillator();
  lfo.frequency.value = 0.07;
  const lfoGain = audioCtx.createGain();
  lfoGain.gain.value = 0.028;
  lfo.connect(lfoGain).connect(windGain.gain);
  wind.connect(windFilter).connect(windGain).connect(audioMaster);
  wind.start();
  lfo.start();
  // Music box: one extra layer per echo.
  musicTimer = setInterval(scheduleMusicStep, 420);
  scheduleBell();
}

function musicNote(freq, gainValue, decay = 1.6) {
  if (!audioCtx || !freq) return;
  const now = audioCtx.currentTime;
  const osc = audioCtx.createOscillator();
  osc.type = "sine";
  osc.frequency.value = freq;
  const harmonic = audioCtx.createOscillator();
  harmonic.type = "sine";
  harmonic.frequency.value = freq * 3;
  const gain = audioCtx.createGain();
  gain.gain.setValueAtTime(gainValue, now);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + decay);
  const harmGain = audioCtx.createGain();
  harmGain.gain.value = 0.18;
  osc.connect(gain);
  harmonic.connect(harmGain).connect(gain);
  gain.connect(audioMaster);
  osc.start(now); harmonic.start(now);
  osc.stop(now + decay); harmonic.stop(now + decay);
}

function scheduleMusicStep() {
  if (!audioCtx || audioMuted) return;
  const step = musicStep % MUSIC_MELODY.length;
  const layers = Math.min(1 + echoes.length, 4);
  musicNote(MUSIC_MELODY[step], 0.11);
  if (layers >= 2 && step % 2 === 0) musicNote(MUSIC_MELODY[step] / 2, 0.05);
  if (layers >= 3 && MUSIC_MELODY[step]) musicNote(MUSIC_MELODY[step] * 2, 0.028, 0.9);
  if (layers >= 4 && step % 4 === 0) musicNote(MUSIC_ROOTS[Math.floor(musicStep / 4) % 4], 0.07, 2.4);
  musicStep += 1;
}

function scheduleBell() {
  bellTimer = setTimeout(() => {
    if (audioCtx && !audioMuted) {
      musicNote(392.0, 0.045, 4.5);
      musicNote(587.33, 0.018, 3.5);
    }
    scheduleBell();
  }, 16000 + Math.random() * 18000);
}

function playCrunch(running) {
  if (!audioCtx || audioMuted || gameState !== "playing") return;
  const source = audioCtx.createBufferSource();
  source.buffer = noiseBuffer(0.12);
  const filter = audioCtx.createBiquadFilter();
  filter.type = "bandpass";
  filter.frequency.value = running ? 700 : 950;
  filter.Q.value = 0.8;
  const gain = audioCtx.createGain();
  const now = audioCtx.currentTime;
  gain.gain.setValueAtTime(running ? 0.16 : 0.09, now);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.11);
  source.connect(filter).connect(gain).connect(audioMaster);
  source.start(now);
}

// ---- Quality toggle ----
function applyQuality() {
  // Mobile High is lightened (resolution, shadows, bloom); desktop High unchanged.
  // Cone materials are never touched here, so cones stay equally clear in both modes.
  const ratioCap = isPhone ? 1.25 : 1.7;
  const ratio = qualityHigh ? Math.min(window.devicePixelRatio || 1, ratioCap) : 1;
  renderer.setPixelRatio(ratio);
  composer.setPixelRatio(ratio);
  bloomPass.enabled = qualityHigh;
  bloomPass.strength = isPhone ? 0.25 : 0.38;
  bloomPass.radius = isPhone ? 0.45 : 0.65;
  if (snowPoints) snowPoints.geometry.setDrawRange(0, qualityHigh ? SNOW_COUNT : 260);
  const shadowSize = qualityHigh && !isPhone ? 2048 : 1024;
  if (moon.shadow.mapSize.x !== shadowSize) {
    moon.shadow.mapSize.set(shadowSize, shadowSize);
    if (moon.shadow.map) { moon.shadow.map.dispose(); moon.shadow.map = null; }
  }
  qualityButton.textContent = qualityHigh ? "QUALITY HIGH" : "QUALITY LOW";
  resize();
}

let touchRunHeld = false;

function setupInput() {
  window.addEventListener("keydown", (event) => {
    if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Space"].includes(event.code)) event.preventDefault();
    keys.add(event.code);
    if (event.code === "KeyE" && gameState === "playing" && !event.repeat) deliverGift();
    if (event.code === "KeyF" && gameState === "playing" && !event.repeat) toggleLamp();
    if (event.code === "KeyR" && gameState === "caught") retryLoop();
    if (event.code === "KeyR" && gameState === "clear") startGame(currentLevel);
    if (event.code === "Enter" && gameState === "title") startGame(1);
  });
  window.addEventListener("keyup", (event) => keys.delete(event.code));
  window.addEventListener("blur", () => keys.clear());

  document.querySelector("#start-button").addEventListener("click", () => startGame(1));
  document.querySelector("#level2-button").addEventListener("click", () => startGame(2));
  document.querySelector("#level3-button").addEventListener("click", () => startGame(3));
  document.querySelector("#level4-button").addEventListener("click", () => startGame(4));
  document.querySelector("#next-level-button").addEventListener("click", () => startGame(Math.min(4, currentLevel + 1)));
  document.querySelector("#retry-button").addEventListener("click", retryLoop);
  document.querySelector("#replay-button").addEventListener("click", () => startGame(currentLevel));
  qualityButton.addEventListener("click", () => {
    qualityHigh = !qualityHigh;
    try { localStorage.setItem(QUALITY_STORAGE_KEY, qualityHigh ? "high" : "low"); } catch (error) { /* ignore */ }
    applyQuality();
  });
  soundButton.addEventListener("click", () => {
    audioMuted = !audioMuted;
    soundButton.textContent = audioMuted ? "SOUND OFF" : "SOUND ON";
    if (audioMaster) audioMaster.gain.value = audioMuted ? 0 : 0.9;
  });

  document.querySelectorAll(".touch-key").forEach((button) => {
    const key = button.dataset.key;
    const press = (event) => { event.preventDefault(); keys.add(key); button.setPointerCapture?.(event.pointerId); };
    const release = (event) => { event.preventDefault(); keys.delete(key); };
    button.addEventListener("pointerdown", press);
    button.addEventListener("pointerup", release);
    button.addEventListener("pointercancel", release);
    button.addEventListener("lostpointercapture", release);
  });

  const runButton = document.querySelector("#touch-run");
  const runPress = (event) => { event.preventDefault(); touchRunHeld = true; runButton.setAttribute("aria-pressed", "true"); };
  const runRelease = (event) => { event.preventDefault(); touchRunHeld = false; runButton.setAttribute("aria-pressed", "false"); };
  runButton.addEventListener("pointerdown", runPress);
  runButton.addEventListener("pointerup", runRelease);
  runButton.addEventListener("pointercancel", runRelease);
  runButton.addEventListener("lostpointercapture", runRelease);
  document.querySelector("#touch-deliver").addEventListener("pointerdown", (event) => {
    event.preventDefault();
    if (gameState === "playing") deliverGift();
  });
  document.querySelector("#touch-lamp").addEventListener("pointerdown", (event) => {
    event.preventDefault();
    toggleLamp();
  });
}

function resize() {
  const width = Math.max(1, shell.clientWidth);
  const height = Math.max(1, shell.clientHeight);
  const aspect = width / height;
  // Fit the whole level (x -14.5..14.5, z -13..13, houses up to y 3.7)
  // on screen at any aspect, including portrait phones.
  camera.updateMatrixWorld(true);
  const right = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0);
  const up = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 1);
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const x of [-14.6, 14.6]) for (const z of [-13.1, 13.1]) for (const y of [0, 3.8]) {
    const corner = new THREE.Vector3(x, y, z);
    const px = corner.dot(right);
    const py = corner.dot(up);
    minX = Math.min(minX, px); maxX = Math.max(maxX, px);
    minY = Math.min(minY, py); maxY = Math.max(maxY, py);
  }
  const neededW = (maxX - minX) * 1.03;
  const neededH = (maxY - minY) * 1.03;
  const viewHeight = Math.max(neededH, neededW / aspect);
  const viewWidth = viewHeight * aspect;
  const centerX = (minX + maxX) / 2;
  const centerY = (minY + maxY) / 2;
  camera.left = centerX - viewWidth / 2;
  camera.right = centerX + viewWidth / 2;
  camera.top = centerY + viewHeight / 2;
  camera.bottom = centerY - viewHeight / 2;
  camera.updateProjectionMatrix();
  renderer.setSize(width, height, false);
  composer.setSize(width, height);
  if (isPhone && qualityHigh) bloomPass.setSize(Math.ceil(width / 2), Math.ceil(height / 2));
}

function renderLoop(now) {
  requestAnimationFrame(renderLoop);
  const frameDelta = Math.min((now - previousTime) / 1000, 0.1);
  previousTime = now;
  if (gameState === "playing") {
    accumulator += frameDelta;
    let steps = 0;
    while (accumulator >= FIXED_DT && steps < 8) {
      fixedUpdate();
      accumulator -= FIXED_DT;
      steps += 1;
      if (gameState !== "playing") break;
    }
  } else {
    accumulator = 0;
  }

  if (toastTimer > 0) {
    toastTimer -= frameDelta;
    if (toastTimer <= 0) toast.classList.remove("show");
  }

  // Small idle motion keeps gift markers readable; simulation and echo tapes stay fixed-step.
  const pulse = 1 + Math.sin(now * 0.0026) * 0.045;
  for (const target of giftTargets) {
    if (!target.delivered) target.halo.scale.setScalar(pulse);
  }
  if (clockMinuteHand && currentLevel === 4) {
    clockMinuteHand.rotation.z = (loopTick / LOOP_TICKS) * Math.PI * 2;
  }
  updateSnow(frameDelta, now);
  updateBuildingFade(frameDelta);
  composer.render();
}

function init() {
  buildLevel(1);
  createPlayer();
  updatePlayerLamp();
  addSnowDots();
  createFootprints();
  setupInput();
  applyQuality();
  window.addEventListener("resize", resize);
  window.addEventListener("orientationchange", () => setTimeout(resize, 100));
  requestAnimationFrame((time) => {
    previousTime = time;
    renderLoop(time);
  });
  console.info(`NIGHTFOLD Step 2 ready — Three.js ${THREE_VERSION}; fixed simulation ${STEP_HZ} Hz.`);
}

window.__nightfold = {
  state: () => ({
    level: currentLevel, gameState, loopTick, delivered, carryingCrate, gateOpen,
    player: player ? { x: player.x, z: player.z } : null,
    echoes: echoes.length,
    platesHeld: currentLevel === 2 ? [harbourPlateHeld(0), harbourPlateHeld(1)] : null,
  }),
};

init();
