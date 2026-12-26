import * as THREE from 'three';

export interface RoadMaterialSet {
  asphalt: THREE.MeshStandardMaterial;
  concrete: THREE.MeshStandardMaterial;
  gravel: THREE.MeshStandardMaterial;
  ground: THREE.MeshStandardMaterial;
  grass: THREE.MeshStandardMaterial;
  buildingOffice: THREE.MeshStandardMaterial;
  buildingRuko: THREE.MeshStandardMaterial;
  buildingHeritage: THREE.MeshStandardMaterial;
}

function makeCanvas(size = 512): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  return [c, ctx];
}

function configureRepeat(tex: THREE.CanvasTexture, rx: number, ry: number, srgb = true): THREE.CanvasTexture {
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(rx, ry);
  tex.anisotropy = 8;
  if (srgb) tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createAsphaltTextures(): { map: THREE.CanvasTexture; bump: THREE.CanvasTexture } {
  const size = 512;
  const [c, ctx] = makeCanvas(size);
  const [b, bctx] = makeCanvas(size);

  // Dark warm weathered Medan asphalt
  ctx.fillStyle = '#2d2f33';
  ctx.fillRect(0, 0, size, size);
  bctx.fillStyle = '#7f7f7f';
  bctx.fillRect(0, 0, size, size);

  for (let i = 0; i < 24000; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    const v = 34 + Math.floor(Math.random() * 28);
    ctx.fillStyle = `rgb(${v},${v + 1},${v + 3})`;
    ctx.fillRect(x, y, 2, 2);
    const bv = 95 + Math.floor(Math.random() * 65);
    bctx.fillStyle = `rgb(${bv},${bv},${bv})`;
    bctx.fillRect(x, y, 2, 2);
  }

  // Subtle tire wear tracks
  ctx.fillStyle = 'rgba(20,21,23,0.22)';
  ctx.fillRect(size * 0.2, 0, size * 0.14, size);
  ctx.fillRect(size * 0.66, 0, size * 0.14, size);

  // Dashed white lane divider
  ctx.fillStyle = 'rgba(240, 238, 226, 0.85)';
  for (let y = 0; y < size; y += 96) {
    ctx.fillRect(size * 0.488, y + 12, size * 0.024, 48);
  }

  // Edge shoulder lines
  ctx.fillStyle = 'rgba(225, 220, 200, 0.55)';
  ctx.fillRect(14, 0, 8, size);
  ctx.fillRect(size - 22, 0, 8, size);

  return {
    map: configureRepeat(new THREE.CanvasTexture(c), 1, 1, true),
    bump: configureRepeat(new THREE.CanvasTexture(b), 1, 1, false),
  };
}

function createConcreteTextures(): { map: THREE.CanvasTexture; bump: THREE.CanvasTexture } {
  const size = 512;
  const [c, ctx] = makeCanvas(size);
  const [b, bctx] = makeCanvas(size);

  ctx.fillStyle = '#9c9b95';
  ctx.fillRect(0, 0, size, size);
  bctx.fillStyle = '#909090';
  bctx.fillRect(0, 0, size, size);

  for (let i = 0; i < 18000; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    const v = 136 + Math.floor(Math.random() * 32);
    ctx.fillStyle = `rgb(${v},${v - 1},${v - 5})`;
    ctx.fillRect(x, y, 2, 2);
    const bv = 115 + Math.floor(Math.random() * 50);
    bctx.fillStyle = `rgb(${bv},${bv},${bv})`;
    bctx.fillRect(x, y, 2, 2);
  }

  // Concrete slab expansion joints (rigid pavement)
  ctx.strokeStyle = 'rgba(55, 55, 52, 0.72)';
  ctx.lineWidth = 5;
  bctx.strokeStyle = '#202020';
  bctx.lineWidth = 7;

  for (let y = 0; y <= size; y += 128) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(size, y);
    ctx.stroke();

    bctx.beginPath();
    bctx.moveTo(0, y);
    bctx.lineTo(size, y);
    bctx.stroke();
  }
  ctx.beginPath();
  ctx.moveTo(size * 0.5, 0);
  ctx.lineTo(size * 0.5, size);
  ctx.stroke();

  // Yellow center stripe typical on Medan concrete arterials
  ctx.fillStyle = 'rgba(225, 190, 60, 0.75)';
  ctx.fillRect(size * 0.492, 0, size * 0.016, size);

  return {
    map: configureRepeat(new THREE.CanvasTexture(c), 1, 1, true),
    bump: configureRepeat(new THREE.CanvasTexture(b), 1, 1, false),
  };
}

