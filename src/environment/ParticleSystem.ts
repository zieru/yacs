import * as THREE from 'three';
import type { SurfaceType, WeatherMode } from '../types/game';

interface Particle {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  maxLife: number;
  size: number;
  active: boolean;
}

export class ParticleSystem {
  public readonly group = new THREE.Group();
  private dustPool: Particle[] = [];
  private dustMesh: THREE.InstancedMesh;
  private smokePool: Particle[] = [];
  private smokeMesh: THREE.InstancedMesh;
  private rainLines: THREE.LineSegments;
  private rainPositions: Float32Array;
  private dummy = new THREE.Object3D();

  private readonly dustCount = 120;
  private readonly smokeCount = 80;
  private readonly rainCount = 600;
  private dustCursor = 0;
  private smokeCursor = 0;

  constructor() {
    // 1. Gravel Dust & Pebbles (Instanced GPU pool)
    const dustGeo = new THREE.DodecahedronGeometry(0.18, 0);
    const dustMat = new THREE.MeshBasicMaterial({
      color: '#b8a48a',
      transparent: true,
      opacity: 0.65,
    });
    this.dustMesh = new THREE.InstancedMesh(dustGeo, dustMat, this.dustCount);
    this.dustMesh.frustumCulled = false;
    this.group.add(this.dustMesh);
    for (let i = 0; i < this.dustCount; i++) {
      this.dustPool.push({ x: 0, y: -100, z: 0, vx: 0, vy: 0, vz: 0, life: 0, maxLife: 1, size: 1, active: false });
    }

    // 2. Tire Smoke & Exhaust (Instanced GPU pool)
    const smokeGeo = new THREE.SphereGeometry(0.22, 6, 6);
    const smokeMat = new THREE.MeshBasicMaterial({
      color: '#d8dde2',
      transparent: true,
      opacity: 0.35,
    });
    this.smokeMesh = new THREE.InstancedMesh(smokeGeo, smokeMat, this.smokeCount);
    this.smokeMesh.frustumCulled = false;
    this.group.add(this.smokeMesh);
    for (let i = 0; i < this.smokeCount; i++) {
      this.smokePool.push({ x: 0, y: -100, z: 0, vx: 0, vy: 0, vz: 0, life: 0, maxLife: 1, size: 1, active: false });
    }

    // 3. Tropical Rain streaks
    this.rainPositions = new Float32Array(this.rainCount * 6);
    for (let i = 0; i < this.rainCount; i++) {
      const rx = (Math.random() - 0.5) * 90;
      const ry = Math.random() * 34;
      const rz = (Math.random() - 0.5) * 90;
      const idx = i * 6;
      this.rainPositions[idx] = rx;
      this.rainPositions[idx + 1] = ry;
      this.rainPositions[idx + 2] = rz;
      this.rainPositions[idx + 3] = rx - 0.12;
      this.rainPositions[idx + 4] = ry - 1.5;
      this.rainPositions[idx + 5] = rz - 0.12;
    }
    const rainGeo = new THREE.BufferGeometry();
    rainGeo.setAttribute('position', new THREE.BufferAttribute(this.rainPositions, 3));
    const rainMat = new THREE.LineBasicMaterial({
      color: '#c9d9e8',
      transparent: true,
      opacity: 0.55,
    });
    this.rainLines = new THREE.LineSegments(rainGeo, rainMat);
    this.rainLines.frustumCulled = false;
    this.rainLines.visible = false;
    this.group.add(this.rainLines);
  }

  private spawnDust(x: number, y: number, z: number, speed: number): void {
    const p = this.dustPool[this.dustCursor++ % this.dustCount];
    p.active = true;
    p.x = x + (Math.random() - 0.5) * 0.6;
    p.y = y;
    p.z = z + (Math.random() - 0.5) * 0.6;
    p.vx = (Math.random() - 0.5) * (1.2 + speed * 0.1);
    p.vy = 0.8 + Math.random() * 2.1;
    p.vz = (Math.random() - 0.5) * (1.2 + speed * 0.1);
    p.life = 0;
    p.maxLife = 0.55 + Math.random() * 0.55;
    p.size = 0.7 + Math.random() * 1.6;
  }

  private spawnSmoke(x: number, y: number, z: number, size: number): void {
    const p = this.smokePool[this.smokeCursor++ % this.smokeCount];
    p.active = true;
    p.x = x + (Math.random() - 0.5) * 0.25;
    p.y = y;
    p.z = z + (Math.random() - 0.5) * 0.25;
    p.vx = (Math.random() - 0.5) * 0.7;
    p.vy = 0.5 + Math.random() * 0.9;
    p.vz = (Math.random() - 0.5) * 0.7;
    p.life = 0;
    p.maxLife = 0.45 + Math.random() * 0.45;
    p.size = size;
  }

