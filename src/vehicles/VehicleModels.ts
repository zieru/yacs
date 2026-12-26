import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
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

function computeSafeBounds(obj: THREE.Object3D): THREE.Box3 {
  obj.updateMatrixWorld(true);
  const box = new THREE.Box3();
  const temp = new THREE.Box3();
  obj.traverse((child) => {
    if ((child as THREE.Mesh).isMesh) {
      const mesh = child as THREE.Mesh;
      if (mesh.geometry) {
        if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
        if (mesh.geometry.boundingBox) {
          temp.copy(mesh.geometry.boundingBox);
          temp.applyMatrix4(mesh.matrixWorld);
          box.union(temp);
        }
      }
    }
  });
  return box;
}

function normalizeGlbScene(raw: THREE.Group, targetLength: number, modelRotY = 0): THREE.Group {
  const wrapper = new THREE.Group();
  // SkeletonUtils.clone preserves SkinnedMesh skeletons (fixes Nissan March missing body!)
  const model = SkeletonUtils.clone(raw) as THREE.Group;

  model.traverse((obj) => {
    if ((obj as THREE.Mesh).isMesh) {
      const mesh = obj as THREE.Mesh;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      // Never frustum-cull SkinnedMesh whose bind-pose bounds can be misleading
      mesh.frustumCulled = false;

      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      mats.forEach((m) => {
        if (m && 'envMapIntensity' in m) {
          (m as THREE.MeshStandardMaterial).envMapIntensity = 1.25;
        }
      });
    }
  });

  // Measure and align longest axis along +Z first
  const box0 = computeSafeBounds(model);
  const size0 = new THREE.Vector3();
  box0.getSize(size0);
  if (size0.x > size0.z * 1.15) {
    model.rotation.y += Math.PI / 2;
  }

  // Apply explicit front/back orientation fix per model (e.g. Avanza = Math.PI)
  if (modelRotY !== 0) {
    model.rotation.y += modelRotY;
  }

  // Uniform scale to match real-world car length in meters
  const box1 = computeSafeBounds(model);
  const size1 = new THREE.Vector3();
  box1.getSize(size1);
  const currentLength = Math.max(size1.z, 0.001);
  const scale = targetLength / currentLength;
  model.scale.setScalar(scale);

  // Center X/Z and sit tires flush on the road (y = 0)
  const box2 = computeSafeBounds(model);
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
  const entries = (Object.values(VEHICLE_SPECS) as (typeof VEHICLE_SPECS)[VehicleTypeId][]).filter(
    (s) => Boolean(s.modelUrl)
  );

  preloadPromise = Promise.all(
    entries.map(async (spec) => {
      const url = `${baseUrl}${spec.modelUrl}`;
      try {
        const gltf = await loader.loadAsync(url);
        const normalized = normalizeGlbScene(gltf.scene, spec.length, spec.modelRotY || 0);
        modelCache.set(spec.id, normalized);
      } catch (err) {
        console.warn(`[VehicleModels] Failed to load ${url}:`, err);
      }
    })
  ).then(() => undefined);

  return preloadPromise;
}

