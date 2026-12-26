import RAPIER from '@dimforge/rapier3d-compat';
import type { PlayableCarId, SurfaceType, TransmissionMode } from '../types/game';
import { getSurfacePhysicsParams } from '../world/mapMath';
import { VEHICLE_SPECS } from './vehicleSpecs';

export interface VehicleInput {
  throttle: number; // 0..1
  brake: number; // 0..1
  steer: number; // -1 (left) .. 1 (right)
  handbrake: boolean;
}

export class VehiclePhysics {
  private world!: RAPIER.World;
  private body!: RAPIER.RigidBody;
  public initialized = false;

  public x = -115; // Start on Jl. Balai Kota next to Lapangan Merdeka
  public z = 75;
  public yaw = Math.PI; // Facing north along Jl. Balai Kota
  public speedMs = 0;
  public speedKmh = 0;
  public rpm = 850;
  public maxRpm = 7200;
  public gear = 1; // -1 = R, 0 = N, 1..5
  public transmission: TransmissionMode = 'AT';
  public carId: PlayableCarId = 'briyo';
  public fuelPct = 88;
  public odometerKm = 0;
  public steerAngleRad = 0;
  public wheelSpinRad = 0;
  public pitchRad = 0;
  public rollRad = 0;
  public suspensionBumpY = 0;

  private bumpPhase = 0;
  private readonly gearRatios = [0, 3.4, 2.1, 1.42, 1.05, 0.82];
  private readonly maxSpeedPerGear = [0, 36, 64, 98, 132, 168];

