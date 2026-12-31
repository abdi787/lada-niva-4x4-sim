import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { VEHICLE_SPECS, sampleSpecTorque } from './vehicleSpecs.js';

/**
 * Multi-Vehicle Rapier3D Raycast Physics & Visual Controller
 * Supports seamless live switching between:
 * - 'niva':    Lada Niva 4x4 (VAZ-21214, 1.7i 8V, Permanent 4WD 4H/4L + Diff-Lock)
 * - 'vaz2108': VAZ-2108 Rally (Group A, 1.6 16V, Lightened FWD Tarmac Rally)
 */
export class NivaVehicle {
  constructor(scene, world, RAPIER, audio, initialId = 'niva') {
    this.scene = scene;
    this.world = world;
    this.RAPIER = RAPIER;
    this.audio = audio;

    this.spec = VEHICLE_SPECS[initialId] || VEHICLE_SPECS.niva;
    this.loader = new GLTFLoader();
    this.modelCache = new Map(); // id -> cloned-source gltf.scene

    this.chassisGroup = new THREE.Group();
    this.chassisGroup.name = 'Vehicle_ChassisGroup';
    this.scene.add(this.chassisGroup);

    // Active GLB node references
    this.visualRoot = null;
    this.nodes = {};
    this.baseQuats = {};
    this.basePos = {};
    this.lightMats = {
      headlight: [],
      brake: [],
      reverse: [],
      amberL: [],
      amberR: [],
      drl: [],
    };
    this.headlightSpots = [];
    this.headlightTargets = [];

    // Rapier objects
    this.chassisBody = null;
    this.vehicleController = null;
    this._colliders = [];

    // Drivetrain & engine simulation state
    this.engineRunning = false;
    this.crankingTimer = 0;
    this.rpm = 0;
    this.throttle = 0;
    this.brakeInput = 0;
    this.handbrake = false;
    this.engineLoad = 0.15;
    this.gear = 1;
    this.manualMode = false;
    this.lowRange = false;
    this.diffLock = false;
    this.shiftCooldown = 0;
    this.shiftTimer = 0;
    this.pendingGear = 1;
    this.isShifting = false;
    this.lastShiftLabel = '';

    // Built-in Racelogic-style 0–60 & 0–100 km/h precision chronometer
    this.accelTimerActive = false;
    this.accelElapsed = 0;
    this.time0to60 = null;
    this.time0to100 = null;

    // Steering & motion state
    this.steerNormalized = 0;
    this.speedMs = 0;
    this.speedKmh = 0;
    this.tireSlip = 0;
    this.groundedRatio = 1;

    // Lighting & accessories state
    this.headlightsOn = false;
    this.blinkerDir = 0;
    this.blinkerTimer = 0;
    this.blinkerPhaseOn = false;
    this.wipersOn = false;
    this.wiperPhase = 0;
    this.lastWiperCycle = 0;

    // Animated panel targets (0..1)
    this.doorFLTarget = 0;
    this.doorFLOpen = 0;
    this.doorFRTarget = 0;
    this.doorFROpen = 0;
    this.hoodOpen = false;
    this.hoodAnim = 0;
    this.tailgateOpen = false;
    this.tailgateAnim = 0;
    this.fuelDoorOpen = false;
    this.fuelDoorAnim = 0;

    // Interpolation buffers (Glenn Fiedler prev/curr -> ZERO vibration at 60/120/144Hz)
    this.prevPos = new THREE.Vector3();
    this.currPos = new THREE.Vector3();
    this.renderPos = new THREE.Vector3();
    this.prevQuat = new THREE.Quaternion();
    this.currQuat = new THREE.Quaternion();
    this.renderQuat = new THREE.Quaternion();
    this.prevWheelSusp = [0.2, 0.2, 0.2, 0.2];
    this.currWheelSusp = [0.2, 0.2, 0.2, 0.2];
    this.prevWheelSteer = [0, 0, 0, 0];
    this.currWheelSteer = [0, 0, 0, 0];
    this.prevWheelSpin = [0, 0, 0, 0];
    this.currWheelSpin = [0, 0, 0, 0];
    this.reverseHoldTimer = 0;

    this.prevSuspLen = [0.2, 0.2, 0.2, 0.2];
    this.prevLinVel = new THREE.Vector3();
    this.impactCooldown = 0;

    // Skidmark decals & smoke particles
    this.skidPool = [];
    this.skidIndex = 0;
    this.lastSkidPos = [null, null, null, null];
    this.smokeParticles = [];
    this.exhaustTimer = 0;

    this._tmpV1 = new THREE.Vector3();
    this._tmpV2 = new THREE.Vector3();
    this._tmpQ = new THREE.Quaternion();
    this._steerAxisVec = new THREE.Vector3(0, 0, 1);
  }

  async init(spawnPos = new THREE.Vector3(0, 0, 0), spawnYaw = 0) {
    this._initVfx();
    this._initPhysics(spawnPos, spawnYaw);
    await this._loadAndMountModel(this.spec);
    this.snapInterpolation();
    this.syncVisuals(0.016, 1.0);
  }

  /** Switch seamlessly to another playable vehicle (caches GLBs for instant switching!) */
  async switchVehicle(specId, spawnPos = new THREE.Vector3(0, 0, 0), spawnYaw = 0, keepEngineRunning = false) {
    const nextSpec = VEHICLE_SPECS[specId];
    if (!nextSpec) return false;
    if (nextSpec.id === this.spec.id && this.visualRoot) return true;

    // Preload new GLB before tearing down current car so nothing disappears while loading
    const modelUrl = new URL(`${import.meta.env.BASE_URL}${nextSpec.modelPath}`, document.baseURI).href;
    if (!this.modelCache.has(nextSpec.id)) {
      const gltf = await this.loader.loadAsync(modelUrl);
      this.modelCache.set(nextSpec.id, gltf.scene);
    }

    // Tear down previous physics body & controller
    this._disposePhysics();
    this._clearVisuals();

    // Apply new spec & reset transient driving state
    this.spec = nextSpec;
    this._steerAxisVec.set(...nextSpec.steerAxis).normalize();
    this.gear = 1;
    this.rpm = keepEngineRunning ? nextSpec.idleRpm : 0;
    this.engineRunning = keepEngineRunning;
    this.crankingTimer = 0;
    this.throttle = 0;
    this.brakeInput = 0;
    this.handbrake = !keepEngineRunning;
    this.lowRange = false;
    this.diffLock = false;
    this.shiftCooldown = 0;
    this.shiftTimer = 0;
    this.isShifting = false;
    this.lastShiftLabel = '';
    this.steerNormalized = 0;
    this.speedMs = 0;
    this.speedKmh = 0;
    this.tireSlip = 0;
    this.reverseHoldTimer = 0;
    this.accelTimerActive = false;
    this.accelElapsed = 0;
    this.time0to60 = null;
    this.time0to100 = null;
    this.doorFLTarget = 0;
    this.doorFLOpen = 0;
    this.doorFRTarget = 0;
    this.doorFROpen = 0;
    this.hoodOpen = false;
    this.hoodAnim = 0;
    this.tailgateOpen = false;
    this.tailgateAnim = 0;
    this.fuelDoorOpen = false;
    this.fuelDoorAnim = 0;
    this.blinkerDir = 0;
    this.blinkerPhaseOn = false;
    this.wipersOn = false;
    this.wiperPhase = 0;
    this.lastSkidPos = [null, null, null, null];
    this.prevLinVel.set(0, 0, 0);

    // Mount new physics + visuals
    this._initPhysics(spawnPos, spawnYaw);
    await this._loadAndMountModel(nextSpec);

    // Pre-settle suspension cleanly for 75 ticks so the car lands at exact ride height
    for (let i = 0; i < 75; i++) {
      this.stepPhysics(1 / 60, { active: false, gas: 0, brake: 0, steer: 0, handbrake: true }, null);
      this.world.step();
    }
    this.snapInterpolation();
    this.syncVisuals(0.016, 1.0);
    return true;
  }

