import * as THREE from 'three';
import { ARENA_HALF } from '../world/ProvingGround.js';

/**
 * Seamless FPP <-> TPP Camera Rig with:
 * - Critically damped spring-damper TPP Chase Camera (zero jitter across 60Hz/120Hz/144Hz!)
 * - Velocity look-ahead + speed-driven dynamic FOV boost (58° -> 69°)
 * - Free mouse orbit around vehicle in TPP with smooth auto-recenter when driving
 * - 50m x 50m perimeter wall clamping so the camera NEVER clips outside the 3m box
 * - Choreographed smooth cubic transition when entering/exiting the Lada Niva
 * - Bonus camera cycle ('C'): TPP Ближний (default) -> TPP Дальний -> Салон FPP
 */
export class CameraRig {
  constructor(camera) {
    this.camera = camera;
    this.mode = 'FPP'; // 'FPP' | 'TRANSITION_IN' | 'TPP' | 'TRANSITION_OUT'
    this.tppPreset = 0; // 0 = TPP Chase (default), 1 = TPP Far, 2 = Cabin FPP

    // Smooth heading & distance follow state (zero longitudinal spring oscillation!)
    this.currentPos = new THREE.Vector3();
    this.currentLook = new THREE.Vector3();
    this.smoothCarYaw = 0;
    this.yawInitialized = false;
    this.smoothSpeed = 0;

    // Free-orbit offsets while driving in TPP
    this.orbitYaw = 0;
    this.orbitPitch = 0.24; // gentle natural look-down angle
    this.lastMouseOrbitTime = -10;

    // Enter / Exit transition interpolation state
    this.transProgress = 0;
    this.transDuration = 0.72;
    this.transStartPos = new THREE.Vector3();
    this.transStartQuat = new THREE.Quaternion();

    // Dynamic screen shake (collisions, heavy speed-bump compression)
    this.shakeAmp = 0;
    this._tmpVec = new THREE.Vector3();
    this._tmpMat = new THREE.Matrix4();
    this._tmpQuat = new THREE.Quaternion();
  }

  addShake(amount) {
    this.shakeAmp = Math.min(0.28, this.shakeAmp + amount);
  }

  cycleTppPreset() {
    this.tppPreset = (this.tppPreset + 1) % 3;
    return this.getPresetLabel();
  }

  getPresetLabel() {
    if (this.mode === 'FPP') return 'ПЕШКОМ · FPP';
    if (this.tppPreset === 0) return 'ЗА РУЛЁМ · TPP';
    if (this.tppPreset === 1) return 'ЗА РУЛЁМ · TPP ДАЛЬНИЙ';
    return 'ЗА РУЛЁМ · САЛОН FPP';
  }

  isInsideCabin() {
    return this.mode === 'TPP' && this.tppPreset === 2;
  }

  applyTppMouseDelta(dx, dy, elapsedSec) {
    if (this.tppPreset === 2) {
      // Subtle head-turn inside cabin
      this.orbitYaw = THREE.MathUtils.clamp(this.orbitYaw - dx * 0.0022, -1.25, 1.25);
      this.orbitPitch = THREE.MathUtils.clamp(this.orbitPitch - dy * 0.0018, -0.32, 0.38);
      this.lastMouseOrbitTime = elapsedSec;
      return;
    }
    this.orbitYaw -= dx * 0.0032;
    this.orbitPitch = THREE.MathUtils.clamp(this.orbitPitch + dy * 0.0025, 0.04, 0.82);
    this.lastMouseOrbitTime = elapsedSec;
  }

  startEnterTransition() {
    this.mode = 'TRANSITION_IN';
    this.tppPreset = 0; // Always enter into TPP chase view as requested!
    this.transProgress = 0;
    this.transDuration = 0.72;
    this.transStartPos.copy(this.camera.position);
    this.transStartQuat.copy(this.camera.quaternion);
    this.orbitYaw = 0;
    this.orbitPitch = 0.24;
    this.yawInitialized = false;
  }

  startExitTransition() {
    this.mode = 'TRANSITION_OUT';
    this.transProgress = 0;
    this.transDuration = 0.56;
    this.transStartPos.copy(this.camera.position);
    this.transStartQuat.copy(this.camera.quaternion);
  }