function createGravelTextures(): { map: THREE.CanvasTexture; bump: THREE.CanvasTexture } {
  const size = 512;
  const [c, ctx] = makeCanvas(size);
  const [b, bctx] = makeCanvas(size);

  ctx.fillStyle = '#8b7760';
  ctx.fillRect(0, 0, size, size);
  bctx.fillStyle = '#606060';
  bctx.fillRect(0, 0, size, size);

  const palette = ['#a4927a', '#7c6a54', '#b6a792', '#695c4d', '#938370', '#c2b4a0'];
  for (let i = 0; i < 6500; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    const r = 1.4 + Math.random() * 4.5;
    ctx.fillStyle = palette[Math.floor(Math.random() * palette.length)];
    ctx.beginPath();
    ctx.ellipse(x, y, r, r * (0.65 + Math.random() * 0.45), Math.random() * Math.PI, 0, Math.PI * 2);
    ctx.fill();

    const bv = 130 + Math.floor(Math.random() * 120);
    bctx.fillStyle = `rgb(${bv},${bv},${bv})`;
    bctx.beginPath();
    bctx.arc(x, y, r * 0.9, 0, Math.PI * 2);
    bctx.fill();
  }

  return {
    map: configureRepeat(new THREE.CanvasTexture(c), 1, 1, true),
    bump: configureRepeat(new THREE.CanvasTexture(b), 1, 1, false),
  };
}

function createFacadeTexture(style: 'office' | 'ruko' | 'heritage'): THREE.CanvasTexture {
  const size = 256;
  const [c, ctx] = makeCanvas(size);
  if (style === 'office') {
    ctx.fillStyle = '#53687a';
    ctx.fillRect(0, 0, size, size);
    for (let y = 12; y < size; y += 28) {
      for (let x = 10; x < size; x += 30) {
        const lit = Math.random() > 0.72;
        ctx.fillStyle = lit ? '#b8d7eb' : '#2a3c4a';
        ctx.fillRect(x, y, 22, 18);
      }
    }
  } else if (style === 'heritage') {
    ctx.fillStyle = '#ede3cc';
    ctx.fillRect(0, 0, size, size);
    ctx.fillStyle = '#c8bca2';
    ctx.fillRect(0, 0, size, 12);
    ctx.fillRect(0, 120, size, 10);
    for (let y = 30; y < size; y += 64) {
      for (let x = 18; x < size; x += 48) {
        ctx.fillStyle = '#4c463d';
        ctx.fillRect(x, y, 26, 36);
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 2;
        ctx.strokeRect(x, y, 26, 36);
      }
    }
  } else {
    ctx.fillStyle = '#d6cfc2';
    ctx.fillRect(0, 0, size, size);
    // Medan shophouse rolling doors on ground floor
    ctx.fillStyle = '#737980';
    ctx.fillRect(14, 175, 100, 75);
    ctx.fillRect(142, 175, 100, 75);
    ctx.strokeStyle = '#4a4e54';
    ctx.lineWidth = 2;
    for (let y = 182; y < 250; y += 8) {
      ctx.beginPath();
      ctx.moveTo(14, y);
      ctx.lineTo(114, y);
      ctx.moveTo(142, y);
      ctx.lineTo(242, y);
      ctx.stroke();
    }
    // Upper windows
    for (let y = 26; y < 150; y += 52) {
      for (let x = 22; x < size; x += 58) {
        ctx.fillStyle = '#3c434a';
        ctx.fillRect(x, y, 34, 30);
      }
    }
  }
  return configureRepeat(new THREE.CanvasTexture(c), 1, 1, true);
}

function createGrassTexture(): THREE.CanvasTexture {
  const size = 256;
  const [c, ctx] = makeCanvas(size);
  ctx.fillStyle = '#4c7538';
  ctx.fillRect(0, 0, size, size);
  for (let i = 0; i < 6000; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    const g = 92 + Math.floor(Math.random() * 44);
    ctx.fillStyle = `rgb(${56 + Math.floor(Math.random() * 24)},${g},${42 + Math.floor(Math.random() * 18)})`;
    ctx.fillRect(x, y, 2, 3);
  }
  return configureRepeat(new THREE.CanvasTexture(c), 10, 14, true);
}

export function createRoadMaterialSet(): RoadMaterialSet {
  const asphalt = createAsphaltTextures();
  const concrete = createConcreteTextures();
  const gravel = createGravelTextures();

  return {
    asphalt: new THREE.MeshStandardMaterial({
      map: asphalt.map,
      bumpMap: asphalt.bump,
      bumpScale: 0.04,
      roughness: 0.84,
      metalness: 0.06,
    }),
    concrete: new THREE.MeshStandardMaterial({
      map: concrete.map,
      bumpMap: concrete.bump,
      bumpScale: 0.06,
      roughness: 0.9,
      metalness: 0.03,
    }),
    gravel: new THREE.MeshStandardMaterial({
      map: gravel.map,
      bumpMap: gravel.bump,
      bumpScale: 0.14,
      roughness: 0.98,
      metalness: 0.0,
    }),
    ground: new THREE.MeshStandardMaterial({
      color: '#5a5a52',
      roughness: 0.98,
      metalness: 0.0,
    }),
    grass: new THREE.MeshStandardMaterial({
      map: createGrassTexture(),
      roughness: 0.95,
      metalness: 0.0,
    }),
    buildingOffice: new THREE.MeshStandardMaterial({
      map: createFacadeTexture('office'),
      roughness: 0.35,
      metalness: 0.45,
    }),
    buildingRuko: new THREE.MeshStandardMaterial({
      map: createFacadeTexture('ruko'),
      roughness: 0.85,
      metalness: 0.05,
    }),
    buildingHeritage: new THREE.MeshStandardMaterial({
      map: createFacadeTexture('heritage'),
      roughness: 0.88,
      metalness: 0.04,
    }),
  };
}
