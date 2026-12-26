import * as THREE from 'three';
import type { GraphicsPreset, WeatherMode, WeatherOverride } from '../types/game';

export class WeatherSystem {
  public mode: WeatherMode = 'hot';
  public override: WeatherOverride = 'auto';
  public timeOfDayHours = 13.5; // Default hot Medan midday
  public wetAmount = 0;
  public temperatureC = 35;

  private sun: THREE.DirectionalLight;
  private hemi: THREE.HemisphereLight;
  private fog: THREE.FogExp2;
  private scene: THREE.Scene;
  private cycleTimer = 0;
  private readonly nextChangeSec = 90;

  constructor(scene: THREE.Scene) {
    this.scene = scene;

    // Warm tropical Medan sky base
    this.scene.background = new THREE.Color('#8ec1e6');
    this.fog = new THREE.FogExp2('#d9cfbb', 0.00075);
    this.scene.fog = this.fog;

    this.hemi = new THREE.HemisphereLight('#ffe9c4', '#5c5548', 0.95);
    this.scene.add(this.hemi);

    this.sun = new THREE.DirectionalLight('#fff2d1', 2.8);
    this.sun.position.set(160, 240, 110);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.camera.near = 10;
    this.sun.shadow.camera.far = 600;
    const d = 140;
    this.sun.shadow.camera.left = -d;
    this.sun.shadow.camera.right = d;
    this.sun.shadow.camera.top = d;
    this.sun.shadow.camera.bottom = -d;
    this.sun.shadow.bias = -0.0005;
    this.scene.add(this.sun);
    this.scene.add(this.sun.target);
  }

  public applyGraphicsPreset(preset: GraphicsPreset): void {
    const mapRes: Record<GraphicsPreset, number> = {
      low: 512,
      medium: 1024,
      high: 2048,
      ultra: 4096,
    };
    const size = mapRes[preset];
    this.sun.castShadow = preset !== 'low';
    if (this.sun.shadow.mapSize.x !== size) {
      this.sun.shadow.mapSize.set(size, size);
      this.sun.shadow.map?.dispose();
      this.sun.shadow.map = null;
    }
  }

  private rollWeightedWeather(): WeatherMode {
    // 80% Panas Terik Medan, 15% Mendung Gerah, 5% Hujan Tropis
    const r = Math.random();
    if (r < 0.8) return 'hot';
    if (r < 0.95) return 'cloudy';
    return 'rain';
  }

  public setOverride(override: WeatherOverride): void {
    this.override = override;
    if (override !== 'auto') {
      this.mode = override;
    }
  }

  public update(dt: number, playerX: number, playerZ: number): void {
    // Slow tropical clock (1 real minute = 12 game minutes)
    this.timeOfDayHours = (this.timeOfDayHours + dt * 0.0033) % 24;

    if (this.override === 'auto') {
      this.cycleTimer += dt;
      if (this.cycleTimer >= this.nextChangeSec) {
        this.cycleTimer = 0;
        this.mode = this.rollWeightedWeather();
      }
    } else {
      this.mode = this.override;
    }

    // Target atmosphere per Medan weather mode
    let targetSky = '#8abce0';
    let targetFog = '#e0d3b8';
    let targetFogDensity = 0.00072;
    let targetSunColor = '#fff0cb';
    let targetSunInt = 2.9;
    let targetHemiInt = 0.95;
    let targetWet = 0;
    let targetTemp = 35;

    if (this.mode === 'cloudy') {
      targetSky = '#9eaab2';
      targetFog = '#b8bec2';
      targetFogDensity = 0.00105;
      targetSunColor = '#e2e6eb';
      targetSunInt = 1.35;
      targetHemiInt = 1.05;
      targetWet = 0.1;
      targetTemp = 30;
    } else if (this.mode === 'rain') {
      targetSky = '#5a6875';
      targetFog = '#6b7782';
      targetFogDensity = 0.00195;
      targetSunColor = '#b7c6d4';
      targetSunInt = 0.72;
      targetHemiInt = 0.75;
      targetWet = 1.0;
      targetTemp = 26;
    }

    // Subtle warm sunset / morning shift based on timeOfDayHours
    const sunElevation = Math.max(
      0.18,
      Math.sin(((this.timeOfDayHours - 6) / 12) * Math.PI)
    );
    const lerpRate = Math.min(1, dt * 0.8);

    (this.scene.background as THREE.Color).lerp(new THREE.Color(targetSky), lerpRate);
    this.fog.color.lerp(new THREE.Color(targetFog), lerpRate);
    this.fog.density = THREE.MathUtils.lerp(this.fog.density, targetFogDensity, lerpRate);
    this.sun.color.lerp(new THREE.Color(targetSunColor), lerpRate);
    this.sun.intensity = THREE.MathUtils.lerp(this.sun.intensity, targetSunInt * (0.65 + 0.35 * sunElevation), lerpRate);
    this.hemi.intensity = THREE.MathUtils.lerp(this.hemi.intensity, targetHemiInt, lerpRate);
    this.wetAmount = THREE.MathUtils.lerp(this.wetAmount, targetWet, dt * 0.35);
    this.temperatureC = Math.round(THREE.MathUtils.lerp(this.temperatureC, targetTemp, dt * 0.5));

    // Keep shadow frustum centered around player for crisp GPU shadows
    const sunAz = ((this.timeOfDayHours - 6) / 12) * Math.PI;
    this.sun.position.set(
      playerX + Math.cos(sunAz) * 140,
      Math.max(95, sunElevation * 220),
      playerZ + Math.sin(sunAz) * 85
    );
    this.sun.target.position.set(playerX, 0, playerZ);
    this.sun.target.updateMatrixWorld();
  }
}
