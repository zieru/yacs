import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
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
  usesGlb: boolean;
}

const modelCache = new Map<VehicleTypeId, THREE.Group>();
let preloadPromise: Promise<void> | null = null;

function normalizeGlbScene(raw: THREE.Group, targetLength: number): THREE.Group {
  const wrapper = new THREE.Group();
  const model = raw.clone(true);

  model.traverse((obj) => {
    if ((obj as THREE.Mesh).isMesh) {
      const mesh = obj as THREE.Mesh;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      // Ensure glossy PBR reflections look great under Medan sun
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      mats.forEach((m) => {
        if (m && 'envMapIntensity' in m) {
          (m as THREE.MeshStandardMaterial).envMapIntensity = 1.15;
        }
      });
    }
  });

  // Initial measure to orient longest axis along +Z
  const box0 = new THREE.Box3().setFromObject(model);
  const size0 = new THREE.Vector3();
  box0.getSize(size0);
  if (size0.x > size0.z * 1.15) {
    model.rotation.y = Math.PI / 2;
  }

  model.updateMatrixWorld(true);
  const box1 = new THREE.Box3().setFromObject(model);
  const size1 = new THREE.Vector3();
  box1.getSize(size1);
  const currentLength = Math.max(size1.z, 0.001);
  const scale = targetLength / currentLength;
  model.scale.setScalar(scale);

  // Center X/Z and sit wheels flush on road (y = 0)
  model.updateMatrixWorld(true);
  const box2 = new THREE.Box3().setFromObject(model);
  const center2 = new THREE.Vector3();
  box2.getCenter(center2);
  model.position.x -= center2.x;
  model.position.z -= center2.z;
  model.position.y -= box2.min.y;

  wrapper.add(model);
  return wrapper;
}

