import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import type {
  CameraMode,
  GraphicsPreset,
  HudSnapshot,
  MedanMapData,
  PlayableCarId,
  SaveDataV1,
  TrafficDensity,
  TransmissionMode,
  WeatherOverride,
} from '../types/game';
import { WorldChunkManager } from '../world/WorldChunkManager';
import { WeatherSystem } from '../environment/WeatherSystem';
import { ParticleSystem } from '../environment/ParticleSystem';
import { VehiclePhysics } from '../vehicles/VehiclePhysics';
import { createVehicleRig, preloadVehicleModels, type VehicleRig } from '../vehicles/VehicleModels';
import { TrafficManager } from '../traffic/TrafficManager';
import { AudioEngine } from '../audio/AudioEngine';
import { createDefaultSave, saveToLocalStorage } from '../save/SaveManager';

export class GameEngine {
  private container: HTMLElement;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private worldManager!: WorldChunkManager;
  private weather!: WeatherSystem;
  private particles!: ParticleSystem;
  private physics = new VehiclePhysics();
  private traffic!: TrafficManager;
  private audio = new AudioEngine();
  private playerRig!: VehicleRig;

  public mapData!: MedanMapData;
  public cameraMode: CameraMode = 'chase';
  public graphicsPreset: GraphicsPreset = 'high';
  public trafficDensity: TrafficDensity = 'normal';
  public soundEnabled = true;
  public paintColor = '#e63946';

  private discoveredStreets = new Set<string>(['Jl. Balai Kota']);
  private discoveredLandmarks = new Set<string>(['Lapangan Merdeka (Titik Nol)']);
  private landmarkBanner: string | null = null;
  private landmarkBannerTimer = 0;
  private lastSaveTime: string | null = null;

  private keys = new Set<string>();
  private rafId = 0;
  private lastTime = 0;
  private autoSaveTimer = 0;
  private hudTimer = 0;
  private fpsAccum = 0;
  private fpsFrames = 0;
  private currentFps = 60;
  private destroyed = false;
  private onHudUpdate: (snap: HudSnapshot) => void;

  private camPosSmooth = new THREE.Vector3(-115, 6, 86);
  private camLookSmooth = new THREE.Vector3(-115, 1.5, 70);

  constructor(container: HTMLElement, onHudUpdate: (snap: HudSnapshot) => void) {
    this.container = container;
    this.onHudUpdate = onHudUpdate;

    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(container.clientWidth || window.innerWidth, container.clientHeight || window.innerHeight);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();

    this.camera = new THREE.PerspectiveCamera(
      62,
      (container.clientWidth || window.innerWidth) / (container.clientHeight || window.innerHeight),
      0.2,
      1400
    );

    window.addEventListener('resize', this.handleResize);
    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
  }

  public async init(initialSave?: SaveDataV1 | null): Promise<void> {
    const save = initialSave || createDefaultSave();

    const [res] = await Promise.all([
      fetch(`${import.meta.env.BASE_URL}data/medan-2km/map.json`),
      preloadVehicleModels(),
    ]);
    this.mapData = (await res.json()) as MedanMapData;

    this.weather = new WeatherSystem(this.scene);
    this.weather.mode = save.environment.weatherMode;
    this.weather.override = save.environment.weatherOverride;
    this.weather.timeOfDayHours = save.environment.timeOfDayHours;

    this.worldManager = new WorldChunkManager(this.mapData);
    this.scene.add(this.worldManager.group);

    this.particles = new ParticleSystem();
    this.scene.add(this.particles.group);

    // Initialize Rapier3D WASM physics + core building colliders
    const spawn = initialSave
      ? { x: save.player.x, z: save.player.z, yaw: save.player.yaw }
      : this.findCleanSpawnPoint(-115, 75);
    await this.physics.init(spawn.x, spawn.z, spawn.yaw);
    this.physics.addBuildingColliders(this.mapData.buildings);
    this.physics.carId = save.player.carId;
    this.physics.odometerKm = save.player.odometerKm;
    this.physics.fuelPct = save.player.fuelPct;
    this.physics.transmission = save.player.transmission;
    this.paintColor = save.player.paintColor;

    this.discoveredStreets = new Set(save.discoveredStreets);
    this.discoveredLandmarks = new Set(save.discoveredLandmarks);
    this.cameraMode = save.settings.cameraMode;
    this.graphicsPreset = save.settings.graphicsPreset;
    this.trafficDensity = save.settings.trafficDensity;
    this.soundEnabled = save.settings.soundEnabled;

    // Build player car rig
    this.playerRig = createVehicleRig(this.physics.carId, this.paintColor);
    this.scene.add(this.playerRig.root);

    // Build NPC Traffic & Motorbike AI
    this.traffic = new TrafficManager(this.mapData);
    this.scene.add(this.traffic.group);

    this.applyGraphicsPreset(this.graphicsPreset);
    this.traffic.configure(this.graphicsPreset, this.trafficDensity);
    this.audio.setEnabled(this.soundEnabled);

    this.lastTime = performance.now();
    this.loop(this.lastTime);
  }

