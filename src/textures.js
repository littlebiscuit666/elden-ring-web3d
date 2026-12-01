import * as THREE from 'three';

function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

/**
 * Procedural weathered Gothic stone floor texture + bump map.
 */
export function createStoneFloorTextures() {
  const size = 512;
  const diff = makeCanvas(size, size);
  const bump = makeCanvas(size, size);
  const dCtx = diff.getContext('2d');
  const bCtx = bump.getContext('2d');

  // Base slate stone
  dCtx.fillStyle = '#38342f';
  dCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, size, size);

  const tiles = 4;
  const step = size / tiles;
  for (let y = 0; y < tiles; y++) {
    for (let x = 0; x < tiles; x++) {
      const shade = ((x + y) % 2 === 0 ? 58 : 44) + Math.floor(Math.random() * 10 - 5);
      dCtx.fillStyle = `rgb(${shade + 4}, ${shade}, ${shade - 4})`;
      dCtx.fillRect(x * step + 3, y * step + 3, step - 6, step - 6);

      bCtx.fillStyle = (x + y) % 2 === 0 ? '#969696' : '#848484';
      bCtx.fillRect(x * step + 3, y * step + 3, step - 6, step - 6);
    }
  }

  // Stone grain & weathering speckles
  for (let i = 0; i < 4500; i++) {
    const px = Math.random() * size;
    const py = Math.random() * size;
    const r = Math.random() * 2.2 + 0.5;
    const v = Math.random() > 0.5 ? 'rgba(255,245,230,0.05)' : 'rgba(10,10,12,0.09)';
    dCtx.fillStyle = v;
    dCtx.fillRect(px, py, r, r);

    bCtx.fillStyle = Math.random() > 0.5 ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.12)';
    bCtx.fillRect(px, py, r, r);
  }

  // Dark mortar lines
  dCtx.strokeStyle = '#1e1c19';
  dCtx.lineWidth = 5;
  bCtx.strokeStyle = '#202020';
  bCtx.lineWidth = 6;
  for (let i = 0; i <= tiles; i++) {
    const p = i * step;
    dCtx.beginPath(); dCtx.moveTo(p, 0); dCtx.lineTo(p, size); dCtx.stroke();
    dCtx.beginPath(); dCtx.moveTo(0, p); dCtx.lineTo(size, p); dCtx.stroke();
    bCtx.beginPath(); bCtx.moveTo(p, 0); bCtx.lineTo(p, size); bCtx.stroke();
    bCtx.beginPath(); bCtx.moveTo(0, p); bCtx.lineTo(size, p); bCtx.stroke();
  }

  const map = new THREE.CanvasTexture(diff);
  const bumpMap = new THREE.CanvasTexture(bump);
  [map, bumpMap].forEach((t) => {
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(6, 8);
  });
  map.colorSpace = THREE.SRGBColorSpace;
  return { map, bumpMap };
}

/**
 * Procedural medieval ashlar stone masonry wall texture + bump map.
 */
export function createStoneWallTextures() {
  const size = 512;
  const diff = makeCanvas(size, size);
  const bump = makeCanvas(size, size);
  const dCtx = diff.getContext('2d');
  const bCtx = bump.getContext('2d');

  dCtx.fillStyle = '#2b2824';
  dCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#303030';
  bCtx.fillRect(0, 0, size, size);

  const rows = 8;
  const cols = 4;
  const rh = size / rows;
  const cw = size / cols;

  for (let r = 0; r < rows; r++) {
    const offset = (r % 2) * (cw * 0.5);
    for (let c = -1; c <= cols; c++) {
      const bx = c * cw + offset;
      const by = r * rh;
      const base = 52 + Math.floor(Math.random() * 18);
      dCtx.fillStyle = `rgb(${base + 4}, ${base + 1}, ${base - 3})`;
      dCtx.fillRect(bx + 3, by + 3, cw - 6, rh - 6);

      const bVal = 135 + Math.floor(Math.random() * 35);
      bCtx.fillStyle = `rgb(${bVal},${bVal},${bVal})`;
      bCtx.fillRect(bx + 3, by + 3, cw - 6, rh - 6);
    }
  }

  for (let i = 0; i < 4000; i++) {
    const px = Math.random() * size;
    const py = Math.random() * size;
    dCtx.fillStyle = Math.random() > 0.5 ? 'rgba(255,250,240,0.04)' : 'rgba(0,0,0,0.1)';
    dCtx.fillRect(px, py, 2, 2);
  }

  const map = new THREE.CanvasTexture(diff);
  const bumpMap = new THREE.CanvasTexture(bump);
  [map, bumpMap].forEach((t) => {
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(5, 2.5);
  });
  map.colorSpace = THREE.SRGBColorSpace;
  return { map, bumpMap };
}

/**
 * Procedural ornate crimson & gold cathedral carpet runner texture.
 */
export function createCarpetTexture() {
  const w = 256;
  const h = 512;
  const c = makeCanvas(w, h);
  const ctx = c.getContext('2d');

  // Deep crimson velvet
  ctx.fillStyle = '#5e1419';
  ctx.fillRect(0, 0, w, h);

  // Subtle fabric weave
  for (let y = 0; y < h; y += 3) {
    ctx.fillStyle = y % 6 === 0 ? 'rgba(0,0,0,0.14)' : 'rgba(255,180,180,0.04)';
    ctx.fillRect(0, y, w, 1);
  }

  // Gold embroidered borders
  ctx.fillStyle = '#c49b45';
  ctx.fillRect(10, 0, 8, h);
  ctx.fillRect(w - 18, 0, 8, h);
  ctx.fillStyle = '#8c6823';
  ctx.fillRect(24, 0, 3, h);
  ctx.fillRect(w - 27, 0, 3, h);

  // Repeating Gothic diamond motif down the center
  ctx.strokeStyle = 'rgba(205, 165, 80, 0.32)';
  ctx.lineWidth = 3;
  for (let y = 32; y < h; y += 64) {
    ctx.beginPath();
    ctx.moveTo(w / 2, y - 22);
    ctx.lineTo(w / 2 + 24, y);
    ctx.lineTo(w / 2, y + 22);
    ctx.lineTo(w / 2 - 24, y);
    ctx.closePath();
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1, 7);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Procedural Gothic stained-glass mosaic texture for the Rose & Lancet windows.
 */
export function createStainedGlassTexture() {
  const size = 512;
  const c = makeCanvas(size, size);
  const ctx = c.getContext('2d');
  const cx = size / 2;
  const cy = size / 2;

  ctx.fillStyle = '#0f1629';
  ctx.fillRect(0, 0, size, size);

  const colors = ['#2b65d9', '#4a90ff', '#a82848', '#d99b26', '#288a9e', '#6f42c1'];
  const rings = 5;
  const petals = 16;

  for (let r = rings; r >= 1; r--) {
    const rad = (r / rings) * (size * 0.48);
    for (let i = 0; i < petals; i++) {
      const a0 = (i / petals) * Math.PI * 2;
      const a1 = ((i + 1) / petals) * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.arc(cx, cy, rad, a0, a1);
      ctx.closePath();
      ctx.fillStyle = colors[(r + i) % colors.length];
      ctx.fill();
      ctx.strokeStyle = '#141318';
      ctx.lineWidth = 4;
      ctx.stroke();
    }
  }

  // Bright center medallion
  ctx.beginPath();
  ctx.arc(cx, cy, 42, 0, Math.PI * 2);
  ctx.fillStyle = '#ffe08a';
  ctx.fill();
  ctx.strokeStyle = '#141318';
  ctx.lineWidth = 5;
  ctx.stroke();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
