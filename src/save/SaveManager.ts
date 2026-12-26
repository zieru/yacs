import type { SaveDataV1 } from '../types/game';

export const SAVE_STORAGE_KEY = 'yacs_medan_save_v1';

export function createDefaultSave(): SaveDataV1 {
  return {
    version: 1,
    savedAt: new Date().toISOString(),
    player: {
      x: -115,
      z: 75,
      yaw: Math.PI,
      carId: 'briyo',
      paintColor: '#f5b800',
      odometerKm: 0,
      fuelPct: 88,
      transmission: 'AT',
    },
    environment: {
      weatherMode: 'hot',
      weatherOverride: 'auto',
      timeOfDayHours: 13.5,
    },
    settings: {
      graphicsPreset: 'high',
      trafficDensity: 'normal',
      cameraMode: 'chase',
      soundEnabled: true,
    },
    discoveredStreets: ['Jl. Balai Kota'],
    discoveredLandmarks: ['Lapangan Merdeka (Titik Nol)'],
  };
}

export function serializeSave(data: SaveDataV1): string {
  return JSON.stringify({ ...data, version: 1, savedAt: new Date().toISOString() }, null, 2);
}

export function parseSaveJson(raw: string): SaveDataV1 | null {
  try {
    const parsed = JSON.parse(raw) as Partial<SaveDataV1>;
    if (parsed.version !== 1 || !parsed.player || typeof parsed.player.x !== 'number') {
      return null;
    }
    const base = createDefaultSave();
    const rawCarId = parsed.player.carId as string;
    const validCarId = rawCarId === 'marchi' ? 'marchi' : 'briyo';
    return {
      ...base,
      ...parsed,
      player: { ...base.player, ...parsed.player, carId: validCarId },
      environment: { ...base.environment, ...parsed.environment },
      settings: { ...base.settings, ...parsed.settings },
      discoveredStreets: Array.isArray(parsed.discoveredStreets) ? parsed.discoveredStreets : base.discoveredStreets,
      discoveredLandmarks: Array.isArray(parsed.discoveredLandmarks)
        ? parsed.discoveredLandmarks
        : base.discoveredLandmarks,
    };
  } catch {
    return null;
  }
}

export function saveToLocalStorage(data: SaveDataV1): boolean {
  try {
    localStorage.setItem(SAVE_STORAGE_KEY, serializeSave(data));
    return true;
  } catch {
    return false;
  }
}

export function loadFromLocalStorage(): SaveDataV1 | null {
  try {
    const raw = localStorage.getItem(SAVE_STORAGE_KEY);
    if (!raw) return null;
    return parseSaveJson(raw);
  } catch {
    return null;
  }
}

export function downloadSaveJson(data: SaveDataV1): void {
  const blob = new Blob([serializeSave(data)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `yacs-medan-save-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  URL.revokeObjectURL(url);
}