  public setCar(carId: PlayableCarId, color?: string): void {
    this.physics.carId = carId;
    if (color) this.paintColor = color;
    this.scene.remove(this.playerRig.root);
    this.playerRig = createVehicleRig(carId, this.paintColor);
    this.scene.add(this.playerRig.root);
  }

  public setPaintColor(hex: string): void {
    this.paintColor = hex;
    this.playerRig.bodyMaterial.color.set(hex);
  }

  public setTransmission(mode: TransmissionMode): void {
    this.physics.transmission = mode;
    if (mode === 'AT' && this.physics.gear === 0) this.physics.gear = 1;
  }

  public setCameraMode(mode: CameraMode): void {
    this.cameraMode = mode;
  }

  public cycleCamera(): void {
    const order: CameraMode[] = ['chase', 'hood', 'cockpit'];
    const idx = (order.indexOf(this.cameraMode) + 1) % order.length;
    this.cameraMode = order[idx];
  }

  public applyGraphicsPreset(preset: GraphicsPreset): void {
    this.graphicsPreset = preset;
    const pixelRatioMap: Record<GraphicsPreset, number> = {
      low: 0.75,
      medium: 1.0,
      high: Math.min(window.devicePixelRatio, 1.5),
      ultra: Math.min(window.devicePixelRatio, 2.0),
    };
    const farMap: Record<GraphicsPreset, number> = {
      low: 650,
      medium: 950,
      high: 1350,
      ultra: 1900,
    };
    this.renderer.setPixelRatio(pixelRatioMap[preset]);
    this.renderer.shadowMap.enabled = preset !== 'low';
    this.camera.far = farMap[preset];
    this.camera.updateProjectionMatrix();
    this.weather.applyGraphicsPreset(preset);
    this.traffic.configure(preset, this.trafficDensity);
  }

  public setTrafficDensity(density: TrafficDensity): void {
    this.trafficDensity = density;
    this.traffic.configure(this.graphicsPreset, density);
  }

  public setWeatherOverride(override: WeatherOverride): void {
    this.weather.setOverride(override);
  }

  public setSoundEnabled(enabled: boolean): void {
    this.soundEnabled = enabled;
    this.audio.setEnabled(enabled);
  }

