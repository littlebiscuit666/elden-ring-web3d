import * as THREE from 'three';
import { sound } from './audio.js';
import { ARENA_HALF_L, ARENA_HALF_W, createArena, createBossModel, createPlayerModel } from './models.js';

// --- DOM References ---
const canvas = document.getElementById('game-canvas');
const hpFill = document.getElementById('hp-fill');
const hpTrail = document.getElementById('hp-trail');
const staminaFill = document.getElementById('stamina-fill');
const staminaTrail = document.getElementById('stamina-trail');
const flaskCountEl = document.getElementById('flask-count');
const bossHud = document.getElementById('boss-hud');
const bossHpFill = document.getElementById('boss-hp-fill');
const bossHpTrail = document.getElementById('boss-hp-trail');
const bossPhaseTag = document.getElementById('boss-phase-tag');
const bossDmgNum = document.getElementById('boss-dmg-num');
const lockReticle = document.getElementById('lock-reticle');
const iframeBadge = document.getElementById('iframe-badge');
const damageFlash = document.getElementById('damage-flash');
const overlayScreen = document.getElementById('overlay-screen');
const bannerTitle = document.getElementById('banner-title');
const bannerSub = document.getElementById('banner-sub');
const loadingContainer = document.getElementById('loading-container');
const loadingLabel = document.getElementById('loading-label');
const loadingFill = document.getElementById('loading-fill');
const startBtn = document.getElementById('start-btn');
const pauseScreen = document.getElementById('pause-screen');
const resumeBtn = document.getElementById('resume-btn');
const restartBtn = document.getElementById('restart-btn');

// --- Three.js Setup ---
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.25));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.4;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(56, window.innerWidth / window.innerHeight, 0.1, 140);
// Subtle fill light attached to camera so player & boss silhouettes are always clearly visible
const camFillLight = new THREE.PointLight(0xdce6ff, 1.35, 22, 1.4);
camera.add(camFillLight);
scene.add(camera);

// --- Asset Loading Manager (gates fog-gate entry until all models/textures/shaders are ready) ---
let assetsReady = false;
const loadingManager = new THREE.LoadingManager();
const inFlightProgress = new Map();
let trackedLoaded = 0;
let trackedTotal = 1;

function refreshLoadingUI(statusText) {
  if (assetsReady) return;
  let partial = 0;
  for (const frac of inFlightProgress.values()) partial += frac;
  const pct = Math.min(99, Math.round(((trackedLoaded + partial) / Math.max(1, trackedTotal)) * 100));
  loadingFill.style.width = `${pct}%`;
  loadingLabel.textContent = statusText || `正在加载模型与贴图... ${pct}%`;
}

loadingManager.onStart = (url, itemsLoaded, itemsTotal) => {
  trackedLoaded = itemsLoaded;
  trackedTotal = itemsTotal;
  if (!inFlightProgress.has(url)) inFlightProgress.set(url, 0);
  refreshLoadingUI();
};

loadingManager.onAssetProgress = (url, loaded, total) => {
  inFlightProgress.set(url, Math.min(0.99, loaded / Math.max(1, total)));
  refreshLoadingUI();
};

loadingManager.onProgress = (url, itemsLoaded, itemsTotal) => {
  trackedLoaded = itemsLoaded;
  trackedTotal = itemsTotal;
  inFlightProgress.delete(url);
  refreshLoadingUI();
};

loadingManager.onError = (url) => {
  console.warn('Asset failed to load:', url);
  inFlightProgress.delete(url);
};

const arena = createArena(scene, loadingManager);
const playerModel = createPlayerModel();
scene.add(playerModel.root);

const bossModel = createBossModel(loadingManager);
scene.add(bossModel.root);

const shaderCompileReady = bossModel.weaponsReady
  ? bossModel.weaponsReady.then(async () => {
      const prevP1 = bossModel.phase1WeaponGroup.visible;
      const prevP2 = bossModel.phase2WeaponGroup.visible;
      bossModel.phase1WeaponGroup.visible = true;
      bossModel.phase2WeaponGroup.visible = true;
      if (renderer.compileAsync) {
        await renderer.compileAsync(scene, camera);
      } else {
        renderer.compile(scene, camera);
      }
      bossModel.phase1WeaponGroup.visible = prevP1;
      bossModel.phase2WeaponGroup.visible = prevP2;
    })
  : Promise.resolve();

loadingManager.onLoad = async () => {
  refreshLoadingUI('正在预编译着色器... 99%');
  await shaderCompileReady;
  assetsReady = true;
  loadingFill.style.width = '100%';
  loadingLabel.textContent = '加载完成 · READY 100%';
  startBtn.disabled = false;
  startBtn.textContent = '穿越雾门 · ENTER FOG GATE';
};

// --- VFX Pool (Pooled Sparks & Shared Shockwave Rings) ---
const vfxList = [];
const SHARED_RING_GEO = new THREE.RingGeometry(0.4, 0.85, 36);

