/**
 * Authentic VAZ-21214 Analog Dashboard Instrument Cluster & Clean Minimalist Mobile HUD Controller
 * - Desktop: Dual SVG analog Speedometer (0..160 km/h) & Tachometer (0..7 ×1000 RPM) + warning lamps
 * - Mobile: Ultra-clean minimalist compact top telemetry bar (Speed · Gear · 4H/4L + thin RPM bar)
 *           + dynamic touch layer visibility (FPP thumbstick/enter vs Driving pedals/steering)
 */
export class NivaHud {
  constructor() {
    this.el = {
      overlay: document.getElementById('start-overlay'),
      startBtn: document.getElementById('start-btn'),
      overlaySubtitle: document.getElementById('overlay-subtitle'),
      cursorTooltip: document.getElementById('cursor-tooltip'),
      modeBadge: document.getElementById('mode-badge'),
      accelBadge: document.getElementById('accel-badge'),
      interactPrompt: document.getElementById('interact-prompt'),
      interactKey: document.getElementById('interact-key'),
      interactLabel: document.getElementById('interact-label'),
      interactSub: document.getElementById('interact-sub'),
      cluster: document.getElementById('niva-cluster'),
      controlsBar: document.getElementById('controls-bar'),
      speedNeedle: document.getElementById('speed-needle'),
      rpmNeedle: document.getElementById('rpm-needle'),
      speedDigital: document.getElementById('speed-digital'),
      gearBadge: document.getElementById('gear-badge'),
      modeTrans: document.getElementById('trans-mode'),
      badge4x4: document.getElementById('badge-4x4'),
      badgeLock: document.getElementById('badge-lock'),
      lampLights: document.getElementById('lamp-lights'),
      lampBrake: document.getElementById('lamp-brake'),
      lampLeft: document.getElementById('lamp-left'),
      lampRight: document.getElementById('lamp-right'),
      lampWiper: document.getElementById('lamp-wiper'),
      lampEngine: document.getElementById('lamp-engine'),
      toast: document.getElementById('status-toast'),

      // Mobile compact telemetry & touch controls
      mobileHudBar: document.getElementById('mobile-hud-bar'),
      mSpeed: document.getElementById('m-speed'),
      mGear: document.getElementById('m-gear'),
      m4x4: document.getElementById('m-4x4'),
      mAccel: document.getElementById('m-accel'),
      mRpmFill: document.getElementById('m-rpm-fill'),
      touchControls: document.getElementById('touch-controls'),
      touchFpp: document.getElementById('touch-fpp'),
      touchDrive: document.getElementById('touch-drive'),
      touchEnterBtn: document.getElementById('touch-enter-btn'),
      touchSecondaryBtn: document.getElementById('touch-secondary-btn'),
      touchSecondaryLabel: document.getElementById('touch-secondary-label'),
      btnTouchLights: document.getElementById('btn-touch-lights'),
      btnTouch4x4: document.getElementById('btn-touch-4x4'),
    };

    this.displaySpeed = 0;
    this.displayRpm = 0;
    this.toastTimer = 0;
    this._lastInCarState = null;

    this._buildDialTicks();
  }