export function createVehicleRig(
  typeId: VehicleTypeId,
  customColor?: string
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
  const trimMat = new THREE.MeshStandardMaterial({ color: '#1b1d20', roughness: 0.72 });
  const tireMat = new THREE.MeshStandardMaterial({ color: '#16171a', roughness: 0.92 });
  const chromeMat = new THREE.MeshStandardMaterial({ color: '#d8dde2', metalness: 0.85, roughness: 0.2 });
  const headMat = new THREE.MeshBasicMaterial({ color: '#fff7d6' });
  const brakeLights = new THREE.MeshBasicMaterial({ color: '#5c1414' });

  const frontWheels: THREE.Group[] = [];
  const allWheelMeshes: THREE.Mesh[] = [];
  let steeringWheel: THREE.Group | null = null;

  // ===== Real Static GLB Cars (Brio, Nissan March, Toyota Avanza) =====
  const cachedGlb = modelCache.get(typeId);
  if (cachedGlb) {
    // Use SkeletonUtils.clone so SkinnedMesh (marchi.glb) keeps its skeleton intact
    const glbClone = SkeletonUtils.clone(cachedGlb) as THREE.Group;
    glbClone.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        (obj as THREE.Mesh).frustumCulled = false;
      }
    });
    bodyGroup.add(glbClone);

    // Optional RHD cockpit steering wheel (only visible from cockpit camera)
    if (spec.playable) {
      steeringWheel = new THREE.Group();
      steeringWheel.position.set(spec.width * 0.2, spec.height * 0.62, spec.length * 0.06);
      steeringWheel.rotation.x = -0.35;
      const swRing = new THREE.Mesh(new THREE.TorusGeometry(0.14, 0.02, 8, 16), trimMat);
      const swSpoke = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.025, 0.025), chromeMat);
      steeringWheel.add(swRing, swSpoke);
      steeringWheel.visible = false; // Show only inside cockpit camera
      bodyGroup.add(steeringWheel);
    }

    // No overlaid fake red boxes or fake plates so real GLB lights & plates stay clean!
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

  // ===== Sleek NPC Motorbikes (Hondo Bitto / Yamaho Enmek) =====
  const deck = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.16, 1.25), trimMat);
  deck.position.set(0, 0.36, -0.04);
  bodyGroup.add(deck);

  const frontShield = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.66, 0.32), bodyMat);
  frontShield.position.set(0, 0.68, 0.5);
  frontShield.rotation.x = -0.22;
  frontShield.castShadow = true;
  bodyGroup.add(frontShield);

  const tailBody = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.28, 0.72), bodyMat);
  tailBody.position.set(0, 0.6, -0.34);
  tailBody.rotation.x = 0.08;
  tailBody.castShadow = true;
  bodyGroup.add(tailBody);

  const seat = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.14, 0.66), trimMat);
  seat.position.set(0, 0.76, -0.24);
  bodyGroup.add(seat);

  const handlebar = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.66, 8), trimMat);
  handlebar.rotation.z = Math.PI / 2;
  handlebar.position.set(0, 1.02, 0.42);
  bodyGroup.add(handlebar);

  const exhaust = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.055, 0.55, 8), chromeMat);
  exhaust.rotation.x = Math.PI / 2 - 0.12;
  exhaust.position.set(0.22, 0.32, -0.45);
  bodyGroup.add(exhaust);

  const head = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.11, 0.06), headMat);
  head.position.set(0, 0.84, 0.68);
  bodyGroup.add(head);

  const tail = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.08, 0.06), brakeLights);
  tail.position.set(0, 0.66, -0.71);
  bodyGroup.add(tail);

  // Rider wearing jacket + helmet
  const jacketColors = ['#1e3a5f', '#2f3542', '#3d405b', '#4a5568', '#5c2c2c'];
  const torso = new THREE.Mesh(
    new THREE.CapsuleGeometry(0.16, 0.42, 4, 8),
    new THREE.MeshStandardMaterial({
      color: jacketColors[Math.floor(Math.random() * jacketColors.length)],
      roughness: 0.85,
    })
  );
  torso.position.set(0, 1.2, -0.14);
  torso.rotation.x = 0.2;
  torso.castShadow = true;
  bodyGroup.add(torso);

  const helmetColors = ['#f1f5f9', '#1e293b', '#dc2626', '#facc15'];
  const helmet = new THREE.Mesh(
    new THREE.SphereGeometry(0.14, 10, 10),
    new THREE.MeshStandardMaterial({
      color: helmetColors[Math.floor(Math.random() * helmetColors.length)],
      roughness: 0.22,
      metalness: 0.15,
    })
  );
  helmet.position.set(0, 1.58, -0.05);
  helmet.castShadow = true;
  bodyGroup.add(helmet);

  const wGeo = new THREE.CylinderGeometry(spec.wheelRadius, spec.wheelRadius, 0.12, 12);
  wGeo.rotateZ(Math.PI / 2);
  const rimGeo = new THREE.CylinderGeometry(spec.wheelRadius * 0.55, spec.wheelRadius * 0.55, 0.13, 8);
  rimGeo.rotateZ(Math.PI / 2);
  for (const wz of [0.58, -0.56]) {
    const wg = new THREE.Group();
    wg.position.set(0, spec.wheelRadius, wz);
    const wm = new THREE.Mesh(wGeo, tireMat);
    const rm = new THREE.Mesh(rimGeo, chromeMat);
    wm.add(rm);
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
