import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

// Exact real-world Lada Niva VAZ-21214 / Niva Legend (1.7i 8V, 83 hp @ 5000 RPM, 129 Nm @ 4000 RPM)
const MASS_KG = 1285;             // Official factory curb weight (kg)
const CG_HEIGHT = 0.59;           // Settled CG height from Rapier calibration (wheels kiss Y=0.000)
const WHEELBASE = 2.20;           // 2200 mm
const TRACK_FRONT = 1.43;         // 1430 mm
const WHEEL_RADIUS = 0.343;       // 175/80 R16 / 185/75 R16
const SUSP_REST_LEN = 0.32;
const SUSP_EQ_LEN = 0.2468;       // Static equilibrium suspension length (~215mm ground clearance)
const MAX_STEER_RAD = 0.46;       // 26.4 deg -> exact 11.0 m factory curb-to-curb turning circle!
const STEER_TURNS_HALF = 1.70;    // 3.4 turns lock-to-lock (±612 deg steering wheel rotation!)

// Authentic VAZ-21214 5-speed synchronized manual gearbox + Reverse ratios
const GEAR_RATIOS = {
  '-1': -3.53, // Reverse
  '0': 0.0,    // Neutral
  '1': 3.67,   // 0–40 km/h
  '2': 2.10,   // 20–68 km/h
  '3': 1.36,   // 35–103 km/h
  '4': 1.00,   // 50–137 km/h
  '5': 0.82,   // 65–142 km/h (Top speed!)
};
const FINAL_DRIVE = 3.90;         // Front & rear axle diff ratio
const TRANSFER_HIGH = 1.20;       // 4H High range
const TRANSFER_LOW = 2.135;       // 4L Low range
const DRIVETRAIN_EFF = 0.785;     // Permanent 4WD + transfer case + 3 diffs real mechanical efficiency
const AERO_CD = 0.395;            // Authentic boxy SUV drag coefficient
const FRONTAL_AREA = 2.36;        // m² (1.68m x 1.64m)
const ROLLING_CRR = 0.0162;       // 185/75 R16 all-terrain tire rolling resistance

// Optimal full-throttle upshift RPMs & real mechanical clutch-shift durations (ms) for VAZ-21214
const SHIFT_UP_RPM = { 1: 5300, 2: 5150, 3: 5050, 4: 4950 };
const SHIFT_DURATION_S = {
  '1->2': 0.420, // 420 ms — wide ratio drop + heavy cast-iron flywheel rev match
  '2->3': 0.380, // 380 ms
  '3->4': 0.360, // 360 ms
  '4->5': 0.380, // 380 ms
  down:   0.240, // 240 ms crisp downshift
  manual: 0.340, // 340 ms manual shift throw + clutch engagement
};

// Authentic VAZ-21214 1.7i 8V SOHC dyno torque curve: 83 hp (61 kW) @ 5000 RPM, 129 Nm @ 4000 RPM, cutoff 5700 RPM
function sampleEngineTorque(rpm) {
  const pts = [
    [600, 74],
    [1000, 92],
    [1500, 106],
    [2000, 115],
    [2500, 121],
    [3000, 125],
    [3500, 128],
    [4000, 129.0],  // Peak torque: 129 Nm @ 4000 RPM
    [4500, 124.0],
    [5000, 116.5],  // Peak power: 83 hp (61 kW) @ 5000 RPM
    [5400, 102.0],  // Classic 8-valve top-end drop-off
    [5650, 84.0],
    [5800, 0.0],    // Factory ECU rev limiter
  ];
  if (rpm <= pts[0][0]) return pts[0][1];
  if (rpm >= pts[pts.length - 1][0]) return 0;
  for (let i = 0; i < pts.length - 1; i++) {
    const [r0, t0] = pts[i];
    const [r1, t1] = pts[i + 1];
    if (rpm >= r0 && rpm <= r1) {
      return t0 + ((rpm - r0) / (r1 - r0)) * (t1 - t0);
    }
  }
  return 0;
}

