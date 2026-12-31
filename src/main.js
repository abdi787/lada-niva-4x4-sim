import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { buildProvingGround } from './world/ProvingGround.js';
import { NivaVehicle } from './vehicle/NivaVehicle.js';
import { FppController } from './player/FppController.js';
import { CameraRig } from './camera/CameraRig.js';
import { NivaAudioEngine } from './audio/NivaAudioEngine.js';
import { NivaHud } from './ui/NivaHud.js';

/**
 * Decoupled Input Manager with FREE CURSOR (Desktop) + Full Multi-Touch Pointer Events (Mobile):
 * - Desktop: Hold LMB/RMB & drag (> 5px) to rotate camera; clean left-click raycasts car doors/hood/tailgate.
 * - Mobile:  Drag anywhere on canvas with one finger to rotate camera; single tap opens/closes car parts;
 *            independent simultaneous multi-touch virtual joystick, thumb-slide steering, pedals & handbrake!
 */
class InputManager {
  constructor(canvas) {
    this.canvas = canvas;
    this.down = new Set();
    this.justPressed = new Set();

    // Unified Pointer Events camera look & tap/click tracking (works for both mouse & touch!)
    this.lookPointerId = null;
    this.lookPointerType = 'mouse';
    this.lookBtn = -1;
    this.isDragging = false;
    this.downX = 0;
    this.downY = 0;
    this.lastX = 0;
    this.lastY = 0;
    this.cursorX = window.innerWidth * 0.5;
    this.cursorY = window.innerHeight * 0.5;
    this.cursorInside = false;
    this.mouseDX = 0;
    this.mouseDY = 0;
    this.pendingClick = null;

    // Mobile virtual multi-touch input state
    this.touchMoveX = 0;
    this.touchMoveY = 0;
    this.touchSprint = false;
    this.touchJumpPending = false;
    this.touchSteer = 0;       // -1 (right) .. +1 (left)
    this.touchGas = 0;         // 0 or 1
    this.touchBrake = 0;       // 0 or 1
    this.touchHandbrake = false;
    this.touchHorn = false;

    window.addEventListener('keydown', (e) => {
      if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) {
        e.preventDefault();
      }
      if (!this.down.has(e.code)) {
        this.justPressed.add(e.code);
      }
      this.down.add(e.code);
    });

    window.addEventListener('keyup', (e) => {
      this.down.delete(e.code);
    });

    window.addEventListener('blur', () => {
      this.resetAll();
    });

    this.canvas.addEventListener('contextmenu', (e) => e.preventDefault());

    this.canvas.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'mouse' && e.button !== 0 && e.button !== 2) return;
      if (this.lookPointerId !== null) return;
      this.lookPointerId = e.pointerId;
      this.lookPointerType = e.pointerType;
      this.lookBtn = e.button;
      this.isDragging = false;
      this.downX = e.clientX;
      this.downY = e.clientY;
      this.lastX = e.clientX;
      this.lastY = e.clientY;
      this.cursorX = e.clientX;
      this.cursorY = e.clientY;
      this.cursorInside = e.pointerType === 'mouse';
      try {
        this.canvas.setPointerCapture(e.pointerId);
      } catch {
        // Ignore if capture is unavailable
      }
    });

    window.addEventListener('pointermove', (e) => {
      if (e.pointerType === 'mouse') {
        this.cursorX = e.clientX;
        this.cursorY = e.clientY;
        this.cursorInside = e.target === this.canvas;
      }

      if (this.lookPointerId === e.pointerId) {
        const dx = e.clientX - this.lastX;
        const dy = e.clientY - this.lastY;
        this.lastX = e.clientX;
        this.lastY = e.clientY;
        const threshold = e.pointerType === 'touch' ? 9 : 5;
        if (!this.isDragging && Math.hypot(e.clientX - this.downX, e.clientY - this.downY) > threshold) {
          this.isDragging = true;
          this.canvas.classList.add('is-dragging');
        }
        if (this.isDragging) {
          const touchBoost = e.pointerType === 'touch' ? 1.45 : 1.0;
          this.mouseDX += dx * touchBoost;
          this.mouseDY += dy * touchBoost;
        }
      }
    });

    const releaseLookPointer = (e, cancelled = false) => {
      if (this.lookPointerId !== e.pointerId) return;
      const isCleanTap =
        !cancelled &&
        !this.isDragging &&
        (this.lookPointerType === 'touch' || (this.lookBtn === 0 && e.target === this.canvas));
      if (isCleanTap) {
        this.pendingClick = { x: e.clientX, y: e.clientY };
      }
      this.lookPointerId = null;
      this.isDragging = false;
      this.lookBtn = -1;
      this.canvas.classList.remove('is-dragging');
    };

    window.addEventListener('pointerup', (e) => releaseLookPointer(e, false));
    window.addEventListener('pointercancel', (e) => releaseLookPointer(e, true));
  }

  resetAll() {
    this.down.clear();
    this.lookPointerId = null;
    this.isDragging = false;
    this.touchMoveX = 0;
    this.touchMoveY = 0;
    this.touchSprint = false;
    this.touchSteer = 0;
    this.touchGas = 0;
    this.touchBrake = 0;
    this.touchHandbrake = false;
    this.touchHorn = false;
    this.canvas.classList.remove('is-dragging');
  }

  isDown(code) {
    return this.down.has(code);
  }

  wasJustPressed(code) {
    return this.justPressed.has(code);
  }

  consumeTouchJump() {
    const v = this.touchJumpPending;
    this.touchJumpPending = false;
    return v;
  }

  consumeMouse() {
    const dx = this.mouseDX;
    const dy = this.mouseDY;
    this.mouseDX = 0;
    this.mouseDY = 0;
    return { dx, dy };
  }

  consumeClick() {
    const c = this.pendingClick;
    this.pendingClick = null;
    return c;
  }

  endFrame() {
    this.justPressed.clear();
  }
}

