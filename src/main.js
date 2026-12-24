import * as THREE from "three";

// NIGHTFOLD — Step 1: deterministic grey-box prototype.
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
const STORAGE_KEY = "nightfold.step1.hollowStreet";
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

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x9aaebc);
scene.fog = new THREE.FogExp2(0x9aaebc, 0.022);

const camera = new THREE.OrthographicCamera(-16, 16, 10, -10, 0.1, 100);
camera.position.set(15, 22, 18);
camera.lookAt(0, 0, 0);

const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: "high-performance" });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.7));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.12;

const hemi = new THREE.HemisphereLight(0xc9d9e7, 0x263543, 1.35);
scene.add(hemi);
const moon = new THREE.DirectionalLight(0xc6d9ea, 2.0);
moon.position.set(-8, 18, 9);
moon.castShadow = true;
moon.shadow.mapSize.set(1024, 1024);
moon.shadow.camera.left = -18;
moon.shadow.camera.right = 18;
moon.shadow.camera.top = 18;
moon.shadow.camera.bottom = -18;
moon.shadow.bias = -0.00025;
scene.add(moon);

const materials = {
  snow: new THREE.MeshStandardMaterial({ color: 0xb7c6cf, roughness: 0.96 }),
  road: new THREE.MeshStandardMaterial({ color: 0x465766, roughness: 1 }),
  roadEdge: new THREE.MeshStandardMaterial({ color: 0x8599a7, roughness: 1 }),
  house: new THREE.MeshStandardMaterial({ color: 0x586b7b, roughness: 0.92 }),
  roof: new THREE.MeshStandardMaterial({ color: 0x344451, roughness: 0.96 }),
  door: new THREE.MeshStandardMaterial({ color: 0x263743, roughness: 0.9 }),
  window: new THREE.MeshStandardMaterial({ color: 0xe0ae69, emissive: 0x9b5826, emissiveIntensity: 0.72, roughness: 0.5 }),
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

const giftLocations = [
  { x: -6.35, z: -4.55, label: "A" },
  { x: -2.45, z: 4.55, label: "B" },
  { x: 7.10, z: -4.55, label: "C" },
];
const platePosition = new THREE.Vector2(-0.35, 2.05);
const gateBounds = { minX: 1.30, maxX: 1.83, minZ: -4.62, maxZ: 4.62 };

function addBox(parent, name, position, size, material, options = {}) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(size[0], size[1], size[2]), material);
  mesh.name = name;
  mesh.position.set(position[0], position[1], position[2]);
  mesh.castShadow = options.castShadow ?? true;
  mesh.receiveShadow = options.receiveShadow ?? true;
  parent.add(mesh);
  return mesh;
}

function addHouse(x, z, width, depth, frontSide) {
  const root = new THREE.Group();
  root.position.set(x, 0, z);
  scene.add(root);
  houseRoots.push(root);

  const bodyHeight = 3.4;
  const body = addBox(root, "house-body", [0, bodyHeight / 2, 0], [width, bodyHeight, depth], materials.house);
  blockers.push(body);
  visionBlockers.push(body);
  addBox(root, "flat-snow-roof", [0, bodyHeight + 0.13, 0], [width + 0.36, 0.3, depth + 0.36], materials.roof);

  const frontZ = frontSide === "north" ? depth / 2 + 0.012 : -depth / 2 - 0.012;
  const door = addBox(root, "door", [0, 1.02, frontZ], [0.84, 2.04, 0.11], materials.door);
  // Door geometry sits on the outside face; the building body remains the blocker.
  const windowZ = frontSide === "north" ? frontZ + 0.006 : frontZ - 0.006;
  addBox(root, "window-left", [-width * 0.29, 2.05, windowZ], [0.62, 0.76, 0.08], materials.window, { castShadow: false });
  addBox(root, "window-right", [width * 0.29, 2.05, windowZ], [0.62, 0.76, 0.08], materials.window, { castShadow: false });
  addBox(root, "door-step", [0, 0.12, frontZ + (frontSide === "north" ? 0.32 : -0.32)], [1.2, 0.24, 0.58], materials.roadEdge);
  return door;
}

function createStreet() {
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(34, 28), materials.snow);
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -0.09;
  ground.receiveShadow = true;
  scene.add(ground);

  const road = new THREE.Mesh(new THREE.PlaneGeometry(29, 7.5), materials.road);
  road.rotation.x = -Math.PI / 2;
  road.position.y = -0.035;
  road.receiveShadow = true;
  scene.add(road);

  // Snowbanks edge the street and keep the playable route readable.
  for (const z of [-4.05, 4.05]) {
    const curb = new THREE.Mesh(new THREE.BoxGeometry(29, 0.18, 0.28), materials.roadEdge);
    curb.position.set(0, 0.04, z);
    curb.receiveShadow = true;
    scene.add(curb);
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
    const boundary = addBox(scene, "boundary", [x, 0.7, z], [sx, 1.4, sz], materials.roof);
    blockers.push(boundary);
    visionBlockers.push(boundary);
  }

  createGate();
  createGiftTargets();
}