export class NivaVehicle {
  constructor(scene, world, RAPIER, audio) {
    this.scene = scene;
    this.world = world;
    this.RAPIER = RAPIER;
    this.audio = audio;

    this.chassisGroup = new THREE.Group();
    this.chassisGroup.name = 'Niva_ChassisGroup';
    this.scene.add(this.chassisGroup);

    // GLB node references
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

    // Rapier objects
    this.chassisBody = null;
    this.vehicleController = null;

    // Drivetrain & engine simulation state
    this.engineRunning = false;
    this.crankingTimer = 0;
    this.rpm = 0;
    this.throttle = 0;
    this.brakeInput = 0;
    this.handbrake = false;
    this.engineLoad = 0.15;
    this.gear = 1;            // -1 = R, 0 = N, 1..5
    this.manualMode = false;
    this.lowRange = false;    // false = 4H (1.20), true = 4L (2.135)
    this.diffLock = false;
    this.shiftCooldown = 0;
    this.shiftTimer = 0;      // Active mechanical clutch-shift pause (360–420 ms)
    this.pendingGear = 1;
    this.isShifting = false;
    this.lastShiftLabel = '';

    // Built-in Racelogic-style 0–60 & 0–100 km/h precision chronometer!
    this.accelTimerActive = false;
    this.accelElapsed = 0;
    this.time0to60 = null;
    this.time0to100 = null;

    // Steering state
    this.steerNormalized = 0; // -1 (right) .. +1 (left)
    this.speedMs = 0;
    this.speedKmh = 0;
    this.tireSlip = 0;
    this.groundedRatio = 1;

    // Lighting & accessories state
    this.headlightsOn = false;
    this.blinkerDir = 0; // -1 right, 0 off, +1 left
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

    // Interpolation state (Glenn Fiedler fixed-timestep smoothing -> ZERO vibration on 60/120/144Hz!)
    this.prevPos = new THREE.Vector3();
    this.currPos = new THREE.Vector3();
    this.renderPos = new THREE.Vector3();
    this.prevQuat = new THREE.Quaternion();
    this.currQuat = new THREE.Quaternion();
    this.renderQuat = new THREE.Quaternion();
    this.prevWheelSusp = [SUSP_EQ_LEN, SUSP_EQ_LEN, SUSP_EQ_LEN, SUSP_EQ_LEN];
    this.currWheelSusp = [SUSP_EQ_LEN, SUSP_EQ_LEN, SUSP_EQ_LEN, SUSP_EQ_LEN];
    this.prevWheelSteer = [0, 0, 0, 0];
    this.currWheelSteer = [0, 0, 0, 0];
    this.prevWheelSpin = [0, 0, 0, 0];
    this.currWheelSpin = [0, 0, 0, 0];
    this.reverseHoldTimer = 0;

    // Previous suspension compression for bump thump detection
    this.prevSuspLen = [SUSP_EQ_LEN, SUSP_EQ_LEN, SUSP_EQ_LEN, SUSP_EQ_LEN];
    this.prevLinVel = new THREE.Vector3();
    this.impactCooldown = 0;

    // Skidmark decals & smoke particles
    this.skidPool = [];
    this.skidIndex = 0;
    this.lastSkidPos = [null, null, null, null];
    this.smokeParticles = [];
    this.exhaustTimer = 0;
    this.smokeTimer = 0;

    this._tmpV1 = new THREE.Vector3();
    this._tmpV2 = new THREE.Vector3();
    this._tmpQ = new THREE.Quaternion();
  }

  async init(spawnPos = new THREE.Vector3(0, 0, 0), spawnYaw = 0) {
    this._initPhysics(spawnPos, spawnYaw);
    await this._loadModel();
    this._initVfx();
    this.syncVisuals(0.016);
  }