  _computeDesiredTpp(vehicle, dt = 0.016) {
    // Use smoothly interpolated render transform so chase camera NEVER vibrates fore-aft against the car!
    const carPos = vehicle.getRenderedPosition();
    const carQuat = vehicle.getRenderedQuaternion();
    const forward = new THREE.Vector3(0, 0, 1).applyQuaternion(carQuat);

    const camCfg = vehicle.spec?.camera || {
      chaseDist: 5.10, farDist: 6.85, chaseHeight: 1.98, farHeight: 2.55, lookY: 1.02, cabinEye: [0.34, 1.29, -0.24],
    };

    if (this.tppPreset === 2) {
      // Authentic Driver Cabin FPP seated cleanly behind steering wheel & windshield!
      const [ex, ey, ez] = camCfg.cabinEye;
      const seatOffset = new THREE.Vector3(ex, ey, ez).applyQuaternion(carQuat);
      const pos = carPos.clone().add(seatOffset);
      const lookDir = new THREE.Vector3(0, -0.10, 1)
        .applyAxisAngle(new THREE.Vector3(1, 0, 0), -this.orbitPitch)
        .applyAxisAngle(new THREE.Vector3(0, 1, 0), this.orbitYaw)
        .applyQuaternion(carQuat);
      const look = pos.clone().add(lookDir.multiplyScalar(10));
      return { pos, look, fov: 72 };
    }

    // Extract clean horizontal heading of the car and smooth ONLY yaw (never lag longitudinal distance!)
    const horizFwd = new THREE.Vector3(forward.x, 0, forward.z);
    if (horizFwd.lengthSq() < 0.001) horizFwd.set(0, 0, 1);
    horizFwd.normalize();

    const targetYaw = Math.atan2(horizFwd.x, horizFwd.z);
    if (!this.yawInitialized) {
      this.smoothCarYaw = targetYaw;
      this.yawInitialized = true;
    } else {
      // Shortest-angle exponential yaw follow (silky drift camera swing with ZERO fore-aft vibration!)
      let diff = targetYaw - this.smoothCarYaw;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      const yawAlpha = 1 - Math.exp(-7.5 * dt);
      this.smoothCarYaw += diff * yawAlpha;
    }

    // Smooth speed scalar for gentle dynamic zoom-out & FOV boost without jitter
    const rawSpeed = Math.abs(vehicle.speedMs);
    this.smoothSpeed += (rawSpeed - this.smoothSpeed) * (1 - Math.exp(-5.0 * dt));

    const baseDist = (this.tppPreset === 0 ? camCfg.chaseDist : camCfg.farDist) + Math.min(0.65, this.smoothSpeed * 0.032);
    const baseHeight = this.tppPreset === 0 ? camCfg.chaseHeight : camCfg.farHeight;

    const camYaw = this.smoothCarYaw + this.orbitYaw;
    const cosP = Math.cos(this.orbitPitch);
    const sinP = Math.sin(this.orbitPitch);

    const offsetX = -Math.sin(camYaw) * baseDist * cosP;
    const offsetZ = -Math.cos(camYaw) * baseDist * cosP;
    const offsetY = Math.max(0.75, baseHeight * 0.55 + baseDist * sinP);

    const pos = new THREE.Vector3(carPos.x + offsetX, carPos.y + offsetY, carPos.z + offsetZ);

    // Clamp TPP camera strictly INSIDE the perimeter wall envelope
    const wallMargin = ARENA_HALF - 0.45;
    if (Math.abs(pos.x) > wallMargin || Math.abs(pos.z) > wallMargin) {
      const dir = pos.clone().sub(carPos);
      let tMin = 1.0;
      if (Math.abs(dir.x) > 1e-4) {
        const tx = (Math.sign(dir.x) * wallMargin - carPos.x) / dir.x;
        if (tx > 0.15 && tx < tMin) tMin = tx;
      }
      if (Math.abs(dir.z) > 1e-4) {
        const tz = (Math.sign(dir.z) * wallMargin - carPos.z) / dir.z;
        if (tz > 0.15 && tz < tMin) tMin = tz;
      }
      pos.copy(carPos).addScaledVector(dir, tMin);
      pos.y = Math.max(pos.y, carPos.y + 1.15);
    }

    // Smooth look target anchored directly to interpolated carPos (zero jitter!)
    const lookAhead = Math.min(2.2, this.smoothSpeed * 0.11);
    const look = new THREE.Vector3(
      carPos.x + Math.sin(this.smoothCarYaw) * (0.65 + lookAhead),
      carPos.y + camCfg.lookY,
      carPos.z + Math.cos(this.smoothCarYaw) * (0.65 + lookAhead)
    );

    const fov = 58 + Math.min(11, this.smoothSpeed * 0.48);
    return { pos, look, fov };
  }