export async function preloadVehicleModels(): Promise<void> {
  if (preloadPromise) return preloadPromise;

  const loader = new GLTFLoader();
  const baseUrl = import.meta.env.BASE_URL || './';
  const entries = (Object.values(VEHICLE_SPECS) as typeof VEHICLE_SPECS[VehicleTypeId][]).filter(
    (s) => Boolean(s.modelUrl)
  );

  preloadPromise = Promise.all(
    entries.map(async (spec) => {
      const url = `${baseUrl}${spec.modelUrl}`;
      try {
        const gltf = await loader.loadAsync(url);
        const normalized = normalizeGlbScene(gltf.scene, spec.length);
        modelCache.set(spec.id, normalized);
      } catch (err) {
        console.warn(`[VehicleModels] Failed to load ${url}, using procedural fallback:`, err);
      }
    })
  ).then(() => undefined);

  return preloadPromise;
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

  // ===== Use Real Static GLB Model when preloaded (briyo, marchi, avanzo) =====
  const cachedGlb = modelCache.get(typeId);
  if (cachedGlb) {
    const glbClone = cachedGlb.clone(true);
    bodyGroup.add(glbClone);

    // Subtle brake-light glow overlays on rear bumper for braking readability
    const glowGeo = new THREE.BoxGeometry(spec.width * 0.16, 0.08, 0.06);
    for (const sx of [-1, 1]) {
      const glow = new THREE.Mesh(glowGeo, brakeLights);
      glow.position.set(sx * spec.width * 0.33, spec.height * 0.48, -spec.length * 0.49);
      bodyGroup.add(glow);
    }

    // Add Medan BK license plate (rear & front)
    const plateTex = makePlateTexture(customPlate || spec.plate);
    const plateMat = new THREE.MeshBasicMaterial({ map: plateTex });
    const plateRear = new THREE.Mesh(new THREE.PlaneGeometry(0.42, 0.13), plateMat);
    plateRear.rotation.y = Math.PI;
    plateRear.position.set(0, spec.wheelRadius + 0.14, -spec.length * 0.502);
    bodyGroup.add(plateRear);

    // Optional RHD cockpit steering wheel for playable GLB cars
    if (spec.playable) {
      steeringWheel = new THREE.Group();
      steeringWheel.position.set(spec.width * 0.2, spec.height * 0.62, spec.length * 0.06);
      steeringWheel.rotation.x = -0.35;
      const swRing = new THREE.Mesh(new THREE.TorusGeometry(0.14, 0.02, 8, 16), trimMat);
      const swSpoke = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.025, 0.025), rimMat);
      steeringWheel.add(swRing, swSpoke);
      bodyGroup.add(steeringWheel);
    }

    return {
      root,
      bodyGroup,
      bodyMaterial: bodyMat,
      frontWheels,
      allWheelMeshes,
      brakeLights,
      steeringWheel,
      usesGlb: true,
    };
  }

  // ===== Motorbikes (Bitto / Enmek) =====
  if (spec.category === 'motorbike') {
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

    return {
      root,
      bodyGroup,
      bodyMaterial: bodyMat,
      frontWheels,
      allWheelMeshes,
      brakeLights,
      steeringWheel,
      usesGlb: false,
    };
  }

  // ===== Sculpted SUV Fallback (Toyoka Fortunir) =====
  const L = spec.length;
  const W = spec.width;
  const H = spec.height;
  const baseH = 0.62;
  const cabinH = H - baseH - 0.26;
  const cabinLen = L * 0.66;

  const lower = new THREE.Mesh(new THREE.BoxGeometry(W, baseH, L), bodyMat);
  lower.position.set(0, spec.wheelRadius + baseH * 0.5 - 0.02, 0);
  lower.castShadow = true;
  lower.receiveShadow = true;
  bodyGroup.add(lower);

  const cabin = new THREE.Mesh(new THREE.BoxGeometry(W * 0.88, cabinH, cabinLen), bodyMat);
  cabin.position.set(0, spec.wheelRadius + baseH + cabinH * 0.45, -L * 0.08);
  cabin.castShadow = true;
  bodyGroup.add(cabin);

  const winBox = new THREE.Mesh(new THREE.BoxGeometry(W * 0.9, cabinH * 0.7, cabinLen * 0.88), glassMat);
  winBox.position.set(0, spec.wheelRadius + baseH + cabinH * 0.44, -L * 0.08);
  bodyGroup.add(winBox);

  const hlGeo = new THREE.BoxGeometry(W * 0.22, 0.12, 0.08);
  for (const sx of [-1, 1]) {
    const hl = new THREE.Mesh(hlGeo, headMat);
    hl.position.set(sx * W * 0.34, spec.wheelRadius + baseH - 0.12, L * 0.504);
    bodyGroup.add(hl);

    const tl = new THREE.Mesh(hlGeo, brakeLights);
    tl.position.set(sx * W * 0.34, spec.wheelRadius + baseH - 0.1, -L * 0.504);
    bodyGroup.add(tl);
  }

  const plateTex = makePlateTexture(customPlate || spec.plate);
  const plateMat = new THREE.MeshBasicMaterial({ map: plateTex });
  const plateRear = new THREE.Mesh(new THREE.PlaneGeometry(0.46, 0.15), plateMat);
  plateRear.rotation.y = Math.PI;
  plateRear.position.set(0, spec.wheelRadius + 0.12, -L * 0.505);
  bodyGroup.add(plateRear);

  const tireGeo = new THREE.CylinderGeometry(spec.wheelRadius, spec.wheelRadius, 0.26, 16);
  tireGeo.rotateZ(Math.PI / 2);
  const rimGeo = new THREE.CylinderGeometry(spec.wheelRadius * 0.62, spec.wheelRadius * 0.62, 0.275, 10);
  rimGeo.rotateZ(Math.PI / 2);

  for (const [x, z, isFront] of [
    [-W * 0.49, spec.wheelBase * 0.5, true],
    [W * 0.49, spec.wheelBase * 0.5, true],
    [-W * 0.49, -spec.wheelBase * 0.5, false],
    [W * 0.49, -spec.wheelBase * 0.5, false],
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

  return {
    root,
    bodyGroup,
    bodyMaterial: bodyMat,
    frontWheels,
    allWheelMeshes,
    brakeLights,
    steeringWheel,
    usesGlb: false,
  };
}
