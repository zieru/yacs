import * as THREE from 'three';
import type {
  GraphicsPreset,
  MedanMapData,
  NearbyNPC,
  RoadSegment,
  TrafficDensity,
  VehicleTypeId,
} from '../types/game';
import { createVehicleRig, type VehicleRig } from '../vehicles/VehicleModels';

interface NPCUnit {
  id: number;
  typeId: VehicleTypeId;
  category: 'car' | 'motorbike';
  rig: VehicleRig;
  road: RoadSegment;
  segmentIndex: number;
  t: number; // 0..1 along segment
  dir: 1 | -1;
  laneOffset: number;
  speedMs: number;
  targetSpeedMs: number;
  honkCooldown: number;
  x: number;
  z: number;
  yaw: number;
}

const CAR_COLORS = ['#c9ced4', '#1f2329', '#e9ecef', '#4a5568', '#8d99ae', '#7f1d1d', '#2b4c7e'];
const BIKE_COLORS = ['#d92626', '#1f2937', '#e5e7eb', '#2563eb', '#15803d', '#ca8a04'];

export class TrafficManager {
  public readonly group = new THREE.Group();
  private npcs: NPCUnit[] = [];
  private mapData: MedanMapData;
  private driveableRoads: RoadSegment[];
  private maxNpcs = 32;
  private nextId = 1;

  constructor(mapData: MedanMapData) {
    this.mapData = mapData;
    this.driveableRoads = mapData.roads.filter((r) => r.width >= 6.5 && r.points.length >= 2);
  }

  public configure(preset: GraphicsPreset, density: TrafficDensity): void {
    const base: Record<GraphicsPreset, number> = {
      low: 14,
      medium: 24,
      high: 36,
      ultra: 48,
    };
    this.maxNpcs = Math.round(base[preset] * (density === 'rush_hour' ? 1.45 : 1.0));
    while (this.npcs.length > this.maxNpcs) {
      const removed = this.npcs.pop();
      if (removed) this.group.remove(removed.rig.root);
    }
    this.ensurePopulation(0, 0);
  }

  private pickNpcType(): VehicleTypeId {
    const r = Math.random();
    // Medan realistic traffic mix: ~45% motorbikes, ~26% Avanzo, ~12% Fortunir, ~17% Briyo/Marchi
    if (r < 0.25) return 'bitto';
    if (r < 0.45) return 'enmek';
    if (r < 0.71) return 'avanzo';
    if (r < 0.83) return 'fortunir';
    if (r < 0.92) return 'marchi';
    return 'briyo';
  }

  private spawnNPC(nearX: number, nearZ: number): void {
    const candidates = this.driveableRoads.filter((r) => {
      const [px, pz] = r.points[0];
      return Math.hypot(px - nearX, pz - nearZ) < 900;
    });
    const road =
      candidates.length > 0
        ? candidates[Math.floor(Math.random() * candidates.length)]
        : this.driveableRoads[Math.floor(Math.random() * this.driveableRoads.length)];
    if (!road) return;

    const segIdx = Math.floor(Math.random() * (road.points.length - 1));
    const dir: 1 | -1 = road.oneway ? 1 : Math.random() > 0.5 ? 1 : -1;
    const typeId = this.pickNpcType();
    const isBike = typeId === 'bitto' || typeId === 'enmek';
    const colors = isBike ? BIKE_COLORS : CAR_COLORS;
    const color = colors[Math.floor(Math.random() * colors.length)];
    const plateNum = 1000 + Math.floor(Math.random() * 8999);
    const rig = createVehicleRig(typeId, color, `BK ${plateNum} MD`);

    // Motorbikes hug edges & lane-split; cars stay in lane
    const halfW = road.width * 0.5;
    const laneOffset = isBike
      ? (Math.random() > 0.5 ? 1 : -1) * Math.min(halfW - 0.9, 1.35 + Math.random() * 1.4)
      : dir * Math.min(halfW - 1.6, 2.35);

    const npc: NPCUnit = {
      id: this.nextId++,
      typeId,
      category: isBike ? 'motorbike' : 'car',
      rig,
      road,
      segmentIndex: segIdx,
      t: Math.random(),
      dir,
      laneOffset,
      speedMs: isBike ? 7.5 : 5.8,
      targetSpeedMs: isBike ? 9.5 + Math.random() * 3.5 : 6.8 + Math.random() * 3.8,
      honkCooldown: 0,
      x: 0,
      z: 0,
      yaw: 0,
    };
    this.positionNPC(npc);
    this.npcs.push(npc);
    this.group.add(rig.root);
  }

  private ensurePopulation(playerX: number, playerZ: number): void {
    while (this.npcs.length < this.maxNpcs) {
      this.spawnNPC(playerX, playerZ);
    }
  }