  private findCleanSpawnPoint(targetX: number, targetZ: number): { x: number; z: number; yaw: number } {
    let bestDist = Infinity;
    let bestX = targetX;
    let bestZ = targetZ;
    let bestYaw = Math.PI;
    for (const r of this.mapData.roads) {
      if (r.highway !== 'primary' && r.highway !== 'secondary' && r.highway !== 'trunk') continue;
      for (let i = 0; i < r.points.length - 1; i++) {
        const [x1, z1] = r.points[i];
        const [x2, z2] = r.points[i + 1];
        const dx = x2 - x1;
        const dz = z2 - z1;
        const len2 = dx * dx + dz * dz || 1;
        const t = Math.max(0.15, Math.min(0.85, ((targetX - x1) * dx + (targetZ - z1) * dz) / len2));
        const px = x1 + t * dx;
        const pz = z1 + t * dz;
        const d = Math.hypot(targetX - px, targetZ - pz);
        if (d < bestDist) {
          bestDist = d;
          bestX = px;
          bestZ = pz;
          bestYaw = Math.atan2(dx, dz);
        }
      }
    }
    return { x: bestX, z: bestZ, yaw: bestYaw };
  }

  public resetToMerdeka(): void {
    const sp = this.findCleanSpawnPoint(-115, 75);
    this.physics.teleport(sp.x, sp.z, sp.yaw);
  }

  public buildSaveData(): SaveDataV1 {
    return {
      version: 1,
      savedAt: new Date().toISOString(),
      player: {
        x: Number(this.physics.x.toFixed(2)),
        z: Number(this.physics.z.toFixed(2)),
        yaw: Number(this.physics.yaw.toFixed(4)),
        carId: this.physics.carId,
        paintColor: this.paintColor,
        odometerKm: Number(this.physics.odometerKm.toFixed(3)),
        fuelPct: Number(this.physics.fuelPct.toFixed(1)),
        transmission: this.physics.transmission,
      },
      environment: {
        weatherMode: this.weather.mode,
        weatherOverride: this.weather.override,
        timeOfDayHours: Number(this.weather.timeOfDayHours.toFixed(2)),
      },
      settings: {
        graphicsPreset: this.graphicsPreset,
        trafficDensity: this.trafficDensity,
        cameraMode: this.cameraMode,
        soundEnabled: this.soundEnabled,
      },
      discoveredStreets: Array.from(this.discoveredStreets),
      discoveredLandmarks: Array.from(this.discoveredLandmarks),
    };
  }

  public applySaveData(save: SaveDataV1): void {
    this.physics.teleport(save.player.x, save.player.z, save.player.yaw);
    this.physics.odometerKm = save.player.odometerKm;
    this.physics.fuelPct = save.player.fuelPct;
    this.physics.transmission = save.player.transmission;
    this.setCar(save.player.carId, save.player.paintColor);
    this.weather.mode = save.environment.weatherMode;
    this.weather.override = save.environment.weatherOverride;
    this.weather.timeOfDayHours = save.environment.timeOfDayHours;
    this.cameraMode = save.settings.cameraMode;
    this.setTrafficDensity(save.settings.trafficDensity);
    this.applyGraphicsPreset(save.settings.graphicsPreset);
    this.setSoundEnabled(save.settings.soundEnabled);
    this.discoveredStreets = new Set(save.discoveredStreets);
    this.discoveredLandmarks = new Set(save.discoveredLandmarks);
  }

  public saveNow(): boolean {
    const ok = saveToLocalStorage(this.buildSaveData());
    if (ok) this.lastSaveTime = new Date().toLocaleTimeString('id-ID');
    return ok;
  }

  private handleResize = (): void => {
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  };

  private handleKeyDown = (e: KeyboardEvent): void => {
    this.audio.unlock();
    const code = e.code;
    this.keys.add(code);

    if (code === 'KeyC') this.cycleCamera();
    if (code === 'KeyE' || code === 'ShiftLeft') this.physics.shiftUp();
    if (code === 'KeyQ' || code === 'ControlLeft') this.physics.shiftDown();
    if (code === 'KeyH') this.audio.playHorn(false);
    if (code === 'KeyR') this.resetToMerdeka();
  };

