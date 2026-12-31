import * as THREE from 'three';
import { ARENA_HALF } from '../world/ProvingGround.js';

/**
 * First-Person Perspective (FPP) Character Controller inside the 50m x 50m Proving Ground.
 * - Authentic human eye height (1.68m — looking slightly across the 1.64m Lada Niva roof)
 * - Smooth sliding collision against the 3m perimeter walls AND the Lada Niva's live oriented bounding box
 * - Walk / Sprint / Jump with dual-harmonic headbob synchronized to procedural concrete footsteps
 * - Contextual interaction detector for entering Niva, opening hood, or opening tailgate
 */
export class FppController {
  constructor(startPos = new THREE.Vector3(3.2, 0, 1.4), startYaw = Math.PI * 0.62) {
    this.position = startPos.clone(); // Feet position on ground (y = 0)
    this.velocityY = 0;
    this.grounded = true;

    this.yaw = startYaw;
    this.pitch = -0.05;
    this.eyeHeight = 1.68;
    this.radius = 0.42;

    this.walkSpeed = 3.5;
    this.sprintSpeed = 6.3;
    this.jumpSpeed = 4.9;
    this.gravity = 14.2;

    this.bobPhase = 0;
    this.bobAmp = 0;
    this.lastStepHalf = 0;
    this.stepSide = 0;

    this.eyePos = new THREE.Vector3();
    this.lookQuat = new THREE.Quaternion();
    this._euler = new THREE.Euler(0, 0, 0, 'YXZ');
    this._fwd = new THREE.Vector3();
    this._right = new THREE.Vector3();
    this._move = new THREE.Vector3();
    this._local = new THREE.Vector3();
  }

  applyMouseDelta(dx, dy, sensitivity = 0.0021) {
    this.yaw -= dx * sensitivity;
    this.pitch = THREE.MathUtils.clamp(this.pitch - dy * sensitivity, -1.42, 1.42);
  }

  /** Place player cleanly beside the driver door when exiting the active vehicle */
  placeBesideVehicle(vehicle, preferLeft = true) {
    const carPos = vehicle.getPosition();
    const carQuat = vehicle.getQuaternion();
    const sideDist = vehicle.spec?.doorSideOffset ?? 1.55;
    const sideOffset = new THREE.Vector3(preferLeft ? sideDist : -sideDist, 0, 0.05).applyQuaternion(carQuat);
    const target = carPos.clone().add(sideOffset);
    target.y = 0;

    // If preferred side is blocked by perimeter wall, try opposite side!
    const limit = ARENA_HALF - this.radius - 0.15;
    if (Math.abs(target.x) > limit || Math.abs(target.z) > limit) {
      const altOffset = new THREE.Vector3(preferLeft ? -sideDist : sideDist, 0, 0.05).applyQuaternion(carQuat);
      target.copy(carPos).add(altOffset);
      target.x = THREE.MathUtils.clamp(target.x, -limit, limit);
      target.z = THREE.MathUtils.clamp(target.z, -limit, limit);
    }
    this.position.set(target.x, 0, target.z);
    this.velocityY = 0;
    this.grounded = true;

    // Face smoothly toward the car slightly forward
    const toCar = new THREE.Vector3(carPos.x - target.x, 0, carPos.z - target.z);
    this.yaw = Math.atan2(-toCar.x, -toCar.z);
    this.pitch = -0.06;
  }

  update(dt, input, vehicle, audio) {
    const touchMoveX = input.touchMoveX || 0;
    const touchMoveY = input.touchMoveY || 0;
    const isSprinting =
      input.isDown('ShiftLeft') || input.isDown('ShiftRight') || Boolean(input.touchSprint);
    const speed = isSprinting ? this.sprintSpeed : this.walkSpeed;

    // Horizontal forward / right vectors from yaw
    this._fwd.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    this._right.set(Math.cos(this.yaw), 0, -Math.sin(this.yaw));

    this._move.set(0, 0, 0);
    if (input.isDown('KeyW') || input.isDown('ArrowUp')) this._move.add(this._fwd);
    if (input.isDown('KeyS') || input.isDown('ArrowDown')) this._move.sub(this._fwd);
    if (input.isDown('KeyD') || input.isDown('ArrowRight')) this._move.add(this._right);
    if (input.isDown('KeyA') || input.isDown('ArrowLeft')) this._move.sub(this._right);

    // Smooth analog mobile virtual thumbstick input
    if (Math.abs(touchMoveY) > 0.04) {
      this._move.addScaledVector(this._fwd, touchMoveY);
    }
    if (Math.abs(touchMoveX) > 0.04) {
      this._move.addScaledVector(this._right, touchMoveX);
    }

    const moveMag = this._move.length();
    const isMoving = moveMag > 0.04;
    if (isMoving) {
      const clampedMag = Math.min(1, moveMag);
      this._move.divideScalar(moveMag).multiplyScalar(speed * clampedMag * dt);
    }

    // Separate-axis sliding collision (zero wall/car sticking!)
    const nextX = this.position.x + this._move.x;
    if (!this._collidesAt(nextX, this.position.z, vehicle)) {
      this.position.x = nextX;
    }
    const nextZ = this.position.z + this._move.z;
    if (!this._collidesAt(this.position.x, nextZ, vehicle)) {
      this.position.z = nextZ;
    }

    // Push player gently out if the rolling car nudges them
    this._resolveCarOverlap(vehicle);

    // Jump & gravity (Keyboard Space or Mobile Jump Button)
    if (this.grounded && (input.wasJustPressed('Space') || Boolean(input.consumeTouchJump?.()))) {
      this.velocityY = this.jumpSpeed;
      this.grounded = false;
    }
    if (!this.grounded) {
      this.velocityY -= this.gravity * dt;
      this.position.y += this.velocityY * dt;
      if (this.position.y <= 0) {
        this.position.y = 0;
        if (this.velocityY < -2.5 && audio) {
          audio.playFootstep(true, 0);
        }
        this.velocityY = 0;
        this.grounded = true;
      }
    }

    // Headbob + synchronized concrete footsteps
    const targetAmp = isMoving && this.grounded ? (isSprinting ? 0.062 : 0.036) : 0;
    this.bobAmp += (targetAmp - this.bobAmp) * Math.min(1, dt * 12);

    if (isMoving && this.grounded) {
      const freq = isSprinting ? 11.4 : 7.8;
      this.bobPhase += dt * freq;
      const halfStep = Math.floor((this.bobPhase + Math.PI * 0.5) / Math.PI);
      if (halfStep !== this.lastStepHalf) {
        this.lastStepHalf = halfStep;
        this.stepSide = 1 - this.stepSide;
        if (audio) audio.playFootstep(isSprinting, this.stepSide);
      }
    }

    const bobY = Math.sin(this.bobPhase * 2) * this.bobAmp * 0.55;
    const bobX = Math.cos(this.bobPhase) * this.bobAmp * 0.4;

    this.eyePos.set(
      this.position.x + this._right.x * bobX,
      this.position.y + this.eyeHeight + bobY,
      this.position.z + this._right.z * bobX
    );

    this._euler.set(this.pitch, this.yaw, 0, 'YXZ');
    this.lookQuat.setFromEuler(this._euler);
  }