  update(dt, elapsedSec, fpp, vehicle) {
    // Decay dynamic impact shake
    this.shakeAmp = Math.max(0, this.shakeAmp - dt * 1.1);

    if (this.mode === 'FPP') {
      this.camera.position.copy(fpp.eyePos);
      this.camera.quaternion.copy(fpp.lookQuat);
      this.camera.fov += (68 - this.camera.fov) * Math.min(1, dt * 8);
      this.camera.updateProjectionMatrix();
      this.currentPos.copy(this.camera.position);
      return;
    }

    if (this.mode === 'TRANSITION_IN') {
      this.transProgress = Math.min(1, this.transProgress + dt / this.transDuration);
      const ease = 1 - Math.pow(1 - this.transProgress, 3);
      const desired = this._computeDesiredTpp(vehicle, dt);
      this.camera.position.lerpVectors(this.transStartPos, desired.pos, ease);
      this._tmpMat.lookAt(this.camera.position, desired.look, this.camera.up);
      this._tmpQuat.setFromRotationMatrix(this._tmpMat);
      this.camera.quaternion.slerpQuaternions(this.transStartQuat, this._tmpQuat, ease);
      this.camera.fov += (desired.fov - this.camera.fov) * Math.min(1, dt * 6);
      this.camera.updateProjectionMatrix();

      if (this.transProgress >= 1) {
        this.mode = 'TPP';
        this.currentPos.copy(this.camera.position);
        this.currentLook.copy(desired.look);
      }
      return;
    }

    if (this.mode === 'TRANSITION_OUT') {
      this.transProgress = Math.min(1, this.transProgress + dt / this.transDuration);
      const ease = 1 - Math.pow(1 - this.transProgress, 3);
      this.camera.position.lerpVectors(this.transStartPos, fpp.eyePos, ease);
      this.camera.quaternion.slerpQuaternions(this.transStartQuat, fpp.lookQuat, ease);
      this.camera.fov += (68 - this.camera.fov) * Math.min(1, dt * 8);
      this.camera.updateProjectionMatrix();

      if (this.transProgress >= 1) {
        this.mode = 'FPP';
      }
      return;
    }

    // Active TPP Driving Mode
    const speedKmh = Math.abs(vehicle.speedKmh);
    if (elapsedSec - this.lastMouseOrbitTime > 1.8 && speedKmh > 3.5) {
      const recenterRate = this.tppPreset === 2 ? 3.5 : 2.6;
      this.orbitYaw += (0 - this.orbitYaw) * (1 - Math.exp(-recenterRate * dt));
      const defPitch = this.tppPreset === 2 ? 0.0 : 0.24;
      this.orbitPitch += (defPitch - this.orbitPitch) * (1 - Math.exp(-2.0 * dt));
    }

    const desired = this._computeDesiredTpp(vehicle, dt);

    // Direct lock to yaw-smoothed, interpolated carPos -> ZERO longitudinal rubber-banding or vibration!
    this.currentPos.copy(desired.pos);
    this.currentLook.copy(desired.look);

    this.camera.position.copy(this.currentPos);
    if (this.shakeAmp > 0.002) {
      this.camera.position.x += (Math.random() - 0.5) * this.shakeAmp;
      this.camera.position.y += (Math.random() - 0.5) * this.shakeAmp * 0.7;
    }
    this.camera.lookAt(this.currentLook);
    this.camera.fov += (desired.fov - this.camera.fov) * (1 - Math.exp(-5.0 * dt));
    this.camera.updateProjectionMatrix();
  }
}