  private handleKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code);
  };

  private loop = (now: number): void => {
    if (this.destroyed) return;
    this.rafId = requestAnimationFrame(this.loop);

    const dt = Math.min(0.05, Math.max(0.001, (now - this.lastTime) / 1000));
    this.lastTime = now;

    // FPS counter
    this.fpsAccum += dt;
    this.fpsFrames += 1;
    if (this.fpsAccum >= 0.5) {
      this.currentFps = Math.round(this.fpsFrames / this.fpsAccum);
      this.fpsAccum = 0;
      this.fpsFrames = 0;
    }

    // Input mapping
    const throttle = this.keys.has('KeyW') || this.keys.has('ArrowUp') ? 1 : 0;
    const brake = this.keys.has('KeyS') || this.keys.has('ArrowDown') ? 1 : 0;
    const left = this.keys.has('KeyA') || this.keys.has('ArrowLeft') ? 1 : 0;
    const right = this.keys.has('KeyD') || this.keys.has('ArrowRight') ? 1 : 0;
    const handbrake = this.keys.has('Space');
    const steer = right - left;

    // Surface lookup at current Medan coordinate
    const surfInfo = this.worldManager.getSurfaceAt(this.physics.x, this.physics.z);
    if (surfInfo.streetName && !surfInfo.streetName.startsWith('Area Non-Jalan')) {
      this.discoveredStreets.add(surfInfo.streetName);
    }

    // Landmark discovery banner
    for (const lm of this.mapData.landmarks) {
      if (Math.hypot(this.physics.x - lm.x, this.physics.z - lm.z) < lm.radius) {
        if (!this.discoveredLandmarks.has(lm.name)) {
          this.discoveredLandmarks.add(lm.name);
          this.landmarkBanner = lm.name;
          this.landmarkBannerTimer = 4.5;
        }
      }
    }
    if (this.landmarkBannerTimer > 0) {
      this.landmarkBannerTimer -= dt;
      if (this.landmarkBannerTimer <= 0) this.landmarkBanner = null;
    }

    // Physics step (Rapier3D WASM)
    this.physics.step(dt, { throttle, brake, steer, handbrake }, surfInfo.surface, this.weather.wetAmount);

    // SPBU Refuel check
    const nearSPBU = this.worldManager.getNearestSPBU(this.physics.x, this.physics.z, 22);
    const isRefueling = Boolean(nearSPBU && this.keys.has('KeyF') && this.physics.speedKmh < 5);
    if (isRefueling) {
      this.physics.fuelPct = Math.min(100, this.physics.fuelPct + dt * 28);
    }

    // Update vehicle 3D rig
    this.playerRig.root.position.set(this.physics.x, 0.04, this.physics.z);
    this.playerRig.root.rotation.y = this.physics.yaw;
    this.playerRig.bodyGroup.position.y = this.physics.suspensionBumpY;
    this.playerRig.bodyGroup.rotation.x = this.physics.pitchRad;
    this.playerRig.bodyGroup.rotation.z = this.physics.rollRad;
    this.playerRig.brakeLights.color.set(brake > 0 || handbrake ? '#ff2424' : '#4a1010');

    for (const fw of this.playerRig.frontWheels) {
      fw.rotation.y = this.physics.steerAngleRad;
    }
    for (const wm of this.playerRig.allWheelMeshes) {
      wm.rotation.x = this.physics.wheelSpinRad;
    }
    if (this.playerRig.steeringWheel) {
      this.playerRig.steeringWheel.visible = this.cameraMode === 'cockpit';
      this.playerRig.steeringWheel.rotation.z = this.physics.steerAngleRad * 3.8;
    }

    // Weather, world lights, particles, NPC traffic
    this.weather.update(dt, this.physics.x, this.physics.z);
    this.worldManager.update(dt, this.weather.wetAmount);
    this.particles.update(
      dt,
      this.physics.x,
      this.physics.z,
      this.physics.yaw,
      this.physics.speedKmh,
      surfInfo.surface,
      (brake > 0.7 || handbrake) && this.physics.speedKmh > 15,
      this.physics.rpm / this.physics.maxRpm,
      this.weather.mode
    );
    const nearbyNPCs = this.traffic.update(
      dt,
      this.physics.x,
      this.physics.z,
      this.worldManager.currentTrafficLightState,
      () => this.audio.playHorn(true)
    );

    // Web Audio update
    this.audio.update(this.physics.rpm, this.physics.speedKmh, surfInfo.surface, throttle);

    // Camera update (Chase / Hood / Cockpit)
    this.updateCamera(dt);

    // Render frame on GPU
    this.renderer.render(this.scene, this.camera);

    // Auto-save every 15 seconds
    this.autoSaveTimer += dt;
    if (this.autoSaveTimer >= 15) {
      this.autoSaveTimer = 0;
      this.saveNow();
    }

    // Push HUD snapshot at ~20Hz
    this.hudTimer += dt;
    if (this.hudTimer >= 0.05) {
      this.hudTimer = 0;
      this.onHudUpdate({
        speedKmh: Math.round(this.physics.speedKmh),
        rpm: Math.round(this.physics.rpm),
        maxRpm: this.physics.maxRpm,
        gearLabel: this.physics.getGearLabel(),
        fuelPct: this.physics.fuelPct,
        odometerKm: this.physics.odometerKm,
        surface: surfInfo.surface,
        streetName: surfInfo.streetName,
        weatherMode: this.weather.mode,
        temperatureC: this.weather.temperatureC,
        timeOfDayHours: this.weather.timeOfDayHours,
        cameraMode: this.cameraMode,
        transmission: this.physics.transmission,
        playerX: this.physics.x,
        playerZ: this.physics.z,
        playerYaw: this.physics.yaw,
        nearSPBU,
        isRefueling,
        landmarkBanner: this.landmarkBanner,
        discoveredStreetsCount: this.discoveredStreets.size,
        discoveredLandmarksCount: this.discoveredLandmarks.size,
        fps: this.currentFps,
        honking: this.keys.has('KeyH'),
        npcCount: this.traffic.getCount(),
        npcs: nearbyNPCs,
        trafficLightState: this.worldManager.currentTrafficLightState,
        lastSaveTime: this.lastSaveTime,
      });
    }
  };

  private updateCamera(dt: number): void {
    const px = this.physics.x;
    const pz = this.physics.z;
    const yaw = this.physics.yaw;
    const sinY = Math.sin(yaw);
    const cosY = Math.cos(yaw);

    if (this.cameraMode === 'chase') {
      const dist = 7.4;
      const height = 3.2;
      const targetPos = new THREE.Vector3(px - sinY * dist, height + this.physics.suspensionBumpY * 0.4, pz - cosY * dist);
      const targetLook = new THREE.Vector3(px + sinY * 6, 1.35, pz + cosY * 6);
      this.camPosSmooth.lerp(targetPos, Math.min(1, dt * 8));
      this.camLookSmooth.lerp(targetLook, Math.min(1, dt * 10));
      this.camera.position.copy(this.camPosSmooth);
      this.camera.lookAt(this.camLookSmooth);
    } else if (this.cameraMode === 'hood') {
      this.camera.position.set(px + sinY * 0.9, 1.32 + this.physics.suspensionBumpY, pz + cosY * 0.9);
      this.camera.lookAt(px + sinY * 22, 1.15, pz + cosY * 22);
    } else {
      // Right-hand drive cockpit view (Indonesia / Medan!)
      const sideRight = 0.36;
      const eyeX = px + sinY * -0.15 + cosY * -sideRight;
      const eyeZ = pz + cosY * -0.15 + sinY * sideRight;
      this.camera.position.set(eyeX, 1.24 + this.physics.suspensionBumpY, eyeZ);
      this.camera.lookAt(eyeX + sinY * 20, 1.16, eyeZ + cosY * 20);
    }
  }

  public dispose(): void {
    this.destroyed = true;
    cancelAnimationFrame(this.rafId);
    window.removeEventListener('resize', this.handleResize);
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    this.renderer.dispose();
    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
