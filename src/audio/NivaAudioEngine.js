/**
 * Complete Procedural Web Audio Sound Engine for Lada Niva 4x4 Proving Ground
 * - VAZ-21214 1.7L Inline-4 AudioWorklet (starter, idle, throttle load, overrun, transfer case whine)
 * - Dual-bandpass Tire Scrub & Concrete Drift Screech driven by live Rapier3D wheel slip
 * - Mechanical Lada steel Door Open latch & heavy Door Slam thud
 * - Dual-tone Soviet Lada Horn (410 Hz + 515 Hz)
 * - Turn Signal mechanical relay click, Wiper swish, Suspension thump, Wall collision impact
 * - Concrete FPP Footsteps synced to stride phase
 */
export class NivaAudioEngine {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.engineNode = null;
    this.engineGain = null;
    this.tireGain = null;
    this.tireFilter1 = null;
    this.tireFilter2 = null;
    this.rollGain = null;
    this.rollFilter = null;
    this.hornGain = null;
    this.hornOsc1 = null;
    this.hornOsc2 = null;
    this.noiseBuffer = null;
    this.ready = false;
    this.muted = false;
    this.initializing = false;
    this.fallbackOsc = null;
    this.fallbackGain = null;
  }

  async init() {
    if (this.ready || this.initializing) {
      if (this.ctx && this.ctx.state === 'suspended') {
        await this.ctx.resume();
      }
      return;
    }
    this.initializing = true;

    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    this.ctx = new AudioCtx();
    if (this.ctx.state === 'suspended') {
      await this.ctx.resume();
    }

    // Master bus with gentle dynamics compressor for clean punch without clipping
    const comp = this.ctx.createDynamicsCompressor();
    comp.threshold.value = -10;
    comp.knee.value = 14;
    comp.ratio.value = 4;
    comp.attack.value = 0.005;
    comp.release.value = 0.14;

    this.master = this.ctx.createGain();
    this.master.gain.value = 0.72;
    this.master.connect(comp);
    comp.connect(this.ctx.destination);

    // Shared 2.5s white noise buffer for tires, footsteps, impacts, wipers
    const len = Math.floor(this.ctx.sampleRate * 2.5);
    this.noiseBuffer = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = this.noiseBuffer.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;

    // 1. Engine AudioWorklet (with automatic fallback if AudioWorklet blocked)
    this.engineGain = this.ctx.createGain();
    this.engineGain.gain.value = 0.52;
    this.engineGain.connect(this.master);

    try {
      const workletUrl = new URL(`${import.meta.env.BASE_URL}audio/niva-engine-worklet.js`, document.baseURI).href;
      await this.ctx.audioWorklet.addModule(workletUrl);
      this.engineNode = new AudioWorkletNode(this.ctx, 'niva-engine-processor', {
        numberOfInputs: 0,
        numberOfOutputs: 1,
        outputChannelCount: [1],
      });
      // Slight body resonance EQ on exhaust output
      const bodyEq = this.ctx.createBiquadFilter();
      bodyEq.type = 'peaking';
      bodyEq.frequency.value = 115;
      bodyEq.Q.value = 1.4;
      bodyEq.gain.value = 4.5;
      this.engineNode.connect(bodyEq);
      bodyEq.connect(this.engineGain);
    } catch (err) {
      console.warn('AudioWorklet fallback active:', err);
      this._initFallbackEngine();
    }

    // 2. Dynamic Concrete Tire Screech (dual resonant bandpass mimicking rubber stick-slip)
    const tireSrc = this.ctx.createBufferSource();
    tireSrc.buffer = this.noiseBuffer;
    tireSrc.loop = true;

    this.tireFilter1 = this.ctx.createBiquadFilter();
    this.tireFilter1.type = 'bandpass';
    this.tireFilter1.frequency.value = 1480;
    this.tireFilter1.Q.value = 7.5;

    this.tireFilter2 = this.ctx.createBiquadFilter();
    this.tireFilter2.type = 'bandpass';
    this.tireFilter2.frequency.value = 2650;
    this.tireFilter2.Q.value = 6.0;

    this.tireGain = this.ctx.createGain();
    this.tireGain.gain.value = 0.0;

    tireSrc.connect(this.tireFilter1);
    tireSrc.connect(this.tireFilter2);
    this.tireFilter1.connect(this.tireGain);
    this.tireFilter2.connect(this.tireGain);
    this.tireGain.connect(this.master);
    tireSrc.start();

    // 3. Concrete Tire Rolling Road Noise (low rumble scaling with speed)
    const rollSrc = this.ctx.createBufferSource();
    rollSrc.buffer = this.noiseBuffer;
    rollSrc.loop = true;

    this.rollFilter = this.ctx.createBiquadFilter();
    this.rollFilter.type = 'lowpass';
    this.rollFilter.frequency.value = 180;
    this.rollFilter.Q.value = 0.9;

    this.rollGain = this.ctx.createGain();
    this.rollGain.gain.value = 0.0;

    rollSrc.connect(this.rollFilter);
    this.rollFilter.connect(this.rollGain);
    this.rollGain.connect(this.master);
    rollSrc.start();

    // 4. Dual-Tone Soviet Lada Horn (410 Hz + 515 Hz saw/tri mix through brass horn bandpass)
    this.hornGain = this.ctx.createGain();
    this.hornGain.gain.value = 0;
    const hornBp = this.ctx.createBiquadFilter();
    hornBp.type = 'bandpass';
    hornBp.frequency.value = 950;
    hornBp.Q.value = 1.1;

    this.hornOsc1 = this.ctx.createOscillator();
    this.hornOsc1.type = 'sawtooth';
    this.hornOsc1.frequency.value = 410;

    this.hornOsc2 = this.ctx.createOscillator();
    this.hornOsc2.type = 'sawtooth';
    this.hornOsc2.frequency.value = 515;

    this.hornOsc1.connect(hornBp);
    this.hornOsc2.connect(hornBp);
    hornBp.connect(this.hornGain);
    this.hornGain.connect(this.master);
    this.hornOsc1.start();
    this.hornOsc2.start();

    this.ready = true;
    this.initializing = false;
  }

  _initFallbackEngine() {
    this.fallbackOsc = this.ctx.createOscillator();
    this.fallbackOsc.type = 'sawtooth';
    this.fallbackOsc.frequency.value = 42;
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 260;
    this.fallbackGain = this.ctx.createGain();
    this.fallbackGain.gain.value = 0;
    this.fallbackOsc.connect(lp);
    lp.connect(this.fallbackGain);
    this.fallbackGain.connect(this.engineGain);
    this.fallbackOsc.start();
  }

  setMuted(muted) {
    this.muted = muted;
    if (this.master && this.ctx) {
      this.master.gain.setTargetAtTime(muted ? 0 : 0.72, this.ctx.currentTime, 0.04);
    }
  }

  /**
   * Update continuous vehicle audio state every frame.
   */
  updateVehicleAudio({
    rpm,
    throttle,
    load,
    running,
    cranking,
    speedKmh,
    lowRange,
    diffLock,
    inCabin,
    listenerDist,
    tireSlip,
    groundedRatio,
    rpmScale = 1.0,
    hasTransferWhine = true,
  }) {
    if (!this.ready || !this.ctx) return;
    const t = this.ctx.currentTime;

    // Distance attenuation when walking around the car in FPP (keeps idling car audible outside!)
    const distAtten = listenerDist <= 3.5 ? 1.0 : Math.max(0.12, 1.0 / (1.0 + (listenerDist - 3.5) * 0.14));
    this.engineGain.gain.setTargetAtTime(0.56 * distAtten, t, 0.05);

    if (this.engineNode) {
      const p = this.engineNode.parameters;
      p.get('rpm').setTargetAtTime(rpm * rpmScale, t, 0.03);
      p.get('throttle').setTargetAtTime(throttle, t, 0.03);
      p.get('load').setTargetAtTime(load, t, 0.04);
      p.get('running').setTargetAtTime(running ? 1 : 0, t, 0.05);
      p.get('cranking').setTargetAtTime(cranking ? 1 : 0, t, 0.02);
      p.get('speedKmh').setTargetAtTime(hasTransferWhine ? Math.abs(speedKmh) : 0, t, 0.04);
      p.get('lowRange').setTargetAtTime(hasTransferWhine && lowRange ? 1 : 0, t, 0.05);
      p.get('diffLock').setTargetAtTime(hasTransferWhine && diffLock ? 1 : 0, t, 0.05);
      p.get('inCabin').setTargetAtTime(inCabin ? 1 : 0, t, 0.06);
    } else if (this.fallbackOsc) {
      this.fallbackOsc.frequency.setTargetAtTime(Math.max(25, ((rpm * rpmScale) / 60) * 2), t, 0.04);
      this.fallbackGain.gain.setTargetAtTime(running ? 0.25 : 0, t, 0.05);
    }

    // Tire screech ONLY on genuine lateral slide, handbrake drift, or panic braking (0 on normal grippy turns!)
    const slipClamped = Math.max(0, Math.min(1, tireSlip)) * groundedRatio;
    const screechVol = slipClamped > 0.24 ? Math.pow((slipClamped - 0.24) / 0.76, 1.45) * 0.34 * distAtten : 0;
    this.tireGain.gain.setTargetAtTime(screechVol, t, 0.025);
    this.tireFilter1.frequency.setTargetAtTime(1250 + slipClamped * 520 + Math.min(400, speedKmh * 5), t, 0.04);
    this.tireFilter2.frequency.setTargetAtTime(2200 + slipClamped * 780, t, 0.04);

    // Road concrete rolling noise
    const speedNorm = Math.min(1, Math.abs(speedKmh) / 90);
    const rollVol = speedNorm * 0.22 * groundedRatio * distAtten;
    this.rollGain.gain.setTargetAtTime(rollVol, t, 0.05);
    this.rollFilter.frequency.setTargetAtTime(120 + speedNorm * 420, t, 0.06);
  }

  setHorn(active) {
    if (!this.ready || !this.ctx || !this.hornGain) return;
    this.hornGain.gain.setTargetAtTime(active ? 0.22 : 0.0, this.ctx.currentTime, 0.012);
  }

  /** Authentic heavy Russian Lada steel door latch click & opening creak */
  playDoorOpen() {
    if (!this.ready || !this.ctx) return;
    const t = this.ctx.currentTime;

    // Metallic handle/latch click
    const osc = this.ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(1650, t);
    osc.frequency.exponentialRampToValueAtTime(340, t + 0.045);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.24, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.055);
    osc.connect(g);
    g.connect(this.master);
    osc.start(t);
    osc.stop(t + 0.06);

    // Secondary mechanical clack 60ms later
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 1100;
    bp.Q.value = 3.0;
    const g2 = this.ctx.createGain();
    g2.gain.setValueAtTime(0.001, t + 0.05);
    g2.gain.linearRampToValueAtTime(0.22, t + 0.06);
    g2.gain.exponentialRampToValueAtTime(0.001, t + 0.14);
    src.connect(bp);
    bp.connect(g2);
    g2.connect(this.master);
    src.start(t + 0.05);
    src.stop(t + 0.16);
  }

  /** Solid metallic Lada Niva door slam thud! */
  playDoorClose() {
    if (!this.ready || !this.ctx) return;
    const t = this.ctx.currentTime;

    // Low sheet-metal cabin pressure thump
    const thump = this.ctx.createOscillator();
    thump.type = 'sine';
    thump.frequency.setValueAtTime(125, t);
    thump.frequency.exponentialRampToValueAtTime(36, t + 0.16);
    const g1 = this.ctx.createGain();
    g1.gain.setValueAtTime(0.55, t);
    g1.gain.exponentialRampToValueAtTime(0.001, t + 0.19);
    thump.connect(g1);
    g1.connect(this.master);
    thump.start(t);
    thump.stop(t + 0.21);

    // Sharp steel latch impact ring
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 480;
    bp.Q.value = 1.6;
    const g2 = this.ctx.createGain();
    g2.gain.setValueAtTime(0.38, t);
    g2.gain.exponentialRampToValueAtTime(0.001, t + 0.11);
    src.connect(bp);
    bp.connect(g2);
    g2.connect(this.master);
    src.start(t);
    src.stop(t + 0.13);
  }

  /** Classic mechanical Lada turn-signal relay click ("тик-так") */
  playBlinkerClick(isOn) {
    if (!this.ready || !this.ctx) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'square';
    osc.frequency.setValueAtTime(isOn ? 1150 : 880, t);
    osc.frequency.exponentialRampToValueAtTime(240, t + 0.018);
    const hp = this.ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 500;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.075, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.022);
    osc.connect(hp);
    hp.connect(g);
    g.connect(this.master);
    osc.start(t);
    osc.stop(t + 0.025);
  }

  /** Subtle rubber windshield wiper swish */
  playWiperSwish() {
    if (!this.ready || !this.ctx) return;
    const t = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(620, t);
    bp.frequency.linearRampToValueAtTime(980, t + 0.18);
    bp.Q.value = 4.0;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, t);
    g.gain.linearRampToValueAtTime(0.045, t + 0.08);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.24);
    src.connect(bp);
    bp.connect(g);
    g.connect(this.master);
    src.start(t);
    src.stop(t + 0.26);
  }

  /** Gear shift mechanical lever clunk */
  playGearShift() {
    if (!this.ready || !this.ctx) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(240, t);
    osc.frequency.exponentialRampToValueAtTime(95, t + 0.06);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.16, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.07);
    osc.connect(g);
    g.connect(this.master);
    osc.start(t);
    osc.stop(t + 0.08);
  }

  /** Suspension compression / speed-bump thump */
  playSuspensionThump(intensity = 0.5) {
    if (!this.ready || !this.ctx) return;
    const t = this.ctx.currentTime;
    const clamped = Math.min(1, Math.max(0.1, intensity));
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(90 + clamped * 35, t);
    osc.frequency.exponentialRampToValueAtTime(32, t + 0.12);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.28 * clamped, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.14);
    osc.connect(g);
    g.connect(this.master);
    osc.start(t);
    osc.stop(t + 0.15);
  }

  /** Wall / bumper collision metallic thud */
  playCollisionImpact(intensity = 0.5) {
    if (!this.ready || !this.ctx) return;
    const t = this.ctx.currentTime;
    const c = Math.min(1, Math.max(0.1, intensity));

    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(110, t);
    osc.frequency.exponentialRampToValueAtTime(28, t + 0.22);
    const g1 = this.ctx.createGain();
    g1.gain.setValueAtTime(0.65 * c, t);
    g1.gain.exponentialRampToValueAtTime(0.001, t + 0.25);
    osc.connect(g1);
    g1.connect(this.master);
    osc.start(t);
    osc.stop(t + 0.26);

    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 950 + c * 900;
    const g2 = this.ctx.createGain();
    g2.gain.setValueAtTime(0.45 * c, t);
    g2.gain.exponentialRampToValueAtTime(0.001, t + 0.20);
    src.connect(lp);
    lp.connect(g2);
    g2.connect(this.master);
    src.start(t);
    src.stop(t + 0.22);
  }

  /** Realistic concrete shoe footstep in FPP mode */
  playFootstep(isSprint = false, side = 0) {
    if (!this.ready || !this.ctx) return;
    const t = this.ctx.currentTime;
    const pitchMod = (side === 0 ? 1.0 : 1.08) * (0.94 + Math.random() * 0.12);

    // Heel tap on concrete
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = (isSprint ? 680 : 520) * pitchMod;
    bp.Q.value = 2.2;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(isSprint ? 0.16 : 0.10, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.065);
    src.connect(bp);
    bp.connect(g);
    g.connect(this.master);
    src.start(t);
    src.stop(t + 0.075);

    // Subtle shoe sole low thud
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(105 * pitchMod, t);
    osc.frequency.exponentialRampToValueAtTime(48, t + 0.05);
    const g2 = this.ctx.createGain();
    g2.gain.setValueAtTime(isSprint ? 0.12 : 0.07, t);
    g2.gain.exponentialRampToValueAtTime(0.001, t + 0.055);
    osc.connect(g2);
    g2.connect(this.master);
    osc.start(t);
    osc.stop(t + 0.06);
  }
}