  _collidesAt(x, z, vehicle) {
    // 1. 50m x 50m perimeter walls
    const lim = ARENA_HALF - this.radius - 0.04;
    if (x < -lim || x > lim || z < -lim || z > lim) return true;

    // 2. Oriented bounding box of the active vehicle
    if (!vehicle) return false;
    const carPos = vehicle.getPosition();
    const invQ = vehicle.getQuaternion().clone().invert();
    this._local.set(x - carPos.x, 0, z - carPos.z).applyQuaternion(invQ);
    const halfW = (vehicle.spec?.bodyHalfW ?? 0.89) + this.radius;
    const halfL = (vehicle.spec?.bodyHalfL ?? 1.90) + this.radius;
    return Math.abs(this._local.x) < halfW && Math.abs(this._local.z) < halfL;
  }

  _resolveCarOverlap(vehicle) {
    if (!vehicle) return;
    const carPos = vehicle.getPosition();
    const q = vehicle.getQuaternion();
    const invQ = q.clone().invert();
    const loc = new THREE.Vector3(this.position.x - carPos.x, 0, this.position.z - carPos.z).applyQuaternion(invQ);
    const halfW = (vehicle.spec?.bodyHalfW ?? 0.90) + this.radius + 0.01;
    const halfL = (vehicle.spec?.bodyHalfL ?? 1.91) + this.radius + 0.01;
    if (Math.abs(loc.x) < halfW && Math.abs(loc.z) < halfL) {
      const dx = halfW - Math.abs(loc.x);
      const dz = halfL - Math.abs(loc.z);
      if (dx < dz) {
        loc.x = Math.sign(loc.x || 1) * (halfW + 0.02);
      } else {
        loc.z = Math.sign(loc.z || 1) * (halfL + 0.02);
      }
      loc.applyQuaternion(q);
      const lim = ARENA_HALF - this.radius - 0.05;
      this.position.x = THREE.MathUtils.clamp(carPos.x + loc.x, -lim, lim);
      this.position.z = THREE.MathUtils.clamp(carPos.z + loc.z, -lim, lim);
    }
  }

  /**
   * Returns nearby contextual interaction prompts when standing near the Lada Niva in FPP.
   */
  getNearbyInteraction(vehicle) {
    if (!vehicle) return null;
    const carPos = vehicle.getPosition();
    const invQ = vehicle.getQuaternion().clone().invert();
    const loc = new THREE.Vector3(this.position.x - carPos.x, 0, this.position.z - carPos.z).applyQuaternion(invQ);

    // Distance to driver or passenger door zone
    const nearLeftDoor = Math.hypot(loc.x - 1.25, loc.z - 0.0) < 1.85;
    const nearRightDoor = Math.hypot(loc.x + 1.25, loc.z - 0.0) < 1.85;
    const nearHood = Math.hypot(loc.x, loc.z - 2.15) < 1.55;
    const nearTailgate = Math.hypot(loc.x, loc.z + 2.15) < 1.55;
    const withinGeneral = Math.hypot(loc.x, loc.z) < 3.4;

    if (nearLeftDoor || nearRightDoor) {
      return {
        type: 'ENTER',
        label: `Сесть за руль ${vehicle.spec?.name || 'машины'}`,
        key: 'F',
        secondary: null,
      };
    }
    if (nearHood) {
      return {
        type: 'HOOD',
        label: vehicle.hoodOpen ? 'Закрыть капот' : `Открыть капот (${vehicle.spec?.engineLabel || ''})`,
        key: 'G',
        secondary: withinGeneral ? { key: 'F', label: 'Сесть в машину' } : null,
      };
    }
    if (nearTailgate) {
      return {
        type: 'TAILGATE',
        label: vehicle.tailgateOpen ? 'Закрыть багажник' : 'Открыть дверь багажника',
        key: 'Y',
        secondary: withinGeneral ? { key: 'F', label: 'Сесть в машину' } : null,
      };
    }
    if (withinGeneral) {
      return {
        type: 'ENTER',
        label: `Сесть в ${vehicle.spec?.name || 'машину'}`,
        key: 'F',
        secondary: null,
      };
    }
    return null;
  }
}
