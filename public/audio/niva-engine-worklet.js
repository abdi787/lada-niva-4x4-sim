/**
 * Lada Niva VAZ-21214 1.7L 8V Inline-4 (1-3-4-2) Procedural AudioWorkletProcessor
 * Runs at 48 kHz on the dedicated audio rendering thread:
 * - Crank-angle 4-stroke combustion synthesis with authentic 8-valve pulse envelope
 * - Multi-harmonic exhaust resonator + non-linear soft-clipping muffler waveshaper
 * - Throttle-modulated intake induction roar + off-throttle overrun burble
 * - Starter motor rhythmic compression cranking + electrical solenoid whine
 * - Iconic Lada Niva transfer case ("раздатка") helical gear whine (louder in 4L / LOCK)
 */
class NivaEngineProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.crankPhase = 0;        // 0..2 (2 revolutions = 720° 4-stroke cycle)
    this.starterPhase = 0;      // electrical starter motor whine phase
    this.crankPulsePhase = 0;   // starter compression thump (~3.5 Hz)
    this.whinePhase1 = 0;       // transfer case primary gear mesh
    this.whinePhase2 = 0;       // gearbox secondary whine
    this.exhaustLp1 = 0;        // 2-pole resonant exhaust filter state
    this.exhaustLp2 = 0;
    this.intakeLp = 0;
    this.burbleEnv = 0;
    this.prevThrottle = 0;
    this.combEnv = 0;
    this.lastCyl = -1;
    // Slight cylinder-to-cylinder variation typical of classic 8V VAZ-21214
    this.cylGains = [1.0, 0.94, 1.04, 0.97];
  }

  static get parameterDescriptors() {
    return [
      { name: 'rpm', defaultValue: 850, minValue: 0, maxValue: 7000, automationRate: 'k-rate' },
      { name: 'throttle', defaultValue: 0, minValue: 0, maxValue: 1, automationRate: 'k-rate' },
      { name: 'load', defaultValue: 0.15, minValue: 0, maxValue: 1, automationRate: 'k-rate' },
      { name: 'running', defaultValue: 0, minValue: 0, maxValue: 1, automationRate: 'k-rate' },
      { name: 'cranking', defaultValue: 0, minValue: 0, maxValue: 1, automationRate: 'k-rate' },
      { name: 'speedKmh', defaultValue: 0, minValue: 0, maxValue: 180, automationRate: 'k-rate' },
      { name: 'lowRange', defaultValue: 0, minValue: 0, maxValue: 1, automationRate: 'k-rate' },
      { name: 'diffLock', defaultValue: 0, minValue: 0, maxValue: 1, automationRate: 'k-rate' },
      { name: 'inCabin', defaultValue: 0, minValue: 0, maxValue: 1, automationRate: 'k-rate' },
    ];
  }

  process(_inputs, outputs, parameters) {
    const out = outputs[0][0];
    if (!out) return true;

    const rpm = Math.max(0, parameters.rpm[0]);
    const throttle = parameters.throttle[0];
    const load = parameters.load[0];
    const running = parameters.running[0];
    const cranking = parameters.cranking[0];
    const speedKmh = parameters.speedKmh[0];
    const lowRange = parameters.lowRange[0];
    const diffLock = parameters.diffLock[0];
    const inCabin = parameters.inCabin[0];

    // Detect rapid throttle lift above 2200 RPM for authentic overrun burble
    if (this.prevThrottle - throttle > 0.18 && rpm > 2200 && running > 0.5) {
      this.burbleEnv = Math.min(1.0, this.burbleEnv + 0.75);
    }
    this.prevThrottle += (throttle - this.prevThrottle) * 0.08;

    // 4-stroke inline-4: 1 full cycle = 2 crank revs -> firing freq = (RPM / 60) * 2
    const crankRps = rpm / 60.0;
    const cycleInc = (crankRps * 0.5) / sampleRate; // 0..1 = 720 degrees
    const twoPi = Math.PI * 2;

    // Dynamic exhaust low-pass cutoff (muffled cabin vs crisp exterior)
    const cabinMuffle = inCabin > 0.5 ? 0.62 : 1.0;
    const exhaustCutHz = (160 + rpm * 0.19 + throttle * 460 + load * 210) * cabinMuffle;
    const lpAlpha = Math.min(0.65, (twoPi * exhaustCutHz) / (sampleRate + twoPi * exhaustCutHz));

    // Transfer case ("раздатка") iconic gear whine frequency scales with speed & low-range
    const razdatkaFreq = 195 + speedKmh * (lowRange > 0.5 ? 11.5 : 6.4);
    const gearboxFreq = 110 + rpm * 0.14;
    const whineInc1 = razdatkaFreq / sampleRate;
    const whineInc2 = gearboxFreq / sampleRate;

    // Starter motor parameters (~210 RPM cranking = ~7 Hz compression pulses + 620 Hz gear whine)
    const starterInc = 590 / sampleRate;
    const crankPulseInc = 6.8 / sampleRate;

    const combDecay = Math.exp(-((34 + rpm * 0.015) / sampleRate));
    const burbleDecay = Math.exp(-4.5 / sampleRate);

    for (let i = 0; i < out.length; i++) {
      let sample = 0;

      // 1. Starter motor cranking
      if (cranking > 0.01) {
        this.starterPhase = (this.starterPhase + starterInc) % 1;
        this.crankPulsePhase = (this.crankPulsePhase + crankPulseInc) % 1;
        const compMod = 0.55 + 0.45 * Math.sin(this.crankPulsePhase * twoPi);
        const gearWhine =
          Math.sin(this.starterPhase * twoPi * (0.92 + 0.12 * compMod)) * 0.5 +
          Math.sin(this.starterPhase * twoPi * 2.02) * 0.25;
        const chug = Math.pow(Math.max(0, Math.sin(this.crankPulsePhase * twoPi)), 3) * 0.55;
        const grit = (Math.random() * 2 - 1) * 0.12 * compMod;
        sample += (gearWhine * 0.28 * compMod + chug * 0.42 + grit) * cranking;
      }

      // 2. Running VAZ-21214 1.7L Inline-4 Combustion Engine
      if (running > 0.005 && rpm > 120) {
        this.crankPhase = (this.crankPhase + cycleInc) % 1;
        // 4 evenly spaced firings per 720° cycle (0, 0.25, 0.50, 0.75)
        const cylFloat = this.crankPhase * 4.0;
        const cylIdx = Math.floor(cylFloat) & 3;
        if (cylIdx !== this.lastCyl) {
          this.lastCyl = cylIdx;
          const jitter = 0.92 + Math.random() * 0.16;
          this.combEnv = Math.min(1.4, this.combEnv + this.cylGains[cylIdx] * jitter * (0.45 + 0.65 * load));
        }
        this.combEnv *= combDecay;

        // Primary firing fundamental (2nd crank order for I4) + harmonics
        const f1 = this.crankPhase * 4.0 * twoPi; // firing order fundamental
        const f05 = this.crankPhase * 2.0 * twoPi; // crank rotational half-order rumble (classic rough idle!)
        const idleLump = Math.max(0, 1.0 - (rpm - 750) / 1400);

        const fundamental = Math.sin(f1) * 0.52;
        const subRumble = Math.sin(f05) * (0.26 + 0.22 * idleLump);
        const harm2 = Math.sin(f1 * 2.0 + 0.4) * (0.24 + 0.20 * throttle);
        const harm3 = Math.sin(f1 * 3.0 + 0.9) * (0.12 + 0.18 * throttle);
        const harm4 = Math.sin(f1 * 4.0) * (0.05 + 0.11 * throttle);
        const pulseBody = (Math.sin(f1) * 0.5 + 0.5) * this.combEnv * 0.42;

        // Raw combustion & exhaust waveform
        let rawExhaust = fundamental + subRumble + harm2 + harm3 + harm4 + pulseBody;

        // Non-linear warm exhaust waveshaper (soft saturation proportional to throttle load)
        const drive = 1.4 + throttle * 3.2 + load * 1.4;
        rawExhaust = Math.tanh(rawExhaust * drive) / Math.tanh(drive * 0.85);

        // 2-pole resonant exhaust muffler filter
        this.exhaustLp1 += lpAlpha * (rawExhaust - this.exhaustLp1);
        this.exhaustLp2 += lpAlpha * (this.exhaustLp1 - this.exhaustLp2);
        const exhaust = this.exhaustLp2 * (0.55 + 0.45 * load);

        // Intake induction airflow hiss + throaty mid-growl under throttle
        const wn = Math.random() * 2 - 1;
        this.intakeLp += 0.16 * (wn - this.intakeLp);
        const intake = (wn - this.intakeLp) * (0.03 + 0.17 * throttle * Math.min(1, rpm / 3500)) * (0.5 + 0.5 * Math.sin(f1));

        // Mechanical valvetrain / timing chain metallic tick subtle texture
        const valvetrain = Math.sin(f1 * 6.0) * (0.018 + 0.02 * (rpm / 5500));

        // Deceleration exhaust burble
        let burble = 0;
        if (this.burbleEnv > 0.01) {
          this.burbleEnv *= burbleDecay;
          const pop = Math.random() > 0.996 ? (Math.random() * 0.65) : 0;
          burble = (this.exhaustLp1 * 0.35 + pop) * this.burbleEnv * 0.45;
        }

        // 3. Iconic Lada Niva Transfer Case ("Раздатка") + Gearbox Whine
        this.whinePhase1 = (this.whinePhase1 + whineInc1) % 1;
        this.whinePhase2 = (this.whinePhase2 + whineInc2) % 1;
        const speedNorm = Math.min(1, speedKmh / 65);
        const razdatkaGain = speedNorm * (0.028 + 0.036 * lowRange + 0.022 * diffLock) * (0.4 + 0.6 * throttle);
        const tri1 = 2 * Math.abs(2 * this.whinePhase1 - 1) - 1;
        const whine = (Math.sin(this.whinePhase1 * twoPi) * 0.65 + tri1 * 0.35) * razdatkaGain +
                      Math.sin(this.whinePhase2 * twoPi) * (rpm / 5800) * 0.014 * (0.3 + 0.7 * load);

        sample += (exhaust * 0.72 + intake + valvetrain + burble + whine) * running;
      }

      // Soft master limiter inside worklet
      out[i] = Math.tanh(sample * 0.95);
    }

    return true;
  }
}

registerProcessor('niva-engine-processor', NivaEngineProcessor);
