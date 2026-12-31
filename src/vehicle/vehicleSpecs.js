/**
 * Authentic Factory & Rally Specifications for All Playable Vehicles
 * - 'niva':    Lada Niva 4x4 (VAZ-21214, 1.7i 8V, 83 hp, Permanent 4WD 4H/4L + Diff-Lock)
 * - 'vaz2108': VAZ-2108 Rally (Group A, 1.6 16V, 135 hp, FWD Tarmac Rally)
 *   3D Model Credit: "VAZ-2108 Rally" by matthew0451 (CC Attribution-NonCommercial)
 */
export const VEHICLE_LIST = ['niva', 'vaz2108'];

export const VEHICLE_SPECS = {
  niva: {
    id: 'niva',
    name: 'Lada Niva 4x4',
    shortName: 'NIVA 4x4',
    badge: 'ВАЗ-21214 · LADA NIVA 4x4',
    subtitle: '1.7i 8V · 83 л.с. · 4WD 4H/4L',
    tagline: 'Мягкая подвеска, постоянный полный привод и понижайка',
    engineLabel: '1.7i 8V',
    drivetrainLabel: '4WD',
    modelPath: 'models/lada_niva.glb',
    credit: '',

    // Mass & Dimensions
    massKg: 1285,
    cgHeight: 0.59,
    lowerCollider: { hx: 0.80, hy: 0.31, hz: 1.78, ox: 0, oy: 0.04, oz: 0.13, massFrac: 0.84 },
    upperCollider: { hx: 0.68, hy: 0.26, hz: 0.96, ox: 0, oy: 0.68, oz: -0.25, massFrac: 0.16 },
    bodyHalfW: 0.89,
    bodyHalfL: 1.90,
    doorSideOffset: 1.55,
    exhaustLocal: [0.46, 0.25, -1.94],

    // Wheelbase, Wheels & Suspension
    wheelbase: 2.20,
    trackFront: 1.43,
    wheelRadius: 0.343,
    suspRestLen: 0.32,
    suspEqLen: 0.2468,
    maxSuspTravel: 0.22,
    maxSuspForce: 15000,
    wheelSpecs: [
      { x: +0.715, y: 0.0, z: +1.100, isFront: true },
      { x: -0.715, y: 0.0, z: +1.100, isFront: true },
      { x: +0.700, y: 0.0, z: -1.100, isFront: false },
      { x: -0.700, y: 0.0, z: -1.100, isFront: false },
    ],
    suspStiffness: [34.5, 29.0], // [front, rear]
    suspComp: [5.0, 4.4],
    suspRelax: [5.7, 5.1],
    antiRoll: [5600, 4200],
    frictionSlip: { front: 3.20, frontLock: 3.35, rear: 3.50, rearLock: 3.65, rearHandbrake: 0.85 },
    sideStiff: { front: 1.85, rear: 2.05, rearHandbrake: 0.36 },
    brakeGain: { front: 28.0, rear: 20.0, handbrakeRear: 56.0, extraDecel: 5.0, hbDecel: 6.2 },

    // Steering
    maxSteerRad: 0.46,
    steerTurnsHalf: 1.70, // 3.4 turns lock-to-lock
    steerAxis: [0, 0, 1],
    steerUseBaseQuat: true,
    steerSign: -1,

    // Drivetrain & Aero
    drivetrain: '4WD',
    hasTransferCase: true,
    hasDiffLock: true,
    gearRatios: { '-1': -3.53, '0': 0.0, '1': 3.67, '2': 2.10, '3': 1.36, '4': 1.00, '5': 0.82 },
    finalDrive: 3.90,
    transferHigh: 1.20,
    transferLow: 2.135,
    drivetrainEff: 0.785,
    aeroCd: 0.395,
    frontalArea: 2.36,
    rollingCrr: 0.0162,

    // Engine Dyno & Shifting
    idleRpm: 830,
    maxRpm: 5780,
    launchBonusRpm: 1150,
    freeRevSpan: 4750,
    shiftUpRpm: { 1: 5300, 2: 5150, 3: 5050, 4: 4950 },
    shiftDownRpm: 1700,
    shiftDurationS: { '1->2': 0.42, '2->3': 0.38, '3->4': 0.36, '4->5': 0.38, down: 0.24, manual: 0.34 },
    engineBrakeBase: 105,
    engineBrakeRatio: 18,
    torqueCurve: [
      [600, 74], [1000, 92], [1500, 106], [2000, 115], [2500, 121], [3000, 125],
      [3500, 128], [4000, 129.0], [4500, 124.0], [5000, 116.5], [5400, 102.0], [5650, 84.0], [5800, 0.0],
    ],

    // Audio profile
    audioRpmScale: 1.0,
    audioHasTransferWhine: true,

    // HUD Dial Scales
    maxSpeedDial: 160,
    maxRpmDial: 7000,
    redlineRpm: 5200,
    statsPreview: { power: '83 л.с.', drive: '4WD 4H/4L', accel: '17.0 с', topSpeed: '142 км/ч' },

    // Camera Rig
    camera: {
      chaseDist: 5.10,
      farDist: 6.85,
      chaseHeight: 1.98,
      farHeight: 2.55,
      lookY: 1.02,
      cabinEye: [0.34, 1.29, -0.24],
    },

    // GLB Node Names
    nodePrefix: 'SM_Niva_',
    nodes: {
      wheelFL: 'SM_Niva_Wheel_FL',
      wheelFR: 'SM_Niva_Wheel_FR',
      wheelRL: 'SM_Niva_Wheel_RL',
      wheelRR: 'SM_Niva_Wheel_RR',
      steerFL: 'PIVOT_Steer_FL',
      steerFR: 'PIVOT_Steer_FR',
      doorFL: 'SM_Niva_Door_FL',
      doorFR: 'SM_Niva_Door_FR',
      hood: 'SM_Niva_Hood',
      tailgate: 'SM_Niva_Tailgate',
      fuelDoor: 'SM_Niva_FuelDoor',
      steeringWheel: 'SM_Niva_SteeringWheel',
      wiperFL: 'SM_Niva_Wiper_FL',
      wiperFR: 'SM_Niva_Wiper_FR',
      wiperRear: 'SM_Niva_Wiper_Rear',
    },
    headlightPos: [[+0.575, 0.75, 1.72], [-0.575, 0.75, 1.72]],
  },

  vaz2108: {
    id: 'vaz2108',
    name: 'ВАЗ-2108 Rally',
    shortName: 'ВАЗ-2108',
    badge: 'ВАЗ-2108 · RALLY 1.6 16V',
    subtitle: '1.6 16V · 135 л.с. · FWD Rally',
    tagline: 'Лёгкий раллийный кузов, острый руль и быстрый передний привод',
    engineLabel: '1.6 16V',
    drivetrainLabel: 'FWD',
    modelPath: 'models/vaz_2108_rally.glb',
    credit: '3D модель: VAZ-2108 Rally by matthew0451 (CC BY-NC)',

    // Mass & Dimensions (authentic Group A rally Samara: 920 kg, 62/38 F/R)
    massKg: 920,
    cgHeight: 0.49,
    lowerCollider: { hx: 0.84, hy: 0.27, hz: 1.92, ox: 0, oy: 0.05, oz: 0.29, massFrac: 0.85 },
    upperCollider: { hx: 0.66, hy: 0.24, hz: 1.05, ox: 0, oy: 0.62, oz: -0.22, massFrac: 0.15 },
    bodyHalfW: 0.94,
    bodyHalfL: 2.02,
    doorSideOffset: 1.60,
    exhaustLocal: [-0.36, 0.20, -1.96],

    // Exact measured wheelbase & wheel hardpoints from vaz_2108_rally.glb!
    wheelbase: 2.460,
    trackFront: 1.444,
    wheelRadius: 0.2916,
    suspRestLen: 0.22,
    suspEqLen: 0.165,
    maxSuspTravel: 0.14,
    maxSuspForce: 15000,
    wheelSpecs: [
      { x: +0.722, y: -0.033, z: +1.230, isFront: true },
      { x: -0.722, y: -0.033, z: +1.230, isFront: true },
      { x: +0.720, y: -0.033, z: -1.230, isFront: false },
      { x: -0.720, y: -0.033, z: -1.230, isFront: false },
    ],
    suspStiffness: [52.0, 38.0], // Firm tarmac rally springs tuned for 62/38 F/R!
    suspComp: [6.4, 5.2],
    suspRelax: [7.2, 6.0],
    antiRoll: [8800, 6200],
    frictionSlip: { front: 3.75, frontLock: 3.90, rear: 3.95, rearLock: 4.10, rearHandbrake: 0.72 },
    sideStiff: { front: 2.25, rear: 2.35, rearHandbrake: 0.30 },
    brakeGain: { front: 32.0, rear: 22.0, handbrakeRear: 62.0, extraDecel: 6.2, hbDecel: 7.4 },

    // Quick rally steering rack (2.9 turns lock-to-lock)
    maxSteerRad: 0.50,
    steerTurnsHalf: 1.45,
    steerAxis: [0.0, -0.2588, 0.9659], // Exact measured PCA normal of SM_Vaz2108_SteeringWheel!
    steerUseBaseQuat: true,
    steerSign: -1,

    // Close-ratio 5-speed FWD rally transaxle
    drivetrain: 'FWD',
    hasTransferCase: false,
    hasDiffLock: false,
    gearRatios: { '-1': -3.17, '0': 0.0, '1': 2.92, '2': 1.95, '3': 1.35, '4': 1.03, '5': 0.84 },
    finalDrive: 4.13,
    transferHigh: 1.00,
    transferLow: 1.00,
    drivetrainEff: 0.84,
    aeroCd: 0.39,
    frontalArea: 1.98,
    rollingCrr: 0.014,

    // High-revving 1.6L 16V rally engine: 135 hp @ 7000 RPM, 155 Nm @ 5200 RPM, cutoff 7600 RPM
    idleRpm: 1050,
    maxRpm: 7600,
    launchBonusRpm: 1650,
    freeRevSpan: 6100,
    shiftUpRpm: { 1: 7200, 2: 7100, 3: 7000, 4: 6900 },
    shiftDownRpm: 2600,
    shiftDurationS: { '1->2': 0.22, '2->3': 0.20, '3->4': 0.19, '4->5': 0.20, down: 0.16, manual: 0.19 },
    engineBrakeBase: 120,
    engineBrakeRatio: 22,
    torqueCurve: [
      [800, 82], [1500, 102], [2500, 120], [3500, 136], [4500, 149], [5200, 155.0],
      [6000, 150.0], [6500, 144.0], [7000, 135.5], [7350, 122.0], [7550, 95.0], [7650, 0.0],
    ],

    // Audio profile (higher pitch sport 16V, zero Niva transfer-case whine)
    audioRpmScale: 0.88,
    audioHasTransferWhine: false,

    // HUD Dial Scales
    maxSpeedDial: 220,
    maxRpmDial: 8000,
    redlineRpm: 6600,
    statsPreview: { power: '135 л.с.', drive: 'FWD Rally', accel: '~7.3 с', topSpeed: '~193 км/ч' },

    // Camera Rig
    camera: {
      chaseDist: 5.25,
      farDist: 7.10,
      chaseHeight: 1.80,
      farHeight: 2.38,
      lookY: 0.88,
      cabinEye: [0.35, 1.09, -0.05],
    },

    // GLB Node Names
    nodePrefix: 'SM_Vaz2108_',
    nodes: {
      wheelFL: 'SM_Vaz2108_Wheel_FL',
      wheelFR: 'SM_Vaz2108_Wheel_FR',
      wheelRL: 'SM_Vaz2108_Wheel_RL',
      wheelRR: 'SM_Vaz2108_Wheel_RR',
      steerFL: null,
      steerFR: null,
      doorFL: 'SM_Vaz2108_Door_FL',
      doorFR: 'SM_Vaz2108_Door_FR',
      hood: 'SM_Vaz2108_Hood',
      tailgate: 'SM_Vaz2108_Tailgate',
      fuelDoor: null,
      steeringWheel: 'SM_Vaz2108_SteeringWheel',
      wiperFL: null,
      wiperFR: null,
      wiperRear: null,
    },
    headlightPos: [[+0.54, 0.68, 1.98], [-0.54, 0.68, 1.98]],
  },
};

export function sampleSpecTorque(spec, rpm) {
  const pts = spec.torqueCurve;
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