/** Detect mobile / touch form factor & keep html.is-touch-ui synchronized on resize or first touch */
function setupFormFactorDetection() {
  const params = new URLSearchParams(window.location.search);
  const forceMobile = params.get('mobile') === '1';
  const forceDesktop = params.get('mobile') === '0';
  let sawTouch = false;

  const evaluate = () => {
    if (forceDesktop) {
      document.documentElement.classList.remove('is-touch-ui');
      return false;
    }
    const coarse = window.matchMedia('(pointer: coarse)').matches;
    const narrow = window.innerWidth <= 900 || window.innerHeight <= 520;
    const hasTouch = navigator.maxTouchPoints > 0 || 'ontouchstart' in window;
    const isTouchUi = forceMobile || sawTouch || coarse || (hasTouch && narrow) || window.innerWidth <= 820;
    document.documentElement.classList.toggle('is-touch-ui', isTouchUi);
    return isTouchUi;
  };

  evaluate();
  window.addEventListener('resize', evaluate);
  window.addEventListener('orientationchange', evaluate);
  window.addEventListener(
    'pointerdown',
    (e) => {
      if (e.pointerType === 'touch' && !sawTouch) {
        sawTouch = true;
        evaluate();
      }
    },
    { passive: true }
  );

  return evaluate;
}

/** Setup Fullscreen toggle button (Desktop + Mobile, standard + Safari webkit fallback) */
function setupFullscreenButton(btn, hud) {
  if (!btn) return;
  const labelEl = btn.querySelector('.btn-label');

  const getFsElement = () => document.fullscreenElement || document.webkitFullscreenElement || null;

  const syncState = () => {
    const active = Boolean(getFsElement());
    btn.classList.toggle('is-active', active);
    btn.setAttribute('aria-pressed', String(active));
    btn.setAttribute('aria-label', active ? 'Выйти из полного экрана' : 'Полный экран');
    btn.title = active ? 'Выйти из полного экрана' : 'Полный экран';
    if (labelEl) {
      labelEl.textContent = active ? 'ВЫХОД' : 'ЭКРАН';
    }
  };

  document.addEventListener('fullscreenchange', syncState);
  document.addEventListener('webkitfullscreenchange', syncState);
  syncState();

  btn.addEventListener('click', async (e) => {
    e.stopPropagation();
    const docEl = document.documentElement;
    const reqFs = docEl.requestFullscreen || docEl.webkitRequestFullscreen;
    const exitFs = document.exitFullscreen || document.webkitExitFullscreen;

    if (!reqFs) {
      hud.showToast('На iOS Safari: «Поделиться» → «На экран Домой» для полного экрана', 3.0);
      return;
    }

    try {
      if (getFsElement()) {
        await exitFs?.call(document);
      } else {
        await reqFs.call(docEl, { navigationUI: 'hide' });
        // Attempt landscape lock gracefully on mobile browsers that support it
        if (document.documentElement.classList.contains('is-touch-ui') && screen.orientation?.lock) {
          screen.orientation.lock('landscape').catch(() => {});
        }
      }
    } catch {
      hud.showToast('Полный экран ограничен этим браузером', 2.2);
    }
  });
}

