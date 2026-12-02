import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

export const ARENA_HALF_W = 14.2;
export const ARENA_HALF_L = 19.5;

function makeProgressHandler(loadingManager, url) {
  return (xhr) => {
    if (xhr.lengthComputable && xhr.total > 0) {
      loadingManager?.onAssetProgress?.(url, xhr.loaded, xhr.total);
    }
  };
}
export const ARENA_RADIUS = 20; // kept for legacy camera clamp

/**
 * Wraps a loaded GLB in a Group, scales it to targetHeight, centers X/Z,
 * and grounds minY = 0 inside the wrapper so cloning/positioning never sinks it.
 */
function normalizeGLB(model, targetHeight) {
  const wrapper = new THREE.Group();
  const box = new THREE.Box3().setFromObject(model);
  const size = new THREE.Vector3();
  box.getSize(size);
  const scale = targetHeight / (size.y || 1);
  model.scale.setScalar(scale);

  const scaledBox = new THREE.Box3().setFromObject(model);
  const center = new THREE.Vector3();
  scaledBox.getCenter(center);
  model.position.x -= center.x;
  model.position.z -= center.z;
  model.position.y -= scaledBox.min.y;

  model.traverse((child) => {
    if (child.isMesh) {
      child.castShadow = true;
      child.receiveShadow = true;
      if (child.material) {
        child.material.roughness = Math.max(child.material.roughness ?? 0.65, 0.58);
        child.material.metalness = Math.min(child.material.metalness ?? 0.15, 0.18);
        child.material.needsUpdate = true;
      }
    }
  });

  wrapper.add(model);
  return wrapper;
}

/**
 * Builds a Medieval Gothic Cathedral Boss Arena using Hunyuan3D-2 .glb pillars & altar
 * combined with procedural Gothic arches, stained-glass rose window, and red carpet nave.
 */