  private positionNPC(npc: NPCUnit): void {
    const [x1, z1] = npc.road.points[npc.segmentIndex];
    const [x2, z2] = npc.road.points[npc.segmentIndex + 1];
    const dx = x2 - x1;
    const dz = z2 - z1;
    const len = Math.hypot(dx, dz) || 1;
    const nx = -dz / len;
    const nz = dx / len;

    const px = x1 + dx * npc.t + nx * npc.laneOffset;
    const pz = z1 + dz * npc.t + nz * npc.laneOffset;
    const yaw = Math.atan2(dx * npc.dir, dz * npc.dir);

    npc.x = px;
    npc.z = pz;
    npc.yaw = yaw;
    npc.rig.root.position.set(px, 0.04, pz);
    npc.rig.root.rotation.y = yaw;
  }

  public update(
    dt: number,
    playerX: number,
    playerZ: number,
    trafficLightState: 'red' | 'green',
    onNpcHonk?: () => void
  ): NearbyNPC[] {
    this.ensurePopulation(playerX, playerZ);
    const nearby: NearbyNPC[] = [];

    for (let i = 0; i < this.npcs.length; i++) {
      const npc = this.npcs[i];
      if (npc.honkCooldown > 0) npc.honkCooldown -= dt;

      let blocked = false;
      const fwdX = Math.sin(npc.yaw);
      const fwdZ = Math.cos(npc.yaw);

      // 1. Check red traffic lights ahead
      if (trafficLightState === 'red') {
        for (const tl of this.mapData.trafficLights) {
          const rx = tl.x - npc.x;
          const rz = tl.z - npc.z;
          const dist = Math.hypot(rx, rz);
          if (dist < 18 && dist > 6) {
            const dot = (rx * fwdX + rz * fwdZ) / dist;
            if (dot > 0.72) {
              blocked = true;
              break;
            }
          }
        }
      }

      // 2. Check player blocking ahead
      if (!blocked) {
        const px = playerX - npc.x;
        const pz = playerZ - npc.z;
        const pDist = Math.hypot(px, pz);
        if (pDist < (npc.category === 'motorbike' ? 5.2 : 8.2)) {
          const dot = (px * fwdX + pz * fwdZ) / (pDist || 1);
          if (dot > 0.65) {
            blocked = true;
            if (npc.honkCooldown <= 0 && pDist < 7.5 && Math.random() < 0.04) {
              npc.honkCooldown = 5 + Math.random() * 6;
              onNpcHonk?.();
            }
          }
        }
      }

      // 3. Check other NPCs ahead (motorbikes lane-split narrower clearance!)
      if (!blocked) {
        const minGap = npc.category === 'motorbike' ? 3.8 : 7.2;
        for (let j = 0; j < this.npcs.length; j++) {
          if (i === j) continue;
          const other = this.npcs[j];
          const ox = other.x - npc.x;
          const oz = other.z - npc.z;
          const oDist = Math.hypot(ox, oz);
          if (oDist < minGap) {
            const dot = (ox * fwdX + oz * fwdZ) / (oDist || 1);
            if (dot > 0.78) {
              // Motorbikes can slip past wide cars
              if (npc.category === 'motorbike' && other.category === 'car' && Math.abs(npc.laneOffset - other.laneOffset) > 1.2) {
                continue;
              }
              blocked = true;
              break;
            }
          }
        }
      }

      const desiredSpeed = blocked ? 0 : npc.targetSpeedMs;
      npc.speedMs += (desiredSpeed - npc.speedMs) * Math.min(1, dt * (blocked ? 5.2 : 2.1));

      // Brake lights glow when slowing/stopped
      npc.rig.brakeLights.color.set(blocked ? '#ff2020' : '#4a1010');

      // Advance along road segment
      const [x1, z1] = npc.road.points[npc.segmentIndex];
      const [x2, z2] = npc.road.points[npc.segmentIndex + 1];
      const segLen = Math.hypot(x2 - x1, z2 - z1) || 1;
      npc.t += ((npc.speedMs * dt) / segLen) * npc.dir;

      if (npc.t >= 1) {
        if (npc.segmentIndex < npc.road.points.length - 2) {
          npc.segmentIndex += 1;
          npc.t = 0;
        } else if (npc.road.oneway) {
          npc.segmentIndex = 0;
          npc.t = 0;
        } else {
          npc.dir = -1;
          npc.t = 1;
        }
      } else if (npc.t <= 0) {
        if (npc.segmentIndex > 0) {
          npc.segmentIndex -= 1;
          npc.t = 1;
        } else if (npc.road.oneway) {
          npc.segmentIndex = 0;
          npc.t = 0;
        } else {
          npc.dir = 1;
          npc.t = 0;
        }
      }

      this.positionNPC(npc);

      // Spin wheels
      const wheelRot = (npc.speedMs * dt) / 0.3;
      for (const wm of npc.rig.allWheelMeshes) {
        wm.rotation.x += wheelRot;
      }

      if (Math.hypot(npc.x - playerX, npc.z - playerZ) < 280) {
        nearby.push({ x: npc.x, z: npc.z, yaw: npc.yaw, category: npc.category });
      }
    }

    return nearby;
  }

  public getCount(): number {
    return this.npcs.length;
  }
}