  public update(
    dt: number,
    playerX: number,
    playerZ: number,
    playerYaw: number,
    speedKmh: number,
    surface: SurfaceType,
    isBrakingHard: boolean,
    rpmRatio: number,
    weather: WeatherMode
  ): void {
    const sinY = Math.sin(playerYaw);
    const cosY = Math.cos(playerYaw);

    // Rear wheel world offsets
    const rearLeftX = playerX - sinY * 1.25 - cosY * 0.72;
    const rearLeftZ = playerZ - cosY * 1.25 + sinY * 0.72;
    const rearRightX = playerX - sinY * 1.25 + cosY * 0.72;
    const rearRightZ = playerZ - cosY * 1.25 - sinY * 0.72;

    // Gravel dust emission
    if (surface === 'gravel' && speedKmh > 6) {
      this.spawnDust(rearLeftX, 0.22, rearLeftZ, speedKmh);
      this.spawnDust(rearRightX, 0.22, rearRightZ, speedKmh);
    }

    // Tire smoke on hard braking or high-speed slip
    if (isBrakingHard && speedKmh > 18) {
      this.spawnSmoke(rearLeftX, 0.18, rearLeftZ, 1.3);
      this.spawnSmoke(rearRightX, 0.18, rearRightZ, 1.3);
    }

    // Subtle exhaust puff
    if (rpmRatio > 0.35 && Math.random() < rpmRatio * 0.5) {
      const exX = playerX - sinY * 1.95 + cosY * 0.42;
      const exZ = playerZ - cosY * 1.95 - sinY * 0.42;
      this.spawnSmoke(exX, 0.32, exZ, 0.55);
    }

    // Update dust instanced mesh
    for (let i = 0; i < this.dustCount; i++) {
      const p = this.dustPool[i];
      if (!p.active) {
        this.dummy.position.set(0, -100, 0);
        this.dummy.scale.set(0, 0, 0);
      } else {
        p.life += dt;
        if (p.life >= p.maxLife) {
          p.active = false;
          this.dummy.scale.set(0, 0, 0);
        } else {
          p.x += p.vx * dt;
          p.y += p.vy * dt;
          p.z += p.vz * dt;
          p.vy -= 2.2 * dt;
          const t = p.life / p.maxLife;
          const s = p.size * (1 - t * 0.65);
          this.dummy.position.set(p.x, Math.max(0.08, p.y), p.z);
          this.dummy.scale.set(s, s, s);
        }
      }
      this.dummy.updateMatrix();
      this.dustMesh.setMatrixAt(i, this.dummy.matrix);
    }
    this.dustMesh.instanceMatrix.needsUpdate = true;

    // Update smoke instanced mesh
    for (let i = 0; i < this.smokeCount; i++) {
      const p = this.smokePool[i];
      if (!p.active) {
        this.dummy.position.set(0, -100, 0);
        this.dummy.scale.set(0, 0, 0);
      } else {
        p.life += dt;
        if (p.life >= p.maxLife) {
          p.active = false;
          this.dummy.scale.set(0, 0, 0);
        } else {
          p.x += p.vx * dt;
          p.y += p.vy * dt;
          p.z += p.vz * dt;
          const t = p.life / p.maxLife;
          const s = p.size * (0.7 + t * 1.4);
          this.dummy.position.set(p.x, p.y, p.z);
          this.dummy.scale.set(s, s * 0.85, s);
        }
      }
      this.dummy.updateMatrix();
      this.smokeMesh.setMatrixAt(i, this.dummy.matrix);
    }
    this.smokeMesh.instanceMatrix.needsUpdate = true;

    // Update rain streaks
    this.rainLines.visible = weather === 'rain';
    if (weather === 'rain') {
      const attr = this.rainLines.geometry.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < this.rainCount; i++) {
        const idx = i * 6;
        let ry = this.rainPositions[idx + 1] - 32 * dt;
        let rx = this.rainPositions[idx] - 2.5 * dt;
        let rz = this.rainPositions[idx + 2] - 2.0 * dt;
        if (ry < 0) {
          ry = 30 + Math.random() * 6;
          rx = playerX + (Math.random() - 0.5) * 85;
          rz = playerZ + (Math.random() - 0.5) * 85;
        }
        this.rainPositions[idx] = rx;
        this.rainPositions[idx + 1] = ry;
        this.rainPositions[idx + 2] = rz;
        this.rainPositions[idx + 3] = rx - 0.14;
        this.rainPositions[idx + 4] = ry - 1.65;
        this.rainPositions[idx + 5] = rz - 0.14;
      }
      attr.needsUpdate = true;
    }
  }
}