export function createArena(scene, loadingManager = THREE.DefaultLoadingManager) {
  scene.background = new THREE.Color(0x10131c);
  scene.fog = new THREE.FogExp2(0x10131c, 0.015);

  // Cathedral Lighting: cool stained-glass moonlight + warm candle ambience
  const hemi = new THREE.HemisphereLight(0x8aa8e6, 0x3d2e24, 1.35);
  scene.add(hemi);

  const moon = new THREE.DirectionalLight(0xc8daff, 1.85);
  moon.position.set(10, 26, -18);
  moon.castShadow = true;
  moon.shadow.mapSize.set(1024, 1024);
  moon.shadow.camera.near = 2;
  moon.shadow.camera.far = 75;
  const d = 26;
  moon.shadow.camera.left = -d;
  moon.shadow.camera.right = d;
  moon.shadow.camera.top = d;
  moon.shadow.camera.bottom = -d;
  moon.shadow.bias = -0.0005;
  scene.add(moon);

  const warmRim = new THREE.DirectionalLight(0xff9e4a, 1.0);
  warmRim.position.set(-12, 12, 18);
  scene.add(warmRim);

  const texLoader = new THREE.TextureLoader(loadingManager);
  function loadTiledTex(url, rx, ry) {
    const t = texLoader.load(url);
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(rx, ry);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 8;
    return t;
  }

  // CodeBuddy 2K Stone Cathedral Floor
  const floorTex = loadTiledTex('./assets/textures/floor_stone.jpg', 7, 10);
  const floorMat = new THREE.MeshStandardMaterial({
    map: floorTex,
    bumpMap: floorTex,
    bumpScale: 0.06,
    roughness: 0.76,
    metalness: 0.08,
  });
  const floor = new THREE.Mesh(new THREE.BoxGeometry(33, 1.2, 46), floorMat);
  floor.position.y = -0.6;
  floor.receiveShadow = true;
  scene.add(floor);

  // CodeBuddy Crimson & Gold Velvet Carpet Runner
  const carpetTex = loadTiledTex('./assets/textures/carpet_royal.jpg', 1, 5);
  const carpet = new THREE.Mesh(
    new THREE.PlaneGeometry(4.2, 34),
    new THREE.MeshStandardMaterial({
      map: carpetTex,
      bumpMap: carpetTex,
      bumpScale: 0.02,
      roughness: 0.88,
    })
  );
  carpet.rotation.x = -Math.PI / 2;
  carpet.position.set(0, 0.016, 1);
  carpet.receiveShadow = true;
  scene.add(carpet);

  // CodeBuddy 2K Ashlar Stone Masonry Walls & Dais
  const wallTex = loadTiledTex('./assets/textures/wall_stone.jpg', 5, 2.5);
  const stoneWallMat = new THREE.MeshStandardMaterial({
    map: wallTex,
    bumpMap: wallTex,
    bumpScale: 0.08,
    roughness: 0.86,
  });
  const darkStoneMat = new THREE.MeshStandardMaterial({ color: 0x262421, roughness: 0.9 });
  const dais1 = new THREE.Mesh(new THREE.BoxGeometry(11, 0.28, 6.5), stoneWallMat);
  dais1.position.set(0, 0.14, -17.2);
  dais1.receiveShadow = true;
  scene.add(dais1);

  // Outer Cathedral Walls & Apse
  const leftWall = new THREE.Mesh(new THREE.BoxGeometry(1.2, 15, 46), stoneWallMat);
  leftWall.position.set(-15.8, 7.5, 0);
  leftWall.receiveShadow = true;
  scene.add(leftWall);

  const rightWall = new THREE.Mesh(new THREE.BoxGeometry(1.2, 15, 46), stoneWallMat);
  rightWall.position.set(15.8, 7.5, 0);
  rightWall.receiveShadow = true;
  scene.add(rightWall);

  const backWall = new THREE.Mesh(new THREE.BoxGeometry(33, 16, 1.4), stoneWallMat);
  backWall.position.set(0, 8, -22);
  backWall.receiveShadow = true;
  scene.add(backWall);

  const frontWall = new THREE.Mesh(new THREE.BoxGeometry(33, 15, 1.4), stoneWallMat);
  frontWall.position.set(0, 7.5, 22);
  scene.add(frontWall);

  // CodeBuddy 2K Glowing Stained-Glass Rose Window above the Altar
  const stainedTex = texLoader.load('./assets/textures/rose_window.jpg');
  stainedTex.colorSpace = THREE.SRGBColorSpace;
  const roseFrame = new THREE.Mesh(
    new THREE.TorusGeometry(4.35, 0.28, 10, 32),
    darkStoneMat
  );
  roseFrame.position.set(0, 9.2, -21.2);
  scene.add(roseFrame);

  const roseGlass = new THREE.Mesh(
    new THREE.CircleGeometry(4.25, 48),
    new THREE.MeshBasicMaterial({ map: stainedTex })
  );
  roseGlass.position.set(0, 9.2, -21.22);
  scene.add(roseGlass);

  // Side Lancet Stained-Glass Windows
  const lancetMat = new THREE.MeshBasicMaterial({ map: stainedTex });
  [-12, -4, 4, 12].forEach((wz) => {
    [-15.1, 15.1].forEach((wx) => {
      const win = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 5.2), lancetMat);
      win.position.set(wx, 7.2, wz);
      win.rotation.y = wx < 0 ? Math.PI / 2 : -Math.PI / 2;
      scene.add(win);
    });
  });

  // Overhead Gothic Rib-Vault Arches
  [-12, -4, 4, 12].forEach((az) => {
    const arch = new THREE.Mesh(new THREE.TorusGeometry(15.2, 0.45, 8, 28, Math.PI), darkStoneMat);
    arch.position.set(0, 8.2, az);
    arch.scale.set(1, 0.65, 1);
    scene.add(arch);
  });

  // Pillars & Braziers (Collision list populated immediately)
  const pillars = [];
  const braziers = [];
  const pillarPositions = [];
  [-12, -4, 4, 12].forEach((pz) => {
    pillarPositions.push({ x: -7.4, z: pz }, { x: 7.4, z: pz });
  });

  // Lightweight procedural Gothic Pillars, Candelabras & Oak Pews (replaces 26 heavy cloned GLBs for 60 FPS)
  const ironMat = new THREE.MeshStandardMaterial({ color: 0x252830, roughness: 0.55, metalness: 0.65 });
  const oakMat = new THREE.MeshStandardMaterial({ color: 0x3b281c, roughness: 0.85, metalness: 0.05 });
  const candleMat = new THREE.MeshStandardMaterial({ color: 0xeee5d0, roughness: 0.7 });
  const flameMat = new THREE.MeshBasicMaterial({ color: 0xffaa44 });

  const pillarBaseGeo = new THREE.CylinderGeometry(0.95, 1.1, 0.7, 8);
  const pillarShaftGeo = new THREE.CylinderGeometry(0.72, 0.78, 7.8, 10);
  const pillarCapGeo = new THREE.CylinderGeometry(1.08, 0.76, 0.75, 8);

  const candStemGeo = new THREE.CylinderGeometry(0.05, 0.14, 2.0, 6);
  const candArmGeo = new THREE.BoxGeometry(0.7, 0.05, 0.05);
  const candleStickGeo = new THREE.CylinderGeometry(0.035, 0.035, 0.24, 6);
  const flameGeo = new THREE.ConeGeometry(0.09, 0.28, 6);

  function addCandelabra(x, y, z) {
    const g = new THREE.Group();
    const stem = new THREE.Mesh(candStemGeo, ironMat);
    stem.position.y = 1.0;
    const arm = new THREE.Mesh(candArmGeo, ironMat);
    arm.position.y = 1.95;
    g.add(stem, arm);
    [-0.3, 0, 0.3].forEach((cx) => {
      const stick = new THREE.Mesh(candleStickGeo, candleMat);
      stick.position.set(cx, 2.08, 0);
      g.add(stick);
      const fl = new THREE.Mesh(flameGeo, flameMat);
      fl.position.set(cx, 2.32, 0);
      g.add(fl);
    });
    const mainFlame = new THREE.Mesh(flameGeo, flameMat);
    mainFlame.position.set(0, 2.38, 0);
    mainFlame.scale.setScalar(1.3);
    g.add(mainFlame);
    g.position.set(x, y, z);
    scene.add(g);
    return mainFlame;
  }

  pillarPositions.forEach((p, idx) => {
    pillars.push({ x: p.x, z: p.z, r: 1.05 });

    const pGroup = new THREE.Group();
    const base = new THREE.Mesh(pillarBaseGeo, darkStoneMat);
    base.position.y = 0.35;
    const shaft = new THREE.Mesh(pillarShaftGeo, stoneWallMat);
    shaft.position.y = 4.6;
    shaft.receiveShadow = true;
    const cap = new THREE.Mesh(pillarCapGeo, darkStoneMat);
    cap.position.y = 8.8;
    pGroup.add(base, shaft, cap);
    pGroup.position.set(p.x, 0, p.z);
    scene.add(pGroup);

    const bx = p.x + (p.x < 0 ? 1.45 : -1.45);
    const flame = addCandelabra(bx, 0, p.z);
    braziers.push({ flame, light: null, baseIntensity: 0, phase: idx * 1.1 });
  });

  [-2.8, 2.8].forEach((ax, i) => {
    const flame = addCandelabra(ax, 0.28, -16.8);
    braziers.push({ flame, light: null, baseIntensity: 0, phase: i * 1.7 });
  });

  // Load Hunyuan3D-2 Gothic Altar GLB at the head of the nave (no shadow-casting for fast FPS)
  const loader = new GLTFLoader(loadingManager);
  pillars.push({ x: 0, z: -17.2, r: 2.1 }); // Altar collision
  loader.load(
    './assets/cathedral_altar.glb',
    (gltf) => {
      const altar = normalizeGLB(gltf.scene, 1.65);
      altar.traverse((c) => { if (c.isMesh) c.castShadow = false; });
      altar.position.set(0, 0.28, -17.2);
      scene.add(altar);

      const altarLight = new THREE.PointLight(0xffaa44, 4.5, 18, 1.4);
      altarLight.position.set(0, 2.8, -16.5);
      scene.add(altarLight);
      console.log('Loaded Hunyuan3D-2 Cathedral Altar');
    },
    makeProgressHandler(loadingManager, './assets/cathedral_altar.glb'),
    (err) => console.error('Failed to load cathedral_altar.glb:', err)
  );

  // Load Hunyuan3D-2 Gothic Saint Statue GLB flanking the Altar (grounded on dais y=0.28)
  [-4.3, 4.3].forEach((sx) => pillars.push({ x: sx, z: -17.0, r: 1.15 }));
  loader.load(
    './assets/cathedral_statue.glb',
    (gltf) => {
      const proto = normalizeGLB(gltf.scene, 4.2);
      proto.traverse((c) => { if (c.isMesh) c.castShadow = false; });
      [-4.3, 4.3].forEach((sx) => {
        const clone = proto.clone(true);
        clone.position.set(sx, 0.28, -17.0);
        clone.rotation.y = sx < 0 ? 0.28 : -0.28;
        scene.add(clone);
      });
      console.log('Loaded Hunyuan3D-2 Cathedral Statues');
    },
    makeProgressHandler(loadingManager, './assets/cathedral_statue.glb'),
    (err) => console.error('Failed to load cathedral_statue.glb:', err)
  );

  // Lightweight procedural Gothic Wooden Pews in the side aisles
  const pewZList = [-8.5, -2.5, 3.5, 9.5];
  const pewSeatGeo = new THREE.BoxGeometry(2.6, 0.12, 0.65);
  const pewBackGeo = new THREE.BoxGeometry(2.6, 0.65, 0.1);
  const pewLegGeo = new THREE.BoxGeometry(0.14, 0.55, 0.6);
  pewZList.forEach((pz) => {
    pillars.push({ x: -11.3, z: pz, r: 1.45 });
    pillars.push({ x: 11.3, z: pz, r: 1.45 });
    [-11.3, 11.3].forEach((px) => {
      const pew = new THREE.Group();
      const seat = new THREE.Mesh(pewSeatGeo, oakMat);
      seat.position.y = 0.52;
      const back = new THREE.Mesh(pewBackGeo, oakMat);
      back.position.set(0, 0.88, -0.28);
      const legL = new THREE.Mesh(pewLegGeo, oakMat);
      legL.position.set(-1.15, 0.275, 0);
      const legR = new THREE.Mesh(pewLegGeo, oakMat);
      legR.position.set(1.15, 0.275, 0);
      pew.add(seat, back, legL, legR);
      pew.position.set(px, 0, pz);
      pew.rotation.y = px < 0 ? 0.14 : -0.14;
      scene.add(pew);
    });
  });

  // Floating cathedral dust / golden motes
  const moteCount = 160;
  const moteGeo = new THREE.BufferGeometry();
  const motePositions = new Float32Array(moteCount * 3);
  for (let i = 0; i < moteCount; i++) {
    motePositions[i * 3] = (Math.random() - 0.5) * 26;
    motePositions[i * 3 + 1] = Math.random() * 11 + 0.4;
    motePositions[i * 3 + 2] = (Math.random() - 0.5) * 38;
  }
  moteGeo.setAttribute('position', new THREE.BufferAttribute(motePositions, 3));
  const moteMat = new THREE.PointsMaterial({
    color: 0xaad4ff,
    size: 0.14,
    transparent: true,
    opacity: 0.72,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const motes = new THREE.Points(moteGeo, moteMat);
  scene.add(motes);

  return { pillars, braziers, motes, motePositions };
}

/**
 * Articulated Tarnished Knight player model.
 */
export function createPlayerModel() {
  const root = new THREE.Group();
  const bodyPivot = new THREE.Group();
  bodyPivot.position.y = 0.95; // Center of mass for roll somersaults
  root.add(bodyPivot);

  const armorMat = new THREE.MeshStandardMaterial({ color: 0x86909e, metalness: 0.42, roughness: 0.38 });
  const darkMat = new THREE.MeshStandardMaterial({ color: 0x353942, roughness: 0.75 });
  const cloakMat = new THREE.MeshStandardMaterial({ color: 0x8c2929, roughness: 0.8, side: THREE.DoubleSide });
  const goldMat = new THREE.MeshStandardMaterial({ color: 0xe3b85b, metalness: 0.5, roughness: 0.3 });

  // Torso
  const torso = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.72, 0.34), armorMat);
  torso.position.y = 0.12;
  torso.castShadow = true;
  bodyPivot.add(torso);

  // Cloak
  const cloak = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.9, 0.06), cloakMat);
  cloak.position.set(0, -0.05, -0.22);
  cloak.rotation.x = 0.12;
  cloak.castShadow = true;
  bodyPivot.add(cloak);

  // Head / Helm
  const head = new THREE.Group();
  head.position.set(0, 0.65, 0);
  const helm = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.36, 0.36), armorMat);
  helm.castShadow = true;
  head.add(helm);
  const visor = new THREE.Mesh(
    new THREE.BoxGeometry(0.28, 0.06, 0.04),
    new THREE.MeshBasicMaterial({ color: 0x111111 })
  );
  visor.position.set(0, 0.02, 0.18);
  head.add(visor);
  bodyPivot.add(head);

  // Left Arm + Small Buckler Shield
  const leftArm = new THREE.Group();
  leftArm.position.set(-0.38, 0.36, 0);
  const lArmMesh = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.56, 0.18), armorMat);
  lArmMesh.position.y = -0.24;
  lArmMesh.castShadow = true;
  leftArm.add(lArmMesh);

  const shield = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 0.06, 12), armorMat);
  shield.rotation.z = Math.PI / 2;
  shield.position.set(-0.1, -0.34, 0.14);
  shield.castShadow = true;
  leftArm.add(shield);
  bodyPivot.add(leftArm);

  // Right Arm + Broadsword
  const rightArm = new THREE.Group();
  rightArm.position.set(0.38, 0.36, 0);
  const rArmMesh = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.56, 0.18), armorMat);
  rArmMesh.position.y = -0.24;
  rArmMesh.castShadow = true;
  rightArm.add(rArmMesh);

  const swordGroup = new THREE.Group();
  swordGroup.position.set(0, -0.5, 0.12);
  swordGroup.rotation.x = Math.PI / 2.2;

  const hilt = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.24, 6), darkMat);
  swordGroup.add(hilt);
  const guard = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.05, 0.06), goldMat);
  guard.position.y = 0.12;
  swordGroup.add(guard);

  const bladeMat = new THREE.MeshStandardMaterial({
    color: 0xd9e0e8,
    metalness: 0.88,
    roughness: 0.2,
    emissive: 0x000000,
  });
  const blade = new THREE.Mesh(new THREE.BoxGeometry(0.08, 1.15, 0.025), bladeMat);
  blade.position.y = 0.72;
  blade.castShadow = true;
  swordGroup.add(blade);

  const swordTip = new THREE.Object3D();
  swordTip.position.y = 1.3;
  swordGroup.add(swordTip);

  rightArm.add(swordGroup);
  bodyPivot.add(rightArm);

  // Legs
  const leftLeg = new THREE.Group();
  leftLeg.position.set(-0.16, -0.26, 0);
  const lLegMesh = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.68, 0.22), darkMat);
  lLegMesh.position.y = -0.34;
  lLegMesh.castShadow = true;
  leftLeg.add(lLegMesh);
  bodyPivot.add(leftLeg);

  const rightLeg = new THREE.Group();
  rightLeg.position.set(0.16, -0.26, 0);
  const rLegMesh = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.68, 0.22), darkMat);
  rLegMesh.position.y = -0.34;
  rLegMesh.castShadow = true;
  rightLeg.add(rLegMesh);
  bodyPivot.add(rightLeg);

  return {
    root,
    bodyPivot,
    torso,
    head,
    cloak,
    leftArm,
    rightArm,
    leftLeg,
    rightLeg,
    bladeMat,
    swordTip,
    armorMat,
  };
}

