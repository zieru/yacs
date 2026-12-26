import * as THREE from 'three';

export interface RoadMaterialSet {
  asphalt: THREE.MeshStandardMaterial;
  concrete: THREE.MeshStandardMaterial;
  gravel: THREE.MeshStandardMaterial;
  kanstin: THREE.MeshStandardMaterial;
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
  const size = 1024;
  const [c, ctx] = makeCanvas(size);
  const [b, bctx] = makeCanvas(size);

  // Rich weathered Medan asphalt base
  ctx.fillStyle = '#2b2d31';
  ctx.fillRect(0, 0, size, size);
  bctx.fillStyle = '#7f7f7f';
  bctx.fillRect(0, 0, size, size);

  // High-density aggregate grain
  for (let i = 0; i < 65000; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    const v = 30 + Math.floor(Math.random() * 34);
    ctx.fillStyle = `rgb(${v},${v + 1},${v + 3})`;
    ctx.fillRect(x, y, 2, 2);
    const bv = 88 + Math.floor(Math.random() * 82);
    bctx.fillStyle = `rgb(${bv},${bv},${bv})`;
    bctx.fillRect(x, y, 2, 2);
  }

  // Subtle asphalt repair patches (authentic Medan street character)
  for (let p = 0; p < 4; p++) {
    const px = 80 + Math.random() * (size - 280);
    const py = Math.random() * (size - 160);
    const pw = 90 + Math.random() * 140;
    const ph = 70 + Math.random() * 120;
    ctx.fillStyle = 'rgba(26, 27, 30, 0.36)';
    ctx.fillRect(px, py, pw, ph);
    ctx.strokeStyle = 'rgba(18, 18, 20, 0.55)';
    ctx.lineWidth = 3;
    ctx.strokeRect(px, py, pw, ph);
  }

  // Tire wear polished tracks
  ctx.fillStyle = 'rgba(18,19,21,0.24)';
  ctx.fillRect(size * 0.19, 0, size * 0.15, size);
  ctx.fillRect(size * 0.66, 0, size * 0.15, size);

  // Crisp Indonesian white dashed lane divider
  ctx.fillStyle = 'rgba(242, 240, 232, 0.9)';
  for (let y = 0; y < size; y += 192) {
    ctx.fillRect(size * 0.489, y + 24, size * 0.022, 96);
  }

  // Solid outer shoulder lines
  ctx.fillStyle = 'rgba(232, 226, 208, 0.72)';
  ctx.fillRect(26, 0, 14, size);
  ctx.fillRect(size - 40, 0, 14, size);

  return {
    map: configureRepeat(new THREE.CanvasTexture(c), 1, 1, true),
    bump: configureRepeat(new THREE.CanvasTexture(b), 1, 1, false),
  };
}

function createConcreteTextures(): { map: THREE.CanvasTexture; bump: THREE.CanvasTexture } {
  const size = 1024;
  const [c, ctx] = makeCanvas(size);
  const [b, bctx] = makeCanvas(size);

  ctx.fillStyle = '#9b9a94';
  ctx.fillRect(0, 0, size, size);
  bctx.fillStyle = '#929292';
  bctx.fillRect(0, 0, size, size);

  for (let i = 0; i < 45000; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    const v = 132 + Math.floor(Math.random() * 38);
    ctx.fillStyle = `rgb(${v},${v - 1},${v - 5})`;
    ctx.fillRect(x, y, 2, 2);
    const bv = 112 + Math.floor(Math.random() * 56);
    bctx.fillStyle = `rgb(${bv},${bv},${bv})`;
    bctx.fillRect(x, y, 2, 2);
  }

  // Subtle brushed concrete lines across slabs
  ctx.strokeStyle = 'rgba(110, 108, 102, 0.14)';
  ctx.lineWidth = 2;
  for (let y = 0; y < size; y += 16) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(size, y);
    ctx.stroke();
  }

  // Tar-sealed expansion joints (authentic rigid pavement)
  ctx.strokeStyle = 'rgba(38, 38, 36, 0.85)';
  ctx.lineWidth = 8;
  bctx.strokeStyle = '#181818';
  bctx.lineWidth = 10;

  for (let y = 0; y <= size; y += 256) {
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
  ctx.fillStyle = 'rgba(232, 192, 48, 0.84)';
  ctx.fillRect(size * 0.491, 0, size * 0.018, size);

  return {
    map: configureRepeat(new THREE.CanvasTexture(c), 1, 1, true),
    bump: configureRepeat(new THREE.CanvasTexture(b), 1, 1, false),
  };
}

