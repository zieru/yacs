export type SurfaceType = 'asphalt' | 'concrete' | 'gravel';

export type WeatherMode = 'hot' | 'cloudy' | 'rain';

export type WeatherOverride = 'auto' | WeatherMode;

export type PlayableCarId = 'briyo' | 'marchi';

export type VehicleTypeId = 'briyo' | 'marchi' | 'avanzo' | 'bitto' | 'enmek';

export type TransmissionMode = 'AT' | 'MT';

export type CameraMode = 'chase' | 'hood' | 'cockpit';

export type GraphicsPreset = 'low' | 'medium' | 'high' | 'ultra';

export type TrafficDensity = 'normal' | 'rush_hour';

export interface RoadNode {
  id: string;
  x: number;
  z: number;
  isTrafficLight?: boolean;
}

export interface RoadSegment {
  id: string;
  name: string;
  highway: string;
  surface: SurfaceType;
  width: number;
  lanes: number;
  oneway: boolean;
  points: [number, number][]; // [x, z] in local meters relative to Lapangan Merdeka
}

export interface BuildingFootprint {
  id: string;
  name?: string;
  kind: 'heritage' | 'ruko' | 'office' | 'station' | 'landmark' | 'house';
  x: number;
  z: number;
  w: number;
  d: number;
  h: number;
  rotY: number;
  color: string;
}

export interface ParkArea {
  id: string;
  name: string;
  x: number;
  z: number;
  w: number;
  d: number;
  rotY?: number;
}

export interface SPBULocation {
  id: string;
  name: string;
  x: number;
  z: number;
  rotY: number;
}

export interface LandmarkPoint {
  id: string;
  name: string;
  x: number;
  z: number;
  radius: number;
}

export interface MedanMapData {
  meta: {
    city: string;
    centerName: string;
    centerLat: number;
    centerLon: number;
    radiusMeters: number;
    chunkSizeMeters: number;
    source: 'overpass_osm' | 'medan_accurate_fallback';
    generatedAt: string;
  };
  roads: RoadSegment[];
  buildings: BuildingFootprint[];
  parks: ParkArea[];
  spbus: SPBULocation[];
  landmarks: LandmarkPoint[];
  trafficLights: { id: string; x: number; z: number }[];
  trees: { x: number; z: number; scale: number }[];
  railways?: { id: string; points: [number, number][] }[];
}

export interface VehicleSpec {
  id: VehicleTypeId;
  brand: string;
  name: string;
  category: 'car' | 'motorbike';
  playable: boolean;
  length: number;
  width: number;
  height: number;
  wheelBase: number;
  wheelRadius: number;
  maxSpeedKmh: number;
  accelForce: number;
  brakeForce: number;
  steerAngleDeg: number;
  fuelCapacityL: number;
  defaultColor: string;
  plate: string;
  modelUrl?: string;
  modelRotY?: number;
  description: string;
}

export interface SaveDataV1 {
  version: 1;
  savedAt: string;
  player: {
    x: number;
    z: number;
    yaw: number;
    carId: PlayableCarId;
    paintColor: string;
    odometerKm: number;
    fuelPct: number;
    transmission: TransmissionMode;
  };
  environment: {
    weatherMode: WeatherMode;
    weatherOverride: WeatherOverride;
    timeOfDayHours: number;
  };
  settings: {
    graphicsPreset: GraphicsPreset;
    trafficDensity: TrafficDensity;
    cameraMode: CameraMode;
    soundEnabled: boolean;
  };
  discoveredStreets: string[];
  discoveredLandmarks: string[];
}

export interface NearbyNPC {
  x: number;
  z: number;
  yaw: number;
  category: 'car' | 'motorbike';
}

export interface HudSnapshot {
  speedKmh: number;
  rpm: number;
  maxRpm: number;
  gearLabel: string;
  fuelPct: number;
  odometerKm: number;
  surface: SurfaceType;
  streetName: string;
  weatherMode: WeatherMode;
  temperatureC: number;
  timeOfDayHours: number;
  cameraMode: CameraMode;
  transmission: TransmissionMode;
  playerX: number;
  playerZ: number;
  playerYaw: number;
  nearSPBU: SPBULocation | null;
  isRefueling: boolean;
  landmarkBanner: string | null;
  discoveredStreetsCount: number;
  discoveredLandmarksCount: number;
  fps: number;
  honking: boolean;
  npcCount: number;
  npcs: NearbyNPC[];
  trafficLightState: 'red' | 'green';
  lastSaveTime: string | null;
}