  _disposePhysics() {
    if (this.vehicleController) {
      try {
        this.world.removeVehicleController(this.vehicleController);
      } catch {}
      this.vehicleController = null;
    }
    if (this.chassisBody) {
      try {
        this.world.removeRigidBody(this.chassisBody);
      } catch {}
      this.chassisBody = null;
    }
    this._colliders = [];
  }

  _clearVisuals() {
    if (this.visualRoot) {
      this.chassisGroup.remove(this.visualRoot);
      this.visualRoot = null;
    }
    for (const s of this.headlightSpots) this.chassisGroup.remove(s);
    for (const t of this.headlightTargets) this.chassisGroup.remove(t);
    this.headlightSpots = [];
    this.headlightTargets = [];
    this.nodes = {};
    this.baseQuats = {};
    this.basePos = {};
    this.lightMats = { headlight: [], brake: [], reverse: [], amberL: [], amberR: [], drl: [] };
  }

  _initPhysics(spawnPos, spawnYaw) {
    const R = this.RAPIER;
    const sp = this.spec;
    this._steerAxisVec.set(...sp.steerAxis).normalize();
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), spawnYaw);

    const rbDesc = R.RigidBodyDesc.dynamic()
      .setTranslation(spawnPos.x, spawnPos.y + sp.cgHeight + 0.02, spawnPos.z)
      .setRotation({ x: q.x, y: q.y, z: q.z, w: q.w })
      .setCcdEnabled(true)
      .setLinearDamping(0.0)
      .setAngularDamping(0.35);
    this.chassisBody = this.world.createRigidBody(rbDesc);

    const lc = sp.lowerCollider;
    const lowerCol = R.ColliderDesc.cuboid(lc.hx, lc.hy, lc.hz)
      .setTranslation(lc.ox, lc.oy, lc.oz)
      .setMass(sp.massKg * lc.massFrac)
      .setFriction(0.45)
      .setRestitution(0.12);
    this._colliders.push(this.world.createCollider(lowerCol, this.chassisBody));

    const uc = sp.upperCollider;
    const upperCol = R.ColliderDesc.cuboid(uc.hx, uc.hy, uc.hz)
      .setTranslation(uc.ox, uc.oy, uc.oz)
      .setMass(sp.massKg * uc.massFrac)
      .setFriction(0.35)
      .setRestitution(0.10);
    this._colliders.push(this.world.createCollider(upperCol, this.chassisBody));

    // Raycast Vehicle Controller (Y-up = 1, +Z forward = 2)
    const v = this.world.createVehicleController(this.chassisBody);
    v.indexUpAxis = 1;
    v.setIndexForwardAxis = 2;

    const dirDown = new R.Vector3(0, -1, 0);
    const axleLeft = new R.Vector3(-1, 0, 0);

    sp.wheelSpecs.forEach((ws, i) => {
      v.addWheel(new R.Vector3(ws.x, ws.y, ws.z), dirDown, axleLeft, sp.suspRestLen, sp.wheelRadius);
      v.setWheelSuspensionStiffness(i, ws.isFront ? sp.suspStiffness[0] : sp.suspStiffness[1]);
      v.setWheelSuspensionCompression(i, ws.isFront ? sp.suspComp[0] : sp.suspComp[1]);
      v.setWheelSuspensionRelaxation(i, ws.isFront ? sp.suspRelax[0] : sp.suspRelax[1]);
      v.setWheelMaxSuspensionTravel(i, sp.maxSuspTravel);
      v.setWheelMaxSuspensionForce(i, sp.maxSuspForce);
      v.setWheelFrictionSlip(i, ws.isFront ? sp.frictionSlip.front : sp.frictionSlip.rear);
      v.setWheelSideFrictionStiffness(i, ws.isFront ? sp.sideStiff.front : sp.sideStiff.rear);
    });

    this.vehicleController = v;
    this.prevSuspLen = [sp.suspEqLen, sp.suspEqLen, sp.suspEqLen, sp.suspEqLen];
    this.prevWheelSusp = [sp.suspEqLen, sp.suspEqLen, sp.suspEqLen, sp.suspEqLen];
    this.currWheelSusp = [sp.suspEqLen, sp.suspEqLen, sp.suspEqLen, sp.suspEqLen];
    this.prevWheelSteer = [0, 0, 0, 0];
    this.currWheelSteer = [0, 0, 0, 0];
    this.prevWheelSpin = [0, 0, 0, 0];
    this.currWheelSpin = [0, 0, 0, 0];
    this.snapInterpolation();
  }

  capturePrevState() {
    const t = this.chassisBody.translation();
    const r = this.chassisBody.rotation();
    this.prevPos.set(t.x, t.y, t.z);
    this.prevQuat.set(r.x, r.y, r.z, r.w);
    const v = this.vehicleController;
    const eq = this.spec.suspEqLen;
    for (let i = 0; i < 4; i++) {
      this.prevWheelSusp[i] = v.wheelSuspensionLength(i) ?? eq;
      this.prevWheelSteer[i] = v.wheelSteering(i) ?? 0;
      this.prevWheelSpin[i] = v.wheelRotation(i) ?? 0;
    }
  }

  captureCurrState() {
    const t = this.chassisBody.translation();
    const r = this.chassisBody.rotation();
    this.currPos.set(t.x, t.y, t.z);
    this.currQuat.set(r.x, r.y, r.z, r.w);
    const v = this.vehicleController;
    const eq = this.spec.suspEqLen;
    for (let i = 0; i < 4; i++) {
      this.currWheelSusp[i] = v.wheelSuspensionLength(i) ?? eq;
      this.currWheelSteer[i] = v.wheelSteering(i) ?? 0;
      this.currWheelSpin[i] = v.wheelRotation(i) ?? 0;
    }
  }

  snapInterpolation() {
    this.capturePrevState();
    this.captureCurrState();
    this.renderPos.copy(this.currPos);
    this.renderQuat.copy(this.currQuat);
  }

  async _loadAndMountModel(sp) {
    let sourceScene = this.modelCache.get(sp.id);
    if (!sourceScene) {
      const modelUrl = new URL(`${import.meta.env.BASE_URL}${sp.modelPath}`, document.baseURI).href;
      const gltf = await this.loader.loadAsync(modelUrl);
      sourceScene = gltf.scene;
      this.modelCache.set(sp.id, sourceScene);
    }

    this.visualRoot = sourceScene.clone(true);
    this.visualRoot.position.set(0, -sp.cgHeight, 0);
    this.chassisGroup.add(this.visualRoot);

    this.visualRoot.traverse((obj) => {
      if (obj.name) {
        this.nodes[obj.name] = obj;
      }
      if (obj.isMesh) {
        obj.castShadow = true;
        obj.receiveShadow = true;

        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        mats.forEach((m, idx) => {
          if (!m) return;
          const mName = m.name || '';
          const setMat = (nextMat) => {
            if (Array.isArray(obj.material)) obj.material[idx] = nextMat;
            else obj.material = nextMat;
          };

          if (sp.id === 'niva') {
            if (mName.includes('Paint_White')) {
              const phys = new THREE.MeshPhysicalMaterial({
                color: new THREE.Color(0xf1f2ef),
                roughness: 0.19,
                metalness: 0.02,
                clearcoat: 1.0,
                clearcoatRoughness: 0.06,
                reflectivity: 0.85,
              });
              phys.name = mName;
              setMat(phys);
            } else if (mName.includes('Glass') && !mName.includes('Headlight')) {
              const glass = new THREE.MeshPhysicalMaterial({
                color: new THREE.Color(0x162624),
                roughness: 0.05,
                metalness: 0.05,
                clearcoat: 1.0,
                clearcoatRoughness: 0.03,
                transparent: true,
                opacity: 0.44,
                depthWrite: false,
              });
              glass.name = mName;
              setMat(glass);
              obj.castShadow = false;
            } else if (mName.includes('Chrome') || mName.includes('Reflector')) {
              m.metalness = 0.98;
              m.roughness = 0.06;
            } else if (mName.includes('Aluminum')) {
              m.metalness = 0.90;
              m.roughness = 0.24;
            } else if (mName.includes('Rim_Silver')) {
              m.metalness = 0.72;
              m.roughness = 0.26;
            } else if (mName.includes('Tire_Rubber') || mName.includes('Rubber_Black') || mName.includes('Rocker')) {
              m.roughness = 0.86;
              m.metalness = 0.02;
            } else if (mName.includes('Light_Headlight')) {
              const c = m.clone();
              c.transparent = true;
              c.opacity = 0.55;
              c.emissive = new THREE.Color(0xfff4d8);
              c.emissiveIntensity = this.headlightsOn ? 2.6 : 0.15;
              setMat(c);
              this.lightMats.headlight.push(c);
            } else if (mName.includes('Light_WhiteDRL')) {
              const c = m.clone();
              c.emissive = new THREE.Color(0xfff6e0);
              c.emissiveIntensity = this.headlightsOn ? 1.4 : 0.15;
              setMat(c);
              this.lightMats.drl.push(c);
            } else if (mName.includes('Light_Red')) {
              const c = m.clone();
              c.emissive = new THREE.Color(0xd91108);
              c.emissiveIntensity = 0.12;
              setMat(c);
              this.lightMats.brake.push(c);
            } else if (mName.includes('Light_Reverse')) {
              const c = m.clone();
              c.emissive = new THREE.Color(0xffffff);
              c.emissiveIntensity = 0.0;
              setMat(c);
              this.lightMats.reverse.push(c);
            } else if (mName.includes('Light_Amber')) {
              const c = m.clone();
              c.emissive = new THREE.Color(0xff7700);
              c.emissiveIntensity = 0.14;
              setMat(c);
              const ownerName = this._findNamedAncestor(obj);
              if (ownerName.endsWith('_L') || ownerName.includes('_L_')) {
                this.lightMats.amberL.push(c);
              } else {
                this.lightMats.amberR.push(c);
              }
            }
          } else {
            // VAZ-2108 Rally: keep painted livery/stickers authentic, ensure glass is crystal transparent!
            if (mName === 'glass') {
              const glass = new THREE.MeshPhysicalMaterial({
                color: new THREE.Color(0x1b262c),
                roughness: 0.06,
                metalness: 0.05,
                clearcoat: 1.0,
                transparent: true,
                opacity: 0.36,
                depthWrite: false,
                side: THREE.DoubleSide,
              });
              glass.name = mName;
              setMat(glass);
              obj.castShadow = false;
            } else if (mName.includes('outer_glass_') || mName.includes('inner_glass_')) {
              const c = m.clone();
              c.transparent = true;
              c.opacity = Math.min(0.65, c.opacity || 0.5);
              c.depthWrite = false;
              setMat(c);
              obj.castShadow = false;
            } else if (mName === 'frontlights') {
              const c = m.clone();
              c.emissive = new THREE.Color(0xfff4d8);
              c.emissiveIntensity = this.headlightsOn ? 2.4 : 0.05;
              setMat(c);
              this.lightMats.headlight.push(c);
            } else if (mName === 'rearlights') {
              const c = m.clone();
              c.emissive = new THREE.Color(0xd91108);
              c.emissiveIntensity = 0.08;
              setMat(c);
              this.lightMats.brake.push(c);
            } else if (mName === 'carcass_2108R' || mName === 'stickers') {
              const c = m.clone();
              c.roughness = Math.min(c.roughness ?? 0.32, 0.34);
              setMat(c);
            }
          }
        });
      }
    });

    // Save rest transforms for all animatable nodes of this vehicle
    for (const key of Object.values(sp.nodes)) {
      if (!key) continue;
      const n = this.nodes[key];
      if (n) {
        this.baseQuats[key] = n.quaternion.clone();
        this.basePos[key] = n.position.clone();
      }
    }

    // Functional Headlight SpotLights
    for (const [sx, sy, sz] of sp.headlightPos) {
      const spot = new THREE.SpotLight(0xfff1d2, this.headlightsOn ? 22.0 : 0.0, 38, Math.PI * 0.28, 0.55, 1.3);
      spot.position.set(sx, sy - sp.cgHeight, sz);
      const tgt = new THREE.Object3D();
      tgt.position.set(sx * 0.85, 0.16 - sp.cgHeight, sz + 13.0);
      this.chassisGroup.add(spot);
      this.chassisGroup.add(tgt);
      spot.target = tgt;
      this.headlightSpots.push(spot);
      this.headlightTargets.push(tgt);
    }
  }

  _findNamedAncestor(obj) {
    let cur = obj;
    while (cur) {
      if (cur.name && (cur.name.startsWith('SM_Niva_') || cur.name.startsWith('SM_Vaz2108_'))) return cur.name;
      cur = cur.parent;
    }
    return '';
  }

  _initVfx() {
    const skidCanvas = document.createElement('canvas');
    skidCanvas.width = 64;
    skidCanvas.height = 64;
    const sctx = skidCanvas.getContext('2d');
    const sg = sctx.createLinearGradient(0, 0, 64, 0);
    sg.addColorStop(0, 'rgba(18,19,20,0)');
    sg.addColorStop(0.18, 'rgba(18,19,20,0.85)');
    sg.addColorStop(0.35, 'rgba(18,19,20,0.55)');
    sg.addColorStop(0.5, 'rgba(18,19,20,0.92)');
    sg.addColorStop(0.65, 'rgba(18,19,20,0.55)');
    sg.addColorStop(0.82, 'rgba(18,19,20,0.85)');
    sg.addColorStop(1, 'rgba(18,19,20,0)');
    sctx.fillStyle = sg;
    sctx.fillRect(0, 0, 64, 64);
    const skidTex = new THREE.CanvasTexture(skidCanvas);

    const skidGeo = new THREE.PlaneGeometry(0.20, 1.0);
    skidGeo.rotateX(-Math.PI / 2);
    const skidMat = new THREE.MeshBasicMaterial({
      map: skidTex,
      transparent: true,
      opacity: 0.45,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });
    for (let i = 0; i < 360; i++) {
      const m = new THREE.Mesh(skidGeo, skidMat.clone());
      m.visible = false;
      this.scene.add(m);
      this.skidPool.push(m);
    }

    const puffCanvas = document.createElement('canvas');
    puffCanvas.width = 64;
    puffCanvas.height = 64;
    const pctx = puffCanvas.getContext('2d');
    const g = pctx.createRadialGradient(32, 32, 4, 32, 32, 30);
    g.addColorStop(0, 'rgba(225,228,230,0.65)');
    g.addColorStop(0.55, 'rgba(205,208,212,0.28)');
    g.addColorStop(1, 'rgba(200,205,210,0)');
    pctx.fillStyle = g;
    pctx.fillRect(0, 0, 64, 64);
    const puffTex = new THREE.CanvasTexture(puffCanvas);

    for (let i = 0; i < 48; i++) {
      const mat = new THREE.SpriteMaterial({
        map: puffTex,
        transparent: true,
        opacity: 0,
        depthWrite: false,
      });
      const sp = new THREE.Sprite(mat);
      sp.visible = false;
      this.scene.add(sp);
      this.smokeParticles.push({
        sprite: sp,
        vel: new THREE.Vector3(),
        age: 99,
        life: 1,
        startScale: 0.2,
        endScale: 0.8,
        maxOpacity: 0.25,
      });
    }
  }

  _spawnSmoke(pos, vel, life, startScale, endScale, maxOpacity) {
    const p = this.smokeParticles.find((s) => s.age >= s.life) || this.smokeParticles[0];
    p.sprite.position.copy(pos);
    p.vel.copy(vel);
    p.age = 0;
    p.life = life;
    p.startScale = startScale;
    p.endScale = endScale;
    p.maxOpacity = maxOpacity;
    p.sprite.scale.setScalar(startScale);
    p.sprite.material.opacity = maxOpacity;
    p.sprite.visible = true;
  }

  // --- User Control Actions ---

  startEngine() {
    if (this.engineRunning || this.crankingTimer > 0) return;
    this.crankingTimer = 0.62;
  }

  stopEngine() {
    this.engineRunning = false;
    this.crankingTimer = 0;
  }

  toggleIgnition() {
    if (this.engineRunning || this.crankingTimer > 0) this.stopEngine();
    else this.startEngine();
  }

  toggleHeadlights() {
    this.headlightsOn = !this.headlightsOn;
    const intensity = this.headlightsOn ? 24.0 : 0.0;
    for (const s of this.headlightSpots) s.intensity = intensity;
    for (const m of this.lightMats.headlight) m.emissiveIntensity = this.headlightsOn ? 2.6 : 0.12;
    for (const m of this.lightMats.drl) m.emissiveIntensity = this.headlightsOn ? 1.4 : 0.15;
  }

  toggleBlinker(dir) {
    this.blinkerDir = this.blinkerDir === dir ? 0 : dir;
    this.blinkerTimer = 0;
    this.blinkerPhaseOn = this.blinkerDir !== 0;
    if (this.blinkerDir !== 0 && this.audio) this.audio.playBlinkerClick(true);
  }

  toggleWipers() {
    this.wipersOn = !this.wipersOn;
  }

  toggleTransferCase() {
    if (!this.spec.hasTransferCase) return false;
    this.lowRange = !this.lowRange;
    if (this.audio) this.audio.playGearShift();
    return true;
  }

  toggleDiffLock() {
    if (!this.spec.hasDiffLock) return false;
    this.diffLock = !this.diffLock;
    if (this.audio) this.audio.playGearShift();
    return true;
  }

  toggleManualMode() {
    this.manualMode = !this.manualMode;
  }

  shiftUp() {
    if (!this.manualMode || this.isShifting) return;
    if (this.gear < 5) {
      this._beginGearShift(this.gear + 1, this.spec.shiftDurationS.manual);
    }
  }

  shiftDown() {
    if (!this.manualMode || this.isShifting) return;
    if (this.gear > -1) {
      this._beginGearShift(this.gear - 1, this.spec.shiftDurationS.down);
    }
  }

  _beginGearShift(targetGear, durationSec) {
    if (targetGear === this.gear) return;
    this.isShifting = true;
    this.shiftTimer = durationSec;
    this.pendingGear = targetGear;
    const gTxt = (g) => (g === -1 ? 'R' : g === 0 ? 'N' : String(g));
    this.lastShiftLabel = `${gTxt(this.gear)}→${gTxt(targetGear)} (${Math.round(durationSec * 1000)} мс)`;
    if (this.audio) this.audio.playGearShift();
  }

  toggleHood() {
    if (!this.spec.nodes.hood) return;
    this.hoodOpen = !this.hoodOpen;
    if (this.audio) {
      if (this.hoodOpen) this.audio.playDoorOpen();
      else this.audio.playDoorClose();
    }
  }

  toggleTailgate() {
    if (!this.spec.nodes.tailgate) return;
    this.tailgateOpen = !this.tailgateOpen;
    if (this.audio) {
      if (this.tailgateOpen) this.audio.playDoorOpen();
      else this.audio.playDoorClose();
    }
  }

  setDriverDoorOpen(open) {
    const next = open ? 1 : 0;
    if (next !== this.doorFLTarget && this.audio) {
      if (open) this.audio.playDoorOpen();
      else this.audio.playDoorClose();
    }
    this.doorFLTarget = next;
  }

  toggleDoorFL() {
    this.setDriverDoorOpen(this.doorFLTarget < 0.5);
  }

  toggleDoorFR() {
    const open = this.doorFRTarget < 0.5;
    this.doorFRTarget = open ? 1 : 0;
    if (this.audio) {
      if (open) this.audio.playDoorOpen();
      else this.audio.playDoorClose();
    }
  }

  toggleFuelDoor() {
    if (!this.spec.nodes.fuelDoor) return;
    this.fuelDoorOpen = !this.fuelDoorOpen;
    if (this.audio) {
      if (this.fuelDoorOpen) this.audio.playDoorOpen();
      else this.audio.playDoorClose();
    }
  }

  pickInteractivePart(raycaster) {
    if (!this.visualRoot) return null;
    const hits = raycaster.intersectObject(this.visualRoot, true);
    if (!hits.length) return null;
    const nMap = this.spec.nodes;

    for (const hit of hits) {
      let cur = hit.object;
      while (cur && cur !== this.visualRoot) {
        const n = cur.name || '';
        if (nMap.doorFL && n === nMap.doorFL) {
          return {
            id: 'DOOR_FL',
            label: this.doorFLTarget > 0.5 ? 'Закрыть левую дверь' : 'Открыть левую дверь',
            toggle: () => this.toggleDoorFL(),
          };
        }
        if (nMap.doorFR && n === nMap.doorFR) {
          return {
            id: 'DOOR_FR',
            label: this.doorFRTarget > 0.5 ? 'Закрыть правую дверь' : 'Открыть правую дверь',
            toggle: () => this.toggleDoorFR(),
          };
        }
        if (nMap.hood && n === nMap.hood) {
          return {
            id: 'HOOD',
            label: this.hoodOpen ? 'Закрыть капот' : 'Открыть капот',
            toggle: () => this.toggleHood(),
          };
        }
        if (nMap.tailgate && n === nMap.tailgate) {
          return {
            id: 'TAILGATE',
            label: this.tailgateOpen ? 'Закрыть багажник' : 'Открыть багажник',
            toggle: () => this.toggleTailgate(),
          };
        }
        if (nMap.fuelDoor && n === nMap.fuelDoor) {
          return {
            id: 'FUEL_DOOR',
            label: this.fuelDoorOpen ? 'Закрыть лючок бака' : 'Открыть лючок бака',
            toggle: () => this.toggleFuelDoor(),
          };
        }
        cur = cur.parent;
      }
      break;
    }
    return null;
  }

  getPosition() {
    const t = this.chassisBody.translation();
    return new THREE.Vector3(t.x, t.y - this.spec.cgHeight, t.z);
  }

  getQuaternion() {
    const r = this.chassisBody.rotation();
    return new THREE.Quaternion(r.x, r.y, r.z, r.w);
  }

  getRenderedPosition() {
    return new THREE.Vector3(this.renderPos.x, this.renderPos.y - this.spec.cgHeight, this.renderPos.z);
  }

  getRenderedQuaternion() {
    return this.renderQuat.clone();
  }

  getLinearVelocity() {
    const v = this.chassisBody.linvel();
    return new THREE.Vector3(v.x, v.y, v.z);
  }

  resetToCenter() {
    const cb = this.chassisBody;
    cb.setTranslation({ x: 0, y: this.spec.cgHeight + 0.02, z: 0 }, true);
    cb.setRotation({ x: 0, y: 0, z: 0, w: 1 }, true);
    cb.setLinvel({ x: 0, y: 0, z: 0 }, true);
    cb.setAngvel({ x: 0, y: 0, z: 0 }, true);
    this.gear = 1;
    this.accelTimerActive = false;
    this.accelElapsed = 0;
    this.time0to60 = null;
    this.time0to100 = null;
    this.lastSkidPos = [null, null, null, null];
    this.snapInterpolation();
  }

  stepPhysics(dt, controls, cameraRig) {
    const v = this.vehicleController;
    const cb = this.chassisBody;
    const sp = this.spec;

    if (this.crankingTimer > 0) {
      this.crankingTimer -= dt;
      this.rpm = 240 + Math.sin(this.crankingTimer * 35) * 40;
      if (this.crankingTimer <= 0) {
        this.crankingTimer = 0;
        this.engineRunning = true;
        this.rpm = sp.idleRpm + 580;
      }
    }

    this.speedMs = v.currentVehicleSpeed();
    this.speedKmh = this.speedMs * 3.6;

    const rawGas = controls.active ? controls.gas : 0;
    const rawBrake = controls.active ? controls.brake : 0;
    const rawSteer = controls.active ? controls.steer : 0;
    this.handbrake = controls.active ? controls.handbrake : !this.engineRunning;

    this.shiftCooldown = Math.max(0, this.shiftCooldown - dt);
    let throttleCmd = 0;
    let footBrakeCmd = 0;

    if (!this.manualMode) {
      if (rawBrake > 0.05) {
        if (this.speedMs > 0.35) {
          footBrakeCmd = rawBrake;
          throttleCmd = 0;
          this.reverseHoldTimer = 0.34;
        } else if (this.reverseHoldTimer > 0) {
          footBrakeCmd = rawBrake;
          throttleCmd = 0;
          this.reverseHoldTimer -= dt;
        } else {
          if (this.gear !== -1) {
            this.gear = -1;
            if (this.audio) this.audio.playGearShift();
          }
          throttleCmd = rawBrake;
        }
      } else if (rawGas > 0.05) {
        this.reverseHoldTimer = 0;
        if (this.speedMs < -0.35) {
          footBrakeCmd = rawGas;
          throttleCmd = 0;
        } else {
          if (this.gear <= 0) this.gear = 1;
          throttleCmd = rawGas;
        }
      } else {
        this.reverseHoldTimer = 0;
      }

      if (this.gear >= 1 && !this.isShifting && this.shiftCooldown <= 0) {
        const upThreshold = sp.shiftUpRpm[this.gear];
        if (upThreshold && this.rpm >= upThreshold && this.gear < 5 && throttleCmd > 0.15) {
          const dur = sp.shiftDurationS[`${this.gear}->${this.gear + 1}`] ?? 0.3;
          this._beginGearShift(this.gear + 1, dur);
        } else if (this.rpm < sp.shiftDownRpm && this.gear > 1) {
          this._beginGearShift(this.gear - 1, sp.shiftDurationS.down);
        }
      }
    } else {
      footBrakeCmd = rawBrake;
      throttleCmd = rawBrake > 0.05 ? 0 : rawGas;
    }

    if (this.isShifting) {
      this.shiftTimer -= dt;
      if (this.shiftTimer <= 0) {
        this.isShifting = false;
        this.gear = this.pendingGear;
        this.shiftCooldown = sp.id === 'vaz2108' ? 0.22 : 0.32;
      }
    }

    if (footBrakeCmd > 0.05 || this.isShifting) {
      this.throttle += (0 - this.throttle) * Math.min(1, dt * 32);
    } else {
      this.throttle += (throttleCmd - this.throttle) * Math.min(1, dt * 12);
    }
    this.brakeInput += (footBrakeCmd - this.brakeInput) * Math.min(1, dt * 10);

    const gearRatio = sp.gearRatios[String(this.gear)] ?? 0;
    const transferRatio = sp.hasTransferCase && this.lowRange ? sp.transferLow : sp.transferHigh;
    const totalRatio = Math.abs(gearRatio) * transferRatio * sp.finalDrive;

    if (this.engineRunning) {
      const wheelRpm = (Math.abs(this.speedMs) / (2 * Math.PI * sp.wheelRadius)) * 60;
      const idleRpm = sp.idleRpm + Math.sin(performance.now() * 0.011) * 16;

      if (this.isShifting) {
        const nextRatio = Math.abs(sp.gearRatios[String(this.pendingGear)] ?? 0) * transferRatio * sp.finalDrive;
        const matchedRpm = Math.max(idleRpm, wheelRpm * nextRatio);
        this.rpm += (matchedRpm - this.rpm) * Math.min(1, dt * 8.5);
      } else if (this.gear === 0) {
        const freeTarget = idleRpm + this.throttle * sp.freeRevSpan;
        const rate = this.throttle > 0.05 ? 7.4 : 3.6;
        this.rpm += (freeTarget - this.rpm) * Math.min(1, dt * rate);
      } else {
        const coupledRpm = wheelRpm * totalRatio;
        const minLaunchRpm = idleRpm + this.throttle * sp.launchBonusRpm;
        const targetRpm = Math.min(sp.maxRpm, Math.max(minLaunchRpm, coupledRpm));
        this.rpm += (targetRpm - this.rpm) * Math.min(1, dt * 12);
      }
    } else if (this.crankingTimer <= 0) {
      this.rpm += (0 - this.rpm) * Math.min(1, dt * 6);
    }

    // 0–60 & 0–100 km/h stopwatch
    if (this.speedKmh < 0.8) {
      if (this.throttle > 0.25 && this.gear >= 1 && !this.handbrake) {
        this.accelTimerActive = true;
        this.accelElapsed = 0;
        this.time0to60 = null;
        this.time0to100 = null;
      } else if (!this.accelTimerActive) {
        this.accelElapsed = 0;
      }
    } else if (this.accelTimerActive) {
      this.accelElapsed += dt;
      if (this.speedKmh >= 60 && this.time0to60 === null) this.time0to60 = this.accelElapsed;
      if (this.speedKmh >= 100 && this.time0to100 === null) {
        this.time0to100 = this.accelElapsed;
        this.accelTimerActive = false;
      }
      if (this.brakeInput > 0.35 || this.speedKmh < 0.5) this.accelTimerActive = false;
    }

    // Drivetrain wheel forces (4WD split for Niva, 100% FWD front axle for VAZ-2108 Rally!)
    let totalNetDriveForce = 0;
    if (this.engineRunning && !this.isShifting && this.gear !== 0 && this.brakeInput < 0.08) {
      const engTorque = this.rpm >= sp.maxRpm - 30 ? 0 : sampleSpecTorque(sp, this.rpm) * this.throttle;
      const sign = this.gear > 0 ? 1 : -1;
      const totalDriveForce = (engTorque * totalRatio * sp.drivetrainEff) / sp.wheelRadius;
      const engineBrake = (1 - this.throttle) * Math.tanh(this.speedMs * 2.2) * (sp.engineBrakeBase + totalRatio * sp.engineBrakeRatio);
      totalNetDriveForce = sign * totalDriveForce - engineBrake;
      this.engineLoad = THREE.MathUtils.clamp(this.throttle * 0.84 + Math.min(0.22, Math.abs(this.speedMs) * 0.012), 0.12, 1.0);
    } else {
      this.engineLoad = 0.08;
    }

    // Speed-sensitive steering with Ackermann geometry
    const absSpeed = Math.abs(this.speedMs);
    const speedSteerScale = 1.0 / (1.0 + absSpeed * (sp.id === 'vaz2108' ? 0.052 : 0.068));
    const steerRate = rawSteer !== 0 ? (sp.id === 'vaz2108' ? 5.6 : 4.4) : 6.4;
    this.steerNormalized += (rawSteer * speedSteerScale - this.steerNormalized) * Math.min(1, dt * steerRate);

    const baseSteerAngle = this.steerNormalized * sp.maxSteerRad;
    let steerFL = baseSteerAngle;
    let steerFR = baseSteerAngle;
    if (Math.abs(baseSteerAngle) > 0.005) {
      const turnRadius = sp.wheelbase / Math.tan(Math.abs(baseSteerAngle));
      const inner = Math.atan(sp.wheelbase / Math.max(0.6, turnRadius - sp.trackFront * 0.5));
      const outer = Math.atan(sp.wheelbase / (turnRadius + sp.trackFront * 0.5));
      if (baseSteerAngle > 0) {
        steerFL = inner;
        steerFR = outer;
      } else {
        steerFL = -outer;
        steerFR = -inner;
      }
    }
    v.setWheelSteering(0, steerFL);
    v.setWheelSteering(1, steerFR);

    const frontFriction = this.diffLock ? sp.frictionSlip.frontLock : sp.frictionSlip.front;
    const rearFriction = this.handbrake ? sp.frictionSlip.rearHandbrake : (this.diffLock ? sp.frictionSlip.rearLock : sp.frictionSlip.rear);
    const frontSideStiff = sp.sideStiff.front;
    const rearSideStiff = this.handbrake ? sp.sideStiff.rearHandbrake : sp.sideStiff.rear;

    const lowSpeedClamp = THREE.MathUtils.clamp((absSpeed - 0.6) / 3.0, 0.0, 1.0);
    const frontBrakeForce = this.brakeInput * sp.brakeGain.front * lowSpeedClamp + (!controls.active && absSpeed < 1.2 ? 20.0 * lowSpeedClamp : 0);
    const rearBrakeForce = this.handbrake
      ? sp.brakeGain.handbrakeRear * lowSpeedClamp
      : (this.brakeInput * sp.brakeGain.rear * lowSpeedClamp + (!controls.active && absSpeed < 1.2 ? 20.0 * lowSpeedClamp : 0));

    for (let i = 0; i < 4; i++) {
      const isFront = i < 2;
      let wheelDrive = 0;
      if (this.brakeInput <= 0.08 && !(this.handbrake && (!isFront || rawGas < 0.1))) {
        if (sp.drivetrain === 'FWD') {
          wheelDrive = isFront ? totalNetDriveForce * 0.5 : 0;
        } else {
          const splitMult = this.diffLock ? 1.0 : (isFront ? 0.96 : 1.04);
          wheelDrive = totalNetDriveForce * 0.25 * splitMult;
        }
      }
      v.setWheelEngineForce(i, wheelDrive);
      v.setWheelBrake(i, isFront ? frontBrakeForce : rearBrakeForce);
      v.setWheelFrictionSlip(i, isFront ? frontFriction : rearFriction);
      v.setWheelSideFrictionStiffness(i, isFront ? frontSideStiff : rearSideStiff);
    }

    // Progressive hydraulic deceleration impulse
    const groundedWheels = [0, 1, 2, 3].filter((idx) => v.wheelIsInContact(idx)).length;
    if (groundedWheels > 0 && (this.brakeInput > 0.05 || (this.handbrake && rawGas < 0.1) || (!controls.active && absSpeed < 1.2))) {
      const linVelPre = cb.linvel();
      const qCur = this.getQuaternion();
      const fwdDir = new THREE.Vector3(0, 0, 1).applyQuaternion(qCur);
      const fwdVel = linVelPre.x * fwdDir.x + linVelPre.y * fwdDir.y + linVelPre.z * fwdDir.z;
      const absFwd = Math.abs(fwdVel);
      if (absFwd > 0.02) {
        const gripRatio = groundedWheels / 4;
        const extraDecel =
          this.brakeInput * sp.brakeGain.extraDecel * gripRatio +
          (this.handbrake && rawGas < 0.1 ? sp.brakeGain.hbDecel * gripRatio : 0) +
          (!controls.active && absSpeed < 1.2 ? 5.5 * gripRatio : 0);
        const dvMax = Math.min(absFwd, extraDecel * dt);
        const imp = -Math.sign(fwdVel) * dvMax * sp.massKg;
        cb.applyImpulse({ x: fwdDir.x * imp, y: 0, z: fwdDir.z * imp }, true);
      } else if (this.brakeInput > 0.15 || this.handbrake || !controls.active) {
        cb.setLinvel({ x: linVelPre.x * 0.5, y: linVelPre.y, z: linVelPre.z * 0.5 }, true);
      }
    }

    this._applyAntiRollBar(0, 1, sp.antiRoll[0], dt);
    this._applyAntiRollBar(2, 3, sp.antiRoll[1], dt);

    // Aerodynamic drag + rolling resistance
    const linVel = cb.linvel();
    const speedSq = linVel.x * linVel.x + linVel.y * linVel.y + linVel.z * linVel.z;
    if (speedSq > 0.01) {
      const spd = Math.sqrt(speedSq);
      const dragMag = 0.5 * 1.225 * sp.aeroCd * sp.frontalArea * speedSq + sp.rollingCrr * sp.massKg * 9.81;
      const imp = -(dragMag * dt) / spd;
      cb.applyImpulse({ x: linVel.x * imp, y: 0, z: linVel.z * imp }, true);
    }

    v.updateVehicle(dt);

    // True contact-patch lateral tire slip detection
    const curPos = cb.translation();
    const curLin = cb.linvel();
    const curAng = cb.angvel();
    const carQuat = this.getQuaternion();
    let contactCount = 0;
    let maxSlip = 0;

    for (let i = 0; i < 4; i++) {
      const inContact = v.wheelIsInContact(i);
      if (inContact) {
        contactCount++;
        const cp = v.wheelContactPoint(i);
        let wheelSlip = 0;

        if (cp) {
          const rx = cp.x - curPos.x;
          const ry = cp.y - curPos.y;
          const rz = cp.z - curPos.z;
          const vx = curLin.x + (curAng.y * rz - curAng.z * ry);
          const vz = curLin.z + (curAng.x * ry - curAng.y * rx);

          const wSteer = v.wheelSteering(i) ?? 0;
          const wQuat = this._tmpQ.copy(carQuat).multiply(
            new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), wSteer)
          );
          const wRight = this._tmpV1.set(1, 0, 0).applyQuaternion(wQuat);
          const wFwd = this._tmpV2.set(0, 0, 1).applyQuaternion(wQuat);

          const vLat = Math.abs(vx * wRight.x + vz * wRight.z);
          const vFwd = Math.abs(vx * wFwd.x + vz * wFwd.z);
          const slipDeg = Math.atan2(vLat, Math.max(1.8, vFwd)) * (180 / Math.PI);

          const lateralSlide =
            (vLat > 2.2 && slipDeg > 14.0)
              ? THREE.MathUtils.clamp(((vLat - 2.2) / 4.5) * THREE.MathUtils.clamp((slipDeg - 14.0) / 14.0, 0, 1), 0, 1)
              : 0;
          const handbrakeSlide =
            (i >= 2 && this.handbrake && absSpeed > 3.3)
              ? THREE.MathUtils.clamp((absSpeed - 3.0) / 6.0, 0.45, 1.0)
              : 0;
          const panicBrake =
            (this.brakeInput > 0.90 && absSpeed > 10.0)
              ? THREE.MathUtils.clamp((absSpeed - 10.0) / 8.0, 0, 0.55)
              : 0;

          wheelSlip = Math.max(lateralSlide, handbrakeSlide, panicBrake);
        }

        if (wheelSlip > maxSlip) maxSlip = wheelSlip;

        if (cp && wheelSlip > 0.28 && absSpeed > 2.5) {
          this._stampSkidmark(i, cp, Math.min(0.62, (wheelSlip - 0.22) * 0.85));
          if (wheelSlip > 0.42 && Math.random() < wheelSlip * 0.40) {
            this._spawnSmoke(
              new THREE.Vector3(cp.x, cp.y + 0.08, cp.z),
              new THREE.Vector3((Math.random() - 0.5) * 0.8, 0.45 + Math.random() * 0.4, (Math.random() - 0.5) * 0.8),
              0.72, 0.24, 1.0, 0.20 * Math.min(1, wheelSlip)
            );
          }
        } else {
          this.lastSkidPos[i] = null;
        }

        const sLen = v.wheelSuspensionLength(i) ?? sp.suspEqLen;
        const compRate = (this.prevSuspLen[i] - sLen) / dt;
        if (compRate > 0.58 && this.audio) {
          this.audio.playSuspensionThump(Math.min(1, (compRate - 0.45) * 0.9));
          if (cameraRig) cameraRig.addShake(Math.min(0.06, compRate * 0.025));
        }
        this.prevSuspLen[i] = sLen;
      } else {
        this.lastSkidPos[i] = null;
      }
    }
    this.groundedRatio = contactCount / 4;
    this.tireSlip += (Math.min(1, maxSlip) - this.tireSlip) * Math.min(1, dt * 12);

    this.impactCooldown = Math.max(0, this.impactCooldown - dt);
    const curVel = this._tmpV1.set(linVel.x, linVel.y, linVel.z);
    const dv = curVel.distanceTo(this.prevLinVel);
    if (dv > 2.4 && this.impactCooldown <= 0) {
      const intensity = Math.min(1, (dv - 2.0) / 8.0);
      if (this.audio) this.audio.playCollisionImpact(intensity);
      if (cameraRig) cameraRig.addShake(intensity * 0.20);
      this.impactCooldown = 0.28;
    }
    this.prevLinVel.copy(curVel);
  }

  _applyAntiRollBar(leftIdx, rightIdx, stiffness, dt) {
    const v = this.vehicleController;
    const cb = this.chassisBody;
    const restLen = this.spec.suspRestLen;
    const lContact = v.wheelIsInContact(leftIdx);
    const rContact = v.wheelIsInContact(rightIdx);
    const lLen = lContact ? (v.wheelSuspensionLength(leftIdx) ?? restLen) : restLen;
    const rLen = rContact ? (v.wheelSuspensionLength(rightIdx) ?? restLen) : restLen;

    const travelDiff = (restLen - lLen) - (restLen - rLen);
    if (Math.abs(travelDiff) < 0.002) return;

    const force = travelDiff * stiffness;
    const q = this.getQuaternion();
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(q);
    const impMag = force * dt;

    if (lContact) {
      const hpL = v.wheelHardPoint(leftIdx);
      if (hpL) cb.applyImpulseAtPoint({ x: -up.x * impMag, y: -up.y * impMag, z: -up.z * impMag }, hpL, true);
    }
    if (rContact) {
      const hpR = v.wheelHardPoint(rightIdx);
      if (hpR) cb.applyImpulseAtPoint({ x: up.x * impMag, y: up.y * impMag, z: up.z * impMag }, hpR, true);
    }
  }

  _stampSkidmark(wheelIdx, cp, opacity) {
    const cur = new THREE.Vector3(cp.x, cp.y + 0.012, cp.z);
    const last = this.lastSkidPos[wheelIdx];
    if (!last) {
      this.lastSkidPos[wheelIdx] = cur;
      return;
    }
    const dist = last.distanceTo(cur);
    if (dist < 0.16) return;
    if (dist > 2.5) {
      this.lastSkidPos[wheelIdx] = cur;
      return;
    }

    const mesh = this.skidPool[this.skidIndex];
    this.skidIndex = (this.skidIndex + 1) % this.skidPool.length;
    mesh.position.copy(last).add(cur).multiplyScalar(0.5);
    const dir = cur.clone().sub(last);
    mesh.rotation.y = Math.atan2(dir.x, dir.z);
    mesh.scale.set(1, 1, dist * 1.06);
    mesh.material.opacity = opacity;
    mesh.visible = true;
    this.lastSkidPos[wheelIdx] = cur;
  }

  syncVisuals(dt, alpha = 1.0) {
    const sp = this.spec;
    const nMap = sp.nodes;
    const a = THREE.MathUtils.clamp(alpha, 0, 1);
    this.renderPos.lerpVectors(this.prevPos, this.currPos, a);
    this.renderQuat.slerpQuaternions(this.prevQuat, this.currQuat, a);
    this.chassisGroup.position.copy(this.renderPos);
    this.chassisGroup.quaternion.copy(this.renderQuat);

    // 1. Sync all 4 wheels (handles both Niva separate PIVOT_Steer nodes AND VAZ-2108 direct wheel nodes!)
    const wheelNodeNames = [nMap.wheelFL, nMap.wheelFR, nMap.wheelRL, nMap.wheelRR];
    const steerNodeNames = [nMap.steerFL, nMap.steerFR, null, null];

    for (let i = 0; i < 4; i++) {
      const suspLen = THREE.MathUtils.lerp(this.prevWheelSusp[i], this.currWheelSusp[i], a);
      const deltaY = THREE.MathUtils.clamp(sp.suspEqLen - suspLen, -0.15, 0.16);
      const steerAngle = THREE.MathUtils.lerp(this.prevWheelSteer[i], this.currWheelSteer[i], a);
      const spinAngle = THREE.MathUtils.lerp(this.prevWheelSpin[i], this.currWheelSpin[i], a);

      const sName = steerNodeNames[i];
      const wName = wheelNodeNames[i];
      if (sName && this.nodes[sName]) {
        const sNode = this.nodes[sName];
        sNode.position.y = this.basePos[sName].y + deltaY;
        sNode.rotation.set(0, steerAngle, 0);
        if (wName && this.nodes[wName]) {
          this.nodes[wName].rotation.set(spinAngle, 0, 0);
        }
      } else if (wName && this.nodes[wName]) {
        const wNode = this.nodes[wName];
        wNode.position.y = this.basePos[wName].y + deltaY;
        wNode.rotation.order = 'YXZ';
        wNode.rotation.set(spinAngle, i < 2 ? steerAngle : 0, 0);
      }
    }

    // 2. Steering wheel rotation along exact calibrated steering shaft axis
    if (nMap.steeringWheel && this.nodes[nMap.steeringWheel] && this.baseQuats[nMap.steeringWheel]) {
      const swAngle = sp.steerSign * this.steerNormalized * Math.PI * 2 * sp.steerTurnsHalf;
      this._tmpQ.setFromAxisAngle(this._steerAxisVec, swAngle);
      if (sp.id === 'vaz2108') {
        this.nodes[nMap.steeringWheel].quaternion.copy(this._tmpQ).multiply(this.baseQuats[nMap.steeringWheel]);
      } else {
        this.nodes[nMap.steeringWheel].quaternion.copy(this.baseQuats[nMap.steeringWheel]).multiply(this._tmpQ);
      }
    }

    // 3. Doors, Hood, Tailgate & Fuel Door animations
    this.doorFLOpen += (this.doorFLTarget - this.doorFLOpen) * Math.min(1, dt * 8.5);
    if (nMap.doorFL && this.nodes[nMap.doorFL]) {
      this.nodes[nMap.doorFL].rotation.y = -this.doorFLOpen * THREE.MathUtils.degToRad(58);
    }
    this.doorFROpen += (this.doorFRTarget - this.doorFROpen) * Math.min(1, dt * 8.5);
    if (nMap.doorFR && this.nodes[nMap.doorFR]) {
      this.nodes[nMap.doorFR].rotation.y = this.doorFROpen * THREE.MathUtils.degToRad(58);
    }
    this.hoodAnim += ((this.hoodOpen ? 1 : 0) - this.hoodAnim) * Math.min(1, dt * 6.0);
    if (nMap.hood && this.nodes[nMap.hood]) {
      this.nodes[nMap.hood].rotation.x = this.hoodAnim * THREE.MathUtils.degToRad(sp.id === 'vaz2108' ? -46 : 48);
    }
    this.tailgateAnim += ((this.tailgateOpen ? 1 : 0) - this.tailgateAnim) * Math.min(1, dt * 6.0);
    if (nMap.tailgate && this.nodes[nMap.tailgate]) {
      this.nodes[nMap.tailgate].rotation.x = this.tailgateAnim * THREE.MathUtils.degToRad(64);
    }
    this.fuelDoorAnim += ((this.fuelDoorOpen ? 1 : 0) - this.fuelDoorAnim) * Math.min(1, dt * 9.0);
    if (nMap.fuelDoor && this.nodes[nMap.fuelDoor]) {
      this.nodes[nMap.fuelDoor].rotation.y = this.fuelDoorAnim * THREE.MathUtils.degToRad(72);
    }

    // 4. Wipers (when present on model)
    if (nMap.wiperFL && (this.wipersOn || this.wiperPhase > 0.02)) {
      this.wiperPhase += dt * 3.1;
      const cycle = Math.floor(this.wiperPhase / Math.PI);
      if (cycle !== this.lastWiperCycle) {
        this.lastWiperCycle = cycle;
        if (this.wipersOn && this.audio) this.audio.playWiperSwish();
        if (!this.wipersOn) this.wiperPhase = 0;
      }
      const sweep = this.wipersOn || this.wiperPhase > 0 ? Math.sin(this.wiperPhase) * 0.5 + 0.5 : 0;
      const frontAngle = sweep * THREE.MathUtils.degToRad(74);
      const rearAngle = -sweep * THREE.MathUtils.degToRad(72);

      for (const wk of [nMap.wiperFL, nMap.wiperFR]) {
        if (wk && this.nodes[wk] && this.baseQuats[wk]) {
          this._tmpQ.setFromAxisAngle(new THREE.Vector3(0, 1, 0), frontAngle);
          this.nodes[wk].quaternion.copy(this.baseQuats[wk]).multiply(this._tmpQ);
        }
      }
      if (nMap.wiperRear && this.nodes[nMap.wiperRear] && this.baseQuats[nMap.wiperRear]) {
        this._tmpQ.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rearAngle);
        this.nodes[nMap.wiperRear].quaternion.copy(this.baseQuats[nMap.wiperRear]).multiply(this._tmpQ);
      }
    }

    // 5. Lights & turn signals
    const braking = this.brakeInput > 0.08 || (this.handbrake && Math.abs(this.speedMs) > 0.5);
    const brakeGlow = braking ? 3.2 : (this.headlightsOn ? 0.75 : 0.10);
    for (const m of this.lightMats.brake) m.emissiveIntensity = brakeGlow;

    const revGlow = this.engineRunning && this.gear === -1 ? 2.4 : 0.0;
    for (const m of this.lightMats.reverse) m.emissiveIntensity = revGlow;

    if (this.blinkerDir !== 0) {
      this.blinkerTimer += dt;
      if (this.blinkerTimer >= 0.42) {
        this.blinkerTimer -= 0.42;
        this.blinkerPhaseOn = !this.blinkerPhaseOn;
        if (this.audio) this.audio.playBlinkerClick(this.blinkerPhaseOn);
      }
    } else {
      this.blinkerPhaseOn = false;
    }
    const glowL = this.blinkerDir === 1 && this.blinkerPhaseOn ? 3.6 : 0.14;
    const glowR = this.blinkerDir === -1 && this.blinkerPhaseOn ? 3.6 : 0.14;
    for (const m of this.lightMats.amberL) m.emissiveIntensity = glowL;
    for (const m of this.lightMats.amberR) m.emissiveIntensity = glowR;

    // 6. Tailpipe exhaust wisps
    if (this.engineRunning) {
      this.exhaustTimer += dt * (2.5 + this.rpm / 900);
      if (this.exhaustTimer >= 1.0) {
        this.exhaustTimer = 0;
        const [ex, ey, ez] = sp.exhaustLocal;
        const tailLocal = new THREE.Vector3(ex, ey - sp.cgHeight, ez);
        const tailWorld = tailLocal.applyQuaternion(this.chassisGroup.quaternion).add(this.chassisGroup.position);
        const backDir = new THREE.Vector3(0, 0.18, -1).applyQuaternion(this.chassisGroup.quaternion);
        this._spawnSmoke(
          tailWorld,
          backDir.multiplyScalar(0.8 + this.throttle * 1.4),
          0.65,
          0.11,
          0.42,
          0.12 + this.throttle * 0.10
        );
      }
    }

    for (const p of this.smokeParticles) {
      if (p.age < p.life) {
        p.age += dt;
        const t = p.age / p.life;
        if (t >= 1) p.sprite.visible = false;
        else {
          p.sprite.position.addScaledVector(p.vel, dt);
          p.vel.multiplyScalar(Math.exp(-dt * 2.2));
          p.vel.y += dt * 0.3;
          p.sprite.scale.setScalar(THREE.MathUtils.lerp(p.startScale, p.endScale, t));
          p.sprite.material.opacity = p.maxOpacity * (1 - t);
        }
      }
    }
  }
}