  public async init(startX: number, startZ: number, startYaw: number): Promise<void> {
    await RAPIER.init();
    this.world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });

    // Static ground plane in WASM physics
    const groundDesc = RAPIER.ColliderDesc.cuboid(2400, 0.5, 2400).setTranslation(0, -0.5, 0);
    this.world.createCollider(groundDesc);

    // Dynamic vehicle rigid body in Rapier3D WASM
    const rbDesc = RAPIER.RigidBodyDesc.dynamic()
      .setTranslation(startX, 0.8, startZ)
      .setLinearDamping(0.35)
      .setAngularDamping(2.2)
      .lockRotations();
    this.body = this.world.createRigidBody(rbDesc);
    const colDesc = RAPIER.ColliderDesc.cuboid(0.84, 0.65, 1.88).setMass(1050);
    this.world.createCollider(colDesc, this.body);

    this.x = startX;
    this.z = startZ;
    this.yaw = startYaw;
    this.initialized = true;
  }

  public addBuildingColliders(buildings: { x: number; z: number; w: number; d: number; h: number }[]): void {
    if (!this.initialized) return;
    // Register nearby core buildings as static physics colliders in WASM
    for (const b of buildings) {
      if (Math.hypot(b.x, b.z) > 1200) continue;
      const desc = RAPIER.ColliderDesc.cuboid(b.w * 0.5, Math.min(b.h, 20) * 0.5, b.d * 0.5).setTranslation(
        b.x,
        Math.min(b.h, 20) * 0.5,
        b.z
      );
      this.world.createCollider(desc);
    }
  }

  public teleport(x: number, z: number, yaw: number): void {
    this.x = x;
    this.z = z;
    this.yaw = yaw;
    this.speedMs = 0;
    this.speedKmh = 0;
    if (this.initialized) {
      this.body.setTranslation({ x, y: 0.8, z }, true);
      this.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    }
  }

  public shiftUp(): void {
    if (this.transmission !== 'MT') return;
    if (this.gear < 5) this.gear += 1;
  }

  public shiftDown(): void {
    if (this.transmission !== 'MT') return;
    if (this.gear > -1) this.gear -= 1;
  }

  public getGearLabel(): string {
    if (this.gear === -1) return 'R';
    if (this.gear === 0) return 'N';
    if (this.transmission === 'AT') return `D${this.gear}`;
    return String(this.gear);
  }

  public step(dt: number, input: VehicleInput, surface: SurfaceType, wetAmount: number): void {
    if (!this.initialized) return;

    const spec = VEHICLE_SPECS[this.carId];
    const surfParams = getSurfacePhysicsParams(surface);
    const effectiveGrip = surfParams.grip * (1 - wetAmount * 0.24);

    // Steering smoothing
    const maxSteer = THREE_DEG_TO_RAD(spec.steerAngleDeg);
    const targetSteer = -input.steer * maxSteer * (1 - Math.min(0.45, Math.abs(this.speedKmh) / 220));
    this.steerAngleRad += (targetSteer - this.steerAngleRad) * Math.min(1, dt * 10);

    // Out-of-fuel check
    const canPower = this.fuelPct > 0.1;
    const throttle = canPower ? input.throttle : 0;

    // Automatic transmission shifting
    if (this.transmission === 'AT') {
      if (this.speedMs < -0.5) {
        this.gear = -1;
      } else if (input.brake > 0.2 && this.speedMs < 0.8 && throttle === 0) {
        this.gear = -1;
      } else {
        if (this.gear <= 0 && throttle > 0) this.gear = 1;
        const absKmh = Math.abs(this.speedKmh);
        if (this.gear >= 1 && this.gear < 5 && absKmh > this.maxSpeedPerGear[this.gear] * 0.82) {
          this.gear += 1;
        } else if (this.gear > 1 && absKmh < this.maxSpeedPerGear[this.gear - 1] * 0.62) {
          this.gear -= 1;
        }
      }
    }

    // Drive force & braking
    let accel = 0;
    const maxMs = spec.maxSpeedKmh / 3.6;

    if (this.gear === -1) {
      if (throttle > 0 || input.brake > 0) {
        const revIn = this.transmission === 'AT' ? input.brake : throttle;
        accel = -revIn * spec.accelForce * 0.55 * effectiveGrip;
      }
    } else if (this.gear >= 1) {
      const ratio = this.gearRatios[this.gear] || 1;
      accel = throttle * spec.accelForce * (0.45 + 0.18 * ratio) * effectiveGrip;
      if (input.brake > 0) {
        if (this.speedMs > 0.4) {
          accel -= input.brake * spec.brakeForce * effectiveGrip;
        } else if (this.transmission === 'AT') {
          accel -= input.brake * spec.accelForce * 0.45;
        }
      }
    } else if (input.brake > 0) {
      accel -= Math.sign(this.speedMs) * input.brake * spec.brakeForce * effectiveGrip;
    }

    // Rolling resistance & aero drag
    const drag = this.speedMs * Math.abs(this.speedMs) * 0.015;
    const roll = Math.sign(this.speedMs) * surfParams.rollingResistance * 9.81;
    accel -= drag + (Math.abs(this.speedMs) > 0.05 ? roll : 0);

    if (input.handbrake) {
      accel -= Math.sign(this.speedMs) * 18 * effectiveGrip;
    }

    this.speedMs += accel * dt;
    if (Math.abs(this.speedMs) < 0.08 && throttle === 0 && input.brake === 0) {
      this.speedMs = 0;
    }
    this.speedMs = Math.max(-10, Math.min(maxMs, this.speedMs));

    // Yaw rate proportional to steering & forward velocity
    if (Math.abs(this.speedMs) > 0.15) {
      const dir = this.speedMs >= 0 ? 1 : -1;
      const slipFactor = surface === 'gravel' ? 1.18 : 1.0;
      const angularVel =
        (this.speedMs / spec.wheelBase) * Math.tan(this.steerAngleRad) * 0.92 * slipFactor * dir;
      this.yaw += angularVel * dt;
    }

    // Drive Rapier3D WASM body velocity for accurate building collisions
    const vx = Math.sin(this.yaw) * this.speedMs;
    const vz = Math.cos(this.yaw) * this.speedMs;
    this.body.setLinvel({ x: vx, y: this.body.linvel().y, z: vz }, true);
    this.world.step();

    const pos = this.body.translation();
    // Keep within 1.98 km playable radius of Lapangan Merdeka
    const distFromCenter = Math.hypot(pos.x, pos.z);
    if (distFromCenter > 1960) {
      const s = 1960 / distFromCenter;
      this.body.setTranslation({ x: pos.x * s, y: pos.y, z: pos.z * s }, true);
      this.speedMs *= 0.5;
    }

    const moved = Math.hypot(pos.x - this.x, pos.z - this.z);
    this.odometerKm += moved / 1000;
    this.x = pos.x;
    this.z = pos.z;

    // Detect if collision damped speed
    const actualVel = this.body.linvel();
    const actualSpeed = Math.hypot(actualVel.x, actualVel.z);
    if (actualSpeed < Math.abs(this.speedMs) * 0.5 && Math.abs(this.speedMs) > 2) {
      this.speedMs *= 0.35;
    }

    this.speedKmh = Math.abs(this.speedMs) * 3.6;
    this.wheelSpinRad += (this.speedMs / spec.wheelRadius) * dt;

    // RPM calculation
    const gearMax = this.gear >= 1 ? this.maxSpeedPerGear[this.gear] : 40;
    const targetRpm = Math.max(
      850,
      Math.min(this.maxRpm, 900 + (this.speedKmh / gearMax) * 5600 + throttle * 650)
    );
    this.rpm += (targetRpm - this.rpm) * Math.min(1, dt * 8);

    // Fuel consumption (realistic pacing so SPBU matters!)
    if (throttle > 0.05 && this.speedKmh > 1) {
      const burnRate = (0.045 + throttle * 0.095) * (spec.id === 'marchi' ? 0.88 : 1.0);
      this.fuelPct = Math.max(0, this.fuelPct - burnRate * dt);
    }

    // Weight transfer & surface suspension bumps
    const targetPitch = Math.max(-0.045, Math.min(0.045, -accel * 0.0028));
    const targetRoll = Math.max(-0.06, Math.min(0.06, -this.steerAngleRad * (this.speedKmh / 90) * 0.14));
    this.pitchRad += (targetPitch - this.pitchRad) * Math.min(1, dt * 7);
    this.rollRad += (targetRoll - this.rollRad) * Math.min(1, dt * 7);

    if (this.speedKmh > 2) {
      this.bumpPhase += dt * this.speedKmh * surfParams.bumpFrequency;
      this.suspensionBumpY = Math.sin(this.bumpPhase) * surfParams.bumpAmplitude * Math.min(1, this.speedKmh / 25);
    } else {
      this.suspensionBumpY *= 0.85;
    }
  }
}

function THREE_DEG_TO_RAD(deg: number): number {
  return (deg * Math.PI) / 180;
}
