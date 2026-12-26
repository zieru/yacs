import * as THREE from 'three';
import type { GraphicsPreset, WeatherMode, WeatherOverride } from '../types/game';

const SKY_VERTEX_SHADER = `
varying vec3 vWorldPos;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorldPos = normalize(position);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const SKY_FRAGMENT_SHADER = `
uniform vec3 uTopColor;
uniform vec3 uHorizonColor;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform float uCloudDensity;
uniform float uTime;
varying vec3 vWorldPos;

float hash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
}

float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash(i + vec2(0.0, 0.0)), hash(i + vec2(1.0, 0.0)), u.x),
    mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  for (int i = 0; i < 4; i++) {
    v += a * noise(p);
    p *= 2.02;
    a *= 0.5;
  }
  return v;
}

void main() {
  vec3 dir = normalize(vWorldPos);
  float h = clamp(dir.y, 0.0, 1.0);
  vec3 sky = mix(uHorizonColor, uTopColor, pow(h, 0.55));

  // Soft glowing sun disc & warm humid tropical halo
  float sunAmt = max(dot(dir, normalize(uSunDir)), 0.0);
  sky += uSunColor * pow(sunAmt, 8.0) * 0.25 * (1.0 - uCloudDensity * 0.7);
  sky += uSunColor * smoothstep(0.996, 0.9992, sunAmt) * 1.4 * (1.0 - uCloudDensity * 0.85);

  // Soft animated tropical clouds
  if (dir.y > 0.03) {
    vec2 cloudUv = dir.xz / (dir.y + 0.16) * 1.65 + vec2(uTime * 0.004, uTime * 0.0018);
    float c = fbm(cloudUv);
    float thresh = mix(0.62, 0.34, uCloudDensity);
    float cloudMask = smoothstep(thresh, thresh + 0.28, c) * smoothstep(0.03, 0.18, dir.y);
    vec3 cloudColor = mix(vec3(0.98, 0.96, 0.92), vec3(0.55, 0.59, 0.64), uCloudDensity * 0.75);
    sky = mix(sky, cloudColor, cloudMask * mix(0.55, 0.9, uCloudDensity));
  }

  gl_FragColor = vec4(sky, 1.0);
}
`;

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
  private skyDome: THREE.Mesh;
  private skyMat: THREE.ShaderMaterial;
  private cycleTimer = 0;
  private readonly nextChangeSec = 90;

  constructor(scene: THREE.Scene) {
    this.scene = scene;

    // Realistic tropical Medan Sky Dome
    this.skyMat = new THREE.ShaderMaterial({
      vertexShader: SKY_VERTEX_SHADER,
      fragmentShader: SKY_FRAGMENT_SHADER,
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        uTopColor: { value: new THREE.Color('#2d72b8') },
        uHorizonColor: { value: new THREE.Color('#e8dec6') },
        uSunDir: { value: new THREE.Vector3(0.5, 0.75, 0.35).normalize() },
        uSunColor: { value: new THREE.Color('#fff2cc') },
        uCloudDensity: { value: 0.22 },
        uTime: { value: 0 },
      },
    });
    this.skyDome = new THREE.Mesh(new THREE.SphereGeometry(1850, 32, 20), this.skyMat);
    this.scene.add(this.skyDome);

    this.scene.background = new THREE.Color('#b8d1e5');
    this.fog = new THREE.FogExp2('#dfd5c0', 0.00058);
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
    if (override !== 'auto') this.mode = override;
  }

  public update(dt: number, playerX: number, playerZ: number): void {
    this.timeOfDayHours = (this.timeOfDayHours + dt * 0.0033) % 24;
    this.skyMat.uniforms.uTime.value += dt;
    this.skyDome.position.set(playerX, 0, playerZ);

    if (this.override === 'auto') {
      this.cycleTimer += dt;
      if (this.cycleTimer >= this.nextChangeSec) {
        this.cycleTimer = 0;
        this.mode = this.rollWeightedWeather();
      }
    } else {
      this.mode = this.override;
    }

    let targetTop = '#296fb8';
    let targetHorizon = '#e8dec5';
    let targetFogDensity = 0.00058;
    let targetSunColor = '#fff0cb';
    let targetSunInt = 2.9;
    let targetHemiInt = 0.95;
    let targetWet = 0;
    let targetTemp = 35;
    let targetClouds = 0.22;

    if (this.mode === 'cloudy') {
      targetTop = '#6c7d8c';
      targetHorizon = '#bcc3c7';
      targetFogDensity = 0.00088;
      targetSunColor = '#e2e6eb';
      targetSunInt = 1.35;
      targetHemiInt = 1.05;
      targetWet = 0.1;
      targetTemp = 30;
      targetClouds = 0.72;
    } else if (this.mode === 'rain') {
      targetTop = '#3e4c59';
      targetHorizon = '#707c87';
      targetFogDensity = 0.00175;
      targetSunColor = '#b7c6d4';
      targetSunInt = 0.72;
      targetHemiInt = 0.75;
      targetWet = 1.0;
      targetTemp = 26;
      targetClouds = 0.96;
    }

    const sunElevation = Math.max(0.22, Math.sin(((this.timeOfDayHours - 6) / 12) * Math.PI));
    const lerpRate = Math.min(1, dt * 0.8);

    this.skyMat.uniforms.uTopColor.value.lerp(new THREE.Color(targetTop), lerpRate);
    this.skyMat.uniforms.uHorizonColor.value.lerp(new THREE.Color(targetHorizon), lerpRate);
    this.skyMat.uniforms.uSunColor.value.lerp(new THREE.Color(targetSunColor), lerpRate);
    this.skyMat.uniforms.uCloudDensity.value = THREE.MathUtils.lerp(
      this.skyMat.uniforms.uCloudDensity.value,
      targetClouds,
      lerpRate
    );

    (this.scene.background as THREE.Color).lerp(new THREE.Color(targetHorizon), lerpRate);
    this.fog.color.lerp(new THREE.Color(targetHorizon), lerpRate);
    this.fog.density = THREE.MathUtils.lerp(this.fog.density, targetFogDensity, lerpRate);
    this.sun.color.lerp(new THREE.Color(targetSunColor), lerpRate);
    this.sun.intensity = THREE.MathUtils.lerp(
      this.sun.intensity,
      targetSunInt * (0.65 + 0.35 * sunElevation),
      lerpRate
    );
    this.hemi.intensity = THREE.MathUtils.lerp(this.hemi.intensity, targetHemiInt, lerpRate);
    this.wetAmount = THREE.MathUtils.lerp(this.wetAmount, targetWet, dt * 0.35);
    this.temperatureC = Math.round(THREE.MathUtils.lerp(this.temperatureC, targetTemp, dt * 0.5));

    const sunAz = ((this.timeOfDayHours - 6) / 12) * Math.PI;
    const sunDir = new THREE.Vector3(
      Math.cos(sunAz) * 140,
      Math.max(95, sunElevation * 220),
      Math.sin(sunAz) * 85
    );
    this.skyMat.uniforms.uSunDir.value.copy(sunDir).normalize();
    this.sun.position.set(playerX + sunDir.x, sunDir.y, playerZ + sunDir.z);
    this.sun.target.position.set(playerX, 0, playerZ);
    this.sun.target.updateMatrixWorld();
  }
}
