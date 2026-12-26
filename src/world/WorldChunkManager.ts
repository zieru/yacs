import * as THREE from 'three';
import type { MedanMapData, SPBULocation, SurfaceType } from '../types/game';
import { createRoadMaterialSet, type RoadMaterialSet } from './ProceduralTextures';
import { findNearestSPBU, lookupSurfaceAt } from './mapMath';

function createDirectionalArrowTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, 128, 128);
  ctx.fillStyle = 'rgba(248, 250, 252, 0.85)';
  ctx.beginPath();
  ctx.moveTo(64, 14);
  ctx.lineTo(106, 62);
  ctx.lineTo(80, 62);
  ctx.lineTo(80, 114);
  ctx.lineTo(48, 114);
  ctx.lineTo(48, 62);
  ctx.lineTo(22, 62);
  ctx.closePath();
  ctx.fill();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export class WorldChunkManager {
  public readonly group = new THREE.Group();
  public readonly materials: RoadMaterialSet;
  public readonly mapData: MedanMapData;
  private trafficLightBulbs: { red: THREE.Mesh; green: THREE.Mesh }[] = [];
  private lightTimer = 0;
  public currentTrafficLightState: 'red' | 'green' = 'green';

  constructor(mapData: MedanMapData) {
    this.mapData = mapData;
    this.materials = createRoadMaterialSet();
    this.buildWorld();
  }

  private buildWorld(): void {
    // 1. Textured urban tropical ground plane (2.4 km radius)
    const groundGeo = new THREE.CircleGeometry(2400, 64);
    const groundMesh = new THREE.Mesh(groundGeo, this.materials.ground);
    groundMesh.rotation.x = -Math.PI / 2;
    groundMesh.position.y = -0.05;
    groundMesh.receiveShadow = true;
    this.group.add(groundMesh);

    // 2. Parks (Lapangan Merdeka + real OSM parks)
    for (const park of this.mapData.parks) {
      const geo = new THREE.BoxGeometry(park.w, 0.14, park.d);
      const mesh = new THREE.Mesh(geo, this.materials.grass);
      mesh.position.set(park.x, 0.02, park.z);
      mesh.receiveShadow = true;
      this.group.add(mesh);

      if (park.id === 'park-merdeka' || park.name.toLowerCase().includes('lapangan merdeka')) {
        const curbMat = new THREE.MeshStandardMaterial({ color: '#c4bfb2', roughness: 0.9 });
        const border = new THREE.Mesh(new THREE.BoxGeometry(park.w + 8, 0.12, park.d + 8), curbMat);
        border.position.set(park.x, -0.01, park.z);
        border.receiveShadow = true;
        this.group.add(border);

        const pedestal = new THREE.Mesh(
          new THREE.CylinderGeometry(3.2, 4.4, 2.2, 16),
          new THREE.MeshStandardMaterial({ color: '#e8e0cf', roughness: 0.7 })
        );
        pedestal.position.set(park.x, 1.1, park.z);
        pedestal.castShadow = true;
        this.group.add(pedestal);

        const obelisk = new THREE.Mesh(
          new THREE.CylinderGeometry(0.45, 1.15, 9.5, 4),
          new THREE.MeshStandardMaterial({ color: '#d9d0be', roughness: 0.65 })
        );
        obelisk.position.set(park.x, 6.8, park.z);
        obelisk.castShadow = true;
        this.group.add(obelisk);
      }
    }

    // 3. Roads (Aspal, Beton, Kerikil) + smooth junction caps + inset kanstin + directional arrows
    const roadElev: Record<SurfaceType, number> = {
      asphalt: 0.04,
      concrete: 0.044,
      gravel: 0.025,
    };

    const arrowMat = new THREE.MeshBasicMaterial({
      map: createDirectionalArrowTexture(),
      transparent: true,
      depthWrite: false,
    });
    const arrowGeo = new THREE.PlaneGeometry(2.6, 4.2);

    const junctionDone = new Set<string>();

    for (const road of this.mapData.roads) {
      const mat = this.materials[road.surface];
      const y = roadElev[road.surface];

      for (let i = 0; i < road.points.length - 1; i++) {
        const [x1, z1] = road.points[i];
        const [x2, z2] = road.points[i + 1];
        const dx = x2 - x1;
        const dz = z2 - z1;
        const len = Math.hypot(dx, dz);
        if (len < 0.8) continue;

        const geo = new THREE.PlaneGeometry(road.width, len);
        const uv = geo.attributes.uv;
        const repY = Math.max(1, len / 18);
        for (let k = 0; k < uv.count; k++) {
          uv.setY(k, uv.getY(k) * repY);
        }

        const mesh = new THREE.Mesh(geo, mat);
        mesh.rotation.x = -Math.PI / 2;
        mesh.rotation.z = -Math.atan2(dx, dz);
        mesh.position.set((x1 + x2) * 0.5, y, (z1 + z2) * 0.5);
        mesh.receiveShadow = true;
        this.group.add(mesh);

        // Smooth circular junction caps at road vertices so turns never leave triangular gaps
        for (const [vx, vz] of [[x1, z1], [x2, z2]]) {
          const jk = `${Math.round(vx * 2)},${Math.round(vz * 2)},${road.surface}`;
          if (!junctionDone.has(jk)) {
            junctionDone.add(jk);
            const cap = new THREE.Mesh(new THREE.CircleGeometry(road.width * 0.52, 12), mat);
            cap.rotation.x = -Math.PI / 2;
            cap.position.set(vx, y - 0.002, vz);
            cap.receiveShadow = true;
            this.group.add(cap);
          }
        }

        // Inset Indonesian black-white kanstin curbs so they NEVER cut across intersections!
        const curbInset = road.width * 0.65;
        if (
          road.surface !== 'gravel' &&
          road.highway !== 'service' &&
          road.highway !== 'track' &&
          len > curbInset * 2 + 4
        ) {
          const sideLen = len - curbInset * 2;
          const swGeo = new THREE.BoxGeometry(1.15, 0.2, sideLen);
          const nx = -dz / len;
          const nz = dx / len;
          const angle = Math.atan2(dx, dz);
          for (const side of [-1, 1]) {
            const sw = new THREE.Mesh(swGeo, this.materials.kanstin);
            sw.position.set(
              (x1 + x2) * 0.5 + nx * side * (road.width * 0.5 + 0.58),
              0.09,
              (z1 + z2) * 0.5 + nz * side * (road.width * 0.5 + 0.58)
            );
            sw.rotation.y = angle;
            sw.receiveShadow = true;
            this.group.add(sw);
          }
        }

        // Painted directional arrow markings on one-way roads & major arterials
        if (road.oneway && len >= 28 && road.surface !== 'gravel') {
          const steps = Math.max(1, Math.floor(len / 48));
          const yaw = Math.atan2(dx, dz);
          for (let s = 1; s <= steps; s++) {
            const t = s / (steps + 1);
            const arrow = new THREE.Mesh(arrowGeo, arrowMat);
            arrow.rotation.x = -Math.PI / 2;
            arrow.rotation.z = -yaw + Math.PI;
            arrow.position.set(x1 + dx * t, y + 0.015, z1 + dz * t);
            this.group.add(arrow);
          }
        }
      }
    }

    // 4. Stasiun Medan Railway Tracks
    this.buildRailways();

    // 5. Medan Buildings with Roof Caps + Colorful Ruko Canopies (InstancedMesh)
    this.buildInstancedBuildings();

    // 6. Multi-cluster Tropical Trembesi Trees (NO lollipop balls!)
    this.buildInstancedTrees();

    // 7. Instanced PJU Streetlights along major protocol roads
    this.buildStreetlights();

    // 8. Zebra Crossings at Traffic Light Intersections
    this.buildZebraCrossings();

    // 9. SPBU Fuel Stations
    for (const spbu of this.mapData.spbus) {
      this.group.add(this.createSPBUMesh(spbu));
    }

    // 10. Traffic Lights
    this.buildTrafficLights();
  }

  private buildRailways(): void {
    const rails = this.mapData.railways || [];
    if (rails.length === 0) return;
    const ballastMat = new THREE.MeshStandardMaterial({ color: '#6b655c', roughness: 0.98 });
    const steelMat = new THREE.MeshStandardMaterial({ color: '#9ca3af', metalness: 0.8, roughness: 0.35 });

    for (const rl of rails) {
      for (let i = 0; i < rl.points.length - 1; i++) {
        const [x1, z1] = rl.points[i];
        const [x2, z2] = rl.points[i + 1];
        const dx = x2 - x1;
        const dz = z2 - z1;
        const len = Math.hypot(dx, dz);
        if (len < 1) continue;
        const angle = Math.atan2(dx, dz);
        const nx = -dz / len;
        const nz = dx / len;
        const mx = (x1 + x2) * 0.5;
        const mz = (z1 + z2) * 0.5;

        const ballast = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.08, len), ballastMat);
        ballast.position.set(mx, 0.02, mz);
        ballast.rotation.y = angle;
        this.group.add(ballast);

        for (const side of [-0.72, 0.72]) {
          const track = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.14, len), steelMat);
          track.position.set(mx + nx * side, 0.09, mz + nz * side);
          track.rotation.y = angle;
          this.group.add(track);
        }
      }
    }
  }

  private buildInstancedBuildings(): void {
    const officeList = this.mapData.buildings.filter((b) => b.kind === 'office');
    const heritageList = this.mapData.buildings.filter(
      (b) => b.kind === 'heritage' || b.kind === 'station' || b.kind === 'landmark'
    );
    const rukoList = this.mapData.buildings.filter((b) => b.kind === 'ruko' || b.kind === 'house');

    const unitBox = new THREE.BoxGeometry(1, 1, 1);
    const roofMat = new THREE.MeshStandardMaterial({ color: '#40454d', roughness: 0.92 });
    const awningMat = new THREE.MeshStandardMaterial({ roughness: 0.65, metalness: 0.1 });
    const awningColors = ['#b91c1c', '#1d4ed8', '#15803d', '#b45309', '#374151', '#0f766e'];
    const dummy = new THREE.Object3D();
    const color = new THREE.Color();

    const makeBatch = (
      list: typeof this.mapData.buildings,
      mat: THREE.MeshStandardMaterial,
      addAwnings = false
    ) => {
      if (list.length === 0) return;
      const inst = new THREE.InstancedMesh(unitBox, mat, list.length);
      inst.castShadow = true;
      inst.receiveShadow = true;

      const roofs = new THREE.InstancedMesh(unitBox, roofMat, list.length);
      roofs.receiveShadow = true;

      const awnings = addAwnings ? new THREE.InstancedMesh(unitBox, awningMat, list.length) : null;

      list.forEach((b, i) => {
        dummy.position.set(b.x, b.h * 0.5, b.z);
        dummy.rotation.set(0, b.rotY, 0);
        dummy.scale.set(b.w, b.h, b.d);
        dummy.updateMatrix();
        inst.setMatrixAt(i, dummy.matrix);
        color.set(b.color);
        inst.setColorAt(i, color);

        // Dark parapet roof cap
        dummy.position.set(b.x, b.h + 0.35, b.z);
        dummy.scale.set(b.w + 0.6, 0.7, b.d + 0.6);
        dummy.updateMatrix();
        roofs.setMatrixAt(i, dummy.matrix);

        // Colorful Medan ruko shopfront canopy
        if (awnings) {
          dummy.position.set(b.x, 3.3, b.z);
          dummy.scale.set(b.w + 1.4, 0.28, b.d + 1.4);
          dummy.updateMatrix();
          awnings.setMatrixAt(i, dummy.matrix);
          color.set(awningColors[i % awningColors.length]);
          awnings.setColorAt(i, color);
        }
      });

      inst.instanceMatrix.needsUpdate = true;
      if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
      roofs.instanceMatrix.needsUpdate = true;
      this.group.add(inst, roofs);
      if (awnings) {
        awnings.instanceMatrix.needsUpdate = true;
        if (awnings.instanceColor) awnings.instanceColor.needsUpdate = true;
        this.group.add(awnings);
      }
    };

    makeBatch(officeList, this.materials.buildingOffice, false);
    makeBatch(heritageList, this.materials.buildingHeritage, false);
    makeBatch(rukoList, this.materials.buildingRuko, true);
  }

  private buildInstancedTrees(): void {
    const count = this.mapData.trees.length;
    if (count === 0) return;

    // Multi-cluster leafy Trembesi trees (3 overlapping canopies per tree!)
    const trunkGeo = new THREE.CylinderGeometry(0.26, 0.48, 4.8, 7);
    const trunkMat = new THREE.MeshStandardMaterial({ color: '#523e2b', roughness: 0.96 });
    const crownGeo = new THREE.DodecahedronGeometry(2.6, 1);
    const crownMat = new THREE.MeshStandardMaterial({ color: '#336b27', roughness: 0.9 });

    const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, count);
    const crowns = new THREE.InstancedMesh(crownGeo, crownMat, count * 3);
    trunks.castShadow = true;
    crowns.castShadow = true;
    crowns.receiveShadow = true;

    const dummy = new THREE.Object3D();
    const color = new THREE.Color();
    const offsets: [number, number, number, number, number][] = [
      [0, 5.8, 0, 1.45, 0.65],
      [1.7, 5.1, 0.9, 1.05, 0.58],
      [-1.6, 5.0, -0.8, 1.1, 0.6],
    ];

    this.mapData.trees.forEach((t, i) => {
      dummy.position.set(t.x, 2.4 * t.scale, t.z);
      dummy.rotation.set(0, i * 1.1, 0);
      dummy.scale.set(t.scale, t.scale, t.scale);
      dummy.updateMatrix();
      trunks.setMatrixAt(i, dummy.matrix);

      const angle = i * 1.7;
      const cosA = Math.cos(angle);
      const sinA = Math.sin(angle);
      offsets.forEach(([ox, oy, oz, sx, sy], cIdx) => {
        const rx = ox * cosA - oz * sinA;
        const rz = ox * sinA + oz * cosA;
        dummy.position.set(t.x + rx * t.scale, oy * t.scale, t.z + rz * t.scale);
        dummy.rotation.set(0, angle + cIdx, 0);
        dummy.scale.set(t.scale * sx, t.scale * sy, t.scale * sx);
        dummy.updateMatrix();
        const idx = i * 3 + cIdx;
        crowns.setMatrixAt(idx, dummy.matrix);
        color.setHSL(0.27 + ((i + cIdx) % 7 - 3) * 0.012, 0.44, 0.22 + (cIdx * 0.03) + (i % 4) * 0.015);
        crowns.setColorAt(idx, color);
      });
    });

    trunks.instanceMatrix.needsUpdate = true;
    crowns.instanceMatrix.needsUpdate = true;
    if (crowns.instanceColor) crowns.instanceColor.needsUpdate = true;
    this.group.add(trunks, crowns);
  }

  private createSPBUMesh(spbu: SPBULocation): THREE.Group {
    const g = new THREE.Group();
    g.position.set(spbu.x, 0, spbu.z);
    g.rotation.y = spbu.rotY;

    const pad = new THREE.Mesh(
      new THREE.BoxGeometry(24, 0.12, 16),
      new THREE.MeshStandardMaterial({ color: '#c8c6c0', roughness: 0.9 })
    );
    pad.position.y = 0.06;
    pad.receiveShadow = true;
    g.add(pad);

    const roof = new THREE.Mesh(
      new THREE.BoxGeometry(20, 1.2, 11),
      new THREE.MeshStandardMaterial({ color: '#d92828', roughness: 0.45 })
    );
    roof.position.y = 6.0;
    roof.castShadow = true;
    g.add(roof);

    const trim = new THREE.Mesh(
      new THREE.BoxGeometry(20.2, 0.32, 11.2),
      new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.4 })
    );
    trim.position.y = 5.3;
    g.add(trim);

    const pillarGeo = new THREE.BoxGeometry(0.65, 5.8, 0.65);
    const pillarMat = new THREE.MeshStandardMaterial({ color: '#f0f0f0', roughness: 0.6 });
    const pumpGeo = new THREE.BoxGeometry(0.8, 1.8, 0.6);
    const pumpMat = new THREE.MeshStandardMaterial({ color: '#1b6dc1', roughness: 0.4 });
    for (const px of [-6, 6]) {
      for (const pz of [-3.2, 3.2]) {
        const pillar = new THREE.Mesh(pillarGeo, pillarMat);
        pillar.position.set(px, 2.9, pz);
        pillar.castShadow = true;
        g.add(pillar);
      }
      const pump = new THREE.Mesh(pumpGeo, pumpMat);
      pump.position.set(px * 0.45, 0.9, 0);
      g.add(pump);
    }

    const ring = new THREE.Mesh(
      new THREE.RingGeometry(4.4, 5.0, 32),
      new THREE.MeshBasicMaterial({ color: '#22c55e', side: THREE.DoubleSide, transparent: true, opacity: 0.65 })
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.16;
    g.add(ring);

    return g;
  }

  private buildStreetlights(): void {
    const positions: { x: number; z: number; rotY: number }[] = [];
    for (const road of this.mapData.roads) {
      if (road.highway !== 'primary' && road.highway !== 'trunk') continue;
      for (let i = 0; i < road.points.length - 1; i++) {
        const [x1, z1] = road.points[i];
        const [x2, z2] = road.points[i + 1];
        const dx = x2 - x1;
        const dz = z2 - z1;
        const len = Math.hypot(dx, dz);
        if (len < 45) continue;
        const nx = -dz / len;
        const nz = dx / len;
        const steps = Math.floor(len / 55);
        for (let s = 1; s < steps; s++) {
          const t = s / steps;
          const side = s % 2 === 0 ? 1 : -1;
          const px = x1 + dx * t + nx * side * (road.width * 0.5 + 1.5);
          const pz = z1 + dz * t + nz * side * (road.width * 0.5 + 1.5);
          positions.push({ x: px, z: pz, rotY: Math.atan2(dx, dz) + (side > 0 ? Math.PI / 2 : -Math.PI / 2) });
        }
      }
    }
    if (positions.length === 0) return;

    const poleGeo = new THREE.CylinderGeometry(0.11, 0.15, 7.6, 6);
    const poleMat = new THREE.MeshStandardMaterial({ color: '#39414a', metalness: 0.65, roughness: 0.45 });
    const headGeo = new THREE.BoxGeometry(1.1, 0.18, 0.42);
    const headMat = new THREE.MeshBasicMaterial({ color: '#fff3c4' });

    const poles = new THREE.InstancedMesh(poleGeo, poleMat, positions.length);
    const heads = new THREE.InstancedMesh(headGeo, headMat, positions.length);
    const dummy = new THREE.Object3D();

    positions.forEach((p, i) => {
      dummy.position.set(p.x, 3.8, p.z);
      dummy.rotation.set(0, p.rotY, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      poles.setMatrixAt(i, dummy.matrix);

      dummy.position.set(p.x + Math.sin(p.rotY) * -0.55, 7.55, p.z + Math.cos(p.rotY) * -0.55);
      dummy.updateMatrix();
      heads.setMatrixAt(i, dummy.matrix);
    });
    poles.instanceMatrix.needsUpdate = true;
    heads.instanceMatrix.needsUpdate = true;
    this.group.add(poles, heads);
  }

  private buildZebraCrossings(): void {
    const stripeMat = new THREE.MeshBasicMaterial({ color: '#f1f5f9' });
    const stripeGeo = new THREE.PlaneGeometry(0.7, 3.2);
    for (const tl of this.mapData.trafficLights) {
      for (const offset of [-9, 9]) {
        for (let k = -4; k <= 4; k++) {
          const s = new THREE.Mesh(stripeGeo, stripeMat);
          s.rotation.x = -Math.PI / 2;
          s.position.set(tl.x + k * 1.25, 0.06, tl.z + offset);
          this.group.add(s);
        }
      }
    }
  }

  private buildTrafficLights(): void {
    const poleMat = new THREE.MeshStandardMaterial({ color: '#2b2d30', metalness: 0.6, roughness: 0.5 });
    const boxMat = new THREE.MeshStandardMaterial({ color: '#1a1c1e', roughness: 0.6 });

    for (const tl of this.mapData.trafficLights) {
      const g = new THREE.Group();
      g.position.set(tl.x + 8.5, 0, tl.z + 8.5);

      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.18, 6.2, 6), poleMat);
      pole.position.y = 3.1;
      g.add(pole);

      const arm = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.18, 0.18), poleMat);
      arm.position.set(-1.6, 6.0, 0);
      g.add(arm);

      const housing = new THREE.Mesh(new THREE.BoxGeometry(0.65, 1.5, 0.55), boxMat);
      housing.position.set(-2.8, 5.4, 0);
      g.add(housing);

      const red = new THREE.Mesh(
        new THREE.SphereGeometry(0.19, 8, 8),
        new THREE.MeshBasicMaterial({ color: '#ff2b2b' })
      );
      red.position.set(-2.8, 5.8, 0.25);

      const green = new THREE.Mesh(
        new THREE.SphereGeometry(0.19, 8, 8),
        new THREE.MeshBasicMaterial({ color: '#22e55f' })
      );
      green.position.set(-2.8, 5.0, 0.25);

      g.add(red, green);
      this.trafficLightBulbs.push({ red, green });
      this.group.add(g);
    }
  }

  public update(dt: number, wetAmount: number): void {
    this.lightTimer += dt;
    const cycle = this.lightTimer % 24;
    this.currentTrafficLightState = cycle < 14 ? 'green' : 'red';
    for (const b of this.trafficLightBulbs) {
      (b.red.material as THREE.MeshBasicMaterial).color.set(
        this.currentTrafficLightState === 'red' ? '#ff2b2b' : '#3a1414'
      );
      (b.green.material as THREE.MeshBasicMaterial).color.set(
        this.currentTrafficLightState === 'green' ? '#22e55f' : '#12381c'
      );
    }

    this.materials.asphalt.roughness = THREE.MathUtils.lerp(0.84, 0.22, wetAmount);
    this.materials.asphalt.metalness = THREE.MathUtils.lerp(0.06, 0.25, wetAmount);
    this.materials.concrete.roughness = THREE.MathUtils.lerp(0.9, 0.34, wetAmount);
    this.materials.gravel.roughness = THREE.MathUtils.lerp(0.98, 0.62, wetAmount);
  }

  public getSurfaceAt(x: number, z: number) {
    return lookupSurfaceAt(this.mapData, x, z);
  }

  public getNearestSPBU(x: number, z: number, maxDist = 24) {
    return findNearestSPBU(this.mapData, x, z, maxDist);
  }
}