  _initPhysics(spawnPos, spawnYaw) {
    const R = this.RAPIER;
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), spawnYaw);

    const rbDesc = R.RigidBodyDesc.dynamic()
      .setTranslation(spawnPos.x, spawnPos.y + CG_HEIGHT + 0.02, spawnPos.z)
      .setRotation({ x: q.x, y: q.y, z: q.z, w: q.w })
      .setCcdEnabled(true)
      .setLinearDamping(0.0)
      .setAngularDamping(0.35);
    this.chassisBody = this.world.createRigidBody(rbDesc);

    // Compound chassis collider with authentic 55% Front / 45% Rear Lada Niva weight distribution!
    const lowerCol = R.ColliderDesc.cuboid(0.80, 0.31, 1.78)
      .setTranslation(0, 0.04, 0.13)
      .setMass(MASS_KG * 0.84)
      .setFriction(0.45)
      .setRestitution(0.12);
    this.world.createCollider(lowerCol, this.chassisBody);

    const upperCol = R.ColliderDesc.cuboid(0.68, 0.26, 0.96)
      .setTranslation(0, 0.68, -0.25)
      .setMass(MASS_KG * 0.16)
      .setFriction(0.35)
      .setRestitution(0.10);
    this.world.createCollider(upperCol, this.chassisBody);

    // Raycast Vehicle Controller (Y-up = 1, +Z forward = 2)
    const v = this.world.createVehicleController(this.chassisBody);
    v.indexUpAxis = 1;
    v.setIndexForwardAxis = 2;

    // 4 Wheels matching exact Lada Niva GLB hardpoints: [FL, FR, RL, RR]
    const wheelSpecs = [
      { x: +0.715, y: 0.0, z: +1.100, isFront: true },  // 0: Front Left
      { x: -0.715, y: 0.0, z: +1.100, isFront: true },  // 1: Front Right
      { x: +0.700, y: 0.0, z: -1.100, isFront: false }, // 2: Rear Left
      { x: -0.700, y: 0.0, z: -1.100, isFront: false }, // 3: Rear Right
    ];

    const dirDown = new R.Vector3(0, -1, 0);
    const axleLeft = new R.Vector3(-1, 0, 0);

    wheelSpecs.forEach((ws, i) => {
      v.addWheel(new R.Vector3(ws.x, ws.y, ws.z), dirDown, axleLeft, SUSP_REST_LEN, WHEEL_RADIUS);
      // Authentic soft long-travel Lada Niva off-road coil springs tuned for 55/45 F/R weight distribution!
      v.setWheelSuspensionStiffness(i, ws.isFront ? 34.5 : 29.0);
      v.setWheelSuspensionCompression(i, ws.isFront ? 5.0 : 4.4);
      v.setWheelSuspensionRelaxation(i, ws.isFront ? 5.7 : 5.1);
      v.setWheelMaxSuspensionTravel(i, 0.22);
      v.setWheelMaxSuspensionForce(i, 15000);
      v.setWheelFrictionSlip(i, ws.isFront ? 3.2 : 3.5);
      v.setWheelSideFrictionStiffness(i, ws.isFront ? 1.85 : 2.05);
    });

    this.vehicleController = v;
    this.snapInterpolation();
  }

  /** Capture current Rapier body & wheel state into prev buffers BEFORE stepping physics */
  capturePrevState() {
    const t = this.chassisBody.translation();
    const r = this.chassisBody.rotation();
    this.prevPos.set(t.x, t.y, t.z);
    this.prevQuat.set(r.x, r.y, r.z, r.w);
    const v = this.vehicleController;
    for (let i = 0; i < 4; i++) {
      this.prevWheelSusp[i] = v.wheelSuspensionLength(i) ?? SUSP_EQ_LEN;
      this.prevWheelSteer[i] = v.wheelSteering(i) ?? 0;
      this.prevWheelSpin[i] = v.wheelRotation(i) ?? 0;
    }
  }

  /** Capture updated Rapier body & wheel state into curr buffers AFTER world.step() */
  captureCurrState() {
    const t = this.chassisBody.translation();
    const r = this.chassisBody.rotation();
    this.currPos.set(t.x, t.y, t.z);
    this.currQuat.set(r.x, r.y, r.z, r.w);
    const v = this.vehicleController;
    for (let i = 0; i < 4; i++) {
      this.currWheelSusp[i] = v.wheelSuspensionLength(i) ?? SUSP_EQ_LEN;
      this.currWheelSteer[i] = v.wheelSteering(i) ?? 0;
      this.currWheelSpin[i] = v.wheelRotation(i) ?? 0;
    }
  }

  /** Snap prev == curr == render (used on spawn / reset to avoid warp trails) */
  snapInterpolation() {
    this.capturePrevState();
    this.captureCurrState();
    this.renderPos.copy(this.currPos);
    this.renderQuat.copy(this.currQuat);
  }

  async _loadModel() {
    const loader = new GLTFLoader();
    const modelUrl = new URL(`${import.meta.env.BASE_URL}models/lada_niva.glb`, document.baseURI).href;
    const gltf = await loader.loadAsync(modelUrl);
    this.visualRoot = gltf.scene;
    // Align GLB ground (Y=0) cleanly beneath Rapier CG (Y=0.59)
    this.visualRoot.position.set(0, -CG_HEIGHT, 0);
    this.chassisGroup.add(this.visualRoot);

    // Inspect hierarchy, enable crisp shadows, and upgrade PBR clearcoat/glass/light materials!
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
          // Upgrade classic gloss white Lada paint to true clearcoat MeshPhysicalMaterial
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
            if (Array.isArray(obj.material)) obj.material[idx] = phys;
            else obj.material = phys;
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
            if (Array.isArray(obj.material)) obj.material[idx] = glass;
            else obj.material = glass;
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
            c.emissiveIntensity = 0.15;
            if (Array.isArray(obj.material)) obj.material[idx] = c;
            else obj.material = c;
            this.lightMats.headlight.push(c);
          } else if (mName.includes('Light_WhiteDRL')) {
            const c = m.clone();
            c.emissive = new THREE.Color(0xfff6e0);
            c.emissiveIntensity = 0.15;
            if (Array.isArray(obj.material)) obj.material[idx] = c;
            else obj.material = c;
            this.lightMats.drl.push(c);
          } else if (mName.includes('Light_Red')) {
            const c = m.clone();
            c.emissive = new THREE.Color(0xd91108);
            c.emissiveIntensity = 0.12;
            if (Array.isArray(obj.material)) obj.material[idx] = c;
            else obj.material = c;
            this.lightMats.brake.push(c);
          } else if (mName.includes('Light_Reverse')) {
            const c = m.clone();
            c.emissive = new THREE.Color(0xffffff);
            c.emissiveIntensity = 0.0;
            if (Array.isArray(obj.material)) obj.material[idx] = c;
            else obj.material = c;
            this.lightMats.reverse.push(c);
          } else if (mName.includes('Light_Amber')) {
            // Separate Left vs Right turn signal lenses by owner object name!
            const c = m.clone();
            c.emissive = new THREE.Color(0xff7700);
            c.emissiveIntensity = 0.14;
            if (Array.isArray(obj.material)) obj.material[idx] = c;
            else obj.material = c;
            const ownerName = this._findNamedAncestor(obj);
            if (ownerName.endsWith('_L') || ownerName.includes('_L_')) {
              this.lightMats.amberL.push(c);
            } else {
              this.lightMats.amberR.push(c);
            }
          }
        });
      }
    });

    // Store initial rest transforms of all animatable nodes
    const animKeys = [
      'PIVOT_Steer_FL', 'PIVOT_Steer_FR',
      'SM_Niva_Wheel_FL', 'SM_Niva_Wheel_FR', 'SM_Niva_Wheel_RL', 'SM_Niva_Wheel_RR',
      'SM_Niva_Door_FL', 'SM_Niva_Door_FR', 'SM_Niva_Hood', 'SM_Niva_Tailgate', 'SM_Niva_FuelDoor',
      'SM_Niva_SteeringWheel', 'SM_Niva_Wiper_FL', 'SM_Niva_Wiper_FR', 'SM_Niva_Wiper_Rear',
    ];
    for (const k of animKeys) {
      const n = this.nodes[k];
      if (n) {
        this.baseQuats[k] = n.quaternion.clone();
        this.basePos[k] = n.position.clone();
      }
    }

    // Real functional Headlight SpotLights attached to front nose
    for (const sx of [+0.575, -0.575]) {
      const spot = new THREE.SpotLight(0xfff1d2, 0, 34, Math.PI * 0.27, 0.55, 1.3);
      spot.position.set(sx, 0.75 - CG_HEIGHT, 1.72);
      const tgt = new THREE.Object3D();
      tgt.position.set(sx * 0.85, 0.18 - CG_HEIGHT, 14.0);
      this.chassisGroup.add(spot);
      this.chassisGroup.add(tgt);
      spot.target = tgt;
      this.headlightSpots.push(spot);
    }
  }

  _findNamedAncestor(obj) {
    let cur = obj;
    while (cur) {
      if (cur.name && cur.name.startsWith('SM_Niva_')) return cur.name;
      cur = cur.parent;
    }
    return '';
  }

  _initVfx() {
    // Pool of 360 continuous feathered concrete tire skidmark ribbons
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

    // Soft tire smoke & exhaust vapor pool (48 billboarded puffs)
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
    this.crankingTimer = 0.68; // Realistic 0.68s starter motor crank!
  }

  stopEngine() {
    this.engineRunning = false;
    this.crankingTimer = 0;
  }

  toggleIgnition() {
    if (this.engineRunning || this.crankingTimer > 0) {
      this.stopEngine();
    } else {
      this.startEngine();
    }
  }

  toggleHeadlights() {
    this.headlightsOn = !this.headlightsOn;
    const intensity = this.headlightsOn ? 22.0 : 0.0;
    for (const s of this.headlightSpots) s.intensity = intensity;
    for (const m of this.lightMats.headlight) m.emissiveIntensity = this.headlightsOn ? 2.6 : 0.15;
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
    this.lowRange = !this.lowRange;
    if (this.audio) this.audio.playGearShift();
  }

  toggleDiffLock() {
    this.diffLock = !this.diffLock;
    if (this.audio) this.audio.playGearShift();
  }

  toggleManualMode() {
    this.manualMode = !this.manualMode;
  }

  shiftUp() {
    if (!this.manualMode || this.isShifting) return;
    if (this.gear < 5) {
      this._beginGearShift(this.gear + 1, SHIFT_DURATION_S.manual);
    }
  }

  shiftDown() {
    if (!this.manualMode || this.isShifting) return;
    if (this.gear > -1) {
      this._beginGearShift(this.gear - 1, SHIFT_DURATION_S.down);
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
    this.hoodOpen = !this.hoodOpen;
    if (this.audio) {
      if (this.hoodOpen) this.audio.playDoorOpen();
      else this.audio.playDoorClose();
    }
  }

  toggleTailgate() {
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
    this.fuelDoorOpen = !this.fuelDoorOpen;
    if (this.audio) {
      if (this.fuelDoorOpen) this.audio.playDoorOpen();
      else this.audio.playDoorClose();
    }
  }

  /**
   * Raycast from the free mouse cursor onto interactive Lada Niva body parts
   * (doors + handles/mirrors/glass, clamshell hood, tailgate + rear glass, fuel door).
   */
  pickInteractivePart(raycaster) {
    if (!this.visualRoot) return null;
    const hits = raycaster.intersectObject(this.visualRoot, true);
    if (!hits.length) return null;

    // Walk up ancestor chain of the closest mesh hit (skipping tiny non-interactive overlays only if needed)
    for (const hit of hits) {
      let cur = hit.object;
      while (cur && cur !== this.visualRoot) {
        const n = cur.name || '';
        if (n === 'SM_Niva_Door_FL') {
          return {
            id: 'DOOR_FL',
            label: this.doorFLTarget > 0.5 ? 'Закрыть левую дверь' : 'Открыть левую дверь',
            toggle: () => this.toggleDoorFL(),
          };
        }
        if (n === 'SM_Niva_Door_FR') {
          return {
            id: 'DOOR_FR',
            label: this.doorFRTarget > 0.5 ? 'Закрыть правую дверь' : 'Открыть правую дверь',
            toggle: () => this.toggleDoorFR(),
          };
        }
        if (n === 'SM_Niva_Hood') {
          return {
            id: 'HOOD',
            label: this.hoodOpen ? 'Закрыть капот' : 'Открыть капот',
            toggle: () => this.toggleHood(),
          };
        }
        if (n === 'SM_Niva_Tailgate') {
          return {
            id: 'TAILGATE',
            label: this.tailgateOpen ? 'Закрыть багажник' : 'Открыть багажник',
            toggle: () => this.toggleTailgate(),
          };
        }
        if (n === 'SM_Niva_FuelDoor') {
          return {
            id: 'FUEL_DOOR',
            label: this.fuelDoorOpen ? 'Закрыть лючок бака' : 'Открыть лючок бака',
            toggle: () => this.toggleFuelDoor(),
          };
        }
        cur = cur.parent;
      }
      // First solid hit belongs to non-interactive body/wheel -> stop so we don't click through the car!
      break;
    }
    return null;
  }

  getPosition() {
    const t = this.chassisBody.translation();
    return new THREE.Vector3(t.x, t.y - CG_HEIGHT, t.z);
  }

  getQuaternion() {
    const r = this.chassisBody.rotation();
    return new THREE.Quaternion(r.x, r.y, r.z, r.w);
  }

  /** Smoothly interpolated render-frame ground position (eliminates 60/120Hz chase-camera vibration!) */
  getRenderedPosition() {
    return new THREE.Vector3(this.renderPos.x, this.renderPos.y - CG_HEIGHT, this.renderPos.z);
  }

  /** Smoothly interpolated render-frame orientation */
  getRenderedQuaternion() {
    return this.renderQuat.clone();
  }

  getLinearVelocity() {
    const v = this.chassisBody.linvel();
    return new THREE.Vector3(v.x, v.y, v.z);
  }

  /**
   * Fixed-timestep physics update (60 Hz): drivetrain, 4x4 torque split, Ackermann steering,
   * anti-roll bar stabilization, handbrake drift friction, and aerodynamic drag!
   */
  stepPhysics(dt, controls, cameraRig) {
    const v = this.vehicleController;
    const cb = this.chassisBody;

    // 1. Starter Cranking & Engine Lifecycle
    if (this.crankingTimer > 0) {
      this.crankingTimer -= dt;
      this.rpm = 240 + Math.sin(this.crankingTimer * 35) * 40;
      if (this.crankingTimer <= 0) {
        this.crankingTimer = 0;
        this.engineRunning = true;
        this.rpm = 1420; // Lively startup flare!
      }
    }

    // Current signed forward speed along vehicle local +Z
    this.speedMs = v.currentVehicleSpeed();
    this.speedKmh = this.speedMs * 3.6;

    // Input extraction (when driving vs parked)
    let rawGas = controls.active ? controls.gas : 0;
    let rawBrake = controls.active ? controls.brake : 0;
    let rawSteer = controls.active ? controls.steer : 0; // +1 left, -1 right
    this.handbrake = controls.active ? controls.handbrake : !this.engineRunning;

    // 2. Smart Automatic Gearbox + Authoritative Brake-Overrides-Gas Logic!
    this.shiftCooldown = Math.max(0, this.shiftCooldown - dt);
    let throttleCmd = 0;
    let footBrakeCmd = 0;

    if (!this.manualMode) {
      if (rawBrake > 0.05) {
        // S / Down ALWAYS brakes first if moving forward (overrides W immediately!)
        if (this.speedMs > 0.35) {
          footBrakeCmd = rawBrake;
          throttleCmd = 0;
          this.reverseHoldTimer = 0.36; // Clean planted hold at zero before engaging Reverse
        } else if (this.reverseHoldTimer > 0) {
          footBrakeCmd = rawBrake;
          throttleCmd = 0;
          this.reverseHoldTimer -= dt;
        } else {
          // Stopped -> engage Reverse cleanly!
          if (this.gear !== -1) {
            this.gear = -1;
            if (this.audio) this.audio.playGearShift();
          }
          throttleCmd = rawBrake;
        }
      } else if (rawGas > 0.05) {
        this.reverseHoldTimer = 0;
        if (this.speedMs < -0.35) {
          // Moving backward while pressing W -> strong progressive brake first!
          footBrakeCmd = rawGas;
          throttleCmd = 0;
        } else {
          if (this.gear <= 0) this.gear = 1;
          throttleCmd = rawGas;
        }
      } else {
        this.reverseHoldTimer = 0;
      }

      // Automatic upshift & downshift points with REAL mechanical clutch shift pause (360–420 ms)!
      if (this.gear >= 1 && !this.isShifting && this.shiftCooldown <= 0) {
        const upThreshold = SHIFT_UP_RPM[this.gear];
        if (upThreshold && this.rpm >= upThreshold && this.gear < 5 && throttleCmd > 0.15) {
          const dur = SHIFT_DURATION_S[`${this.gear}->${this.gear + 1}`] ?? 0.38;
          this._beginGearShift(this.gear + 1, dur);
        } else if (this.rpm < 1700 && this.gear > 1) {
          this._beginGearShift(this.gear - 1, SHIFT_DURATION_S.down);
        }
      }
    } else {
      // Pure Manual Mode: S always cuts throttle & brakes strongly
      footBrakeCmd = rawBrake;
      throttleCmd = rawBrake > 0.05 ? 0 : rawGas;
    }

    // Active mechanical clutch-shift pause (cuts engine torque while heavy flywheel revs drop cleanly!)
    if (this.isShifting) {
      this.shiftTimer -= dt;
      if (this.shiftTimer <= 0) {
        this.isShifting = false;
        this.gear = this.pendingGear;
        this.shiftCooldown = 0.32;
      }
    }

    // Instant throttle cut when braking or clutching between gears; progressive hydraulic pedal ramp
    if (footBrakeCmd > 0.05 || this.isShifting) {
      this.throttle += (0 - this.throttle) * Math.min(1, dt * 32);
    } else {
      this.throttle += (throttleCmd - this.throttle) * Math.min(1, dt * 11);
    }
    this.brakeInput += (footBrakeCmd - this.brakeInput) * Math.min(1, dt * 10);

    // 3. Engine RPM & VAZ-21214 1.7i (83 hp @ 5000, 129 Nm @ 4000) Torque Curve
    const gearRatio = GEAR_RATIOS[String(this.gear)] ?? 0;
    const transferRatio = this.lowRange ? TRANSFER_LOW : TRANSFER_HIGH;
    const totalRatio = Math.abs(gearRatio) * transferRatio * FINAL_DRIVE;

    if (this.engineRunning) {
      const wheelRpm = (Math.abs(this.speedMs) / (2 * Math.PI * WHEEL_RADIUS)) * 60;
      const idleRpm = 830 + Math.sin(performance.now() * 0.011) * 16;

      if (this.isShifting) {
        // Realistic cast-iron flywheel RPM decay smoothly toward the incoming gear's matched RPM
        const nextRatio = Math.abs(GEAR_RATIOS[String(this.pendingGear)] ?? 0) * transferRatio * FINAL_DRIVE;
        const matchedRpm = Math.max(idleRpm, wheelRpm * nextRatio);
        this.rpm += (matchedRpm - this.rpm) * Math.min(1, dt * 6.5);
      } else if (this.gear === 0) {
        const freeTarget = idleRpm + this.throttle * 4750;
        const rate = this.throttle > 0.05 ? 6.2 : 3.2;
        this.rpm += (freeTarget - this.rpm) * Math.min(1, dt * rate);
      } else {
        const coupledRpm = wheelRpm * totalRatio;
        const minLaunchRpm = idleRpm + this.throttle * 1150;
        const targetRpm = Math.min(5780, Math.max(minLaunchRpm, coupledRpm));
        this.rpm += (targetRpm - this.rpm) * Math.min(1, dt * 11);
      }
    } else if (this.crankingTimer <= 0) {
      this.rpm += (0 - this.rpm) * Math.min(1, dt * 6);
    }

    // Racelogic-style 0–60 & 0–100 km/h precision chronometer (auto-arms at standstill!)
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
      if (this.speedKmh >= 60 && this.time0to60 === null) {
        this.time0to60 = this.accelElapsed;
      }
      if (this.speedKmh >= 100 && this.time0to100 === null) {
        this.time0to100 = this.accelElapsed;
        this.accelTimerActive = false;
      }
      if (this.brakeInput > 0.35 || this.speedKmh < 0.5) {
        this.accelTimerActive = false;
      }
    }

    // Compute real wheel force in Newtons across permanent 4WD (0 torque while clutch is depressed!)
    let forcePerWheel = 0;
    if (this.engineRunning && !this.isShifting && this.gear !== 0 && this.brakeInput < 0.08) {
      const engTorque = sampleEngineTorque(this.rpm) * this.throttle;
      const sign = this.gear > 0 ? 1 : -1;
      const totalDriveForce = (engTorque * totalRatio * DRIVETRAIN_EFF) / WHEEL_RADIUS;
      const engineBrake = (1 - this.throttle) * Math.tanh(this.speedMs * 2.2) * (105 + totalRatio * 18);
      forcePerWheel = (sign * totalDriveForce - engineBrake) * 0.25;
      this.engineLoad = THREE.MathUtils.clamp(this.throttle * 0.82 + Math.min(0.22, Math.abs(this.speedMs) * 0.012), 0.12, 1.0);
    } else {
      this.engineLoad = 0.08;
    }

    // 4. Speed-Sensitive Steering with True Ackermann Geometry!
    const absSpeed = Math.abs(this.speedMs);
    const speedSteerScale = 1.0 / (1.0 + absSpeed * 0.068);
    const steerRate = rawSteer !== 0 ? 4.4 : 6.2;
    const targetSteer = rawSteer * speedSteerScale;
    this.steerNormalized += (targetSteer - this.steerNormalized) * Math.min(1, dt * steerRate);

    const baseSteerAngle = this.steerNormalized * MAX_STEER_RAD;
    let steerFL = baseSteerAngle;
    let steerFR = baseSteerAngle;
    if (Math.abs(baseSteerAngle) > 0.005) {
      const turnRadius = WHEELBASE / Math.tan(Math.abs(baseSteerAngle));
      const inner = Math.atan(WHEELBASE / Math.max(0.6, turnRadius - TRACK_FRONT * 0.5));
      const outer = Math.atan(WHEELBASE / (turnRadius + TRACK_FRONT * 0.5));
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

    // 5. Planted Normal Cornering Grip + Controlled Handbrake Drift Physics!
    const frontFriction = this.diffLock ? 3.35 : 3.20;
    const rearFriction = this.handbrake ? 0.85 : (this.diffLock ? 3.65 : 3.50);
    const frontSideStiff = 1.85;
    const rearSideStiff = this.handbrake ? 0.36 : 2.05;

    // Rapier wheel brake produces realistic gentle front suspension dive (clamped near 0 to NEVER overshoot);
    // velocity-clamped hydraulic braking matches real Lada Niva Legend 100–0 km/h (~45 m, ~8.6 m/s²)!
    const lowSpeedClamp = THREE.MathUtils.clamp((absSpeed - 0.6) / 3.0, 0.0, 1.0);
    const frontBrakeForce = this.brakeInput * 28.0 * lowSpeedClamp + (!controls.active && absSpeed < 1.2 ? 20.0 * lowSpeedClamp : 0);
    const rearBrakeForce = this.handbrake
      ? 56.0 * lowSpeedClamp
      : (this.brakeInput * 20.0 * lowSpeedClamp + (!controls.active && absSpeed < 1.2 ? 20.0 * lowSpeedClamp : 0));

    for (let i = 0; i < 4; i++) {
      const isFront = i < 2;
      const splitMult = this.diffLock ? 1.0 : (isFront ? 0.96 : 1.04);
      const wheelDrive = (this.brakeInput > 0.08 || (this.handbrake && (!isFront || rawGas < 0.1)))
        ? 0
        : forcePerWheel * splitMult;
      v.setWheelEngineForce(i, wheelDrive);
      v.setWheelBrake(i, isFront ? frontBrakeForce : rearBrakeForce);
      v.setWheelFrictionSlip(i, isFront ? frontFriction : rearFriction);
      v.setWheelSideFrictionStiffness(i, isFront ? frontSideStiff : rearSideStiff);
    }

    // Progressive hydraulic deceleration impulse (~8.6 m/s² total -> 100–0 km/h in ~45 m matching real Niva!)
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
          this.brakeInput * 5.0 * gripRatio +
          (this.handbrake && rawGas < 0.1 ? 6.2 * gripRatio : 0) +
          (!controls.active && absSpeed < 1.2 ? 5.5 * gripRatio : 0);
        const dvMax = Math.min(absFwd, extraDecel * dt);
        const imp = -Math.sign(fwdVel) * dvMax * MASS_KG;
        cb.applyImpulse({ x: fwdDir.x * imp, y: 0, z: fwdDir.z * imp }, true);
      } else if (this.brakeInput > 0.15 || this.handbrake || !controls.active) {
        cb.setLinvel({ x: linVelPre.x * 0.5, y: linVelPre.y, z: linVelPre.z * 0.5 }, true);
      }
    }

    // 6. Anti-Roll Bar Forces (prevents unrealistic rollover while preserving authentic Niva lean!)
    this._applyAntiRollBar(0, 1, 5600, dt);
    this._applyAntiRollBar(2, 3, 4200, dt);

    // 7. Authentic Aerodynamic Drag (Cd=0.395, A=2.36 m²) + All-Terrain Rolling Resistance (Crr=0.0162)
    // Calibrated directly to factory 142 km/h top speed & 17.0s 0–100 km/h!
    const linVel = cb.linvel();
    const speedSq = linVel.x * linVel.x + linVel.y * linVel.y + linVel.z * linVel.z;
    if (speedSq > 0.01) {
      const spd = Math.sqrt(speedSq);
      const dragMag = 0.5 * 1.225 * AERO_CD * FRONTAL_AREA * speedSq + ROLLING_CRR * MASS_KG * 9.81;
      const imp = -(dragMag * dt) / spd;
      cb.applyImpulse({ x: linVel.x * imp, y: 0, z: linVel.z * imp }, true);
    }

    // 8. Step Rapier Vehicle Controller!
    v.updateVehicle(dt);

    // 9. Detect TRUE Physical Tire Slip (lateral sliding velocity & slip angle — NEVER fires on normal grippy turns!)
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
          // True contact-patch velocity: v_patch = v_lin + omega x (cp - cg)
          const rx = cp.x - curPos.x;
          const ry = cp.y - curPos.y;
          const rz = cp.z - curPos.z;
          const vx = curLin.x + (curAng.y * rz - curAng.z * ry);
          const vz = curLin.z + (curAng.x * ry - curAng.y * rx);

          // Rotate wheel local right/forward axes by this wheel's actual steering angle!
          const wSteer = v.wheelSteering(i) ?? 0;
          const wQuat = this._tmpQ.copy(carQuat).multiply(
            new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), wSteer)
          );
          const wRight = this._tmpV1.set(1, 0, 0).applyQuaternion(wQuat);
          const wFwd = this._tmpV2.set(0, 0, 1).applyQuaternion(wQuat);

          const vLat = Math.abs(vx * wRight.x + vz * wRight.z);
          const vFwd = Math.abs(vx * wFwd.x + vz * wFwd.z);
          const slipDeg = Math.atan2(vLat, Math.max(1.8, vFwd)) * (180 / Math.PI);

          // 1. Real lateral tire slide (only triggers when genuinely sliding sideways: vLat > 2.2 m/s & slipDeg > 14°!)
          const lateralSlide =
            (vLat > 2.2 && slipDeg > 14.0)
              ? THREE.MathUtils.clamp(((vLat - 2.2) / 4.5) * THREE.MathUtils.clamp((slipDeg - 14.0) / 14.0, 0, 1), 0, 1)
              : 0;

          // 2. Rear handbrake lockup slide (Space pressed at speed > 12 km/h)
          const handbrakeSlide =
            (i >= 2 && this.handbrake && absSpeed > 3.3)
              ? THREE.MathUtils.clamp((absSpeed - 3.0) / 6.0, 0.45, 1.0)
              : 0;

          // 3. Emergency panic brake chirp from high speed (> 36 km/h at full foot brake)
          const panicBrake =
            (this.brakeInput > 0.90 && absSpeed > 10.0)
              ? THREE.MathUtils.clamp((absSpeed - 10.0) / 8.0, 0, 0.55)
              : 0;

          wheelSlip = Math.max(lateralSlide, handbrakeSlide, panicBrake);
        }

        if (wheelSlip > maxSlip) maxSlip = wheelSlip;

        // Stamp concrete skidmarks & tire smoke ONLY during genuine slip/handbrake/panic braking!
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

        // Suspension bump compression sound (speed bumps / landings)
        const sLen = v.wheelSuspensionLength(i) ?? SUSP_EQ_LEN;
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

    // Sudden velocity delta -> wall or obstacle collision impact sound + camera shake!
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
    const lContact = v.wheelIsInContact(leftIdx);
    const rContact = v.wheelIsInContact(rightIdx);
    const lLen = lContact ? (v.wheelSuspensionLength(leftIdx) ?? SUSP_REST_LEN) : SUSP_REST_LEN;
    const rLen = rContact ? (v.wheelSuspensionLength(rightIdx) ?? SUSP_REST_LEN) : SUSP_REST_LEN;

    const travelDiff = (SUSP_REST_LEN - lLen) - (SUSP_REST_LEN - rLen);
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
    // Place seamlessly halfway between last & cur and stretch to exact segment length (+4% overlap)
    mesh.position.copy(last).add(cur).multiplyScalar(0.5);
    const dir = cur.clone().sub(last);
    mesh.rotation.y = Math.atan2(dir.x, dir.z);
    mesh.scale.set(1, 1, dist * 1.06);
    mesh.material.opacity = opacity;
    mesh.visible = true;
    this.lastSkidPos[wheelIdx] = cur;
  }

  /**
   * Synchronize Three.js chassis, all 4 wheels + suspension travel, steering wheel,
   * doors, hood, tailgate, wipers, lights, and smoke/exhaust VFX every render frame
   * using smooth fixed-timestep interpolation alpha (ZERO fore-aft judder at 60/120/144Hz!).
   */
  syncVisuals(dt, alpha = 1.0) {
    const a = THREE.MathUtils.clamp(alpha, 0, 1);
    this.renderPos.lerpVectors(this.prevPos, this.currPos, a);
    this.renderQuat.slerpQuaternions(this.prevQuat, this.currQuat, a);
    this.chassisGroup.position.copy(this.renderPos);
    this.chassisGroup.quaternion.copy(this.renderQuat);

    // 1. Sync all 4 wheels smoothly interpolated: suspension vertical travel + steering yaw + rolling spin!
    const wheelNodeNames = ['SM_Niva_Wheel_FL', 'SM_Niva_Wheel_FR', 'SM_Niva_Wheel_RL', 'SM_Niva_Wheel_RR'];
    const steerNodeNames = ['PIVOT_Steer_FL', 'PIVOT_Steer_FR', null, null];

    for (let i = 0; i < 4; i++) {
      const suspLen = THREE.MathUtils.lerp(this.prevWheelSusp[i], this.currWheelSusp[i], a);
      const deltaY = THREE.MathUtils.clamp(SUSP_EQ_LEN - suspLen, -0.15, 0.16);
      const steerAngle = THREE.MathUtils.lerp(this.prevWheelSteer[i], this.currWheelSteer[i], a);
      const spinAngle = THREE.MathUtils.lerp(this.prevWheelSpin[i], this.currWheelSpin[i], a);

      const sName = steerNodeNames[i];
      const wName = wheelNodeNames[i];
      if (sName && this.nodes[sName]) {
        const sNode = this.nodes[sName];
        sNode.position.y = this.basePos[sName].y + deltaY;
        sNode.rotation.set(0, steerAngle, 0);
      }
      if (wName && this.nodes[wName]) {
        const wNode = this.nodes[wName];
        if (!sName) {
          wNode.position.y = this.basePos[wName].y + deltaY;
        }
        wNode.rotation.set(spinAngle, 0, 0);
      }
    }

    // 2. Steering Wheel rotation (authentic 3.4 turns lock-to-lock = ±612 deg; negative +Z = CCW left from driver POV!)
    if (this.nodes.SM_Niva_SteeringWheel && this.baseQuats.SM_Niva_SteeringWheel) {
      const swAngle = -this.steerNormalized * Math.PI * 2 * STEER_TURNS_HALF;
      this._tmpQ.setFromAxisAngle(new THREE.Vector3(0, 0, 1), swAngle);
      this.nodes.SM_Niva_SteeringWheel.quaternion.copy(this.baseQuats.SM_Niva_SteeringWheel).multiply(this._tmpQ);
    }

    // 3. Smooth Doors, Hood, Tailgate & Fuel Door mechanical animations
    this.doorFLOpen += (this.doorFLTarget - this.doorFLOpen) * Math.min(1, dt * 8.5);
    if (this.nodes.SM_Niva_Door_FL) {
      this.nodes.SM_Niva_Door_FL.rotation.y = -this.doorFLOpen * THREE.MathUtils.degToRad(58);
    }
    this.doorFROpen += (this.doorFRTarget - this.doorFROpen) * Math.min(1, dt * 8.5);
    if (this.nodes.SM_Niva_Door_FR) {
      this.nodes.SM_Niva_Door_FR.rotation.y = this.doorFROpen * THREE.MathUtils.degToRad(58);
    }
    this.hoodAnim += ((this.hoodOpen ? 1 : 0) - this.hoodAnim) * Math.min(1, dt * 6.0);
    if (this.nodes.SM_Niva_Hood) {
      this.nodes.SM_Niva_Hood.rotation.x = this.hoodAnim * THREE.MathUtils.degToRad(48);
    }
    this.tailgateAnim += ((this.tailgateOpen ? 1 : 0) - this.tailgateAnim) * Math.min(1, dt * 6.0);
    if (this.nodes.SM_Niva_Tailgate) {
      this.nodes.SM_Niva_Tailgate.rotation.x = this.tailgateAnim * THREE.MathUtils.degToRad(68);
    }
    this.fuelDoorAnim += ((this.fuelDoorOpen ? 1 : 0) - this.fuelDoorAnim) * Math.min(1, dt * 9.0);
    if (this.nodes.SM_Niva_FuelDoor) {
      this.nodes.SM_Niva_FuelDoor.rotation.y = this.fuelDoorAnim * THREE.MathUtils.degToRad(72);
    }

    // 4. Windshield & Rear Glass Wipers (sweeping cleanly flat on glass via local +Y!)
    if (this.wipersOn || this.wiperPhase > 0.02) {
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

      for (const wk of ['SM_Niva_Wiper_FL', 'SM_Niva_Wiper_FR']) {
        if (this.nodes[wk] && this.baseQuats[wk]) {
          this._tmpQ.setFromAxisAngle(new THREE.Vector3(0, 1, 0), frontAngle);
          this.nodes[wk].quaternion.copy(this.baseQuats[wk]).multiply(this._tmpQ);
        }
      }
      if (this.nodes.SM_Niva_Wiper_Rear && this.baseQuats.SM_Niva_Wiper_Rear) {
        this._tmpQ.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rearAngle);
        this.nodes.SM_Niva_Wiper_Rear.quaternion.copy(this.baseQuats.SM_Niva_Wiper_Rear).multiply(this._tmpQ);
      }
    }

    // 5. Brake Lights, Reverse Lights & Blinking Turn Signals
    const braking = this.brakeInput > 0.08 || (this.handbrake && Math.abs(this.speedMs) > 0.5);
    const brakeGlow = braking ? 3.2 : (this.headlightsOn ? 0.75 : 0.12);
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

    // 6. Subtle Rear-Left Tailpipe Exhaust Wisps + Smoke Particle Update
    if (this.engineRunning) {
      this.exhaustTimer += dt * (2.5 + this.rpm / 900);
      if (this.exhaustTimer >= 1.0) {
        this.exhaustTimer = 0;
        const tailLocal = new THREE.Vector3(0.46, 0.25 - CG_HEIGHT, -1.94);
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
        if (t >= 1) {
          p.sprite.visible = false;
        } else {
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
