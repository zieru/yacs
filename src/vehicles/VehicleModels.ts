import * as THREE from 'three';
import type { VehicleTypeId } from '../types/game';
import { VEHICLE_SPECS } from './vehicleSpecs';

export interface VehicleRig {
  root: THREE.Group;
  bodyGroup: THREE.Group;
  bodyMaterial: THREE.MeshStandardMaterial;
  frontWheels: THREE.Group[];
  allWheelMeshes: THREE.Mesh[];
  brakeLights: THREE.MeshBasicMaterial;
  steeringWheel: THREE.Group | null;
}

function makePlateTexture(plateText: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 80;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#141414';
  ctx.fillRect(0, 0, 256, 80);
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 4;
  ctx.strokeRect(4, 4, 248, 72);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 34px monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(plateText, 128, 36);
  ctx.font = '14px sans-serif';
  ctx.fillStyle = '#cfcfcf';
  ctx.fillText('MEDAN • SUMUT', 128, 63);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeParodyEmblemTexture(brand: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, 128, 128);
  ctx.fillStyle = '#e6e9ec';
  ctx.strokeStyle = '#40454c';
  ctx.lineWidth = 8;
  ctx.beginPath();
  if (brand === 'Toyoka') {
    ctx.ellipse(64, 64, 52, 34, 0, 0, Math.PI * 2);
  } else {
    ctx.roundRect(18, 22, 92, 84, 18);
  }
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#1f2329';
  ctx.font = 'bold 46px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(brand === 'Toyoka' ? 'TK' : brand === 'Hondo' ? 'HD' : 'YM', 64, 66);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createVehicleRig(
  typeId: VehicleTypeId,
  customColor?: string,
  customPlate?: string
): VehicleRig {
  const spec = VEHICLE_SPECS[typeId];
  const root = new THREE.Group();
  const bodyGroup = new THREE.Group();
  root.add(bodyGroup);

  const bodyMat = new THREE.MeshStandardMaterial({
    color: customColor || spec.defaultColor,
    metalness: spec.category === 'car' ? 0.55 : 0.4,
    roughness: spec.category === 'car' ? 0.24 : 0.32,
  });
  const glassMat = new THREE.MeshStandardMaterial({
    color: '#18242e',
    metalness: 0.7,
    roughness: 0.12,
    transparent: true,
    opacity: 0.82,
  });
  const trimMat = new THREE.MeshStandardMaterial({ color: '#1b1d20', roughness: 0.75 });
  const tireMat = new THREE.MeshStandardMaterial({ color: '#17181a', roughness: 0.92 });
  const rimMat = new THREE.MeshStandardMaterial({ color: '#cfd4d9', metalness: 0.8, roughness: 0.25 });
  const headMat = new THREE.MeshBasicMaterial({ color: '#fff7d6' });
  const brakeLights = new THREE.MeshBasicMaterial({ color: '#5c1414' });

  const frontWheels: THREE.Group[] = [];
  const allWheelMeshes: THREE.Mesh[] = [];
  let steeringWheel: THREE.Group | null = null;

  if (spec.category === 'motorbike') {
    // Realistic scooter body (Bitto / Enmek) + rider with helmet
    const deck = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.26, 1.35), trimMat);
    deck.position.set(0, 0.42, 0);
    bodyGroup.add(deck);

    const fairing = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.62, 0.42), bodyMat);
    fairing.position.set(0, 0.74, 0.54);
    fairing.rotation.x = -0.18;
    fairing.castShadow = true;
    bodyGroup.add(fairing);

    const seat = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.22, 0.78), trimMat);
    seat.position.set(0, 0.76, -0.2);
    bodyGroup.add(seat);

    const handlebar = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.68, 6), trimMat);
    handlebar.rotation.z = Math.PI / 2;
    handlebar.position.set(0, 1.05, 0.48);
    bodyGroup.add(handlebar);

    const head = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.12, 0.08), headMat);
    head.position.set(0, 0.86, 0.76);
    bodyGroup.add(head);

    const tail = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.08, 0.06), brakeLights);
    tail.position.set(0, 0.74, -0.68);
    bodyGroup.add(tail);

    // Rider torso + helmet
    const torso = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.18, 0.45, 4, 8),
      new THREE.MeshStandardMaterial({ color: Math.random() > 0.5 ? '#264653' : '#3a3f47', roughness: 0.9 })
    );
    torso.position.set(0, 1.24, -0.12);
    torso.rotation.x = 0.22;
    bodyGroup.add(torso);

    const helmet = new THREE.Mesh(
      new THREE.SphereGeometry(0.15, 10, 10),
      new THREE.MeshStandardMaterial({ color: Math.random() > 0.5 ? '#e9ecef' : '#1f2329', roughness: 0.25 })
    );
    helmet.position.set(0, 1.64, -0.02);
    helmet.castShadow = true;
    bodyGroup.add(helmet);

    // Two wheels
    const wGeo = new THREE.CylinderGeometry(spec.wheelRadius, spec.wheelRadius, 0.13, 12);
    wGeo.rotateZ(Math.PI / 2);
    for (const wz of [0.62, -0.62]) {
      const wg = new THREE.Group();
      wg.position.set(0, spec.wheelRadius, wz);
      const wm = new THREE.Mesh(wGeo, tireMat);
      wg.add(wm);
      root.add(wg);
      allWheelMeshes.push(wm);
      if (wz > 0) frontWheels.push(wg);
    }

    return { root, bodyGroup, bodyMaterial: bodyMat, frontWheels, allWheelMeshes, brakeLights, steeringWheel };
  }

  // ===== Car Models (Agyo, Briyo, Inovix, Fortunir) =====
  const L = spec.length;
  const W = spec.width;
  const H = spec.height;
  const baseH = spec.id === 'fortunir' ? 0.62 : spec.id === 'inovix' ? 0.56 : 0.48;
  const cabinH = H - baseH - 0.24;
  const cabinLen = spec.id === 'inovix' || spec.id === 'fortunir' ? L * 0.66 : L * 0.58;
  const cabinOffsetZ = spec.id === 'inovix' || spec.id === 'fortunir' ? -L * 0.08 : -L * 0.06;

  // Lower chassis
  const lower = new THREE.Mesh(new THREE.BoxGeometry(W, baseH, L), bodyMat);
  lower.position.set(0, spec.wheelRadius + baseH * 0.5 - 0.02, 0);
  lower.castShadow = true;
  lower.receiveShadow = true;
  bodyGroup.add(lower);

  // Dark rocker bumpers
  const frontBumper = new THREE.Mesh(new THREE.BoxGeometry(W * 0.96, 0.2, 0.18), trimMat);
  frontBumper.position.set(0, spec.wheelRadius + 0.06, L * 0.49);
  bodyGroup.add(frontBumper);
  const rearBumper = frontBumper.clone();
  rearBumper.position.z = -L * 0.49;
  bodyGroup.add(rearBumper);

  // Grille
  const grille = new THREE.Mesh(new THREE.BoxGeometry(W * 0.56, 0.22, 0.08), trimMat);
  grille.position.set(0, spec.wheelRadius + 0.24, L * 0.502);
  bodyGroup.add(grille);

  // Upper cabin
  const cabin = new THREE.Mesh(new THREE.BoxGeometry(W * 0.88, cabinH, cabinLen), bodyMat);
  cabin.position.set(0, spec.wheelRadius + baseH + cabinH * 0.45, cabinOffsetZ);
  cabin.castShadow = true;
  bodyGroup.add(cabin);

  // Windows wrap
  const winBox = new THREE.Mesh(new THREE.BoxGeometry(W * 0.9, cabinH * 0.72, cabinLen * 0.88), glassMat);
  winBox.position.set(0, spec.wheelRadius + baseH + cabinH * 0.44, cabinOffsetZ);
  bodyGroup.add(winBox);

  // Sporty rear spoiler for Hondo Briyo
  if (spec.id === 'briyo') {
    const spoiler = new THREE.Mesh(new THREE.BoxGeometry(W * 0.78, 0.08, 0.28), trimMat);
    spoiler.position.set(0, spec.wheelRadius + baseH + cabinH * 0.92, cabinOffsetZ - cabinLen * 0.48);
    bodyGroup.add(spoiler);
  }

  // Headlights
  const hlGeo = new THREE.BoxGeometry(W * 0.22, 0.14, 0.08);
  for (const sx of [-1, 1]) {
    const hl = new THREE.Mesh(hlGeo, headMat);
    hl.position.set(sx * W * 0.34, spec.wheelRadius + baseH - 0.12, L * 0.504);
    bodyGroup.add(hl);

    const tl = new THREE.Mesh(hlGeo, brakeLights);
    tl.position.set(sx * W * 0.34, spec.wheelRadius + baseH - 0.1, -L * 0.504);
    bodyGroup.add(tl);

    // Side mirrors
    const mirror = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.1, 0.14), bodyMat);
    mirror.position.set(sx * (W * 0.52), spec.wheelRadius + baseH + 0.12, L * 0.18);
    bodyGroup.add(mirror);
  }

  // Custom Parody Brand Emblem (NO real logos)
  const emblemTex = makeParodyEmblemTexture(spec.brand);
  const emblem = new THREE.Mesh(
    new THREE.PlaneGeometry(0.18, 0.18),
    new THREE.MeshBasicMaterial({ map: emblemTex, transparent: true })
  );
  emblem.position.set(0, spec.wheelRadius + 0.26, L * 0.545);
  bodyGroup.add(emblem);

  // Medan BK License Plates (Front & Rear)
  const plateTex = makePlateTexture(customPlate || spec.plate);
  const plateMat = new THREE.MeshBasicMaterial({ map: plateTex });
  const plateFront = new THREE.Mesh(new THREE.PlaneGeometry(0.46, 0.15), plateMat);
  plateFront.position.set(0, spec.wheelRadius + 0.06, L * 0.585);
  bodyGroup.add(plateFront);

  const plateRear = new THREE.Mesh(new THREE.PlaneGeometry(0.46, 0.15), plateMat);
  plateRear.rotation.y = Math.PI;
  plateRear.position.set(0, spec.wheelRadius + 0.06, -L * 0.585);
  bodyGroup.add(plateRear);

  // Cockpit interior + rotating steering wheel (visible in Cockpit Camera)
  if (spec.playable) {
    const dash = new THREE.Mesh(new THREE.BoxGeometry(W * 0.82, 0.28, 0.42), trimMat);
    dash.position.set(0, spec.wheelRadius + baseH + 0.08, L * 0.18);
    bodyGroup.add(dash);

    steeringWheel = new THREE.Group();
    // Right-hand drive (Indonesia / Medan!)
    steeringWheel.position.set(W * 0.22, spec.wheelRadius + baseH + 0.2, L * 0.04);
    steeringWheel.rotation.x = -0.35;
    const swRing = new THREE.Mesh(new THREE.TorusGeometry(0.16, 0.022, 8, 16), trimMat);
    const swSpoke = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.03, 0.03), rimMat);
    steeringWheel.add(swRing, swSpoke);
    bodyGroup.add(steeringWheel);
  }

  // 4 Wheels
  const tireGeo = new THREE.CylinderGeometry(spec.wheelRadius, spec.wheelRadius, 0.24, 16);
  tireGeo.rotateZ(Math.PI / 2);
  const rimGeo = new THREE.CylinderGeometry(spec.wheelRadius * 0.62, spec.wheelRadius * 0.62, 0.255, 10);
  rimGeo.rotateZ(Math.PI / 2);

  const wx = W * 0.49;
  const wzFront = spec.wheelBase * 0.5;
  const wzRear = -spec.wheelBase * 0.5;

  for (const [x, z, isFront] of [
    [-wx, wzFront, true],
    [wx, wzFront, true],
    [-wx, wzRear, false],
    [wx, wzRear, false],
  ] as [number, number, boolean][]) {
    const wg = new THREE.Group();
    wg.position.set(x, spec.wheelRadius, z);
    const tire = new THREE.Mesh(tireGeo, tireMat);
    tire.castShadow = true;
    const rim = new THREE.Mesh(rimGeo, rimMat);
    tire.add(rim);
    wg.add(tire);
    root.add(wg);
    allWheelMeshes.push(tire);
    if (isFront) frontWheels.push(wg);
  }

  return { root, bodyGroup, bodyMaterial: bodyMat, frontWheels, allWheelMeshes, brakeLights, steeringWheel };
}