  /** Generate authentic Soviet VAZ-21214 analog tick marks & numerals inside both SVG dials */
  _buildDialTicks() {
    const ns = 'http://www.w3.org/2000/svg';

    const buildTicks = (groupId, minVal, maxVal, majorStep, minorStep, redStart = null) => {
      const g = document.getElementById(groupId);
      if (!g) return;
      for (let v = minVal; v <= maxVal + 0.001; v += minorStep) {
        const frac = (v - minVal) / (maxVal - minVal);
        const deg = -130 + frac * 260;
        const rad = ((deg - 90) * Math.PI) / 180;
        const isMajor = Math.abs(v % majorStep) < 0.01 || Math.abs((v % majorStep) - majorStep) < 0.01;
        const isRed = redStart !== null && v >= redStart;

        const rOut = 44;
        const rIn = isMajor ? 36.5 : 40;
        const line = document.createElementNS(ns, 'line');
        line.setAttribute('x1', (50 + Math.cos(rad) * rIn).toFixed(2));
        line.setAttribute('y1', (50 + Math.sin(rad) * rIn).toFixed(2));
        line.setAttribute('x2', (50 + Math.cos(rad) * rOut).toFixed(2));
        line.setAttribute('y2', (50 + Math.sin(rad) * rOut).toFixed(2));
        line.setAttribute('stroke', isRed ? '#dc2626' : '#f1efea');
        line.setAttribute('stroke-width', isMajor ? '1.8' : '0.9');
        line.setAttribute('stroke-opacity', isMajor ? '0.95' : '0.55');
        g.appendChild(line);

        if (isMajor) {
          const rTxt = 28.5;
          const txt = document.createElementNS(ns, 'text');
          txt.setAttribute('x', (50 + Math.cos(rad) * rTxt).toFixed(2));
          txt.setAttribute('y', (50 + Math.sin(rad) * rTxt + 2.4).toFixed(2));
          txt.setAttribute('text-anchor', 'middle');
          txt.setAttribute('font-size', maxVal > 20 ? '6.4' : '7.4');
          txt.setAttribute('font-family', '"IBM Plex Mono", monospace');
          txt.setAttribute('font-weight', '600');
          txt.setAttribute('fill', isRed ? '#ef4444' : '#e6e4de');
          txt.textContent = String(Math.round(v));
          g.appendChild(txt);
        }
      }
    };

    buildTicks('speed-ticks', 0, 160, 20, 10, null);
    buildTicks('rpm-ticks', 0, 7, 1, 0.5, 5.5);
  }

  setPaused(paused, hasStarted) {
    this.el.overlay.classList.toggle('is-hidden', !paused);
    if (this.el.touchControls) {
      this.el.touchControls.classList.toggle('is-visible', !paused && hasStarted);
    }
    if (hasStarted && paused) {
      this.el.startBtn.textContent = 'ПРОДОЛЖИТЬ';
      this.el.overlaySubtitle.textContent = 'Пауза · Нажми ПРОДОЛЖИТЬ, чтобы вернуться на полигон';
    }
  }

  showToast(text, duration = 2.0) {
    this.el.toast.textContent = text;
    this.el.toast.classList.add('is-visible');
    this.toastTimer = duration;
  }

  setCursorTooltip(visible, text = '', x = 0, y = 0) {
    const tip = this.el.cursorTooltip;
    if (!tip) return;
    if (visible && text) {
      tip.textContent = `ЛКМ · ${text}`;
      tip.style.left = `${x}px`;
      tip.style.top = `${y}px`;
      tip.classList.add('is-visible');
    } else {
      tip.classList.remove('is-visible');
    }
  }