/** Wire all Mobile Multi-Touch controls (Virtual Thumbstick, Thumb-Slide Steering, Pedals, Handbrake, Actions) */
function setupTouchControls(input, callbacks) {
  // 1. Virtual Thumbstick (FPP Walk & Auto-Sprint)
  const joyZone = document.getElementById('joy-zone');
  const joyBase = document.getElementById('joy-base');
  const joyKnob = document.getElementById('joy-knob');
  let joyPointerId = null;
  let joyCenterX = 0;
  let joyCenterY = 0;
  const maxRadius = 42;

  const updateStick = (clientX, clientY) => {
    let dx = clientX - joyCenterX;
    let dy = clientY - joyCenterY;
    const dist = Math.hypot(dx, dy);
    if (dist > maxRadius) {
      dx = (dx / dist) * maxRadius;
      dy = (dy / dist) * maxRadius;
    }
    const nx = dx / maxRadius;
    const ny = -dy / maxRadius; // Up on screen = +forward
    const mag = Math.min(1, dist / maxRadius);

    input.touchMoveX = Math.abs(nx) < 0.08 ? 0 : nx;
    input.touchMoveY = Math.abs(ny) < 0.08 ? 0 : ny;
    input.touchSprint = mag > 0.82;

    if (joyKnob) {
      joyKnob.style.transform = `translate3d(${dx.toFixed(1)}px, ${dy.toFixed(1)}px, 0)`;
    }
    if (joyBase) {
      joyBase.classList.toggle('is-sprint', input.touchSprint);
    }
  };

  const resetStick = () => {
    joyPointerId = null;
    input.touchMoveX = 0;
    input.touchMoveY = 0;
    input.touchSprint = false;
    if (joyKnob) joyKnob.style.transform = 'translate3d(0, 0, 0)';
    if (joyBase) {
      joyBase.classList.remove('is-active');
      joyBase.classList.remove('is-sprint');
    }
  };

  if (joyZone) {
    joyZone.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (joyPointerId !== null) return;
      joyPointerId = e.pointerId;
      const rect = joyBase.getBoundingClientRect();
      joyCenterX = rect.left + rect.width * 0.5;
      joyCenterY = rect.top + rect.height * 0.5;
      joyBase.classList.add('is-active');
      try {
        joyZone.setPointerCapture(e.pointerId);
      } catch {}
      updateStick(e.clientX, e.clientY);
    });

    joyZone.addEventListener('pointermove', (e) => {
      if (e.pointerId !== joyPointerId) return;
      e.preventDefault();
      updateStick(e.clientX, e.clientY);
    });

    const endJoy = (e) => {
      if (e.pointerId !== joyPointerId) return;
      resetStick();
    };
    joyZone.addEventListener('pointerup', endJoy);
    joyZone.addEventListener('pointercancel', endJoy);
  }

  // 2. Seamless Thumb-Slide Steering Pad (Left/Right large buttons)
  const steerPad = document.getElementById('steer-pad');
  const btnSteerLeft = document.getElementById('btn-steer-left');
  const btnSteerRight = document.getElementById('btn-steer-right');
  const activeSteerPointers = new Map(); // pointerId -> +1 (left) or -1 (right)

  const syncSteerVisuals = () => {
    let steerSum = 0;
    for (const dir of activeSteerPointers.values()) steerSum += dir;
    input.touchSteer = Math.max(-1, Math.min(1, steerSum));
    if (btnSteerLeft) btnSteerLeft.classList.toggle('is-pressed', input.touchSteer > 0);
    if (btnSteerRight) btnSteerRight.classList.toggle('is-pressed', input.touchSteer < 0);
  };

  const evalSteerSide = (clientX) => {
    const rect = steerPad.getBoundingClientRect();
    const midX = rect.left + rect.width * 0.5;
    return clientX <= midX ? 1 : -1; // +1 = Left, -1 = Right
  };

  if (steerPad) {
    steerPad.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      activeSteerPointers.set(e.pointerId, evalSteerSide(e.clientX));
      try {
        steerPad.setPointerCapture(e.pointerId);
      } catch {}
      syncSteerVisuals();
    });

    steerPad.addEventListener('pointermove', (e) => {
      if (!activeSteerPointers.has(e.pointerId)) return;
      e.preventDefault();
      activeSteerPointers.set(e.pointerId, evalSteerSide(e.clientX));
      syncSteerVisuals();
    });

    const endSteer = (e) => {
      if (!activeSteerPointers.has(e.pointerId)) return;
      activeSteerPointers.delete(e.pointerId);
      syncSteerVisuals();
    };
    steerPad.addEventListener('pointerup', endSteer);
    steerPad.addEventListener('pointercancel', endSteer);
  }

  // Helper for holdable multi-touch buttons (Gas, Brake, Handbrake, Horn)
  const bindHoldButton = (id, onChange) => {
    const el = document.getElementById(id);
    if (!el) return;
    const activeIds = new Set();

    const sync = () => {
      const pressed = activeIds.size > 0;
      el.classList.toggle('is-pressed', pressed);
      onChange(pressed);
    };

    el.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      activeIds.add(e.pointerId);
      try {
        el.setPointerCapture(e.pointerId);
      } catch {}
      sync();
    });

    const release = (e) => {
      if (!activeIds.has(e.pointerId)) return;
      activeIds.delete(e.pointerId);
      sync();
    };
    el.addEventListener('pointerup', release);
    el.addEventListener('pointercancel', release);
  };

  bindHoldButton('btn-gas', (down) => { input.touchGas = down ? 1 : 0; });
  bindHoldButton('btn-brake', (down) => { input.touchBrake = down ? 1 : 0; });
  bindHoldButton('btn-handbrake', (down) => { input.touchHandbrake = down; });
  bindHoldButton('btn-touch-horn', (down) => { input.touchHorn = down; });

  // Tap buttons (Jump, Enter, Secondary Hood/Tailgate, Exit, Camera, Lights, 4H/4L)
  const bindTapButton = (id, onTap) => {
    const el = document.getElementById(id);
    if (!el) return;
    el.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      el.classList.add('is-pressed');
      onTap();
    });
    const clear = () => el.classList.remove('is-pressed');
    el.addEventListener('pointerup', clear);
    el.addEventListener('pointercancel', clear);
    el.addEventListener('pointerleave', clear);
  };

  bindTapButton('touch-jump-btn', () => { input.touchJumpPending = true; });
  bindTapButton('touch-enter-btn', () => callbacks.onEnterCar());
  bindTapButton('touch-secondary-btn', () => callbacks.onSecondaryInteract());
  bindTapButton('btn-touch-exit', () => callbacks.onExitCar());
  bindTapButton('btn-touch-cam', () => callbacks.onCycleCamera());
  bindTapButton('btn-touch-lights', () => callbacks.onToggleLights());
  bindTapButton('btn-touch-4x4', () => callbacks.onToggleTransferCase());

  window.addEventListener('blur', () => {
    resetStick();
    activeSteerPointers.clear();
    syncSteerVisuals();
  });
}

