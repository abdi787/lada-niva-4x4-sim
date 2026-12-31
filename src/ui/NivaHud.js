import { VEHICLE_LIST, VEHICLE_SPECS } from '../vehicle/vehicleSpecs.js';

/**
 * Multi-Vehicle Dashboard Instrument Cluster, Garage Selector & Minimalist Mobile HUD Controller
 * - Dynamically rebuilds speedometer/tachometer scales (160/7k for Niva, 220/8k for VAZ-2108 Rally)
 * - Clean compact top telemetry pill + large multi-touch controls on mobile
 * - Sleek Garage Car Selector modal + quick-switch pills inside Start/Pause screen
 */
export class NivaHud {
  constructor() {
    this.el = {
      brandName: document.getElementById('brand-name'),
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
      engineSub: document.getElementById('engine-sub'),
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

      // Garage Selector & Start Quick Picker
      garageBtn: document.getElementById('garage-btn'),
      garageModal: document.getElementById('garage-modal'),
      garageCloseBtn: document.getElementById('garage-close-btn'),
      garageGrid: document.getElementById('garage-grid'),
      startCarPicker: document.getElementById('start-car-picker'),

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
    this._lastSpecId = null;
    this.maxSpeedDial = 160;
    this.maxRpmDial = 7000;
    this.redlineRpm = 5200;
    this.garageOpen = false;
    this.onSelectVehicle = null;

    this._buildDialTicks(160, 7, 5.5);
    this._renderCarSelectors('niva');
    this._wireGarageEvents();
  }

  _wireGarageEvents() {
    if (this.el.garageBtn) {
      this.el.garageBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.setGarageOpen(!this.garageOpen);
      });
    }
    if (this.el.garageCloseBtn) {
      this.el.garageCloseBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.setGarageOpen(false);
      });
    }
    if (this.el.garageModal) {
      this.el.garageModal.addEventListener('click', (e) => {
        if (e.target === this.el.garageModal) this.setGarageOpen(false);
      });
    }
  }

  setGarageOpen(open) {
    this.garageOpen = Boolean(open);
    if (this.el.garageModal) {
      this.el.garageModal.hidden = !this.garageOpen;
    }
    if (this.el.garageBtn) {
      this.el.garageBtn.setAttribute('aria-expanded', String(this.garageOpen));
    }
  }

  _renderCarSelectors(activeId) {
    if (this.el.garageGrid) {
      this.el.garageGrid.innerHTML = VEHICLE_LIST.map((id) => {
        const sp = VEHICLE_SPECS[id];
        const sel = id === activeId;
        return `
          <button type="button" class="car-card ${sel ? 'is-selected' : ''}" data-car-id="${id}" aria-pressed="${sel}">
            <div class="car-card-top">
              <span class="car-card-name">${sp.name}</span>
              <span class="car-card-badge">${sel ? 'ВЫБРАНО' : sp.drivetrainLabel}</span>
            </div>
            <div class="car-card-desc">${sp.tagline}</div>
            <div class="car-card-stats">
              <div class="car-stat"><span class="car-stat-k">Мотор</span><span class="car-stat-v">${sp.engineLabel}</span></div>
              <div class="car-stat"><span class="car-stat-k">Мощность</span><span class="car-stat-v">${sp.statsPreview.power}</span></div>
              <div class="car-stat"><span class="car-stat-k">0–100</span><span class="car-stat-v">${sp.statsPreview.accel}</span></div>
              <div class="car-stat"><span class="car-stat-k">Макс.</span><span class="car-stat-v">${sp.statsPreview.topSpeed}</span></div>
            </div>
          </button>
        `;
      }).join('');

      this.el.garageGrid.querySelectorAll('[data-car-id]').forEach((btn) => {
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          const id = btn.dataset.carId;
          this.setGarageOpen(false);
          this.onSelectVehicle?.(id);
        });
      });
    }

    if (this.el.startCarPicker) {
      this.el.startCarPicker.innerHTML = VEHICLE_LIST.map((id) => {
        const sp = VEHICLE_SPECS[id];
        const sel = id === activeId;
        return `
          <button type="button" class="start-car-pill ${sel ? 'is-selected' : ''}" data-start-car="${id}" role="radio" aria-checked="${sel}">
            <span class="scp-name">${sp.name}</span>
            <span class="scp-meta">${sp.statsPreview.power} · ${sp.drivetrainLabel}</span>
          </button>
        `;
      }).join('');

      this.el.startCarPicker.querySelectorAll('[data-start-car]').forEach((btn) => {
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          const id = btn.dataset.startCar;
          this.onSelectVehicle?.(id);
        });
      });
    }
  }

  /** Rebuild analog speedometer & tachometer tick marks whenever switching car */
  _buildDialTicks(maxSpeed = 160, maxRpmK = 7, redStartK = 5.5) {
    const ns = 'http://www.w3.org/2000/svg';
    const buildTicks = (groupId, minVal, maxVal, majorStep, minorStep, redStart = null) => {
      const g = document.getElementById(groupId);
      if (!g) return;
      g.innerHTML = '';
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
          txt.setAttribute('font-size', maxVal > 20 ? '6.0' : '7.4');
          txt.setAttribute('font-family', '"IBM Plex Mono", monospace');
          txt.setAttribute('font-weight', '600');
          txt.setAttribute('fill', isRed ? '#ef4444' : '#e6e4de');
          txt.textContent = String(Math.round(v));
          g.appendChild(txt);
        }
      }
    };

    const spdStep = maxSpeed >= 200 ? 40 : 20;
    const spdMinor = maxSpeed >= 200 ? 20 : 10;
    buildTicks('speed-ticks', 0, maxSpeed, spdStep, spdMinor, null);
    buildTicks('rpm-ticks', 0, maxRpmK, 1, 0.5, redStartK);
  }

  syncVehicleSpec(spec) {
    if (!spec || this._lastSpecId === spec.id) return;
    this._lastSpecId = spec.id;
    this.maxSpeedDial = spec.maxSpeedDial;
    this.maxRpmDial = spec.maxRpmDial;
    this.redlineRpm = spec.redlineRpm;
    this.displaySpeed = 0;
    this.displayRpm = 0;

    if (this.el.brandName) this.el.brandName.textContent = spec.badge;
    if (this.el.engineSub) this.el.engineSub.textContent = spec.engineLabel;
    this._buildDialTicks(spec.maxSpeedDial, spec.maxRpmDial / 1000, spec.redlineRpm / 1000);
    this._renderCarSelectors(spec.id);
    this._lastInCarState = null; // Force bottom legend refresh for 4WD vs FWD hints
  }

  setPaused(paused, hasStarted) {
    this.el.overlay.classList.toggle('is-hidden', !paused);
    if (this.el.touchControls) {
      this.el.touchControls.classList.toggle('is-visible', !paused && hasStarted);
    }
    if (hasStarted && paused) {
      this.el.startBtn.textContent = 'ПРОДОЛЖИТЬ';
      this.el.overlaySubtitle.textContent = 'Пауза · Можно сменить машину или вернуться на полигон';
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

    const sp = vehicle?.spec;
    if (sp && sp.id !== this._lastSpecId) {
      this.syncVehicleSpec(sp);
    }

    document.documentElement.classList.toggle('is-driving', inCar);
    this.el.modeBadge.textContent = modeLabel;
    this.el.cluster.classList.toggle('is-visible', inCar);
    this.el.controlsBar.classList.toggle('is-driving', inCar);

    if (this.el.touchControls) {
      this.el.touchControls.classList.toggle('is-visible', started && !paused && !this.garageOpen);
      this.el.touchFpp.classList.toggle('is-active', !inCar);
      this.el.touchDrive.classList.toggle('is-active', inCar);
    }
    if (this.el.mobileHudBar) {
      this.el.mobileHudBar.classList.toggle('is-visible', inCar && started && !paused);
    }

    if (this._lastInCarState !== inCar) {
      this._lastInCarState = inCar;
      if (inCar) {
        const awdHints = sp?.hasTransferCase
          ? '<span><kbd>T</kbd> 4H/4L</span><span><kbd>B</kbd> Блок. дифф</span>'
          : '<span><kbd>FWD</kbd> Ралли</span>';
        this.el.controlsBar.innerHTML =
          '<span><kbd>W/S</kbd> Газ/Тормоз</span>' +
          '<span><kbd>A/D</kbd> Руль</span>' +
          '<span><kbd>Space</kbd> Ручник</span>' +
          '<span><kbd>F</kbd> Выйти</span>' +
          '<span><kbd>C</kbd> Камера</span>' +
          awdHints +
          '<span><kbd>L</kbd> Фары</span>' +
          '<span><kbd>Z/X</kbd> Поворотники</span>' +
          '<span><kbd>H</kbd> Сигнал</span>' +
          '<span><kbd>Мышь</kbd> Обзор/Клик</span>';
      } else {
        this.el.controlsBar.innerHTML =
          '<span><kbd>WASD</kbd> Ходьба</span>' +
          '<span><kbd>Shift</kbd> Бег</span>' +
          '<span><kbd>Space</kbd> Прыжок</span>' +
          '<span><kbd>Зажать мышь</kbd> Камера</span>' +
          '<span><kbd>Клик по кузову</kbd> Двери/Капот/Багажник</span>' +
          `<span><kbd>F</kbd> Сесть в ${sp?.shortName || 'машину'}</span>` +
          '<span><kbd>АВТО</kbd> Выбор машины</span>';
      }
    }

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

    if (inCar && vehicle) {
      const targetSpd = Math.min(this.maxSpeedDial, Math.abs(vehicle.speedKmh));
      const targetRpm = Math.min(this.maxRpmDial, vehicle.rpm);
      this.displaySpeed += (targetSpd - this.displaySpeed) * Math.min(1, dt * 12);
      this.displayRpm += (targetRpm - this.displayRpm) * Math.min(1, dt * 14);

      const spdInt = Math.round(this.displaySpeed);
      const spdPad = String(spdInt).padStart(3, '0');
      const gMap = { '-1': 'R', '0': 'N', '1': '1', '2': '2', '3': '3', '4': '4', '5': '5' };
      const gearChar = vehicle.isShifting ? '•' : (gMap[String(vehicle.gear)] || '1');

      const spdDeg = -130 + (this.displaySpeed / this.maxSpeedDial) * 260;
      const rpmDeg = -130 + (this.displayRpm / this.maxRpmDial) * 260;
      this.el.speedNeedle.setAttribute('transform', `rotate(${spdDeg.toFixed(1)} 50 50)`);
      this.el.rpmNeedle.setAttribute('transform', `rotate(${rpmDeg.toFixed(1)} 50 50)`);
      this.el.speedDigital.textContent = spdPad;
      this.el.gearBadge.textContent = gearChar;
      this.el.modeTrans.textContent = vehicle.isShifting
        ? vehicle.lastShiftLabel
        : (vehicle.manualMode ? 'МКПП (Q/E)' : 'АВТО 5СТ');

      const dtShort = sp?.hasTransferCase ? (vehicle.lowRange ? '4L' : '4H') : 'FWD';

      if (this.el.mSpeed) {
        this.el.mSpeed.textContent = spdPad;
        this.el.mGear.textContent = gearChar;
        this.el.m4x4.textContent = dtShort;
        this.el.m4x4.classList.toggle('is-low', Boolean(sp?.hasTransferCase && vehicle.lowRange));

        const rpmPct = Math.min(100, (this.displayRpm / (this.maxRpmDial * 0.92)) * 100);
        this.el.mRpmFill.style.width = `${rpmPct.toFixed(1)}%`;
        this.el.mRpmFill.classList.toggle('is-redline', this.displayRpm >= this.redlineRpm);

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

      if (this.el.btnTouchLights) {
        this.el.btnTouchLights.classList.toggle('is-on', vehicle.headlightsOn);
        this.el.btnTouchLights.setAttribute('aria-pressed', String(vehicle.headlightsOn));
      }
      if (this.el.btnTouch4x4) {
        this.el.btnTouch4x4.textContent = dtShort;
        this.el.btnTouch4x4.classList.toggle('is-low', Boolean(sp?.hasTransferCase && vehicle.lowRange));
        this.el.btnTouch4x4.classList.toggle('is-disabled', !sp?.hasTransferCase);
        this.el.btnTouch4x4.setAttribute('aria-pressed', String(Boolean(sp?.hasTransferCase && vehicle.lowRange)));
      }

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

      if (sp?.hasTransferCase) {
        this.el.badge4x4.textContent = vehicle.lowRange ? '4L ПОНИЖ' : '4H ВЫС';
        this.el.badge4x4.classList.toggle('is-active', vehicle.lowRange);
      } else {
        this.el.badge4x4.textContent = 'FWD RALLY';
        this.el.badge4x4.classList.add('is-active');
      }
      this.el.badgeLock.classList.toggle('is-hidden', !sp?.hasDiffLock);
      this.el.badgeLock.classList.toggle('is-active', Boolean(sp?.hasDiffLock && vehicle.diffLock));

      this.el.lampLights.classList.toggle('is-on', vehicle.headlightsOn);
      this.el.lampBrake.classList.toggle('is-on', vehicle.handbrake);
      this.el.lampLeft.classList.toggle('is-on', vehicle.blinkerDir === 1 && vehicle.blinkerPhaseOn);
      this.el.lampRight.classList.toggle('is-on', vehicle.blinkerDir === -1 && vehicle.blinkerPhaseOn);
      this.el.lampWiper.classList.toggle('is-on', vehicle.wipersOn);
      this.el.lampEngine.classList.toggle('is-on', !vehicle.engineRunning);
    }
  }
}
