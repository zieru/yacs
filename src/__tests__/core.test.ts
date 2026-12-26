import { describe, expect, it } from 'vitest';
import {
  findNearestSPBU,
  getChunkKey,
  getSurfacePhysicsParams,
  latLonToLocalMeters,
  lookupSurfaceAt,
} from '../world/mapMath';
import { createDefaultSave, parseSaveJson, serializeSave } from '../save/SaveManager';
import { VEHICLE_SPECS } from '../vehicles/vehicleSpecs';
import type { MedanMapData } from '../types/game';

const MOCK_MAP: MedanMapData = {
  meta: {
    city: 'Medan',
    centerName: 'Lapangan Merdeka Medan',
    centerLat: 3.5914,
    centerLon: 98.6776,
    radiusMeters: 2000,
    chunkSizeMeters: 500,
    source: 'medan_accurate_fallback',
    generatedAt: '2026-12-26T00:00:00Z',
  },
  roads: [
    {
      id: 'r1',
      name: 'Jl. Balai Kota',
      highway: 'primary',
      surface: 'asphalt',
      width: 14,
      lanes: 4,
      oneway: true,
      points: [[-115, 160], [-115, -160]],
    },
    {
      id: 'r2',
      name: 'Jl. Pulau Pinang',
      highway: 'primary',
      surface: 'concrete',
      width: 14,
      lanes: 4,
      oneway: true,
      points: [[-115, -160], [125, -160]],
    },
    {
      id: 'r3',
      name: 'Gang Buntu Kesawan',
      highway: 'residential',
      surface: 'gravel',
      width: 5,
      lanes: 1,
      oneway: false,
      points: [[-200, 400], [-300, 400]],
    },
  ],
  buildings: [],
  parks: [{ id: 'p1', name: 'Lapangan Merdeka Medan', x: 5, z: 0, w: 205, d: 290 }],
  spbus: [{ id: 's1', name: 'SPBU Jl. Putri Hijau', x: -148, z: -420, rotY: 0 }],
  landmarks: [],
  trafficLights: [],
  trees: [],
};

describe('Medan map math & surface lookup', () => {
  it('maps Lapangan Merdeka center lat/lon to local (0, 0)', () => {
    const p = latLonToLocalMeters(3.5914, 98.6776);
    expect(Math.abs(p.x)).toBeLessThan(0.01);
    expect(Math.abs(p.z)).toBeLessThan(0.01);
  });

  it('computes 500m chunk keys cleanly', () => {
    expect(getChunkKey(0, 0, 500)).toBe('0,0');
    expect(getChunkKey(-115, 75, 500)).toBe('-1,0');
    expect(getChunkKey(600, -520, 500)).toBe('1,-2');
  });

  it('detects asphalt, concrete, and gravel surfaces accurately', () => {
    expect(lookupSurfaceAt(MOCK_MAP, -115, 0).surface).toBe('asphalt');
    expect(lookupSurfaceAt(MOCK_MAP, -115, 0).streetName).toBe('Jl. Balai Kota');
    expect(lookupSurfaceAt(MOCK_MAP, 0, -160).surface).toBe('concrete');
    expect(lookupSurfaceAt(MOCK_MAP, -250, 400).surface).toBe('gravel');
  });

  it('finds nearest SPBU within refueling range', () => {
    expect(findNearestSPBU(MOCK_MAP, -145, -418, 20)?.name).toBe('SPBU Jl. Putri Hijau');
    expect(findNearestSPBU(MOCK_MAP, 0, 0, 20)).toBeNull();
  });

  it('orders surface grip realistically (asphalt > concrete > gravel)', () => {
    const a = getSurfacePhysicsParams('asphalt');
    const c = getSurfacePhysicsParams('concrete');
    const g = getSurfacePhysicsParams('gravel');
    expect(a.grip).toBeGreaterThan(c.grip);
    expect(c.grip).toBeGreaterThan(g.grip);
    expect(g.bumpAmplitude).toBeGreaterThan(c.bumpAmplitude);
  });
});

describe('SaveManager serialization', () => {
  it('round-trips SaveDataV1 cleanly', () => {
    const save = createDefaultSave();
    save.player.carId = 'marchi';
    save.player.odometerKm = 12.4;
    save.player.fuelPct = 45.5;
    save.discoveredStreets.push('Jl. Ahmad Yani (Kesawan)');

    const raw = serializeSave(save);
    const parsed = parseSaveJson(raw);
    expect(parsed).not.toBeNull();
    expect(parsed?.player.carId).toBe('marchi');
    expect(parsed?.player.odometerKm).toBe(12.4);
    expect(parsed?.discoveredStreets).toContain('Jl. Ahmad Yani (Kesawan)');
  });

  it('returns null for corrupt save JSON', () => {
    expect(parseSaveJson('{bad json')).toBeNull();
    expect(parseSaveJson(JSON.stringify({ version: 99 }))).toBeNull();
  });
});

describe('Vehicle roster (static GLB models & playable constraints)', () => {
  it('only allows Hondo Briyo and Nisano Marchi to be playable', () => {
    const playable = Object.values(VEHICLE_SPECS)
      .filter((v) => v.playable)
      .map((v) => v.id)
      .sort();
    expect(playable).toEqual(['briyo', 'marchi']);
  });

  it('defines static GLB model URLs and rotation fixes for Briyo, Marchi, and Avanzo', () => {
    expect(VEHICLE_SPECS.briyo.modelUrl).toBe('models/briyo.glb');
    expect(VEHICLE_SPECS.marchi.modelUrl).toBe('models/marchi.glb');
    expect(VEHICLE_SPECS.avanzo.modelUrl).toBe('models/avanzo.glb');
    expect(VEHICLE_SPECS.avanzo.modelRotY).toBe(Math.PI);
  });

  it('includes NPC cars (Avanzo) and motorbikes (Bitto, Enmek) with no boxy fortunir', () => {
    expect(VEHICLE_SPECS.avanzo.playable).toBe(false);
    expect('fortunir' in VEHICLE_SPECS).toBe(false);
    expect(VEHICLE_SPECS.bitto.category).toBe('motorbike');
    expect(VEHICLE_SPECS.enmek.category).toBe('motorbike');
  });
});