async function main() {
  const canvas = document.getElementById('sim-canvas');
  const loadStatus = document.getElementById('load-status');
  const startBtn = document.getElementById('start-btn');
  const muteBtn = document.getElementById('mute-btn');
  const resetBtn = document.getElementById('reset-btn');
  const fullscreenBtn = document.getElementById('fullscreen-btn');
  startBtn.disabled = true;

  setupFormFactorDetection();

  // 1. High-Fidelity Three.js Renderer (ACESFilmic + PCFSoftShadowMap + sRGB)
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.04;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(68, window.innerWidth / window.innerHeight, 0.08, 1200);

  // 2. Initialize Rapier3D WASM Physics World
  loadStatus.textContent = 'Инициализация физического движка Rapier3D...';
  await RAPIER.init();
  const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });

  // 3. Build 400m x 400m Flat Concrete Proving Ground with 3m Perimeter Walls
  loadStatus.textContent = 'Построение полигона 400×400м (высота стен 3м)...';
  const arena = buildProvingGround(scene, renderer, world, RAPIER);

  // 4. Audio Engine, HUD, Input, Camera Rig & FPP Player
  const audio = new NivaAudioEngine();
  const hud = new NivaHud();
  const input = new InputManager(canvas);
  const cameraRig = new CameraRig(camera);

  setupFullscreenButton(fullscreenBtn, hud);

  // Spawn player 3.4m to the front-left of the Lada Niva looking right at our gleaming white Niva!
  const fpp = new FppController(new THREE.Vector3(3.15, 0, 2.35), Math.atan2(3.15, 2.35));

  // 5. Load Our Blender Lada Niva 4x4 GLB & Setup 4x4 Physics
  loadStatus.textContent = 'Загрузка 3D-модели Lada Niva 4x4 (GLB)...';
  const vehicle = new NivaVehicle(scene, world, RAPIER, audio);
  await vehicle.init(new THREE.Vector3(0, 0, 0), 0);

  // Pre-settle physics cleanly for 90 ticks so Niva sits motionless at exact static ride height!
  for (let i = 0; i < 90; i++) {
    vehicle.stepPhysics(1 / 60, { active: false, gas: 0, brake: 0, steer: 0, handbrake: true }, null);
    world.step();
  }
  vehicle.snapInterpolation();
  vehicle.syncVisuals(0.016, 1.0);
  arena.syncDynamicProps();

  loadStatus.textContent = 'Готово! Полигон 400×400м · ВАЗ-21214 1.7i 4×4 загружена.';
  startBtn.disabled = false;

  // Game State Machine
  let started = false;
  let paused = true;
  let inCar = false;
  let doorCloseTimer = 0;
  let latestInteraction = null;

  async function enterPlayMode() {
    await audio.init();
    started = true;
    paused = false;
    hud.setPaused(false, true);
  }

  startBtn.addEventListener('click', () => enterPlayMode());

  // 3D Raycaster for clicking/tapping doors, hood, tailgate & fuel door directly!
  const raycaster = new THREE.Raycaster();
  const pointerNdc = new THREE.Vector2();
  let hoveredPart = null;

  function pickAtScreenPoint(clientX, clientY) {
    const rect = canvas.getBoundingClientRect();
    pointerNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    pointerNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    raycaster.setFromCamera(pointerNdc, camera);
    return vehicle.pickInteractivePart(raycaster);
  }

  function syncMuteButton() {
    const muted = audio.muted;
    muteBtn.classList.toggle('is-muted', muted);
    muteBtn.setAttribute('aria-pressed', String(muted));
    const lbl = muteBtn.querySelector('.btn-label');
    if (lbl) lbl.textContent = muted ? 'ЗВУК: ВЫКЛ' : 'ЗВУК: ВКЛ';
  }

  muteBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    audio.setMuted(!audio.muted);
    syncMuteButton();
  });

  function resetVehicleToCenter() {
    vehicle.resetToCenter();
    hud.showToast(`${vehicle.spec.name} возвращена в центр полигона`);
  }

  let isSwitchingCar = false;
  async function selectVehicle(specId) {
    if (isSwitchingCar || vehicle.spec.id === specId) return;
    isSwitchingCar = true;
    try {
      const targetName = specId === 'vaz2108' ? 'ВАЗ-2108 Rally' : 'Lada Niva 4x4';
      hud.showToast(`Загрузка ${targetName}...`, 4.0);
      await vehicle.switchVehicle(specId, new THREE.Vector3(0, 0, 0), 0, inCar);
      hud.syncVehicleSpec(vehicle.spec);
      if (!inCar) {
        fpp.position.set(3.25, 0, 2.45);
        fpp.yaw = Math.atan2(3.25, 2.45);
        fpp.pitch = -0.05;
      } else {
        cameraRig.yawInitialized = false;
      }
      hud.showToast(`${vehicle.spec.name} · ${vehicle.spec.subtitle}`, 2.4);
    } catch (err) {
      console.error('Switch vehicle failed:', err);
      hud.showToast(`Ошибка загрузки модели: ${err.message}`, 3.0);
    } finally {
      isSwitchingCar = false;
    }
  }
  hud.onSelectVehicle = (id) => selectVehicle(id);
  hud.syncVehicleSpec(vehicle.spec);

  resetBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    resetVehicleToCenter();
  });

  function triggerEnterVehicle() {
    if (inCar || cameraRig.mode !== 'FPP') return;
    inCar = true;
    input.touchMoveX = 0;
    input.touchMoveY = 0;
    input.touchSprint = false;
    vehicle.setDriverDoorOpen(true);
    doorCloseTimer = 0.44;
    cameraRig.startEnterTransition();
    if (!vehicle.engineRunning) {
      vehicle.startEngine();
    }
    hud.showToast(`За рулём ${vehicle.spec.name} · Камера TPP`);
  }

  function triggerExitVehicle() {
    if (!inCar || cameraRig.mode !== 'TPP') return;
    if (Math.abs(vehicle.speedKmh) > 14) {
      hud.showToast('Сначала притормози (< 14 км/ч), чтобы выйти');
      return;
    }
    inCar = false;
    input.touchGas = 0;
    input.touchBrake = 0;
    input.touchSteer = 0;
    input.touchHandbrake = false;
    input.touchHorn = false;
    vehicle.setDriverDoorOpen(true);
    doorCloseTimer = 0.48;
    fpp.placeBesideVehicle(vehicle, true);
    cameraRig.startExitTransition();
    audio.setHorn(false);
    hud.showToast('Выход из машины · Пеший режим FPP');
  }

  setupTouchControls(input, {
    onEnterCar: () => triggerEnterVehicle(),
    onExitCar: () => triggerExitVehicle(),
    onSecondaryInteract: () => {
      if (!latestInteraction) return;
      if (latestInteraction.type === 'HOOD') vehicle.toggleHood();
      else if (latestInteraction.type === 'TAILGATE') vehicle.toggleTailgate();
    },
    onCycleCamera: () => {
      const lbl = cameraRig.cycleTppPreset();
      hud.showToast(`Камера: ${lbl}`);
    },
    onToggleLights: () => {
      vehicle.toggleHeadlights();
      hud.showToast(vehicle.headlightsOn ? 'Фары: ВКЛ' : 'Фары: ВЫКЛ');
    },
    onToggleTransferCase: () => {
      if (vehicle.toggleTransferCase()) {
        hud.showToast(vehicle.lowRange ? 'Раздатка: 4L (Пониженная 2.135)' : 'Раздатка: 4H (Повышенная 1.20)');
      }
    },
  });

  window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
  });

  // Expose lightweight runtime diagnostics handle for live verification
  window.__nivaSim = {
    getState: () => ({
      started,
      paused,
      inCar,
      vehicleId: vehicle.spec.id,
      vehicleName: vehicle.spec.name,
      touchUi: document.documentElement.classList.contains('is-touch-ui'),
      fullscreen: Boolean(document.fullscreenElement || document.webkitFullscreenElement),
      cameraMode: cameraRig.mode,
      tppPreset: cameraRig.tppPreset,
      playerPos: fpp.position.toArray().map((n) => +n.toFixed(2)),
      carPos: vehicle.getPosition().toArray().map((n) => +n.toFixed(2)),
      speedKmh: +vehicle.speedKmh.toFixed(1),
      rpm: Math.round(vehicle.rpm),
      gear: vehicle.gear,
      engineRunning: vehicle.engineRunning,
      lowRange: vehicle.lowRange,
      diffLock: vehicle.diffLock,
      headlightsOn: vehicle.headlightsOn,
      wipersOn: vehicle.wipersOn,
      hoodOpen: vehicle.hoodOpen,
      tailgateOpen: vehicle.tailgateOpen,
      audioReady: audio.ready,
    }),
    startNoLock: () => enterPlayMode(),
    enterCar: () => triggerEnterVehicle(),
    exitCar: () => triggerExitVehicle(),
    setCameraPreset: (p) => { cameraRig.tppPreset = p; },
    resetCar: () => resetVehicleToCenter(),
    switchCar: (id) => selectVehicle(id),
  };

  // Fixed-timestep 60 Hz Physics Accumulator Loop
  const FIXED_DT = 1 / 60;
  let accumulator = 0;
  let prevTime = performance.now();
  let elapsedSec = 0;

  function animate(now) {
    requestAnimationFrame(animate);
    const frameDt = Math.min(0.05, (now - prevTime) / 1000);
    prevTime = now;
    elapsedSec += frameDt;

    // Pause / Garage toggle with Escape
    if (input.wasJustPressed('Escape')) {
      if (hud.garageOpen) {
        hud.setGarageOpen(false);
      } else if (started) {
        paused = !paused;
        hud.setPaused(paused, true);
        if (paused) {
          hud.setCursorTooltip(false);
          canvas.classList.remove('is-clickable');
        }
      }
    }

    // Quick mute toggle (V) & Car Reset (R)
    if (started && !paused && input.wasJustPressed('KeyV')) {
      audio.setMuted(!audio.muted);
      syncMuteButton();
      hud.showToast(audio.muted ? 'Звук выключен' : 'Звук включён');
    }
    if (started && !paused && input.wasJustPressed('KeyR')) {
      resetVehicleToCenter();
    }

    // Choreographed driver door auto-close after entering/exiting
    if (doorCloseTimer > 0) {
      doorCloseTimer -= frameDt;
      if (doorCloseTimer <= 0) {
        vehicle.setDriverDoorOpen(false);
      }
    }

    const { dx, dy } = input.consumeMouse();
    const clickEvt = input.consumeClick();
    let interaction = null;

    if (!paused && !hud.garageOpen) {
      // Desktop hover highlight & click / mobile tap interaction with doors, hood, tailgate & fuel door!
      if (!input.isDragging && input.cursorInside) {
        hoveredPart = pickAtScreenPoint(input.cursorX, input.cursorY);
        canvas.classList.toggle('is-clickable', Boolean(hoveredPart));
        if (hoveredPart) {
          hud.setCursorTooltip(true, hoveredPart.label, input.cursorX, input.cursorY);
        } else {
          hud.setCursorTooltip(false);
        }
      } else {
        hoveredPart = null;
        canvas.classList.remove('is-clickable');
        hud.setCursorTooltip(false);
      }

      if (clickEvt) {
        const clickedPart = pickAtScreenPoint(clickEvt.x, clickEvt.y);
        if (clickedPart) {
          clickedPart.toggle();
          hud.showToast(clickedPart.label, 1.5);
        }
      }

      if (!inCar && cameraRig.mode === 'FPP') {
        // --- FPP WALKING MODE ---
        fpp.applyMouseDelta(dx, dy, 0.0036);
        fpp.update(frameDt, input, vehicle, audio);
        interaction = fpp.getNearbyInteraction(vehicle);
        latestInteraction = interaction;

        if (interaction && (input.wasJustPressed('KeyF') || (interaction.type === 'ENTER' && input.wasJustPressed('KeyE')))) {
          triggerEnterVehicle();
        } else if (interaction && interaction.type === 'HOOD' && input.wasJustPressed('KeyG')) {
          vehicle.toggleHood();
        } else if (interaction && interaction.type === 'TAILGATE' && input.wasJustPressed('KeyY')) {
          vehicle.toggleTailgate();
        } else if (input.wasJustPressed('KeyG') && fpp.position.distanceTo(vehicle.getPosition()) < 4.5) {
          vehicle.toggleHood();
        } else if (input.wasJustPressed('KeyY') && fpp.position.distanceTo(vehicle.getPosition()) < 4.5) {
          vehicle.toggleTailgate();
        }
      } else if (inCar) {
        // --- DRIVING TPP / CABIN MODE ---
        latestInteraction = null;
        if (dx !== 0 || dy !== 0) {
          cameraRig.applyTppMouseDelta(dx, dy, elapsedSec);
        }

        if (input.wasJustPressed('KeyF')) {
          triggerExitVehicle();
        }
        if (input.wasJustPressed('KeyC')) {
          const lbl = cameraRig.cycleTppPreset();
          hud.showToast(`Камера: ${lbl}`);
        }
        if (input.wasJustPressed('KeyL')) {
          vehicle.toggleHeadlights();
          hud.showToast(vehicle.headlightsOn ? 'Фары: ВКЛ' : 'Фары: ВЫКЛ');
        }
        if (input.wasJustPressed('KeyZ')) {
          vehicle.toggleBlinker(1);
        }
        if (input.wasJustPressed('KeyX')) {
          vehicle.toggleBlinker(-1);
        }
        if (input.wasJustPressed('KeyK')) {
          vehicle.toggleWipers();
          hud.showToast(vehicle.wipersOn ? 'Дворники: ВКЛ' : 'Дворники: ВЫКЛ');
        }
        if (input.wasJustPressed('KeyT')) {
          if (vehicle.toggleTransferCase()) {
            hud.showToast(vehicle.lowRange ? 'Раздатка: 4L (Пониженная 2.135)' : 'Раздатка: 4H (Повышенная 1.20)');
          } else {
            hud.showToast('У ВАЗ-2108 передний привод (FWD Rally)');
          }
        }
        if (input.wasJustPressed('KeyB')) {
          if (vehicle.toggleDiffLock()) {
            hud.showToast(vehicle.diffLock ? 'Межосевой дифференциал: ЗАБЛОКИРОВАН' : 'Межосевой дифференциал: СВОБОДЕН');
          } else {
            hud.showToast('У ВАЗ-2108 нет межосевой блокировки');
          }
        }
        if (input.wasJustPressed('KeyM')) {
          vehicle.toggleManualMode();
          hud.showToast(vehicle.manualMode ? 'КПП: Механическая (E↑ / Q↓)' : 'КПП: Автоматическая');
        }
        if (input.wasJustPressed('KeyE')) vehicle.shiftUp();
        if (input.wasJustPressed('KeyQ')) vehicle.shiftDown();
        if (input.wasJustPressed('KeyI')) {
          vehicle.toggleIgnition();
          hud.showToast(vehicle.engineRunning || vehicle.crankingTimer > 0 ? 'Зажигание: СТАРТ' : 'Двигатель заглушен');
        }
        if (input.wasJustPressed('KeyG')) vehicle.toggleHood();
        if (input.wasJustPressed('KeyY')) vehicle.toggleTailgate();

        audio.setHorn(input.isDown('KeyH') || input.touchHorn);
      }
    } else {
      audio.setHorn(false);
    }

    // Combined Keyboard + Mobile Multi-Touch Driving Input Packet
    const kbGas = (input.isDown('KeyW') || input.isDown('ArrowUp')) ? 1 : 0;
    const kbBrake = (input.isDown('KeyS') || input.isDown('ArrowDown')) ? 1 : 0;
    const kbSteer =
      ((input.isDown('KeyA') || input.isDown('ArrowLeft')) ? 1 : 0) -
      ((input.isDown('KeyD') || input.isDown('ArrowRight')) ? 1 : 0);

    const activeDriving = !paused && !hud.garageOpen && inCar;
    const drivingControls = {
      active: activeDriving,
      gas: Math.max(kbGas, input.touchGas),
      brake: Math.max(kbBrake, input.touchBrake),
      steer: THREE.MathUtils.clamp(kbSteer + input.touchSteer, -1, 1),
      handbrake: input.isDown('Space') || input.touchHandbrake,
    };

    // Fixed 60 Hz physics step with Glenn Fiedler prev/curr state capture for silky 120/144Hz interpolation!
    accumulator += frameDt;
    let steps = 0;
    while (accumulator >= FIXED_DT && steps < 4) {
      vehicle.capturePrevState();
      vehicle.stepPhysics(FIXED_DT, drivingControls, cameraRig);
      world.step();
      vehicle.captureCurrState();
      accumulator -= FIXED_DT;
      steps++;
    }
    const alpha = THREE.MathUtils.clamp(accumulator / FIXED_DT, 0, 1);

    // Sync interpolated visuals, dynamic cones, tracking sun shadows, camera rig, audio, and HUD
    vehicle.syncVisuals(frameDt, alpha);
    arena.syncDynamicProps();
    arena.updateShadowTarget(inCar ? vehicle.getRenderedPosition() : fpp.position);

    // Update FPP eye position smoothly even while paused on start screen so live scene is framed beautifully!
    if (paused && !started) {
      fpp.update(0, { isDown: () => false, wasJustPressed: () => false }, vehicle, null);
    }
    cameraRig.update(frameDt, elapsedSec, fpp, vehicle);

    // Continuous Web Audio synthesizer (with real vehicle profile + 3D distance attenuation)
    const listenerDist = camera.position.distanceTo(vehicle.getPosition());
    audio.updateVehicleAudio({
      rpm: vehicle.rpm,
      throttle: vehicle.throttle,
      load: vehicle.engineLoad,
      running: vehicle.engineRunning,
      cranking: vehicle.crankingTimer > 0,
      speedKmh: vehicle.speedKmh,
      lowRange: vehicle.lowRange,
      diffLock: vehicle.diffLock,
      inCabin: cameraRig.isInsideCabin(),
      listenerDist,
      tireSlip: vehicle.tireSlip,
      groundedRatio: vehicle.groundedRatio,
      rpmScale: vehicle.spec.audioRpmScale ?? 1.0,
      hasTransferWhine: vehicle.spec.audioHasTransferWhine ?? true,
    });

    hud.update(frameDt, {
      modeLabel: cameraRig.getPresetLabel(),
      inCar,
      interaction,
      vehicle,
      paused,
      started,
    });

    renderer.render(scene, camera);
    input.endFrame();
  }

  requestAnimationFrame(animate);
}

main().catch((err) => {
  console.error('Fatal init error:', err);
  const el = document.getElementById('load-status');
  if (el) el.textContent = `Ошибка загрузки: ${err.message}`;
});