  update(dt, { modeLabel, inCar, interaction, vehicle, paused = false, started = false }) {
    if (this.toastTimer > 0) {
      this.toastTimer -= dt;
      if (this.toastTimer <= 0) {
        this.el.toast.classList.remove('is-visible');
      }
    }

    document.documentElement.classList.toggle('is-driving', inCar);
    this.el.modeBadge.textContent = modeLabel;
    this.el.cluster.classList.toggle('is-visible', inCar);
    this.el.controlsBar.classList.toggle('is-driving', inCar);

    // Toggle Mobile Touch Layers & Compact Driving Telemetry Pill
    if (this.el.touchControls) {
      this.el.touchControls.classList.toggle('is-visible', started && !paused);
      this.el.touchFpp.classList.toggle('is-active', !inCar);
      this.el.touchDrive.classList.toggle('is-active', inCar);
    }
    if (this.el.mobileHudBar) {
      this.el.mobileHudBar.classList.toggle('is-visible', inCar && started && !paused);
    }

    // Only rebuild desktop controls bar HTML when driving mode actually changes
    if (this._lastInCarState !== inCar) {
      this._lastInCarState = inCar;
      if (inCar) {
        this.el.controlsBar.innerHTML =
          '<span><kbd>W/S</kbd> Газ/Тормоз</span>' +
          '<span><kbd>A/D</kbd> Руль</span>' +
          '<span><kbd>Space</kbd> Ручник</span>' +
          '<span><kbd>F</kbd> Выйти</span>' +
          '<span><kbd>C</kbd> Камера</span>' +
          '<span><kbd>T</kbd> 4H/4L</span>' +
          '<span><kbd>B</kbd> Блок. дифф</span>' +
          '<span><kbd>L</kbd> Фары</span>' +
          '<span><kbd>Z/X</kbd> Поворотники</span>' +
          '<span><kbd>K</kbd> Дворники</span>' +
          '<span><kbd>H</kbd> Сигнал</span>' +
          '<span><kbd>Мышь</kbd> Обзор/Клик</span>';
      } else {
        this.el.controlsBar.innerHTML =
          '<span><kbd>WASD</kbd> Ходьба</span>' +
          '<span><kbd>Shift</kbd> Бег</span>' +
          '<span><kbd>Space</kbd> Прыжок</span>' +
          '<span><kbd>Зажать мышь</kbd> Камера</span>' +
          '<span><kbd>Клик по Ниве</kbd> Двери/Капот/Багажник</span>' +
          '<span><kbd>F</kbd> Сесть в Ниву</span>' +
          '<span><kbd>Esc</kbd> Пауза</span>';
      }
    }

    // FPP Contextual Interaction Prompt (Desktop Pill + Mobile Prominent Enter Button)
    if (!inCar && interaction) {
      this.el.interactKey.textContent = interaction.key;
      this.el.interactLabel.textContent = interaction.label;
      if (interaction.secondary) {
        this.el.interactSub.textContent = `[${interaction.secondary.key}] ${interaction.secondary.label}`;
        this.el.interactSub.style.display = 'block';
      } else {
        this.el.interactSub.style.display = 'none';
      }
      this.el.interactPrompt.classList.add('is-visible');

      // Mobile Enter / Hood / Tailgate Buttons
      if (this.el.touchEnterBtn) {
        const canEnter = interaction.type === 'ENTER' || Boolean(interaction.secondary);
        this.el.touchEnterBtn.classList.toggle('is-visible', canEnter);
      }
      if (this.el.touchSecondaryBtn && this.el.touchSecondaryLabel) {
        const isPanel = interaction.type === 'HOOD' || interaction.type === 'TAILGATE';
        this.el.touchSecondaryBtn.classList.toggle('is-visible', isPanel);
        if (interaction.type === 'HOOD') {
          this.el.touchSecondaryLabel.textContent = vehicle?.hoodOpen ? 'ЗАКР. КАПОТ' : 'КАПОТ';
        } else if (interaction.type === 'TAILGATE') {
          this.el.touchSecondaryLabel.textContent = vehicle?.tailgateOpen ? 'ЗАКР. БАГАЖ' : 'БАГАЖНИК';
        }
      }
    } else {
      this.el.interactPrompt.classList.remove('is-visible');
      if (this.el.touchEnterBtn) this.el.touchEnterBtn.classList.remove('is-visible');
      if (this.el.touchSecondaryBtn) this.el.touchSecondaryBtn.classList.remove('is-visible');
    }

    if (!inCar && this.el.accelBadge) {
      this.el.accelBadge.classList.remove('is-visible');
    }

    // Driving Telemetry (Desktop Analog Cluster + Compact Mobile Telemetry Bar)
    if (inCar && vehicle) {
      const targetSpd = Math.min(160, Math.abs(vehicle.speedKmh));
      const targetRpm = Math.min(7000, vehicle.rpm);
      this.displaySpeed += (targetSpd - this.displaySpeed) * Math.min(1, dt * 12);
      this.displayRpm += (targetRpm - this.displayRpm) * Math.min(1, dt * 14);

      const spdInt = Math.round(this.displaySpeed);
      const spdPad = String(spdInt).padStart(3, '0');
      const gMap = { '-1': 'R', '0': 'N', '1': '1', '2': '2', '3': '3', '4': '4', '5': '5' };
      const gearChar = vehicle.isShifting ? '•' : (gMap[String(vehicle.gear)] || '1');

      // Desktop Analog Needles & Digital Readouts
      const spdDeg = -130 + (this.displaySpeed / 160) * 260;
      const rpmDeg = -130 + (this.displayRpm / 7000) * 260;
      this.el.speedNeedle.setAttribute('transform', `rotate(${spdDeg.toFixed(1)} 50 50)`);
      this.el.rpmNeedle.setAttribute('transform', `rotate(${rpmDeg.toFixed(1)} 50 50)`);
      this.el.speedDigital.textContent = spdPad;
      this.el.gearBadge.textContent = gearChar;
      this.el.modeTrans.textContent = vehicle.isShifting
        ? vehicle.lastShiftLabel
        : (vehicle.manualMode ? 'МКПП (Q/E)' : 'АВТО 5СТ');

      // Mobile Minimalist Top Telemetry Bar
      if (this.el.mSpeed) {
        this.el.mSpeed.textContent = spdPad;
        this.el.mGear.textContent = gearChar;
        this.el.m4x4.textContent = vehicle.lowRange ? '4L' : '4H';
        this.el.m4x4.classList.toggle('is-low', vehicle.lowRange);

        const rpmPct = Math.min(100, (this.displayRpm / 6000) * 100);
        this.el.mRpmFill.style.width = `${rpmPct.toFixed(1)}%`;
        this.el.mRpmFill.classList.toggle('is-redline', this.displayRpm >= 5200);

        if (vehicle.time0to100 !== null) {
          this.el.mAccel.textContent = `${vehicle.time0to100.toFixed(1)}с`;
          this.el.mAccel.classList.add('is-visible');
        } else if (vehicle.accelTimerActive && vehicle.accelElapsed > 0.2) {
          this.el.mAccel.textContent = `${vehicle.accelElapsed.toFixed(1)}с`;
          this.el.mAccel.classList.add('is-visible');
        } else {
          this.el.mAccel.classList.remove('is-visible');
        }
      }

      // Mobile utility chip states
      if (this.el.btnTouchLights) {
        this.el.btnTouchLights.classList.toggle('is-on', vehicle.headlightsOn);
        this.el.btnTouchLights.setAttribute('aria-pressed', String(vehicle.headlightsOn));
      }
      if (this.el.btnTouch4x4) {
        this.el.btnTouch4x4.textContent = vehicle.lowRange ? '4L' : '4H';
        this.el.btnTouch4x4.classList.toggle('is-low', vehicle.lowRange);
        this.el.btnTouch4x4.setAttribute('aria-pressed', String(vehicle.lowRange));
      }

      // Desktop Live 0–100 km/h stopwatch pill
      const ab = this.el.accelBadge;
      if (ab) {
        ab.classList.add('is-visible');
        if (vehicle.time0to100 !== null) {
          ab.classList.add('is-done');
          const s60 = vehicle.time0to60 ? ` · 0–60: ${vehicle.time0to60.toFixed(2)}с` : '';
          ab.textContent = `0–100: ${vehicle.time0to100.toFixed(2)} с${s60}`;
        } else if (vehicle.accelTimerActive) {
          ab.classList.remove('is-done');
          const s60 = vehicle.time0to60 ? ` · 0–60: ${vehicle.time0to60.toFixed(2)}с` : '';
          ab.textContent = `0–100: ${vehicle.accelElapsed.toFixed(2)} с${s60}`;
        } else {
          ab.classList.remove('is-done');
          ab.textContent = '0–100: старт с 0';
        }
      }

      this.el.badge4x4.textContent = vehicle.lowRange ? '4L ПОНИЖ' : '4H ВЫС';
      this.el.badge4x4.classList.toggle('is-active', vehicle.lowRange);
      this.el.badgeLock.classList.toggle('is-active', vehicle.diffLock);

      this.el.lampLights.classList.toggle('is-on', vehicle.headlightsOn);
      this.el.lampBrake.classList.toggle('is-on', vehicle.handbrake);
      this.el.lampLeft.classList.toggle('is-on', vehicle.blinkerDir === 1 && vehicle.blinkerPhaseOn);
      this.el.lampRight.classList.toggle('is-on', vehicle.blinkerDir === -1 && vehicle.blinkerPhaseOn);
      this.el.lampWiper.classList.toggle('is-on', vehicle.wipersOn);
      this.el.lampEngine.classList.toggle('is-on', !vehicle.engineRunning);
    }
  }
}
