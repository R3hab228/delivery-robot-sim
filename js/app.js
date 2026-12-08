// DELIVERY ROBOT v1.2 — Main Application Controller (Clean Tabbed Studio UI, WASD, Gamepad, Voice/Nav2)
(function (MB) {
  'use strict';

  const P = MB.Physics;
  const A = MB.Audio;
  const canvas = document.getElementById('glCanvas');
  const R = MB.Renderer.createRenderer(canvas);
  const vs = R.viewState;

  // ==================== UI ELEMENT REFS ====================
  const statusBadge = document.getElementById('statusBadge');
  const tSpeed = document.getElementById('tSpeed');
  const tClear = document.getElementById('tClear');
  const tTilt = document.getElementById('tTilt');
  const tBat = document.getElementById('tBat');
  const tRpi = document.getElementById('tRpi');
  const tBox = document.getElementById('tBox');
  const cpuBadge = document.getElementById('cpuBadge');
  const thermalGrid = document.getElementById('thermalGrid');
  const wheelGrid = document.getElementById('wheelGrid');
  const rosLog = document.getElementById('rosLog');
  const voiceInput = document.getElementById('voiceInput');
  const radarCanvas = document.getElementById('radarCanvas');
  const rCtx = radarCanvas.getContext('2d');
  const scopeCanvas = document.getElementById('scopeCanvas');
  const sCtx = scopeCanvas.getContext('2d');
  const dynoCanvas = document.getElementById('dynoCanvas');
  const dCtx = dynoCanvas.getContext('2d');
  const wearGrid = document.getElementById('wearGrid');
  const aiOverlay = document.getElementById('aiOverlay');
  const scopeHist = { i: [], v: [], clr: [], maxN: 150 };
  let radarMode = 'slam'; // 'slam' | 'scan'

  function appendLog(line) {
    rosLog.textContent = (rosLog.textContent + '\n' + line).split('\n').slice(-10).join('\n');
    rosLog.scrollTop = rosLog.scrollHeight;
  }

  P.setCallbacks(
    (txt, col) => { statusBadge.textContent = txt; statusBadge.style.color = col; },
    appendLog
  );

  // ==================== RIGHT PANEL TABS ====================
  function switchTab(tabName) {
    document.querySelectorAll('.tab-btn').forEach(b => b.classList.toggle('active', b.dataset.tab === tabName));
    document.querySelectorAll('.tab-pane').forEach(p => p.classList.toggle('hidden', p.id !== 'tab-' + tabName));
  }
  document.querySelectorAll('.tab-btn').forEach(b => b.addEventListener('click', () => switchTab(b.dataset.tab)));

  // ==================== INTERACTIVE HARDWARE ACTIONS (REAL LOGIC + SOUND!) ====================
  function runHardwareAction(actId) {
    const hw = P.hw;
    if (!hw) return;
    if (actId === 'toggleEstop') {
      hw.estopPressed = !hw.estopPressed;
      A.playEstopClick(hw.estopPressed);
      if (hw.estopPressed) { P.clearNavTarget(); A.playBuzzerAlert(2); }
      appendLog(hw.estopPressed
        ? '[E-STOP] ГРИБОК НАЖАТ! XY-MOS закрыт — все 6 моторов экстренно обесточены!'
        : '[E-STOP] Грибок отжат (поворот-возврат) — силовая шина XY-MOS восстановлена.');
    } else if (actId === 'togglePower') {
      hw.mainPower = !hw.mainPower;
      A.playSwitchToggle(hw.mainPower);
      if (hw.mainPower) {
        A.playBootBeep();
        appendLog('[POWER] Главный тумблер ВКЛ → DC-DC 5.08В OK → ESP32 + Raspberry Pi 5 запущены.');
      } else {
        P.clearNavTarget();
        appendLog('[POWER] Главный тумблер ВЫКЛ → бортовая электроника и моторы обесточены.');
      }
    } else if (actId === 'chargeToggle') {
      hw.chargerPlugged = !hw.chargerPlugged;
      A.playSwitchToggle(hw.chargerPlugged);
      if (hw.chargerPlugged) {
        P.clearNavTarget();
        appendLog('[XT60] Подключено ЗУ LiFePO4 14.6В / 4.0А (движение заблокировано на время зарядки).');
      } else {
        appendLog('[XT60] Вилка зарядки отключена — робот готов к выезду.');
      }
    } else if (actId === 'bat100') {
      P.sim.soc = 100.0;
      A.playBootBeep();
      appendLog('[BMS 4S] АКБ LiFePO4 заряжена и отбалансирована до 100% (13.38 В).');
    } else if (actId === 'batLow') {
      P.injectLowBattery();
      A.playBuzzerAlert(2);
    } else if (actId === 'toggleFuse') {
      P.faults.fuseBlown = !P.faults.fuseBlown;
      if (P.faults.fuseBlown) A.playFusePop(); else A.playSwitchToggle(true);
      appendLog(`[FUSE:30A] Предохранитель 30A: ${P.faults.fuseBlown ? 'ПЕРЕГОРЕЛ (цепь разорвана!)' : 'заменён на новый'}`);
    } else if (actId === 'toggleRearFan') {
      hw.rearFanOn = !hw.rearFanOn;
      A.playSwitchToggle(hw.rearFanOn);
      appendLog(`[FAN:40mm] Вытяжной кулер отсека: ${hw.rearFanOn ? 'ВКЛ (6500 об/мин)' : 'ВЫКЛ (температура BTS7960/DHT22 растёт!)'}`);
    } else if (actId === 'testBtsL') {
      if (!hw.mainPower || hw.estopPressed || P.faults.fuseBlown) { A.playBuzzerAlert(1); appendLog('[BTS7960:L] Тест невозможен — питание моторов отключено!'); }
      else { hw.testPulseL = 1.0; A.playSwitchToggle(true); appendLog('[BTS7960:L] Тест-импульс 50% ШИМ на левый борт (W1–W3, 1.0 с)...'); }
    } else if (actId === 'testBtsR') {
      if (!hw.mainPower || hw.estopPressed || P.faults.fuseBlown) { A.playBuzzerAlert(1); appendLog('[BTS7960:R] Тест невозможен — питание моторов отключено!'); }
      else { hw.testPulseR = 1.0; A.playSwitchToggle(true); appendLog('[BTS7960:R] Тест-импульс 50% ШИМ на правый борт (W4–W6, 1.0 с)...'); }
    } else if (actId === 'beepTest') {
      A.playBuzzerAlert(3);
      appendLog('[BUZZER:5V] Тест активной пьезо-пищалки (2750 Гц × 3 импульса) — OK.');
    } else if (actId === 'espReboot') {
      hw.espRebootT = 1.4;
      P.clearNavTarget();
      A.playBootBeep();
      appendLog('[ESP32] Аппаратный сброс ESP32-WROOM-32 → реинициализация I²C, Hall-энкодеров и PID 50 Гц...');
    } else if (actId === 'manualUnlock') {
      const nextOpen = !P.cfg.lidTargetOpen;
      A.playSwitchToggle(true);
      A.playSolenoidSnap(nextOpen);
      setLidOpen(nextOpen);
    } else if (actId === 'sendTestSms') {
      if (!hw.mainPower || P.faults.fuseBlown) { A.playBuzzerAlert(1); appendLog('[SIM800L] Отправка невозможна — нет питания 4.1В!'); }
      else {
        hw.gsmTxT = 1.8;
        const g = P.sim.sensors && P.sim.sensors.sim800l;
        if (g) { g.smsSent++; g.lastSms = `OK ${P.sim.voltage.toFixed(1)}V +${P.sim.temp.boxCold.toFixed(1)}C`; }
        A.playGsmBurst();
        appendLog(`[SIM800L:SMS #${g ? g.smsSent : 1}] (пик 1.85А от Mini-360 #1) → Врач: "MEDBOT OK | АКБ ${P.sim.voltage.toFixed(1)}В (${P.sim.soc.toFixed(0)}%) | Бокс +${P.sim.temp.boxCold.toFixed(1)}°C"`);
      }
    } else if (actId === 'toggleWifiBlackout') {
      hw.wifiBlackout = !hw.wifiBlackout;
      A.playSwitchToggle(!hw.wifiBlackout);
      if (hw.wifiBlackout) {
        hw.gsmTxT = 1.4;
        A.playGsmBurst();
        appendLog('[BLACKOUT] Wi-Fi клиники пропал! Переход на резерв: SIM800L 2G SMS + NRF24L01+ 2.4 ГГц!');
      } else {
        appendLog('[NET] Wi-Fi клиники восстановлен — ROS 2 телеметрия онлайн.');
      }
    } else if (actId === 'nrfCallPost1') {
      if (!hw.mainPower) { A.playBuzzerAlert(1); appendLog('[NRF24L01+] Модуль обесточен!'); }
      else {
        const n = P.sim.sensors && P.sim.sensors.nrf24;
        if (n) { n.packetsRx++; n.lastCmd = '0xA1 CALL_POST_1'; }
        A.playBootBeep();
        const bp = P.getBaseAndPostPos();
        setLidOpen(false);
        P.setNavTarget(bp.post.x, bp.post.y, 'Пост 1 (NRF24)');
        appendLog(`[NRF24L01+:RX #${n ? n.packetsRx : 1}] Пакет 0xA1 от кнопки медсестры (CH 76, -52dBm) → Выезд на Пост 1!`);
      }
    } else if (actId === 'nrfRadioEstop') {
      const n = P.sim.sensors && P.sim.sensors.nrf24;
      if (n) { n.packetsRx++; n.lastCmd = '0xFF RADIO_ESTOP'; }
      runHardwareAction('toggleEstop');
      appendLog('[NRF24L01+:RX] Принят экстренный радио-пакет 0xFF RADIO E-STOP (<5 мс)!');
      return;
    } else if (actId === 'toggleWaterLeak') {
      hw.waterLeakTest = !hw.waterLeakTest;
      if (hw.waterLeakTest) {
        A.playBuzzerAlert(2);
        appendLog('[WATER:TEST] Подана тестовая влага на датчик протечки на дне отсека!');
      } else {
        if (P.sim.sensors && P.sim.sensors.waterLeak) {
          P.sim.sensors.waterLeak.wetPct = 0;
          P.sim.sensors.waterLeak.alarm = false;
          P.sim.sensors.waterLeak.tripped = false;
          P.sim.sensors.waterLeak.smsSent = false;
        }
        A.playSwitchToggle(true);
        appendLog('[WATER:OK] Силовой отсек просушен вручную — защита XY-MOS сброшена.');
      }
    } else if (actId === 'toggleCliffBrake') {
      hw.cliffBrakeOn = !hw.cliffBrakeOn;
      A.playSwitchToggle(hw.cliffBrakeOn);
      appendLog(`[CLIFF:TCRT5000] Авто-тормоз при обрыве под бампером: ${hw.cliffBrakeOn ? 'ВКЛ' : 'ВЫКЛ'}.`);
    } else if (actId === 'toggleHeadlights') {
      const litNow = hw.mainPower && (hw.headlights === 'on' || (hw.headlights === 'auto' && (P.cfg.weather === 'night' || P.cfg.weather === 'fog')));
      hw.headlights = litNow ? 'off' : 'on';
      A.playSwitchToggle(!litNow);
      appendLog(`[LIGHTS:3W×2] Передние LED-фары 6000K: ${hw.headlights === 'on' ? 'ВКЛЮЧЕНЫ (6 Вт, наклон -6°)' : 'ВЫКЛЮЧЕНЫ'}.`);
    } else if (actId === 'toggleVials') {
      const hx = P.sim.sensors && P.sim.sensors.hx711;
      if (hx) {
        hx.vialsLoaded = !hx.vialsLoaded;
        A.playClick(hx.vialsLoaded ? 660 : 480);
        if (!P.cfg.lidTargetOpen) setLidOpen(true);
        appendLog(hx.vialsLoaded
          ? '[HX711:LOAD] В ложемент загружены 6 ампул вакцины (+186.0 г) — готов к доставке.'
          : '[HX711:EMPTY] 6 ампул извлечены (-186.0 г → 0.0 г) — подтверждена выдача груза!');
      }
    } else if (actId === 'tareHx711') {
      const hx = P.sim.sensors && P.sim.sensors.hx711;
      if (hx) {
        hx.tareG = 64.0 + (hx.vialsLoaded ? 186.0 : 0.0);
        A.playBootBeep();
        appendLog(`[HX711:TARE] Тара обнулена (ноль = ${hx.tareG.toFixed(1)} г, ADC 24-bit сброшен).`);
      }
    }
    refreshInspector(true);
    const schMod = document.getElementById('schematicModal');
    if (schMod && !schMod.classList.contains('hidden')) updateSchematicLive(P.sim);
  }

  // ==================== INSPECTOR CARD ====================
  let lastInsPartId = null;
  function refreshInspector(forceRebuildBtns) {
    const card = document.getElementById('inspectCard');
    const id = vs.selectedPartId;
    if (!id || !P.PART_INFO[id]) {
      card.classList.add('hidden');
      lastInsPartId = null;
      if (A.setFocusPart) A.setFocusPart(null);
      return;
    }
    if (A.setFocusPart) A.setFocusPart(id);
    const info = P.PART_INFO[id];
    document.getElementById('insTitle').textContent = info.title;
    document.getElementById('insSpecs').textContent = info.specs;
    document.getElementById('insLive').textContent = info.live();
    document.getElementById('insDesc').textContent = info.desc;
    const actBox = document.getElementById('insActions');
    if (actBox && (forceRebuildBtns || lastInsPartId !== id)) {
      lastInsPartId = id;
      actBox.innerHTML = '';
      if (info.actions && info.actions.length) {
        info.actions.forEach(act => {
          const btn = document.createElement('button');
          btn.className = 'btn sm';
          btn.textContent = typeof act.label === 'function' ? act.label() : act.label;
          btn.addEventListener('click', () => runHardwareAction(act.id));
          actBox.appendChild(btn);
        });
      }
    }
    card.classList.remove('hidden');
  }

  // ==================== CAMERA & VIEW MODES ====================
  const CAM_ORDER = ['chase', 'orbit', 'fpv', 'wheel', 'bay', 'box'];
  function syncCamButtons(mode) {
    document.getElementById('fpvHud').classList.toggle('hidden', mode !== 'fpv');
    document.querySelectorAll('.cam-btn').forEach(b => b.classList.toggle('active', b.dataset.cam === mode));
  }
  function setCamMode(mode) {
    if (mode === 'chase') {
      vs.smoothChaseYaw = P.sim.yaw;
      R.setView({ camMode: 'chase', yaw: 0.0, pitch: 0.38, dist: 1.78, resetPan: true });
    } else if (mode === 'orbit') {
      R.setView({ camMode: 'orbit', yaw: P.sim.yaw + 0.72, pitch: 0.32, dist: 1.56, resetPan: true });
    } else if (mode === 'wheel') {
      R.setView({ camMode: 'wheel', yaw: 0.65, pitch: 0.14, dist: 0.52, resetPan: true });
    } else if (mode === 'bay') {
      R.setView({ camMode: 'bay', yaw: 0.88, pitch: 0.24, dist: 0.62, resetPan: true });
      if (!vs.cutawayView) toggleCutaway();
    } else if (mode === 'box') {
      R.setView({ camMode: 'box', yaw: 0.62, pitch: 0.58, dist: 0.80, resetPan: true });
      if (!P.cfg.lidTargetOpen) setLidOpen(true);
    } else {
      R.setView({ camMode: mode, resetPan: true });
    }
    syncCamButtons(mode);
    A.playClick(580);
  }

  function applyCadPreset(preset) {
    const sy = P.sim.yaw;
    if (preset === 'iso') {
      R.setView({ camMode: 'orbit', yaw: sy + 0.68, pitch: 0.34, dist: 1.48, resetPan: true });
      syncCamButtons('orbit');
    } else if (preset === 'front') {
      R.setView({ camMode: 'orbit', yaw: sy, pitch: 0.06, dist: 1.08, panX: 0.06, panY: 0.0, panZ: -0.02 });
      syncCamButtons('orbit');
    } else if (preset === 'back') {
      R.setView({ camMode: 'orbit', yaw: sy + Math.PI, pitch: 0.08, dist: 1.02, panX: -0.08, panY: 0.0, panZ: -0.02 });
      syncCamButtons('orbit');
    } else if (preset === 'left' || preset === 'side') {
      R.setView({ camMode: 'orbit', yaw: sy + Math.PI * 0.5, pitch: 0.08, dist: 1.24, panX: 0.0, panY: 0.0, panZ: -0.02 });
      syncCamButtons('orbit');
    } else if (preset === 'right') {
      R.setView({ camMode: 'orbit', yaw: sy - Math.PI * 0.5, pitch: 0.08, dist: 1.24, panX: 0.0, panY: 0.0, panZ: -0.02 });
      syncCamButtons('orbit');
    } else if (preset === 'top') {
      R.setView({ camMode: 'orbit', yaw: sy + 0.01, pitch: 1.46, dist: 1.38, resetPan: true });
      syncCamButtons('orbit');
    } else if (preset === 'under') {
      // Crystal-clear CAD underside view directly beneath Skid-Plate, drain plug, cliff sensors & 6×6 drives!
      R.setView({ camMode: 'orbit', yaw: sy + 0.36, pitch: -1.26, dist: 1.04, panX: 0.02, panY: 0.0, panZ: -0.10 });
      syncCamButtons('orbit');
    } else if (preset === 'inside') {
      // Dive right inside the 1:1 Power Bay with Cutaway active!
      if (!vs.cutawayView) toggleCutaway();
      R.setView({ camMode: 'bay', yaw: 0.72, pitch: 0.32, dist: 0.42, panX: 0.04, panY: 0.0, panZ: -0.01 });
      syncCamButtons('bay');
    } else if (preset === 'reset') {
      if (vs.camMode === 'chase') {
        vs.smoothChaseYaw = sy;
        R.setView({ yaw: 0.0, pitch: 0.38, dist: 1.78, resetPan: true });
      } else if (vs.camMode === 'bay') {
        R.setView({ yaw: 0.88, pitch: 0.24, dist: 0.62, resetPan: true });
      } else {
        R.setView({ camMode: 'orbit', yaw: sy + 0.72, pitch: 0.32, dist: 1.56, resetPan: true });
        syncCamButtons('orbit');
      }
    }
    A.playClick(620);
  }

  function setLidOpen(open) {
    if (P.cfg.lidTargetOpen !== open) A.playSolenoidSnap(open);
    P.cfg.lidTargetOpen = open;
    const btn = document.getElementById('btnLid');
    const lbl = document.getElementById('lblLid');
    if (lbl) lbl.textContent = open ? 'Открыт' : 'Закрыт';
    btn.classList.toggle('active-cyan', open);
    A.playClick(open ? 660 : 420);
  }

  function toggleCutaway() {
    vs.cutawayView = !vs.cutawayView;
    document.getElementById('btnCutaway').classList.toggle('active-cyan', vs.cutawayView);
    A.playClick(540);
  }

  function setExplodeTarget(val01) {
    vs.explodeTarget = MB.Math.clamp(val01, 0, 1);
    const pct = Math.round(vs.explodeTarget * 100);
    document.getElementById('slExplode').value = pct;
    document.getElementById('valExplode').textContent = `${pct}%`;
    document.getElementById('btnExplode').classList.toggle('active-orange', pct > 5);
  }

  function toggleExplode() {
    setExplodeTarget(vs.explodeTarget > 0.2 ? 0.0 : 1.0);
    if (vs.explodeTarget > 0.2 && vs.camMode === 'fpv') setCamMode('orbit');
    A.playClick(vs.explodeTarget > 0.2 ? 680 : 440);
  }

  function toggleThermal() {
    vs.thermalView = !vs.thermalView;
    document.getElementById('btnThermal').classList.toggle('active-orange', vs.thermalView);
    document.getElementById('flirLegend').classList.toggle('hidden', !vs.thermalView);
    A.playClick(500);
  }

  function toggleLidar() {
    vs.showLidar = !vs.showLidar;
    document.getElementById('btnLidar').classList.toggle('active-cyan', vs.showLidar);
    document.getElementById('radarBox').classList.toggle('hidden', !vs.showLidar);
  }

  function toggleForces() {
    vs.showForces = !vs.showForces;
    document.getElementById('btnForces').classList.toggle('active-green', vs.showForces);
  }

  function toggleCom() {
    vs.showCom = !vs.showCom;
    document.getElementById('btnCom').classList.toggle('active-orange', vs.showCom);
  }

  function toggleAirflow() {
    vs.showAirflow = !vs.showAirflow;
    document.getElementById('btnAirflow').classList.toggle('active-cyan', vs.showAirflow);
    const cfdEl = document.getElementById('cfdLegend');
    if (cfdEl) cfdEl.classList.toggle('hidden', !vs.showAirflow);
    appendLog(`[CFD] 3D потоки воздуха (P-Q кулеров + Dittus-Boelter + обтекание): ${vs.showAirflow ? 'ВКЛ' : 'ВЫКЛ'}`);
    A.playClick(vs.showAirflow ? 620 : 440);
  }

  function toggleAudio() {
    const next = !A.isEnabled();
    A.setEnabled(next);
    const btn = document.getElementById('btnAudio');
    const useEl = document.getElementById('icoAudioUse');
    if (useEl) useEl.setAttribute('href', next ? '#i-vol-on' : '#i-vol-off');
    btn.classList.toggle('active-green', next);
    if (next) A.playClick(640);
  }

  function toggleFullscreen() {
    if (!document.fullscreenElement) document.documentElement.requestFullscreen().catch(() => {});
    else document.exitFullscreen().catch(() => {});
  }

  function toggleHudCinema() {
    document.body.classList.toggle('hud-hidden');
  }

  function setMap(obs) {
    P.cfg.obsType = obs;
    document.querySelectorAll('.obs-btn').forEach(b => b.classList.toggle('active', b.dataset.obs === obs));
    P.resetSim();
    if (MB.Slam) MB.Slam.resetMap();
    scopeHist.i.length = 0; scopeHist.v.length = 0; scopeHist.clr.length = 0;
    vs.smoothChaseYaw = P.sim.yaw;
    if (vs.camMode === 'chase') R.setView({ yaw: 0.0, resetPan: true });
    if (obs === 'dyno') switchTab('dyno');
    if (obs === 'tilt' || obs === 'cliff' || obs === 'corridor' || obs === 'cobble') {
      switchTab('tests');
      if (obs === 'tilt') R.setView({ camMode: 'orbit', yaw: 0.72, pitch: 0.28, dist: 2.05, resetPan: true });
      else if (obs === 'cliff') R.setView({ camMode: 'orbit', yaw: 1.05, pitch: 0.34, dist: 2.35, resetPan: true });
      else if (obs === 'corridor') R.setView({ camMode: 'chase', yaw: 0.0, pitch: 0.42, dist: 1.85, resetPan: true });
      else if (obs === 'cobble') R.setView({ camMode: 'chase', yaw: 0.0, pitch: 0.36, dist: 1.75, resetPan: true });
      syncCamButtons(vs.camMode);
    }
    if (obs === 'field') appendLog('[MAP] Природный горный полигон: ручей (+9°C), высокая трава (+48% сопр.), подъём 265 мм и валуны.');
    A.playClick(480);
  }

  function setWeather(wId) {
    if (!P.WEATHER_PRESETS || !P.WEATHER_PRESETS[wId]) return;
    P.cfg.weather = wId;
    const w = P.getWeather();
    document.querySelectorAll('.weather-btn').forEach(b => b.classList.toggle('active', b.dataset.weather === wId));
    const meta = document.getElementById('weatherMeta');
    if (meta) meta.textContent = `${w.tAmb > 0 ? '+' : ''}${w.tAmb}°C · ${w.rhAmb}%`;
    const thTitle = document.getElementById('thermTitle');
    if (thTitle) thTitle.textContent = `Реальный нагрев (T_среды ${w.tAmb > 0 ? '+' : ''}${w.tAmb}°C)`;
    appendLog(`[WEATHER] Режим «${w.name || wId}»: T=${w.tAmb}°C, RH=${w.rhAmb}%, сцепление ×${w.muMul.toFixed(2)}, LiDAR до ${w.lidarMax.toFixed(1)} м.`);
    A.playClick(wId === 'night' ? 380 : 540);
  }

  // ==================== VOICE & 2D NAV2 COMMANDS ====================
  function executeVoiceCommand(raw) {
    const txt = (raw || '').trim().toLowerCase();
    if (!txt) return;
    const sim = P.sim;
    sim.aiSpikeTimer = 2.6;
    const sttMs = Math.round(340 + Math.random() * 120);
    const nluMs = Math.round(70 + Math.random() * 35);
    const bp = P.getBaseAndPostPos();
    let action = 'unknown', sc = 0.44;

    if (txt.includes('стоп') || txt.includes('зупин')) {
      action = 'emergency_stop'; sc = 0.996; P.clearNavTarget();
      P.input.throttle = 0; P.input.steer = 0;
    } else if (txt.includes('відкрий') || txt.includes('открой')) {
      action = 'open_isothermal_box'; sc = 0.992; P.clearNavTarget(); setLidOpen(true);
    } else if (txt.includes('закрий') || txt.includes('закрой')) {
      action = 'close_isothermal_box'; sc = 0.994; setLidOpen(false);
    } else if (txt.includes('пост') || txt.includes('вакцин') || txt.includes('достав') || txt.includes('вперед')) {
      action = 'nav2_deliver_post_1'; sc = 0.986; setLidOpen(false);
      P.setNavTarget(bp.post.x, bp.post.y, 'Пост 1');
    } else if (txt.includes('штурм') || txt.includes('перешкод') || txt.includes('максим')) {
      action = 'nav2_climb_max_torque'; sc = 0.971; setLidOpen(false);
      P.cfg.pwmLevel = 0.95;
      document.getElementById('slPwm').value = 95;
      document.getElementById('valPwm').textContent = '95%';
      P.setNavTarget(bp.post.x, bp.post.y, 'Пост 1 (95%)');
    } else if (txt.includes('баз') || txt.includes('назад') || txt.includes('поверн')) {
      action = 'nav2_return_base'; sc = 0.981; setLidOpen(false);
      P.setNavTarget(bp.base.x, bp.base.y, 'База');
    }
    appendLog(`[STT:${sttMs}ms | bge:${nluMs}ms | ${sc}] "${raw}" → ${action}`);
    A.playClick(740);
  }

  // ==================== KEYBOARD + VIRTUAL PAD + GAMEPAD INPUT ====================
  const keys = Object.create(null);
  const padKeys = { w: false, s: false, a: false, d: false, space: false };

  function syncDriveInputs() {
    let thr = 0, str = 0, brk = false, turbo = false;

    if (keys['KeyW'] || keys['ArrowUp'] || padKeys.w) thr += 1;
    if (keys['KeyS'] || keys['ArrowDown'] || padKeys.s) thr -= 1;
    if (keys['KeyA'] || keys['ArrowLeft'] || padKeys.a) str += 1;
    if (keys['KeyD'] || keys['ArrowRight'] || padKeys.d) str -= 1;
    if (keys['Space'] || padKeys.space) brk = true;
    if (keys['ShiftLeft'] || keys['ShiftRight']) turbo = true;

    const gps = navigator.getGamepads ? navigator.getGamepads() : [];
    for (let i = 0; i < gps.length; i++) {
      const gp = gps[i];
      if (!gp) continue;
      const ly = -gp.axes[1], lx = -gp.axes[0];
      if (Math.abs(ly) > 0.14) thr = ly;
      if (Math.abs(lx) > 0.14) str = lx;
      if (gp.buttons[7] && gp.buttons[7].value > 0.1) thr = Math.max(thr, gp.buttons[7].value);
      if (gp.buttons[6] && gp.buttons[6].value > 0.1) thr = Math.min(thr, -gp.buttons[6].value);
      if (gp.buttons[0] && gp.buttons[0].pressed) brk = true;
      if (gp.buttons[5] && gp.buttons[5].pressed) turbo = true;
    }

    P.input.throttle = MB.Math.clamp(thr, -1, 1);
    P.input.steer = MB.Math.clamp(str, -1, 1);
    P.input.brake = brk;
    P.input.turbo = turbo;

    document.getElementById('keyW').classList.toggle('pressed', thr > 0.15);
    document.getElementById('keyS').classList.toggle('pressed', thr < -0.15);
    document.getElementById('keyA').classList.toggle('pressed', str > 0.15);
    document.getElementById('keyD').classList.toggle('pressed', str < -0.15);
    document.getElementById('keySpace').classList.toggle('pressed', brk);
  }

  window.addEventListener('keydown', e => {
    if (document.activeElement === voiceInput) return;
    if (['ArrowUp','ArrowDown','ArrowLeft','ArrowRight','Space','Tab'].includes(e.code)) e.preventDefault();
    keys[e.code] = true;

    if (e.repeat) return;
    if (e.code === 'KeyV') setCamMode(CAM_ORDER[(CAM_ORDER.indexOf(vs.camMode) + 1) % CAM_ORDER.length]);
    else if (e.code === 'KeyO') setLidOpen(!P.cfg.lidTargetOpen);
    else if (e.code === 'KeyX') toggleCutaway();
    else if (e.code === 'KeyE') toggleExplode();
    else if (e.code === 'KeyT') toggleThermal();
    else if (e.code === 'KeyL') toggleLidar();
    else if (e.code === 'KeyG') toggleForces();
    else if (e.code === 'KeyP') toggleAirflow();
    else if (e.code === 'KeyC') toggleCom();
    else if (e.code === 'KeyK') toggleSchematic();
    else if (e.code === 'KeyM') toggleAudio();
    else if (e.code === 'KeyF') toggleFullscreen();
    else if (e.code === 'KeyZ') {
      if (vs.selectedPartId && R.focusPart(vs.selectedPartId)) {
        syncCamButtons(vs.camMode);
        A.playClick(680);
      } else {
        applyCadPreset('reset');
      }
    }
    else if (e.code === 'KeyH' || e.code === 'Tab') toggleHudCinema();
    else if (e.code === 'KeyR') { P.resetSim(); vs.smoothChaseYaw = P.sim.yaw; if (vs.camMode === 'chase') R.setView({ yaw: 0.0, resetPan: true }); A.playClick(420); }
    else if (e.code === 'Digit1') setMap('clinic');
    else if (e.code === 'Digit2') setMap('dyno');
    else if (e.code === 'Digit3') setMap('step');
    else if (e.code === 'Digit4') setMap('stairs');
    else if (e.code === 'Digit5') setMap('asym');
    else if (e.code === 'Digit6') setMap('bump');
    else if (e.code === 'Digit7') setMap('field');
    else if (e.key === '?' || e.code === 'F1') { e.preventDefault(); document.getElementById('helpModal').classList.toggle('hidden'); }
    else if (e.code === 'Escape') {
      document.getElementById('helpModal').classList.add('hidden');
      document.getElementById('schematicModal').classList.add('hidden');
      document.getElementById('btnSchematic').classList.remove('active-cyan');
      vs.selectedPartId = null; refreshInspector();
    }
  });

  window.addEventListener('keyup', e => { keys[e.code] = false; });
  window.addEventListener('blur', () => { for (const k in keys) keys[k] = false; });

  function bindVirtualKey(elId, prop) {
    const el = document.getElementById(elId);
    const down = e => { e.preventDefault(); padKeys[prop] = true; };
    const up = () => { padKeys[prop] = false; };
    el.addEventListener('pointerdown', down);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointerleave', up);
    el.addEventListener('pointercancel', up);
  }
  bindVirtualKey('keyW', 'w');
  bindVirtualKey('keyS', 's');
  bindVirtualKey('keyA', 'a');
  bindVirtualKey('keyD', 'd');
  bindVirtualKey('keySpace', 'space');

  // ==================== 2D POLAR LIDAR RADAR / REAL SLAM OCCUPANCY MAP ====================
  function drawLidarRadar() {
    if (!vs.showLidar) return;
    const sim = P.sim;
    const hits = P.lidarHits;
    const w = radarCanvas.width, h = radarCanvas.height;
    if (radarMode === 'slam' && MB.Slam) {
      MB.Slam.renderSlamCanvas(rCtx, w, h, sim, hits);
      if (P.faults.lidarFault) {
        rCtx.fillStyle = 'rgba(239,68,68,0.85)'; rCtx.font = 'bold 11px monospace'; rCtx.textAlign = 'center';
        rCtx.fillText('NO /scan', w / 2, h / 2); rCtx.textAlign = 'left';
      }
      return;
    }
    const cx = w / 2, cy = h / 2, rad = Math.min(w, h) * 0.46;
    rCtx.clearRect(0, 0, w, h);
    rCtx.fillStyle = '#020617';
    rCtx.beginPath(); rCtx.arc(cx, cy, rad, 0, Math.PI * 2); rCtx.fill();
    rCtx.strokeStyle = 'rgba(56,189,248,0.22)'; rCtx.lineWidth = 1;
    for (const f of [0.33, 0.66, 1.0]) { rCtx.beginPath(); rCtx.arc(cx, cy, rad * f, 0, Math.PI * 2); rCtx.stroke(); }
    rCtx.beginPath(); rCtx.moveTo(cx - rad, cy); rCtx.lineTo(cx + rad, cy); rCtx.moveTo(cx, cy - rad); rCtx.lineTo(cx, cy + rad); rCtx.stroke();

    if (P.faults.lidarFault) {
      rCtx.fillStyle = '#ef4444'; rCtx.font = 'bold 11px monospace'; rCtx.textAlign = 'center';
      rCtx.fillText('OFFLINE', cx, cy + 4); rCtx.textAlign = 'left';
      return;
    }
    const sw = sim.lidarRot * 0.5;
    rCtx.strokeStyle = 'rgba(56,189,248,0.65)'; rCtx.lineWidth = 1.5;
    rCtx.beginPath(); rCtx.moveTo(cx, cy); rCtx.lineTo(cx + Math.cos(sw) * rad, cy - Math.sin(sw) * rad); rCtx.stroke();

    for (let i = 0; i < hits.length; i++) {
      const pt = hits[i];
      if (!pt.hitWall) continue;
      const frac = Math.min(1, pt.dist / 5.4);
      const rx = cx - Math.sin(pt.relA) * frac * rad;
      const ry = cy - Math.cos(pt.relA) * frac * rad;
      rCtx.fillStyle = pt.dist < 0.7 ? '#facc15' : '#ef4444';
      rCtx.fillRect(rx - 1.5, ry - 1.5, 3, 3);
    }
    rCtx.fillStyle = '#22c55e';
    rCtx.beginPath(); rCtx.moveTo(cx, cy - 5); rCtx.lineTo(cx - 3.5, cy + 4); rCtx.lineTo(cx + 3.5, cy + 4); rCtx.closePath(); rCtx.fill();
  }

  // Live YOLOv8 / Face ID Screen Bounding Boxes projected onto 3D Nurse & Walking Patient!
  function syncAiBoxes() {
    if (P.cfg.obsType !== 'clinic' || !P.cfg.showPeople || document.body.classList.contains('hud-hidden')) {
      aiOverlay.innerHTML = '';
      return;
    }
    const sim = P.sim;
    let html = '';
    for (const pe of P.people) {
      if (!pe.active) continue;
      const isNurse = pe.role === 'nurse';
      const showBox = (vs.camMode === 'fpv') || (isNurse && (sim.hri.faceScanPct > 0 || sim.hri.faceVerified)) || (!isNurse && sim.hri.yielding);
      if (!showBox) continue;
      const pTop = R.projectWorldToScreen([pe.x, pe.y, pe.z + 1.65]);
      const pBot = R.projectWorldToScreen([pe.x, pe.y, pe.z + 0.05]);
      if (!pTop || !pBot) continue;
      const bh = Math.abs(pBot.y - pTop.y);
      if (bh < 28 || bh > window.innerHeight * 0.92) continue;
      const bw = bh * 0.42;
      const left = (pTop.x + pBot.x) * 0.5 - bw * 0.5;
      const top = Math.min(pTop.y, pBot.y);
      let cls = 'ai-box', label = '';
      if (isNurse) {
        if (sim.hri.faceVerified) { cls = 'ai-box'; label = `FACE ID OK · ${pe.name}`; }
        else if (sim.hri.faceScanPct > 0) { cls = 'ai-box scan'; label = `FACE ID СКАН ${Math.round(sim.hri.faceScanPct)}%`; }
        else { cls = 'ai-box scan'; label = `YOLOv8: NURSE • ${sim.hri.nurseDist.toFixed(1)}м`; }
      } else {
        cls = sim.hri.yielding ? 'ai-box warn' : 'ai-box';
        label = sim.hri.yielding ? `УСТУПАЮ: PERSON ${sim.hri.patientDist.toFixed(1)}м` : `YOLOv8: PERSON 96% · ${sim.hri.patientDist.toFixed(1)}м`;
      }
      html += `<div class="${cls}" style="left:${left.toFixed(0)}px;top:${top.toFixed(0)}px;width:${bw.toFixed(0)}px;height:${bh.toFixed(0)}px;"><div class="ai-tag">${label}</div></div>`;
    }
    aiOverlay.innerHTML = html;
  }

  function drawScope() {
    const sim = P.sim;
    scopeHist.i.push(sim.current);
    scopeHist.v.push(Math.abs(sim.vFwd));
    scopeHist.clr.push(sim.liveClearanceMm);
    if (scopeHist.i.length > scopeHist.maxN) {
      scopeHist.i.shift(); scopeHist.v.shift(); scopeHist.clr.shift();
    }
    const w = scopeCanvas.width, h = scopeCanvas.height;
    sCtx.clearRect(0, 0, w, h);
    sCtx.strokeStyle = 'rgba(148,163,184,0.16)'; sCtx.lineWidth = 1;
    for (let gy = 1; gy <= 3; gy++) {
      sCtx.beginPath(); sCtx.moveTo(0, (h * gy) / 4); sCtx.lineTo(w, (h * gy) / 4); sCtx.stroke();
    }
    function trace(arr, maxVal, col) {
      if (arr.length < 2) return;
      sCtx.strokeStyle = col; sCtx.lineWidth = 1.6; sCtx.beginPath();
      for (let k = 0; k < arr.length; k++) {
        const px = (k / (scopeHist.maxN - 1)) * w;
        const py = h - 4 - MB.Math.clamp(arr[k] / maxVal, 0, 1) * (h - 8);
        if (k === 0) sCtx.moveTo(px, py); else sCtx.lineTo(px, py);
      }
      sCtx.stroke();
    }
    trace(scopeHist.clr, 130, '#22c55e');
    trace(scopeHist.v, 0.80, '#38bdf8');
    trace(scopeHist.i, 24.0, '#f59e0b');
  }

  function drawDynoChart() {
    const dyno = P.sim.dyno;
    const w = dynoCanvas.width, h = dynoCanvas.height;
    const padL = 24, padB = 16, padT = 8, padR = 8;
    const pw = w - padL - padR, ph = h - padT - padB;
    dCtx.clearRect(0, 0, w, h);

    // Grid & axes
    dCtx.strokeStyle = 'rgba(148,163,184,0.18)'; dCtx.lineWidth = 1;
    for (let i = 0; i <= 4; i++) {
      const y = padT + (ph * i) / 4;
      dCtx.beginPath(); dCtx.moveTo(padL, y); dCtx.lineTo(w - padR, y); dCtx.stroke();
    }
    for (let i = 0; i <= 4; i++) {
      const x = padL + (pw * i) / 4;
      dCtx.beginPath(); dCtx.moveTo(x, padT); dCtx.lineTo(x, h - padB); dCtx.stroke();
    }
    dCtx.fillStyle = '#94a3b8'; dCtx.font = '9px monospace';
    dCtx.fillText('0', padL, h - 4);
    dCtx.fillText('60', padL + pw * 0.5 - 6, h - 4);
    dCtx.fillText('120 RPM', w - 42, h - 4);
    dCtx.fillText('20Нм', 2, padT + 8);

    const pts = dyno.curve.slice().sort((a, b) => a.rpm - b.rpm);
    if (pts.length >= 2) {
      // Torque curve (amber, max 20 N·m)
      dCtx.strokeStyle = '#f59e0b'; dCtx.lineWidth = 2; dCtx.beginPath();
      pts.forEach((p, idx) => {
        const x = padL + MB.Math.clamp(p.rpm / 125, 0, 1) * pw;
        const y = padT + ph - MB.Math.clamp(p.torque / 20, 0, 1) * ph;
        if (idx === 0) dCtx.moveTo(x, y); else dCtx.lineTo(x, y);
      });
      dCtx.stroke();
      // Mechanical Power curve (cyan, max 110 W)
      dCtx.strokeStyle = '#38bdf8'; dCtx.lineWidth = 2; dCtx.beginPath();
      pts.forEach((p, idx) => {
        const x = padL + MB.Math.clamp(p.rpm / 125, 0, 1) * pw;
        const y = padT + ph - MB.Math.clamp(p.power / 110, 0, 1) * ph;
        if (idx === 0) dCtx.moveTo(x, y); else dCtx.lineTo(x, y);
      });
      dCtx.stroke();
    }
    // Live operating dot
    if (dyno.locked && (dyno.wheelRpm > 1 || dyno.torqueNm > 0.2)) {
      const lx = padL + MB.Math.clamp(dyno.wheelRpm / 125, 0, 1) * pw;
      const lyT = padT + ph - MB.Math.clamp(dyno.torqueNm / 20, 0, 1) * ph;
      const lyP = padT + ph - MB.Math.clamp(dyno.mechPowerW / 110, 0, 1) * ph;
      dCtx.fillStyle = '#f59e0b'; dCtx.beginPath(); dCtx.arc(lx, lyT, 3.5, 0, Math.PI * 2); dCtx.fill();
      dCtx.fillStyle = '#38bdf8'; dCtx.beginPath(); dCtx.arc(lx, lyP, 3.5, 0, Math.PI * 2); dCtx.fill();
    }
  }

  function wearBarRow(label, health01, extraTxt) {
    const pct = Math.round(MB.Math.clamp(health01 * 100, 0, 100));
    const col = pct < 30 ? '#ef4444' : (pct < 65 ? '#f59e0b' : '#22c55e');
    return `<div class="tbar-wrap"><div class="tbar-top"><span style="color:var(--muted)">${label}</span><span style="color:${col};font-weight:700">${pct}% ${extraTxt}</span></div><div class="tbar-track"><div class="tbar-fill" style="width:${pct}%;background:${col}"></div></div></div>`;
  }

  function tempBarRow(label, tempC, minT, maxT, warnT) {
    const pct = MB.Math.clamp(((tempC - minT) / (maxT - minT)) * 100, 2, 100);
    const col = tempC < 12 ? '#06b6d4' : (tempC >= warnT ? '#ef4444' : (tempC >= warnT - 15 ? '#f59e0b' : '#22c55e'));
    return `<div class="tbar-wrap"><div class="tbar-top"><span style="color:var(--muted)">${label}</span><span style="color:${col};font-weight:700">${tempC.toFixed(1)} °C</span></div><div class="tbar-track"><div class="tbar-fill" style="width:${pct}%;background:${col}"></div></div></div>`;
  }

  // ==================== UI SYNC & 480 Hz MAIN LOOP ====================
  let uiT = 0;
  function syncUI(dt) {
    uiT += dt;
    if (uiT < 0.065) return;
    uiT = 0;
    const sim = P.sim;
    const maxM = Math.max(...sim.temp.motors);
    const maxCase = Math.max(...sim.temp.motorCase);
    const maxBts = Math.max(sim.temp.btsL, sim.temp.btsR);
    const pcmHrs = (sim.temp.pcmKJ / (7.3 * 3.6)).toFixed(1);
    const clrCol = sim.liveClearanceMm < 20 ? '#ef4444' : (sim.liveClearanceMm < 55 ? '#f59e0b' : '#22c55e');

    drawLidarRadar();
    drawScope();
    drawDynoChart();
    syncAiBoxes();
    A.update(sim);

    // Sync lid button state if HRI Face ID auto-opened the box!
    const btnLid = document.getElementById('btnLid');
    const lblLid = document.getElementById('lblLid');
    if (lblLid) lblLid.textContent = P.cfg.lidTargetOpen ? 'Открыт' : 'Закрыт';
    btnLid.classList.toggle('active-cyan', P.cfg.lidTargetOpen);
    // Sync fault button visual states
    document.getElementById('btnFaultFuse').classList.toggle('fault-on', P.faults.fuseBlown);
    document.getElementById('btnFaultFan').classList.toggle('fault-on', P.faults.fanFault);
    document.getElementById('btnFaultLidar').classList.toggle('fault-on', P.faults.lidarFault);
    document.querySelectorAll('.mf-btn').forEach(b => b.classList.toggle('fault-on', P.faults.motorDead[Number(b.dataset.mf)]));

    // Sync Dyno & Real Wear UI
    const dyno = sim.dyno, W = sim.wear;
    const dPill = document.getElementById('dynoStatePill');
    dPill.textContent = dyno.locked ? (dyno.sweepActive ? 'ПРОГОН ВСХ...' : 'ЗАФИКСИРОВАН 6×6') : (P.cfg.obsType === 'dyno' ? 'ЗАЕДЬ НА РАМПУ (W)' : 'НЕ НА СТЕНДЕ');
    dPill.style.color = dyno.locked ? '#22c55e' : '#f59e0b';
    document.getElementById('dTorque').textContent = `${dyno.torqueNm.toFixed(1)} Н·м`;
    document.getElementById('dPower').textContent = `${dyno.mechPowerW.toFixed(0)} Вт`;
    document.getElementById('dRpmEff').textContent = `${Math.round(dyno.wheelRpm)} об/м · ${dyno.effPct.toFixed(0)}%`;
    document.getElementById('dPeak').textContent = `${dyno.peakTorqueNm.toFixed(1)} Н·м / ${dyno.peakPowerW.toFixed(0)} Вт`;
    if (dyno.sweepActive) {
      document.getElementById('slDynoLoad').value = Math.round(P.cfg.dynoLoadPct);
      document.getElementById('valDynoLoad').textContent = `${Math.round(P.cfg.dynoLoadPct)}%`;
    }
    const treadMm = (0.4 + 4.1 * W.tire).toFixed(1);
    const etaNow = Math.round((0.78 - 0.22 * (1 - W.gear)) * 100);
    const rAdd = (1.85 * (1 - W.brush)).toFixed(2);
    wearGrid.innerHTML = [
      wearBarRow('Щётки JGB37-520', W.brush, `(+${rAdd}Ω)`),
      wearBarRow('Редуктор 1:56', W.gear, `(КПД ${etaNow}%)`),
      wearBarRow('Протектор шин Ø160', W.tire, `(${treadMm} мм)`),
      wearBarRow('Подшипники 626ZZ', W.bearing, ''),
      wearBarRow('АКБ LiFePO4 (SoH)', (W.battery - 0.70) / 0.30, `(${Math.round(W.battery * 100)}%)`)
    ].join('');

    const yawRateDeg = Math.round((sim.vyaw * 180) / Math.PI);
    tSpeed.textContent = Math.abs(yawRateDeg) > 8
      ? `${sim.vFwd.toFixed(2)} м/с · ${yawRateDeg > 0 ? '+' : ''}${yawRateDeg}°/с`
      : `${sim.vFwd.toFixed(2)} м/с`;
    tClear.textContent = `${sim.liveClearanceMm} мм`;
    tClear.style.color = clrCol;
    tTilt.textContent = `${(sim.pitch*180/Math.PI).toFixed(1)}° / ${(sim.roll*180/Math.PI).toFixed(1)}°`;
    tBat.textContent = `${sim.voltage.toFixed(2)}В · ${sim.current.toFixed(1)}А`;
    tRpi.textContent = `${sim.temp.rpi.toFixed(1)}°C`;
    tBox.textContent = `${sim.temp.boxCold >= 0 ? '+' : ''}${sim.temp.boxCold.toFixed(1)}°C`;
    tBox.style.color = (sim.temp.boxCold > 8.1 || sim.temp.boxCold < 2.0) ? '#ef4444' : '#38bdf8';
    cpuBadge.textContent = `CPU ${Math.round(sim.cpuPct)}% • ${sim.rpiPowerW.toFixed(1)} Вт`;

    thermalGrid.innerHTML = [
      tempBarRow(`RPi 5 (Кулер ${sim.fanRpm} об/м)`, sim.temp.rpi, 20, 85, 72),
      tempBarRow(`Моторы обм. / корп. (${maxCase.toFixed(0)}°)`, maxM, 20, 110, 82),
      tempBarRow(`BTS7960 L/R (${sim.temp.btsL.toFixed(0)}°/${sim.temp.btsR.toFixed(0)}°)`, maxBts, 20, 90, 68),
      tempBarRow(`АКБ LiFePO4 (SoC ${sim.soc.toFixed(1)}%)`, sim.temp.battery, 20, 55, 45),
      tempBarRow(`Бокс 14л PCM (~${pcmHrs} ч)`, sim.temp.boxCold, 0, 25, 8.1)
    ].join('');

    const labels = ['W1 П.Л', 'W4 П.П', 'W2 С.Л', 'W5 С.П', 'W3 З.Л', 'W6 З.П'];
    const order = [0, 3, 1, 4, 2, 5];
    wheelGrid.innerHTML = order.map((idx, k) => {
      const w = sim.wheels[idx], mt = sim.temp.motors[idx];
      const tag = P.faults.motorDead[idx] ? '<span style="color:#ef4444">DEAD</span>'
                : w.inAir ? '<span style="color:#94a3b8">AIR</span>'
                : w.derated ? '<span style="color:#ef4444">HOT</span>'
                : w.onWet ? '<span style="color:#38bdf8">WET</span>'
                : w.slipping ? `<span style="color:#f59e0b">S${Math.round(w.slipRatio*100)}%</span>`
                : w.onWall ? '<span style="color:#38bdf8">WALL</span>'
                : '<span style="color:#22c55e">GRIP</span>';
      return `<div class="wheel-cell"><span>${labels[k]}</span><span>${w.normalN.toFixed(0)}Н ${mt.toFixed(0)}° ${tag}</span></div>`;
    }).join('');

    const sSonarVal = document.getElementById('sSonarVal');
    const sInaVal = document.getElementById('sInaVal');
    const sColdVal = document.getElementById('sColdVal');
    const sImuVal = document.getElementById('sImuVal');
    if (sim.sensors) {
      const sn = sim.sensors.sonar;
      const minCm = Math.min(sn[0].cm, sn[1].cm, sn[2].cm);
      const specTag = (sn[0].specularDrop || sn[1].specularDrop || sn[2].specularDrop) ? ' · ↗Угол' : '';
      sSonarVal.textContent = `L ${sn[0].cm} · C ${sn[1].cm} · R ${sn[2].cm} см${specTag}`;
      sSonarVal.style.color = minCm < 25 ? '#ef4444' : (minCm < 55 ? '#f59e0b' : '#38bdf8');

      const ina = sim.sensors.ina226;
      sInaVal.textContent = `${ina.busV.toFixed(2)}В · ${ina.currentA.toFixed(1)}А (${ina.shuntMv.toFixed(1)}мВ) · ${ina.usedMah.toFixed(0)}мА·ч`;
      sInaVal.style.color = ina.overcurrentWarn ? '#ef4444' : '#f59e0b';

      const ds = sim.sensors.ds18b20, rd = sim.sensors.reedMc38;
      const lidTxt = rd.closed ? 'ЗАМКНУТ' : `РАЗРЫВ (${rd.openSec.toFixed(0)}с)`;
      const tSign = ds.tempC >= 0 ? '+' : '';
      sColdVal.textContent = `${tSign}${ds.tempC.toFixed(2)}°C (${ds.coldChainOk ? 'OK' : (ds.tempC < 2.0 ? 'ЗАМЕРЗАНИЕ!' : 'ТРЕВОГА')}) · ${lidTxt}`;
      sColdVal.style.color = (!ds.coldChainOk || rd.openAlarm) ? '#ef4444' : (!rd.closed ? '#f59e0b' : '#22c55e');

      const im = sim.sensors.imu, hil = sim.hil;
      if (im && hil && sImuVal) {
        sImuVal.textContent = `aZ ${im.azG.toFixed(2)}G (пик ${im.peakImpactG.toFixed(1)}G) · ${hil.encTicksL}/${hil.encTicksR}т`;
        sImuVal.style.color = im.azG > 1.8 ? '#ef4444' : '#a855f7';
      }

      const sClimateVal = document.getElementById('sClimateVal');
      const dht = sim.sensors.dht22, ntc = sim.sensors.ntcBts, rtc = sim.sensors.rtcDs3231;
      if (sClimateVal && dht && ntc && rtc) {
        sClimateVal.textContent = `${dht.tempC.toFixed(1)}°C · ${dht.rhPct.toFixed(0)}% RH · ${ntc.kOhmL.toFixed(1)}кОм · RTC #${rtc.logCount}`;
        sClimateVal.style.color = dht.overheatWarn ? '#ef4444' : '#38bdf8';
      }

      const sLockVal = document.getElementById('sLockVal');
      const lk = sim.sensors.medLock;
      if (sLockVal && lk) {
        sLockVal.textContent = `${lk.locked ? 'ЗАБЛОКИРОВАН' : 'РАЗБЛОКИРОВАН'} · Циклов: ${lk.cycles}`;
        sLockVal.style.color = lk.locked ? '#22c55e' : '#f59e0b';
      }

      const sTofVal = document.getElementById('sTofVal');
      const tf = sim.sensors.sideTof;
      if (sTofVal && tf && tf.length === 2) {
        const minMm = Math.min(tf[0].mm, tf[1].mm);
        sTofVal.textContent = `L ${tf[0].mm} · R ${tf[1].mm} мм${minMm < 250 ? ' · СТЕНА!' : ''}`;
        sTofVal.style.color = minMm < 250 ? '#ef4444' : (minMm < 500 ? '#f59e0b' : '#c084fc');
      }

      const sSrvVal = document.getElementById('sSrvVal');
      if (sSrvVal) {
        const rosOk = !P.faults.lidarFault && !(P.hw && P.hw.wifiBlackout);
        sSrvVal.textContent = `USB 3.0 · ${P.hw && P.hw.wifiBlackout ? 'Wi-Fi OFF' : 'Wi-Fi OK'} · ${P.faults.lidarFault ? 'ROS WARN' : 'ROS 2'}`;
        sSrvVal.style.color = rosOk ? '#38bdf8' : '#f59e0b';
      }

      const sGsmVal = document.getElementById('sGsmVal');
      const g = sim.sensors.sim800l, n = sim.sensors.nrf24, i219 = sim.sensors.ina219;
      if (sGsmVal && g && n && i219) {
        sGsmVal.textContent = `${g.registered ? '2G ' + g.rssiDbm + 'dBm' : '2G OFF'} · NRF#${n.packetsRx} · Лог ${i219.currentA.toFixed(2)}А`;
        sGsmVal.style.color = (P.hw && P.hw.gsmTxT > 0) ? '#f59e0b' : (g.registered ? '#22c55e' : '#ef4444');
      }

      const sCliffVal = document.getElementById('sCliffVal');
      const cf = sim.sensors.cliff;
      if (sCliffVal && cf) {
        sCliffVal.textContent = `L ${cf.leftMm} · R ${cf.rightMm} мм${cf.alarm ? ' · ОБРЫВ!' : ' · OK'}`;
        sCliffVal.style.color = cf.alarm ? '#ef4444' : '#22c55e';
      }

      const sWaterFanVal = document.getElementById('sWaterFanVal');
      const wl = sim.sensors.waterLeak;
      if (sWaterFanVal && wl) {
        const rpmL = Math.round(sim.bayFanRpmL || 0);
        const rpmR = Math.round(sim.bayFanRpmR || 0);
        const wTxt = wl.tripped ? `ПРОТЕЧКА ${Math.round(wl.wetPct)}%!` : (wl.alarm ? `Влага ${Math.round(wl.wetPct)}%` : 'Сухо 0%');
        sWaterFanVal.textContent = `${wTxt} · ${rpmL}/${rpmR} об/м`;
        sWaterFanVal.style.color = wl.tripped ? '#ef4444' : (wl.alarm ? '#f59e0b' : '#38bdf8');
      }

      const sAeroVal = document.getElementById('sAeroVal');
      if (sAeroVal && sim.env) {
        const dMargin = dht ? (dht.tempC - dht.dewPointC).toFixed(1) : '12.0';
        const wStr = sim.env.windMs > 0.2 ? `${sim.env.windMs.toFixed(1)} м/с (${sim.env.aeroDragN.toFixed(1)} Н)` : 'Штиль';
        sAeroVal.textContent = `${wStr} · Роса +${dMargin}°C`;
        sAeroVal.style.color = sim.env.windMs > 6.5 ? '#f59e0b' : '#38bdf8';
      }

      const sWeightVal = document.getElementById('sWeightVal');
      const hx = sim.sensors.hx711;
      if (sWeightVal && hx) {
        sWeightVal.textContent = `${hx.netG.toFixed(1)} г (${hx.vialsLoaded ? '6 ампул' : 'пуст'}) · ${hx.boxImpactG.toFixed(2)}G`;
        sWeightVal.style.color = hx.vialsLoaded ? '#22c55e' : '#f59e0b';
      }

      const cfdReadout = document.getElementById('cfdReadout');
      if (cfdReadout && vs.showAirflow && sim.cfd) {
        const c = sim.cfd;
        const reg = c.buoyancyMode ? 'Конвекция' : (c.reynoldsNum > 2300 ? 'Турб.' : 'Ламин.');
        cfdReadout.textContent = `Q ${c.totalFlow_m3h.toFixed(1)} м³/ч · ΔP ${c.bayStaticPa.toFixed(1)} Па · v ${c.velExhL_ms.toFixed(1)}/${c.velExhR_ms.toFixed(1)} м/с · Q̇ ${c.heatRemovedW.toFixed(1)} Вт · Re ${c.reynoldsNum} (${reg})`;
      }
    }

    // Sync Live Interactive SVG Electrical Schematic when open!
    const schMod = document.getElementById('schematicModal');
    if (schMod && !schMod.classList.contains('hidden')) updateSchematicLive(sim);

    // Sync Live 6-Test Engineering Lab Panel (KPIs, badges, and 6-Hour Cold-Chain Chart!)
    if (P.lab) {
      const L = P.lab;
      const setTxt = (id, t, col) => { const el = document.getElementById(id); if (el) { el.textContent = t; if (col) el.style.color = col; } };
      // 1. Tilt Table
      setTxt('labTiltRes', L.tilt.result, L.tilt.result.startsWith('PASS') ? '#22c55e' : (L.tilt.result.includes('ОПРОК') ? '#ef4444' : '#38bdf8'));
      setTxt('valTiltDeg', `${L.tilt.angleDeg.toFixed(1)}°`);
      const slTilt = document.getElementById('slTiltDeg');
      if (slTilt && L.tilt.autoRamp) slTilt.value = L.tilt.angleDeg.toFixed(1);
      setTxt('kpiTiltLoad', `${L.tilt.uphillLoadN.toFixed(0)} Н · ${L.tilt.marginPct}%`, L.tilt.marginPct < 20 ? '#ef4444' : '#38bdf8');
      setTxt('kpiTiltCrit', `${L.tilt.critDeg > 0 ? L.tilt.critDeg.toFixed(1) + '°' : '—'} / ${L.tilt.tipDeg > 0 ? L.tilt.tipDeg.toFixed(1) + '°' : '—'}`);
      // 2. Cliff Edge
      setTxt('labCliffRes', L.cliff.result, L.cliff.result.startsWith('PASS') ? '#22c55e' : (L.cliff.result.startsWith('FAIL') ? '#ef4444' : '#38bdf8'));
      setTxt('kpiCliffStop', `${L.cliff.stopDistCm.toFixed(1)} см`, L.cliff.fellOff ? '#ef4444' : '#22c55e');
      setTxt('kpiCliffOver', `${L.cliff.overhangMm} мм`, L.cliff.overhangMm > 260 ? '#ef4444' : '#f59e0b');
      setTxt('btnCliffBrakeTog', `Авто-тормоз: ${P.hw.cliffBrakeOn ? 'ВКЛ' : 'ВЫКЛ'}`);
      // 3. Corridor + Elevator
      setTxt('labCorrRes', L.corridor.result, L.corridor.result.startsWith('PASS') ? '#22c55e' : (L.corridor.wallHits > 0 ? '#f59e0b' : '#38bdf8'));
      const tfL = sim.sensors && sim.sensors.sideTof;
      if (tfL && tfL.length === 2) setTxt('kpiCorrTof', `L ${tfL[0].mm} · R ${tfL[1].mm} мм`);
      setTxt('kpiCorrMin', `${L.corridor.minClearMm < 900 ? L.corridor.minClearMm + ' мм' : '—'} / ${L.corridor.wallHits}`, L.corridor.wallHits > 0 ? '#ef4444' : '#22c55e');
      // 4. Cobblestone Vibration
      setTxt('labCobRes', L.cobble.zone !== 'СТАРТ' && L.cobble.autoRun ? L.cobble.zone : L.cobble.result, L.cobble.vialPeakG > 1.85 ? '#f59e0b' : '#22c55e');
      setTxt('kpiCobG', `${L.cobble.chassisPeakG.toFixed(2)} / ${L.cobble.vialPeakG.toFixed(2)} G`, L.cobble.vialPeakG > 1.85 ? '#ef4444' : '#38bdf8');
      setTxt('kpiCobIso', `×${L.cobble.isolRatio.toFixed(1)} · ±${L.cobble.hxNoiseG.toFixed(1)} г`);
      // 5. 6-Hour Cold Chain
      setTxt('labColdRes', L.cold.result, L.cold.breachH >= 0 ? '#ef4444' : (L.cold.result.startsWith('PASS') ? '#22c55e' : '#38bdf8'));
      setTxt('kpiColdVal', `${L.cold.elapsedH.toFixed(2)}ч · +${sim.temp.boxCold.toFixed(1)}°C`, sim.temp.boxCold > 8.0 ? '#ef4444' : '#38bdf8');
      setTxt('kpiColdPcm', `${Math.round(L.cold.pcmPct)}% · ~${L.cold.autonomyH.toFixed(1)}ч`, L.cold.pcmPct < 15 ? '#ef4444' : '#22c55e');
      const btnCS = document.getElementById('btnColdStart');
      if (btnCS) btnCS.querySelector('span').textContent = L.cold.running ? 'Пауза' : 'Старт 6ч';
      drawColdChart(L.cold);
      // 6. Dust-Filter Clogging & Thermal Stress
      setTxt('labDustRes', L.dust.result, L.dust.throttled ? '#ef4444' : (L.dust.result === 'ПЕРЕГРЕВ' ? '#f59e0b' : '#22c55e'));
      setTxt('kpiDustFlow', `${L.dust.flowPct}% · ${L.dust.deltaP_Pa.toFixed(1)} Па`, L.dust.flowPct < 45 ? '#ef4444' : '#38bdf8');
      const maxB = Math.max(sim.temp.btsL, sim.temp.btsR);
      setTxt('kpiDustTemp', `${sim.temp.rpi.toFixed(0)}°C / ${maxB.toFixed(0)}°C`, (sim.temp.rpi >= 80 || maxB > 70) ? '#ef4444' : '#22c55e');
    }

    if (vs.selectedPartId) refreshInspector();
  }

  // Live 6-Hour Cold-Chain Endurance Graph (DS18B20 °C vs Hours 0..6h with WHO +2..+8°C Safe Corridor!)
  function drawColdChart(cold) {
    const cv = document.getElementById('coldCanvas');
    if (!cv || cv.offsetParent === null) return;
    const ctx = cv.getContext('2d');
    const w = cv.width, h = cv.height;
    const isLight = document.body.classList.contains('theme-light');
    ctx.fillStyle = isLight ? '#ffffff' : '#0b0e14';
    ctx.fillRect(0, 0, w, h);
    const padL = 26, padR = 8, padT = 8, padB = 16;
    const pw = w - padL - padR, ph = h - padT - padB;
    const yOf = t => padT + ph * (1 - Math.max(0, Math.min(1, t / 20.0)));
    // WHO Safe Vaccine Band (+2°C .. +8°C)
    ctx.fillStyle = 'rgba(34, 197, 94, 0.14)';
    ctx.fillRect(padL, yOf(8), pw, yOf(2) - yOf(8));
    // +8°C Red WHO Alarm Threshold
    ctx.strokeStyle = 'rgba(239, 68, 68, 0.72)'; ctx.lineWidth = 1; ctx.setLineDash([4, 3]);
    ctx.beginPath(); ctx.moveTo(padL, yOf(8)); ctx.lineTo(w - padR, yOf(8)); ctx.stroke();
    ctx.setLineDash([]);
    // Grid ticks (0h..6h, 0..20°C)
    ctx.fillStyle = isLight ? '#64748b' : '#94a3b8';
    ctx.font = '9px monospace'; ctx.textAlign = 'right';
    ctx.fillText('16°', padL - 3, yOf(16) + 3);
    ctx.fillText('8°',  padL - 3, yOf(8) + 3);
    ctx.fillText('2°',  padL - 3, yOf(2) + 3);
    ctx.textAlign = 'center';
    for (let hr = 0; hr <= 6; hr += 2) {
      const gx = padL + (hr / 6) * pw;
      ctx.fillText(`${hr}ч`, gx, h - 4);
    }
    if (!cold.curve || cold.curve.length < 2) {
      ctx.fillStyle = isLight ? '#94a3b8' : '#475569';
      ctx.fillText('Нажми «Старт 6ч» для графика DS18B20', padL + pw * 0.5, padT + ph * 0.52);
      return;
    }
    // Plot live DS18B20 temperature curve
    ctx.strokeStyle = cold.breachH >= 0 ? '#ef4444' : '#38bdf8';
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let i = 0; i < cold.curve.length; i++) {
      const pt = cold.curve[i];
      const px = padL + (Math.min(6, pt.h) / 6) * pw;
      const py = yOf(pt.tempC);
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.stroke();
  }

  function toggleSchematic() {
    const m = document.getElementById('schematicModal');
    const willOpen = m.classList.contains('hidden');
    m.classList.toggle('hidden', !willOpen);
    document.getElementById('btnSchematic').classList.toggle('active-cyan', willOpen);
    if (willOpen) updateSchematicLive(P.sim);
    A.playClick(willOpen ? 680 : 420);
  }

  function updateSchematicLive(sim) {
    const hw = P.hw || { mainPower: true, estopPressed: false, chargerPlugged: false, rearFanOn: true };
    const fl = P.faults;
    const pwr = hw.mainPower;
    const fuseOk = !fl.fuseBlown;
    const xyOk = pwr && fuseOk && !hw.estopPressed;
    const busSpeed = Math.max(0.22, 1.4 - Math.min(1.1, Math.abs(sim.current) * 0.055)).toFixed(2) + 's';

    function setWire(id, cls, dur) {
      const el = document.getElementById(id);
      if (!el) return;
      el.setAttribute('class', 'sch-wire ' + cls);
      el.style.animationDuration = dur || '';
    }
    function setNode(id, cls) {
      const el = document.getElementById(id);
      if (el) el.setAttribute('class', 'sch-node ' + cls);
    }

    document.getElementById('schSummary').textContent = `${sim.voltage.toFixed(2)}В · ${sim.current.toFixed(1)}А · ${sim.powerW.toFixed(0)}Вт`;
    setWire('wXt60', hw.chargerPlugged ? 'flow-rev' : 'off', '0.7s');
    setWire('wBatFuse', (pwr || hw.chargerPlugged) ? (hw.chargerPlugged ? 'flow-rev' : 'flow-pwr') : 'dead', busSpeed);
    setWire('wFuseXy', (pwr && fuseOk) ? 'flow-pwr' : (fl.fuseBlown ? 'fault-wire' : 'dead'), busSpeed);
    setWire('wXyBus', xyOk ? 'flow-pwr' : ((hw.estopPressed || fl.fuseBlown) ? 'fault-wire' : 'dead'), busSpeed);
    setWire('wSwDcdc', (pwr && fuseOk) ? 'flow-pwr' : 'dead', '1.1s');
    setWire('wDcdcRpi', (pwr && fuseOk) ? 'flow-5v' : 'dead', '0.9s');
    setWire('wMiniOut', (pwr && fuseOk) ? 'flow-5v' : 'dead', hw.gsmTxT > 0 ? '0.35s' : '1.0s');
    setWire('wGndShunt', (pwr || hw.chargerPlugged) ? 'flow-gnd' : 'dead', busSpeed);
    setWire('wInaI2c', pwr ? 'flow-data' : 'dead', '1.2s');
    setWire('wEspUsb', pwr ? 'flow-data' : 'dead', '0.9s');
    setWire('wEspPwm', xyOk ? 'flow-data' : 'dead', '0.8s');
    setWire('wAuxFan', (pwr && hw.rearFanOn) ? 'flow-pwr' : 'dead', '1.2s');
    setWire('wAuxLock', pwr ? 'flow-data' : 'dead', '1.3s');

    setNode('nXt60', 'clickable' + (hw.chargerPlugged ? '' : ' off'));
    document.getElementById('stXt60').textContent = hw.chargerPlugged ? 'ЗАРЯД +4.0А (КЛИК)' : 'ОТКЛЮЧЕНА (КЛИК)';
    document.getElementById('stXt60').setAttribute('fill', hw.chargerPlugged ? '#22c55e' : '#94a3b8');

    document.getElementById('stBatV').textContent = `${sim.voltage.toFixed(2)} В · ${sim.soc.toFixed(1)}%`;
    document.getElementById('stBatI').textContent = `${sim.current.toFixed(1)} А · ${sim.temp.battery.toFixed(1)}°C`;

    setNode('nSwitch', 'clickable' + (pwr ? '' : ' off'));
    document.getElementById('stSwitch').textContent = pwr ? 'ВКЛ 12V (КЛИК)' : 'ВЫКЛ OFF (КЛИК)';
    document.getElementById('stSwitch').setAttribute('fill', pwr ? '#22c55e' : '#ef4444');

    const bayRpmLive = Math.round(sim.bayFanRpm || 0);
    setNode('nFan', 'clickable' + (bayRpmLive > 100 ? '' : ' off'));
    document.getElementById('stFan').textContent = bayRpmLive > 100 ? `2× ${bayRpmLive} об/м` : 'СТОП (КЛИК)';
    document.getElementById('stFan').setAttribute('fill', bayRpmLive > 100 ? '#38bdf8' : '#64748b');

    setNode('nFuse', 'clickable' + (fl.fuseBlown ? ' fault' : ''));
    document.getElementById('stFuse').textContent = fl.fuseBlown ? 'ОБРЫВ! (КЛИК)' : '30A OK (КЛИК)';
    document.getElementById('stFuse').setAttribute('fill', fl.fuseBlown ? '#ef4444' : '#22c55e');

    setNode('nEstop', 'clickable' + (hw.estopPressed ? ' fault' : ''));
    document.getElementById('stEstop').textContent = hw.estopPressed ? 'НАЖАТ! (КЛИК)' : 'НОРМА (КЛИК)';
    document.getElementById('stEstop').setAttribute('fill', hw.estopPressed ? '#ef4444' : '#22c55e');

    setNode('nXymos', 'clickable' + (!xyOk ? ' fault' : ''));
    document.getElementById('stXymos').textContent = xyOk ? 'ОТКРЫТ (12V)' : 'ЗАКРЫТ (0V)';
    document.getElementById('stXymos').setAttribute('fill', xyOk ? '#22c55e' : '#ef4444');

    setNode('nBtsL', 'clickable' + (!xyOk ? ' off' : ''));
    setNode('nBtsR', 'clickable' + (!xyOk ? ' off' : ''));
    document.getElementById('stBtsL').textContent = `${sim.iSideL.toFixed(1)} А · ШИМ ${Math.round(sim.dutyL*100)}%`;
    document.getElementById('stNtcL').textContent = `NTC: ${sim.temp.btsL.toFixed(1)}°C (клик=тест)`;
    document.getElementById('stBtsR').textContent = `${sim.iSideR.toFixed(1)} А · ШИМ ${Math.round(sim.dutyR*100)}%`;
    document.getElementById('stNtcR').textContent = `NTC: ${sim.temp.btsR.toFixed(1)}°C (клик=тест)`;

    const i219 = sim.sensors && sim.sensors.ina219;
    const m360 = sim.sensors && sim.sensors.mini360;
    const g = sim.sensors && sim.sensors.sim800l;
    const n = sim.sensors && sim.sensors.nrf24;
    setNode('nIna219', (pwr && fuseOk) ? '' : 'off');
    if (i219) document.getElementById('stIna219').textContent = (pwr && fuseOk) ? `${i219.currentA.toFixed(2)}А · ${i219.powerW.toFixed(1)}Вт` : '0.00А (ВЫКЛ)';
    setNode('nMini360', (pwr && fuseOk) ? '' : 'off');
    if (m360) document.getElementById('stMini360').textContent = (pwr && fuseOk) ? `${m360.vGsm.toFixed(1)}В / ${m360.vLogic.toFixed(1)}В` : '0.0В / 0.0В';
    setNode('nSim800', 'clickable' + (!(pwr && fuseOk) ? ' off' : (hw.gsmTxT > 0 ? ' fault' : '')));
    if (g) {
      document.getElementById('stSim800').textContent = !(pwr && fuseOk) ? 'ВЫКЛ' : (hw.gsmTxT > 0 ? 'TX SMS 1.9А!' : `2G OK (#${g.smsSent})`);
      document.getElementById('stSim800').setAttribute('fill', hw.gsmTxT > 0 ? '#facc15' : (g.registered ? '#4ade80' : '#64748b'));
    }
    setNode('nNrf', 'clickable' + (pwr ? '' : ' off'));
    if (n) document.getElementById('stNrf').textContent = pwr ? `CH76 (#${n.packetsRx})` : 'ВЫКЛ';

    setNode('nDcdc', (pwr && fuseOk) ? '' : 'off');
    document.getElementById('stDcdc').textContent = (pwr && fuseOk) ? '5.08В' : '0.00В';

    setNode('nRpi', (pwr && fuseOk) ? '' : 'off');
    document.getElementById('stRpi').textContent = (pwr && fuseOk) ? `CPU ${Math.round(sim.cpuPct)}% · ${sim.temp.rpi.toFixed(1)}°C` : 'ОБЕСТОЧЕН';
    document.getElementById('stRpiFan').textContent = `Кулер: ${sim.fanRpm} об/м · USB 3.0`;

    const ina = sim.sensors && sim.sensors.ina226;
    if (ina) {
      document.getElementById('stIna').textContent = `${ina.currentA.toFixed(1)} А (${ina.shuntMv.toFixed(1)} мВ)`;
      document.getElementById('stInaMah').textContent = `Расход: ${ina.usedMah.toFixed(0)} мА·ч`;
    }

    setNode('nEsp', pwr ? '' : 'off');
    const im = sim.sensors && sim.sensors.imu, dht = sim.sensors && sim.sensors.dht22, ds = sim.sensors && sim.sensors.ds18b20;
    document.getElementById('stEsp').textContent = pwr ? `PID 50Hz · IMU ${im ? im.azG.toFixed(2) : '1.00'}G` : 'ОБЕСТОЧЕН';
    if (dht) document.getElementById('stSensA').textContent = `DHT22: ${dht.tempC.toFixed(0)}°C ${dht.rhPct.toFixed(0)}% · DS3231`;
    if (ds) document.getElementById('stSensB').textContent = `DS18B20 +${ds.tempC.toFixed(1)}°C · 3×SR04 · 2×ToF`;

    const lk = sim.sensors && sim.sensors.medLock;
    setNode('nLock', 'clickable' + (lk && !lk.locked ? ' fault' : ''));
    document.getElementById('stLock').textContent = (lk && !lk.locked) ? 'ОТКРЫТ (КЛИК)' : 'ЗАКРЫТ (КЛИК)';
    document.getElementById('stLock').setAttribute('fill', (lk && !lk.locked) ? '#f59e0b' : '#22c55e');
  }

  // ==================== BUTTON & SLIDER WIRING ====================
  document.querySelectorAll('.cam-btn').forEach(b => b.addEventListener('click', () => setCamMode(b.dataset.cam)));
  document.querySelectorAll('.obs-btn').forEach(b => b.addEventListener('click', () => setMap(b.dataset.obs)));
  document.querySelectorAll('.weather-btn').forEach(b => b.addEventListener('click', () => setWeather(b.dataset.weather)));
  document.getElementById('btnLid').addEventListener('click', () => setLidOpen(!P.cfg.lidTargetOpen));
  document.getElementById('btnCutaway').addEventListener('click', toggleCutaway);
  document.getElementById('btnExplode').addEventListener('click', toggleExplode);
  document.getElementById('slExplode').addEventListener('input', e => setExplodeTarget(Number(e.target.value) / 100));
  document.getElementById('btnRadarMode').addEventListener('click', () => {
    radarMode = radarMode === 'slam' ? 'scan' : 'slam';
    document.getElementById('radarTitle').textContent = radarMode === 'slam' ? 'SLAM MAP' : 'RPLIDAR /scan';
    document.getElementById('btnRadarMode').textContent = radarMode === 'slam' ? '/scan' : 'SLAM';
  });

  // Fault Injection Panel Handlers
  document.querySelectorAll('.mf-btn').forEach(b => b.addEventListener('click', () => {
    const idx = Number(b.dataset.mf);
    P.faults.motorDead[idx] = !P.faults.motorDead[idx];
    appendLog(`[FAULT] Мотор W${idx + 1}: ${P.faults.motorDead[idx] ? 'ОТКАЗ (обрыв цепи!)' : 'восстановлен'}`);
    A.playClick(P.faults.motorDead[idx] ? 260 : 620);
  }));
  document.getElementById('btnFaultFuse').addEventListener('click', () => {
    P.faults.fuseBlown = !P.faults.fuseBlown;
    appendLog(`[FAULT] Предохранитель 30A: ${P.faults.fuseBlown ? 'ПЕРЕГОРЕЛ (моторы обесточены!)' : 'заменён на новый'}`);
    A.playClick(P.faults.fuseBlown ? 200 : 640);
  });
  document.getElementById('btnFaultFan').addEventListener('click', () => {
    P.faults.fanFault = !P.faults.fanFault;
    appendLog(`[FAULT] Кулер RPi 5: ${P.faults.fanFault ? 'ЗАКЛИНИЛ (0 об/мин — риск троттлинга!)' : 'восстановлен'}`);
    A.playClick(P.faults.fanFault ? 240 : 640);
  });
  document.getElementById('btnFaultLidar').addEventListener('click', () => {
    P.faults.lidarFault = !P.faults.lidarFault;
    appendLog(`[FAULT] RPLIDAR C1: ${P.faults.lidarFault ? 'ОТКЛЮЧЁН (/scan TIMEOUT!)' : 'онлайн 10 Гц'}`);
    A.playClick(P.faults.lidarFault ? 220 : 640);
  });
  document.getElementById('btnFaultBat').addEventListener('click', () => { P.injectLowBattery(); A.playClick(260); });
  document.getElementById('btnFixFaults').addEventListener('click', () => { P.clearAllFaults(); A.playClick(700); });
  document.getElementById('btnThermal').addEventListener('click', toggleThermal);
  document.getElementById('btnLidar').addEventListener('click', toggleLidar);
  document.getElementById('btnForces').addEventListener('click', toggleForces);
  document.getElementById('btnAirflow').addEventListener('click', toggleAirflow);
  document.getElementById('btnCom').addEventListener('click', toggleCom);
  document.getElementById('btnSchematic').addEventListener('click', toggleSchematic);
  document.getElementById('btnCloseSch').addEventListener('click', toggleSchematic);
  document.getElementById('schematicModal').addEventListener('click', e => { if (e.target.id === 'schematicModal') toggleSchematic(); });
  document.querySelectorAll('[data-sch-act]').forEach(el => el.addEventListener('click', () => runHardwareAction(el.dataset.schAct)));
  document.getElementById('btnAudio').addEventListener('click', toggleAudio);
  document.getElementById('btnFullscreen').addEventListener('click', toggleFullscreen);
  document.getElementById('hudRestorePill').addEventListener('click', toggleHudCinema);
  document.getElementById('btnReset').addEventListener('click', () => { P.resetSim(); vs.smoothChaseYaw = P.sim.yaw; if (vs.camMode === 'chase') R.setView({ yaw: 0.0, resetPan: true }); });
  document.getElementById('btnCoolAll').addEventListener('click', () => { P.resetThermals(); A.playClick(620); });
  document.getElementById('btnDynoSweep').addEventListener('click', () => {
    if (P.cfg.obsType !== 'dyno') setMap('dyno');
    P.startDynoSweep();
    A.playClick(700);
  });
  document.getElementById('btnDynoUnlatch').addEventListener('click', () => { P.unlatchDyno(); A.playClick(440); });
  document.getElementById('slDynoLoad').addEventListener('input', e => {
    P.cfg.dynoLoadPct = Number(e.target.value);
    document.getElementById('valDynoLoad').textContent = `${e.target.value}%`;
  });
  document.getElementById('btnService').addEventListener('click', () => { P.serviceRobot(); A.playClick(680); });
  document.querySelectorAll('.wmult-btn').forEach(b => b.addEventListener('click', () => {
    P.cfg.wearMult = Number(b.dataset.wmult);
    document.querySelectorAll('.wmult-btn').forEach(x => x.classList.toggle('active', x === b));
    A.playClick(520);
  }));

  // ==================== 6 REAL-LIFE ENGINEERING LAB CONTROLS WIRING ====================
  document.getElementById('btnTiltRoll').addEventListener('click', () => {
    P.lab.tilt.mode = 'roll';
    document.getElementById('btnTiltRoll').classList.add('active');
    document.getElementById('btnTiltPitch').classList.remove('active');
    setMap('tilt');
  });
  document.getElementById('btnTiltPitch').addEventListener('click', () => {
    P.lab.tilt.mode = 'pitch';
    document.getElementById('btnTiltPitch').classList.add('active');
    document.getElementById('btnTiltRoll').classList.remove('active');
    setMap('tilt');
  });
  document.getElementById('btnTiltAuto').addEventListener('click', () => {
    if (P.cfg.obsType !== 'tilt') setMap('tilt');
    P.startTiltRamp(P.lab.tilt.mode);
    A.playClick(680);
  });
  document.getElementById('btnTiltZero').addEventListener('click', () => {
    if (P.cfg.obsType !== 'tilt') setMap('tilt');
    P.setTiltTarget(0);
    document.getElementById('slTiltDeg').value = 0;
    A.playClick(440);
  });
  document.getElementById('slTiltDeg').addEventListener('input', e => {
    if (P.cfg.obsType !== 'tilt') setMap('tilt');
    P.setTiltTarget(Number(e.target.value));
  });

  document.querySelectorAll('.cspeed-btn').forEach(b => b.addEventListener('click', () => {
    P.lab.cliff.targetSpeed = Number(b.dataset.cspeed);
    document.querySelectorAll('.cspeed-btn').forEach(x => x.classList.toggle('active', x === b));
    A.playClick(540);
  }));
  document.getElementById('btnCliffGo').addEventListener('click', () => {
    if (P.cfg.obsType !== 'cliff') setMap('cliff');
    P.startCliffTest(P.lab.cliff.targetSpeed);
    A.playClick(700);
  });
  document.getElementById('btnCliffBrakeTog').addEventListener('click', () => runHardwareAction('toggleCliffBrake'));

  document.getElementById('btnCorrAuto').addEventListener('click', () => {
    if (P.cfg.obsType !== 'corridor') setMap('corridor');
    P.startCorridorDock();
    A.playClick(700);
  });
  document.getElementById('btnElevDoor').addEventListener('click', () => {
    if (P.cfg.obsType !== 'corridor') setMap('corridor');
    P.toggleElevatorDoor();
  });

  document.getElementById('btnCobAuto').addEventListener('click', () => {
    if (P.cfg.obsType !== 'cobble') setMap('cobble');
    P.startCobbleTest();
    A.playClick(700);
  });
  document.getElementById('btnCobOpen').addEventListener('click', () => setMap('cobble'));

  document.querySelectorAll('.cmult-btn').forEach(b => b.addEventListener('click', () => {
    P.lab.cold.speedMult = Number(b.dataset.cmult);
    document.querySelectorAll('.cmult-btn').forEach(x => x.classList.toggle('active', x === b));
    A.playClick(540);
  }));
  document.getElementById('btnColdStart').addEventListener('click', () => {
    if (P.lab.cold.running) P.stopColdChainTest();
    else P.startColdChainTest();
    A.playClick(680);
  });
  document.getElementById('btnColdReset').addEventListener('click', () => { P.resetColdChainTest(); A.playClick(440); });
  document.getElementById('slColdAmb').addEventListener('input', e => {
    P.lab.cold.ambientC = Number(e.target.value);
    document.getElementById('valColdAmb').textContent = `+${e.target.value}°C`;
  });
  document.getElementById('chkHeatShield').addEventListener('change', e => {
    P.lab.cold.shieldOn = e.target.checked;
    appendLog(`[COLD-6H] Фольгированный теплоэкран от RPi 5: ${e.target.checked ? 'УСТАНОВЛЕН (утечка 0.35 Вт)' : 'СНЯТ (утечка 2.85 Вт!)'}.`);
    A.playSwitchToggle(e.target.checked);
  });
  document.getElementById('chkColdLids').addEventListener('change', e => {
    P.lab.cold.autoLidCycles = e.target.checked;
    A.playClick(520);
  });

  document.getElementById('slDustClog').addEventListener('input', e => {
    P.lab.dust.clogPct = Number(e.target.value);
    document.getElementById('valDustClog').textContent = `${e.target.value}%`;
  });
  document.getElementById('btnDustStress').addEventListener('click', () => {
    P.lab.dust.stressActive = !P.lab.dust.stressActive;
    const b = document.getElementById('btnDustStress');
    b.classList.toggle('active-orange', P.lab.dust.stressActive);
    b.querySelector('span').textContent = P.lab.dust.stressActive ? 'Термостресс: ВКЛ!' : 'Термостресс: ВЫКЛ';
    if (P.lab.dust.stressActive && !vs.showAirflow) toggleAirflow();
    appendLog(`[DUST] Термостресс отсека (CPU 96% + нагрузка BTS7960): ${P.lab.dust.stressActive ? 'ВКЛ' : 'ВЫКЛ'}.`);
    A.playSwitchToggle(P.lab.dust.stressActive);
  });
  document.getElementById('btnDustClean').addEventListener('click', () => {
    P.lab.dust.clogPct = 0;
    P.lab.dust.stressActive = false;
    P.lab.dust.peakRpiC = P.sim.temp.rpi;
    P.lab.dust.peakBtsC = Math.max(P.sim.temp.btsL, P.sim.temp.btsR);
    document.getElementById('slDustClog').value = 0;
    document.getElementById('valDustClog').textContent = '0%';
    const b = document.getElementById('btnDustStress');
    b.classList.remove('active-orange');
    b.querySelector('span').textContent = 'Термостресс: ВЫКЛ';
    appendLog('[DUST] Все 8 пылевых сеток продуты (0% забивки) — поток CFD восстановлен до 100%!');
    A.playClick(700);
  });
  document.getElementById('btnCloseIns').addEventListener('click', () => { vs.selectedPartId = null; refreshInspector(); });
  document.getElementById('btnFocusPart').addEventListener('click', () => {
    if (vs.selectedPartId && R.focusPart(vs.selectedPartId)) {
      syncCamButtons(vs.camMode);
      A.playClick(700);
    }
  });
  document.querySelectorAll('.cad-view-btn').forEach(b => b.addEventListener('click', () => applyCadPreset(b.dataset.view)));

  // ==================== INTERACTIVE 3D CAD VIEWCUBE + LIVE RGB X/Y/Z AXES ====================
  const viewCubeEl = document.getElementById('viewCube');
  const viewCubeStage = document.getElementById('viewCubeStage');
  const viewAxesCanvas = document.getElementById('viewAxesCanvas');
  const vcCtx = viewAxesCanvas ? viewAxesCanvas.getContext('2d') : null;
  let vcDrag = false, vcMoved = false, vcLx = 0, vcLy = 0, vcDownX = 0, vcDownY = 0;

  if (viewCubeStage) {
    viewCubeStage.addEventListener('pointerdown', e => {
      vcDrag = true; vcMoved = false;
      vcDownX = vcLx = e.clientX; vcDownY = vcLy = e.clientY;
    });
    window.addEventListener('pointermove', e => {
      if (!vcDrag) return;
      const dx = e.clientX - vcLx, dy = e.clientY - vcLy;
      vcLx = e.clientX; vcLy = e.clientY;
      if (Math.hypot(e.clientX - vcDownX, e.clientY - vcDownY) > 4) vcMoved = true;
      if (vcMoved) {
        vs.targetYaw -= dx * 0.011;
        vs.targetPitch = MB.Math.clamp(vs.targetPitch + dy * 0.011, -1.46, 1.50);
      }
    });
    window.addEventListener('pointerup', () => { vcDrag = false; });
    viewCubeEl.querySelectorAll('.vc-face').forEach(face => {
      face.addEventListener('click', e => {
        if (vcMoved) { e.preventDefault(); vcMoved = false; return; }
        applyCadPreset(face.dataset.view);
      });
    });
  }

  function updateViewCube() {
    if (!viewCubeEl || !vcCtx) return;
    const vm = R.getRobotViewMat();
    if (!vm) return;
    // Exact WebGL Robot-Space -> CSS 3D orthonormal matrix (Cube +Z = Front +X, +X = Left +Y, -Y = Top +Z!)
    viewCubeEl.style.transform =
      `matrix3d(${vm[4].toFixed(4)},${(-vm[5]).toFixed(4)},${vm[6].toFixed(4)},0,` +
      `${(-vm[8]).toFixed(4)},${vm[9].toFixed(4)},${(-vm[10]).toFixed(4)},0,` +
      `${vm[0].toFixed(4)},${(-vm[1]).toFixed(4)},${vm[2].toFixed(4)},0,0,0,0,1)`;

    // Draw crisp HiDPI depth-sorted 3D RGB Coordinate Axes (X Red = Front, Y Green = Left, Z Blue = Up!)
    const cw = viewAxesCanvas.width, ch = viewAxesCanvas.height;
    vcCtx.clearRect(0, 0, cw, ch);
    const cx = cw * 0.5, cy = ch * 0.5;
    const axisLen = 84;
    const axes = [
      { lbl: 'X', col: '#ef4444', vx: vm[0],  vy: -vm[1],  vz: vm[2]  }, // +X Robot Front (Red)
      { lbl: 'Y', col: '#22c55e', vx: vm[4],  vy: -vm[5],  vz: vm[6]  }, // +Y Robot Left  (Green)
      { lbl: 'Z', col: '#38bdf8', vx: vm[8],  vy: -vm[9],  vz: vm[10] }  // +Z Robot Up    (Blue)
    ].sort((a, b) => a.vz - b.vz);

    for (let i = 0; i < axes.length; i++) {
      const ax = axes[i];
      const ex = cx + ax.vx * axisLen;
      const ey = cy + ax.vy * axisLen;
      const front = ax.vz >= -0.05;
      vcCtx.save();
      vcCtx.globalAlpha = front ? 0.96 : 0.45;
      vcCtx.strokeStyle = ax.col;
      vcCtx.lineWidth = front ? 3.2 : 2.2;
      vcCtx.lineCap = 'round';
      vcCtx.beginPath();
      vcCtx.moveTo(cx, cy);
      vcCtx.lineTo(ex, ey);
      vcCtx.stroke();

      // Axis endpoint circular badge with crisp X / Y / Z letter
      vcCtx.fillStyle = ax.col;
      vcCtx.beginPath();
      vcCtx.arc(ex, ey, 11.5, 0, Math.PI * 2);
      vcCtx.fill();
      vcCtx.fillStyle = '#090d14';
      vcCtx.font = 'bold 13px monospace';
      vcCtx.textAlign = 'center';
      vcCtx.textBaseline = 'middle';
      vcCtx.fillText(ax.lbl, ex, ey + 0.5);
      vcCtx.restore();
    }
  }
  document.querySelectorAll('.sensor-pick').forEach(el => el.addEventListener('click', () => {
    const pid = el.dataset.inspect;
    if (pid === 'ina226' || pid === 'imu' || pid === 'bayclimate' || pid === 'sim800l' || pid === 'nrf24' || pid === 'mini360' || pid === 'ina219' || pid === 'waterSensor' || pid === 'airBaffle') {
      if (!vs.cutawayView) toggleCutaway();
      R.setView({ camMode: 'bay', yaw: 0.78, pitch: 0.28, dist: 0.56, resetPan: true });
      syncCamButtons('bay');
    } else if (pid === 'servicePanel') {
      R.setView({ camMode: 'orbit', yaw: P.sim.yaw - 1.18, pitch: 0.72, dist: 0.78, resetPan: true });
      syncCamButtons('orbit');
    } else if (pid === 'sideTof') {
      R.setView({ camMode: 'orbit', yaw: P.sim.yaw - 1.45, pitch: 0.26, dist: 0.98, resetPan: true });
      syncCamButtons('orbit');
      if (!vs.showLidar) toggleLidar();
    } else if (pid === 'coldchain' || pid === 'medlock' || pid === 'audio') {
      R.setView({ camMode: 'orbit', yaw: P.sim.yaw - 0.68, pitch: 0.42, dist: 0.96, resetPan: true });
      syncCamButtons('orbit');
    } else if (pid === 'sonar' || pid === 'cliffSensor') {
      R.setView({ camMode: 'orbit', yaw: P.sim.yaw + 0.35, pitch: 0.16, dist: 0.96, resetPan: true });
      syncCamButtons('orbit');
    } else if (pid === 'breatherValve') {
      R.setView({ camMode: 'orbit', yaw: P.sim.yaw - 1.55, pitch: 0.06, dist: 0.84, resetPan: true });
      syncCamButtons('orbit');
    } else if (pid === 'loadCell') {
      if (!P.cfg.lidTargetOpen) setLidOpen(true);
      R.setView({ camMode: 'box', yaw: 0.65, pitch: 0.62, dist: 0.56, panX: 0.0, panY: 0.0, panZ: -0.06 });
      syncCamButtons('box');
    }
    vs.selectedPartId = pid;
    refreshInspector();
    A.playClick(700);
  }));
  document.getElementById('btnHelp').addEventListener('click', () => document.getElementById('helpModal').classList.remove('hidden'));
  document.getElementById('btnCloseHelp').addEventListener('click', () => document.getElementById('helpModal').classList.add('hidden'));
  document.getElementById('helpModal').addEventListener('click', e => { if (e.target.id === 'helpModal') e.target.classList.add('hidden'); });

  document.getElementById('btnTheme').addEventListener('click', () => {
    vs.lightTheme = !vs.lightTheme;
    document.body.classList.toggle('theme-light', vs.lightTheme);
  });

  document.getElementById('btnDrawer').addEventListener('click', () => {
    const dr = document.getElementById('rightDrawer');
    dr.classList.toggle('collapsed');
    document.body.classList.toggle('drawer-closed', dr.classList.contains('collapsed'));
  });

  document.getElementById('slStep').addEventListener('input', e => {
    P.cfg.obsH = Number(e.target.value) / 1000;
    document.getElementById('valStep').textContent = `${e.target.value} мм`;
  });
  document.getElementById('slPayload').addEventListener('input', e => {
    P.cfg.payloadKg = Number(e.target.value);
    document.getElementById('valPayload').textContent = `${P.cfg.payloadKg.toFixed(1)} кг`;
  });
  function setMu(v) {
    P.cfg.muStatic = v;
    document.getElementById('slMu').value = v;
    const n = v < 0.4 ? 'Плитка' : (v < 0.7 ? 'Линолеум' : (v < 0.95 ? 'Бетон' : 'Резина'));
    document.getElementById('valMu').textContent = `${v.toFixed(2)} (${n})`;
  }
  document.getElementById('slMu').addEventListener('input', e => setMu(Number(e.target.value)));
  document.querySelectorAll('.mu-preset').forEach(b => b.addEventListener('click', () => setMu(Number(b.dataset.mu))));
  document.getElementById('slPwm').addEventListener('input', e => {
    P.cfg.pwmLevel = Number(e.target.value) / 100;
    document.getElementById('valPwm').textContent = `${e.target.value}%`;
  });
  document.getElementById('chkPid').addEventListener('change', e => {
    P.cfg.pidEnabled = e.target.checked;
    P.sim.pidIntL = 0; P.sim.pidIntR = 0;
  });
  document.getElementById('chkIcePacks').addEventListener('change', e => {
    P.cfg.icePacksIn = e.target.checked;
    P.sim.temp.pcmKJ = P.cfg.icePacksIn ? 420.0 : 0.0;
    if (P.cfg.icePacksIn) P.sim.temp.boxCold = 3.8;
  });
  document.getElementById('chkWetPatch').addEventListener('change', e => {
    P.cfg.wetPatchEnabled = e.target.checked;
    appendLog(`[SURFACE] Мокрый пол в клинике (μ=0.22): ${P.cfg.wetPatchEnabled ? 'ВКЛ' : 'ВЫКЛ'}`);
    A.playClick(P.cfg.wetPatchEnabled ? 620 : 420);
  });
  document.getElementById('chkPeople').addEventListener('change', e => {
    P.cfg.showPeople = e.target.checked;
    const on = P.cfg.showPeople && P.cfg.obsType === 'clinic';
    P.people[0].active = on;
    P.people[1].active = on;
    appendLog(`[HRI] Люди в клинике: ${P.cfg.showPeople ? 'ВКЛ (Медсестра + Пациент)' : 'ВЫКЛ'}`);
    A.playClick(P.cfg.showPeople ? 660 : 420);
  });

  // Voice & Mic
  document.getElementById('btnSendVoice').addEventListener('click', () => { executeVoiceCommand(voiceInput.value); voiceInput.value = ''; });
  voiceInput.addEventListener('keydown', e => { if (e.key === 'Enter') { executeVoiceCommand(voiceInput.value); voiceInput.value = ''; } });
  document.querySelectorAll('.cmd-chip').forEach(b => b.addEventListener('click', () => executeVoiceCommand(b.dataset.cmd)));
  document.getElementById('btnMic').addEventListener('click', () => {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) { appendLog('[MIC] Введи команду текстом или кнопкой.'); return; }
    const rec = new SR();
    rec.lang = 'uk-UA';
    rec.onresult = e => { voiceInput.value = e.results[0][0].transcript; executeVoiceCommand(voiceInput.value); };
    rec.start();
  });

  // Right-Click on Floor -> Real A* Nav2 Path Planning (ONLY on short click <= 5 px; RMB drag smoothly pans camera!)
  let rmbDragged = false;
  canvas.addEventListener('contextmenu', e => {
    e.preventDefault();
    if (rmbDragged) { rmbDragged = false; return; }
    const pt = R.pickFloorAt(e.clientX, e.clientY);
    if (!pt) return;
    const tx = MB.Math.clamp(pt.x, P.ARENA_BOUNDS.xMin + 0.42, P.ARENA_BOUNDS.xMax - 0.42);
    const ty = MB.Math.clamp(pt.y, P.ARENA_BOUNDS.yMin + 0.42, P.ARENA_BOUNDS.yMax - 0.42);
    P.setNavTarget(tx, ty, `Точка (${tx.toFixed(1)}, ${ty.toFixed(1)})`);
    const nWps = MB.Slam ? MB.Slam.activePath.length : 1;
    appendLog(`[Nav2:A*] Маршрут построен (${nWps} точек) → (${tx.toFixed(2)}, ${ty.toFixed(2)})`);
    A.playClick(720);
  });

  // Pro CAD 3D Viewport Controls:
  // - LMB drag: 360° × ±85° Orbit (can freely tilt underneath the chassis!)
  // - RMB / MMB / Shift+LMB drag: Smooth 3D CAD Pan (shift camera focus inside bay, nose, rear, belly!)
  // - Scroll wheel / 2-finger pinch: Deep smooth exponential zoom down to 0.14 m (inside power bay!)
  // - 2-finger touch drag: Smooth 3D Pan
  // - Double-click on any 3D part: Fly & lock orbit center onto that exact part (double-click empty -> reset!)
  const activePtrs = new Map();
  let dragMode = null; // 'orbit' | 'pan' | null
  let dragBtn = -1;
  let downX = 0, downY = 0, lx = 0, ly = 0;
  let prevPinchDist = 0, prevPinchCx = 0, prevPinchCy = 0;

  canvas.addEventListener('pointerdown', e => {
    activePtrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
    canvas.setPointerCapture(e.pointerId);

    if (activePtrs.size === 2) {
      const pts = [...activePtrs.values()];
      prevPinchDist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      prevPinchCx = (pts[0].x + pts[1].x) * 0.5;
      prevPinchCy = (pts[0].y + pts[1].y) * 0.5;
      dragMode = null;
      canvas.classList.remove('panning');
      return;
    }

    downX = lx = e.clientX;
    downY = ly = e.clientY;
    dragBtn = e.button;
    if (e.button === 2) rmbDragged = false;

    if (e.button === 1 || e.button === 2 || (e.button === 0 && e.shiftKey)) {
      dragMode = 'pan';
      canvas.classList.add('panning');
    } else if (e.button === 0) {
      dragMode = 'orbit';
      canvas.classList.remove('panning');
    }
  });

  canvas.addEventListener('pointermove', e => {
    if (activePtrs.has(e.pointerId)) {
      activePtrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
    }
    // 2-Finger Multi-Touch: Simultaneous Pinch-to-Zoom + 2-Finger 3D Pan!
    if (activePtrs.size === 2) {
      const pts = [...activePtrs.values()];
      const dist2 = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      const cx = (pts[0].x + pts[1].x) * 0.5;
      const cy = (pts[0].y + pts[1].y) * 0.5;
      if (prevPinchDist > 8 && dist2 > 8) {
        vs.targetDist = MB.Math.clamp(vs.targetDist * (prevPinchDist / dist2), 0.14, 6.5);
      }
      R.panByScreen(cx - prevPinchCx, cy - prevPinchCy);
      prevPinchDist = dist2;
      prevPinchCx = cx;
      prevPinchCy = cy;
      return;
    }

    if (!dragMode) return;
    const dx = e.clientX - lx;
    const dy = e.clientY - ly;
    lx = e.clientX;
    ly = e.clientY;

    if (dragBtn === 2 && Math.hypot(e.clientX - downX, e.clientY - downY) > 5) {
      rmbDragged = true;
    }

    if (dragMode === 'pan') {
      R.panByScreen(dx, dy);
    } else if (dragMode === 'orbit') {
      vs.targetYaw -= dx * 0.0072;
      vs.targetPitch = MB.Math.clamp(vs.targetPitch + dy * 0.0072, -1.46, 1.50);
    }
  });

  function endPointer(e) {
    const moved = Math.hypot(e.clientX - downX, e.clientY - downY);
    if (dragMode === 'orbit' && dragBtn === 0 && activePtrs.size <= 1 && moved < 5) {
      const prevId = vs.selectedPartId;
      const picked = R.pickPartAt(e.clientX, e.clientY);
      // Direct physical 3D switch & button clicks!
      if (picked === 'estop') runHardwareAction('toggleEstop');
      else if (picked === 'powerSwitch') runHardwareAction('togglePower');
      else if (picked === 'servicePanel' && prevId === 'servicePanel') runHardwareAction('manualUnlock');
      else {
        refreshInspector(true);
        if (picked) A.playClick(700);
      }
    }
    activePtrs.delete(e.pointerId);
    if (activePtrs.size === 0) {
      dragMode = null;
      dragBtn = -1;
      canvas.classList.remove('panning');
    }
  }
  canvas.addEventListener('pointerup', endPointer);
  canvas.addEventListener('pointercancel', endPointer);

  canvas.addEventListener('dblclick', e => {
    const picked = R.pickPartAt(e.clientX, e.clientY);
    if (picked) {
      refreshInspector(true);
      R.focusPart(picked);
      syncCamButtons(vs.camMode);
      A.playClick(720);
    } else {
      applyCadPreset('reset');
    }
  });

  canvas.addEventListener('wheel', e => {
    e.preventDefault();
    const dy = MB.Math.clamp(e.deltaY, -140, 140);
    vs.targetDist = MB.Math.clamp(vs.targetDist * Math.exp(dy * 0.00135), 0.14, 6.5);
  }, { passive: false });

  // ==================== BOOT ENGINE ====================
  P.resetSim();
  let lastT = performance.now();
  function frame(t) {
    const fdt = Math.min(0.032, (t - lastT) / 1000);
    lastT = t;
    syncDriveInputs();
    for (let i = 0; i < 8; i++) P.stepPhysics(fdt / 8);
    R.renderFrame(fdt);
    updateViewCube();
    syncUI(fdt);
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
})(window.MedBot);