const SPARK_POOL_SIZE = 16;
const SPARK_MAX_COUNT = 26;
const sparkPool = Array.from({ length: SPARK_POOL_SIZE }, () => {
  const positions = new Float32Array(SPARK_MAX_COUNT * 3);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setDrawRange(0, 0);
  const mat = new THREE.PointsMaterial({
    color: 0xffb84d,
    size: 0.16,
    transparent: true,
    opacity: 1,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const mesh = new THREE.Points(geo, mat);
  mesh.visible = false;
  mesh.frustumCulled = false;
  scene.add(mesh);
  return {
    active: false,
    mesh,
    geo,
    mat,
    positions,
    vx: new Float32Array(SPARK_MAX_COUNT),
    vy: new Float32Array(SPARK_MAX_COUNT),
    vz: new Float32Array(SPARK_MAX_COUNT),
    count: 0,
    life: 0,
    maxLife: 0.45,
  };
});

function spawnSparks(pos, color = 0xffb84d, count = 14, speed = 7) {
  const slot = sparkPool.find((s) => !s.active);
  if (!slot) return;
  const n = Math.min(count, SPARK_MAX_COUNT);
  slot.active = true;
  slot.count = n;
  slot.life = 0.45;
  slot.maxLife = 0.45;
  slot.mat.color.setHex(color);
  slot.mat.opacity = 1;
  for (let i = 0; i < n; i++) {
    slot.positions[i * 3] = pos.x;
    slot.positions[i * 3 + 1] = pos.y;
    slot.positions[i * 3 + 2] = pos.z;
    slot.vx[i] = (Math.random() - 0.5) * speed;
    slot.vy[i] = Math.random() * speed * 0.8 + 1.5;
    slot.vz[i] = (Math.random() - 0.5) * speed;
  }
  slot.geo.attributes.position.needsUpdate = true;
  slot.geo.setDrawRange(0, n);
  slot.mesh.visible = true;
}

function spawnShockwave(pos, maxRadius = 5.2, color = 0xff7722) {
  const mat = new THREE.MeshBasicMaterial({
    color,
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.88,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const mesh = new THREE.Mesh(SHARED_RING_GEO, mat);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.set(pos.x, 0.08, pos.z);
  scene.add(mesh);
  vfxList.push({ type: 'ring', mesh, maxRadius, life: 0.42, maxLife: 0.42, sharedGeo: true });
}

function updateVFX(dt) {
  for (let i = 0; i < SPARK_POOL_SIZE; i++) {
    const s = sparkPool[i];
    if (!s.active) continue;
    s.life -= dt;
    if (s.life <= 0) {
      s.active = false;
      s.mesh.visible = false;
      continue;
    }
    const t = 1 - s.life / s.maxLife;
    for (let j = 0; j < s.count; j++) {
      s.vy[j] -= 14 * dt;
      s.positions[j * 3] += s.vx[j] * dt;
      s.positions[j * 3 + 1] = Math.max(0.05, s.positions[j * 3 + 1] + s.vy[j] * dt);
      s.positions[j * 3 + 2] += s.vz[j] * dt;
    }
    s.geo.attributes.position.needsUpdate = true;
    s.mat.opacity = 1 - t;
  }

  for (let i = vfxList.length - 1; i >= 0; i--) {
    const v = vfxList[i];
    v.life -= dt;
    const t = 1 - Math.max(0, v.life / v.maxLife);
    if (v.type === 'ring') {
      const s = 1 + t * v.maxRadius;
      v.mesh.scale.set(s, s, 1);
      v.mesh.material.opacity = (1 - t) * 0.85;
    }

    if (v.life <= 0) {
      scene.remove(v.mesh);
      if (!v.sharedGeo) v.mesh.geometry.dispose();
      v.mesh.material.dispose();
      vfxList.splice(i, 1);
    }
  }
}

// --- Traveling Abyssal Wave Projectiles (Phase 2) ---
const abyssWaves = [];
const SHARED_WAVE_COL_GEO = new THREE.ConeGeometry(0.85, 2.8, 12, 1, true);
const SHARED_WAVE_RING_GEO = new THREE.RingGeometry(0.5, 1.35, 24);

function spawnAbyssWave(origin, dir) {
  const group = new THREE.Group();
  const colMat = new THREE.MeshBasicMaterial({
    color: 0x00e5ff,
    transparent: true,
    opacity: 0.78,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const colMesh = new THREE.Mesh(SHARED_WAVE_COL_GEO, colMat);
  colMesh.position.y = 1.4;
  group.add(colMesh);

  const ringMat = new THREE.MeshBasicMaterial({
    color: 0x9d4edd,
    transparent: true,
    opacity: 0.85,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const ringMesh = new THREE.Mesh(SHARED_WAVE_RING_GEO, ringMat);
  ringMesh.rotation.x = -Math.PI / 2;
  ringMesh.position.y = 0.08;
  group.add(ringMesh);

  group.position.set(origin.x, 0, origin.z);
  scene.add(group);
  abyssWaves.push({
    group,
    colMat,
    ringMat,
    dir: dir.clone().normalize(),
    speed: 14.5,
    life: 1.35,
    maxLife: 1.35,
    hit: false,
    sparkTimer: 0,
  });
}

function updateAbyssWaves(dt) {
  for (let i = abyssWaves.length - 1; i >= 0; i--) {
    const w = abyssWaves[i];
    w.life -= dt;
    w.group.position.addScaledVector(w.dir, w.speed * dt);
    w.group.children[0].rotation.y += dt * 9;
    w.group.children[1].rotation.z -= dt * 7;

    const fade = Math.max(0, w.life / w.maxLife);
    w.colMat.opacity = 0.78 * fade;
    w.ringMat.opacity = 0.85 * fade;

    w.sparkTimer -= dt;
    if (w.sparkTimer <= 0) {
      w.sparkTimer = 0.22;
      spawnSparks(w.group.position.clone().add(new THREE.Vector3(0, 0.4, 0)), 0x38e8ff, 4, 4);
    }

    if (!w.hit && player.state !== 'dead') {
      const d = Math.hypot(player.pos.x - w.group.position.x, player.pos.z - w.group.position.z);
      if (d < 1.55) {
        w.hit = true;
        damagePlayer(28);
      }
    }

    const outOfBounds =
      Math.abs(w.group.position.x) > ARENA_HALF_W ||
      Math.abs(w.group.position.z) > ARENA_HALF_L;

    if (w.life <= 0 || outOfBounds) {
      scene.remove(w.group);
      w.colMat.dispose();
      w.ringMat.dispose();
      abyssWaves.splice(i, 1);
    }
  }
}

// --- 3D Sword Slash Trail Ribbon (Zero-Allocation Ring Buffer) ---
const MAX_TRAIL_QUADS = 24;
const trailPositions = new Float32Array(MAX_TRAIL_QUADS * 6 * 3);
const trailColors = new Float32Array(MAX_TRAIL_QUADS * 6 * 3);
const trailGeo = new THREE.BufferGeometry();
trailGeo.setAttribute('position', new THREE.BufferAttribute(trailPositions, 3));
trailGeo.setAttribute('color', new THREE.BufferAttribute(trailColors, 3));
const trailMat = new THREE.MeshBasicMaterial({
  vertexColors: true,
  side: THREE.DoubleSide,
  transparent: true,
  opacity: 0.72,
  blending: THREE.AdditiveBlending,
  depthWrite: false,
});
const trailMesh = new THREE.Mesh(trailGeo, trailMat);
trailMesh.frustumCulled = false;
scene.add(trailMesh);

const trailSlots = Array.from({ length: MAX_TRAIL_QUADS }, () => ({
  life: 0,
  maxLife: 0.24,
  r: 0.22,
  g: 0.6,
  b: 1.0,
}));
let trailHead = 0;
const prevTip = new THREE.Vector3();
const prevBase = new THREE.Vector3();
const curTipTmp = new THREE.Vector3();
const curBaseTmp = new THREE.Vector3();
let trailActive = false;

function emitBossSwordTrail() {
  bossModel.swordTip.getWorldPosition(curTipTmp);
  bossModel.swordBase.getWorldPosition(curBaseTmp);

  if (!trailActive) {
    prevTip.copy(curTipTmp);
    prevBase.copy(curBaseTmp);
    trailActive = true;
    return;
  }

  if (curTipTmp.distanceToSquared(prevTip) < 0.002) return;

  const baseIdx = trailHead * 18;
  trailPositions[baseIdx + 0] = prevBase.x; trailPositions[baseIdx + 1] = prevBase.y; trailPositions[baseIdx + 2] = prevBase.z;
  trailPositions[baseIdx + 3] = prevTip.x;  trailPositions[baseIdx + 4] = prevTip.y;  trailPositions[baseIdx + 5] = prevTip.z;
  trailPositions[baseIdx + 6] = curTipTmp.x; trailPositions[baseIdx + 7] = curTipTmp.y; trailPositions[baseIdx + 8] = curTipTmp.z;
  trailPositions[baseIdx + 9] = prevBase.x; trailPositions[baseIdx + 10] = prevBase.y; trailPositions[baseIdx + 11] = prevBase.z;
  trailPositions[baseIdx + 12] = curTipTmp.x; trailPositions[baseIdx + 13] = curTipTmp.y; trailPositions[baseIdx + 14] = curTipTmp.z;
  trailPositions[baseIdx + 15] = curBaseTmp.x; trailPositions[baseIdx + 16] = curBaseTmp.y; trailPositions[baseIdx + 17] = curBaseTmp.z;

  const slot = trailSlots[trailHead];
  slot.life = 0.24;
  slot.maxLife = 0.24;
  if (boss.phase === 2) {
    slot.r = 0.15; slot.g = 0.88; slot.b = 1.0;
  } else {
    slot.r = 0.22; slot.g = 0.6; slot.b = 1.0;
  }

  trailHead = (trailHead + 1) % MAX_TRAIL_QUADS;
  trailGeo.attributes.position.needsUpdate = true;

  prevTip.copy(curTipTmp);
  prevBase.copy(curBaseTmp);
}

function updateSwordTrail(dt) {
  let dirty = false;
  for (let i = 0; i < MAX_TRAIL_QUADS; i++) {
    const slot = trailSlots[i];
    const baseIdx = i * 18;
    if (slot.life > 0) {
      slot.life = Math.max(0, slot.life - dt);
      const a = slot.life / slot.maxLife;
      const r = slot.r * a;
      const g = slot.g * a;
      const b = slot.b * a;
      for (let v = 0; v < 6; v++) {
        const idx = baseIdx + v * 3;
        trailColors[idx] = r;
        trailColors[idx + 1] = g;
        trailColors[idx + 2] = b;
      }
      if (slot.life <= 0) {
        for (let k = 0; k < 18; k++) trailPositions[baseIdx + k] = 0;
        trailGeo.attributes.position.needsUpdate = true;
      }
      dirty = true;
    }
  }
  if (dirty) {
    trailGeo.attributes.color.needsUpdate = true;
  }
}

// --- Game & Combat State ---
let gameRunning = false;
let gamePaused = false;
let gameEnded = false;
let hitStopTimer = 0;
let cameraShake = 0;
let dmgPopupTimer = 0;
let accumulatedDmg = 0;
let iframeBadgeTimer = 0;

const keys = {};
let camYaw = 0;
let camPitch = 0.28;
let isLockedOn = false;
const camTargetPos = new THREE.Vector3();
const camPosSmooth = new THREE.Vector3(0, 3.5, 14);

const player = {
  pos: new THREE.Vector3(0, 0, 11),
  vel: new THREE.Vector3(),
  yaw: Math.PI,
  hp: 100,
  maxHp: 100,
  stamina: 100,
  maxStamina: 100,
  staminaRegenDelay: 0,
  flasks: 3,
  state: 'idle', // idle | roll | attack_light | attack_heavy | heal | hurt | dead
  stateTime: 0,
  stateDuration: 0,
  comboStep: 0, // 0, 1, 2
  rollDir: new THREE.Vector3(0, 0, -1),
  inIframes: false,
  hitDealtThisSwing: false,
  bufferedAction: null, // 'roll' | 'light' | 'heavy' | 'heal'
};

const boss = {
  pos: new THREE.Vector3(0, 0, -9),
  yaw: 0,
  scale: 1.0,
  hp: 1200,
  maxHp: 1200,
  poise: 100,
  maxPoise: 100,
  phase: 1,
  state: 'idle', // idle | sweep | slam | lunge | spin_slash | trident_flurry | abyss_wave | tidal_leap | stagger | phase2 | dead
  stateTime: 0,
  stateDuration: 1.0,
  subPhase: 'windup', // windup | active | recovery
  attackCooldown: 1.1,
  hitPlayerThisSwing: false,
  dodgedThisSwing: false,
  shockwaveSpawned: false,
  phase2Stage: 0,
  skillStep: 0,
  lungeDir: new THREE.Vector3(),
  strafeSign: 1,
};

function resetGame() {
  gameEnded = false;
  hitStopTimer = 0;
  cameraShake = 0;
  accumulatedDmg = 0;
  dmgPopupTimer = 0;
  isLockedOn = true; // Auto-lock or easy toggle right away

  player.pos.set(0, 0, 11);
  player.vel.set(0, 0, 0);
  player.yaw = Math.PI;
  player.hp = player.maxHp;
  player.stamina = player.maxStamina;
  player.staminaRegenDelay = 0;
  player.flasks = 3;
  player.state = 'idle';
  player.stateTime = 0;
  player.comboStep = 0;
  player.inIframes = false;
  player.bufferedAction = null;

  boss.pos.set(0, 0, -9);
  boss.yaw = 0;
  boss.scale = 1.0;
  boss.hp = boss.maxHp;
  boss.poise = boss.maxPoise;
  boss.phase = 1;
  boss.state = 'idle';
  boss.stateTime = 0;
  boss.attackCooldown = 1.0;
  boss.hitPlayerThisSwing = false;
  boss.dodgedThisSwing = false;
  boss.phase2Stage = 0;
  boss.skillStep = 0;
  bossPhaseTag.textContent = 'PHASE I';
  bossModel.setPhaseWeapon?.(1);
  bossModel.root.scale.setScalar(1.0);
  bossModel.bladeMat.emissiveIntensity = 0.25;
  bossModel.weaponLight.intensity = 2.5;
  bossModel.root.position.copy(boss.pos);
  bossModel.root.rotation.y = boss.yaw;
  bossModel.body.rotation.x = 0;
  if (bossModel.animState) {
    bossModel.animState.activeAction?.stop();
    bossModel.animState.activeAction = null;
    bossModel.animState.activeClipName = null;
  }

  for (let i = abyssWaves.length - 1; i >= 0; i--) {
    const w = abyssWaves[i];
    scene.remove(w.group);
    w.colMat.dispose();
    w.ringMat.dispose();
    abyssWaves.splice(i, 1);
  }
  for (let i = vfxList.length - 1; i >= 0; i--) {
    const v = vfxList[i];
    scene.remove(v.mesh);
    if (!v.sharedGeo) v.mesh.geometry.dispose();
    v.mesh.material.dispose();
    vfxList.splice(i, 1);
  }
  for (let i = 0; i < SPARK_POOL_SIZE; i++) {
    sparkPool[i].active = false;
    sparkPool[i].mesh.visible = false;
  }

  camYaw = 0;
  camPitch = 0.28;
  camPosSmooth.set(0, 4.2, 16.5);

  bossHud.classList.add('visible');
  overlayScreen.classList.add('hidden');
  loadingContainer.classList.add('hidden');
  updateHUD();
}

function togglePause() {
  if (!gameRunning || gameEnded) return;
  gamePaused = !gamePaused;
  if (gamePaused) {
    pauseScreen.classList.remove('hidden');
    if (document.pointerLockElement === canvas) {
      document.exitPointerLock?.();
    }
  } else {
    pauseScreen.classList.add('hidden');
    safeRequestPointerLock();
  }
}

// --- Input Handling ---
window.addEventListener('keydown', (e) => {
  const code = e.code;
  if (code === 'Tab') e.preventDefault();
  keys[code] = true;

  if (!gameRunning || gameEnded) return;

  if (code === 'KeyP') {
    togglePause();
    return;
  }
  if (gamePaused) return;

  if (code === 'Space') {
    e.preventDefault();
    tryOrBufferAction('roll');
  } else if (code === 'KeyJ') {
    tryOrBufferAction('light');
  } else if (code === 'KeyK') {
    tryOrBufferAction('heavy');
  } else if (code === 'KeyR') {
    tryOrBufferAction('heal');
  } else if (code === 'Tab' || code === 'KeyQ') {
    isLockedOn = !isLockedOn;
  } else if (code === 'KeyM') {
    toggleMixamoPreview();
  }
});

let mixamoPreviewMode = false;
let kimodoClipIndex = -1;
const KIMODO_CLIP_ORDER = ['Boss_Kimodo_Dance', 'Boss_Kimodo_Fall', 'Boss_Kimodo_Slash'];

function toggleMixamoPreview() {
  const anim = bossModel?.animState;
  if (!anim || !anim.mixer) {
    console.warn('Boss Kimodo animation not loaded yet');
    return;
  }
  const available = KIMODO_CLIP_ORDER.filter((n) => anim.actions[n]);
  const clipNames = available.length > 0 ? available : Object.keys(anim.actions);
  if (clipNames.length === 0) return;

  if (anim.activeAction) {
    anim.activeAction.stop();
    anim.activeAction = null;
  }

  kimodoClipIndex += 1;
  if (kimodoClipIndex >= clipNames.length) {
    kimodoClipIndex = -1;
    mixamoPreviewMode = false;
    console.log('[Kimodo Preview] OFF: back to procedural skeleton');
    return;
  }

  mixamoPreviewMode = true;
  const clipName = clipNames[kimodoClipIndex];
  const action = anim.actions[clipName];
  anim.activeAction = action;
  action.reset();
  action.setLoop(THREE.LoopRepeat);
  action.play();
  console.log(`[Kimodo Preview] (${kimodoClipIndex + 1}/${clipNames.length}):`, clipName);
}

window.addEventListener('keyup', (e) => {
  keys[e.code] = false;
});

window.addEventListener('mousemove', (e) => {
  if (document.pointerLockElement === canvas && !isLockedOn) {
    camYaw -= e.movementX * 0.0026;
    camPitch = THREE.MathUtils.clamp(camPitch + e.movementY * 0.0022, -0.1, 0.85);
  }
});

function safeRequestPointerLock() {
  try {
    const res = canvas.requestPointerLock?.();
    if (res && typeof res.catch === 'function') {
      res.catch(() => {});
    }
  } catch {
    // Ignore pointer lock restrictions in embedded contexts
  }
}

canvas.addEventListener('mousedown', (e) => {
  if (!gameRunning || gameEnded || gamePaused) return;
  sound.init();
  if (document.pointerLockElement !== canvas) {
    safeRequestPointerLock();
  }
  if (e.button === 0) tryOrBufferAction('light');
  else if (e.button === 2) tryOrBufferAction('heavy');
  else if (e.button === 1) {
    e.preventDefault();
    isLockedOn = !isLockedOn;
  }
});

canvas.addEventListener('contextmenu', (e) => e.preventDefault());

startBtn.addEventListener('click', () => {
  if (!assetsReady) return;
  sound.init();
  gameRunning = true;
  gamePaused = false;
  pauseScreen.classList.add('hidden');
  resetGame();
  safeRequestPointerLock();
});

resumeBtn.addEventListener('click', () => {
  if (gamePaused) togglePause();
});

restartBtn.addEventListener('click', () => {
  if (!assetsReady) return;
  sound.init();
  gamePaused = false;
  pauseScreen.classList.add('hidden');
  resetGame();
  safeRequestPointerLock();
});

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

// --- Player Actions & Input Buffering ---
const _moveCamFwd = new THREE.Vector3();
const _moveCamRight = new THREE.Vector3();
const _moveDir = new THREE.Vector3();
const _upAxis = new THREE.Vector3(0, 1, 0);

function getMoveInputVector() {
  let forward = 0;
  let right = 0;
  if (keys['KeyW'] || keys['ArrowUp']) forward += 1;
  if (keys['KeyS'] || keys['ArrowDown']) forward -= 1;
  if (keys['KeyD'] || keys['ArrowRight']) right += 1;
  if (keys['KeyA'] || keys['ArrowLeft']) right -= 1;

  if (forward === 0 && right === 0) return null;

  camera.getWorldDirection(_moveCamFwd);
  _moveCamFwd.y = 0;
  _moveCamFwd.normalize();

  _moveCamRight.crossVectors(_moveCamFwd, _upAxis).normalize();
  _moveDir
    .set(0, 0, 0)
    .addScaledVector(_moveCamFwd, forward)
    .addScaledVector(_moveCamRight, right)
    .normalize();
  return _moveDir;
}

function tryOrBufferAction(action) {
  if (player.state === 'dead') return;
  if (player.state === 'idle') {
    executeAction(action);
  } else if (player.stateTime >= player.stateDuration * 0.55) {
    // Classic Souls input buffer in latter half of animation
    player.bufferedAction = action;
  }
}

function executeAction(action) {
  player.bufferedAction = null;
  if (action === 'roll') {
    if (player.stamina < 20) return;
    player.stamina = Math.max(0, player.stamina - 22);
    player.staminaRegenDelay = 0.65;
    player.state = 'roll';
    player.stateTime = 0;
    player.stateDuration = 0.56;
    const inputDir = getMoveInputVector();
    if (inputDir) {
      player.rollDir.copy(inputDir);
      player.yaw = Math.atan2(inputDir.x, inputDir.z);
    } else {
      player.rollDir.set(Math.sin(player.yaw), 0, Math.cos(player.yaw));
    }
    sound.playRoll();
  } else if (action === 'light') {
    if (player.stamina < 14) return;
    player.stamina = Math.max(0, player.stamina - 16);
    player.staminaRegenDelay = 0.65;
    player.state = 'attack_light';
    player.stateTime = 0;
    player.stateDuration = player.comboStep === 2 ? 0.52 : 0.42;
    player.hitDealtThisSwing = false;
    faceTargetOrInput();
    sound.playSlash(false);
  } else if (action === 'heavy') {
    if (player.stamina < 28) return;
    player.stamina = Math.max(0, player.stamina - 30);
    player.staminaRegenDelay = 0.85;
    player.state = 'attack_heavy';
    player.stateTime = 0;
    player.stateDuration = 0.78;
    player.comboStep = 0;
    player.hitDealtThisSwing = false;
    faceTargetOrInput();
    sound.playSlash(true);
  } else if (action === 'heal') {
    if (player.flasks <= 0 || player.hp >= player.maxHp) return;
    player.flasks -= 1;
    player.state = 'heal';
    player.stateTime = 0;
    player.stateDuration = 0.68;
    player.hp = Math.min(player.maxHp, player.hp + 55);
    sound.playHeal();
    spawnSparks(player.pos.clone().add(new THREE.Vector3(0, 1.1, 0)), 0xffcf54, 18, 5);
    updateHUD();
  }
}

function faceTargetOrInput() {
  if (isLockedOn) {
    const dx = boss.pos.x - player.pos.x;
    const dz = boss.pos.z - player.pos.z;
    player.yaw = Math.atan2(dx, dz);
  } else {
    const dir = getMoveInputVector();
    if (dir) player.yaw = Math.atan2(dir.x, dir.z);
  }
}

// --- Collision Helpers ---
function resolveArenaCollisions(pos, radius) {
  pos.x = THREE.MathUtils.clamp(pos.x, -(ARENA_HALF_W - radius), ARENA_HALF_W - radius);
  pos.z = THREE.MathUtils.clamp(pos.z, -(ARENA_HALF_L - radius), ARENA_HALF_L - radius);
  for (const p of arena.pillars) {
    const dx = pos.x - p.x;
    const dz = pos.z - p.z;
    const dist = Math.hypot(dx, dz);
    const minDist = p.r + radius;
    if (dist < minDist && dist > 0.0001) {
      const push = (minDist - dist) / dist;
      pos.x += dx * push;
      pos.z += dz * push;
    }
  }
}

const _segAB = new THREE.Vector3();
const _segAP = new THREE.Vector3();
const _segClosest = new THREE.Vector3();

function distPointToSegment(p, a, b) {
  _segAB.subVectors(b, a);
  _segAP.subVectors(p, a);
  const lenSq = _segAB.lengthSq();
  if (lenSq === 0) return p.distanceTo(a);
  const t = THREE.MathUtils.clamp(_segAP.dot(_segAB) / lenSq, 0, 1);
  _segClosest.copy(a).addScaledVector(_segAB, t);
  return p.distanceTo(_segClosest);
}

// --- Combat Damage ---
function damageBoss(amount, poiseDmg, isHeavy = false) {
  if (boss.state === 'dead') return;
  const isCritical = boss.state === 'stagger';
  const finalDmg = Math.round(amount * (isCritical ? 1.8 : 1));
  boss.hp = Math.max(0, boss.hp - finalDmg);
  boss.poise -= poiseDmg;

  accumulatedDmg += finalDmg;
  dmgPopupTimer = 1.4;
  bossDmgNum.textContent = isCritical ? `-${finalDmg} CRITICAL!` : `-${finalDmg}`;
  bossDmgNum.style.opacity = '1';

  const hitPos = boss.pos.clone().add(new THREE.Vector3(0, 1.8, 0));
  spawnSparks(hitPos, isCritical ? 0xffe066 : 0xffaa33, isHeavy ? 22 : 12, isHeavy ? 9 : 6);
  sound.playHit(isHeavy || isCritical);
  hitStopTimer = isHeavy || isCritical ? 0.055 : 0.025;
  cameraShake = isHeavy || isCritical ? 0.24 : 0.1;

  if (boss.hp <= 0) {
    boss.state = 'dead';
    boss.stateTime = 0;
    sound.playVictory();
    endGame(true);
    return;
  }

  // Trigger Phase 2 at 50% HP
  if (boss.phase === 1 && boss.hp <= boss.maxHp * 0.5) {
    boss.phase = 2;
    boss.state = 'phase2';
    boss.stateTime = 0;
    boss.stateDuration = 2.25;
    boss.phase2Stage = 0;
    boss.poise = boss.maxPoise;
    bossPhaseTag.textContent = 'PHASE II · 潮汐觉醒';
    sound.playPhase2Charge();
    spawnShockwave(boss.pos, 4.8, 0x38b6ff);
    spawnSparks(boss.pos.clone().add(new THREE.Vector3(0, 1.8, 0)), 0x66d4ff, 26, 9);
    cameraShake = 0.28;
  } else if (boss.poise <= 0 && boss.state !== 'stagger' && boss.state !== 'phase2') {
    boss.poise = boss.maxPoise;
    boss.state = 'stagger';
    boss.stateTime = 0;
    boss.stateDuration = 2.4;
    sound.playStagger();
    spawnSparks(hitPos, 0xffe680, 24, 8);
  }
  updateHUD();
}

function damagePlayer(amount) {
  if (player.state === 'dead' || boss.state === 'dead') return;
  if (player.inIframes) {
    if (!boss.dodgedThisSwing) {
      boss.dodgedThisSwing = true;
      sound.playIframeDodge();
      iframeBadgeTimer = 0.75;
      iframeBadge.style.opacity = '1';
      spawnSparks(player.pos.clone().add(new THREE.Vector3(0, 1.0, 0)), 0x7ae2ff, 12, 5);
    }
    return;
  }

  if (boss.hitPlayerThisSwing) return;
  boss.hitPlayerThisSwing = true;

  player.hp = Math.max(0, player.hp - amount);
  player.state = 'hurt';
  player.stateTime = 0;
  player.stateDuration = 0.34;
  player.bufferedAction = null;
  sound.playPlayerHurt();
  cameraShake = 0.32;
  damageFlash.style.opacity = '1';
  setTimeout(() => { damageFlash.style.opacity = '0'; }, 140);
  spawnSparks(player.pos.clone().add(new THREE.Vector3(0, 1.1, 0)), 0xd92626, 16, 6);

  if (player.hp <= 0) {
    player.state = 'dead';
    sound.playDeath();
    endGame(false);
  }
  updateHUD();
}

function endGame(victory) {
  gameEnded = true;
  if (document.pointerLockElement === canvas) {
    document.exitPointerLock?.();
  }
  setTimeout(() => {
    overlayScreen.classList.remove('hidden');
    if (victory) {
      bannerTitle.textContent = 'GREAT ENEMY FELLED';
      bannerTitle.classList.remove('died');
      bannerSub.textContent = '你击败了「灰烬熔炉骑士」。熟练运用翻滚无敌帧与重击削韧，正是魂系战斗的精髓。';
    } else {
      bannerTitle.textContent = 'YOU DIED';
      bannerTitle.classList.add('died');
      bannerSub.textContent = '熔炉的余烬吞噬了你。观察 Boss 的慢刀前摇，在挥砍落下的瞬间翻滚即可触发无敌帧闪避。';
    }
    startBtn.textContent = '再次挑战 · TRY AGAIN';
  }, 1100);
}

// --- HUD Update ---
function updateHUD() {
  const hpPct = (player.hp / player.maxHp) * 100;
  hpFill.style.width = `${hpPct}%`;
  hpTrail.style.width = `${hpPct}%`;

  const spPct = (player.stamina / player.maxStamina) * 100;
  staminaFill.style.width = `${spPct}%`;
  staminaTrail.style.width = `${spPct}%`;

  flaskCountEl.textContent = String(player.flasks);

  const bPct = (boss.hp / boss.maxHp) * 100;
  bossHpFill.style.width = `${bPct}%`;
  bossHpTrail.style.width = `${bPct}%`;
}

// --- Update Player ---
function updatePlayer(dt) {
  if (player.state === 'dead') {
    playerModel.bodyPivot.rotation.x = THREE.MathUtils.lerp(playerModel.bodyPivot.rotation.x, -Math.PI / 2, dt * 6);
    playerModel.bodyPivot.position.y = THREE.MathUtils.lerp(playerModel.bodyPivot.position.y, 0.3, dt * 6);
    return;
  }

  // Stamina regeneration
  if (player.staminaRegenDelay > 0) {
    player.staminaRegenDelay -= dt;
  } else if (player.state === 'idle') {
    player.stamina = Math.min(player.maxStamina, player.stamina + 34 * dt);
  }

  player.inIframes = false;
  playerModel.bladeMat.emissive.setHex(0x000000);

  if (player.state === 'idle') {
    const moveDir = getMoveInputVector();
    const sprinting = (keys['ShiftLeft'] || keys['ShiftRight']) && moveDir && player.stamina > 2;
    const speed = sprinting ? 7.6 : 4.8;

    if (moveDir) {
      player.pos.addScaledVector(moveDir, speed * dt);
      if (sprinting) {
        player.stamina = Math.max(0, player.stamina - 14 * dt);
        player.staminaRegenDelay = 0.4;
      }
      if (isLockedOn && !sprinting) {
        // Face boss while strafing
        const targetYaw = Math.atan2(boss.pos.x - player.pos.x, boss.pos.z - player.pos.z);
        player.yaw = lerpAngle(player.yaw, targetYaw, dt * 12);
      } else {
        const targetYaw = Math.atan2(moveDir.x, moveDir.z);
        player.yaw = lerpAngle(player.yaw, targetYaw, dt * 14);
      }

      // Run leg/arm swing
      const t = performance.now() * (sprinting ? 0.015 : 0.01);
      playerModel.leftLeg.rotation.x = Math.sin(t) * 0.65;
      playerModel.rightLeg.rotation.x = -Math.sin(t) * 0.65;
      playerModel.leftArm.rotation.x = -Math.sin(t) * 0.45;
      playerModel.rightArm.rotation.x = Math.sin(t) * 0.35;
      playerModel.bodyPivot.position.y = 0.95 + Math.abs(Math.sin(t)) * 0.06;
    } else {
      if (isLockedOn) {
        const targetYaw = Math.atan2(boss.pos.x - player.pos.x, boss.pos.z - player.pos.z);
        player.yaw = lerpAngle(player.yaw, targetYaw, dt * 10);
      }
      const breathe = Math.sin(performance.now() * 0.003) * 0.03;
      playerModel.leftLeg.rotation.x = THREE.MathUtils.lerp(playerModel.leftLeg.rotation.x, 0, dt * 12);
      playerModel.rightLeg.rotation.x = THREE.MathUtils.lerp(playerModel.rightLeg.rotation.x, 0, dt * 12);
      playerModel.leftArm.rotation.x = THREE.MathUtils.lerp(playerModel.leftArm.rotation.x, breathe, dt * 10);
      playerModel.rightArm.rotation.x = THREE.MathUtils.lerp(playerModel.rightArm.rotation.x, -0.25 + breathe, dt * 10);
      playerModel.bodyPivot.position.y = THREE.MathUtils.lerp(playerModel.bodyPivot.position.y, 0.95, dt * 10);
    }
    playerModel.bodyPivot.rotation.x = THREE.MathUtils.lerp(playerModel.bodyPivot.rotation.x, 0, dt * 14);
    playerModel.rightArm.rotation.z = THREE.MathUtils.lerp(playerModel.rightArm.rotation.z, 0, dt * 12);
    playerModel.torso.rotation.y = THREE.MathUtils.lerp(playerModel.torso.rotation.y, 0, dt * 12);
  } else {
    player.stateTime += dt;
    const p = Math.min(1, player.stateTime / player.stateDuration);

    if (player.state === 'roll') {
      // i-frames active during the core roll window (0.04s - 0.34s)
      player.inIframes = player.stateTime >= 0.03 && player.stateTime <= 0.35;
      const rollSpeed = p < 0.72 ? 10.6 : 4.2;
      player.pos.addScaledVector(player.rollDir, rollSpeed * dt);
      // 360-degree somersault
      playerModel.bodyPivot.rotation.x = p * Math.PI * 2;
      playerModel.bodyPivot.position.y = 0.75 + Math.sin(p * Math.PI) * 0.25;
      playerModel.armorMat.emissive.setHex(player.inIframes ? 0x164a61 : 0x000000);
    } else if (player.state === 'attack_light') {
      playerModel.armorMat.emissive.setHex(0x000000);
      const fwd = new THREE.Vector3(Math.sin(player.yaw), 0, Math.cos(player.yaw));
      if (p < 0.38) player.pos.addScaledVector(fwd, 3.8 * dt);

      // Swing pose by combo step
      const swing = Math.sin(Math.min(1, p * 1.45) * Math.PI);
      if (player.comboStep === 0) {
        playerModel.rightArm.rotation.x = -1.4 + swing * 2.2;
        playerModel.rightArm.rotation.z = -0.6 + p * 1.4;
        playerModel.torso.rotation.y = (0.5 - p) * 0.9;
      } else if (player.comboStep === 1) {
        playerModel.rightArm.rotation.x = -1.2 + swing * 2.0;
        playerModel.rightArm.rotation.z = 0.8 - p * 1.6;
        playerModel.torso.rotation.y = (-0.5 + p) * 0.9;
      } else {
        // Combo finisher overhead thrust/chop
        playerModel.rightArm.rotation.x = -2.1 + p * 2.9;
        playerModel.rightArm.rotation.z = 0;
        playerModel.torso.rotation.y = 0;
      }

      if (p >= 0.25 && p <= 0.62) {
        playerModel.bladeMat.emissive.setHex(0x557799);
        checkPlayerHitBoss(player.comboStep === 2 ? 78 : 54, player.comboStep === 2 ? 26 : 18, false);
      }
    } else if (player.state === 'attack_heavy') {
      const fwd = new THREE.Vector3(Math.sin(player.yaw), 0, Math.cos(player.yaw));
      if (p > 0.35 && p < 0.62) player.pos.addScaledVector(fwd, 6.2 * dt);

      if (p < 0.42) {
        // Windup high overhead
        playerModel.rightArm.rotation.x = THREE.MathUtils.lerp(playerModel.rightArm.rotation.x, -2.6, dt * 10);
        playerModel.torso.rotation.x = -0.2;
      } else {
        // Heavy cleave down
        playerModel.rightArm.rotation.x = THREE.MathUtils.lerp(playerModel.rightArm.rotation.x, 0.9, dt * 22);
        playerModel.torso.rotation.x = 0.25;
      }

      if (p >= 0.45 && p <= 0.68) {
        playerModel.bladeMat.emissive.setHex(0xd48b28);
        checkPlayerHitBoss(125, 48, true);
      }
    } else if (player.state === 'heal') {
      playerModel.leftArm.rotation.x = -1.6;
      playerModel.armorMat.emissive.setHex(0x4a3308);
    } else if (player.state === 'hurt') {
      playerModel.bodyPivot.rotation.x = -0.35 * Math.sin(p * Math.PI);
      playerModel.armorMat.emissive.setHex(0x550808);
    }

    if (player.stateTime >= player.stateDuration) {
      if (player.state === 'attack_light' && player.bufferedAction === 'light') {
        player.comboStep = (player.comboStep + 1) % 3;
      } else if (player.bufferedAction !== 'light') {
        player.comboStep = 0;
      }
      playerModel.armorMat.emissive.setHex(0x000000);
      playerModel.torso.rotation.x = 0;
      player.state = 'idle';
      if (player.bufferedAction) {
        const next = player.bufferedAction;
        player.bufferedAction = null;
        executeAction(next);
      }
    }
  }

  // Keep player out of boss center cylinder
  const toPlayer = new THREE.Vector3().subVectors(player.pos, boss.pos);
  toPlayer.y = 0;
  const distToBoss = toPlayer.length();
  if (distToBoss < 1.45 && distToBoss > 0.001) {
    player.pos.addScaledVector(toPlayer.normalize(), 1.45 - distToBoss);
  }

  resolveArenaCollisions(player.pos, 0.55);
  playerModel.root.position.copy(player.pos);
  playerModel.root.rotation.y = player.yaw;
}

function checkPlayerHitBoss(dmg, poiseDmg, isHeavy) {
  if (player.hitDealtThisSwing || boss.state === 'dead') return;
  const tipWorld = new THREE.Vector3();
  playerModel.swordTip.getWorldPosition(tipWorld);
  const distTip = Math.hypot(tipWorld.x - boss.pos.x, tipWorld.z - boss.pos.z);
  const distBody = Math.hypot(player.pos.x - boss.pos.x, player.pos.z - boss.pos.z);
  if (distTip < 1.85 || distBody < 2.65) {
    player.hitDealtThisSwing = true;
    damageBoss(dmg, poiseDmg, isHeavy);
  }
}

// --- Boss Skeletal Pose Helper (SkinTokens 23-bone rig) ---
const _boneEuler = new THREE.Euler();
const _boneQuat = new THREE.Quaternion();
const _boneDeltaQuat = new THREE.Quaternion();

function setBonePose(boneName, rx, ry, rz, lerpAlpha = 0.2) {
  const b = bossModel.bones?.[boneName];
  if (!b || !b.userData.restQuat) return;
  _boneEuler.set(rx, ry, rz, 'XYZ');
  _boneDeltaQuat.setFromEuler(_boneEuler);
  _boneQuat.copy(b.userData.restQuat).multiply(_boneDeltaQuat);
  b.quaternion.slerp(_boneQuat, Math.min(1, lerpAlpha));
}

function updateBossSkeleton(dt, dist = 5) {
  const b = bossModel.bones;
  if (!b || !b.bone_0) return;
  const speed = Math.min(1, dt * 10);
  const t = performance.now() * 0.003;

  // Smooth ease helpers for weighty Souls-like anticipation & snap
  const easeOut = (x) => 1 - Math.pow(1 - Math.min(1, Math.max(0, x)), 3);
  const easeIn = (x) => Math.pow(Math.min(1, Math.max(0, x)), 2);

  if (boss.state === 'idle') {
    trailActive = false;
    const breath = Math.sin(t) * 0.045;
    const wt = performance.now() * (boss.phase === 2 ? 0.0075 : 0.006);
    const walkSin = dist > 3.6 ? Math.sin(wt) : Math.sin(t * 0.8) * 0.25;
    const walkCos = dist > 3.6 ? Math.cos(wt) : Math.cos(t * 0.8) * 0.25;

    setBonePose('bone_2', breath + 0.04, walkCos * 0.05, 0, speed); // Spine
    setBonePose('bone_4', -breath * 0.3, 0, 0, speed); // Neck
    setBonePose('bone_5', -breath * 0.4, -walkCos * 0.04, 0, speed); // Head tracks player

    // Right Sword Arm: poised Souls guard with natural wrist & elbow flow
    setBonePose('bone_11', 0, -0.08, 0.06, speed); // Right clavicle
    setBonePose('bone_12', 0.35 - walkSin * 0.14, 0.28 + breath * 0.4, 0.48, speed); // Right upper arm
    setBonePose('bone_13', -0.68 + Math.sin(t * 1.3) * 0.06, 0.15, 0.1, speed); // Right forearm bent
    setBonePose('bone_14', -0.25 + Math.cos(t * 1.3) * 0.08, 0.1, 0.18, speed); // Right wrist poise

    // Left Off-Hand Arm: graceful duelist/spellcaster counterbalance
    setBonePose('bone_7', 0, 0.08, -0.05, speed); // Left clavicle
    setBonePose('bone_8', 0.22 + walkSin * 0.18, -0.18, -0.52 - breath * 0.5, speed); // Left upper arm
    setBonePose('bone_9', -0.55 + walkCos * 0.08, -0.1, -0.12, speed); // Left forearm
    setBonePose('bone_10', 0.12, -0.25, -0.15 + Math.sin(t * 1.6) * 0.08, speed); // Left hand/wrist

    // Leg locomotion
    if (dist > 3.6) {
      const s = Math.sin(wt);
      const c = Math.cos(wt);
      setBonePose('bone_0', 0.03, c * 0.06, s * 0.04, speed);
      setBonePose('bone_16', s * 0.42, 0, 0, speed);
      setBonePose('bone_17', Math.max(0, -s) * 0.55, 0, 0, speed);
      setBonePose('bone_20', -s * 0.42, 0, 0, speed);
      setBonePose('bone_21', Math.max(0, s) * 0.55, 0, 0, speed);
    } else {
      const st = performance.now() * 0.0045;
      const s = Math.sin(st);
      setBonePose('bone_0', 0.02, 0, s * 0.03, speed);
      setBonePose('bone_16', -0.12, 0, s * 0.14, speed);
      setBonePose('bone_17', 0.22, 0, 0, speed);
      setBonePose('bone_20', 0.12, 0, -s * 0.14, speed);
      setBonePose('bone_21', 0.18, 0, 0, speed);
    }
  } else if (boss.state === 'sweep') {
    const speedMult = boss.phase === 2 ? 1.18 : 1.0;
    const windup = 0.86 / speedMult;
    const active = 0.28 / speedMult;
    setBonePose('bone_16', -0.22, 0, 0.12, speed);
    setBonePose('bone_17', 0.35, 0, 0, speed);
    setBonePose('bone_20', 0.26, 0, -0.12, speed);
    setBonePose('bone_21', 0.28, 0, 0, speed);

    if (boss.stateTime < windup) {
      trailActive = false;
      const p = easeOut(boss.stateTime / windup);
      // Anticipation: torso coils right, right clavicle/arm draws far back, left arm reaches forward to aim
      setBonePose('bone_0', 0.06, -0.32 * p, 0, speed);
      setBonePose('bone_2', 0.12, -0.68 * p, -0.08 * p, speed);
      setBonePose('bone_5', -0.05, 0.55 * p, 0, speed); // Head stays locked on player
      setBonePose('bone_11', 0, -0.35 * p, 0.15 * p, speed);
      setBonePose('bone_12', -0.35 * p, -1.25 * p, 0.25, speed);
      setBonePose('bone_13', -0.75 * p, 0.2, 0, speed);
      setBonePose('bone_14', -0.35 * p, -0.25 * p, 0.2, speed);
      // Left counterbalance arm extends forward
      setBonePose('bone_7', 0, 0.25 * p, 0, speed);
      setBonePose('bone_8', -0.55 * p, 0.45 * p, -0.35, speed);
      setBonePose('bone_9', -0.35, 0, 0, speed);
      setBonePose('bone_10', 0.2, 0.2, -0.1, speed);
    } else if (boss.stateTime < windup + active) {
      const p = easeIn((boss.stateTime - windup) / active);
      const fast = Math.min(1, dt * 28);
      // Explosive whip-like horizontal cleave + wrist snap
      setBonePose('bone_0', 0.1, -0.32 + 0.65 * p, 0, fast);
      setBonePose('bone_2', 0.18, -0.68 + 1.48 * p, 0.1 * p, fast);
      setBonePose('bone_5', 0, 0.55 - 0.9 * p, 0, fast);
      setBonePose('bone_11', 0, -0.35 + 0.75 * p, 0.1, fast);
      setBonePose('bone_12', 0.32, -1.25 + 2.45 * p, 0.22, fast);
      setBonePose('bone_13', -0.25, 0, 0, fast); // Arm extends through swing
      setBonePose('bone_14', 0.1, -0.25 + 0.75 * p, 0.35, fast); // Wrist flick
      // Left arm whips back for counterweight
      setBonePose('bone_8', 0.45 * p, -0.55 * p, -0.65, fast);
      setBonePose('bone_9', -0.6, 0, 0, fast);
      emitBossSwordTrail();
    } else {
      trailActive = false;
      // Follow-through settle
      setBonePose('bone_0', 0.02, 0, 0, dt * 6);
      setBonePose('bone_2', 0.04, 0.1, 0, dt * 6);
      setBonePose('bone_5', 0, 0, 0, dt * 6);
      setBonePose('bone_11', 0, 0, 0, dt * 6);
      setBonePose('bone_12', 0.35, 0.28, 0.48, dt * 6);
      setBonePose('bone_13', -0.68, 0.15, 0.1, dt * 6);
      setBonePose('bone_14', -0.25, 0.1, 0.18, dt * 6);
      setBonePose('bone_8', 0.22, -0.18, -0.52, dt * 6);
      setBonePose('bone_9', -0.55, -0.1, -0.12, dt * 6);
    }
  } else if (boss.state === 'slam') {
    const speedMult = boss.phase === 2 ? 1.15 : 1.0;
    const windup = 0.94 / speedMult;
    const active = 0.22 / speedMult;
    if (boss.stateTime < windup) {
      trailActive = false;
      const p = easeOut(boss.stateTime / windup);
      // Dramatic overhead arc: both clavicles lift, arms sweep high, spine arches
      setBonePose('bone_2', -0.32 * p, 0, 0, speed);
      setBonePose('bone_5', 0.2 * p, 0, 0, speed);
      setBonePose('bone_11', 0, 0, -0.35 * p, speed);
      setBonePose('bone_12', -2.25 * p, 0.15, 0.15, speed);
      setBonePose('bone_13', -0.45 * p, 0, 0, speed);
      setBonePose('bone_14', -0.4 * p, 0, 0, speed);
      setBonePose('bone_7', 0, 0, 0.3 * p, speed);
      setBonePose('bone_8', -1.85 * p, -0.2, -0.2, speed);
      setBonePose('bone_9', -0.5 * p, 0, 0, speed);
      setBonePose('bone_16', -0.45 * p, 0, 0.08, speed);
      setBonePose('bone_17', 0.75 * p, 0, 0, speed);
      setBonePose('bone_20', -0.25 * p, 0, -0.08, speed);
      setBonePose('bone_21', 0.55 * p, 0, 0, speed);
    } else if (boss.stateTime < windup + active) {
      const fast = Math.min(1, dt * 28);
      setBonePose('bone_2', 0.52, 0, 0, fast);
      setBonePose('bone_5', -0.2, 0, 0, fast);
      setBonePose('bone_11', 0, 0.2, 0.2, fast);
      setBonePose('bone_12', 0.95, 0, 0.25, fast);
      setBonePose('bone_13', -0.15, 0, 0, fast);
      setBonePose('bone_14', 0.45, 0, 0, fast); // Wrist drives blade into stone
      setBonePose('bone_8', 0.55, -0.2, -0.55, fast);
      setBonePose('bone_9', -0.4, 0, 0, fast);
      setBonePose('bone_16', -0.35, 0, 0.12, fast);
      setBonePose('bone_17', 0.55, 0, 0, fast);
      setBonePose('bone_20', 0.3, 0, -0.12, fast);
      setBonePose('bone_21', 0.35, 0, 0, fast);
      emitBossSwordTrail();
    } else {
      trailActive = false;
      // Heavy weapon recovery (lingers low briefly before rising)
      const recP = (boss.stateTime - windup - active) / (0.85 / speedMult);
      const lift = Math.max(0, (recP - 0.25) / 0.75);
      setBonePose('bone_2', THREE.MathUtils.lerp(0.45, 0, lift), 0, 0, dt * 8);
      setBonePose('bone_12', THREE.MathUtils.lerp(0.85, 0.35, lift), 0.2, 0.4, dt * 8);
      setBonePose('bone_13', THREE.MathUtils.lerp(-0.2, -0.68, lift), 0, 0, dt * 8);
      setBonePose('bone_14', THREE.MathUtils.lerp(0.35, -0.25, lift), 0, 0, dt * 8);
      setBonePose('bone_8', 0.22, -0.18, -0.52, dt * 6);
      setBonePose('bone_16', 0, 0, 0, dt * 7);
      setBonePose('bone_17', 0, 0, 0, dt * 7);
      setBonePose('bone_20', 0, 0, 0, dt * 7);
      setBonePose('bone_21', 0, 0, 0, dt * 7);
    }
  } else if (boss.state === 'lunge') {
    const windup = 0.72;
    const active = 0.34;
    if (boss.stateTime < windup) {
      trailActive = false;
      const p = easeOut(boss.stateTime / windup);
      // Coiled fencer stance: right elbow drawn back tight, wrist cocked forward
      setBonePose('bone_2', 0.32 * p, -0.45 * p, 0, speed);
      setBonePose('bone_5', -0.15, 0.4 * p, 0, speed);
      setBonePose('bone_11', 0, -0.25 * p, 0, speed);
      setBonePose('bone_12', 0.35 * p, -0.65 * p, 0.35, speed);
      setBonePose('bone_13', -1.45 * p, 0, 0, speed); // Sharp elbow cock
      setBonePose('bone_14', 0.55 * p, 0, 0, speed); // Sword aimed at player
      setBonePose('bone_8', 0.45 * p, -0.4 * p, -0.45, speed);
      setBonePose('bone_9', -0.5, 0, 0, speed);
      setBonePose('bone_16', -0.35, 0, 0, speed);
      setBonePose('bone_17', 0.65, 0, 0, speed);
      setBonePose('bone_20', 0.25, 0, 0, speed);
      setBonePose('bone_21', 0.3, 0, 0, speed);
    } else if (boss.stateTime < windup + active) {
      const fast = Math.min(1, dt * 26);
      // Explosive full-arm extension thrust + left arm swept back
      setBonePose('bone_2', 0.42, 0.32, 0, fast);
      setBonePose('bone_5', -0.25, -0.25, 0, fast);
      setBonePose('bone_11', 0, 0.35, 0, fast);
      setBonePose('bone_12', -1.35, 0.15, 0.15, fast);
      setBonePose('bone_13', -0.08, 0, 0, fast);
      setBonePose('bone_14', 0.35, 0, 0, fast);
      setBonePose('bone_8', 0.75, -0.3, -0.55, fast);
      setBonePose('bone_9', -0.2, 0, 0, fast);
      setBonePose('bone_16', -0.55, 0, 0, fast);
      setBonePose('bone_17', 0.85, 0, 0, fast);
      setBonePose('bone_20', 0.5, 0, 0, fast);
      setBonePose('bone_21', 0.15, 0, 0, fast);
      emitBossSwordTrail();
    } else {
      trailActive = false;
      setBonePose('bone_2', 0, 0, 0, dt * 7);
      setBonePose('bone_5', 0, 0, 0, dt * 7);
      setBonePose('bone_11', 0, 0, 0, dt * 7);
      setBonePose('bone_12', 0.35, 0.28, 0.48, dt * 7);
      setBonePose('bone_13', -0.68, 0.15, 0.1, dt * 7);
      setBonePose('bone_14', -0.25, 0.1, 0.18, dt * 7);
      setBonePose('bone_16', 0, 0, 0, dt * 7);
      setBonePose('bone_17', 0, 0, 0, dt * 7);
      setBonePose('bone_20', 0, 0, 0, dt * 7);
      setBonePose('bone_21', 0, 0, 0, dt * 7);
    }
  } else if (boss.state === 'spin_slash') {
    const speedMult = boss.phase === 2 ? 1.15 : 1.0;
    const windup = 0.68 / speedMult;
    const active = 0.56 / speedMult;
    if (boss.stateTime < windup) {
      trailActive = false;
      const p = easeOut(boss.stateTime / windup);
      setBonePose('bone_0', 0.08, -0.35 * p, 0, speed);
      setBonePose('bone_2', 0.16, -0.75 * p, -0.1 * p, speed);
      setBonePose('bone_5', 0, 0.45 * p, 0, speed);
      setBonePose('bone_12', -0.25 * p, -1.35 * p, 0.45, speed);
      setBonePose('bone_13', -0.55 * p, 0, 0, speed);
      setBonePose('bone_14', -0.3 * p, 0, 0.2, speed);
      setBonePose('bone_8', -0.35 * p, 0.5 * p, -0.45, speed);
      setBonePose('bone_16', -0.28, 0, 0.12, speed);
      setBonePose('bone_17', 0.42, 0, 0, speed);
      setBonePose('bone_20', 0.22, 0, -0.12, speed);
      setBonePose('bone_21', 0.28, 0, 0, speed);
    } else if (boss.stateTime < windup + active) {
      const fast = Math.min(1, dt * 28);
      // Horizontal whirling cleave with extended weapon arm
      setBonePose('bone_0', 0.12, 0.25, 0, fast);
      setBonePose('bone_2', 0.22, 0.45, 0.12, fast);
      setBonePose('bone_5', -0.05, -0.2, 0, fast);
      setBonePose('bone_12', 0.15, 0.65, 0.95, fast);
      setBonePose('bone_13', -0.12, 0, 0, fast);
      setBonePose('bone_14', 0.18, 0.25, 0.25, fast);
      setBonePose('bone_8', 0.2, -0.45, -0.95, fast);
      setBonePose('bone_9', -0.25, 0, 0, fast);
      emitBossSwordTrail();
    } else {
      trailActive = false;
      setBonePose('bone_0', 0.02, 0, 0, dt * 7);
      setBonePose('bone_2', 0.04, 0, 0, dt * 7);
      setBonePose('bone_12', 0.35, 0.28, 0.48, dt * 7);
      setBonePose('bone_13', -0.68, 0.15, 0.1, dt * 7);
      setBonePose('bone_8', 0.22, -0.18, -0.52, dt * 7);
    }
  } else if (boss.state === 'trident_flurry') {
    const windup = 0.62;
    const active = 0.96;
    if (boss.stateTime < windup) {
      trailActive = false;
      const p = easeOut(boss.stateTime / windup);
      setBonePose('bone_2', 0.28 * p, -0.4 * p, 0, speed);
      setBonePose('bone_5', -0.12, 0.35 * p, 0, speed);
      setBonePose('bone_12', 0.35 * p, -0.75 * p, 0.32, speed);
      setBonePose('bone_13', -1.5 * p, 0, 0, speed);
      setBonePose('bone_14', 0.45 * p, 0, 0, speed);
      setBonePose('bone_8', 0.4 * p, -0.3, -0.5, speed);
      setBonePose('bone_16', -0.35, 0, 0.1, speed);
      setBonePose('bone_17', 0.65, 0, 0, speed);
      setBonePose('bone_20', 0.25, 0, -0.1, speed);
    } else if (boss.stateTime < windup + active) {
      const fast = Math.min(1, dt * 28);
      const localT = boss.stateTime - windup;
      // 3-beat thrust cadence: [0..0.28], [0.32..0.60], [0.66..0.96]
      const inStrike =
        localT < 0.24 ||
        (localT >= 0.32 && localT < 0.56) ||
        (localT >= 0.66 && localT < 0.92);
      const twist = localT < 0.32 ? -0.25 : localT < 0.66 ? 0.28 : 0.05;
      if (inStrike) {
        setBonePose('bone_2', 0.38, twist, 0, fast);
        setBonePose('bone_5', -0.2, -twist * 0.6, 0, fast);
        setBonePose('bone_12', -1.38, twist * 0.5, 0.18, fast);
        setBonePose('bone_13', -0.06, 0, 0, fast);
        setBonePose('bone_14', 0.38, 0, 0, fast);
        setBonePose('bone_8', 0.65, -0.25, -0.55, fast);
        emitBossSwordTrail();
      } else {
        trailActive = false;
        setBonePose('bone_2', 0.22, -twist, 0, fast);
        setBonePose('bone_12', 0.25, -0.55, 0.35, fast);
        setBonePose('bone_13', -1.35, 0, 0, fast);
      }
    } else {
      trailActive = false;
      setBonePose('bone_2', 0.04, 0, 0, dt * 7);
      setBonePose('bone_12', 0.35, 0.28, 0.48, dt * 7);
      setBonePose('bone_13', -0.68, 0.15, 0.1, dt * 7);
    }
  } else if (boss.state === 'abyss_wave') {
    const windup = 0.78;
    const active = 0.22;
    if (boss.stateTime < windup) {
      trailActive = false;
      const p = easeOut(boss.stateTime / windup);
      // Raise trident skyward with both hands ready to channel abyssal surge
      setBonePose('bone_2', -0.28 * p, 0, 0, speed);
      setBonePose('bone_5', -0.2 * p, 0, 0, speed);
      setBonePose('bone_12', -2.35 * p, 0.1, 0.12, speed);
      setBonePose('bone_13', -0.25 * p, 0, 0, speed);
      setBonePose('bone_8', -1.75 * p, -0.15, -0.15, speed);
      setBonePose('bone_9', -0.35 * p, 0, 0, speed);
    } else if (boss.stateTime < windup + active) {
      const fast = Math.min(1, dt * 28);
      setBonePose('bone_2', 0.55, 0, 0, fast);
      setBonePose('bone_5', -0.22, 0, 0, fast);
      setBonePose('bone_12', 0.92, 0, 0.22, fast);
      setBonePose('bone_13', -0.12, 0, 0, fast);
      setBonePose('bone_14', 0.45, 0, 0, fast);
      setBonePose('bone_8', 0.52, -0.2, -0.5, fast);
      emitBossSwordTrail();
    } else {
      trailActive = false;
      setBonePose('bone_2', 0.04, 0, 0, dt * 6);
      setBonePose('bone_12', 0.35, 0.28, 0.48, dt * 6);
      setBonePose('bone_13', -0.68, 0.15, 0.1, dt * 6);
      setBonePose('bone_8', 0.22, -0.18, -0.52, dt * 6);
    }
  } else if (boss.state === 'tidal_leap') {
    const windup = 0.55;
    const air = 0.75;
    const slam = 0.18;
    if (boss.stateTime < windup) {
      trailActive = false;
      const p = easeOut(boss.stateTime / windup);
      // Deep predator crouch before leaping
      setBonePose('bone_2', 0.45 * p, 0, 0, speed);
      setBonePose('bone_5', -0.25 * p, 0, 0, speed);
      setBonePose('bone_12', 0.55 * p, -0.2, 0.45, speed);
      setBonePose('bone_13', -0.8 * p, 0, 0, speed);
      setBonePose('bone_8', 0.55 * p, 0.2, -0.45, speed);
      setBonePose('bone_16', -0.65 * p, 0, 0.12, speed);
      setBonePose('bone_17', 1.05 * p, 0, 0, speed);
      setBonePose('bone_20', -0.65 * p, 0, -0.12, speed);
      setBonePose('bone_21', 1.05 * p, 0, 0, speed);
    } else if (boss.stateTime < windup + air) {
      const p = (boss.stateTime - windup) / air;
      // Airborne: trident raised high overhead, legs tucked
      setBonePose('bone_2', -0.35 + p * 0.25, 0, 0, speed);
      setBonePose('bone_5', 0.2, 0, 0, speed);
      setBonePose('bone_12', -2.4, 0.1, 0.15, speed);
      setBonePose('bone_13', -0.3, 0, 0, speed);
      setBonePose('bone_8', -1.8, -0.15, -0.2, speed);
      setBonePose('bone_16', -0.45, 0, 0.1, speed);
      setBonePose('bone_17', 0.75, 0, 0, speed);
      setBonePose('bone_20', -0.35, 0, -0.1, speed);
      setBonePose('bone_21', 0.65, 0, 0, speed);
      emitBossSwordTrail();
    } else if (boss.stateTime < windup + air + slam) {
      const fast = Math.min(1, dt * 30);
      setBonePose('bone_2', 0.62, 0, 0, fast);
      setBonePose('bone_12', 1.0, 0, 0.2, fast);
      setBonePose('bone_13', -0.1, 0, 0, fast);
      setBonePose('bone_14', 0.5, 0, 0, fast);
      setBonePose('bone_8', 0.6, -0.2, -0.5, fast);
      emitBossSwordTrail();
    } else {
      trailActive = false;
      setBonePose('bone_2', 0.04, 0, 0, dt * 6);
      setBonePose('bone_12', 0.35, 0.28, 0.48, dt * 6);
      setBonePose('bone_13', -0.68, 0.15, 0.1, dt * 6);
      setBonePose('bone_16', 0, 0, 0, dt * 6);
      setBonePose('bone_17', 0, 0, 0, dt * 6);
      setBonePose('bone_20', 0, 0, 0, dt * 6);
      setBonePose('bone_21', 0, 0, 0, dt * 6);
    }
  } else if (boss.state === 'stagger') {
    trailActive = false;
    const tremble = Math.sin(t * 9) * 0.03;
    setBonePose('bone_2', 0.58 + tremble, 0, 0, speed);
    setBonePose('bone_5', 0.48, tremble, 0, speed);
    setBonePose('bone_12', 0.55, 0, 0.75, speed);
    setBonePose('bone_13', -0.3, 0, 0, speed);
    setBonePose('bone_14', 0.3, 0, 0, speed);
    setBonePose('bone_8', 0.55, 0, -0.75, speed);
    setBonePose('bone_9', -0.3, 0, 0, speed);
    setBonePose('bone_16', -0.45, 0, 0.1, speed);
    setBonePose('bone_17', 0.9, 0, 0, speed);
    setBonePose('bone_20', -0.45, 0, -0.1, speed);
    setBonePose('bone_21', 0.9, 0, 0, speed);
  } else if (boss.state === 'phase2') {
    trailActive = false;
    const tState = boss.stateTime;
    if (tState < 0.85) {
      // Stage 1: Kneel on one knee, head bowed, planting Phase 1 sword into the stone
      setBonePose('bone_0', 0.08, 0, 0, speed);
      setBonePose('bone_2', 0.48, 0, 0, speed);
      setBonePose('bone_5', 0.42, 0, 0, speed);
      setBonePose('bone_11', 0, 0, 0.15, speed);
      setBonePose('bone_12', 0.72, 0.15, 0.35, speed);
      setBonePose('bone_13', -0.35, 0, 0, speed);
      setBonePose('bone_14', 0.25, 0, 0, speed);
      setBonePose('bone_8', 0.55, -0.35, -0.5, speed);
      setBonePose('bone_9', -0.65, 0, 0, speed);
      setBonePose('bone_16', -0.55, 0, 0.1, speed);
      setBonePose('bone_17', 1.15, 0, 0, speed);
      setBonePose('bone_20', -0.45, 0, -0.1, speed);
      setBonePose('bone_21', 0.95, 0, 0, speed);
    } else if (tState < 1.65) {
      // Stage 2: Rise & fling arms wide open, roaring as Abyssal Trident manifests
      const fast = Math.min(1, dt * 16);
      setBonePose('bone_0', -0.05, 0, 0, fast);
      setBonePose('bone_2', -0.42, 0, 0, fast);
      setBonePose('bone_5', -0.38, 0, 0, fast);
      setBonePose('bone_11', 0, -0.2, -0.25, fast);
      setBonePose('bone_12', -1.05, -0.35, -0.55, fast);
      setBonePose('bone_13', -0.15, 0, 0, fast);
      setBonePose('bone_14', -0.2, 0, 0.15, fast);
      setBonePose('bone_7', 0, 0.2, 0.25, fast);
      setBonePose('bone_8', -0.95, 0.35, 0.55, fast);
      setBonePose('bone_9', -0.18, 0, 0, fast);
      setBonePose('bone_16', -0.15, 0, 0.14, fast);
      setBonePose('bone_17', 0.25, 0, 0, fast);
      setBonePose('bone_20', -0.15, 0, -0.14, fast);
      setBonePose('bone_21', 0.25, 0, 0, fast);
    } else {
      // Stage 3: Stomp & settle into Phase 2 combat guard
      setBonePose('bone_0', 0.04, 0, 0, speed);
      setBonePose('bone_2', 0.12, 0, 0, speed);
      setBonePose('bone_5', -0.05, 0, 0, speed);
      setBonePose('bone_12', 0.35, 0.28, 0.48, speed);
      setBonePose('bone_13', -0.68, 0.15, 0.1, speed);
      setBonePose('bone_14', -0.25, 0.1, 0.18, speed);
      setBonePose('bone_8', 0.22, -0.18, -0.52, speed);
      setBonePose('bone_9', -0.55, -0.1, -0.12, speed);
      setBonePose('bone_16', -0.18, 0, 0.1, speed);
      setBonePose('bone_17', 0.3, 0, 0, speed);
      setBonePose('bone_20', 0.18, 0, -0.1, speed);
      setBonePose('bone_21', 0.25, 0, 0, speed);
    }
  }
}

// --- Update Boss AI ---
function playBossKimodoClip(clipName, { loop = true, fade = 0.18, timeScale = 1.0 } = {}) {
  const anim = bossModel?.animState;
  if (!anim || !anim.mixer) return false;
  const nextAction = anim.actions[clipName];
  if (!nextAction) return false;

  if (anim.activeClipName !== clipName) {
    const prevAction = anim.activeAction;
    nextAction.reset();
    nextAction.setEffectiveWeight(1);
    nextAction.setEffectiveTimeScale(timeScale);
    if (loop) {
      nextAction.setLoop(THREE.LoopRepeat);
      nextAction.clampWhenFinished = false;
    } else {
      nextAction.setLoop(THREE.LoopOnce);
      nextAction.clampWhenFinished = true;
    }
    nextAction.play();
    if (prevAction && prevAction !== nextAction) {
      prevAction.crossFadeTo(nextAction, fade, true);
    }
    anim.activeAction = nextAction;
    anim.activeClipName = clipName;
  } else {
    anim.activeAction.setEffectiveTimeScale(timeScale);
  }
  return true;
}

function updateBossKimodoAnim(dt, dist) {
  const anim = bossModel?.animState;
  if (!anim || !anim.mixer) return false;

  let clipName = null;
  let loop = true;
  let fade = 0.2;
  let timeScale = 1.0;

  if (boss.state === 'dead') {
    clipName = 'Boss_Kimodo_Fall';
    loop = false;
    fade = 0.15;
  } else if (boss.state === 'stagger') {
    clipName = 'Boss_Kimodo_Stagger';
    loop = false;
    fade = 0.12;
    timeScale = 1.1;
  } else if (boss.state === 'idle') {
    if (dist > 3.6) {
      clipName = 'Boss_Kimodo_Walk';
      timeScale = boss.phase === 2 ? 1.25 : 1.0;
    } else {
      clipName = 'Boss_Kimodo_Idle';
    }
    loop = true;
    fade = 0.25;
  } else if (boss.state === 'sweep' || boss.state === 'spin_slash' || boss.state === 'trident_flurry') {
    clipName = 'Boss_Kimodo_Sweep';
    loop = false;
    fade = 0.15;
    timeScale = boss.phase === 2 ? 1.35 : 1.15;
  } else if (boss.state === 'slam' || boss.state === 'lunge' || boss.state === 'tidal_leap' || boss.state === 'abyss_wave') {
    clipName = 'Boss_Kimodo_Slash';
    loop = false;
    fade = 0.15;
    timeScale = boss.phase === 2 ? 1.45 : 1.25;
  }

  if (clipName && playBossKimodoClip(clipName, { loop, fade, timeScale })) {
    anim.mixer.update(dt);
    return true;
  }

  // Fallback for states without a Kimodo clip (e.g. phase2 transition)
  if (anim.activeAction) {
    anim.activeAction.stop();
    anim.activeAction = null;
    anim.activeClipName = null;
  }
  return false;
}

function updateBoss(dt) {
  if (mixamoPreviewMode && bossModel.animState?.mixer) {
    bossModel.animState.mixer.update(dt);
    bossModel.root.position.copy(boss.pos);
    bossModel.root.rotation.y = boss.yaw;
    return;
  }

  if (boss.state === 'dead') {
    if (!updateBossKimodoAnim(dt, 0)) {
      bossModel.root.position.y = THREE.MathUtils.lerp(bossModel.root.position.y, -0.8, dt * 3);
      bossModel.body.rotation.x = THREE.MathUtils.lerp(bossModel.body.rotation.x, -Math.PI / 2, dt * 4);
    }
    bossModel.weaponLight.intensity = THREE.MathUtils.lerp(bossModel.weaponLight.intensity, 0, dt * 3);
    return;
  }

  // Slow poise recovery
  boss.poise = Math.min(boss.maxPoise, boss.poise + 4.5 * dt);

  const toPlayer = new THREE.Vector3().subVectors(player.pos, boss.pos);
  toPlayer.y = 0;
  const dist = toPlayer.length();
  const dirToPlayer = dist > 0.001 ? toPlayer.clone().normalize() : new THREE.Vector3(0, 0, 1);
  const desiredYaw = Math.atan2(dirToPlayer.x, dirToPlayer.z);

  const baseEmissive = boss.phase === 2 ? 0.85 : 0.25;

  if (boss.state === 'idle') {
    boss.yaw = lerpAngle(boss.yaw, desiredYaw, dt * 4.5);
    boss.attackCooldown -= dt;

    // Stalk toward player
    if (dist > 3.6) {
      const moveSpeed = boss.phase === 2 ? 3.8 : 3.0;
      boss.pos.addScaledVector(dirToPlayer, moveSpeed * dt);
      const t = performance.now() * 0.006;
      bossModel.leftLeg.rotation.x = Math.sin(t) * 0.45;
      bossModel.rightLeg.rotation.x = -Math.sin(t) * 0.45;
      bossModel.body.position.y = 1.65 + Math.abs(Math.sin(t)) * 0.08;
    } else {
      // Menacing side-strafe
      const strafe = new THREE.Vector3(-dirToPlayer.z, 0, dirToPlayer.x).multiplyScalar(boss.strafeSign);
      boss.pos.addScaledVector(strafe, 1.4 * dt);
      bossModel.leftLeg.rotation.x = THREE.MathUtils.lerp(bossModel.leftLeg.rotation.x, 0, dt * 8);
      bossModel.rightLeg.rotation.x = THREE.MathUtils.lerp(bossModel.rightLeg.rotation.x, 0, dt * 8);
    }

    bossModel.rightArm.rotation.set(THREE.MathUtils.lerp(bossModel.rightArm.rotation.x, -0.35, dt * 6), 0, THREE.MathUtils.lerp(bossModel.rightArm.rotation.z, 0, dt * 6));
    bossModel.torso.rotation.set(0, THREE.MathUtils.lerp(bossModel.torso.rotation.y, 0, dt * 6), 0);
    bossModel.body.rotation.x = THREE.MathUtils.lerp(bossModel.body.rotation.x, 0, dt * 6);
    bossModel.bladeMat.emissiveIntensity = baseEmissive;
    bossModel.weaponLight.intensity = boss.phase === 2 ? 4.2 : 2.5;

    // Pick attack when ready
    if (boss.attackCooldown <= 0 && player.state !== 'dead') {
      boss.strafeSign *= -1;
      const r = Math.random();
      if (boss.phase === 1) {
        if (dist > 6.5) {
          startBossAttack(r < 0.6 ? 'lunge' : 'slam');
        } else {
          if (r < 0.40) startBossAttack('sweep');
          else if (r < 0.65) startBossAttack('spin_slash');
          else if (r < 0.85) startBossAttack('slam');
          else startBossAttack('lunge');
        }
      } else {
        // Phase 2: Abyssal Trident skills + faster aggression
        if (dist > 7.5) {
          if (r < 0.45) startBossAttack('tidal_leap');
          else if (r < 0.80) startBossAttack('abyss_wave');
          else startBossAttack('lunge');
        } else {
          if (r < 0.30) startBossAttack('trident_flurry');
          else if (r < 0.52) startBossAttack('sweep');
          else if (r < 0.70) startBossAttack('spin_slash');
          else if (r < 0.85) startBossAttack('abyss_wave');
          else startBossAttack('tidal_leap');
        }
      }
    }
  } else if (boss.state === 'sweep') {
    boss.stateTime += dt;
    const speedMult = boss.phase === 2 ? 1.18 : 1.0;
    const windup = 0.86 / speedMult;
    const active = 0.28 / speedMult;
    const recovery = 0.68 / speedMult;

    if (boss.stateTime < windup) {
      // Telegraph: pull sword far back to the right + orange glint
      const p = boss.stateTime / windup;
      boss.yaw = lerpAngle(boss.yaw, desiredYaw, dt * 3.5);
      bossModel.rightArm.rotation.x = THREE.MathUtils.lerp(-0.35, -1.45, p);
      bossModel.rightArm.rotation.z = THREE.MathUtils.lerp(0, -1.35, p);
      bossModel.torso.rotation.y = THREE.MathUtils.lerp(0, -0.85, p);
      bossModel.bladeMat.emissiveIntensity = baseEmissive + p * 2.2;
      bossModel.weaponLight.intensity = 3 + p * 6;
    } else if (boss.stateTime < windup + active) {
      // Fast horizontal cleave
      const p = (boss.stateTime - windup) / active;
      if (!boss.shockwaveSpawned) {
        boss.shockwaveSpawned = true;
        sound.playSlash(true);
      }
      boss.pos.addScaledVector(new THREE.Vector3(Math.sin(boss.yaw), 0, Math.cos(boss.yaw)), 3.2 * dt);
      bossModel.rightArm.rotation.x = -1.45 + p * 0.25;
      bossModel.rightArm.rotation.z = -1.35 + p * 2.95;
      bossModel.torso.rotation.y = -0.85 + p * 1.85;
      checkBossSwordHit(28);
    } else if (boss.stateTime < windup + active + recovery) {
      bossModel.bladeMat.emissiveIntensity = baseEmissive;
      bossModel.torso.rotation.y = THREE.MathUtils.lerp(bossModel.torso.rotation.y, 0, dt * 5);
    } else {
      // Phase 2 combo follow-up!
      if (boss.phase === 2 && Math.random() < 0.52) {
        startBossAttack('slam');
      } else {
        boss.state = 'idle';
        boss.attackCooldown = boss.phase === 2 ? 0.65 : 1.05;
      }
    }
  } else if (boss.state === 'slam') {
    boss.stateTime += dt;
    const speedMult = boss.phase === 2 ? 1.15 : 1.0;
    const windup = 0.94 / speedMult;
    const active = 0.22 / speedMult;
    const recovery = 0.85 / speedMult;

    if (boss.stateTime < windup) {
      const p = boss.stateTime / windup;
      boss.yaw = lerpAngle(boss.yaw, desiredYaw, dt * 4.0);
      if (p > 0.45 && dist > 2.6) {
        boss.pos.addScaledVector(dirToPlayer, 4.5 * dt);
      }
      bossModel.body.position.y = 1.65 + Math.sin(p * Math.PI) * 1.15;
      bossModel.rightArm.rotation.x = THREE.MathUtils.lerp(-0.35, -2.75, p);
      bossModel.rightArm.rotation.z = 0;
      bossModel.bladeMat.emissiveIntensity = baseEmissive + p * 2.6;
      bossModel.weaponLight.intensity = 3 + p * 7;
    } else if (boss.stateTime < windup + active) {
      const p = (boss.stateTime - windup) / active;
      bossModel.body.position.y = THREE.MathUtils.lerp(2.3, 1.65, p);
      bossModel.rightArm.rotation.x = THREE.MathUtils.lerp(-2.75, 0.75, p);
      checkBossSwordHit(36);

      if (!boss.shockwaveSpawned && p >= 0.65) {
        boss.shockwaveSpawned = true;
        sound.playBossSlam();
        cameraShake = 0.35;
        const impactPos = boss.pos.clone().add(
          new THREE.Vector3(Math.sin(boss.yaw) * 2.2, 0, Math.cos(boss.yaw) * 2.2)
        );
        spawnShockwave(impactPos, 5.2, 0x38b6ff);
        spawnSparks(impactPos, 0x80dfff, 24, 9);

        // Shockwave damage check
        const dShock = Math.hypot(player.pos.x - impactPos.x, player.pos.z - impactPos.z);
        if (dShock < 4.5) {
          damagePlayer(32);
        }
      }
    } else if (boss.stateTime < windup + active + recovery) {
      bossModel.bladeMat.emissiveIntensity = baseEmissive;
    } else {
      boss.state = 'idle';
      boss.attackCooldown = boss.phase === 2 ? 0.75 : 1.15;
    }
  } else if (boss.state === 'lunge') {
    boss.stateTime += dt;
    const windup = 0.72;
    const active = 0.34;
    const recovery = 0.72;

    if (boss.stateTime < windup) {
      const p = boss.stateTime / windup;
      boss.yaw = lerpAngle(boss.yaw, desiredYaw, dt * 6);
      boss.lungeDir.set(Math.sin(boss.yaw), 0, Math.cos(boss.yaw));
      bossModel.body.position.y = 1.45;
      bossModel.rightArm.rotation.x = -1.45;
      bossModel.rightArm.rotation.z = 0;
      bossModel.bladeMat.emissiveIntensity = baseEmissive + p * 2.8;
    } else if (boss.stateTime < windup + active) {
      if (!boss.shockwaveSpawned) {
        boss.shockwaveSpawned = true;
        sound.playSlash(true);
      }
      boss.pos.addScaledVector(boss.lungeDir, 15.5 * dt);
      bossModel.body.position.y = 1.65;
      bossModel.rightArm.rotation.x = -1.55;
      checkBossSwordHit(30);
    } else if (boss.stateTime < windup + active + recovery) {
      bossModel.bladeMat.emissiveIntensity = baseEmissive;
    } else {
      boss.state = 'idle';
      boss.attackCooldown = boss.phase === 2 ? 0.65 : 1.0;
    }
  } else if (boss.state === 'spin_slash') {
    boss.stateTime += dt;
    const speedMult = boss.phase === 2 ? 1.15 : 1.0;
    const windup = 0.68 / speedMult;
    const active = 0.56 / speedMult;
    const recovery = 0.62 / speedMult;

    if (boss.stateTime < windup) {
      boss.yaw = lerpAngle(boss.yaw, desiredYaw, dt * 4);
      bossModel.bladeMat.emissiveIntensity = baseEmissive + (boss.stateTime / windup) * 2.4;
    } else if (boss.stateTime < windup + active) {
      const p = (boss.stateTime - windup) / active;
      if (!boss.shockwaveSpawned) {
        boss.shockwaveSpawned = true;
        sound.playSlash(true);
      }
      if (p > 0.5 && boss.skillStep === 0) {
        // Reset hit flag mid-spin for a true 2-hit 360° whirlwind
        boss.skillStep = 1;
        boss.hitPlayerThisSwing = false;
        boss.dodgedThisSwing = false;
        sound.playSlash(false);
      }
      boss.yaw += ((Math.PI * 2) / active) * dt;
      boss.pos.addScaledVector(dirToPlayer, 2.4 * dt);
      checkBossSwordHit(24);
    } else if (boss.stateTime < windup + active + recovery) {
      bossModel.bladeMat.emissiveIntensity = baseEmissive;
    } else {
      boss.state = 'idle';
      boss.attackCooldown = boss.phase === 2 ? 0.65 : 1.05;
    }
  } else if (boss.state === 'trident_flurry') {
    boss.stateTime += dt;
    const windup = 0.62;
    const active = 0.96;
    const recovery = 0.65;

    if (boss.stateTime < windup) {
      boss.yaw = lerpAngle(boss.yaw, desiredYaw, dt * 6);
      boss.lungeDir.set(Math.sin(boss.yaw), 0, Math.cos(boss.yaw));
      bossModel.bladeMat.emissiveIntensity = baseEmissive + (boss.stateTime / windup) * 2.8;
    } else if (boss.stateTime < windup + active) {
      const localT = boss.stateTime - windup;
      const step = localT < 0.32 ? 1 : localT < 0.66 ? 2 : 3;
      if (step !== boss.skillStep) {
        boss.skillStep = step;
        boss.hitPlayerThisSwing = false;
        boss.dodgedThisSwing = false;
        boss.yaw = lerpAngle(boss.yaw, desiredYaw, 0.75);
        boss.lungeDir.set(Math.sin(boss.yaw), 0, Math.cos(boss.yaw));
        sound.playTridentThrust();
        spawnSparks(boss.pos.clone().add(new THREE.Vector3(0, 1.8, 0)), 0x00e5ff, 10, 6);
      }
      const inStrike =
        localT < 0.24 ||
        (localT >= 0.32 && localT < 0.56) ||
        (localT >= 0.66 && localT < 0.92);
      if (inStrike) {
        boss.pos.addScaledVector(boss.lungeDir, (step === 3 ? 12.5 : 8.5) * dt);
        checkBossSwordHit(step === 3 ? 30 : 20);
      }
    } else if (boss.stateTime < windup + active + recovery) {
      bossModel.bladeMat.emissiveIntensity = baseEmissive;
    } else {
      boss.state = 'idle';
      boss.attackCooldown = 0.72;
    }
  } else if (boss.state === 'abyss_wave') {
    boss.stateTime += dt;
    const windup = 0.78;
    const active = 0.22;
    const recovery = 0.75;

    if (boss.stateTime < windup) {
      boss.yaw = lerpAngle(boss.yaw, desiredYaw, dt * 5);
      boss.lungeDir.set(Math.sin(boss.yaw), 0, Math.cos(boss.yaw));
      bossModel.bladeMat.emissiveIntensity = baseEmissive + (boss.stateTime / windup) * 3.2;
      bossModel.weaponLight.intensity = 4.5 + (boss.stateTime / windup) * 6;
    } else if (boss.stateTime < windup + active) {
      const p = (boss.stateTime - windup) / active;
      checkBossSwordHit(28);
      if (!boss.shockwaveSpawned && p >= 0.5) {
        boss.shockwaveSpawned = true;
        sound.playAbyssWave();
        cameraShake = 0.32;
        const impactPos = boss.pos.clone().addScaledVector(boss.lungeDir, 2.4 * boss.scale);
        spawnShockwave(impactPos, 4.2, 0x00e5ff);
        spawnSparks(impactPos, 0x9d4edd, 22, 8);
        spawnAbyssWave(impactPos, boss.lungeDir);
      }
    } else if (boss.stateTime < windup + active + recovery) {
      bossModel.bladeMat.emissiveIntensity = baseEmissive;
    } else {
      boss.state = 'idle';
      boss.attackCooldown = 0.8;
    }
  } else if (boss.state === 'tidal_leap') {
    boss.stateTime += dt;
    const windup = 0.55;
    const air = 0.75;
    const slam = 0.18;
    const recovery = 0.85;

    if (boss.stateTime < windup) {
      boss.yaw = lerpAngle(boss.yaw, desiredYaw, dt * 6);
      boss.lungeDir.copy(toPlayer);
      bossModel.bladeMat.emissiveIntensity = baseEmissive + (boss.stateTime / windup) * 2.5;
    } else if (boss.stateTime < windup + air) {
      if (boss.skillStep === 0) {
        boss.skillStep = 1;
        sound.playTidalLeap();
        spawnShockwave(boss.pos, 3.6, 0x5ce1ff);
      }
      const p = (boss.stateTime - windup) / air;
      boss.yaw = lerpAngle(boss.yaw, desiredYaw, dt * 4);
      // Parabolic jump arc + track toward player
      boss.pos.y = Math.sin(p * Math.PI) * 4.2;
      if (dist > 2.2) {
        boss.pos.addScaledVector(dirToPlayer, Math.min(13.5, dist * 1.45) * dt);
      }
    } else if (boss.stateTime < windup + air + slam) {
      const p = (boss.stateTime - windup - air) / slam;
      boss.pos.y = THREE.MathUtils.lerp(0.6, 0, p);
      checkBossSwordHit(38);
      if (!boss.shockwaveSpawned && p >= 0.55) {
        boss.shockwaveSpawned = true;
        boss.pos.y = 0;
        sound.playBossSlam();
        cameraShake = 0.48;
        spawnShockwave(boss.pos, 7.2, 0x00e5ff);
        spawnSparks(boss.pos, 0x66e0ff, 34, 11);
        const dShock = Math.hypot(player.pos.x - boss.pos.x, player.pos.z - boss.pos.z);
        if (dShock < 5.5) {
          damagePlayer(38);
        }
      }
    } else if (boss.stateTime < windup + air + slam + recovery) {
      boss.pos.y = 0;
      bossModel.bladeMat.emissiveIntensity = baseEmissive;
    } else {
      boss.pos.y = 0;
      boss.state = 'idle';
      boss.attackCooldown = 0.85;
    }
  } else if (boss.state === 'stagger') {
    boss.pos.y = 0;
    boss.stateTime += dt;
    bossModel.body.position.y = THREE.MathUtils.lerp(bossModel.body.position.y, 1.15, dt * 8);
    bossModel.body.rotation.x = THREE.MathUtils.lerp(bossModel.body.rotation.x, 0.35, dt * 8);
    bossModel.rightArm.rotation.x = 0.2;
    bossModel.bladeMat.emissiveIntensity = 0.1;
    if (boss.stateTime >= boss.stateDuration) {
      boss.state = 'idle';
      boss.attackCooldown = 0.5;
    }
  } else if (boss.state === 'phase2') {
    boss.stateTime += dt;
    const tState = boss.stateTime;

    if (tState < 0.85) {
      // Stage 1: Kneeling & gathering abyssal energy
      if (Math.random() < dt * 8) {
        const ang = Math.random() * Math.PI * 2;
        const r = 1.6 + Math.random() * 1.4;
        spawnSparks(
          boss.pos.clone().add(new THREE.Vector3(Math.cos(ang) * r, 0.4 + Math.random() * 1.6, Math.sin(ang) * r)),
          0x38c8ff,
          4,
          4
        );
      }
      bossModel.weaponLight.intensity = 2.8 + (tState / 0.85) * 4.5;
      bossModel.bladeMat.emissiveIntensity = 1.2 + (tState / 0.85) * 2.0;
    } else if (tState < 1.65) {
      // Stage 2: Weapon swap + roar + elastic scale growth 1.0 -> 1.30
      if (boss.phase2Stage === 0) {
        boss.phase2Stage = 1;
        bossModel.setPhaseWeapon?.(2);
        sound.playPhase2Roar();
        cameraShake = 0.45;
        spawnSparks(boss.pos.clone().add(new THREE.Vector3(0, 2.4, 0)), 0x00e5ff, 36, 11);
        spawnSparks(boss.pos.clone().add(new THREE.Vector3(0, 2.2, 0)), 0x9d4edd, 24, 9);
      }
      const p = (tState - 0.85) / 0.8;
      // Elastic ease-out growth from 1.0 to 1.30
      const c4 = (2 * Math.PI) / 3;
      const elastic = p === 1 ? 1 : 1 - Math.pow(2, -10 * p) * Math.sin((p * 10 - 0.75) * c4);
      boss.scale = 1.0 + 0.30 * Math.min(1.08, elastic);
      bossModel.root.scale.setScalar(boss.scale);
      bossModel.weaponLight.intensity = 7.0;
      bossModel.bladeMat.emissiveIntensity = 3.2;
    } else {
      // Stage 3: Stomp shockwave & settle at 1.30x scale
      boss.scale = 1.30;
      bossModel.root.scale.setScalar(1.30);
      if (boss.phase2Stage === 1) {
        boss.phase2Stage = 2;
        sound.playBossSlam();
        cameraShake = 0.42;
        spawnShockwave(boss.pos, 8.5, 0x00e5ff);
        spawnSparks(boss.pos, 0x5ce1ff, 26, 10);
        const dShock = Math.hypot(player.pos.x - boss.pos.x, player.pos.z - boss.pos.z);
        if (dShock < 4.8) {
          damagePlayer(20);
        }
      }
      bossModel.weaponLight.intensity = 5.2;
      bossModel.bladeMat.emissiveIntensity = baseEmissive + 0.5;
    }

    if (boss.stateTime >= boss.stateDuration) {
      boss.scale = 1.30;
      bossModel.root.scale.setScalar(1.30);
      boss.state = 'idle';
      boss.attackCooldown = 0.45;
    }
  }

  resolveArenaCollisions(boss.pos, 1.15 * boss.scale);
  if (!updateBossKimodoAnim(dt, dist)) {
    updateBossSkeleton(dt, dist);
  }
  bossModel.root.position.copy(boss.pos);
  bossModel.root.rotation.y = boss.yaw;
  bossModel.body.rotation.x = 0;
  if (bossModel.animState) {
    bossModel.animState.activeAction?.stop();
    bossModel.animState.activeAction = null;
    bossModel.animState.activeClipName = null;
  }
}

function startBossAttack(type) {
  boss.state = type;
  boss.stateTime = 0;
  boss.hitPlayerThisSwing = false;
  boss.dodgedThisSwing = false;
  boss.shockwaveSpawned = false;
  boss.skillStep = 0;
  sound.playBossTelegraph();
}

const _swordHitA = new THREE.Vector3();
const _swordHitB = new THREE.Vector3();
const _playerHitCenter = new THREE.Vector3();

function checkBossSwordHit(damage) {
  bossModel.swordBase.getWorldPosition(_swordHitA);
  bossModel.swordTip.getWorldPosition(_swordHitB);
  _playerHitCenter.copy(player.pos);
  _playerHitCenter.y += 1.0;
  const d = distPointToSegment(_playerHitCenter, _swordHitA, _swordHitB);
  if (d < 1.28 * boss.scale) {
    damagePlayer(damage);
  }
}

function lerpAngle(a, b, t) {
  let diff = ((b - a + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return a + diff * Math.min(1, t);
}

// --- Camera & Lock-on Reticle ---
function updateCamera(dt) {
  if (isLockedOn && boss.state !== 'dead') {
    const toBoss = new THREE.Vector3().subVectors(boss.pos, player.pos);
    toBoss.y = 0;
    const dist = Math.max(0.1, toBoss.length());
    toBoss.normalize();

    // Position camera behind player along the player->boss line
    const desiredCamPos = player.pos.clone()
      .addScaledVector(toBoss, -5.8)
      .add(new THREE.Vector3(0, 2.85, 0));

    // Keep camera inside cathedral walls
    desiredCamPos.x = THREE.MathUtils.clamp(desiredCamPos.x, -(ARENA_HALF_W - 0.5), ARENA_HALF_W - 0.5);
    desiredCamPos.z = THREE.MathUtils.clamp(desiredCamPos.z, -(ARENA_HALF_L + 0.8), ARENA_HALF_L + 0.8);

    camPosSmooth.lerp(desiredCamPos, Math.min(1, dt * 8));

    const lookTarget = player.pos.clone().lerp(boss.pos, Math.min(0.65, 3.2 / dist));
    lookTarget.y += 1.65 * boss.scale;
    camTargetPos.lerp(lookTarget, Math.min(1, dt * 10));

    // Project lock-on reticle onto screen
    const lockWorld = new THREE.Vector3();
    bossModel.lockTarget.getWorldPosition(lockWorld);
    lockWorld.project(camera);
    if (lockWorld.z < 1) {
      const sx = (lockWorld.x * 0.5 + 0.5) * window.innerWidth;
      const sy = (-lockWorld.y * 0.5 + 0.5) * window.innerHeight;
      lockReticle.style.display = 'block';
      lockReticle.style.left = `${sx}px`;
      lockReticle.style.top = `${sy}px`;
    } else {
      lockReticle.style.display = 'none';
    }
  } else {
    lockReticle.style.display = 'none';
    const dist = 5.6;
    const desiredCamPos = new THREE.Vector3(
      player.pos.x + Math.sin(camYaw) * Math.cos(camPitch) * dist,
      player.pos.y + 1.7 + Math.sin(camPitch) * dist,
      player.pos.z + Math.cos(camYaw) * Math.cos(camPitch) * dist
    );
    camPosSmooth.lerp(desiredCamPos, Math.min(1, dt * 12));
    const lookTarget = player.pos.clone().add(new THREE.Vector3(0, 1.45, 0));
    camTargetPos.lerp(lookTarget, Math.min(1, dt * 14));
  }

  camera.position.copy(camPosSmooth);
  if (cameraShake > 0.001) {
    camera.position.x += (Math.random() - 0.5) * cameraShake;
    camera.position.y += (Math.random() - 0.5) * cameraShake;
    cameraShake = Math.max(0, cameraShake - dt * 1.8);
  }
  camera.lookAt(camTargetPos);
}

// --- Environment Animation ---
function updateEnvironment(dt, elapsed) {
  for (const b of arena.braziers) {
    const flicker = Math.sin(elapsed * 11 + b.phase) * 0.45 + Math.cos(elapsed * 17 + b.phase) * 0.25;
    if (b.light) b.light.intensity = b.baseIntensity + flicker;
    b.flame.scale.y = 1 + flicker * 0.2;
  }

  const posAttr = arena.motes.geometry.getAttribute('position');
  for (let i = 0; i < posAttr.count; i++) {
    let y = posAttr.getY(i) + dt * 0.45;
    if (y > 9.5) y = 0.2;
    posAttr.setY(i, y);
  }
  posAttr.needsUpdate = true;
}

// --- Main Loop ---
let lastTime = performance.now();
let hudAccum = 0;

function animate(now) {
  requestAnimationFrame(animate);
  const rawDt = Math.min(0.05, (now - lastTime) / 1000);
  lastTime = now;

  if (gamePaused) {
    renderer.render(scene, camera);
    return;
  }

  updateEnvironment(rawDt, now * 0.001);
  updateVFX(rawDt);
  updateAbyssWaves(rawDt);
  updateSwordTrail(rawDt);

  if (dmgPopupTimer > 0) {
    dmgPopupTimer -= rawDt;
    if (dmgPopupTimer <= 0) {
      accumulatedDmg = 0;
      bossDmgNum.style.opacity = '0';
    }
  }
  if (iframeBadgeTimer > 0) {
    iframeBadgeTimer -= rawDt;
    if (iframeBadgeTimer <= 0) iframeBadge.style.opacity = '0';
  }

  if (gameRunning && !gameEnded) {
    if (hitStopTimer > 0) {
      hitStopTimer -= rawDt;
    } else {
      updatePlayer(rawDt);
      updateBoss(rawDt);
    }
    updateCamera(rawDt);
    hudAccum += rawDt;
    if (hudAccum >= 0.033) {
      hudAccum = 0;
      updateHUD();
    }
  } else if (!gameRunning) {
    // Cinematic idle orbit before entering fog gate
    const a = now * 0.00025;
    camera.position.set(Math.sin(a) * 16, 6.5, Math.cos(a) * 16);
    camera.lookAt(0, 1.8, -2);
  } else {
    updateCamera(rawDt);
  }

  renderer.render(scene, camera);
}

requestAnimationFrame(animate);