function createGate() {
  const gateRoot = new THREE.Group();
  gateRoot.position.set(1.56, 0, 0);
  scene.add(gateRoot);
  gateMesh = addBox(gateRoot, "street-gate", [0, 1.1, 0], [0.34, 2.2, 9.3], materials.gate);
  visionBlockers.push(gateMesh);
  addBox(gateRoot, "gate-post-left", [0, 1.15, -4.75], [0.48, 2.3, 0.42], materials.roof);
  addBox(gateRoot, "gate-post-right", [0, 1.15, 4.75], [0.48, 2.3, 0.42], materials.roof);

  plateMesh = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.09, 1.35), materials.plate);
  plateMesh.position.set(platePosition.x, 0.035, platePosition.y);
  plateMesh.receiveShadow = true;
  scene.add(plateMesh);

  const plateMark = new THREE.Mesh(
    new THREE.RingGeometry(0.42, 0.55, 32),
    new THREE.MeshBasicMaterial({ color: 0xc59a6c, transparent: true, opacity: 0.75, side: THREE.DoubleSide })
  );
  plateMark.rotation.x = -Math.PI / 2;
  plateMark.position.set(platePosition.x, 0.09, platePosition.y);
  scene.add(plateMark);

  gateLight = new THREE.PointLight(0xd9a56b, 0, 4.5, 2);
  gateLight.position.set(1.56, 2.7, 0);
  scene.add(gateLight);
}

function createGiftTargets() {
  for (let i = 0; i < giftLocations.length; i++) {
    const loc = giftLocations[i];
    const root = new THREE.Group();
    root.position.set(loc.x, 0, loc.z);
    scene.add(root);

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

function createCharacter({ isEcho = false } = {}) {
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

  const lamp = new THREE.Mesh(
    new THREE.SphereGeometry(0.105, 10, 8),
    new THREE.MeshBasicMaterial({ color: 0xffc27c })
  );
  lamp.position.set(0.25, 0.98, 0.24);
  group.add(lamp);

  const lampGlow = new THREE.PointLight(0xffb66c, isEcho ? 0.45 : 0.25, isEcho ? 2.0 : 1.0, 2);
  lampGlow.position.copy(lamp.position);
  group.add(lampGlow);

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
      new THREE.RingGeometry(0.22, 0.38, 20),
      new THREE.MeshBasicMaterial({ color: 0xd8eaf0, transparent: true, opacity: 0.35, side: THREE.DoubleSide })
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.055;
    group.add(ring);
    group.userData.ring = ring;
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
    const worldAngle = echo.state.yaw + a;
    tempVecA.set(echo.state.x, 1.0, echo.state.z);
    tempVecB.set(Math.cos(worldAngle), 0, Math.sin(worldAngle));
    raycaster.set(tempVecA, tempVecB);
    raycaster.far = VISION_RANGE;
    const hits = raycaster.intersectObjects(visionBlockers, false);
    const dist = hits.length ? Math.max(0.15, hits[0].distance) : VISION_RANGE;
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
  player.running = keys.has("ShiftLeft") || keys.has("ShiftRight") || touchRunHeld;

  if (magnitude > 0) {
    dx /= magnitude;
    dz /= magnitude;
    player.yaw = Math.atan2(dz, dx);
    const speed = player.running ? 5.15 : 3.15;
    const nextX = player.x + dx * speed * dt;
    const nextZ = player.z + dz * speed * dt;
    if (canOccupy(nextX, player.z)) player.x = nextX;
    if (canOccupy(player.x, nextZ)) player.z = nextZ;
  }
  setCharacterPose(playerModel, player.x, player.z, player.yaw);
}

function updateEchoesForTick(tick) {
  for (const echo of echoes) {
    const state = echo.tape[Math.min(tick, echo.tape.length - 1)];
    if (!state) {
      echo.model.visible = false;
      continue;
    }
    echo.model.visible = true;
    echo.state = state;
    setCharacterPose(echo.model, state.x, state.z, state.yaw);
    updateVisionCone(echo);
  }
}

function actorOnPlate(x, z) {
  const dx = x - platePosition.x;
  const dz = z - platePosition.y;
  return dx * dx + dz * dz < 0.84 * 0.84;
}

function updateGate(tick) {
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
  if (distance < 0.55 || distance > VISION_RANGE) return false;
  const forwardX = Math.cos(state.yaw);
  const forwardZ = Math.sin(state.yaw);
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
      vision.material.opacity = active ? 0.45 : 0.30;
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
  pips.forEach((pip, index) => pip.classList.toggle("done", index < delivered));
}

function showToast(message) {
  toast.textContent = message;
  toast.classList.add("show");
  toastTimer = 1.1;
}

function addEcho(tape) {
  const model = createCharacter({ isEcho: true });
  model.visible = true;
  echoes.push({ tape, model, state: null });
  echoCountReadout.textContent = String(echoes.length);
}

function rewindLoop() {
  // Save this complete 75-second run as a deterministic recording.
  if (activeTape.length === LOOP_TICKS) addEcho(activeTape);
  persistProgress();
  activeTape = [];
  loopTick = 0;
  gateOpenUntil = 0;
  gateOpen = false;
  player.x = PLAYER_START.x;
  player.z = PLAYER_START.y;
  player.yaw = 0;
  player.running = false;
  setCharacterPose(playerModel, player.x, player.z, player.yaw);
  warningTicks = 0;
  warningEcho = null;
  updateWarningMeter();
  updateEchoesForTick(0);
  showToast("TIME REWINDS · 3S GRACE");
  updateHud();
}

function resetLevel() {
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

function retryLoop() {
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
  hud.hidden = true;
  playHint.hidden = true;
  touchUI.hidden = true;
  clearScreen.hidden = false;
  try {
    const stored = JSON.parse(localStorage.getItem(STORAGE_KEY) || "{}");
    stored.completed = true;
    stored.inProgress = false;
    stored.echoes = echoes.length;
    delete stored.echoTapes;
    delete stored.delivered;
    stored.completedAt = new Date().toISOString();
    localStorage.setItem(STORAGE_KEY, JSON.stringify(stored));
  } catch (error) {
    console.warn("Could not save NIGHTFOLD progress:", error);
  }
}

function persistProgress() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({
      inProgress: true,
      delivered,
      echoTapes: echoes.map((echo) => echo.tape),
    }));
  } catch (error) {
    console.warn("Could not save NIGHTFOLD progress:", error);
  }
}