function createGravelTextures(): { map: THREE.CanvasTexture; bump: THREE.CanvasTexture } {
  const size = 1024;
  const [c, ctx] = makeCanvas(size);
  const [b, bctx] = makeCanvas(size);

  ctx.fillStyle = '#8b755c';
  ctx.fillRect(0, 0, size, size);
  bctx.fillStyle = '#5e5e5e';
  bctx.fillRect(0, 0, size, size);

  // Darker dirt wheel ruts
  ctx.fillStyle = 'rgba(82, 66, 48, 0.35)';
  ctx.fillRect(size * 0.22, 0, size * 0.16, size);
  ctx.fillRect(size * 0.62, 0, size * 0.16, size);

  const palette = ['#a4927a', '#7c6a54', '#b6a792', '#695c4d', '#938370', '#c2b4a0', '#705e4a'];
  for (let i = 0; i < 18000; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    const r = 1.6 + Math.random() * 5.8;
    ctx.fillStyle = palette[Math.floor(Math.random() * palette.length)];
    ctx.beginPath();
    ctx.ellipse(x, y, r, r * (0.6 + Math.random() * 0.5), Math.random() * Math.PI, 0, Math.PI * 2);
    ctx.fill();

    const bv = 125 + Math.floor(Math.random() * 125);
    bctx.fillStyle = `rgb(${bv},${bv},${bv})`;
    bctx.beginPath();
    bctx.arc(x, y, r * 0.85, 0, Math.PI * 2);
    bctx.fill();
  }

  // Soft grass edges for small alleys/gangs
  ctx.fillStyle = 'rgba(82, 108, 52, 0.45)';
  ctx.fillRect(0, 0, 26, size);
  ctx.fillRect(size - 26, 0, 26, size);

  return {
    map: configureRepeat(new THREE.CanvasTexture(c), 1, 1, true),
    bump: configureRepeat(new THREE.CanvasTexture(b), 1, 1, false),
  };
}

function createKanstinTexture(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(256);
  ctx.fillStyle = '#d9d8d2';
  ctx.fillRect(0, 0, 256, 256);
  // Iconic Indonesian black-and-white striped sidewalk curb
  for (let y = 0; y < 256; y += 64) {
    ctx.fillStyle = (y / 64) % 2 === 0 ? '#1e2024' : '#ecebe6';
    ctx.fillRect(0, y, 256, 64);
  }
  return configureRepeat(new THREE.CanvasTexture(c), 1, 12, true);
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

function createUrbanGroundTexture(): THREE.CanvasTexture {
  const size = 512;
  const [c, ctx] = makeCanvas(size);
  // Warm tropical soil/urban paving mix (replaces flat dull grey!)
  ctx.fillStyle = '#6f735b';
  ctx.fillRect(0, 0, size, size);
  for (let i = 0; i < 16000; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    const pick = Math.random();
    if (pick < 0.45) {
      ctx.fillStyle = `rgb(${88 + Math.floor(Math.random() * 25)},${102 + Math.floor(Math.random() * 26)},${68 + Math.floor(Math.random() * 18)})`;
    } else {
      const v = 104 + Math.floor(Math.random() * 34);
      ctx.fillStyle = `rgb(${v},${v - 2},${v - 10})`;
    }
    ctx.fillRect(x, y, 4, 4);
  }
  return configureRepeat(new THREE.CanvasTexture(c), 90, 90, true);
}

export function createRoadMaterialSet(): RoadMaterialSet {
  const asphalt = createAsphaltTextures();
  const concrete = createConcreteTextures();
  const gravel = createGravelTextures();

  return {
    asphalt: new THREE.MeshStandardMaterial({
      map: asphalt.map,
      bumpMap: asphalt.bump,
      bumpScale: 0.045,
      roughness: 0.84,
      metalness: 0.06,
    }),
    concrete: new THREE.MeshStandardMaterial({
      map: concrete.map,
      bumpMap: concrete.bump,
      bumpScale: 0.07,
      roughness: 0.9,
      metalness: 0.03,
    }),
    gravel: new THREE.MeshStandardMaterial({
      map: gravel.map,
      bumpMap: gravel.bump,
      bumpScale: 0.16,
      roughness: 0.98,
      metalness: 0.0,
    }),
    kanstin: new THREE.MeshStandardMaterial({
      map: createKanstinTexture(),
      roughness: 0.82,
      metalness: 0.02,
    }),
    ground: new THREE.MeshStandardMaterial({
      map: createUrbanGroundTexture(),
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
