import type { MedanMapData, SPBULocation, SurfaceType } from '../types/game';

export interface SurfaceLookupResult {
  surface: SurfaceType;
  streetName: string;
  roadWidth: number;
  distanceFromCenter: number;
}

export function getChunkKey(x: number, z: number, chunkSize = 500): string {
  const cx = Math.floor(x / chunkSize);
  const cz = Math.floor(z / chunkSize);
  return `${cx},${cz}`;
}

export function latLonToLocalMeters(
  lat: number,
  lon: number,
  centerLat = 3.5914,
  centerLon = 98.6776
): { x: number; z: number } {
  const mPerDegLat = 111132.92;
  const mPerDegLon = 111412.84 * Math.cos((centerLat * Math.PI) / 180);
  return {
    x: (lon - centerLon) * mPerDegLon,
    z: -(lat - centerLat) * mPerDegLat,
  };
}

export function pointToSegmentDistance(
  px: number,
  pz: number,
  x1: number,
  z1: number,
  x2: number,
  z2: number
): number {
  const dx = x2 - x1;
  const dz = z2 - z1;
  const len2 = dx * dx + dz * dz;
  if (len2 === 0) return Math.hypot(px - x1, pz - z1);
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (pz - z1) * dz) / len2));
  return Math.hypot(px - (x1 + t * dx), pz - (z1 + t * dz));
}

export function lookupSurfaceAt(mapData: MedanMapData, x: number, z: number): SurfaceLookupResult {
  let bestDist = Infinity;
  let bestSurface: SurfaceType = 'asphalt';
  let bestName = 'Area Kota Medan';
  let bestWidth = 10;

  for (const r of mapData.roads) {
    for (let i = 0; i < r.points.length - 1; i++) {
      const [x1, z1] = r.points[i];
      const [x2, z2] = r.points[i + 1];
      const d = pointToSegmentDistance(x, z, x1, z1, x2, z2);
      if (d < bestDist) {
        bestDist = d;
        bestWidth = r.width;
        if (d <= r.width * 0.56) {
          bestSurface = r.surface;
          bestName = r.name;
        } else if (d < bestDist + 0.01 && bestDist > r.width * 0.56) {
          bestName = `Bahu ${r.name}`;
          bestSurface = 'gravel';
        }
      }
    }
  }

  // Off-road shoulders default to gravel/dirt unless inside a park
  if (bestDist > bestWidth * 0.62) {
    for (const p of mapData.parks) {
      if (Math.abs(x - p.x) <= p.w * 0.5 && Math.abs(z - p.z) <= p.d * 0.5) {
        return {
          surface: 'gravel',
          streetName: p.name,
          roadWidth: bestWidth,
          distanceFromCenter: bestDist,
        };
      }
    }
    return {
      surface: 'gravel',
      streetName: bestDist < 28 ? bestName : 'Area Non-Jalan Medan',
      roadWidth: bestWidth,
      distanceFromCenter: bestDist,
    };
  }

  return {
    surface: bestSurface,
    streetName: bestName,
    roadWidth: bestWidth,
    distanceFromCenter: bestDist,
  };
}

export function findNearestSPBU(
  mapData: MedanMapData,
  x: number,
  z: number,
  maxDistance = 24
): SPBULocation | null {
  let nearest: SPBULocation | null = null;
  let best = maxDistance;
  for (const s of mapData.spbus) {
    const d = Math.hypot(x - s.x, z - s.z);
    if (d <= best) {
      best = d;
      nearest = s;
    }
  }
  return nearest;
}

export function getSurfacePhysicsParams(surface: SurfaceType): {
  grip: number;
  rollingResistance: number;
  bumpAmplitude: number;
  bumpFrequency: number;
  labelId: string;
} {
  switch (surface) {
    case 'asphalt':
      return {
        grip: 1.0,
        rollingResistance: 0.012,
        bumpAmplitude: 0.008,
        bumpFrequency: 0.25,
        labelId: 'Aspal',
      };
    case 'concrete':
      return {
        grip: 0.96,
        rollingResistance: 0.014,
        bumpAmplitude: 0.028,
        bumpFrequency: 0.55,
        labelId: 'Beton',
      };
    case 'gravel':
      return {
        grip: 0.62,
        rollingResistance: 0.032,
        bumpAmplitude: 0.065,
        bumpFrequency: 1.6,
        labelId: 'Kerikil',
      };
  }
}