function restoreProgress() {
  try {
    const stored = JSON.parse(localStorage.getItem(STORAGE_KEY) || "null");
    if (!stored || stored.inProgress !== true) return;
    delivered = THREE.MathUtils.clamp(Number(stored.delivered) || 0, 0, giftTargets.length);
    for (let i = 0; i < delivered; i++) {
      giftTargets[i].delivered = true;
      giftTargets[i].root.visible = false;
    }
    if (Array.isArray(stored.echoTapes)) {
      for (const tape of stored.echoTapes) {
        if (Array.isArray(tape) && tape.length === LOOP_TICKS) addEcho(tape);
      }
    }
    updateGiftHud();
    updateHud();
  } catch (error) {
    console.warn("Could not restore NIGHTFOLD progress:", error);
  }
}

function startGame() {
  resetLevel();
  restoreProgress();
  persistProgress();
  gameState = "playing";
  startScreen.hidden = true;
  caughtScreen.hidden = true;
  clearScreen.hidden = true;
  hud.hidden = false;
  playHint.hidden = false;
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

  if (checkDetection()) return;

  activeTape.push({
    x: player.x,
    z: player.z,
    yaw: player.yaw,
    running: player.running ? 1 : 0,
  });

  loopTick += 1;
  updateHud();

  if (loopTick >= LOOP_TICKS) rewindLoop();
}

function addSnowDots() {
  // A small in-code particle field provides readable grey-box depth without image assets.
  const count = 220;
  const positions = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    positions[i * 3] = (Math.random() - 0.5) * 28;
    positions[i * 3 + 1] = 0.25 + Math.random() * 8;
    positions[i * 3 + 2] = (Math.random() - 0.5) * 24;
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  const material = new THREE.PointsMaterial({ color: 0xeaf2f6, size: 0.055, transparent: true, opacity: 0.56, depthWrite: false });
  const points = new THREE.Points(geometry, material);
  points.name = "greybox-snow-points";
  scene.add(points);
}

let touchRunHeld = false;

function setupInput() {
  window.addEventListener("keydown", (event) => {
    if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Space"].includes(event.code)) event.preventDefault();
    keys.add(event.code);
    if (event.code === "KeyE" && gameState === "playing" && !event.repeat) deliverGift();
    if (event.code === "KeyR" && gameState === "caught") retryLoop();
    if (event.code === "KeyR" && gameState === "clear") startGame();
    if (event.code === "Enter" && gameState === "title") startGame();
  });
  window.addEventListener("keyup", (event) => keys.delete(event.code));
  window.addEventListener("blur", () => keys.clear());

  document.querySelector("#start-button").addEventListener("click", startGame);
  document.querySelector("#retry-button").addEventListener("click", retryLoop);
  document.querySelector("#replay-button").addEventListener("click", startGame);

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
}

function resize() {
  const width = Math.max(1, shell.clientWidth);
  const height = Math.max(1, shell.clientHeight);
  const aspect = width / height;
  const viewHeight = 20;
  camera.left = -viewHeight * aspect / 2;
  camera.right = viewHeight * aspect / 2;
  camera.top = viewHeight / 2;
  camera.bottom = -viewHeight / 2;
  camera.updateProjectionMatrix();
  renderer.setSize(width, height, false);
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
  renderer.render(scene, camera);
}

function init() {
  createStreet();
  createPlayer();
  addSnowDots();
  setupInput();
  resize();
  window.addEventListener("resize", resize);
  window.addEventListener("orientationchange", () => setTimeout(resize, 100));
  requestAnimationFrame((time) => {
    previousTime = time;
    renderLoop(time);
  });
  console.info(`NIGHTFOLD Step 1 ready — Three.js ${THREE_VERSION}; fixed simulation ${STEP_HZ} Hz.`);
}

init();