/**
 * Loads the Hunyuan3D-2 DeepSeek Whale-Maid Boss (.glb) with a floating Abyssal Greatsword.
 */
export function createBossModel(loadingManager = THREE.DefaultLoadingManager) {
  const root = new THREE.Group();
  const body = new THREE.Group();
  body.position.y = 1.65;
  root.add(body);

  // Dummy limbs kept for animation compatibility with main.js
  const torso = new THREE.Group();
  const head = new THREE.Group();
  const cape = new THREE.Group();
  const leftArm = new THREE.Group();
  const leftLeg = new THREE.Group();
  const rightLeg = new THREE.Group();
  body.add(torso, head, cape, leftArm, leftLeg, rightLeg);

  // Weapon Mount Group (holds Phase 1 & Phase 2 Hunyuan3D-2 realistic weapons + hitboxes)
  const rightArm = new THREE.Group();
  rightArm.position.set(1.15, 0.45, 0.25);

  const sword = new THREE.Group();
  sword.position.set(0, -0.5, 0.2);
  sword.rotation.x = Math.PI / 2.15;

  // Kept for emissive intensity compatibility in main.js
  const bladeMat = new THREE.MeshStandardMaterial({
    color: 0x66c2ff,
    emissive: 0x1f8cff,
    emissiveIntensity: 0.35,
  });

  const weaponLight = new THREE.PointLight(0x55aaff, 2.8, 12, 1.6);
  weaponLight.position.set(0, 2.0, 0);
  sword.add(weaponLight);

  const swordTip = new THREE.Object3D();
  swordTip.position.set(0, 2.95, 0);
  sword.add(swordTip);

  const swordBase = new THREE.Object3D();
  swordBase.position.set(0, 0.45, 0);
  sword.add(swordBase);

  const phase1WeaponGroup = new THREE.Group();
  const phase2WeaponGroup = new THREE.Group();
  phase2WeaponGroup.visible = false;
  sword.add(phase1WeaponGroup, phase2WeaponGroup);

  rightArm.add(sword);
  body.add(rightArm);

  // Load realistic Phase 1 Greatsword & Phase 2 Abyssal Trident-Halberd GLBs
  const loader = new GLTFLoader(loadingManager);
  const w1Ready = new Promise((resolve) => {
    loader.load(
      './assets/weapon_phase1.glb',
      (gltf) => {
        const w1 = normalizeGLB(gltf.scene, 2.85);
        w1.traverse((c) => { if (c.isMesh) c.castShadow = false; });
        w1.position.y = -0.35;
        phase1WeaponGroup.add(w1);
        console.log('Loaded Phase 1 Greatsword GLB');
        resolve();
      },
      makeProgressHandler(loadingManager, './assets/weapon_phase1.glb'),
      (err) => { console.error('Failed to load weapon_phase1.glb:', err); resolve(); }
    );
  });

  const w2Ready = new Promise((resolve) => {
    loader.load(
      './assets/weapon_phase2.glb',
      (gltf) => {
        const w2 = normalizeGLB(gltf.scene, 3.25);
        w2.traverse((c) => { if (c.isMesh) c.castShadow = false; });
        w2.position.y = -0.55;
        phase2WeaponGroup.add(w2);
        console.log('Loaded Phase 2 Abyssal Trident GLB');
        resolve();
      },
      makeProgressHandler(loadingManager, './assets/weapon_phase2.glb'),
      (err) => { console.error('Failed to load weapon_phase2.glb:', err); resolve(); }
    );
  });

  const weaponsReady = Promise.all([w1Ready, w2Ready]);

  function setPhaseWeapon(phase) {
    phase1WeaponGroup.visible = phase === 1;
    phase2WeaponGroup.visible = phase === 2;
    if (phase === 2) {
      weaponLight.color.setHex(0x00e5ff);
      weaponLight.intensity = 5.2;
      weaponLight.distance = 15;
      swordTip.position.y = 3.15;
    } else {
      weaponLight.color.setHex(0x55aaff);
      weaponLight.intensity = 2.8;
      weaponLight.distance = 12;
      swordTip.position.y = 2.85;
    }
  }

  // Load SkinTokens Rigged DeepSeek GLB character mesh (23 bones: bone_0..bone_22) + Mixamo test clip
  const bones = {};
  const animState = {
    mixer: null,
    actions: {},
    activeAction: null,
  };
  loader.load(
    './assets/deepseek_boss_kimodo_pack.glb',
    (gltf) => {
      const wrapper = normalizeGLB(gltf.scene, 2.75);
      wrapper.position.y = -1.65;

      // Map SkinTokens bone_0..bone_22 & save rest quaternions
      gltf.scene.traverse((obj) => {
        if (obj.isBone) {
          obj.userData.restQuat = obj.quaternion.clone();
          bones[obj.name] = obj;
        }
      });

      if (gltf.animations && gltf.animations.length > 0) {
        animState.mixer = new THREE.AnimationMixer(gltf.scene);
        for (const clip of gltf.animations) {
          animState.actions[clip.name] = animState.mixer.clipAction(clip);
        }
        console.log('Loaded Boss animations:', Object.keys(animState.actions));
      }

      // Attach the glowing Abyssal Greatsword to her right hand bone (bone_14) if present
      if (bones.bone_14) {
        sword.position.set(0, 0.04, 0.02);
        sword.rotation.set(Math.PI * 0.5, 0, 0);
        // Counter-scale sword so it keeps its world size (~2.7m) inside the scaled bone hierarchy
        const invScale = 1 / (gltf.scene.scale.x || 1);
        sword.scale.setScalar(invScale);
        bones.bone_14.add(sword);
      }

      torso.add(wrapper);
      console.log('Loaded SkinTokens Rigged DeepSeek Boss GLB:', Object.keys(bones).length, 'bones');
    },
    makeProgressHandler(loadingManager, './assets/deepseek_boss_kimodo_pack.glb'),
    (err) => {
      console.error('Failed to load deepseek_boss_mixamo_test.glb:', err);
    }
  );

  // Lock-on target anchor at chest height
  const lockTarget = new THREE.Object3D();
  lockTarget.position.set(0, 1.9, 0);
  root.add(lockTarget);

  return {
    root,
    body,
    torso,
    head,
    cape,
    leftArm,
    rightArm,
    leftLeg,
    rightLeg,
    bones,
    animState,
    phase1WeaponGroup,
    phase2WeaponGroup,
    weaponsReady,
    setPhaseWeapon,
    bladeMat,
    weaponLight,
    swordTip,
    swordBase,
    lockTarget,
  };
}
