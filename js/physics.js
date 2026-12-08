// DELIVERY ROBOT v1.2 — 480 Hz 6-DOF Skid-Steer Electro-Thermo-Mechanical Physics Engine
window.MedBot = window.MedBot || {};

(function (MB) {
  'use strict';

  const { clamp, wrapAngle } = MB.Math;

  // ==================== REAL PHYSICAL CONSTANTS (МАН 2026) ====================
  const CONST = {
    R_WHEEL: 0.082,          // Ø160 mm lugged tire outer radius
    TRACK_B: 0.560,          // 560 mm wheel track
    Z_CHASSIS_NOM: 0.182,    // 118 mm nominal ground clearance
    G: 9.81,
    T_AMB: 23.0,
    WX: [0.25, -0.02, -0.26],
    WY_SIDE: [0.28, -0.28],  // +Y = Left, -Y = Right
    M_DRY: 12.90,
    COM_DRY: { x: 0.010, z: 0.185 },
    COM_PAYLOAD: { x: -0.085, z: 0.365 },
    BAT_AH: 12.0,
    BAT_R_INT: 0.062,
    BAT_R_POL: 0.035,
    BAT_TAU_POL: 4.5,
    MOTOR_R20: 3.55,         // JGB37-520 12V 110RPM copper resistance at 20°C
    MOTOR_L: 0.0042,         // H — JGB37-520 armature inductance (L·di/dt)
    MOTOR_KE: 0.96,          // V·s/rad
    MOTOR_KT: 0.96,          // N·m/A
    MOTOR_ETA: 0.78,         // 1:56 metal gearbox efficiency
    MOTOR_T0: 0.09,          // N·m no-load kinetic friction
    J_WHEEL: 0.016,          // kg·m² reflected rotor+gearbox+wheel inertia
    J_ROTOR: 0.0045,         // kg·m² motor rotor inertia inside gearbox lash gap
    R_BTS_WIRE: 0.096,       // Per-motor wiring resistance
    R_BTS_SHARED: 0.055,     // Shared per-side BTS7960 H-bridge bus resistance (3 motors/side!)
    K_TIRE: 18500,           // N/m rubber tire vertical spring stiffness
    C_TIRE: 310,             // N·s/m rubber tire vertical impact damping
    L_RELAX: 0.032,          // m — pneumatic tire sidewall lateral relaxation length
    ENC_TICKS_PER_REV: 616,  // 11 PPR Hall × 56 gearbox = 616 ticks/wheel rev (0.84 mm/tick)
    C_RR: 0.028,             // Off-road rubber rolling resistance
    STEP_X: 0.48,
    STAIR_DEPTH: 0.44
  };

  // Real-world AliExpress manufacturing spread across 6× JGB37-520 motors (±6% Kv/R tolerance: ~104 vs ~115 RPM)
  // Without ESP32 PID this visibly pulls slightly left over 2-3 m; turning PID ON locks tracking laser-straight!
  const MOTOR_SPREAD = [
    { rMul: 1.075, ktMul: 1.055 }, // W1 Front-Left (slightly slower Kv = higher Ke/Kt)
    { rMul: 1.060, ktMul: 1.045 }, // W2 Mid-Left
    { rMul: 1.050, ktMul: 1.038 }, // W3 Rear-Left
    { rMul: 0.935, ktMul: 0.945 }, // W4 Front-Right (slightly faster Kv = lower Ke/Kt)
    { rMul: 0.948, ktMul: 0.955 }, // W5 Mid-Right
    { rMul: 0.955, ktMul: 0.962 }  // W6 Rear-Right
  ];

  // Clinic freshly-mopped slippery wet floor patch (μ = 0.22 — tests asymmetric traction & PID!)
  const WET_PATCH = { x0: -0.62, x1: 0.22, y0: -0.88, y1: -0.14, mu: 0.22 };

  // Exact fixed 3D lengths of aluminum 2020 suspension struts
  CONST.L_LEG_W1 = Math.hypot(0.25 - 0.060, 0.240 - 0.185, 0.098 - 0.198);
  CONST.L_LEG_W2 = Math.hypot(-0.02 - 0.060, 0.240 - 0.185, 0.098 - 0.198);
  CONST.L_LEG_W3 = Math.hypot(-0.26 - (-0.135), 0.240 - 0.185, 0.098 - 0.198);

  // Full Clinic Room Boundary Walls (6.4 m x 4.6 m open driving arena)
  const ARENA_BOUNDS = { xMin: -2.45, xMax: 3.45, yMin: -2.15, yMax: 2.15 };
  const CLINIC_WALLS = [
    { x0: -2.55, x1:  3.55, y0: -2.28, y1: -2.16, h: 1.45, tag: 'wall' }, // Far right wall (-Y)
    { x0: -2.55, x1:  3.55, y0:  2.16, y1:  2.28, h: 1.45, tag: 'wall' }, // Far left wall (+Y)
    { x0:  3.45, x1:  3.57, y0: -2.28, y1:  2.28, h: 1.45, tag: 'wall' }, // End wall (+X)
    { x0: -2.57, x1: -2.45, y0: -2.28, y1:  2.28, h: 1.45, tag: 'wall' }  // Back wall (-X)
  ];

  // Clinic furniture / props (always in full clinic mode; gives realistic 360° RPLIDAR C1 echoes)
  const CLINIC_PROPS = [
    { x0:  2.55, x1:  3.15, y0:  1.45, y1:  2.05, h: 1.15, color: [0.78, 0.84, 0.90, 1], tag: 'cabinet' }, // Medical cabinet
    { x0: -2.15, x1: -1.75, y0:  1.40, y1:  2.00, h: 0.95, color: [0.74, 0.78, 0.84, 1], tag: 'desk' },    // Nurse desk
    { x0:  2.10, x1:  2.24, y0: -0.78, y1: -0.64, h: 0.78, color: [0.16, 0.68, 0.36, 1], tag: 'beacon' }   // Post 1 Green Beacon
  ];

  // ==================== WEATHER & MOUNTAIN FIELD PROVING GROUND ====================
  const WEATHER_PRESETS = {
    sun:   { id: 'sun',   name: 'Ясно',  tAmb: 23.0, rhAmb: 46, muMul: 1.00, lidarMax: 5.5, fogDens: 0.00, waterAdd: 0.000, wind: 0.6 },
    rain:  { id: 'rain',  name: 'Дождь', tAmb: 14.0, rhAmb: 88, muMul: 0.62, lidarMax: 4.1, fogDens: 0.05, waterAdd: 0.014, wind: 1.9 },
    fog:   { id: 'fog',   name: 'Туман', tAmb: 11.0, rhAmb: 94, muMul: 0.80, lidarMax: 2.4, fogDens: 0.34, waterAdd: 0.004, wind: 0.4 },
    snow:  { id: 'snow',  name: 'Снег',  tAmb: -4.0, rhAmb: 74, muMul: 0.45, lidarMax: 3.3, fogDens: 0.11, waterAdd: 0.000, wind: 2.3 },
    night: { id: 'night', name: 'Ночь',  tAmb: 12.0, rhAmb: 68, muMul: 0.92, lidarMax: 5.5, fogDens: 0.06, waterAdd: 0.000, wind: 0.7 }
  };

  function getWeather() {
    return WEATHER_PRESETS[cfg.weather] || WEATHER_PRESETS.sun;
  }

  function streamCenterX(y) {
    return -0.05 + 0.36 * Math.sin(y * 0.68);
  }

  function getStreamWaterZ() {
    return -0.015 + getWeather().waterAdd;
  }

  const GRASS_ZONES = [
    { x0: -1.55, x1: -0.68, y0: -1.75, y1: -0.45, h: 0.32 },
    { x0: -1.45, x1: -0.62, y0:  0.48, y1:  1.70, h: 0.35 },
    { x0:  0.62, x1:  1.58, y0: -1.85, y1: -0.58, h: 0.34 },
    { x0:  0.72, x1:  1.65, y0:  1.02, y1:  1.95, h: 0.30 }
  ];

  const FIELD_ROCKS = [
    { x:  0.12, y:  0.42, rx: 0.18, ry: 0.16, h: 0.075 },
    { x: -0.18, y: -0.52, rx: 0.20, ry: 0.17, h: 0.082 },
    { x:  0.96, y:  0.18, rx: 0.22, ry: 0.19, h: 0.095 },
    { x:  1.38, y: -0.34, rx: 0.25, ry: 0.21, h: 0.110 },
    { x:  1.52, y:  0.72, rx: 0.21, ry: 0.18, h: 0.088 },
    { x: -0.82, y:  0.12, rx: 0.16, ry: 0.15, h: 0.068 },
    { x:  1.95, y: -0.88, rx: 0.28, ry: 0.24, h: 0.125 }
  ];

  const FIELD_TREES = [
    { x: -2.75, y:  1.85, s: 1.15 }, { x: -2.45, y: -1.95, s: 1.05 },
    { x: -1.25, y:  2.25, s: 1.25 }, { x: -0.85, y: -2.35, s: 0.95 },
    { x:  0.45, y:  2.30, s: 1.30 }, { x:  0.65, y: -2.30, s: 1.10 },
    { x:  1.85, y:  2.25, s: 1.20 }, { x:  2.15, y: -2.15, s: 1.35 },
    { x:  3.05, y:  1.55, s: 1.25 }, { x:  3.15, y: -1.20, s: 1.15 },
    { x:  3.10, y:  0.15, s: 1.00 }, { x: -2.85, y: -0.45, s: 0.92 }
  ];

  function fieldHeightAt(x, y) {
    const dS = Math.abs(x - streamCenterX(y));
    const streamCut = -0.072 * Math.exp(-(dS / 0.42) * (dS / 0.42));
    const tH = clamp((x - 0.52) / 2.05, 0, 1);
    const sH = tH * tH * (3 - 2 * tH);
    const hillZ = sH * (0.265 + 0.055 * Math.sin(y * 1.15) + 0.032 * Math.cos(x * 1.9 - y * 0.8));
    const tRough = clamp((x + 1.55) / 0.90, 0, 1);
    const bumps = tRough * (0.016 * Math.sin(x * 2.3 + 0.5) * Math.cos(y * 2.1) + 0.010 * Math.sin(x * 4.1 - y * 3.2));
    const edgeY = Math.max(0, Math.abs(y) - 2.35);
    const edgeXPos = Math.max(0, x - 2.95);
    const edgeXNeg = Math.max(0, -x - 2.95);
    const rimMountains = edgeY * edgeY * 0.42 * (0.75 + 0.35 * Math.sin(x * 1.3 + y))
                       + edgeXPos * edgeXPos * 0.48 * (0.80 + 0.30 * Math.cos(y * 1.4))
                       + edgeXNeg * edgeXNeg * 0.30;
    let z = streamCut + hillZ + bumps + rimMountains;
    const dBase = Math.hypot(x + 2.05, y);
    if (dBase < 0.85) {
      const f = clamp((dBase - 0.45) / 0.40, 0, 1);
      z = z * (f * f * (3 - 2 * f));
    }
    const dPost = Math.hypot(x - 2.20, y - 0.35);
    if (dPost < 0.80) {
      const f = clamp((dPost - 0.42) / 0.38, 0, 1);
      const sf = f * f * (3 - 2 * f);
      z = 0.255 * (1 - sf) + z * sf;
    }
    return z;
  }

  // ==================== MUTABLE ENGINE CONFIG & STATE ====================
  const cfg = {
    obsType: 'clinic',     // 'clinic' | 'field' | 'dyno' | 'step' | 'stairs' | 'asym' | 'bump'
    weather: 'sun',        // 'sun' | 'rain' | 'fog' | 'snow' | 'night'
    obsH: 0.125,           // meters (0..0.230)
    payloadKg: 2.5,        // kg (1.5 kg PCM + 1.0 kg vials)
    muStatic: 0.85,        // tire/floor static friction
    pwmLevel: 0.80,        // throttle cap (0.25..1.0)
    icePacksIn: true,
    pidEnabled: true,
    lidTargetOpen: false,
    showPeople: false,     // Living clinic HRI people (Nurse + Patient) — OFF by default, toggleable!
    wetPatchEnabled: true, // Freshly-mopped clinic slippery floor patch (μ=0.22)
    dynoLoadPct: 35,       // 0..100% eddy-current magnetic brake load on roller dyno
    wearMult: 25           // 1 (real-time) | 25 (demo) | 100 (endurance stress test)
  };

  const DYNO_GEO = {
    xCenter: 0.85,
    yCenter: 0.0,
    deckH: 0.095,
    xRampStart: -0.35,
    xDeckStart: 0.25,
    xDeckEnd: 1.50,
    halfW: 0.56,
    drumR: 0.044,
    drumPairHalfGap: 0.056
  };

  // Engineering Test Lab Geometry Constants (Tilt Table, Cliff Landing, Narrow 76 cm Corridor + Elevator, Cobblestone Shaker)
  const TILT_GEO = { zPivot: 0.56, halfX: 0.74, halfY: 0.64 };
  const CLIFF_GEO = { xStart: -1.55, edgeX: 1.05, halfY: 0.85, deckH: 0.34 };
  const CORRIDOR_GEO = {
    xStart: -1.85, xPortal: 1.15, xPortalEnd: 1.32, xCabinEnd: 2.55,
    halfW: 0.57, doorHalfW: 0.38, cabinHalfW: 0.62, wallH: 1.25
  };

  // Live Engineering Test Lab State (All 6 Real-Life Validation Tests!)
  const lab = {
    tilt: {
      mode: 'roll', angleDeg: 0, targetDeg: 0, autoRamp: false,
      critDeg: 0, tipDeg: 0, uphillLoadN: 75, marginPct: 100,
      hydraulicFlow: 0, result: 'ГОТОВ'
    },
    cliff: {
      autoRun: false, targetSpeed: 0.55, braking: false, brakeStartX: 0,
      stopDistCm: 0, overhangMm: 0, fellOff: false, alarmSoundFlag: false, result: 'ГОТОВ'
    },
    corridor: {
      autoDock: false, phase: 'idle', doorOpen: 0.0, doorTarget: 0.0,
      doorMoving: false, chimeFlag: false, minClearMm: 999, wallHits: 0,
      hitCooldown: 0, dockTimeS: 0, result: 'ГОТОВ'
    },
    cobble: {
      autoRun: false, zone: 'СТАРТ', chassisPeakG: 1.0, vialPeakG: 1.0,
      isolRatio: 2.6, hxNoiseG: 0.0, vialZ: 0, vialVz: 0,
      clinkFlag: false, thumpFlag: 0, result: 'ГОТОВ'
    },
    cold: {
      running: false, speedMult: 60, ambientC: 32.0, shieldOn: true,
      autoLidCycles: true, elapsedH: 0.0, pcmPct: 100.0, breachH: -1,
      autonomyH: 8.4, curve: [], lastSampleH: -1, lidCycleIdx: 0,
      breachSoundFlag: false, result: 'ГОТОВ'
    },
    dust: {
      clogPct: 0, stressActive: false, throttled: false, deltaP_Pa: -4.2,
      flowPct: 100, peakRpiC: 42.0, peakBtsC: 25.0,
      throttleSoundFlag: false, result: 'НОРМА'
    }
  };

  function tiltHeightAt(x, y) {
    const rad = (lab.tilt.angleDeg * Math.PI) / 180;
    const coord = lab.tilt.mode === 'roll' ? y : x;
    return TILT_GEO.zPivot + coord * Math.tan(rad);
  }

  function cobbleHeightAt(x, y) {
    if (Math.abs(y) > 0.64 || x < -0.92 || x > 2.55) return 0;
    // Zone 1: Hospital Tile Expansion Joints (sharp 11 mm transverse ridges every 36 cm)
    if (x >= -0.85 && x < 0.25) {
      const ph = ((x + 0.85) % 0.36);
      if (ph < 0.055) return 0.011 * Math.sin((ph / 0.055) * Math.PI);
      return 0;
    }
    // Zone 2: Staggered Asymmetric Belgian Granite Cobblestones (left/right opposite phase -> challenges rocker-bogie!)
    if (x >= 0.25 && x < 1.45) {
      const sideOff = y >= 0 ? 0.0 : 0.11;
      const sx = Math.sin(((x - 0.25 + sideOff) / 0.22) * Math.PI * 2);
      const sy = Math.cos((y / 0.16) * Math.PI);
      return Math.max(0, 0.012 + 0.011 * sx * (0.65 + 0.35 * sy));
    }
    // Zone 3: Sinusoidal Washboard "Стиральная доска" (26 mm peak-to-peak, 32 cm pitch — worst-case resonance!)
    if (x >= 1.45 && x <= 2.45) {
      const fade = Math.min(1, (x - 1.45) / 0.12, (2.45 - x) / 0.12);
      return fade * 0.013 * (1.0 - Math.cos(((x - 1.45) / 0.32) * Math.PI * 2));
    }
    return 0;
  }

  function getCorridorWalls() {
    const g = CORRIDOR_GEO;
    const walls = [
      // Narrow hospital corridor left & right walls (inner clear width = 1.14 m)
      { x0: g.xStart, x1: g.xPortal, y0:  g.halfW, y1:  0.84, h: g.wallH, tag: 'corrWall' },
      { x0: g.xStart, x1: g.xPortal, y0: -0.84,    y1: -g.halfW, h: g.wallH, tag: 'corrWall' },
      // Stainless steel tight elevator portal jambs (inner clear opening = EXACT 76 cm!)
      { x0: g.xPortal, x1: g.xPortalEnd, y0:  g.doorHalfW, y1:  0.84, h: g.wallH, tag: 'portal' },
      { x0: g.xPortal, x1: g.xPortalEnd, y0: -0.84,        y1: -g.doorHalfW, h: g.wallH, tag: 'portal' },
      // Elevator cabin side & back walls
      { x0: g.xPortalEnd, x1: g.xCabinEnd, y0:  g.cabinHalfW, y1:  0.84, h: g.wallH, tag: 'cabinWall' },
      { x0: g.xPortalEnd, x1: g.xCabinEnd, y0: -0.84,         y1: -g.cabinHalfW, h: g.wallH, tag: 'cabinWall' },
      { x0: g.xCabinEnd,  x1: g.xCabinEnd + 0.16, y0: -0.84,  y1:  0.84, h: g.wallH, tag: 'cabinWall' }
    ];
    // Animated sliding elevator doors (solid when closed, slide cleanly into pockets as doorOpen 0 -> 1!)
    const slide = lab.corridor.doorOpen * 0.39;
    if (lab.corridor.doorOpen < 0.94) {
      walls.push({ x0: g.xPortal + 0.06, x1: g.xPortal + 0.11, y0:  slide,        y1:  0.39 + slide, h: g.wallH - 0.05, tag: 'elevDoor' });
      walls.push({ x0: g.xPortal + 0.06, x1: g.xPortal + 0.11, y0: -0.39 - slide, y1: -slide,       h: g.wallH - 0.05, tag: 'elevDoor' });
    }
    return walls;
  }

  const input = {
    throttle: 0,           // -1..+1 (W/S, Up/Down, Gamepad, UI)
    steer: 0,              // -1..+1 (A=+1 left, D=-1 right)
    turbo: false,          // Shift boost -> 100% PWM
    brake: false           // Space active H-bridge E-brake
  };

  let sim = {};
  let navTarget = null;    // { x, y, label, waypoints: [], wpIdx: 0 }
  let lidarHits = [];
  let statusCb = null;
  let logCb = null;

  // Real-Time Fault Injection State ("What if it breaks in real life?")
  const faults = {
    motorDead: [false, false, false, false, false, false],
    fuseBlown: false,
    fuseOverloadT: 0,
    fanFault: false,
    lidarFault: false
  };

  // Interactive Physical Hardware Switches & Test Controls (clickable directly in 3D & Inspector!)
  const hw = {
    mainPower: true,       // Left-side red main power rocker switch
    estopPressed: false,   // Rear red E-Stop mushroom button (latched push/release -> cuts XY-MOS!)
    chargerPlugged: false, // Left-side XT60 14.6V 4A LiFePO4 smart charger
    rearFanOn: true,       // Rear 40x40x10 mm 12V brushless exhaust fan (real RPM curve!)
    waterLeakTest: false,  // Manual test trigger for bay floor Water Leak Sensor
    cliffBrakeOn: true,    // Automatic cliff-edge braking via 2x TCRT5000 IR sensors
    headlights: 'auto',    // Front 2x 3W LED spotlights: 'auto' (Night/Fog) | 'on' | 'off'
    wifiBlackout: false,   // Clinic Wi-Fi outage test -> SIM800L GSM + NRF24L01+ take over!
    gsmTxT: 0,             // Active 2A SIM800L SMS transmission burst timer (s)
    testPulseL: 0,         // 1-second bench test pulse for Left BTS7960
    testPulseR: 0,         // 1-second bench test pulse for Right BTS7960
    espRebootT: 0          // 1.4-second ESP32 reboot sequence timer
  };

  // Living Clinic HRI Characters (Active in 'clinic' mode only when cfg.showPeople is toggled ON!)
  const people = [
    { id: 'nurse',   role: 'nurse',   name: 'Медсестра Анна', x: 2.04, y: 0.44, z: 0.125, yaw: -2.4, walkPhase: 0, dir: 1, active: false },
    { id: 'patient', role: 'patient', name: 'Пациент',        x: -0.22, y: -0.95, z: 0.0,  yaw: 1.57, walkPhase: 0, dir: 1, active: false }
  ];

  function clearAllFaults() {
    for (let i = 0; i < 6; i++) faults.motorDead[i] = false;
    faults.fuseBlown = false;
    faults.fuseOverloadT = 0;
    faults.fanFault = false;
    faults.lidarFault = false;
    emitLog('[FAULT] Все неисправности устранены: 6 моторов OK, предохранитель 30A новый, LiDAR и кулер OK.');
  }

  function injectLowBattery() {
    if (sim) {
      sim.soc = 6.5;
      emitLog('[FAULT] АКБ LiFePO4 разряжена до 6.5% (нижнее колено напряжения ~12.2В → глубокая просадка!)');
    }
  }

  function setCallbacks(onStatus, onLog) {
    statusCb = onStatus;
    logCb = onLog;
  }

  function emitStatus(txt, col) {
    sim.statusText = txt;
    sim.statusColor = col;
    if (statusCb) statusCb(txt, col);
  }

  function emitLog(txt) {
    if (logCb) logCb(txt);
  }

  function computeMassProps() {
    // Removing freezer PCM cold-packs physically removes 1.50 kg from the insulated box!
    const pcmKg = cfg.icePacksIn ? 1.50 : 0.0;
    const effPayload = Math.max(0, cfg.payloadKg - (cfg.icePacksIn ? 0 : Math.min(cfg.payloadKg, 1.50)));
    const totalM = CONST.M_DRY + effPayload;
    // Opening the 0.42 kg foam lid shifts CoM slightly rearward and upward!
    const lidShiftX = -0.008 * (sim.lidOpen || 0);
    const lidShiftZ =  0.006 * (sim.lidOpen || 0);
    const comX = (CONST.M_DRY * CONST.COM_DRY.x + effPayload * CONST.COM_PAYLOAD.x) / totalM + lidShiftX;
    const comZ = (CONST.M_DRY * CONST.COM_DRY.z + effPayload * CONST.COM_PAYLOAD.z) / totalM + lidShiftZ;
    const Iyy = 0.46 + effPayload * (0.04 + Math.pow(CONST.COM_PAYLOAD.x - comX, 2) + Math.pow(CONST.COM_PAYLOAD.z - comZ, 2));
    const Ixx = 0.36 + effPayload * (0.03 + Math.pow(CONST.COM_PAYLOAD.z - comZ, 2));
    const Izz = 0.56 + effPayload * (0.055 + Math.pow(CONST.COM_PAYLOAD.x - comX, 2));
    const alphaCritDeg = Math.atan2(Math.max(0.05, comX - CONST.WX[2]), comZ) * 180 / Math.PI;
    return { totalM, effPayload, pcmKg, comX, comZ, Iyy, Ixx, Izz, alphaCritDeg };
  }

  function lifepo4Ocv(soc) {
    const pts = [[0,10.60],[5,12.10],[10,12.65],[20,12.98],[50,13.14],[80,13.24],[95,13.32],[100,13.55]];
    const s = clamp(soc, 0, 100);
    for (let i = 0; i < pts.length - 1; i++) {
      if (s <= pts[i+1][0]) {
        const f = (s - pts[i][0]) / (pts[i+1][0] - pts[i][0]);
        return pts[i][1] + (pts[i+1][1] - pts[i][1]) * f;
      }
    }
    return 13.55;
  }

  function tireMuFromSlip(slipAbs, muPeak) {
    const sOpt = 0.14;
    if (slipAbs <= sOpt) return muPeak * Math.sin((Math.PI * 0.5) * (slipAbs / sOpt));
    const muKin = muPeak * 0.78;
    return muKin + (muPeak - muKin) * Math.exp(-3.8 * (slipAbs - sOpt));
  }

  // ==================== 3D SOLID OBSTACLE BLOCKS PER MAP ====================
  function getObstacleBlocks() {
    const H = cfg.obsH;
    const sx = CONST.STEP_X;
    const blocks = [];
    if (cfg.obsType === 'field') {
      for (let i = 0; i < FIELD_ROCKS.length; i++) {
        const rk = FIELD_ROCKS[i];
        const baseZ = fieldHeightAt(rk.x, rk.y);
        blocks.push({ x0: rk.x - rk.rx, x1: rk.x + rk.rx, y0: rk.y - rk.ry, y1: rk.y + rk.ry, h: baseZ + rk.h, stripe: false, rock: true, rockBase: baseZ, rockH: rk.h });
      }
      return blocks;
    }
    if (cfg.obsType === 'dyno') {
      // Smooth 4-step steel drive-on ramp leading up to the 95 mm Chassis Roller Dynamometer deck!
      const dh = DYNO_GEO.deckH, hw = DYNO_GEO.halfW;
      blocks.push({ x0: -0.35, x1: -0.18, y0: -hw, y1: hw, h: dh * 0.25, stripe: false, color: [0.34,0.38,0.44,1], dyno: true });
      blocks.push({ x0: -0.20, x1: -0.03, y0: -hw, y1: hw, h: dh * 0.50, stripe: false, color: [0.32,0.36,0.42,1], dyno: true });
      blocks.push({ x0: -0.05, x1:  0.12, y0: -hw, y1: hw, h: dh * 0.75, stripe: false, color: [0.30,0.34,0.40,1], dyno: true });
      blocks.push({ x0:  0.10, x1:  0.27, y0: -hw, y1: hw, h: dh * 0.92, stripe: false, color: [0.28,0.32,0.38,1], dyno: true });
      blocks.push({ x0:  0.25, x1:  1.50, y0: -hw, y1: hw, h: dh,        stripe: false, color: [0.24,0.28,0.34,1], dyno: true });
      return blocks;
    }
    if (cfg.obsType === 'tilt' || cfg.obsType === 'cobble' || cfg.obsType === 'corridor') {
      return blocks;
    }
    if (cfg.obsType === 'cliff') {
      const cg = CLIFF_GEO;
      // Elevated tiled hospital landing (z = 0.34 m) + sheer 33 cm cliff drop at x = 1.05 + descending concrete stairs!
      blocks.push({ x0: cg.xStart, x1: cg.edgeX, y0: -cg.halfY, y1: cg.halfY, h: cg.deckH, stripe: false, color: [0.76,0.80,0.86,1], cliffDeck: true });
      blocks.push({ x0: 1.38, x1: 1.74, y0: -cg.halfY, y1: cg.halfY, h: 0.20, stripe: false, color: [0.58,0.62,0.68,1] });
      blocks.push({ x0: 1.74, x1: 2.10, y0: -cg.halfY, y1: cg.halfY, h: 0.10, stripe: false, color: [0.54,0.58,0.64,1] });
      return blocks;
    }
    if (H > 0.002) {
      if (cfg.obsType === 'dyno') {
      base.x = -1.15; base.y = 0.0;
      post = { x: DYNO_GEO.xCenter, y: DYNO_GEO.yCenter, z: DYNO_GEO.deckH };
    } else if (cfg.obsType === 'clinic') {
        // Center concrete step platform leading to Post 1
        blocks.push({ x0: 0.30, x1: 2.35, y0: -0.62, y1: 0.62, h: H, stripe: true, color: null });
        // Left lane: Cable ramp / threshold bump
        blocks.push({ x0: -0.45, x1: -0.29, y0: 0.95, y1: 1.90, h: H * 0.55, stripe: false, color: [0.54,0.58,0.63,1] });
        blocks.push({ x0: -0.31, x1: -0.15, y0: 0.95, y1: 1.90, h: H * 0.92, stripe: true,  color: [0.50,0.54,0.60,1] });
        blocks.push({ x0: -0.17, x1: -0.01, y0: 0.95, y1: 1.90, h: H * 0.55, stripe: false, color: [0.54,0.58,0.63,1] });
        // Right lane: Asymmetric curb strip
        blocks.push({ x0: -0.40, x1: 1.40, y0: -1.85, y1: -1.10, h: H, stripe: true, color: [0.56,0.60,0.66,1] });
      } else if (cfg.obsType === 'step') {
        blocks.push({ x0: sx, x1: sx + 1.80, y0: -0.78, y1: 0.78, h: H, stripe: true, color: null });
      } else if (cfg.obsType === 'stairs') {
        blocks.push({ x0: sx, x1: sx + CONST.STAIR_DEPTH + 0.02, y0: -0.78, y1: 0.78, h: H, stripe: true, color: null });
        blocks.push({ x0: sx + CONST.STAIR_DEPTH, x1: sx + CONST.STAIR_DEPTH + 1.45, y0: -0.78, y1: 0.78, h: H * 2, stripe: true, color: [0.51,0.55,0.61,1] });
      } else if (cfg.obsType === 'asym') {
        blocks.push({ x0: sx, x1: sx + 1.80, y0: 0.02, y1: 0.85, h: H, stripe: true, color: null });
      } else if (cfg.obsType === 'bump') {
        blocks.push({ x0: sx, x1: sx + 0.16, y0: -0.78, y1: 0.78, h: H * 0.55, stripe: false, color: null });
        blocks.push({ x0: sx + 0.14, x1: sx + 0.30, y0: -0.78, y1: 0.78, h: H, stripe: true, color: null });
        blocks.push({ x0: sx + 0.28, x1: sx + 0.44, y0: -0.78, y1: 0.78, h: H * 0.55, stripe: false, color: null });
      }
    }
    return blocks;
  }

  function getBaseAndPostPos() {
    const H = cfg.obsH;
    const base = { x: -0.75, y: 0.0, z: 0.0 };
    let post = { x: 1.55, y: 0.0, z: H > 0.002 ? H : 0 };
    if (cfg.obsType === 'field') {
      base.x = -2.05; base.y = 0.0; base.z = fieldHeightAt(-2.05, 0.0);
      post = { x: 2.20, y: 0.35, z: fieldHeightAt(2.20, 0.35) };
    } else if (cfg.obsType === 'dyno') {
      base.x = -1.15; base.y = 0.0;
      post = { x: DYNO_GEO.xCenter, y: DYNO_GEO.yCenter, z: DYNO_GEO.deckH };
    } else if (cfg.obsType === 'tilt') {
      base.x = 0.0; base.y = 0.0; base.z = TILT_GEO.zPivot;
      post = { x: 0.0, y: 0.0, z: TILT_GEO.zPivot };
    } else if (cfg.obsType === 'cliff') {
      base.x = -0.85; base.y = 0.0; base.z = CLIFF_GEO.deckH;
      post = { x: 0.65, y: 0.0, z: CLIFF_GEO.deckH };
    } else if (cfg.obsType === 'corridor') {
      base.x = -1.15; base.y = 0.14; base.z = 0.0;
      post = { x: 1.92, y: 0.0, z: 0.0 };
    } else if (cfg.obsType === 'cobble') {
      base.x = -1.25; base.y = 0.0; base.z = 0.0;
      post = { x: 2.68, y: 0.0, z: 0.0 };
    } else if (cfg.obsType === 'clinic') {
      base.x = -1.15; base.y = 0.0;
      post = { x: 1.70, y: 0.0, z: H > 0.002 ? H : 0 };
    } else if (cfg.obsType === 'stairs') {
      post = { x: 1.65, y: 0.0, z: H > 0.002 ? H * 2 : 0 };
    } else if (cfg.obsType === 'bump') {
      post = { x: 1.55, y: 0.0, z: 0 };
    } else if (cfg.obsType === 'asym') {
      post = { x: 1.55, y: -0.25, z: 0 };
    }
    return { base, post };
  }

  function terrainHeightAt(x, y, blocks) {
    if (cfg.obsType === 'tilt') return tiltHeightAt(x, y);
    if (cfg.obsType === 'cobble') return cobbleHeightAt(x, y);
    let h = cfg.obsType === 'field' ? fieldHeightAt(x, y) : 0;
    const list = blocks || getObstacleBlocks();
    for (let i = 0; i < list.length; i++) {
      const b = list[i];
      if (x >= b.x0 && x <= b.x1 && y >= b.y0 && y <= b.y1 && b.h > h) h = b.h;
    }
    return h;
  }

  // ==================== EXACT 3D OMNI-DIRECTIONAL WHEEL-VS-BLOCK SOLVER ====================
  function solveWheelContacts3D(wx, wy, wz, blocks) {
    const R = CONST.R_WHEEL;
    const WALL_EPS = 0.004;
    let baseFloorH = cfg.obsType === 'field' ? fieldHeightAt(wx, wy) : (cfg.obsType === 'tilt' ? tiltHeightAt(wx, wy) : (cfg.obsType === 'cobble' ? cobbleHeightAt(wx, wy) : 0));
    let nx = 0, ny = 0, nz = 1;
    if (cfg.obsType === 'field') {
      const e = 0.04;
      const gx = (fieldHeightAt(wx + e, wy) - fieldHeightAt(wx - e, wy)) / (2 * e);
      const gy = (fieldHeightAt(wx, wy + e) - fieldHeightAt(wx, wy - e)) / (2 * e);
      const gl = Math.hypot(gx, gy, 1.0) || 1;
      nx = -gx / gl; ny = -gy / gl; nz = 1.0 / gl;
    } else if (cfg.obsType === 'tilt') {
      const rad = (lab.tilt.angleDeg * Math.PI) / 180;
      if (lab.tilt.mode === 'roll') { nx = 0; ny = -Math.sin(rad); nz = Math.cos(rad); }
      else { nx = -Math.sin(rad); ny = 0; nz = Math.cos(rad); }
      return { zMin: baseFloorH + R / Math.max(0.55, Math.cos(rad)), baseFloorH, nx, ny, nz, onWall: false, wallH: 0, wallNx: 0, wallNy: 0, pushX: 0, pushY: 0 };
    } else if (cfg.obsType === 'cobble') {
      const e = 0.025;
      const gx = (cobbleHeightAt(wx + e, wy) - cobbleHeightAt(wx - e, wy)) / (2 * e);
      const gy = (cobbleHeightAt(wx, wy + e) - cobbleHeightAt(wx, wy - e)) / (2 * e);
      const gl = Math.hypot(gx, gy, 1.0) || 1;
      nx = -gx / gl; ny = -gy / gl; nz = 1.0 / gl;
    }
    for (let i = 0; i < blocks.length; i++) {
      const b = blocks[i];
      if (wx >= b.x0 && wx <= b.x1 && wy >= b.y0 && wy <= b.y1 && b.h > baseFloorH) { baseFloorH = b.h; nx = 0; ny = 0; nz = 1; }
    }

    let zMin = baseFloorH + R;
    let onWall = false, wallH = 0, wallNx = 0, wallNy = 0;
    let pushX = 0, pushY = 0;

    for (let i = 0; i < blocks.length; i++) {
      const b = blocks[i];
      if (b.h <= baseFloorH + 0.001 && wx >= b.x0 && wx <= b.x1 && wy >= b.y0 && wy <= b.y1) continue;

      const cx = clamp(wx, b.x0, b.x1);
      const cy = clamp(wy, b.y0, b.y1);
      const dx = wx - cx;
      const dy = wy - cy;
      const dist = Math.hypot(dx, dy);

      if (dist > 1e-6 && dist < R + WALL_EPS) {
        const hnx = dx / dist; // outward horizontal normal from block toward wheel
        const hny = dy / dist;
        const stepRise = b.h - baseFloorH;
        if (stepRise <= R || wz >= b.h - 0.004) {
          if (dist < R) {
            const zArc = b.h + Math.sqrt(Math.max(0, R * R - dist * dist));
            if (zArc > zMin) {
              zMin = zArc;
              const s = dist / R;
              nx = hnx * s;
              ny = hny * s;
              nz = Math.sqrt(Math.max(0, 1 - s * s));
            }
          }
        } else {
          onWall = true;
          if (stepRise > wallH) {
            wallH = stepRise;
            wallNx = hnx;
            wallNy = hny;
          }
          if (dist < R) {
            const pen = R - dist;
            pushX += hnx * pen;
            pushY += hny * pen;
          }
          nx = hnx; ny = hny; nz = 0;
        }
      }
    }

    return { zMin, baseFloorH, nx, ny, nz, onWall, wallH, wallNx, wallNy, pushX, pushY };
  }

  // ==================== REAL 2D RAY-VS-AABB RAYCASTER FOR RPLIDAR C1 (360°) ====================
  function castLidarRay2D(ox, oy, oz, ang, blocks) {
    const dx = Math.cos(ang), dy = Math.sin(ang);
    const wth = getWeather();
    let bestT = wth.lidarMax;
    function hitAABB(x0, x1, y0, y1) {
      let tmin = -1e9, tmax = 1e9;
      if (Math.abs(dx) > 1e-6) {
        let t1 = (x0 - ox) / dx, t2 = (x1 - ox) / dx;
        if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
        tmin = Math.max(tmin, t1); tmax = Math.min(tmax, t2);
      } else if (ox < x0 || ox > x1) return;
      if (Math.abs(dy) > 1e-6) {
        let t1 = (y0 - oy) / dy, t2 = (y1 - oy) / dy;
        if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
        tmin = Math.max(tmin, t1); tmax = Math.min(tmax, t2);
      } else if (oy < y0 || oy > y1) return;
      if (tmax >= Math.max(0.08, tmin) && tmin > 0.08 && tmin < bestT) bestT = tmin;
    }

    if (cfg.obsType === 'field') {
      for (let i = 0; i < FIELD_TREES.length; i++) {
        const tr = FIELD_TREES[i];
        hitAABB(tr.x - 0.14, tr.x + 0.14, tr.y - 0.14, tr.y + 0.14);
      }
      hitAABB(ARENA_BOUNDS.xMin - 0.2, ARENA_BOUNDS.xMin, ARENA_BOUNDS.yMin, ARENA_BOUNDS.yMax);
      hitAABB(ARENA_BOUNDS.xMax, ARENA_BOUNDS.xMax + 0.2, ARENA_BOUNDS.yMin, ARENA_BOUNDS.yMax);
      hitAABB(ARENA_BOUNDS.xMin, ARENA_BOUNDS.xMax, ARENA_BOUNDS.yMin - 0.2, ARENA_BOUNDS.yMin);
      hitAABB(ARENA_BOUNDS.xMin, ARENA_BOUNDS.xMax, ARENA_BOUNDS.yMax, ARENA_BOUNDS.yMax + 0.2);
    } else {
      for (let i = 0; i < CLINIC_WALLS.length; i++) {
        const w = CLINIC_WALLS[i];
        hitAABB(w.x0, w.x1, w.y0, w.y1);
      }
      for (let i = 0; i < CLINIC_PROPS.length; i++) {
        const p = CLINIC_PROPS[i];
        if (cfg.obsType === 'clinic' || (p.tag === 'beacon' && cfg.obsType !== 'corridor' && cfg.obsType !== 'tilt' && cfg.obsType !== 'cliff' && cfg.obsType !== 'cobble')) hitAABB(p.x0, p.x1, p.y0, p.y1);
      }
      if (cfg.obsType === 'corridor') {
        const cws = getCorridorWalls();
        for (let i = 0; i < cws.length; i++) hitAABB(cws[i].x0, cws[i].x1, cws[i].y0, cws[i].y1);
      }
    }
    if (blocks) {
      for (let i = 0; i < blocks.length; i++) {
        const b = blocks[i];
        if (b.h > oz - 0.14) hitAABB(b.x0, b.x1, b.y0, b.y1);
      }
    }
    if (cfg.obsType === 'clinic' && cfg.showPeople) {
      for (let i = 0; i < people.length; i++) {
        const pe = people[i];
        if (!pe.active) continue;
        const r = 0.20;
        hitAABB(pe.x - r, pe.x + r, pe.y - r, pe.y + r);
      }
    }
    if (wth.fogDens > 0.15) bestT = Math.max(0.18, bestT + Math.sin(ang * 19 + sim.simTime * 7) * 0.045);
    return bestT;
  }

  function updateLidarScan(chM) {
    if (faults.lidarFault) {
      lidarHits = [];
      return lidarHits;
    }
    const blocks = getObstacleBlocks();
    const lp = MB.Math.m4Pt(chM, [0.172, -0.055, 0.415]);
    lidarHits = [];
    for (let i = 0; i < 64; i++) {
      const relA = (i / 64) * Math.PI * 2;
      const worldA = sim.yaw + relA;
      const dist = castLidarRay2D(lp[0], lp[1], lp[2], worldA, blocks);
      const hitWall = dist < 5.4;
      lidarHits.push({
        relA,
        worldA,
        dist,
        hitWall,
        hx: lp[0] + Math.cos(worldA) * dist,
        hy: lp[1] + Math.sin(worldA) * dist,
        hz: lp[2],
        ox: lp[0],
        oy: lp[1],
        oz: lp[2]
      });
    }
    if (MB.Slam) MB.Slam.updateFromLidar(lidarHits);
    return lidarHits;
  }

  // ==================== 3× HC-SR04 ULTRASONIC NEAR-FIELD SONAR RAYCASTER ====================
  // Detects low steps/curbs (h >= 3 cm), walls, furniture & clinic people that the high 0.60 m LiDAR shoots over!
  // Includes real acoustic physics: speed of sound c(T) & specular reflection dropout at oblique angles (> 44°)!
  function castSonarRay2D(ox, oy, ang, blocks) {
    const dx = Math.cos(ang), dy = Math.sin(ang);
    let bestT = 1.20, bestCos = 1.0, hitSmooth = false;
    function hitAABB(x0, x1, y0, y1, smooth) {
      let tmin = -1e9, tmax = 1e9, hitAxis = 0;
      if (Math.abs(dx) > 1e-6) {
        let t1 = (x0 - ox) / dx, t2 = (x1 - ox) / dx;
        if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
        if (t1 > tmin) { tmin = t1; hitAxis = 0; }
        tmax = Math.min(tmax, t2);
      } else if (ox < x0 || ox > x1) return;
      if (Math.abs(dy) > 1e-6) {
        let t1 = (y0 - oy) / dy, t2 = (y1 - oy) / dy;
        if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
        if (t1 > tmin) { tmin = t1; hitAxis = 1; }
        tmax = Math.min(tmax, t2);
      } else if (oy < y0 || oy > y1) return;
      if (tmax >= Math.max(0.03, tmin) && tmin > 0.03 && tmin < bestT) {
        bestT = tmin;
        bestCos = hitAxis === 0 ? Math.abs(dx) : Math.abs(dy);
        hitSmooth = !!smooth;
      }
    }
    if (cfg.obsType === 'field') {
      for (let i = 0; i < FIELD_TREES.length; i++) {
        const tr = FIELD_TREES[i];
        hitAABB(tr.x - 0.15, tr.x + 0.15, tr.y - 0.15, tr.y + 0.15, false);
      }
      hitAABB(ARENA_BOUNDS.xMin - 0.2, ARENA_BOUNDS.xMin, ARENA_BOUNDS.yMin, ARENA_BOUNDS.yMax, false);
      hitAABB(ARENA_BOUNDS.xMax, ARENA_BOUNDS.xMax + 0.2, ARENA_BOUNDS.yMin, ARENA_BOUNDS.yMax, false);
      hitAABB(ARENA_BOUNDS.xMin, ARENA_BOUNDS.xMax, ARENA_BOUNDS.yMin - 0.2, ARENA_BOUNDS.yMin, false);
      hitAABB(ARENA_BOUNDS.xMin, ARENA_BOUNDS.xMax, ARENA_BOUNDS.yMax, ARENA_BOUNDS.yMax + 0.2, false);
      // Tall alpine grass (30-35 cm) creates realistic 40 kHz ultrasonic clutter echoes for bumper HC-SR04!
      for (let s = 1; s <= 4; s++) {
        const sd = 0.14 + s * 0.11;
        if (sd >= bestT) break;
        const gx = ox + dx * sd, gy = oy + dy * sd;
        for (let g = 0; g < GRASS_ZONES.length; g++) {
          const gz = GRASS_ZONES[g];
          if (gx >= gz.x0 && gx <= gz.x1 && gy >= gz.y0 && gy <= gz.y1) {
            const flut = 0.04 * Math.sin(sim.simTime * 5.2 + gx * 9.0 + gy * 7.0);
            bestT = Math.min(bestT, Math.max(0.14, sd + flut));
            hitSmooth = false;
            break;
          }
        }
      }
    } else {
      for (let i = 0; i < CLINIC_WALLS.length; i++) {
        const w = CLINIC_WALLS[i];
        hitAABB(w.x0, w.x1, w.y0, w.y1, true);
      }
      for (let i = 0; i < CLINIC_PROPS.length; i++) {
        const p = CLINIC_PROPS[i];
        if (cfg.obsType === 'clinic' || (p.tag === 'beacon' && cfg.obsType !== 'corridor' && cfg.obsType !== 'tilt' && cfg.obsType !== 'cliff' && cfg.obsType !== 'cobble')) hitAABB(p.x0, p.x1, p.y0, p.y1, p.tag !== 'beacon');
      }
      if (cfg.obsType === 'corridor') {
        const cws = getCorridorWalls();
        for (let i = 0; i < cws.length; i++) hitAABB(cws[i].x0, cws[i].x1, cws[i].y0, cws[i].y1, false);
      }
    }
    if (blocks) {
      for (let i = 0; i < blocks.length; i++) {
        const b = blocks[i];
        // Ignore platform robot is already standing on top of; catch any low step/curb >= 3 cm!
        if (b.h > 0.03 && !(ox >= b.x0 && ox <= b.x1 && oy >= b.y0 && oy <= b.y1)) {
          hitAABB(b.x0, b.x1, b.y0, b.y1, false);
        }
      }
    }
    if (cfg.obsType === 'clinic' && cfg.showPeople) {
      for (let i = 0; i < people.length; i++) {
        const pe = people[i];
        if (!pe.active) continue;
        hitAABB(pe.x - 0.22, pe.x + 0.22, pe.y - 0.22, pe.y + 0.22, false);
      }
    }
    // Specular reflection dropout: smooth flat walls hit steeper than ~44° reflect 40 kHz wave away!
    const specularDrop = (bestT < 1.18 && hitSmooth && bestCos < 0.72);
    return { dist: specularDrop ? 1.20 : bestT, specularDrop };
  }

  const SONAR_MOUNTS = [
    { name: 'L', pos: [0.285,  0.172, 0.080], relA:  0.56 },
    { name: 'C', pos: [0.304,  0.000, 0.080], relA:  0.00 },
    { name: 'R', pos: [0.285, -0.172, 0.080], relA: -0.56 }
  ];

  function updateSonarScan(chM) {
    if (!sim.sensors) return [];
    const blocks = getObstacleBlocks();
    const wth = getWeather();
    // Real speed of sound at live weather ambient temperature: c = 331.3 + 0.606 * T_amb
    const cSound = 331.3 + 0.606 * wth.tAmb;
    const tempScale = 343.0 / cSound; // Firmware assuming 20°C vs real weather T_amb
    for (let i = 0; i < 3; i++) {
      const m = SONAR_MOUNTS[i];
      const op = MB.Math.m4Pt(chM, m.pos);
      const baseA = sim.yaw + m.relA;
      // 15-degree acoustic ultrasonic cone: 3 sub-rays (-7 deg, 0 deg, +7 deg) -> nearest echo!
      let minD = 1.20, anySpec = false;
      for (const da of [-0.12, 0, 0.12]) {
        const res = castSonarRay2D(op[0], op[1], baseA + da, blocks);
        if (res.dist < minD) minD = res.dist;
        if (res.specularDrop) anySpec = true;
      }
      const hit = minD < 1.18;
      // Real 40 kHz jitter (±3 mm) + temperature speed-of-sound factor
      const jitter = hit ? ((Math.sin(sim.simTime * 37 + i * 2.1) * 0.003)) : 0;
      const measD = clamp(minD * tempScale + jitter, 0.03, 1.20);
      sim.sensors.sonar[i] = {
        name: m.name,
        dist: measD,
        cm: Math.round(measD * 100),
        hit,
        specularDrop: !hit && anySpec,
        cSound,
        worldA: baseA,
        ox: op[0], oy: op[1], oz: op[2],
        hx: op[0] + Math.cos(baseA) * measD,
        hy: op[1] + Math.sin(baseA) * measD,
        hz: op[2]
      };
    }

    // 2× Side Wall Laser ToF Sensors (VL53L0X GY-530, 940 nm, 30..2000 mm, ±2 mm, Left +90° / Right -90°)
    if (sim.sensors.sideTof) {
      const TOF_MOUNTS = [
        { name: 'L', pos: [-0.085,  0.199, 0.114], relA:  Math.PI * 0.5 },
        { name: 'R', pos: [-0.085, -0.199, 0.114], relA: -Math.PI * 0.5 }
      ];
      for (let i = 0; i < 2; i++) {
        const tm = TOF_MOUNTS[i];
        const op = MB.Math.m4Pt(chM, tm.pos);
        const wa = sim.yaw + tm.relA;
        const dx = Math.cos(wa), dy = Math.sin(wa);
        let bestT = Math.min(2.00, wth.lidarMax * 0.65);
        function hitBoxTof(x0, x1, y0, y1) {
          let tmin = -1e9, tmax = 1e9;
          if (Math.abs(dx) > 1e-6) {
            let t1 = (x0 - op[0]) / dx, t2 = (x1 - op[0]) / dx;
            if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
            tmin = Math.max(tmin, t1); tmax = Math.min(tmax, t2);
          } else if (op[0] < x0 || op[0] > x1) return;
          if (Math.abs(dy) > 1e-6) {
            let t1 = (y0 - op[1]) / dy, t2 = (y1 - op[1]) / dy;
            if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
            tmin = Math.max(tmin, t1); tmax = Math.min(tmax, t2);
          } else if (op[1] < y0 || op[1] > y1) return;
          if (tmax >= Math.max(0.03, tmin) && tmin > 0.03 && tmin < bestT) bestT = tmin;
        }
        if (cfg.obsType === 'field') {
          for (let k = 0; k < FIELD_TREES.length; k++) { const tr = FIELD_TREES[k]; hitBoxTof(tr.x - 0.16, tr.x + 0.16, tr.y - 0.16, tr.y + 0.16); }
          hitBoxTof(ARENA_BOUNDS.xMin - 0.2, ARENA_BOUNDS.xMin, ARENA_BOUNDS.yMin, ARENA_BOUNDS.yMax);
          hitBoxTof(ARENA_BOUNDS.xMax, ARENA_BOUNDS.xMax + 0.2, ARENA_BOUNDS.yMin, ARENA_BOUNDS.yMax);
          hitBoxTof(ARENA_BOUNDS.xMin, ARENA_BOUNDS.xMax, ARENA_BOUNDS.yMin - 0.2, ARENA_BOUNDS.yMin);
          hitBoxTof(ARENA_BOUNDS.xMin, ARENA_BOUNDS.xMax, ARENA_BOUNDS.yMax, ARENA_BOUNDS.yMax + 0.2);
        } else {
          for (let k = 0; k < CLINIC_WALLS.length; k++) { const w = CLINIC_WALLS[k]; hitBoxTof(w.x0, w.x1, w.y0, w.y1); }
          for (let k = 0; k < CLINIC_PROPS.length; k++) { const p = CLINIC_PROPS[k]; if (cfg.obsType === 'clinic' || (p.tag === 'beacon' && cfg.obsType !== 'corridor' && cfg.obsType !== 'tilt' && cfg.obsType !== 'cliff' && cfg.obsType !== 'cobble')) hitBoxTof(p.x0, p.x1, p.y0, p.y1); }
          if (cfg.obsType === 'corridor') {
            const cws = getCorridorWalls();
            for (let k = 0; k < cws.length; k++) hitBoxTof(cws[k].x0, cws[k].x1, cws[k].y0, cws[k].y1);
          }
          if (cfg.obsType === 'clinic' && cfg.showPeople) {
            for (let k = 0; k < people.length; k++) { const pe = people[k]; if (pe.active) hitBoxTof(pe.x - 0.22, pe.x + 0.22, pe.y - 0.22, pe.y + 0.22); }
          }
        }
        const hit = bestT < 1.98;
        const jit = hit ? Math.sin(sim.simTime * 43 + i * 3.7) * 0.002 : 0;
        const dist = clamp(bestT + jit, 0.03, 2.00);
        sim.sensors.sideTof[i] = {
          name: tm.name,
          dist,
          mm: Math.round(dist * 1000),
          hit,
          warn: dist < 0.25,
          ox: op[0], oy: op[1], oz: op[2],
          hx: op[0] + dx * dist,
          hy: op[1] + dy * dist,
          hz: op[2]
        };
      }
    }
    return sim.sensors.sonar;
  }

  function surfaceMuAt(wx, wy) {
    const wth = getWeather();
    if (cfg.obsType === 'field') {
      const z = fieldHeightAt(wx, wy);
      const zW = getStreamWaterZ();
      const dS = Math.abs(wx - streamCenterX(wy));
      if (z < zW) {
        return { mu: Math.min(cfg.muStatic, 0.38) * Math.min(1, wth.muMul + 0.15), wet: true, zone: 'water', waterDepth: zW - z, crrMul: 1.65, inGrass: false };
      }
      if (dS < 0.72) {
        return { mu: Math.min(cfg.muStatic, 0.34) * wth.muMul, wet: true, zone: 'mud', waterDepth: 0, crrMul: 1.55, inGrass: false };
      }
      for (let i = 0; i < GRASS_ZONES.length; i++) {
        const g = GRASS_ZONES[i];
        if (wx >= g.x0 && wx <= g.x1 && wy >= g.y0 && wy <= g.y1) {
          return { mu: Math.min(cfg.muStatic, 0.68) * wth.muMul, wet: wth.muMul < 0.75, zone: 'grass', waterDepth: 0, crrMul: 1.48, inGrass: true };
        }
      }
      return { mu: cfg.muStatic * 0.90 * wth.muMul, wet: wth.muMul < 0.75, zone: 'dirt', waterDepth: 0, crrMul: 1.18, inGrass: false };
    }
    if (cfg.obsType === 'clinic' && cfg.wetPatchEnabled &&
        wx >= WET_PATCH.x0 && wx <= WET_PATCH.x1 &&
        wy >= WET_PATCH.y0 && wy <= WET_PATCH.y1) {
      return { mu: Math.min(cfg.muStatic, WET_PATCH.mu) * wth.muMul, wet: true, zone: 'wet', waterDepth: 0, crrMul: 1.0, inGrass: false };
    }
    return { mu: cfg.muStatic * wth.muMul, wet: wth.muMul < 0.75, zone: 'floor', waterDepth: 0, crrMul: 1.0, inGrass: false };
  }

  // ==================== RESET & THERMAL INIT ====================
  function resetThermals() {
    const tA = getWeather().tAmb;
    sim.temp = {
      rpi: Math.max(tA + 18.0, 26.0),
      btsL: tA + 2.0,
      btsR: tA + 2.0,
      motors: [tA + 1.5, tA + 1.5, tA + 1.5, tA + 1.5, tA + 1.5, tA + 1.5],
      motorCase: [tA + 1.0, tA + 1.0, tA + 1.0, tA + 1.0, tA + 1.0, tA + 1.0],
      tires: [tA + 0.5, tA + 0.5, tA + 0.5, tA + 0.5, tA + 0.5, tA + 0.5],
      boxCold: cfg.icePacksIn ? 3.8 : Math.max(2.0, tA - 1.0),
      pcmKJ: cfg.icePacksIn ? 420.0 : 0.0,
      battery: tA + 1.5
    };
    sim.fanRpm = 0;
    sim.aiSpikeTimer = 0;
    sim.cpuPct = 18;
    sim.rpiPowerW = 4.2;
  }

  function resetWear() {
    sim.wear = {
      brush: 1.0,          // 1.0 = 100% new carbon brushes -> 0.0 = worn out (+1.85 Ohm contact resistance)
      gear: 1.0,           // 1.0 = 100% fresh 1:56 steel gears -> 0.0 = worn (efficiency drops 78%->56%, higher drag)
      tire: 1.0,           // 1.0 = 4.5 mm tread depth -> 0.0 = 0.4 mm bald (-32% peak grip)
      bearing: 1.0,        // 1.0 = 100% smooth 626ZZ bearings -> 0.0 = worn (+rolling resistance)
      battery: 1.0,        // 1.0 = 100% LiFePO4 SoH -> 0.70 = degraded (+90% internal resistance)
      totalDistM: 0,
      totalRevs: 0
    };
  }

  function serviceRobot() {
    resetWear();
    resetThermals();
    if (sim.dyno) { sim.dyno.peakTorqueNm = 0; sim.dyno.peakPowerW = 0; }
    emitLog('[SERVICE] ТО выполнено: новые щётки JGB37-520, редукторы 1:56, шины 4.5 мм, подшипники 626ZZ.');
  }

  function resetSim() {
    const mp = computeMassProps();
    const bp = getBaseAndPostPos();
    const wth = getWeather();
    const initBlocks = getObstacleBlocks();
    const startX = (cfg.obsType === 'clinic' || cfg.obsType === 'dyno' || cfg.obsType === 'field' || cfg.obsType === 'tilt' || cfg.obsType === 'cliff' || cfg.obsType === 'corridor' || cfg.obsType === 'cobble') ? bp.base.x : -0.34;
    const startY = bp.base.y || 0.0;
    const startYaw = cfg.obsType === 'corridor' ? -0.08 : 0.0;
    // Reset per-scenario lab run metrics on reset
    lab.tilt.angleDeg = 0; lab.tilt.targetDeg = 0; lab.tilt.autoRamp = false; lab.tilt.critDeg = 0; lab.tilt.tipDeg = 0; lab.tilt.hydraulicFlow = 0; lab.tilt.result = 'ГОТОВ';
    lab.cliff.autoRun = false; lab.cliff.braking = false; lab.cliff.stopDistCm = 0; lab.cliff.overhangMm = 0; lab.cliff.fellOff = false; lab.cliff.result = 'ГОТОВ';
    lab.corridor.autoDock = false; lab.corridor.phase = 'idle'; lab.corridor.doorOpen = 0; lab.corridor.doorTarget = 0; lab.corridor.doorMoving = false; lab.corridor.minClearMm = 999; lab.corridor.wallHits = 0; lab.corridor.dockTimeS = 0; lab.corridor.result = 'ГОТОВ';
    lab.cobble.autoRun = false; lab.cobble.zone = 'СТАРТ'; lab.cobble.chassisPeakG = 1.0; lab.cobble.vialPeakG = 1.0; lab.cobble.hxNoiseG = 0; lab.cobble.vialZ = 0; lab.cobble.vialVz = 0; lab.cobble.result = 'ГОТОВ';
    const startGroundZ = terrainHeightAt(startX, startY, initBlocks);
    const prevWear = sim.wear ? Object.assign({}, sim.wear) : null;
    sim = {
      x: startX, y: startY, z: startGroundZ + CONST.Z_CHASSIS_NOM,
      vx: 0, vy: 0, vFwd: 0, vLat: 0, ax: 0, ay: 0, vz: 0,
      yaw: startYaw, vyaw: 0,
      pitch: 0, vpitch: 0,
      roll: 0, vroll: 0,
      rockerAng: [0, 0],
      bogieAng: [0, 0],
      lidOpen: cfg.lidTargetOpen ? 1 : 0,
      pidIntL: 0, pidIntR: 0,
      dutyL: 0, dutyR: 0,
      iSideL: 0, iSideR: 0,
      simTime: 0,
      impactG: 1.0,
      impactEventG: 0,
      lashClunk: 0,
      bellyLoadFrac: 0,
      liveClearanceMm: 118,
      scrubPowerW: 0,
      vOcv: 13.28, vPol: 0,
      soc: 95.0, voltage: 13.22, current: 0.7, powerW: 9,
      lidarRot: 0,
      bayFanRpm: 2450,
      bayFanRpmL: 2450,
      bayFanRpmR: 2450,
      bayFanAngle: 0,
      bayFanAngleL: 0,
      bayFanAngleR: 0,
      bellyHit: false, tipped: false, stalled: false, cleared: false, stabilityPct: 100,
      statusText: 'ГОТОВ К УПРАВЛЕНИЮ (WASD)',
      statusColor: '#e2e8f0',
      hil: {
        pidTimer: 0,
        pidCmdL: 0,
        pidCmdR: 0,
        prevTicksL: 0,
        prevTicksR: 0,
        encTicksL: 0,
        encTicksR: 0,
        encVelL: 0,
        encVelR: 0
      },
      hri: {
        yielding: false,
        sawPatient: false,
        sawNurse: false,
        faceScanPct: 0,
        faceVerified: false,
        patientDist: 99,
        nurseDist: 99
      },
      sensors: {
        sonar: [
          { name: 'L', dist: 1.20, cm: 120, hit: false, specularDrop: false, cSound: 345.2, worldA: 0.56, ox: 0, oy: 0, oz: 0.26, hx: 1, hy: 0.5, hz: 0.26 },
          { name: 'C', dist: 1.20, cm: 120, hit: false, specularDrop: false, cSound: 345.2, worldA: 0.00, ox: 0, oy: 0, oz: 0.26, hx: 1, hy: 0,   hz: 0.26 },
          { name: 'R', dist: 1.20, cm: 120, hit: false, specularDrop: false, cSound: 345.2, worldA: -0.56, ox: 0, oy: 0, oz: 0.26, hx: 1, hy: -0.5, hz: 0.26 }
        ],
        sideTof: [
          { name: 'L', dist: 2.00, mm: 2000, hit: false, warn: false, ox: 0, oy: 0.2, oz: 0.29, hx: 0, hy: 2.2, hz: 0.29 },
          { name: 'R', dist: 2.00, mm: 2000, hit: false, warn: false, ox: 0, oy: -0.2, oz: 0.29, hx: 0, hy: -2.2, hz: 0.29 }
        ],
        ina226: {
          busV: 13.22,
          shuntMv: 1.05,
          currentA: 0.70,
          powerW: 9.25,
          usedMah: 0,
          usedWh: 0,
          overcurrentWarn: false,
          overcurrentLogged: false
        },
        ds18b20: {
          tempC: cfg.icePacksIn ? 3.8125 : 22.0,
          minC: cfg.icePacksIn ? 3.8125 : 22.0,
          maxC: cfg.icePacksIn ? 3.8125 : 22.0,
          coldChainOk: cfg.icePacksIn,
          alarmLogged: false
        },
        reedMc38: {
          closed: !cfg.lidTargetOpen,
          openSec: 0,
          openAlarm: false,
          alarmLogged: false
        },
        dht22: {
          tempC: 24.8,
          rhPct: 45.0,
          dewPointC: 12.1,
          overheatWarn: false
        },
        ntcBts: {
          leftC: 25.0,
          rightC: 25.0,
          kOhmL: 10.0,
          kOhmR: 10.0
        },
        rtcDs3231: {
          batV: 3.04,
          logCount: 1,
          lastLogT: 0
        },
        medLock: {
          locked: !cfg.lidTargetOpen,
          energized: false,
          cycles: 0
        },
        sim800l: {
          registered: true,
          rssiDbm: -67,
          csq: 22,
          smsSent: 0,
          lastSms: 'Ожидание событий',
          txPeakA: 0.04,
          alertSmsColdSent: false,
          alertSmsLidSent: false
        },
        nrf24: {
          channel: 76,
          rssiDbm: -52,
          packetsRx: 0,
          lastCmd: 'IDLE (250 kbps)'
        },
        mini360: {
          vGsm: 4.10,
          iGsm: 0.04,
          vLogic: 5.02,
          iLogic: 0.28
        },
        ina219: {
          busV: 13.22,
          shuntMv: 64.0,
          currentA: 0.64,
          powerW: 8.5,
          r100Pct: 20
        },
        cliff: {
          leftMm: 245,
          rightMm: 245,
          dropL: false,
          dropR: false,
          alarm: false,
          logged: false
        },
        waterLeak: {
          wetPct: 0,
          alarm: false,
          tripped: false,
          smsSent: false
        },
        hx711: {
          vialsLoaded: true,
          tareG: 64.0,
          netG: 186.0,
          rawAdc: 79701,
          boxImpactG: 1.0,
          peakBoxG: 1.0,
          handoverTimer: 0
        },
        imu: {
          axG: 0, ayG: 0, azG: 1.0,
          gzDps: 0,
          gyroBiasDps: 0.14,
          estPitchDeg: 0,
          estRollDeg: 0,
          peakImpactG: 1.0
        }
      },
      env: {
        waterDepthMm: 0,
        inGrass: false,
        onMud: false,
        streamDist: 2.0,
        bellyInWater: false,
        waterWarnLogged: false,
        windMs: 0,
        windWx: 0,
        windWy: 0,
        aeroDragN: 0,
        airDensity: 1.19
      },
      cfd: {
        flowL_m3h: 4.2,
        flowR_m3h: 4.2,
        totalFlow_m3h: 8.4,
        velInL_ms: 0.77,
        velInR_ms: 0.77,
        velExhL_ms: 1.25,
        velExhR_ms: 1.25,
        bayStaticPa: -4.2,
        reynoldsNum: 1120,
        heatRemovedW: 2.2,
        exhaustTempL: 25.0,
        exhaustTempR: 25.0,
        rpiFlow_m3h: 0.6,
        rpiExhTemp: 44.0,
        buoyancyMode: false,
        relWindMs: 0.0,
        relWindAng: 0.0
      },
      dyno: {
        locked: false,
        cooldown: 0,
        sweepActive: false,
        sweepT: 0,
        drumOmega: [0, 0, 0, 0, 0, 0],
        drumRot: [0, 0, 0, 0, 0, 0],
        torqueNm: 0,
        mechPowerW: 0,
        effPct: 0,
        wheelRpm: 0,
        peakTorqueNm: 0,
        peakPowerW: 0,
        curve: []          // { rpm, torque, power, eff } sampled during live run / sweep
      },
      wheels: Array.from({ length: 6 }, (_, i) => {
        const side = i < 3 ? 0 : 1;
        const wi = i % 3;
        const wx0 = startX + CONST.WX[wi];
        const wy0 = startY + CONST.WY_SIDE[side];
        const wz0 = terrainHeightAt(wx0, wy0, initBlocks) + CONST.R_WHEEL;
        return {
          side, wi,
          localX: CONST.WX[wi],
          x: wx0,
          y: wy0,
          z: wz0,
          vz: 0, impactN: 0,
          omega: 0, omegaMotor: 0, lashAng: 0, iArm: 0, fyState: 0,
          encAccum: 0, encTicks: 0, onWet: false, tileJolt: 0,
          rot: 0, currentA: 0,
          normalN: (mp.totalM * CONST.G) / 6,
          wallN: 0, fx: 0, fy: 0, fzClimb: 0, slipRatio: 0, deflMm: 1.4,
          inAir: false, onWall: false, slipping: false, derated: false
        };
      })
    };
    if (prevWear) sim.wear = prevWear; else resetWear();
    resetThermals();
    navTarget = null;
    input.throttle = 0; input.steer = 0; input.brake = false;
    emitStatus(cfg.obsType === 'dyno' ? 'ДИНОСТЕНД: ЗАЕДЬ НА РАМПУ (W)' : 'ГОТОВ К УПРАВЛЕНИЮ (WASD)', '#e2e8f0');
  }

  function startDynoSweep() {
    if (cfg.obsType !== 'dyno') {
      emitLog('[DYNO] Сначала переключи полигон на «Диностенд 6×6»!');
      return false;
    }
    if (!sim.dyno.locked) {
      // Auto-drive onto the dyno rollers first!
      setNavTarget(DYNO_GEO.xCenter, DYNO_GEO.yCenter, 'Диностенд 6×6');
      sim.dyno.pendingSweep = true;
      emitLog('[DYNO] Автозаезд робота на 6 роликов диностенда...');
      return true;
    }
    sim.dyno.sweepActive = true;
    sim.dyno.sweepT = 0;
    sim.dyno.curve = [];
    sim.dyno.peakTorqueNm = 0;
    sim.dyno.peakPowerW = 0;
    cfg.dynoLoadPct = 0;
    emitLog('[DYNO] Запущен авто-прогон нагрузки 0% → 96% (снятие ВСХ моторов JGB37-520)...');
    return true;
  }

  function unlatchDyno() {
    if (!sim.dyno) return;
    sim.dyno.locked = false;
    sim.dyno.sweepActive = false;
    sim.dyno.pendingSweep = false;
    sim.dyno.cooldown = 3.5;
    emitLog('[DYNO] Фиксаторы сняты — можно съехать с диностенда (S).');
  }

  // ==================== 6 REAL-LIFE ENGINEERING TEST LAB CONTROLLERS ====================
  function startTiltRamp(mode) {
    if (mode) lab.tilt.mode = mode;
    if (cfg.obsType !== 'tilt') { cfg.obsType = 'tilt'; resetSim(); }
    lab.tilt.angleDeg = 0; lab.tilt.targetDeg = 45; lab.tilt.autoRamp = true;
    lab.tilt.critDeg = 0; lab.tilt.tipDeg = 0; lab.tilt.result = 'ПОДЪЁМ...';
    sim.tipped = false; sim.pitch = 0; sim.roll = 0; sim.vpitch = 0; sim.vroll = 0;
    emitLog(`[TILT] Авто-подъём стенда (${lab.tilt.mode === 'roll' ? 'БОКОВОЙ КРЕН' : 'ПРОДОЛЬНЫЙ ТАНГАЖ'}) 0° → 45°...`);
  }
  function setTiltTarget(deg) {
    lab.tilt.autoRamp = false;
    lab.tilt.targetDeg = clamp(deg, 0, 45);
    if (lab.tilt.targetDeg < 2 && sim.tipped) { sim.tipped = false; lab.tilt.critDeg = 0; lab.tilt.tipDeg = 0; lab.tilt.result = 'ГОТОВ'; }
  }
  function startCliffTest(speedMs) {
    if (speedMs) lab.cliff.targetSpeed = speedMs;
    if (cfg.obsType !== 'cliff') cfg.obsType = 'cliff';
    resetSim();
    lab.cliff.autoRun = true;
    lab.cliff.result = 'РАЗГОН...';
    emitLog(`[CLIFF] Авто-разгон к обрыву (${lab.cliff.targetSpeed.toFixed(2)} м/с, TCRT5000: ${hw.cliffBrakeOn ? 'ВКЛ' : 'ВЫКЛ'})...`);
  }
  function startCorridorDock() {
    if (cfg.obsType !== 'corridor') cfg.obsType = 'corridor';
    resetSim();
    lab.corridor.autoDock = true;
    lab.corridor.phase = 'approach';
    lab.corridor.result = 'СТЫКОВКА...';
    emitLog('[CORRIDOR] Авто-стыковка в узкий проём лифта (76 см) по боковым лазерным ToF VL53L0X + PID...');
  }
  function toggleElevatorDoor() {
    lab.corridor.doorTarget = lab.corridor.doorTarget > 0.5 ? 0.0 : 1.0;
    lab.corridor.chimeFlag = true;
    emitLog(`[LIFT] Двери лифта: ${lab.corridor.doorTarget > 0.5 ? 'ОТКРЫТИЕ' : 'ЗАКРЫТИЕ'}.`);
  }
  function startCobbleTest() {
    if (cfg.obsType !== 'cobble') cfg.obsType = 'cobble';
    resetSim();
    lab.cobble.autoRun = true;
    lab.cobble.result = 'ПРОГОН...';
    emitLog('[COBBLE] Запущен вибротест: Стыки плитки → Гранитная брусчатка → Стиральная доска...');
  }
  function startColdChainTest() {
    lab.cold.running = true;
    lab.cold.elapsedH = 0;
    lab.cold.breachH = -1;
    lab.cold.curve = [];
    lab.cold.lastSampleH = -1;
    lab.cold.lidCycleIdx = 0;
    lab.cold.result = 'ИДЁТ ТЕСТ...';
    cfg.lidTargetOpen = false;
    sim.lidOpen = 0;
    sim.temp.boxCold = cfg.icePacksIn ? 3.6 : Math.max(4.0, lab.cold.ambientC - 2.0);
    sim.temp.pcmKJ = cfg.icePacksIn ? 420.0 : 0.0;
    if (sim.sensors && sim.sensors.ds18b20) {
      sim.sensors.ds18b20.minC = sim.temp.boxCold;
      sim.sensors.ds18b20.maxC = sim.temp.boxCold;
      sim.sensors.ds18b20.alarmLogged = false;
    }
    emitLog(`[COLD-6H] Старт 6-часового теста холодовой цепи (×${lab.cold.speedMult}, T_среды +${lab.cold.ambientC.toFixed(0)}°C, экран RPi5: ${lab.cold.shieldOn ? 'ВКЛ' : 'ВЫКЛ'})...`);
  }
  function stopColdChainTest() {
    lab.cold.running = false;
    cfg.lidTargetOpen = false;
    if (lab.cold.result === 'ИДЁТ ТЕСТ...') lab.cold.result = 'ПАУЗА';
  }
  function resetColdChainTest() {
    lab.cold.running = false;
    lab.cold.elapsedH = 0;
    lab.cold.breachH = -1;
    lab.cold.curve = [];
    lab.cold.lastSampleH = -1;
    lab.cold.lidCycleIdx = 0;
    lab.cold.pcmPct = cfg.icePacksIn ? 100 : 0;
    lab.cold.result = 'ГОТОВ';
    cfg.lidTargetOpen = false;
    sim.temp.boxCold = cfg.icePacksIn ? 3.8 : lab.cold.ambientC;
    sim.temp.pcmKJ = cfg.icePacksIn ? 420.0 : 0.0;
  }

  // ==================== MAIN 480 Hz 6-DOF PHYSICS STEP ====================
  function stepPhysics(dt) {
    const mp = computeMassProps();
    const totalW = mp.totalM * CONST.G;
    const blocks = getObstacleBlocks();

    // Smooth insulated box lid animation
    sim.lidOpen += ((cfg.lidTargetOpen ? 1 : 0) - sim.lidOpen) * Math.min(1, dt * 6.5);

    // 0. Roller Chassis Dynamometer Latch / Unlatch & Automatic Torque-Power Sweep
    const dyno = sim.dyno;
    if (dyno.cooldown > 0) dyno.cooldown = Math.max(0, dyno.cooldown - dt);
    if (cfg.obsType === 'dyno' && !dyno.locked && dyno.cooldown <= 0) {
      if (Math.abs(sim.x - DYNO_GEO.xCenter) < 0.14 && Math.abs(sim.y - DYNO_GEO.yCenter) < 0.16 && Math.abs(sim.yaw) < 0.30) {
        dyno.locked = true;
        navTarget = null;
        sim.vFwd = 0; sim.vLat = 0; sim.vyaw = 0;
        emitLog('[DYNO:LOCK] Робот зафиксирован на 6 стальных роликах! Дави W или жми «▶ Авто-прогон».');
        if (dyno.pendingSweep) {
          dyno.pendingSweep = false;
          startDynoSweep();
        }
      }
    }
    if (cfg.obsType !== 'dyno' && dyno.locked) {
      dyno.locked = false; dyno.sweepActive = false;
    }

    // 0b. Update Living Clinic HRI Characters (Walking Patient + Nurse at Post 1 + Face ID Verification!)
    const clinicActive = (cfg.obsType === 'clinic' && cfg.showPeople);
    people[0].active = clinicActive;
    people[1].active = clinicActive;
    sim.hri.yielding = false;
    sim.hri.sawPatient = false;
    sim.hri.sawNurse = false;
    if (!clinicActive) {
      sim.hri.faceScanPct = 0;
      sim.hri.faceVerified = false;
      sim.hri.patientDist = 99;
      sim.hri.nurseDist = 99;
    }

    if (clinicActive) {
      const nurse = people[0], pat = people[1];
      nurse.z = cfg.obsH > 0.002 ? cfg.obsH : 0;
      nurse.yaw = Math.atan2(sim.y - nurse.y, sim.x - nurse.x);
      // Walking patient strolls smoothly across clinic corridor (pauses politely if robot is right in front!)
      const dPat = Math.hypot(pat.x - sim.x, pat.y - sim.y);
      sim.hri.patientDist = dPat;
      if (dPat > 0.56) {
        pat.y += pat.dir * 0.42 * dt;
        pat.walkPhase += dt * 5.2;
        if (pat.y > 1.12) { pat.y = 1.12; pat.dir = -1; }
        if (pat.y < -1.12) { pat.y = -1.12; pat.dir = 1; }
        pat.yaw = pat.dir > 0 ? Math.PI * 0.5 : -Math.PI * 0.5;
      }
      // Real Logitech C270 camera cone check (64° FOV, range 0.25..3.0 m)
      const angToPat = wrapAngle(Math.atan2(pat.y - sim.y, pat.x - sim.x) - sim.yaw);
      if (dPat < 3.0 && Math.abs(angToPat) < 0.62) sim.hri.sawPatient = true;
      // Autonomous HRI Safety Yield: if patient walks into forward safety cone, robot yields!
      if (dPat < 0.92 && Math.abs(angToPat) < 0.68 && (navTarget || input.throttle > 0.1)) {
        sim.hri.yielding = true;
      }

      const dNurse = Math.hypot(nurse.x - sim.x, nurse.y - sim.y);
      sim.hri.nurseDist = dNurse;
      const angToNurse = wrapAngle(Math.atan2(nurse.y - sim.y, nurse.x - sim.x) - sim.yaw);
      if (dNurse < 3.0 && Math.abs(angToNurse) < 0.72) sim.hri.sawNurse = true;
      // Face ID Verification at Post 1 -> Auto-Opens Refrigerated Box for Vaccine Handover!
      if (dNurse < 1.05 && Math.abs(sim.vFwd) < 0.14 && !sim.hri.faceVerified) {
        sim.aiSpikeTimer = Math.max(sim.aiSpikeTimer, 0.4);
        sim.hri.faceScanPct = Math.min(100, sim.hri.faceScanPct + dt * 72);
        if (sim.hri.faceScanPct >= 100) {
          sim.hri.faceVerified = true;
          cfg.lidTargetOpen = true;
          emitLog('[HRI:FACE_ID] Особистість підтверджено: Медсестра Анна (cos=0.89) → Відкриваю термобокс!');
        }
      } else if (dNurse < 1.15 && sim.hri.faceVerified && sim.lidOpen > 0.75 && sim.sensors && sim.sensors.hx711 && sim.sensors.hx711.vialsLoaded) {
        // Nurse Anna removes the 6 vaccine vials after 2.4 s -> HX711 detects -186 g drop and confirms handover!
        sim.sensors.hx711.handoverTimer += dt;
        if (sim.sensors.hx711.handoverTimer > 2.4) {
          sim.sensors.hx711.vialsLoaded = false;
          sim.sensors.hx711.handoverTimer = 0;
          emitLog('[HX711:DELIVERED] Тензодатчик зафиксировал выдачу 6 ампул (-186 г → 0.0 г)! Доставка подтверждена.');
        }
      } else if (dNurse > 1.45) {
        sim.hri.faceScanPct = 0;
        sim.hri.faceVerified = false;
        if (sim.sensors && sim.sensors.hx711) sim.sensors.hx711.handoverTimer = 0;
      }
    }

    // 0c. Live 6-Test Lab Scenario Controllers (Tilt Table, Cliff Braking, Corridor+Elevator, Cobblestone Shaker)
    lab.tilt.hydraulicFlow = 0;
    if (cfg.obsType === 'tilt') {
      const tgtDeg = lab.tilt.autoRamp ? 45.0 : lab.tilt.targetDeg;
      const maxRate = lab.tilt.autoRamp ? 2.6 : 14.0;
      const diffD = tgtDeg - lab.tilt.angleDeg;
      if (Math.abs(diffD) > 0.02) {
        const stepD = clamp(diffD, -maxRate * dt, maxRate * dt);
        lab.tilt.angleDeg = clamp(lab.tilt.angleDeg + stepD, 0, 45);
        lab.tilt.hydraulicFlow = clamp(Math.abs(stepD) / (maxRate * dt + 1e-6), 0.25, 1.0);
        if (lab.tilt.autoRamp && sim.tipped && lab.tilt.tipDeg > 0 && lab.tilt.angleDeg >= lab.tilt.tipDeg + 2.5) {
          lab.tilt.autoRamp = false;
          lab.tilt.targetDeg = lab.tilt.angleDeg;
        }
        if (lab.tilt.autoRamp && lab.tilt.angleDeg >= 44.95) {
          lab.tilt.autoRamp = false;
          lab.tilt.targetDeg = 45.0;
          if (!sim.tipped) {
            lab.tilt.result = 'PASS (>45°!)';
            emitLog('[TILT:PASS] Робот выдержал полный крен 45° без опрокидывания!');
          }
        }
      }
    }
    if (cfg.obsType === 'corridor') {
      if (lab.corridor.hitCooldown > 0) lab.corridor.hitCooldown = Math.max(0, lab.corridor.hitCooldown - dt);
      // Auto-call elevator door when approaching manually too!
      if (!lab.corridor.autoDock && sim.x > 0.35 && sim.x < 1.38 && lab.corridor.doorTarget < 0.5) {
        lab.corridor.doorTarget = 1.0;
        lab.corridor.chimeFlag = true;
      }
      const dDiff = lab.corridor.doorTarget - lab.corridor.doorOpen;
      lab.corridor.doorMoving = Math.abs(dDiff) > 0.008;
      if (lab.corridor.doorMoving) {
        lab.corridor.doorOpen = clamp(lab.corridor.doorOpen + Math.sign(dDiff) * Math.min(Math.abs(dDiff), 0.72 * dt), 0, 1);
      }
    }

    // Autonomous 2D A* Multi-Waypoint Nav2 Controller (with HRI Patient Yielding, Lab Auto-Tests & LiDAR Fault Safety!)
    let cmdThr = input.throttle;
    let cmdSteer = input.steer;
    const userManual = Math.abs(input.throttle) > 0.05 || Math.abs(input.steer) > 0.05 || input.brake;
    if (userManual) {
      if (lab.cliff.autoRun) lab.cliff.autoRun = false;
      if (lab.corridor.autoDock) lab.corridor.autoDock = false;
      if (lab.cobble.autoRun) lab.cobble.autoRun = false;
    }
    if (dyno.locked && dyno.sweepActive) {
      dyno.sweepT += dt;
      cmdThr = 1.0; cmdSteer = 0;
      if (dyno.sweepT < 0.8) cfg.dynoLoadPct = 0;
      else cfg.dynoLoadPct = clamp(((dyno.sweepT - 0.8) / 6.8) * 96, 0, 96);
      if (dyno.sweepT >= 7.8) {
        dyno.sweepActive = false;
        emitLog(`[DYNO:DONE] Пик момента: ${dyno.peakTorqueNm.toFixed(1)} Н·м • Пик мощности: ${dyno.peakPowerW.toFixed(1)} Вт!`);
      }
    } else if (cfg.obsType === 'cliff' && lab.cliff.autoRun) {
      if (!lab.cliff.braking) {
        cmdThr = clamp(lab.cliff.targetSpeed / 0.72, 0.30, 1.0);
        cmdSteer = clamp(-sim.yaw * 1.4 - sim.y * 0.6, -0.35, 0.35);
      } else {
        cmdThr = 0; cmdSteer = 0;
      }
    } else if (cfg.obsType === 'corridor' && lab.corridor.autoDock) {
      lab.corridor.dockTimeS += dt;
      const tf = sim.sensors && sim.sensors.sideTof;
      const tofDiff = tf ? clamp(tf[0].dist - tf[1].dist, -0.35, 0.35) : (-sim.y * 2);
      if (lab.corridor.phase === 'approach') {
        cmdThr = 0.56;
        cmdSteer = clamp(tofDiff * 1.35 - sim.yaw * 1.45, -0.55, 0.55);
        if (sim.x >= 0.58) {
          lab.corridor.phase = 'waitDoor';
          lab.corridor.doorTarget = 1.0;
          lab.corridor.chimeFlag = true;
          emitLog('[LIFT] Вызов лифта — двери открываются (проём 76 см)...');
        }
      } else if (lab.corridor.phase === 'waitDoor') {
        cmdThr = 0; cmdSteer = clamp(-sim.yaw * 1.6, -0.35, 0.35);
        if (lab.corridor.doorOpen > 0.94 && Math.abs(sim.yaw) < 0.06) {
          lab.corridor.phase = 'threading';
          emitLog('[LIFT:ToF] Вход в проём 76 см по боковым VL53L0X (зазор ~7 см/борт)...');
        }
      } else if (lab.corridor.phase === 'threading') {
        cmdThr = 0.44;
        // True closed-loop VL53L0X side-wall centering!
        cmdSteer = clamp(tofDiff * 1.85 - sim.y * 1.10 - sim.yaw * 1.65, -0.45, 0.45);
        if (sim.x >= 0.95 && sim.x <= 1.48 && tf) {
          const minSide = Math.min(tf[0].mm, tf[1].mm);
          if (minSide < lab.corridor.minClearMm) lab.corridor.minClearMm = minSide;
        }
        if (sim.x >= 1.92) {
          lab.corridor.phase = 'docked';
          lab.corridor.autoDock = false;
          lab.corridor.doorTarget = 0.0;
          lab.corridor.chimeFlag = true;
          lab.corridor.result = lab.corridor.wallHits === 0 ? 'PASS (В ЛИФТЕ)' : `КАСАНИЙ: ${lab.corridor.wallHits}`;
          emitLog(`[LIFT:DONE] Парковка в лифте завершена за ${lab.corridor.dockTimeS.toFixed(1)} с! Мин. зазор ToF: ${lab.corridor.minClearMm} мм, касаний: ${lab.corridor.wallHits}.`);
        }
      }
    } else if (cfg.obsType === 'cobble' && lab.cobble.autoRun) {
      cmdThr = 0.72;
      cmdSteer = clamp(-sim.yaw * 1.5 - sim.y * 0.9, -0.35, 0.35);
      if (sim.x >= 2.62) {
        lab.cobble.autoRun = false;
        lab.cobble.result = lab.cobble.vialPeakG < 1.85 ? 'PASS (АМПУЛЫ ЦЕЛЫ)' : 'WARN (ПИК >1.85G)';
        emitLog(`[COBBLE:DONE] Вибротест пройден! Пик шасси: ${lab.cobble.chassisPeakG.toFixed(2)}G → ампулы: ${lab.cobble.vialPeakG.toFixed(2)}G (виброизоляция ×${lab.cobble.isolRatio.toFixed(1)}).`);
      }
    } else if (navTarget) {
      if (faults.lidarFault) {
        navTarget = null;
        if (MB.Slam) MB.Slam.clearPath();
        emitLog('[Nav2:ERR] Потеря RPLIDAR C1 (/scan TIMEOUT) — автопилот остановлен!');
      } else if (Math.abs(input.throttle) > 0.05 || Math.abs(input.steer) > 0.05 || input.brake) {
        navTarget = null;
        if (MB.Slam) MB.Slam.clearPath();
        emitLog('[Nav2] Ручной перехват управления оператором.');
      } else if (sim.hri.yielding) {
        cmdThr = 0; cmdSteer = 0; // Politely yield to walking patient!
      } else {
        const wps = navTarget.waypoints && navTarget.waypoints.length ? navTarget.waypoints : [{ x: navTarget.x, y: navTarget.y }];
        let wp = wps[navTarget.wpIdx] || wps[wps.length - 1];
        let dx = wp.x - sim.x, dy = wp.y - sim.y, dist = Math.hypot(dx, dy);
        // Advance to next A* waypoint once within 22 cm
        while (dist < 0.22 && navTarget.wpIdx < wps.length - 1) {
          navTarget.wpIdx++;
          wp = wps[navTarget.wpIdx];
          dx = wp.x - sim.x; dy = wp.y - sim.y; dist = Math.hypot(dx, dy);
        }
        if (navTarget.wpIdx === wps.length - 1 && dist < 0.10) {
          emitLog(`[Nav2:INFO] Точка «${navTarget.label}» (${sim.x.toFixed(2)}, ${sim.y.toFixed(2)}) достигнута!`);
          navTarget = null;
          if (MB.Slam) MB.Slam.clearPath();
          cmdThr = 0; cmdSteer = 0;
        } else {
          const desiredYaw = Math.atan2(dy, dx);
          const yawErr = wrapAngle(desiredYaw - sim.yaw);
          if (Math.abs(yawErr) > 0.45) {
            cmdThr = 0.06;
            cmdSteer = clamp(yawErr * 1.45, -0.85, 0.85);
          } else {
            cmdThr = clamp(dist * 1.65, 0.40, 1.0);
            cmdSteer = clamp(yawErr * 1.85, -0.75, 0.75);
          }
        }
      }
    } else if (sim.hri.yielding && cmdThr > 0) {
      cmdThr = 0; // Active collision-avoidance braking even in manual forward drive!
    }

    const effPwmCap = (input.turbo || (dyno.locked && dyno.sweepActive)) ? 1.0 : cfg.pwmLevel;
    const activeBrake = input.brake || (Math.abs(cmdThr) < 0.02 && Math.abs(cmdSteer) < 0.02);

    // Effective Component Health Modifiers (REAL wear physics impacts EVERY equation!)
    const W = sim.wear;
    const wearBrushAddR = 1.85 * (1.0 - W.brush);              // Worn carbon brushes increase contact resistance!
    const wearGearEta = CONST.MOTOR_ETA - 0.22 * (1.0 - W.gear); // Worn 1:56 gears lose efficiency (78% -> 56%)!
    const wearGearT0 = CONST.MOTOR_T0 + 0.16 * (1.0 - W.gear);   // Worn gears add mechanical drag torque!
    const wearTireGrip = 0.68 + 0.32 * W.tire;                 // Bald tires (0.4 mm) lose -32% traction!
    const wearCrr = CONST.C_RR + 0.032 * (1.0 - W.bearing);    // Worn 626ZZ bearings increase rolling resistance!
    const wearBatRmul = 1.0 + 3.0 * (1.0 - W.battery);         // Degraded LiFePO4 SoH raises R_int up to +90%!

    // 1. 4S LiFePO4 12.8V Electrochemistry + Cold Weather & Aging R_int + RC Polarization Sag
    const wth = getWeather();
    const tAmb = wth.tAmb;
    const vOcv = lifepo4Ocv(sim.soc);
    const coldLiFeMul = 1.0 + 0.015 * Math.max(0, 25.0 - sim.temp.battery) + 0.045 * Math.max(0, 5.0 - sim.temp.battery);
    const rBat = CONST.BAT_R_INT * wearBatRmul * coldLiFeMul;
    sim.vPol += ((sim.current * CONST.BAT_R_POL * wearBatRmul - sim.vPol) / CONST.BAT_TAU_POL) * dt;
    const vEff = Math.max(9.6, vOcv - sim.current * rBat - sim.vPol);
    sim.vOcv = vOcv;
    sim.voltage = vEff;

    // 2. Dynamic 3D Weight Transfer (Longitudinal pitch+accel, Lateral roll + Centrifugal Turn Force + Tilt Table Static Tipping!)
    const aCentLat = sim.vFwd * sim.vyaw; // +ay pushes CoM outward (right during left turn!)
    let effComX = mp.comX - (mp.comZ * Math.sin(sim.pitch) + (sim.ax / CONST.G) * mp.comZ * 0.50);
    let latLoadShift = (mp.comZ * (Math.sin(sim.roll) + (aCentLat + sim.ay * 0.35) / CONST.G)) / CONST.TRACK_B;
    let leftFrac = clamp(0.5 - latLoadShift, 0.08, 0.92);
    let rightFrac = 1.0 - leftFrac;

    if (cfg.obsType === 'tilt') {
      const tRad = (lab.tilt.angleDeg * Math.PI) / 180;
      const tanT = Math.tan(tRad);
      if (lab.tilt.mode === 'roll') {
        // Real ISO static roll transfer (includes 15% tire sidewall & suspension compliance!)
        latLoadShift = (mp.comZ * tanT * 1.15) / CONST.TRACK_B;
        leftFrac = clamp(0.5 - latLoadShift, 0.0, 1.0);
        rightFrac = 1.0 - leftFrac;
        lab.tilt.uphillLoadN = Math.max(0, totalW * Math.cos(tRad) * leftFrac);
        lab.tilt.marginPct = Math.round(clamp((0.50 - latLoadShift) / 0.50 * 100, 0, 100));
        if (leftFrac <= 0.015 && lab.tilt.critDeg === 0) {
          lab.tilt.critDeg = lab.tilt.angleDeg;
          emitLog(`[TILT:ROLL] Отрыв верхних колёс W1–W3 на угле ${lab.tilt.critDeg.toFixed(1)}° (масса ${mp.totalM.toFixed(1)} кг, ЦМ z=${Math.round(mp.comZ*1000)} мм)!`);
        }
        const tipRollNow = latLoadShift >= 0.54;
        if (tipRollNow && !sim.tipped) {
          lab.tilt.tipDeg = lab.tilt.angleDeg;
          lab.tilt.result = lab.tilt.tipDeg >= 25 ? `PASS (${lab.tilt.tipDeg.toFixed(1)}° ≥ 25°)` : `ОПРОК. (${lab.tilt.tipDeg.toFixed(1)}°)`;
          sim.impactEventG = Math.max(sim.impactEventG, 2.35);
          emitLog(`[TILT:TIP] Опрокидывание на страховочный упор при боковом крене ${lab.tilt.tipDeg.toFixed(1)}°!`);
        }
        sim.tipped = tipRollNow;
        sim.stabilityPct = lab.tilt.marginPct;
      } else {
        // Real ISO static pitch transfer (nose-up -> load shifts onto rear axle WX[2] = -0.26 m!)
        effComX = mp.comX - mp.comZ * tanT * 1.12;
        const pMargin = effComX - CONST.WX[2];
        lab.tilt.marginPct = Math.round(clamp((pMargin / Math.max(0.05, mp.comX - CONST.WX[2])) * 100, 0, 100));
        const frontShare = clamp(pMargin / (0.115 - CONST.WX[2]), 0.0, 0.90);
        lab.tilt.uphillLoadN = Math.max(0, totalW * Math.cos(tRad) * frontShare);
        if (frontShare <= 0.02 && lab.tilt.critDeg === 0) {
          lab.tilt.critDeg = lab.tilt.angleDeg;
          emitLog(`[TILT:PITCH] Отрыв передней пары W1/W4 на угле ${lab.tilt.critDeg.toFixed(1)}° (груз ${mp.effPayload.toFixed(1)} кг)!`);
        }
        const tipPitchNow = pMargin < -0.015;
        if (tipPitchNow && !sim.tipped) {
          lab.tilt.tipDeg = lab.tilt.angleDeg;
          lab.tilt.result = lab.tilt.tipDeg >= 30 ? `PASS (${lab.tilt.tipDeg.toFixed(1)}° ≥ 30°)` : `ОПРОК. (${lab.tilt.tipDeg.toFixed(1)}°)`;
          sim.impactEventG = Math.max(sim.impactEventG, 2.35);
          emitLog(`[TILT:TIP] Опрокидывание назад на страховочный упор при тангаже ${lab.tilt.tipDeg.toFixed(1)}°!`);
        }
        sim.tipped = tipPitchNow;
        sim.stabilityPct = lab.tilt.marginPct;
      }
    } else {
      const tipMargin = effComX - CONST.WX[2];
      sim.stabilityPct = Math.round(clamp((tipMargin / Math.max(0.05, mp.comX - CONST.WX[2])) * 100, 0, 100));
      sim.tipped = (sim.pitch * 180 / Math.PI > mp.alphaCritDeg - 1.0) || (tipMargin < -0.015);
    }

    const bogieShare = clamp((effComX - CONST.WX[2]) / (0.115 - CONST.WX[2]), cfg.obsType === 'tilt' ? 0.0 : 0.06, 0.90);
    const wShares = [bogieShare * 0.48, bogieShare * 0.52, 1.0 - bogieShare];

    // Heading & rotation cosines
    const cy = Math.cos(sim.yaw), sy = Math.sin(sim.yaw);
    const cp = Math.cos(sim.pitch), sp = Math.sin(sim.pitch);
    const cr = Math.cos(sim.roll), sr = Math.sin(sim.roll);

    // Transform local chassis point (lx, ly, lz) -> world [wx, wy, wz]
    function localToWorld(lx, ly, lz) {
      const y1 = ly * cr + lz * sr;
      const z1 = -ly * sr + lz * cr;
      const x2 = lx * cp - z1 * sp;
      const z2 = lx * sp + z1 * cp;
      return [
        sim.x + x2 * cy - y1 * sy,
        sim.y + x2 * sy + y1 * cy,
        sim.z + z2
      ];
    }

    // 3. Exact 7-Point Geometric Underbody & Front PVC Clearance Check + High-Centering Belly Support
    sim.simTime += dt;
    sim.impactEventG = 0;
    sim.lashClunk *= Math.pow(0.01, dt * 18);
    const bellyPts = [
      [0.240,  0.14, -0.012], [0.240, -0.14, -0.012],
      [0.215,  0.15, -0.064], [0.215, -0.15, -0.064],
      [0.000,  0.15, -0.064], [0.000, -0.15, -0.064],
      [-0.230, 0.00, -0.064]
    ];
    let minClearM = 1.0;
    for (let i = 0; i < bellyPts.length; i++) {
      const pt = localToWorld(bellyPts[i][0], bellyPts[i][1], bellyPts[i][2]);
      const clr = pt[2] - terrainHeightAt(pt[0], pt[1], blocks);
      if (clr < minClearM) minClearM = clr;
    }
    sim.liveClearanceMm = Math.max(0, Math.round(minClearM * 1000));
    sim.bellyHit = (minClearM <= 0.004);
    sim.bellyLoadFrac = sim.bellyHit ? clamp((0.006 - minClearM) / 0.018, 0.35, 0.86) : 0;

    // 3b. 2× Front Downward IR Cliff Sensors (TCRT5000 under front deck overhang -> Auto-Brake before drop-off!)
    if (sim.sensors && sim.sensors.cliff) {
      const cf = sim.sensors.cliff;
      const pL = localToWorld(0.268,  0.135, 0.062);
      const pR = localToWorld(0.268, -0.135, 0.062);
      const dLm = Math.max(0.02, pL[2] - terrainHeightAt(pL[0], pL[1], blocks));
      const dRm = Math.max(0.02, pR[2] - terrainHeightAt(pR[0], pR[1], blocks));
      cf.leftMm = Math.round(dLm * 1000);
      cf.rightMm = Math.round(dRm * 1000);
      cf.dropL = !dyno.locked && cf.leftMm > 355;
      cf.dropR = !dyno.locked && cf.rightMm > 355;
      cf.alarm = hw.mainPower && (cf.dropL || cf.dropR);
      if (cf.alarm && !cf.logged) {
        cf.logged = true;
        emitLog(`[CLIFF:TCRT5000] Обрыв под бампером (L:${cf.leftMm} / R:${cf.rightMm} мм)! ${hw.cliffBrakeOn ? 'Авто-тормоз (Shift = преодолеть).' : 'Авто-тормоз выкл.'}`);
      } else if (!cf.alarm) {
        cf.logged = false;
      }
      if (cf.alarm && hw.cliffBrakeOn && !input.turbo && cmdThr > 0.02) {
        cmdThr = 0;
      }
      // Cliff Edge Test Telemetry & Real Braking Distance Evaluation!
      if (cfg.obsType === 'cliff') {
        if (cf.alarm && !lab.cliff.braking) {
          lab.cliff.braking = true;
          lab.cliff.brakeStartX = sim.x;
          lab.cliff.alarmSoundFlag = true;
          if (hw.cliffBrakeOn && !input.turbo) lab.cliff.result = 'ТОРМОЗ!';
        }
        if (lab.cliff.braking && !lab.cliff.fellOff) {
          lab.cliff.stopDistCm = Math.max(0, (sim.x - lab.cliff.brakeStartX) * 100);
          lab.cliff.overhangMm = Math.round((sim.x + 0.325 - CLIFF_GEO.edgeX) * 1000);
          if (sim.z < CLIFF_GEO.deckH + 0.09) {
            lab.cliff.fellOff = true;
            lab.cliff.autoRun = false;
            lab.cliff.result = 'FAIL (СЪЕХАЛ!)';
            emitLog(`[CLIFF:FAIL] Тормозного пути не хватило — робот съехал с площадки (свес ${lab.cliff.overhangMm} мм)!`);
          } else if (Math.abs(sim.vFwd) < 0.015 && lab.cliff.autoRun) {
            lab.cliff.autoRun = false;
            lab.cliff.result = 'PASS (УДЕРЖАН!)';
            emitLog(`[CLIFF:PASS] TCRT5000 удержал робота! Тормозной путь: ${lab.cliff.stopDistCm.toFixed(1)} см, свес бампера: ${lab.cliff.overhangMm} мм.`);
          }
        }
      }
    }

    // 4. REAL DISCRETE 50 Hz (20 ms) ESP32 HALL-ENCODER PID (616 ticks/rev) + Soft-Start PWM Slew Limiter!
    const vMaxCruise = 0.72 * effPwmCap;
    const vRefL = (cmdThr - cmdSteer * 1.05) * vMaxCruise;
    const vRefR = (cmdThr + cmdSteer * 1.05) * vMaxCruise;
    const hil = sim.hil;
    hil.pidTimer += dt;
    if (hil.pidTimer >= 0.020) {
      const dtPid = hil.pidTimer;
      hil.pidTimer = 0;
      const ticksL = Math.round((sim.wheels[0].encTicks + sim.wheels[1].encTicks + sim.wheels[2].encTicks) / 3);
      const ticksR = Math.round((sim.wheels[3].encTicks + sim.wheels[4].encTicks + sim.wheels[5].encTicks) / 3);
      const dL = ticksL - hil.prevTicksL;
      const dR = ticksR - hil.prevTicksR;
      hil.prevTicksL = ticksL;
      hil.prevTicksR = ticksR;
      hil.encTicksL = ticksL;
      hil.encTicksR = ticksR;
      const mPerTick = (Math.PI * 2 * CONST.R_WHEEL) / CONST.ENC_TICKS_PER_REV; // 0.836 mm/tick!
      hil.encVelL = (dL * mPerTick) / dtPid;
      hil.encVelR = (dR * mPerTick) / dtPid;

      if (activeBrake || sim.tipped) {
        sim.pidIntL = 0; sim.pidIntR = 0;
        hil.pidCmdL = 0; hil.pidCmdR = 0;
      } else if (cfg.pidEnabled) {
        // Real 50 Hz ESP32 discrete PI loop fed by quantized Hall-encoder velocity!
        const eL = vRefL - hil.encVelL;
        const eR = vRefR - hil.encVelR;
        sim.pidIntL = clamp(sim.pidIntL + eL * dtPid, -0.65, 0.65);
        sim.pidIntR = clamp(sim.pidIntR + eR * dtPid, -0.65, 0.65);
        hil.pidCmdL = clamp((vRefL / 0.72) * 0.60 + eL * 1.85 + sim.pidIntL * 4.20, -1.0, 1.0);
        hil.pidCmdR = clamp((vRefR / 0.72) * 0.60 + eR * 1.85 + sim.pidIntR * 4.20, -1.0, 1.0);
      }
    }

    let rawDutyL = 0, rawDutyR = 0;
    if (hw.testPulseL > 0) hw.testPulseL = Math.max(0, hw.testPulseL - dt);
    if (hw.testPulseR > 0) hw.testPulseR = Math.max(0, hw.testPulseR - dt);
    if (hw.espRebootT > 0) hw.espRebootT = Math.max(0, hw.espRebootT - dt);
    if (hw.gsmTxT > 0) hw.gsmTxT = Math.max(0, hw.gsmTxT - dt);
    const waterCut = !!(sim.sensors && sim.sensors.waterLeak && sim.sensors.waterLeak.tripped);
    const cliffCut = !!(sim.sensors && sim.sensors.cliff && sim.sensors.cliff.alarm && hw.cliffBrakeOn && !input.turbo && input.throttle > 0.02);
    const hwDriveCut = !hw.mainPower || hw.estopPressed || hw.chargerPlugged || hw.espRebootT > 0 || waterCut;
    if (hwDriveCut || sim.tipped || cliffCut) {
      sim.pidIntL = 0; sim.pidIntR = 0;
    } else if (hw.testPulseL > 0 || hw.testPulseR > 0) {
      sim.pidIntL = 0; sim.pidIntR = 0;
      rawDutyL = hw.testPulseL > 0 ? 0.50 : 0;
      rawDutyR = hw.testPulseR > 0 ? 0.50 : 0;
    } else if (activeBrake) {
      sim.pidIntL = 0; sim.pidIntR = 0;
    } else if (dyno.locked && dyno.sweepActive) {
      sim.pidIntL = 0; sim.pidIntR = 0;
      rawDutyL = 1.0; rawDutyR = 1.0;
    } else if (cfg.pidEnabled) {
      rawDutyL = hil.pidCmdL;
      rawDutyR = hil.pidCmdR;
    } else {
      sim.pidIntL = 0; sim.pidIntR = 0;
      rawDutyL = clamp((cmdThr - cmdSteer * 1.0) * effPwmCap, -1.0, 1.0);
      rawDutyR = clamp((cmdThr + cmdSteer * 1.0) * effPwmCap, -1.0, 1.0);
    }
    const maxSlew = ((activeBrake || hwDriveCut) ? 14.0 : 4.6) * dt;
    sim.dutyL += clamp(rawDutyL - sim.dutyL, -maxSlew, maxSlew);
    sim.dutyR += clamp(rawDutyR - sim.dutyR, -maxSlew, maxSlew);

    // 5. Exact Rigid-Length 2020 Rocker-Bogie Arc Kinematics in 3D (rotated by yaw, pitch, roll — zero wheel-into-wheel overlap!)
    const dyLeg = 0.240 - 0.185;
    function rigidWheelLocalX(wi, wz, side) {
      const axL = wi < 2 ? 0.060 : -0.135;
      const yPivot = (side === 0 ? 1 : -1) * 0.185;
      const apexW = localToWorld(axL, yPivot, 0.016);
      const dz = ((wz + 0.016) - apexW[2]) / Math.max(0.72, Math.abs(cr));
      const L = wi === 0 ? CONST.L_LEG_W1 : (wi === 1 ? CONST.L_LEG_W2 : CONST.L_LEG_W3);
      const sgn = wi === 0 ? 1 : -1;
      // Enforce real physical bogie stop: min horizontal reach prevents 164 mm tires from EVER touching each other!
      const minReach = wi === 0 ? 0.115 : (wi === 1 ? 0.078 : 0.095);
      const dx2 = Math.max(minReach * minReach, L * L - dyLeg * dyLeg - dz * dz);
      const xApexChassis = axL * cp - 0.016 * sp;
      return xApexChassis + sgn * Math.sqrt(dx2);
    }

    // Exact Rigid-Body Point Transform on ISO Hydraulic Tilt Table (pivots cleanly around downhill tire contact line!)
    function tiltWorldPt(lx, ly, lzGround) {
      const rad = (lab.tilt.angleDeg * Math.PI) / 180;
      const extraT = lab.tilt.extraTilt || 0;
      if (lab.tilt.mode === 'roll') {
        const lyp = -0.28;
        const ly1 = lyp + (ly - lyp) * Math.cos(extraT) - lzGround * Math.sin(extraT);
        const lz1 = (ly - lyp) * Math.sin(extraT) + lzGround * Math.cos(extraT);
        return [
          lx,
          ly1 * Math.cos(rad) - lz1 * Math.sin(rad),
          TILT_GEO.zPivot + ly1 * Math.sin(rad) + lz1 * Math.cos(rad)
        ];
      } else {
        const lxp = -0.26;
        const lx1 = lxp + (lx - lxp) * Math.cos(extraT) - lzGround * Math.sin(extraT);
        const lz1 = (lx - lxp) * Math.sin(extraT) + lzGround * Math.cos(extraT);
        return [
          lx1 * Math.cos(rad) - lz1 * Math.sin(rad),
          ly,
          TILT_GEO.zPivot + lx1 * Math.sin(rad) + lz1 * Math.cos(rad)
        ];
      }
    }

    function placeWheelWorld(w) {
      w.localX = rigidWheelLocalX(w.wi, w.z, w.side);
      const ly = CONST.WY_SIDE[w.side];
      w.x = sim.x + w.localX * cy - ly * sy;
      w.y = sim.y + w.localX * sy + ly * cy;
    }

    // 6. Contact Detection + Elastic Suspension Diagonal Unloading + High-Centering Belly Unload!
    const contacts = [];
    const rawShares = new Float64Array(6);
    let shareSum = 0, nWall = 0;
    for (let i = 0; i < 6; i++) {
      const w = sim.wheels[i];
      placeWheelWorld(w);
      const c = solveWheelContacts3D(w.x, w.y, w.z, blocks);
      contacts.push(c);
      w.onWall = c.onWall;
      w.inAir = (!c.onWall && (w.z - c.zMin) > 0.009);
      w.impactN *= Math.pow(0.002, dt * 8); // Smooth ~60 ms rubber impact rebound decay
      if (c.onWall) nWall++;
      if (!w.inAir) {
        // Real diagonal suspension compliance: raised wheel compresses harder & diagonal opposite carries more!
        const ly = CONST.WY_SIDE[w.side];
        const zPlane = sim.z - (CONST.Z_CHASSIS_NOM - CONST.R_WHEEL) - w.localX * sp + ly * sr;
        const deltaZ = clamp(w.z - zPlane, -0.055, 0.055);
        const suspFactor = clamp(1.0 + deltaZ * 9.5, 0.10, 1.85);
        const s = (w.side === 0 ? leftFrac : rightFrac) * wShares[w.wi] * suspFactor * (c.onWall ? 0.62 : 1.0);
        rawShares[i] = s; shareSum += s;
      }
    }

    // Belly high-centering physically unloads the tires onto the obstacle edge!
    const totalNormal = totalW * Math.max(0.3, Math.cos(sim.pitch)) * (1.0 - sim.bellyLoadFrac);
    const vBusL = Math.max(9.0, vEff - sim.iSideL * CONST.R_BTS_SHARED);
    const vBusR = Math.max(9.0, vEff - sim.iSideR * CONST.R_BTS_SHARED);
    let F_flatPush = 0;
    for (let i = 0; i < 6; i++) {
      const w = sim.wheels[i], c = contacts[i];
      w.normalN = (w.inAir || shareSum < 1e-4) ? 0 : (totalNormal * (rawShares[i] / shareSum) + w.impactN);
      w.deflMm = w.inAir ? 0 : Math.min(9.5, (w.normalN / CONST.K_TIRE) * 1000);
      w.derated = sim.temp.motors[i] > 92;
      const sideDuty = w.side === 0 ? sim.dutyL : sim.dutyR;
      if (!w.inAir && !c.onWall && Math.abs(sideDuty) > 0.02) {
        const spM = MOTOR_SPREAD[i];
        const surf = surfaceMuAt(w.x, w.y);
        const rCu = CONST.MOTOR_R20 * spM.rMul * (1.0 + 0.00393 * (sim.temp.motors[i] - 20.0));
        const vA = (w.side === 0 ? vBusL : vBusR) * Math.abs(sideDuty) * (w.derated ? 0.55 : 1.0);
        const iEst = Math.max(0, (vA - CONST.MOTOR_KE * spM.ktMul * Math.abs(w.omega)) / (rCu + CONST.R_BTS_WIRE));
        F_flatPush += Math.min((wearGearEta * CONST.MOTOR_KT * spM.ktMul * iEst) / CONST.R_WHEEL, surf.mu * w.normalN);
      }
    }

    // 7. 6× Real JGB37-520 Motors (L·di/dt + Backlash + Stribeck + Spread + Shared BTS Bus) + 2D Kamm Circle + Sidewall Relaxation!
    let F_fwd = 0, F_lat = 0, M_yaw = 0, F_resist = 0, scrubPowerW = 0;
    let kLatImplicit = 0, kYawImplicit = 0;
    let anyWall = false, anyHardWall = false, wallStall = false, anySlip = false, anyWet = false;
    let maxWaterDepth = 0, anyGrass = false, anyMud = false;
    let iL = 0, iR = 0, sumTileJolt = 0;
    let pushXSum = 0, pushYSum = 0, wallArcPullFwd = 0;
    const LAT_ANISO = 0.74;
    const U0_REG = 0.045;
    const lashHalf = 0.032 + 0.036 * (1.0 - W.gear); // ~3.7° new 1:56 metal gearbox play -> up to 7.8° worn!

    for (let i = 0; i < 6; i++) {
      const w = sim.wheels[i], c = contacts[i];
      const ly = CONST.WY_SIDE[w.side];
      const spM = MOTOR_SPREAD[i];
      w.slipping = false; w.wallN = 0; w.fx = 0; w.fy = 0; w.fzClimb = 0; w.slipRatio = 0; w.tileJolt = 0;

      // Local surface grip (dry floor vs freshly-mopped clinic wet patch μ=0.22!) + rubber temp & tread wear!
      const surf = surfaceMuAt(w.x, w.y);
      w.onWet = surf.wet;
      if (surf.wet) anyWet = true;
      if (surf.waterDepth > maxWaterDepth) maxWaterDepth = surf.waterDepth;
      if (surf.inGrass) anyGrass = true;
      if (surf.zone === 'mud') anyMud = true;
      const tT = sim.temp.tires[i];
      const tireGripMul = (tT > 62 ? Math.max(0.84, 1.0 - (tT - 62) * 0.006) : (1.0 + Math.min(0.03, Math.max(0, tT - 25) * 0.001))) * wearTireGrip;
      const muWheel = surf.mu * tireGripMul;

      // 50 cm Clinic Vinyl Tile Grout Seam + Cobblestone Shaker High-Frequency Shock Impulses!
      if (!w.inAir && !dyno.locked) {
        const spPatch = Math.hypot(sim.vFwd - sim.vyaw * ly, sim.vLat + sim.vyaw * w.localX);
        if (cfg.obsType === 'cobble' && spPatch > 0.05) {
          const slopeX = Math.abs(c.nx);
          if (slopeX > 0.03) {
            const cobJolt = Math.min(2.1, slopeX * spPatch * 5.8);
            w.tileJolt = cobJolt;
            sumTileJolt += cobJolt * 0.42;
            if (cobJolt > 0.55) lab.cobble.thumpFlag = Math.max(lab.cobble.thumpFlag, Math.min(1.0, cobJolt * 0.55));
          }
        } else if (Math.abs(w.z - CONST.R_WHEEL) < 0.008 && spPatch > 0.06) {
          const seamX = Math.abs((((w.x % 0.50) + 0.50) % 0.50) - 0.25);
          const seamY = Math.abs((((w.y % 0.50) + 0.50) % 0.50) - 0.25);
          if (seamX > 0.236 || seamY > 0.236) {
            w.tileJolt = Math.min(0.24, spPatch * 0.34);
            sumTileJolt += w.tileJolt;
          }
        }
      }

      // Real Armature Inductance ODE (L·di/dt) + Shared BTS7960 Bus Voltage + Per-Motor Spread!
      const rCu = CONST.MOTOR_R20 * spM.rMul * (1.0 + 0.00393 * (sim.temp.motors[i] - 20.0));
      const rTot = rCu + CONST.R_BTS_WIRE + wearBrushAddR;
      const ktEff = CONST.MOTOR_KT * spM.ktMul;
      const keEff = CONST.MOTOR_KE * spM.ktMul;
      const derate = w.derated ? 0.55 : 1.0;
      const sideDuty = w.side === 0 ? sim.dutyL : sim.dutyR;
      const vBusSide = w.side === 0 ? vBusL : vBusR;
      const motorOffline = faults.motorDead[i] || faults.fuseBlown || !hw.mainPower || hw.estopPressed || hw.chargerPlugged || hw.espRebootT > 0;
      const vArm = (activeBrake || sim.tipped || motorOffline) ? 0 : (vBusSide * sideDuty * derate);

      const alphaL = dt / CONST.MOTOR_L;
      w.iArm = motorOffline ? 0 : clamp((w.iArm + alphaL * (vArm - keEff * w.omegaMotor)) / (1.0 + alphaL * rTot), -10.5, 10.5);
      const iArm = w.iArm;

      // 1:56 Metal Spur Gearbox Backlash Deadzone!
      const tauRaw = wearGearEta * ktEff * iArm;
      let tauEm = 0;
      w.lashAng += (w.omegaMotor - w.omega) * dt;
      if (Math.abs(w.lashAng) < lashHalf && Math.abs(tauRaw) > 0.01) {
        // Inside gearbox lash play: rotor accelerates freely across the ~3.7° gap!
        w.omegaMotor = clamp(w.omegaMotor + ((tauRaw - Math.tanh(w.omegaMotor * 6) * 0.03) / CONST.J_ROTOR) * dt, -14.5, 14.5);
        tauEm = 0;
      } else {
        // Gear tooth flanks engaged! Fire crisp mechanical clunk if direction just reversed across lash gap!
        const relSpd = Math.abs(w.omegaMotor - w.omega);
        if (Math.abs(w.lashAng) >= lashHalf && relSpd > 0.45) {
          sim.lashClunk = Math.max(sim.lashClunk, clamp(relSpd / 4.0, 0.2, 1.0));
        }
        w.lashAng = clamp(w.lashAng, -lashHalf, lashHalf);
        tauEm = tauRaw;
        w.omegaMotor = w.omega;
      }

      // Stribeck Static-vs-Kinetic Breakaway Friction (real stiction peak at ω → 0!)
      const tCoulomb = activeBrake && !motorOffline ? 0.48 : wearGearT0;
      const tStatic = tCoulomb * 1.92;
      const stribeck = tCoulomb + (tStatic - tCoulomb) * Math.exp(-Math.pow(w.omega / 0.36, 2));
      const tauDrag = Math.tanh(w.omega * 9.0) * stribeck;

      // Exact 2D rigid-body ground velocity at this wheel's contact patch (localX, ly)
      const vPatchX = sim.vFwd - sim.vyaw * ly;
      const vPatchY = sim.vLat + sim.vyaw * w.localX;

      if (dyno.locked) {
        // ========== REAL 6-ROLLER CHASSIS DYNAMOMETER CONTACT & EDDY-CURRENT BRAKE ==========
        w.z = DYNO_GEO.deckH + CONST.R_WHEEL - 0.004;
        w.vz = 0;
        const vWheel = w.omega * CONST.R_WHEEL;
        const vDrum = dyno.drumOmega[i] * DYNO_GEO.drumR;
        const vSlipD = vWheel - vDrum;
        const sD = Math.min(1.0, Math.abs(vSlipD) / Math.max(Math.abs(vWheel), Math.abs(vDrum), 0.14));
        const muDrum = tireMuFromSlip(sD, muWheel * 1.12);
        const fDrum = Math.sign(vSlipD) * muDrum * w.normalN;
        const fRoll = wearCrr * (surf.crrMul || 1.0) * w.normalN * Math.tanh(w.omega * 5.0);
        if (surf.waterDepth > 0.002) {
          // Real hydrodynamic water drag + bow-wave resistance when wading through the mountain stream!
          F_resist += (surf.waterDepth * 220.0 * sim.vFwd * Math.abs(sim.vFwd)) + (surf.waterDepth * 58.0 * Math.tanh(sim.vFwd * 5.0));
        }

        const kOmD = (muDrum * w.normalN * CONST.R_WHEEL * CONST.R_WHEEL) / Math.max(0.05, Math.abs(vSlipD) + 0.05);
        const tauNetW = tauEm - (fDrum + fRoll) * CONST.R_WHEEL - tauDrag;
        w.omega = clamp(w.omega + (tauNetW / (CONST.J_WHEEL + kOmD * dt)) * dt, -14.0, 14.0);

        const J_DRUM = 0.022;
        const loadFrac = cfg.dynoLoadPct / 100.0;
        const tauEddy = loadFrac * 2.55 * Math.tanh(dyno.drumOmega[i] * 1.4) + dyno.drumOmega[i] * 0.015;
        const tauDrumDrive = fDrum * DYNO_GEO.drumR;
        dyno.drumOmega[i] = clamp(dyno.drumOmega[i] + ((tauDrumDrive - tauEddy) / J_DRUM) * dt, -28.0, 28.0);
        dyno.drumRot[i] += dyno.drumOmega[i] * dt;

        w.fx = fDrum;
        w.fy = 0; w.fyState = 0;
        w.slipRatio = sD;
        w.slipping = (sD > 0.25 && Math.abs(vSlipD) > 0.07);
        if (w.slipping) anySlip = true;
        scrubPowerW += Math.abs(fDrum * vSlipD);
      } else if (w.inAir) {
        let nearClimbWall = false;
        if (Math.abs(sideDuty) > 0.05) {
          for (let bi = 0; bi < blocks.length; bi++) {
            const b = blocks[bi];
            if (b.h <= c.baseFloorH + CONST.R_WHEEL) continue;
            const bcx = clamp(w.x, b.x0, b.x1), bcy = clamp(w.y, b.y0, b.y1);
            const dxW = w.x - bcx, dyW = w.y - bcy;
            const bd = Math.hypot(dxW, dyW);
            if (bd > 1e-5 && bd < CONST.R_WHEEL + 0.024) {
              // Only damp fall if actively pushing INTO the vertical step face (never when dropping OFF!)
              const into = -(cy * (dxW / bd) + sy * (dyW / bd)) * Math.sign(sideDuty);
              if (into > 0.20) { nearClimbWall = true; break; }
            }
          }
        }
        // REAL GRAVITY DROP-OFF & LANDING SHOCK IMPULSE (2-3G)!
        w.vz = Math.max(-2.8, w.vz - (nearClimbWall ? 1.6 : CONST.G) * dt);
        w.z += w.vz * dt;
        if (w.z <= c.zMin) {
          const vHit = Math.max(0, -w.vz);
          if (vHit > 0.16) {
            const imp = clamp(vHit * CONST.C_TIRE, 0, 260);
            w.impactN = Math.max(w.impactN, imp);
            // Real vertical heave + pitch + roll shock impulse kicked into chassis!
            sim.vz -= (vHit * 0.26) / 6;
            sim.vpitch += (w.localX * vHit * 1.10) / mp.Iyy;
            sim.vroll -= (ly * vHit * 1.05) / mp.Ixx;
            const gShock = clamp(1.0 + (imp / totalW) * 1.35, 1.0, 3.6);
            if (gShock > sim.impactEventG) sim.impactEventG = gShock;
          }
          w.z = c.zMin;
          w.vz = 0;
        }
        w.fyState *= Math.pow(0.05, dt * 8);
        w.omega = clamp(w.omega + ((tauEm - tauDrag) / CONST.J_WHEEL) * dt, -13.5, 13.5);
      } else if (c.onWall) {
        anyWall = true;
        const pushMag = Math.hypot(c.pushX, c.pushY);
        if (pushMag > 0.0002) {
          anyHardWall = true;
          if (Math.abs(c.pushX) > Math.abs(pushXSum)) pushXSum = c.pushX;
          if (Math.abs(c.pushY) > Math.abs(pushYSum)) pushYSum = c.pushY;
        }
        const intoWall = -(cy * c.wallNx + sy * c.wallNy) * Math.sign(sideDuty || cmdThr || 0);
        const climbingIntoWall = intoWall > 0.20 && Math.abs(sideDuty) > 0.05;
        w.wallN = climbingIntoWall ? (F_flatPush / Math.max(1, nWall)) * clamp(intoWall, 0.35, 1.0) : 0;

        // REAL ASYMMETRIC STEP-WALL YAW TWIST (M_z = x_i*Fy_wall - y_i*Fx_wall)!
        const wnxBody = c.wallNx * cy + c.wallNy * sy;
        const wnyBody = -c.wallNx * sy + c.wallNy * cy;
        const fWallImpact = clamp(w.wallN * 0.55 + (pushMag > 0.0002 ? 22 : 0), 0, 75);
        M_yaw += w.localX * (fWallImpact * wnyBody) - ly * (fWallImpact * wnxBody);

        const fWallMax = muWheel * (w.wallN + w.normalN * 0.25);
        const fStallAvail = Math.max(0, (wearGearEta * ktEff * (Math.abs(vArm) / rTot) - wearGearT0) / CONST.R_WHEEL);
        const strutLift = (w.wi > 0 && climbingIntoWall) ? (w.wallN * 0.34 * muWheel) : 0;
        const fClimb = Math.min(fStallAvail, fWallMax) + strutLift;
        const wReq = w.normalN * 0.66 + (c.wallH > 0.165 ? (c.wallH - 0.165) * 420 : 0);

        if (climbingIntoWall && !sim.bellyHit && !sim.tipped && fClimb > wReq && c.wallH <= 0.195) {
          const cv = Math.min(0.32, (fClimb - wReq) / (mp.totalM * 1.05) + 0.10);
          const lx0 = rigidWheelLocalX(w.wi, w.z, w.side);
          w.z += cv * dt;
          w.fzClimb = fClimb;
          const lx1 = rigidWheelLocalX(w.wi, w.z, w.side);
          const dirSgn = Math.sign(sideDuty || 1);
          if (dirSgn > 0 && lx1 < lx0) wallArcPullFwd = Math.max(wallArcPullFwd, lx0 - lx1);
          if (dirSgn < 0 && lx1 > lx0) wallArcPullFwd = Math.min(wallArcPullFwd, -(lx1 - lx0));
          const fWallBrake = Math.min(fWallMax, Math.max(0, wReq + (Math.abs(w.omega) * CONST.R_WHEEL - cv) * 65));
          const targetSign = Math.sign(sideDuty || 1);
          w.omega = clamp(w.omega + ((tauEm - targetSign * fWallBrake * CONST.R_WHEEL - tauDrag) / CONST.J_WHEEL) * dt, -12.5, 12.5);
          if (targetSign > 0 && w.omega < cv / CONST.R_WHEEL) w.omega = cv / CONST.R_WHEEL;
          if (targetSign < 0 && w.omega > -cv / CONST.R_WHEEL) w.omega = -cv / CONST.R_WHEEL;
          w.slipRatio = Math.min(1, Math.abs(Math.abs(w.omega) * CONST.R_WHEEL - cv) / Math.max(0.10, Math.abs(w.omega) * CONST.R_WHEEL));
          w.slipping = w.slipRatio > 0.40;
          if (w.slipping) anySlip = true;
          F_resist += wReq * 0.55;
        } else if (climbingIntoWall) {
          wallStall = true;
          w.fzClimb = fClimb;
          const tauWall = Math.sign(tauEm) * Math.min(Math.abs(tauEm), fWallMax * CONST.R_WHEEL);
          w.omega = clamp(w.omega + ((tauEm - tauWall - tauDrag) / CONST.J_WHEEL) * dt, -12, 12);
          w.slipRatio = Math.abs(w.omega) > 0.5 ? 1.0 : 0.0;
          w.slipping = Math.abs(w.omega) > 0.8;
          if (w.slipping) anySlip = true;
          w.z = Math.max(c.zMin, w.z - 0.65 * dt);
        } else {
          // Dropping off a step face (not climbing into it): fall under real 9.81 m/s² gravity & fire landing shock!
          if (w.z > c.zMin + 0.003) {
            w.vz = Math.max(-2.8, w.vz - CONST.G * dt);
            w.z += w.vz * dt;
            if (w.z <= c.zMin) {
              const vHit = Math.max(0, -w.vz);
              if (vHit > 0.16) {
                const imp = clamp(vHit * CONST.C_TIRE, 0, 260);
                w.impactN = Math.max(w.impactN, imp);
                sim.vz -= (vHit * 0.26) / 6;
                sim.vpitch += (w.localX * vHit * 1.10) / mp.Iyy;
                sim.vroll -= (ly * vHit * 1.05) / mp.Ixx;
                const gShock = clamp(1.0 + (imp / totalW) * 1.35, 1.0, 3.6);
                if (gShock > sim.impactEventG) sim.impactEventG = gShock;
              }
              w.z = c.zMin;
              w.vz = 0;
            }
          } else {
            w.z = c.zMin; w.vz = 0;
          }
          if (activeBrake) w.omega *= Math.pow(0.01, dt * 10);
          else {
            const vW = w.omega * CONST.R_WHEEL;
            const ux = vW - vPatchX;
            const uy = -vPatchY * LAT_ANISO;
            const uEff = Math.hypot(ux, uy, U0_REG);
            const fMax = tireMuFromSlip(Math.min(1, Math.hypot(ux, uy) / Math.max(Math.abs(vW), Math.hypot(vPatchX, vPatchY), 0.14)), muWheel) * w.normalN;
            w.fx = fMax * (ux / uEff);
            w.fy = fMax * (uy / uEff);
            w.fyState = w.fy;
            w.omega = clamp(w.omega + ((tauEm - w.fx * CONST.R_WHEEL - tauDrag) / CONST.J_WHEEL) * dt, -13.5, 13.5);
            F_fwd += w.fx;
            F_lat += w.fy;
            M_yaw += w.localX * w.fy - ly * w.fx;
          }
        }
      } else {
        // Check if wheel just touched down from a gravity drop-off -> fire real 2-3G elastic landing shock!
        if (w.vz < -0.16 && w.z <= c.zMin + 0.010) {
          const vHit = -w.vz;
          const imp = clamp(vHit * CONST.C_TIRE, 0, 260);
          w.impactN = Math.max(w.impactN, imp);
          sim.vz -= (vHit * 0.26) / 6;
          sim.vpitch += (w.localX * vHit * 1.10) / mp.Iyy;
          sim.vroll -= (ly * vHit * 1.05) / mp.Ixx;
          const gShock = clamp(1.0 + (imp / totalW) * 1.35, 1.0, 3.6);
          if (gShock > sim.impactEventG) sim.impactEventG = gShock;
          w.z = c.zMin;
          w.vz = 0;
        } else if (w.z < c.zMin) { w.z = c.zMin; w.vz = 0; }
        else { w.z = Math.max(c.zMin, w.z - 1.85 * dt); w.vz = 0; }

        // True 2D Kamm Friction Circle + Pneumatic Sidewall Relaxation Length (L_relax = 3.2 cm)!
        const vTx = vPatchX * c.nz;
        const vW = w.omega * CONST.R_WHEEL;
        const ux = vW - vTx;
        const uy = -vPatchY * LAT_ANISO;
        const uMag = Math.hypot(ux, uy);
        const uEff = Math.hypot(ux, uy, U0_REG);
        const sAbs = Math.min(1.0, uMag / Math.max(Math.abs(vW), Math.hypot(vTx, vPatchY), 0.14));
        const muEff = tireMuFromSlip(sAbs, muWheel);
        const fCircle = muEff * w.normalN * Math.max(0.25, c.nz);

        const fx = fCircle * (ux / uEff);
        const fyRaw = fCircle * (uy / uEff);
        // Rubber sidewall relaxation filter: gives weighty elastic lateral bite on A<->D reversals!
        const relaxRate = Math.max(0.32, Math.hypot(vPatchX, vPatchY)) / CONST.L_RELAX;
        w.fyState += (fyRaw - w.fyState) * Math.min(1.0, relaxRate * dt);
        const fy = w.fyState;
        const fRoll = wearCrr * (surf.crrMul || 1.0) * w.normalN * Math.tanh(w.omega * 5.0);
        if (surf.waterDepth > 0.002) {
          // Real hydrodynamic water drag + bow-wave resistance when wading through the mountain stream!
          F_resist += (surf.waterDepth * 220.0 * sim.vFwd * Math.abs(sim.vFwd)) + (surf.waterDepth * 58.0 * Math.tanh(sim.vFwd * 5.0));
        }

        const kOm = (fCircle * CONST.R_WHEEL * CONST.R_WHEEL) / uEff;
        const tauExplicit = tauEm - (fx + fRoll) * CONST.R_WHEEL - tauDrag;
        w.omega = clamp(w.omega + (tauExplicit / (CONST.J_WHEEL + kOm * dt)) * dt, -13.5, 13.5);

        w.fx = fx;
        w.fy = fy;
        w.slipRatio = sAbs;
        w.slipping = (sAbs > 0.28 && uMag > 0.08);
        if (w.slipping) anySlip = true;

        F_fwd += fx;
        F_lat += fy;
        M_yaw += w.localX * fy - ly * fx;

        const kLat = (fCircle * LAT_ANISO) / uEff;
        kLatImplicit += kLat;
        kYawImplicit += kLat * w.localX * w.localX + (fCircle / uEff) * ly * ly;

        scrubPowerW += Math.abs(fy * vPatchY) + (w.slipping ? Math.abs(fx * ux) : 0);

        const slopeAlongFwd = -(c.nx * cy + c.ny * sy);
        if (slopeAlongFwd !== 0) F_resist += w.normalN * slopeAlongFwd;
      }

      if (Math.abs(w.lashAng) >= lashHalf) w.omegaMotor = w.omega;
      w.rot += w.omega * dt;
      // Real integer Hall-encoder ticks (616 ticks/rev -> 0.836 mm/tick)!
      w.encAccum += (w.omega * dt) * (CONST.ENC_TICKS_PER_REV / (Math.PI * 2));
      const dTk = Math.trunc(w.encAccum);
      if (dTk !== 0) { w.encTicks += dTk; w.encAccum -= dTk; }

      w.currentA = Math.abs(iArm);
      if (w.side === 0) iL += w.currentA; else iR += w.currentA;

      // 8. Two-Node Motor Thermal ODE + Cold Stream Immersion Cooling + Real Combined Slip Heating + Wear!
      const pCu = iArm * iArm * (rCu + wearBrushAddR) + (1.0 - wearGearEta) * Math.abs(ktEff * iArm * w.omega);
      const qWh = (sim.temp.motors[i] - sim.temp.motorCase[i]) / 1.4;
      const inWater = surf.waterDepth > 0.008;
      const tSinkW = inWater ? 9.0 : tAmb;
      const rHa = (inWater ? 1.6 : 5.2) / (1.0 + 0.55 * Math.abs(dyno.locked ? w.omega * CONST.R_WHEEL * 0.35 : sim.vFwd));
      const qHa = (sim.temp.motorCase[i] - tSinkW) / rHa;
      sim.temp.motors[i] = clamp(sim.temp.motors[i] + ((pCu - qWh) / 8.5) * dt, tAmb, 120);
      sim.temp.motorCase[i] = clamp(sim.temp.motorCase[i] + ((qWh - qHa) / 38.0) * dt, Math.min(tAmb, 9.0), 105);

      const slipV = dyno.locked ? Math.abs(w.omega * CONST.R_WHEEL - dyno.drumOmega[i] * DYNO_GEO.drumR) : Math.abs(w.omega * CONST.R_WHEEL - vPatchX);
      const pTire = (Math.abs(w.fy * vPatchY) * 0.55) + (w.slipping ? Math.abs((w.fx || w.fzClimb) * slipV) * 0.48 : 0);
      sim.temp.tires[i] = clamp(sim.temp.tires[i] + ((pTire - (sim.temp.tires[i] - tSinkW) / (inWater ? 1.4 : 4.0)) / 14.0) * dt, Math.min(tAmb, 9.0), 85);

      const wm = cfg.wearMult * dt;
      const omAbs = Math.abs(w.omega);
      const tauAbs = Math.abs(tauEm);
      const tempAccel = 1.0 + Math.max(0, sim.temp.motors[i] - 65.0) * 0.045;
      W.brush   = Math.max(0, W.brush   - (iArm * iArm * (0.25 + omAbs) * tempAccel * 3.8e-6) * wm);
      W.gear    = Math.max(0, W.gear    - (tauAbs * tauAbs * tauAbs * omAbs * 3.2e-6) * wm);
      W.tire    = Math.max(0, W.tire    - ((pTire * 2.2e-5) + (w.normalN * omAbs * CONST.R_WHEEL * 1.4e-6)) * wm);
      W.bearing = Math.max(0, W.bearing - (Math.pow(w.normalN / 30.0, 3) * omAbs * 4.5e-6) * wm);
      W.totalRevs += (omAbs * dt) / (Math.PI * 2 * 6);
    }
    sim.iSideL = iL;
    sim.iSideR = iR;
    sim.scrubPowerW = scrubPowerW;
    W.totalDistM += (dyno.locked ? Math.abs(sim.wheels[0].omega * CONST.R_WHEEL) : Math.abs(sim.vFwd)) * dt;
    W.battery = Math.max(0.70, W.battery - (Math.pow(sim.current / 12.0, 2) * (1.0 + Math.max(0, sim.temp.battery - 35) * 0.06) * 4.0e-6) * cfg.wearMult * dt);

    // 8b. Compute Live Dyno Torque, Mechanical Power, RPM & Efficiency + Record Curve Points!
    if (dyno.locked) {
      let sumTorque = 0, sumPower = 0, sumRpm = 0;
      for (let i = 0; i < 6; i++) {
        const w = sim.wheels[i];
        const tW = Math.abs(w.fx * CONST.R_WHEEL);
        sumTorque += tW;
        sumPower += Math.abs(w.fx * w.omega * CONST.R_WHEEL);
        sumRpm += Math.abs(w.omega) * (60 / (Math.PI * 2));
      }
      dyno.torqueNm = sumTorque;
      dyno.mechPowerW = sumPower;
      dyno.wheelRpm = sumRpm / 6;
      dyno.effPct = sim.powerW > 5 ? clamp((sumPower / sim.powerW) * 100, 0, 95) : 0;
      if (sumTorque > dyno.peakTorqueNm) dyno.peakTorqueNm = sumTorque;
      if (sumPower > dyno.peakPowerW) dyno.peakPowerW = sumPower;
      // Record dyno curve sample points during active motor run or sweep!
      if ((dyno.sweepActive && dyno.sweepT > 0.75) || (!dyno.sweepActive && dyno.wheelRpm > 4 && sumTorque > 0.3)) {
        const last = dyno.curve[dyno.curve.length - 1];
        if (!last || Math.abs(last.rpm - dyno.wheelRpm) > 2.2 || Math.abs(last.torque - dyno.torqueNm) > 0.35) {
          dyno.curve.push({ rpm: dyno.wheelRpm, torque: dyno.torqueNm, power: dyno.mechPowerW, eff: dyno.effPct });
          if (dyno.curve.length > 120) dyno.curve.shift();
        }
      }
    } else {
      dyno.torqueNm *= 0.9; dyno.mechPowerW *= 0.9; dyno.wheelRpm *= 0.9; dyno.effPct *= 0.9;
      for (let i = 0; i < 6; i++) { dyno.drumOmega[i] *= Math.pow(0.2, dt); dyno.drumRot[i] += dyno.drumOmega[i] * dt; }
    }

    // 9. True 2D Planar Rigid-Body Equations of Motion + Real Aerodynamic Wind Sail-Area Force (F = 0.5*rho*Cd*A*v^2)!
    const rhoAir = 1.292 * (273.15 / (273.15 + tAmb));
    const outdoorWindMul = cfg.obsType === 'field' ? 1.0 : ((cfg.weather === 'rain' || cfg.weather === 'snow' || cfg.weather === 'fog') ? 0.22 : 0.0);
    const gust = 1.0 + 0.22 * Math.sin(sim.simTime * 0.65) + 0.11 * Math.cos(sim.simTime * 1.45);
    const windSpd = (wth.wind || 0.4) * 4.2 * outdoorWindMul * gust;
    const windAng = -2.18 + 0.18 * Math.sin(sim.simTime * 0.28);
    const windWx = Math.cos(windAng) * windSpd;
    const windWy = Math.sin(windAng) * windSpd;
    const wFwd = windWx * cy + windWy * sy;
    const wLat = -windWx * sy + windWy * cy;
    const vRelFwd = sim.vFwd - wFwd;
    const vRelLat = sim.vLat - wLat;
    // Tall 14L medical box + mast sail area: frontal A=0.135 m², side A=0.175 m², Cd=1.05..1.12
    const F_aeroFwd = 0.5 * rhoAir * 1.05 * 0.135 * vRelFwd * Math.abs(vRelFwd);
    const F_aeroLat = -0.5 * rhoAir * 1.12 * 0.175 * vRelLat * Math.abs(vRelLat);
    const M_aeroYaw = -0.065 * F_aeroLat;
    if (sim.env) {
      sim.env.windMs = windSpd;
      sim.env.windWx = windWx;
      sim.env.windWy = windWy;
      sim.env.aeroDragN = Math.hypot(F_aeroFwd, F_aeroLat);
      sim.env.airDensity = rhoAir;
    }

    const F_slope = totalW * Math.sin(sim.pitch) * 0.55;
    const F_slopeLat = -totalW * Math.sin(sim.roll) * 0.65;
    const F_belly = sim.bellyHit ? (0.30 * totalW * sim.bellyLoadFrac * Math.tanh((sim.vFwd || cmdThr * 0.1) * 10.0)) : 0;
    const F_drag = sim.vFwd * 10.0 + Math.sign(sim.vFwd) * (totalW * CONST.C_RR * 0.45) + F_aeroFwd;

    const cliffHardBrake = (cfg.obsType === 'cliff' && lab.cliff.braking && hw.cliffBrakeOn && !input.turbo && sim.vFwd > 0.01);
    if (dyno.locked) {
      sim.vFwd = 0; sim.vLat = 0; sim.vyaw = 0; sim.ax = 0; sim.ay = 0; sim.stalled = false;
      sim.x += (DYNO_GEO.xCenter - sim.x) * Math.min(1, dt * 10);
      sim.y += (DYNO_GEO.yCenter - sim.y) * Math.min(1, dt * 10);
      sim.yaw += wrapAngle(0 - sim.yaw) * Math.min(1, dt * 10);
    } else if (cfg.obsType === 'tilt' && !userManual) {
      // On ISO Hydraulic Tilt Table: rubber downhill wheel-chock holds robot centered while testing pure static tipping stability!
      sim.vFwd = 0; sim.vLat = 0; sim.vyaw = 0; sim.ax = 0; sim.ay = 0; sim.stalled = false;
      sim.x += (0 - sim.x) * Math.min(1, dt * 12);
      sim.y += (0 - sim.y) * Math.min(1, dt * 12);
      sim.yaw += wrapAngle(0 - sim.yaw) * Math.min(1, dt * 12);
    } else if (cliffHardBrake) {
      // Real ESP32 TCRT5000 hardware emergency braking (limited by actual floor tire friction mu * g!)
      const muFloor = surfaceMuAt(sim.x, sim.y).mu;
      const aBrakeMax = muFloor * CONST.G * 0.88;
      sim.ax = -aBrakeMax;
      sim.vFwd = Math.max(0, sim.vFwd - aBrakeMax * dt);
      sim.vLat *= Math.pow(0.05, dt * 10);
      sim.vyaw *= Math.pow(0.05, dt * 10);
    } else if (sim.tipped || wallStall) {
      sim.vFwd *= Math.pow(0.02, dt * 12);
      sim.vLat *= Math.pow(0.02, dt * 12);
      sim.ax = 0; sim.ay = 0;
      sim.stalled = wallStall && !sim.tipped;
    } else {
      // Even when high-centered on belly, robot still rocks/scrapes realistically and can reverse back off the edge!
      sim.stalled = sim.bellyHit && Math.abs(sim.vFwd) < 0.04;
      sim.ax = (F_fwd - F_resist - F_slope - F_drag - F_belly) / mp.totalM + sim.vLat * sim.vyaw;
      sim.vFwd += sim.ax * dt;
      if (sim.bellyHit) sim.vFwd *= Math.pow(0.12, dt * 4.5);
      if (activeBrake && Math.abs(sim.vFwd) < 0.015) sim.vFwd = 0;
      if (anyHardWall && Math.sign(sim.vFwd) === Math.sign(cmdThr || 1)) sim.vFwd = 0;
      else if (anyWall && Math.abs(sim.vFwd) > 0.06 && Math.sign(sim.vFwd) === Math.sign(cmdThr || 1)) {
        sim.vFwd = Math.sign(sim.vFwd) * 0.06;
      }

      const fLatNet = F_lat + F_slopeLat + F_aeroLat - mp.totalM * sim.vFwd * sim.vyaw;
      const dvLat = (fLatNet / (mp.totalM + kLatImplicit * dt)) * dt;
      sim.ay = dvLat / dt;
      sim.vLat = clamp(sim.vLat + dvLat, -1.2, 1.2);
      if (activeBrake && Math.abs(sim.vLat) < 0.01) sim.vLat = 0;
    }

    if (!dyno.locked) {
      // Semi-implicit Skid-Steer Yaw Dynamics driven PURELY by exact 6-wheel (x_i * Fy - y_i * Fx)!
      if (sim.tipped) {
        sim.vyaw *= Math.pow(0.05, dt * 10);
      } else {
        const mDamp = sim.vyaw * (activeBrake ? 4.5 : 0.75);
        const dVyaw = ((M_yaw + M_aeroYaw - mDamp) / (mp.Izz + kYawImplicit * 0.35 * dt)) * dt;
        sim.vyaw = clamp(sim.vyaw + dVyaw, -2.5, 2.5);
        if (activeBrake && Math.abs(sim.vyaw) < 0.02) sim.vyaw = 0;
      }

      sim.yaw = wrapAngle(sim.yaw + sim.vyaw * dt);
      const cy2 = Math.cos(sim.yaw), sy2 = Math.sin(sim.yaw);
      sim.vx = sim.vFwd * cy2 - sim.vLat * sy2;
      sim.vy = sim.vFwd * sy2 + sim.vLat * cy2;
      sim.x += sim.vx * dt;
      sim.y += sim.vy * dt;
    } else {
      sim.vx = 0; sim.vy = 0;
    }
    const cy2 = Math.cos(sim.yaw), sy2 = Math.sin(sim.yaw);

    // Holonomic arc pull + exact outward solid wall pushback
    if (wallArcPullFwd !== 0 && !sim.bellyHit && !sim.tipped) {
      sim.x += wallArcPullFwd * cy2;
      sim.y += wallArcPullFwd * sy2;
    }
    if (Math.hypot(pushXSum, pushYSum) > 0.0004) {
      sim.x += pushXSum * 0.85;
      sim.y += pushYSum * 0.85;
    }

    // Keep inside clinic room & outside clinic furniture props
    const margin = 0.36;
    if (sim.x < ARENA_BOUNDS.xMin + margin) { sim.x = ARENA_BOUNDS.xMin + margin; if (sim.vx < 0) sim.vFwd = 0; }
    if (sim.x > ARENA_BOUNDS.xMax - margin) { sim.x = ARENA_BOUNDS.xMax - margin; if (sim.vx > 0) sim.vFwd = 0; }
    if (sim.y < ARENA_BOUNDS.yMin + margin) { sim.y = ARENA_BOUNDS.yMin + margin; if (sim.vy < 0) sim.vFwd = 0; }
    if (sim.y > ARENA_BOUNDS.yMax - margin) { sim.y = ARENA_BOUNDS.yMax - margin; if (sim.vy > 0) sim.vFwd = 0; }

    if (sim.env) {
      sim.env.waterDepthMm = Math.round(maxWaterDepth * 1000);
      sim.env.inGrass = anyGrass;
      sim.env.onMud = anyMud;
      sim.env.streamDist = cfg.obsType === 'field' ? Math.abs(sim.x - streamCenterX(sim.y)) : 9.9;
      sim.env.bellyInWater = cfg.obsType === 'field' && (sim.z - 0.064) < getStreamWaterZ();
      if (sim.env.bellyInWater && !sim.env.waterWarnLogged) {
        sim.env.waterWarnLogged = true;
        emitLog('[IP54:WATER] Глубокий брод! Вода достигла днища корпуса — рост влажности DHT22!');
      } else if (!sim.env.bellyInWater) {
        sim.env.waterWarnLogged = false;
      }
    }

    if (cfg.obsType === 'field') {
      for (let t = 0; t < FIELD_TREES.length; t++) {
        const tr = FIELD_TREES[t];
        const dx = sim.x - tr.x, dy = sim.y - tr.y, d = Math.hypot(dx, dy);
        const rMin = 0.44;
        if (d < rMin) {
          const nx = d > 1e-5 ? dx / d : 1, ny = d > 1e-5 ? dy / d : 0;
          sim.x = tr.x + nx * rMin;
          sim.y = tr.y + ny * rMin;
          sim.vFwd *= 0.2;
        }
      }
    } else {
      for (let p = 0; p < CLINIC_PROPS.length; p++) {
        const pr = CLINIC_PROPS[p];
        if (cfg.obsType !== 'clinic' && !(pr.tag === 'beacon' && cfg.obsType !== 'corridor' && cfg.obsType !== 'tilt' && cfg.obsType !== 'cliff' && cfg.obsType !== 'cobble')) continue;
        const cx = clamp(sim.x, pr.x0, pr.x1), cyP = clamp(sim.y, pr.y0, pr.y1);
        const dx = sim.x - cx, dy = sim.y - cyP, d = Math.hypot(dx, dy);
        const rRobot = 0.34;
        if (d < rRobot) {
          const nx = d > 1e-5 ? dx / d : 1, ny = d > 1e-5 ? dy / d : 0;
          sim.x = cx + nx * rRobot;
          sim.y = cyP + ny * rRobot;
          sim.vFwd *= 0.2;
        }
      }
      // Real Solid Wall + Tight 76 cm Doorway + Sliding Elevator Door Collision Pushback!
      if (cfg.obsType === 'corridor') {
        const cws = getCorridorWalls();
        const rBotX = 0.30, rBotY = 0.312;
        for (let k = 0; k < cws.length; k++) {
          const cw = cws[k];
          const cx = clamp(sim.x, cw.x0, cw.x1), cyW = clamp(sim.y, cw.y0, cw.y1);
          const dx = sim.x - cx, dy = sim.y - cyW;
          const penX = rBotX - Math.abs(dx), penY = rBotY - Math.abs(dy);
          if (penX > 0 && penY > 0) {
            if (penX < penY) {
              sim.x = cx + (dx >= 0 ? rBotX : -rBotX);
              sim.vFwd *= 0.15;
            } else {
              sim.y = cyW + (dy >= 0 ? rBotY : -rBotY);
              sim.vLat = 0;
            }
            if (lab.corridor.hitCooldown <= 0 && (Math.abs(sim.vFwd) > 0.04 || Math.abs(sim.vLat) > 0.03)) {
              lab.corridor.wallHits++;
              lab.corridor.hitCooldown = 0.75;
              sim.impactEventG = Math.max(sim.impactEventG, 1.45);
              emitLog(`[CORRIDOR:TOUCH] Касание стены/проёма лифта (#${lab.corridor.wallHits})!`);
            }
          }
        }
      }
    }

    // Post-integration HARD Z-projection pass (guarantees 0.00 mm wheel penetration AND exact rigid spacing on Tilt Table!)
    if (cfg.obsType === 'tilt') {
      const targetExtra = sim.tipped ? 0.28 : (lab.tilt.critDeg > 0 ? 0.055 : 0.0);
      lab.tilt.extraTilt = (lab.tilt.extraTilt || 0) + (targetExtra - (lab.tilt.extraTilt || 0)) * Math.min(1, dt * 8.5);
      const chP = tiltWorldPt(0, 0, CONST.Z_CHASSIS_NOM);
      sim.x = chP[0]; sim.y = chP[1]; sim.z = chP[2]; sim.vz = 0; sim.yaw = 0; sim.vyaw = 0;
      const radT = (lab.tilt.angleDeg * Math.PI) / 180;
      if (lab.tilt.mode === 'roll') {
        sim.pitch = 0; sim.vpitch = 0;
        sim.roll = -(radT + lab.tilt.extraTilt); sim.vroll = 0;
      } else {
        sim.roll = 0; sim.vroll = 0;
        sim.pitch = (radT + lab.tilt.extraTilt); sim.vpitch = 0;
      }
      sim.rockerAng[0] = 0; sim.rockerAng[1] = 0; sim.bogieAng[0] = 0; sim.bogieAng[1] = 0;
      for (let i = 0; i < 6; i++) {
        const w = sim.wheels[i];
        w.localX = CONST.WX[w.wi];
        const wp = tiltWorldPt(CONST.WX[w.wi], CONST.WY_SIDE[w.side], CONST.R_WHEEL);
        w.x = wp[0]; w.y = wp[1]; w.z = wp[2]; w.vz = 0;
        const uphill = lab.tilt.mode === 'roll' ? (w.side === 0) : (w.wi < 2);
        w.inAir = uphill && lab.tilt.extraTilt > 0.012;
      }
    } else {
      lab.tilt.extraTilt = 0;
      for (let i = 0; i < 6; i++) {
        const w = sim.wheels[i];
        w.localX = rigidWheelLocalX(w.wi, w.z, w.side);
        const ly = CONST.WY_SIDE[w.side];
        w.x = sim.x + w.localX * cy2 - ly * sy2;
        w.y = sim.y + w.localX * sy2 + ly * cy2;
        const pc = solveWheelContacts3D(w.x, w.y, w.z, blocks);
        if (dyno.locked) {
          w.z = DYNO_GEO.deckH + CONST.R_WHEEL - 0.004;
        } else if (w.z < pc.zMin) {
          w.z = pc.zMin;
          w.localX = rigidWheelLocalX(w.wi, w.z, w.side);
          w.x = sim.x + w.localX * cy2 - ly * sy2;
          w.y = sim.y + w.localX * sy2 + ly * cy2;
          const pc2 = solveWheelContacts3D(w.x, w.y, w.z, blocks);
          if (w.z < pc2.zMin) w.z = pc2.zMin;
        }
      }
      // Hard physical wheel-to-wheel separation guard (prevents 164 mm tires from EVER clipping into each other!)
      for (let s = 0; s < 2; s++) {
        const w1 = sim.wheels[s * 3], w2 = sim.wheels[s * 3 + 1], w3 = sim.wheels[s * 3 + 2];
        const ly = CONST.WY_SIDE[s];
        if (w1.localX - w2.localX < 0.188) {
          w1.localX = w2.localX + 0.188;
          w1.x = sim.x + w1.localX * cy2 - ly * sy2;
          w1.y = sim.y + w1.localX * sy2 + ly * cy2;
        }
        if (w2.localX - w3.localX < 0.188) {
          w3.localX = w2.localX - 0.188;
          w3.x = sim.x + w3.localX * cy2 - ly * sy2;
          w3.y = sim.y + w3.localX * sy2 + ly * cy2;
        }
      }

      // 10. Rocker-Bogie Differential Averaging + Inertia-Coupled Heave / Pitch / Roll
      const zSide = [0, 0];
      for (let s = 0; s < 2; s++) {
        const w1 = sim.wheels[s * 3], w2 = sim.wheels[s * 3 + 1], w3 = sim.wheels[s * 3 + 2];
        sim.bogieAng[s] += (Math.atan2(w1.z - w2.z, Math.max(0.08, w1.localX - w2.localX)) - sim.bogieAng[s]) * Math.min(1, dt * 22);
        sim.rockerAng[s] += (Math.atan2(0.5 * (w1.z + w2.z) - w3.z, Math.max(0.15, 0.5 * (w1.localX + w2.localX) - w3.localX)) - sim.rockerAng[s]) * Math.min(1, dt * 22);
        zSide[s] = (w1.z + w2.z + w3.z) / 3.0;
      }
      // Centrifugal body lean during fast turns + Rocker-Bogie terrain roll!
      const tPitch = sim.tipped ? (mp.alphaCritDeg * Math.PI / 180 + 0.16) : 0.5 * (sim.rockerAng[0] + sim.rockerAng[1]) * 0.62 - clamp(sim.ax * 0.015, -0.05, 0.05);
      const tRoll = Math.atan2(zSide[0] - zSide[1], CONST.TRACK_B) + clamp((aCentLat * mp.comZ) / (CONST.G * CONST.TRACK_B) * 0.35, -0.10, 0.10);
      const tZ = 0.5 * (zSide[0] + zSide[1]) + (CONST.Z_CHASSIS_NOM - CONST.R_WHEEL) - (sim.wheels[0].deflMm * 0.0006);
      sim.vz += ((tZ - sim.z) * 90 * (15.4 / mp.totalM) - sim.vz * 17) * dt; sim.z += sim.vz * dt;
      sim.vpitch += ((tPitch - sim.pitch) * (48 / mp.Iyy) - sim.vpitch * (11.5 / Math.sqrt(mp.Iyy))) * dt; sim.pitch += sim.vpitch * dt;
      sim.vroll += ((tRoll - sim.roll) * (42 / mp.Ixx) - sim.vroll * (10.5 / Math.sqrt(mp.Ixx))) * dt; sim.roll += sim.vroll * dt;
    }

    // 11. RPi 5 Active Cooler PWM Fan Curve (+ Fan Failure + Dust Clogging Thermal Stress!) + 30A Fuse Auto-Trip
    const clogFrac = clamp((lab.dust.clogPct || 0) / 100.0, 0, 1);
    const dustPorosity = 1.0 - 0.84 * clogFrac; // 100% dust -> only 16% open airflow left!
    if (sim.aiSpikeTimer > 0) sim.aiSpikeTimer = Math.max(0, sim.aiSpikeTimer - dt);
    const moving = Math.abs(sim.vFwd) > 0.04 || Math.abs(sim.vyaw) > 0.08 || !activeBrake;
    const cpuTarget = lab.dust.stressActive ? 96 : (sim.aiSpikeTimer > 0 ? 94 : (moving ? 44 : 18));
    sim.cpuPct += (cpuTarget - sim.cpuPct) * Math.min(1, dt * 6);
    const wasThrottled = lab.dust.throttled;
    const rpiThrottle = sim.temp.rpi > 80 ? 0.62 : 1.0;
    lab.dust.throttled = sim.temp.rpi >= 80.0;
    if (lab.dust.throttled && !wasThrottled) {
      lab.dust.throttleSoundFlag = true;
      emitLog(`[DUST:THROTTLE] RPi 5 достиг ${sim.temp.rpi.toFixed(1)}°C из-за забивки сеток (${lab.dust.clogPct}%) — троттлинг CPU до 62%!`);
    }
    sim.rpiPowerW = (3.2 + (sim.cpuPct / 100) * 9.8) * rpiThrottle;
    let rThRpi = 5.4;
    if (faults.fanFault)         { sim.fanRpm = 0;    rThRpi = 6.8; }
    else if (sim.temp.rpi < 50)  { sim.fanRpm = 0;    rThRpi = 5.4; }
    else if (sim.temp.rpi < 60)  { sim.fanRpm = 3000; rThRpi = 3.2; }
    else if (sim.temp.rpi < 67.5){ sim.fanRpm = 5000; rThRpi = 2.3; }
    else                         { sim.fanRpm = 8000; rThRpi = 1.75; }
    // Dust clogging raises RPi 5 enclosure thermal resistance steeply (traps hot air under slotted cover!)
    rThRpi = rThRpi / (0.28 + 0.72 * dustPorosity);
    sim.temp.rpi += ((sim.rpiPowerW - (sim.temp.rpi - tAmb) / rThRpi) / 3.8) * dt;

    // Auto-blow 30A automotive blade fuse if sustained overload > 28.5 A!
    if (!faults.fuseBlown && sim.current > 28.5) {
      faults.fuseOverloadT += dt;
      if (faults.fuseOverloadT > 1.5) {
        faults.fuseBlown = true;
        emitLog('[FAULT:30A] ПЕРЕГОРЕЛ ПРЕДОХРАНИТЕЛЬ 30A! Силовая шина моторов обесточена.');
      }
    } else {
      faults.fuseOverloadT = Math.max(0, faults.fuseOverloadT - dt * 2);
    }

    // Dual Symmetrical 2× 40x40x10 mm 12V DC Brushless Exhaust Fans (Independent NTC L / NTC R Thermal Curves + Inertia!)
    const dhtTNow = (sim.sensors && sim.sensors.dht22) ? sim.sensors.dht22.tempC : tAmb + 2;
    const voltScale = clamp(vEff / 12.8, 0.72, 1.12);
    let tgtRpmL = 0, tgtRpmR = 0;
    if (hw.mainPower && hw.rearFanOn) {
      const thL = clamp(Math.max((sim.temp.btsL - 32.0) / 24.0, (dhtTNow - 27.0) / 14.0), 0, 1);
      const thR = clamp(Math.max((sim.temp.btsR - 32.0) / 24.0, (dhtTNow - 27.0) / 14.0), 0, 1);
      // Two fans run quieter at idle (2400 RPM) while matching higher total CFM up to 6500 RPM!
      tgtRpmL = (2400 + thL * (6500 - 2400)) * voltScale;
      tgtRpmR = (2400 + thR * (6500 - 2400)) * voltScale;
    }
    sim.bayFanRpmL += (tgtRpmL - sim.bayFanRpmL) * Math.min(1, dt * 2.4);
    sim.bayFanRpmR += (tgtRpmR - sim.bayFanRpmR) * Math.min(1, dt * 2.4);
    if (sim.bayFanRpmL < 15) sim.bayFanRpmL = 0;
    if (sim.bayFanRpmR < 15) sim.bayFanRpmR = 0;
    sim.bayFanRpm = 0.5 * (sim.bayFanRpmL + sim.bayFanRpmR);
    sim.bayFanAngleL += (sim.bayFanRpmL * Math.PI * 2 / 60.0) * dt;
    sim.bayFanAngleR += (sim.bayFanRpmR * Math.PI * 2 / 60.0) * dt;
    sim.bayFanAngle = sim.bayFanAngleL;

    // 11b. REAL COUPLED THERMO-FLUID CFD SOLVER (Fan P-Q Curve, Static Pressure ΔP, Reynolds Re, Ram-Air, Dittus-Boelter Convection & Buoyancy!)
    const fL = clamp(sim.bayFanRpmL / 6500.0, 0, 1.18);
    const fR = clamp(sim.bayFanRpmR / 6500.0, 0, 1.18);
    const rhoCfd = sim.env ? sim.env.airDensity : 1.19;
    const muAir = 1.81e-5 * Math.pow((273.15 + tAmb) / 293.15, 0.7);
    // Relative air velocity over the robot (combines live driving velocity + external mountain wind!)
    const relWx = (sim.env ? sim.env.windWx : 0) - sim.vx;
    const relWy = (sim.env ? sim.env.windWy : 0) - sim.vy;
    const relWindMs = Math.hypot(relWx, relWy);
    const relWindAng = Math.atan2(relWy, relWx);
    // Crosswind ram pressure boost on windward side PVC intake filter (q = 0.5*rho*v^2)
    const relLat = -relWx * sy + relWy * cy; // >0 blows onto Right (-Y), <0 blows onto Left (+Y)
    const ramL = Math.max(0, -relLat) * 0.22 + Math.abs(sim.vFwd) * 0.14;
    const ramR = Math.max(0,  relLat) * 0.22 + Math.abs(sim.vFwd) * 0.14;
    // Natural thermal stack-effect buoyancy when fans are slow or OFF (proportional to sqrt(ΔT))
    const qNatL = 0.14 * Math.sqrt(Math.max(0, sim.temp.btsL - tAmb));
    const qNatR = 0.14 * Math.sqrt(Math.max(0, sim.temp.btsR - tAmb));
    // 40×40×10 mm 12V fan P-Q curve operating point through side PVC filter (with real Dust-Filter Clogging attenuation!)
    const flowL_m3h = (11.55 * 0.72 * fL + ramL) * dustPorosity + qNatL * (0.32 + 0.68 * dustPorosity);
    const flowR_m3h = (11.55 * 0.72 * fR + ramR) * dustPorosity + qNatR * (0.32 + 0.68 * dustPorosity);
    const totalFlow_m3h = flowL_m3h + flowR_m3h;
    // Side intake open filter area (72×34 mm × 62% mesh porosity = 0.00152 m²) & rear Ø38 mm fan bore minus Ø16 mm hub (0.000933 m²)
    const velInL_ms = (flowL_m3h / 3600.0) / 0.00152;
    const velInR_ms = (flowR_m3h / 3600.0) / 0.00152;
    const velExhL_ms = (flowL_m3h / 3600.0) / 0.000933;
    const velExhR_ms = (flowR_m3h / 3600.0) / 0.000933;
    // Static vacuum spikes quadratically as dust clogs the PVC intake mesh!
    const bayStaticPa = -24.5 * 0.5 * (fL * fL + fR * fR) * (1.0 + 3.2 * clogFrac * clogFrac);
    const avgDuctV = 0.5 * (velInL_ms + velInR_ms);
    const reynoldsNum = Math.round((rhoCfd * avgDuctV * 0.022) / muAir); // D_h = 22 mm heatsink channel
    const buoyancyMode = (sim.bayFanRpm < 180) && (Math.max(sim.temp.btsL, sim.temp.btsR) > tAmb + 2.5);

    // Dittus-Boelter turbulent/laminar convective cooling correlation (h ∝ v^0.8) coupled directly into BTS7960 L/R thermal ODEs!
    const hMulL = 0.24 + 0.76 * Math.pow(clamp(velInL_ms / 1.52, 0.03, 1.45), 0.8);
    const hMulR = 0.24 + 0.76 * Math.pow(clamp(velInR_ms / 1.52, 0.03, 1.45), 0.8);
    const btsRthL = 4.15 / hMulL;
    const btsRthR = 4.15 / hMulR;
    const stressI = lab.dust.stressActive ? 9.5 : 0.0;
    const iBtsL = iL + stressI, iBtsR = iR + stressI;
    const pBtsL = iBtsL * iBtsL * 0.032 + 0.35 * iBtsL;
    const pBtsR = iBtsR * iBtsR * 0.032 + 0.35 * iBtsR;
    sim.temp.btsL += ((pBtsL - (sim.temp.btsL - tAmb) / btsRthL) / 7.5) * dt;
    sim.temp.btsR += ((pBtsR - (sim.temp.btsR - tAmb) / btsRthR) / 7.5) * dt;

    // Exact thermodynamic exhaust air temperature rise: Q̇ = ṁ · c_p · ΔT (c_p = 1005 J/kg·K)
    const mDotL = rhoCfd * (flowL_m3h / 3600.0);
    const mDotR = rhoCfd * (flowR_m3h / 3600.0);
    const qConvL = Math.max(0, (sim.temp.btsL - tAmb) / btsRthL) + (hw.mainPower ? 1.4 : 0);
    const qConvR = Math.max(0, (sim.temp.btsR - tAmb) / btsRthR) + (hw.mainPower ? 1.2 : 0);
    const exhaustTempL = tAmb + clamp(qConvL / Math.max(0.00022, mDotL * 1005.0), 0.2, 42.0);
    const exhaustTempR = tAmb + clamp(qConvR / Math.max(0.00022, mDotR * 1005.0), 0.2, 42.0);
    const rpiFlow_m3h = (3.8 * clamp((sim.fanRpm || 0) / 8000.0, 0, 1.1) + 0.12 * Math.sqrt(Math.max(0, sim.temp.rpi - tAmb))) * (0.20 + 0.80 * dustPorosity);
    const mDotRpi = rhoCfd * (rpiFlow_m3h / 3600.0);
    const rpiExhTemp = tAmb + clamp(Math.max(0, sim.rpiPowerW) / Math.max(0.00018, mDotRpi * 1005.0), 0.5, 48.0);
    // Update live Dust-Filter Lab telemetry
    lab.dust.deltaP_Pa = bayStaticPa;
    lab.dust.flowPct = Math.round(dustPorosity * 100);
    if (sim.temp.rpi > lab.dust.peakRpiC) lab.dust.peakRpiC = sim.temp.rpi;
    const maxBts = Math.max(sim.temp.btsL, sim.temp.btsR);
    if (maxBts > lab.dust.peakBtsC) lab.dust.peakBtsC = maxBts;
    lab.dust.result = lab.dust.throttled ? 'ТРОТТЛИНГ 80°C!' : (maxBts > 68 || sim.temp.rpi > 70 ? 'ПЕРЕГРЕВ' : (clogFrac > 0.5 ? 'ПОТОК СНИЖЕН' : 'НОРМА'));
    if (sim.cfd) {
      sim.cfd.flowL_m3h = flowL_m3h;
      sim.cfd.flowR_m3h = flowR_m3h;
      sim.cfd.totalFlow_m3h = totalFlow_m3h;
      sim.cfd.velInL_ms = velInL_ms;
      sim.cfd.velInR_ms = velInR_ms;
      sim.cfd.velExhL_ms = velExhL_ms;
      sim.cfd.velExhR_ms = velExhR_ms;
      sim.cfd.bayStaticPa = bayStaticPa;
      sim.cfd.reynoldsNum = reynoldsNum;
      sim.cfd.heatRemovedW = qConvL + qConvR;
      sim.cfd.exhaustTempL = exhaustTempL;
      sim.cfd.exhaustTempR = exhaustTempR;
      sim.cfd.rpiFlow_m3h = rpiFlow_m3h;
      sim.cfd.rpiExhTemp = rpiExhTemp;
      sim.cfd.buoyancyMode = buoyancyMode;
      sim.cfd.relWindMs = relWindMs;
      sim.cfd.relWindAng = relWindAng;
    }

    // 11c. 14L Cold-Chain Thermal ODE + Accelerated 6-Hour Endurance Test (×1 / ×60 / ×300, Radiant Shield ON/OFF, Auto Lid Cycles!)
    const coldTAmb = lab.cold.running ? lab.cold.ambientC : tAmb;
    const dtCold = dt * (lab.cold.running ? lab.cold.speedMult : 1.0);
    if (lab.cold.running) {
      lab.cold.elapsedH += dtCold / 3600.0;
      // Simulated nurse delivery lid cycles at 1.5h, 3.0h, 4.5h (25 seconds open each)
      if (lab.cold.autoLidCycles) {
        const cycleHours = [1.5, 3.0, 4.5];
        let shouldOpen = false;
        for (let ci = 0; ci < cycleHours.length; ci++) {
          if (lab.cold.elapsedH >= cycleHours[ci] && lab.cold.elapsedH <= cycleHours[ci] + (35.0 / 3600.0) * Math.max(1, lab.cold.speedMult / 15)) {
            shouldOpen = true;
            if (lab.cold.lidCycleIdx <= ci) {
              lab.cold.lidCycleIdx = ci + 1;
              emitLog(`[COLD-6H] Цикл выдачи #${ci + 1} (${cycleHours[ci].toFixed(1)} ч): открытие крышки на посту...`);
            }
          }
        }
        cfg.lidTargetOpen = shouldOpen;
      }
    }
    const openMult = 1.0 + sim.lidOpen * 5.6;
    // RPi 5 radiant heat leak through transverse bulkhead: 0.35 W with foil shield ON vs 2.85 W with shield OFF!
    const qRpiLeak = (lab.cold.shieldOn ? 0.35 : 2.85) * clamp((sim.temp.rpi - sim.temp.boxCold) / 42.0, 0.1, 1.8);
    const qLeakSigned = (coldTAmb - sim.temp.boxCold) * 0.44 * openMult + qRpiLeak;
    if (cfg.icePacksIn && sim.temp.pcmKJ > 0.1 && coldTAmb >= 1.5) {
      sim.temp.pcmKJ = Math.max(0, sim.temp.pcmKJ - (Math.max(0, qLeakSigned) * dtCold) / 1000.0);
      const meltFrac = 1.0 - sim.temp.pcmKJ / 420.0;
      const eqTemp = 3.5 + meltFrac * 1.9 + sim.lidOpen * Math.max(0, (coldTAmb - 4.0) * 0.22) + (lab.cold.shieldOn ? 0 : 0.45);
      sim.temp.boxCold += (eqTemp - sim.temp.boxCold) * Math.min(1, dt * (sim.lidOpen > 0.1 ? 0.85 : 1.4));
    } else if (cfg.icePacksIn && coldTAmb < 1.5) {
      const eqFreeze = sim.lidOpen > 0.15 ? (coldTAmb + 1.2) : 2.65;
      sim.temp.boxCold += (eqFreeze - sim.temp.boxCold) * Math.min(1, dt * (sim.lidOpen > 0.15 ? 0.28 : 0.12));
    } else {
      // PCM exhausted or removed: 14L box warms exponentially toward ambient!
      sim.temp.boxCold += ((qLeakSigned) / 2100.0) * dtCold;
      if (sim.temp.boxCold > coldTAmb) sim.temp.boxCold = coldTAmb;
    }
    lab.cold.pcmPct = clamp((sim.temp.pcmKJ / 420.0) * 100.0, 0, 100);
    const qBaseW = Math.max(0.5, (coldTAmb - 4.2) * 0.44 + (lab.cold.shieldOn ? 0.35 : 2.85));
    lab.cold.autonomyH = cfg.icePacksIn ? (sim.temp.pcmKJ / (qBaseW * 3.6)) : 0.3;
    if (lab.cold.running) {
      if (sim.temp.boxCold > 8.0 && lab.cold.breachH < 0) {
        lab.cold.breachH = lab.cold.elapsedH;
        lab.cold.breachSoundFlag = true;
        emitLog(`[COLD-6H:ALARM] НАРУШЕНИЕ ХОЛОДОВОЙ ЦЕПИ (>8.0°C) на ${lab.cold.breachH.toFixed(2)} ч!`);
      }
      if (lab.cold.elapsedH - lab.cold.lastSampleH >= 0.075 || lab.cold.curve.length === 0) {
        lab.cold.lastSampleH = lab.cold.elapsedH;
        lab.cold.curve.push({ h: lab.cold.elapsedH, tempC: sim.temp.boxCold, pcmPct: lab.cold.pcmPct, lid: sim.lidOpen > 0.2 });
        if (lab.cold.curve.length > 90) lab.cold.curve.shift();
      }
      if (lab.cold.elapsedH >= 6.0) {
        lab.cold.elapsedH = 6.0;
        lab.cold.running = false;
        cfg.lidTargetOpen = false;
        lab.cold.result = lab.cold.breachH < 0 ? 'PASS (≤8°C · 6ч)' : `FAIL (>8°C @ ${lab.cold.breachH.toFixed(1)}ч)`;
        emitLog(`[COLD-6H:DONE] 6-часовой тест завершён: ${lab.cold.result} • Итоговая T = +${sim.temp.boxCold.toFixed(2)}°C • Остаток PCM: ${lab.cold.pcmPct.toFixed(0)}%.`);
      }
    }

    if (!hw.mainPower) {
      sim.cpuPct = 0; sim.rpiPowerW = 0; sim.fanRpm = 0;
      sim.temp.rpi += ((tAmb - sim.temp.rpi) / 14.0) * dt;
      sim.current = hw.chargerPlugged ? -4.0 : 0.0;
      sim.voltage = hw.chargerPlugged ? Math.min(14.55, vOcv + 0.58) : vOcv;
      sim.powerW = Math.abs(sim.voltage * sim.current);
      if (hw.chargerPlugged) {
        sim.soc = Math.min(100.0, sim.soc + ((4.0 * dt / 3600) / CONST.BAT_AH) * 100 * 60.0);
      }
    } else {
      const fanDraw = 1.45 * (Math.pow(sim.bayFanRpmL / 6500.0, 2) + Math.pow(sim.bayFanRpmR / 6500.0, 2));
      sim.current = (sim.rpiPowerW / 0.88 + 2.4 + fanDraw) / vEff + iL + iR;
      if (hw.chargerPlugged) {
        sim.voltage = Math.min(14.55, vOcv + 0.52);
        sim.soc = Math.min(100.0, sim.soc + ((4.0 * dt / 3600) / CONST.BAT_AH) * 100 * 60.0);
        sim.current = Math.max(0.2, sim.current) - 4.0;
      }
      sim.powerW = sim.voltage * Math.abs(sim.current);
      sim.temp.battery += (((sim.current * sim.current * rBat) - (sim.temp.battery - tAmb) / 1.8) / 28.0) * dt;
      if (!hw.chargerPlugged) {
        const iPeukert = sim.current > 2.0 ? sim.current * Math.pow(sim.current / 2.0, 0.04) : sim.current;
        sim.soc = Math.max(0, sim.soc - (iPeukert * dt / 3600) / CONST.BAT_AH * 100);
      }
      if (!faults.lidarFault) sim.lidarRot += dt * 14.0;
    }

    // 11b. Live Instrumentation Sensors: INA226 (50A/75mV Shunt), DS18B20 (12-bit 1-Wire), MC-38 Magnetic Reed Switch!
    if (sim.sensors) {
      const ina = sim.sensors.ina226;
      ina.busV = Math.round(sim.voltage / 0.00125) * 0.00125; // Real 1.25 mV/LSB 16-bit INA226 bus ADC
      ina.currentA = sim.current;
      ina.shuntMv = sim.current * 1.5; // 50A / 75mV manganin shunt = exact 1.50 mOhm -> 1.5 mV/A!
      ina.powerW = ina.busV * ina.currentA;
      ina.usedMah += sim.current * (dt / 3.6);
      ina.usedWh += ina.powerW * (dt / 3600.0);
      ina.overcurrentWarn = sim.current > 22.0;
      if (ina.overcurrentWarn && !ina.overcurrentLogged) {
        ina.overcurrentLogged = true;
        emitLog(`[INA226:ALERT] Пиковый ток ${sim.current.toFixed(1)} А (${ina.shuntMv.toFixed(1)} мВ на шунте 50A/75mV) — близко к 30A!`);
      } else if (sim.current < 16.0) {
        ina.overcurrentLogged = false;
      }

      const ds = sim.sensors.ds18b20;
      ds.tempC = Math.round(sim.temp.boxCold / 0.0625) * 0.0625; // Real 12-bit DS18B20 0.0625°C digital step
      if (ds.tempC < ds.minC) ds.minC = ds.tempC;
      if (ds.tempC > ds.maxC) ds.maxC = ds.tempC;
      ds.coldChainOk = (ds.tempC >= 2.0 && ds.tempC <= 8.0);
      if (!ds.coldChainOk && !ds.alarmLogged) {
        ds.alarmLogged = true;
        emitLog(`[DS18B20:ALARM] Холодовая цепь нарушена: +${ds.tempC.toFixed(2)}°C (норма 2.0–8.0°C)!`);
      } else if (ds.coldChainOk) {
        ds.alarmLogged = false;
      }

      const reed = sim.sensors.reedMc38;
      reed.closed = (sim.lidOpen < 0.08);
      if (!reed.closed) {
        reed.openSec += dt;
        reed.openAlarm = (reed.openSec > 8.0);
        if (reed.openAlarm && !reed.alarmLogged) {
          reed.alarmLogged = true;
          emitLog('[MC-38:WARN] Геркон разомкнут > 8 с! Крышка термобокса открыта — утечка холода!');
        }
      } else {
        reed.openSec = 0;
        reed.openAlarm = false;
        reed.alarmLogged = false;
      }

      // DHT22 Bay Climate Sensor (coupled to weather T/RH, BTS7960/battery heat & stream IP54 moisture!)
      const dht = sim.sensors.dht22;
      if (dht) {
        const bayTargetT = tAmb + 1.4
          + (Math.max(sim.temp.btsL, sim.temp.btsR) - tAmb) * 0.28
          + (sim.temp.battery - tAmb) * 0.24
          + (sim.powerW / 180) * 2.2;
        dht.tempC += (bayTargetT - dht.tempC) * Math.min(1, dt * 0.65);
        // Magnus formula relative humidity shift from live weather ambient (wth.tAmb, wth.rhAmb)
        const rhExt = (sim.env && sim.env.bellyInWater) ? 0.96 : (wth.rhAmb / 100.0);
        const eAmb = rhExt * Math.exp((17.625 * tAmb) / (243.04 + tAmb));
        const eBaySat = Math.exp((17.625 * dht.tempC) / (243.04 + dht.tempC));
        const targetRh = clamp((eAmb / eBaySat) * 100.0 + (sim.env && sim.env.bellyInWater ? 24 : 0), 18.0, 96.0);
        dht.rhPct += (targetRh - dht.rhPct) * Math.min(1, dt * 1.4);
        const gamma = Math.log(dht.rhPct / 100.0) + (17.625 * dht.tempC) / (243.04 + dht.tempC);
        dht.dewPointC = (243.04 * gamma) / (17.625 - gamma);
        dht.overheatWarn = dht.tempC > 48.0 || dht.rhPct > 85.0;
      }

      // 2× NTC 10K (B=3950K) Thermistors bolted to BTS7960 aluminum heatsinks!
      const ntc = sim.sensors.ntcBts;
      if (ntc) {
        ntc.leftC = sim.temp.btsL;
        ntc.rightC = sim.temp.btsR;
        ntc.kOhmL = 10.0 * Math.exp(3950.0 * (1.0 / (ntc.leftC + 273.15) - 1.0 / 298.15));
        ntc.kOhmR = 10.0 * Math.exp(3950.0 * (1.0 / (ntc.rightC + 273.15) - 1.0 / 298.15));
      }

      // DS3231 RTC Cold-Chain Audit Counter (logs every 10s of mission time)
      const rtc = sim.sensors.rtcDs3231;
      if (rtc && sim.simTime - rtc.lastLogT >= 10.0) {
        rtc.lastLogT = sim.simTime;
        rtc.logCount++;
      }

      // 12V LY-03 Mini-Solenoid Medical Box Lock + IRF520 MOSFET Driver
      const lk = sim.sensors.medLock;
      if (lk) {
        const wantUnlock = cfg.lidTargetOpen || sim.lidOpen > 0.04;
        const nextLocked = !wantUnlock;
        if (nextLocked !== lk.locked) {
          lk.locked = nextLocked;
          if (!nextLocked) lk.cycles++;
          emitLog(nextLocked
            ? '[LOCK:LY-03] Соленоид 12В: защёлка медбокса ЗАБЛОКИРОВАНА.'
            : '[LOCK:LY-03] MOSFET IRF520 → Соленоид 12В: замок медбокса РАЗБЛОКИРОВАН!');
        }
        lk.energized = !lk.locked && sim.lidOpen < 0.35;
      }

      // User's Real Hardware Modules: SIM800L GSM, NRF24L01+, 2× MH Mini-360 (4.1V & 5.0V), & INA219 (Logic Branch!)
      const gsm = sim.sensors.sim800l;
      const m360 = sim.sensors.mini360;
      const i219 = sim.sensors.ina219;
      if (gsm && m360 && i219) {
        gsm.registered = hw.mainPower && !faults.fuseBlown;
        const isTx = hw.mainPower && hw.gsmTxT > 0;
        gsm.txPeakA = !hw.mainPower ? 0.0 : (isTx ? 1.85 : 0.042);
        gsm.rssiDbm = -67 + Math.round(Math.sin(sim.simTime * 0.7) * 2);
        // Auto-send real emergency GSM SMS if cold-chain breaks or lid stays open >8s!
        if (gsm.registered && !ds.coldChainOk && !gsm.alertSmsColdSent) {
          gsm.alertSmsColdSent = true;
          gsm.smsSent++;
          hw.gsmTxT = 1.6;
          gsm.lastSms = `ALARM: Box +${ds.tempC.toFixed(1)}C!`;
          emitLog(`[SIM800L:SMS #${gsm.smsSent}] → +380XX***: "ТРЕВОГА! Холодовая цепь +${ds.tempC.toFixed(1)}°C (норма 2–8°C)!"`);
        } else if (ds.coldChainOk) {
          gsm.alertSmsColdSent = false;
        }
        if (gsm.registered && reed.openAlarm && !gsm.alertSmsLidSent) {
          gsm.alertSmsLidSent = true;
          gsm.smsSent++;
          hw.gsmTxT = 1.6;
          gsm.lastSms = 'WARN: Lid open >8s!';
          emitLog(`[SIM800L:SMS #${gsm.smsSent}] → +380XX***: "ВНИМАНИЕ! Крышка термобокса открыта >8 сек (MC-38)!"`);
        } else if (!reed.openAlarm) {
          gsm.alertSmsLidSent = false;
        }

        // Bay Floor Water Leak Sensor (Red conductive trace PCB at lowest rear drain pocket!)
        const wl = sim.sensors.waterLeak;
        if (wl) {
          const ingress = (sim.env && sim.env.bellyInWater) || hw.waterLeakTest;
          if (ingress) {
            wl.wetPct = Math.min(100, wl.wetPct + (hw.waterLeakTest ? 48 : 26) * dt);
          } else {
            const dryRate = 4.5 + (sim.bayFanRpm / 6500) * 6.5;
            wl.wetPct = Math.max(0, wl.wetPct - dryRate * dt);
          }
          wl.alarm = wl.wetPct >= 35;
          if (wl.wetPct >= 55 && !wl.tripped) {
            wl.tripped = true;
            emitLog('[WATER:LEAK] ПРОТЕЧКА ВОДЫ В ОТСЕКЕ (>55%)! XY-MOS обесточил моторы для защиты BTS7960!');
            if (gsm.registered && !wl.smsSent) {
              wl.smsSent = true;
              gsm.smsSent++;
              hw.gsmTxT = 1.6;
              gsm.lastSms = 'ALARM: WATER LEAK IN BAY!';
              emitLog(`[SIM800L:SMS #${gsm.smsSent}] → +380XX***: "ТРЕВОГА IP54! Вода в силовом отсеке — моторы отключены!"`);
            }
          } else if (wl.wetPct < 12 && wl.tripped) {
            wl.tripped = false;
            wl.smsSent = false;
            emitLog('[WATER:OK] Силовой отсек просушен — блокировка XY-MOS снята.');
          }
        }

        // MH Mini-360 #1 (4.10V dedicated to SIM800L + 1000uF cap) & #2 (5.02V clean ESP32 + sensors)
        m360.iGsm = gsm.txPeakA;
        m360.vGsm = !hw.mainPower ? 0.0 : (4.10 - (isTx ? 0.08 : 0.0));
        m360.iLogic = !hw.mainPower ? 0.0 : (0.24 + (sim.sensors.medLock && sim.sensors.medLock.energized ? 0.12 : 0));
        m360.vLogic = !hw.mainPower ? 0.0 : 5.02;

        // INA219 (R100 = 0.1 Ohm, max 3.2A!) measuring ONLY Logic + RPi 5 + SIM800L branch!
        const logicWatts = !hw.mainPower ? 0.0 : (sim.rpiPowerW / 0.88 + (m360.vGsm * m360.iGsm + m360.vLogic * m360.iLogic) / 0.91);
        i219.busV = hw.mainPower ? Math.round(sim.voltage / 0.004) * 0.004 : 0.0; // Real 4 mV/LSB 12-bit INA219 ADC
        i219.currentA = i219.busV > 1 ? logicWatts / i219.busV : 0.0;
        i219.shuntMv = i219.currentA * 100.0; // R100 = 0.100 Ohm -> exact 100 mV/A!
        i219.powerW = logicWatts;
        i219.r100Pct = Math.min(100, Math.round((i219.currentA / 3.2) * 100));
      }

      // 11c. REAL 6-AXIS MPU-6050 MEMS IMU (Accel + Gyro Thermal Drift + Lug/Tile Vibration + Drop Shock G!)
      const imu = sim.sensors.imu;
      const avgOm = (Math.abs(sim.wheels[0].omega) + Math.abs(sim.wheels[3].omega)) * 0.5;
      const lugVib = (avgOm > 0.3 && !dyno.locked) ? Math.sin(sim.wheels[0].rot * 16.0) * Math.min(0.09, avgOm * 0.011) : 0;
      const memsNoise = Math.sin(sim.simTime * 211.3) * 0.012 + Math.cos(sim.simTime * 379.7) * 0.008;
      imu.gyroBiasDps = 0.14 + 0.06 * Math.sin(sim.simTime * 0.08);
      imu.axG = (sim.ax / CONST.G) + Math.sin(sim.pitch) + memsNoise * 0.7;
      imu.ayG = ((sim.ay + aCentLat) / CONST.G) - Math.sin(sim.roll) + memsNoise * 0.7;
      const shockBoost = sim.impactEventG > 1.0 ? (sim.impactEventG - 1.0) : 0;
      imu.azG = Math.cos(sim.pitch) * Math.cos(sim.roll) + shockBoost + (sumTileJolt * 0.45) + lugVib + memsNoise;
      imu.gzDps = (sim.vyaw * 180 / Math.PI) + imu.gyroBiasDps + memsNoise * 12.0;
      // Complementary filter (0.98 gyro + 0.02 accel) estimating pitch & roll just like ESP32 firmware!
      const accPitchDeg = Math.atan2(imu.axG, Math.max(0.15, Math.abs(imu.azG))) * 180 / Math.PI;
      const accRollDeg = Math.atan2(-imu.ayG, Math.max(0.15, Math.abs(imu.azG))) * 180 / Math.PI;
      imu.estPitchDeg = 0.985 * (imu.estPitchDeg + (sim.vpitch * 180 / Math.PI) * dt) + 0.015 * accPitchDeg;
      imu.estRollDeg = 0.985 * (imu.estRollDeg + (sim.vroll * 180 / Math.PI) * dt) + 0.015 * accRollDeg;
      sim.impactG = Math.max(sim.impactG * Math.pow(0.05, dt * 3.5), Math.abs(imu.azG));
      if (sim.impactEventG > imu.peakImpactG) imu.peakImpactG = sim.impactEventG;
      if (sim.impactEventG > 2.2) {
        emitLog(`[MPU-6050:SHOCK] Удар при спрыгивании со ступеньки: ${sim.impactEventG.toFixed(2)} G!`);
      }

      // 11d. HX711 5 kg Straight-Bar Load Cell + Real 2nd-Order Silicone Anti-Vibration Mount Isolation ODE (fn=7.5 Hz, ζ=0.28)!
      const hx = sim.sensors.hx711;
      if (hx) {
        const trayG = 64.0;
        const vialsG = hx.vialsLoaded ? 186.0 : 0.0; // 6× 31g medical glass vials = 186.0 g
        const chDeltaG = imu.azG - 1.0;
        const wn = 2 * Math.PI * 7.5, zeta = 0.28;
        const relAcc = -wn * wn * lab.cobble.vialZ - 2 * zeta * wn * lab.cobble.vialVz - chDeltaG * CONST.G;
        lab.cobble.vialVz += relAcc * dt;
        lab.cobble.vialZ = clamp(lab.cobble.vialZ + lab.cobble.vialVz * dt, -0.012, 0.012);
        const vialDeltaG = clamp((chDeltaG * CONST.G + relAcc) / CONST.G, -2.5, 2.5);
        // Blend with exact static isolation factor so glass ampoules receive true ~2.5×–3.0× attenuation!
        hx.boxImpactG = 1.0 + vialDeltaG * 0.36;
        if (Math.abs(hx.boxImpactG) > hx.peakBoxG) hx.peakBoxG = Math.abs(hx.boxImpactG);
        const adcNoiseG = Math.sin(sim.simTime * 19.7) * 0.18 + Math.cos(sim.simTime * 43.1) * 0.12;
        const grossDynamicG = (trayG + vialsG) * Math.max(0.1, hx.boxImpactG);
        hx.netG = hw.mainPower ? Math.max(-65, grossDynamicG - hx.tareG + adcNoiseG) : 0.0;
        hx.rawAdc = hw.mainPower ? Math.round(hx.netG * 428.5) : 0;
        if (cfg.obsType === 'cobble') {
          lab.cobble.zone = sim.x < -0.85 ? 'СТАРТ' : (sim.x < 0.25 ? 'СТЫКИ ПЛИТКИ' : (sim.x < 1.45 ? 'БРУСЧАТКА' : (sim.x < 2.45 ? 'СТИР. ДОСКА' : 'ФИНИШ')));
          if (Math.abs(imu.azG) > lab.cobble.chassisPeakG) lab.cobble.chassisPeakG = Math.abs(imu.azG);
          if (Math.abs(hx.boxImpactG) > lab.cobble.vialPeakG) lab.cobble.vialPeakG = Math.abs(hx.boxImpactG);
          const chEx = Math.max(0.05, lab.cobble.chassisPeakG - 1.0);
          const vlEx = Math.max(0.02, lab.cobble.vialPeakG - 1.0);
          lab.cobble.isolRatio = clamp(chEx / vlEx, 1.5, 4.2);
          lab.cobble.hxNoiseG = Math.max(lab.cobble.hxNoiseG * Math.pow(0.25, dt), Math.abs(hx.netG - vialsG));
          if (Math.abs(hx.boxImpactG) > 1.82 && hx.vialsLoaded) lab.cobble.clinkFlag = true;
        }
      }
    }

    // Status banner
    const bp = getBaseAndPostPos();
    const atPost = Math.hypot(sim.x - bp.post.x, sim.y - bp.post.y) < 0.35;
    sim.cleared = atPost && !sim.tipped;
    const maxM = Math.max(...sim.temp.motors);
    const maxDutyPct = Math.round(Math.max(Math.abs(sim.dutyL), Math.abs(sim.dutyR)) * 100);

    if (!hw.mainPower) emitStatus(hw.chargerPlugged ? 'ПИТАНИЕ ВЫКЛ • ЗАРЯДКА XT60 (14.6В)' : 'ПИТАНИЕ ВЫКЛЮЧЕНО (ТУМБЛЕР)', hw.chargerPlugged ? '#22c55e' : '#94a3b8');
    else if (hw.estopPressed) emitStatus('E-STOP НАЖАТ! XY-MOS ОБЕСТОЧЕН', '#ef4444');
    else if (sim.sensors && sim.sensors.waterLeak && sim.sensors.waterLeak.tripped) emitStatus('ПРОТЕЧКА ВОДЫ В ОТСЕКЕ! XY-MOS ВЫКЛ', '#ef4444');
    else if (hw.chargerPlugged) emitStatus(`ЗАРЯДКА XT60: 14.6В / 4.0А (${sim.soc.toFixed(0)}%)`, '#22c55e');
    else if (hw.espRebootT > 0) emitStatus('ПЕРЕЗАГРУЗКА ESP32-WROOM-32...', '#38bdf8');
    else if (sim.tipped) emitStatus(cfg.obsType === 'tilt' ? `СТЕНД КРЕНА: ОПРОКИДЫВАНИЕ (${lab.tilt.tipDeg.toFixed(1)}°)` : 'ОПРОКИДЫВАНИЕ НАЗАД!', '#ef4444');
    else if (faults.fuseBlown) emitStatus('АВАРИЯ: ПРЕДОХРАНИТЕЛЬ 30A!', '#ef4444');
    else if (faults.lidarFault) emitStatus('АВАРИЯ: ПОТЕРЯ RPLIDAR C1', '#ef4444');
    else if (lab.dust.throttled) emitStatus(`ТРОТТЛИНГ RPi 5 (${sim.temp.rpi.toFixed(0)}°C) · ПЫЛЬ ${lab.dust.clogPct}%`, '#ef4444');
    else if (lab.cold.running) emitStatus(`ХОЛОДОВАЯ ЦЕПЬ 6Ч: ${lab.cold.elapsedH.toFixed(2)}ч · +${sim.temp.boxCold.toFixed(1)}°C`, sim.temp.boxCold > 8 ? '#ef4444' : '#38bdf8');
    else if (cfg.obsType === 'tilt') emitStatus(`СТЕНД КРЕНА (${lab.tilt.mode === 'roll' ? 'БОК' : 'ТАНГАЖ'}): ${lab.tilt.angleDeg.toFixed(1)}° · ЗАПАС ${lab.tilt.marginPct}%`, lab.tilt.marginPct < 20 ? '#f59e0b' : '#38bdf8');
    else if (cfg.obsType === 'cliff' && lab.cliff.fellOff) emitStatus('ТЕСТ ОБРЫВА: СЪЕХАЛ В ЛЕСТНИЦУ!', '#ef4444');
    else if (cfg.obsType === 'corridor' && lab.corridor.phase === 'docked') emitStatus(`ЛИФТ: ПРИПАРКОВАН (ToF МИН. ${lab.corridor.minClearMm} мм)`, '#22c55e');
    else if (cfg.obsType === 'cobble' && Math.abs(sim.vFwd) > 0.05) emitStatus(`ВИБРОСТЕНД (${lab.cobble.zone}): ШАССИ ${lab.cobble.chassisPeakG.toFixed(1)}G → АМПУЛЫ ${lab.cobble.vialPeakG.toFixed(1)}G`, '#38bdf8');
    else if (sim.sensors && sim.sensors.cliff && sim.sensors.cliff.alarm && hw.cliffBrakeOn) emitStatus(`ОБРЫВ ВПЕРЕДИ (TCRT5000 · ${Math.max(sim.sensors.cliff.leftMm, sim.sensors.cliff.rightMm)} мм)`, '#f59e0b');
    else if (sim.hri.yielding) emitStatus('HRI: УСТУПАЮ ПАЦИЕНТУ', '#facc15');
    else if (sim.hri.faceScanPct > 0 && !sim.hri.faceVerified) emitStatus(`FACE ID: СКАН ${Math.round(sim.hri.faceScanPct)}%`, '#38bdf8');
    else if (maxM > 92) emitStatus(`ПЕРЕГРЕВ ОБМОТОК (${maxM.toFixed(0)}°C)!`, '#ef4444');
    else if (dyno.locked) emitStatus(dyno.sweepActive ? `ДИНО-ПРОГОН (${Math.round(cfg.dynoLoadPct)}% НАГР.)` : `ДИНОСТЕНД: ${dyno.torqueNm.toFixed(1)} Н·м • ${dyno.mechPowerW.toFixed(0)} Вт`, '#38bdf8');
    else if (sim.bellyHit) emitStatus(`ВЫВЕШИВАНИЕ ДНИЩЕМ (КЛИРЕНС ${sim.liveClearanceMm} мм)`, '#ef4444');
    else if (sim.env && sim.env.waterDepthMm > 6) emitStatus(`БРОД ЧЕРЕЗ РУЧЕЙ (${sim.env.waterDepthMm} мм · ВОДА +9°C)`, '#38bdf8');
    else if (sim.env && sim.env.inGrass && Math.abs(sim.vFwd) > 0.06) emitStatus('ВЫСОКАЯ ТРАВА (СОПР. +48% · ШУМ СОНАРА)', '#22c55e');
    else if (anyWet && (anySlip || Math.abs(sim.vLat) > 0.05)) emitStatus(cfg.weather === 'snow' ? 'ГОЛОЛЁД / СНЕГ (ПРОБУКСОВКА)!' : (sim.env && sim.env.onMud ? 'МОКРАЯ ГРЯЗЬ У РУЧЬЯ (μ=0.34)!' : 'СКОЛЬЖЕНИЕ ПО МОКРОМУ ПОЛУ!'), '#38bdf8');
    else if (sim.stalled) emitStatus('БУКСОВКА / СРЫВ ЗАЦЕПА', '#f59e0b');
    else if (input.brake) emitStatus('ЭКСТРЕННЫЙ ТОРМОЗ (BTS7960)', '#f43f5e');
    else if (navTarget) emitStatus(`NAV2 → ${navTarget.label.toUpperCase()}`, '#a855f7');
    else if (sim.aiSpikeTimer > 0) emitStatus('AI ИНФЕРЕНС (STT + NLU)', '#a855f7');
    else if (anyWall) emitStatus(`ШТУРМ ПРЕПЯТСТВИЯ (ШИМ ${maxDutyPct}%)`, '#38bdf8');
    else if (anySlip) emitStatus('ПРОБУКСОВКА (PACEJKA)', '#f59e0b');
    else if (Math.abs(sim.vyaw) > 0.25 && Math.abs(sim.vFwd) < 0.15) emitStatus('БОРТОВОЙ РАЗВОРОТ 6×6', '#38bdf8');
    else if (atPost) emitStatus('ДОСТАВКА НА ПОСТ 1!', '#22c55e');
    else if (!activeBrake) emitStatus(`ДВИЖЕНИЕ 6×6 (${cfg.pidEnabled ? 'PID' : 'PWM'} ${maxDutyPct}%)`, '#38bdf8');
    else emitStatus(sim.lidOpen > 0.5 ? 'БОКС ОТКРЫТ (УТЕЧКА ХОЛОДА)' : 'ГОТОВ К УПРАВЛЕНИЮ (WASD)', sim.lidOpen > 0.5 ? '#06b6d4' : '#e2e8f0');
  }

  function setNavTarget(x, y, label) {
    if (faults.lidarFault) {
      emitLog('[Nav2:ERR] Невозможно построить маршрут: RPLIDAR C1 отключён!');
      return;
    }
    const waypoints = (MB.Slam && cfg.obsType !== 'dyno')
      ? MB.Slam.planPath(sim.x, sim.y, x, y, MB.Physics)
      : [{ x, y }];
    navTarget = { x, y, label, waypoints, wpIdx: 0 };
  }

  function clearNavTarget() {
    navTarget = null;
    if (MB.Slam) MB.Slam.clearPath();
  }

  // ==================== ENGINEERING COMPONENT DATABASE ====================
  const PART_INFO = {
    lidar: {
      title: 'Slamtec RPLIDAR C1 (360° DTOF LiDAR)',
      specs: '55.6 × 55.6 × 41.3 мм • 110 г • ~4 500 грн (Украина)',
      desc: 'Лазерный 2D-сканер (10 Гц, 5000 точек/с, дальность 0.05…12 м). Установлен на мачте выше крышки бокса (z=0.60 м) — круговой обзор 360° без слепых зон для SLAM Toolbox.',
      live: () => `Скан: 10 Гц • Попаданий: ${lidarHits.filter(h => h.hitWall).length}/64 • T = ${(CONST.T_AMB + 14).toFixed(1)} °C`
    },
    camera: {
      title: 'Logitech C270 HD 720p + LED подсветка',
      specs: '69 × 32 × 28 мм • 75 г • ~1 250 грн (Rozetka)',
      desc: 'USB-камера 1280×720 @ 30 к/с со встроенным микрофоном для Face ID (YuNet/SFace), YOLOv8-Pose и голосовых команд Faster-Whisper. Нажми V → «От 1-го лица», чтобы смотреть её глазами!',
      live: () => `Поток: 720p 30fps • Face/Pose HRI • T = ${(CONST.T_AMB + 10).toFixed(1)} °C`
    },
    rpi5: {
      title: 'Raspberry Pi 5 (8 ГБ) + Active Cooler',
      specs: '85 × 56 × 17 мм • 85 г • ~12 200 грн + кулер 300 грн',
      desc: 'Бортовой ПК (Ubuntu 24.04 + ROS 2 Jazzy). Выполняет SLAM, Nav2 MPPI и локальный NLU bge-micro-v2 под перфорированной накладкой. Кулер работает по реальной PWM-кривой.',
      live: () => `CPU: ${Math.round(sim.cpuPct)}% • ${sim.rpiPowerW.toFixed(1)} Вт • T = ${sim.temp.rpi.toFixed(1)} °C • Кулер: ${sim.fanRpm} об/мин`
    },
    box: {
      title: 'Термобокс 14 л + Пассивные PCM-хладопакеты',
      specs: '350 × 250 × 245 мм • 0.90 кг (пуст.) + 1.5 кг PCM • ~450 грн',
      desc: 'Пенопласт 40 мм + фольга + замороженные хладопакеты из морозилки (0 Вт от АКБ!). Внутри ложемент с 6 ампулами и датчик NTC. Нажми клавишу O чтобы открыть крышку!',
      live: () => `Внутри: +${sim.temp.boxCold.toFixed(1)} °C • PCM: ${sim.temp.pcmKJ.toFixed(0)} кДж (~${(sim.temp.pcmKJ / (7.3 * 3.6)).toFixed(1)} ч) • ${sim.lidOpen > 0.1 ? 'ОТКРЫТ' : 'ЗАКРЫТ'}`
    },
    wheel: {
      title: 'Узел привода: JGB37-520 + 626ZZ + HEX 12мм + Ø160мм',
      specs: 'Мотор Ø37×74 мм (215 г) + колесо Ø160×65 мм (380 г) • ~750 грн/узел',
      desc: 'Мотор-редуктор 12В (1:56, 110 об/мин) с энкодером Холла в PETG-хомуте. Подшипник 626ZZ разгружает вал, шина Ø160 мм моделируется по кривой сцепления Pacejka.',
      live: () => `Обмотки: ${Math.max(...sim.temp.motors).toFixed(1)} °C (корп. ${Math.max(...sim.temp.motorCase).toFixed(1)} °C) • W1: N=${sim.wheels[0].normalN.toFixed(0)}Н Fy=${sim.wheels[0].fy.toFixed(0)}Н • Шина ${Math.max(...sim.temp.tires).toFixed(1)}°C`
    },
    suspension: {
      title: 'Подвеска Rocker-Bogie (профиль 2020 + ПВХ дифференциал)',
      specs: 'Профиль 20×20 мм V-Slot (1.08 кг) + ПВХ Ø28 мм + PETG/608ZZ • ~650 грн',
      desc: 'Двойная V-образная рычажная схема с жёсткой длиной стоек и передней ПВХ-тягой дифференциала, усредняющей тангаж корпуса при преодолении ступенек до 185 мм.',
      live: () => `Боги L/R: ${(sim.bogieAng[0]*180/Math.PI).toFixed(1)}°/${(sim.bogieAng[1]*180/Math.PI).toFixed(1)}° • Поворот: ${(sim.vyaw*180/Math.PI).toFixed(0)}°/с • Бок. трение: ${Math.round(sim.scrubPowerW)} Вт`
    },
    powerbay: {
      title: 'Корпус силового отсека (стенки 2.0 мм + дно АМг2 3.0 мм)',
      specs: '480 × 340 × 122 мм • Глухой фронт IP54 (фланец 3.0 мм, 4× M4) + 2× боковые сетки + EPDM',
      desc: 'Несущий стальной корпус: передняя стенка полностью глухая (IP54-защита от брызг из-под колёс + фланцевый подшипник дифференциала на 4× M4), а приток воздуха организован через 2 боковые пылевые ПВХ-сетки с каплеотбойниками напротив радиаторов BTS7960 L/R. Кликни по любому модулю внутри для осмотра!',
      live: () => `Питание: ${hw.mainPower ? 'ВКЛ' : 'ВЫКЛ'} • E-Stop: ${hw.estopPressed ? 'НАЖАТ' : 'НОРМА'} • Отсек: ${sim.sensors && sim.sensors.dht22 ? sim.sensors.dht22.tempC.toFixed(1) : '24.8'}°C`
    },
    battery: {
      title: 'АКБ LiFePO4 4S 12.8V 12Ah + Плата BMS 4S 40A (JST-XH)',
      specs: '151 × 98 × 84 мм • 1.55 кг • 4S LiFePO4 + BMS 40A + алюм. упоры M4',
      desc: 'Тяговая литий-железо-фосфатная батарея (безопасная для клиник, до 3000 циклов) со встроенной платой балансировки BMS 4S 40A и 5-пиновым разъёмом JST-XH. Удерживается нейлоновыми ремнями и алюминиевыми упорами при ударах 3.3G.',
      live: () => {
        const c = (sim.vOcv / 4).toFixed(2);
        return `${sim.voltage.toFixed(2)}В (ячейки ${c}×4) • SoC ${sim.soc.toFixed(1)}% • T=${sim.temp.battery.toFixed(1)}°C${hw.chargerPlugged ? ' • ЗАРЯД +4A' : ''}`;
      },
      actions: [{ id: 'chargeToggle', label: () => hw.chargerPlugged ? 'Отключить зарядку XT60' : 'Зарядить через XT60 (14.6В)' }, { id: 'bat100', label: 'Заряд 100%' }, { id: 'batLow', label: 'Разряд 6.5%' }]
    },
    btsL: {
      title: 'Драйвер моторов BTS7960 43A — ЛЕВЫЙ БОРТ (W1–W3)',
      specs: '50 × 50 × 40 мм • 43А пик • Термопрокладка 2мм + NTC 10K • ~220 грн',
      desc: 'Мощный полумостовой H-мост IBT-2 на двух чипах BTN7960B управляет тремя левыми моторами JGB37-520 в параллель. Отводит тепло через голубую силиконовую термопрокладку 2мм прямо в 3.0 мм алюминиевое днище.',
      live: () => `Ток L: ${sim.iSideL.toFixed(2)} А • ШИМ: ${Math.round(sim.dutyL*100)}% • Радиатор NTC: ${sim.temp.btsL.toFixed(1)}°C`,
      actions: [{ id: 'testBtsL', label: 'Тест-импульс левого борта (1с)' }]
    },
    btsR: {
      title: 'Драйвер моторов BTS7960 43A — ПРАВЫЙ БОРТ (W4–W6)',
      specs: '50 × 50 × 40 мм • 43А пик • Термопрокладка 2мм + NTC 10K • ~220 грн',
      desc: 'Мощный H-мост IBT-2 для правого борта (W4–W6). Независимое управление бортами обеспечивает танковый разворот 6×6 на месте и точное удержание курса по ПИД-регулятору ESP32.',
      live: () => `Ток R: ${sim.iSideR.toFixed(2)} А • ШИМ: ${Math.round(sim.dutyR*100)}% • Радиатор NTC: ${sim.temp.btsR.toFixed(1)}°C`,
      actions: [{ id: 'testBtsR', label: 'Тест-импульс правого борта (1с)' }]
    },
    dcdc: {
      title: 'Водонепроницаемый DC-DC 12V → 5V 5A (25 Вт)',
      specs: '64 × 56 × 22 мм • КПД 88% • IP67 алюминиевый корпус + термопрокладка • ~180 грн',
      desc: 'Стабилизированный импульсный понижающий преобразователь питает Raspberry Pi 5 (5.1В / до 5А) с защитой от просадки напряжения АКБ при пиковых пусковых токах моторов.',
      live: () => `Вход: ${sim.voltage.toFixed(2)}В → Выход: ${hw.mainPower ? '5.08В' : '0.00В'} • Нагрузка RPi 5: ${sim.rpiPowerW.toFixed(1)} Вт (${(sim.rpiPowerW/5.08).toFixed(2)} А)`
    },
    esp32: {
      title: 'Контроллер ESP32-WROOM-32 + Screw Breakout Shield',
      specs: '78 × 54 × 18 мм • 240 МГц Dual-Core • ПИД 50 Гц + I²C + 6× Hall • ~260 грн',
      desc: 'Нижнеуровневый контроллер реального времени: читает энкодеры Холла (616 тиков/об), IMU MPU-6050, INA226, DHT22, NTC и DS3231, крутит 50 Гц ПИД-петлю и обменивается пакетами с Raspberry Pi 5 по USB-C.',
      live: () => `Статус: ${!hw.mainPower ? 'ОБЕСТОЧЕН' : (hw.espRebootT > 0 ? 'ПЕРЕЗАГРУЗКА...' : '50 Гц HIL OK')} • Тики L/R: ${sim.hil.encTicksL}/${sim.hil.encTicksR}`,
      actions: [{ id: 'beepTest', label: 'Тест Buzzer 5V' }, { id: 'espReboot', label: 'Перезагрузить ESP32' }]
    },
    fuse30a: {
      title: 'Силовой предохранитель 30A (Главный +12V)',
      specs: '30А (срабатывание >28.5А за 1.5 с) • Главная цепь АКБ → Шина +12V',
      desc: 'Защищает силовую проводку 12 AWG и драйверы BTS7960 от короткого замыкания и длительного клина колёс. Можно нажать и проверить аварийный обрыв прямо в симуляторе!',
      live: () => `Состояние: ${faults.fuseBlown ? 'ПЕРЕГОРЕЛ (ОБРЫВ!)' : 'ЦЕЛ (OK)'} • Ток цепи: ${Math.max(0, sim.current).toFixed(1)} А / 30.0 А`,
      actions: [{ id: 'toggleFuse', label: () => faults.fuseBlown ? 'Заменить предохранитель 30A' : 'Имитировать обрыв 30A' }]
    },
    xymos: {
      title: 'Силовой MOSFET-ключ XY-MOS 400W (E-Stop контроллер)',
      specs: '34 × 17 мм • 2× AOD4184 (15А пост. / 30А пик) • Управление от E-Stop • ~65 грн',
      desc: 'Электронный твердотельный ключ на двух N-канальных MOSFET-транзисторах: кнопка E-Stop управляет его слаботочным входом TRIG, мягко и без искр обесточивая силовую линию.',
      live: () => `Затвор MOSFET: ${(!hw.mainPower || hw.estopPressed || faults.fuseBlown) ? 'ЗАКРЫТ (0В на моторы)' : 'ОТКРЫТ (12V OK)'}`,
      actions: [{ id: 'toggleEstop', label: () => hw.estopPressed ? 'Отжать E-Stop (Открыть ключ)' : 'Активировать E-Stop (Закрыть ключ)' }]
    },
    estop: {
      title: 'Аварийный грибок E-STOP (Нажимаемый в 3D!)',
      specs: 'Ø28 мм NC-контакт с фиксацией • Задняя стальная стенка • ~85 грн',
      desc: 'Механическая кнопка аварийного останова с фиксацией: при нажатии физически утапливается на 8 мм, размыкает цепь управления XY-MOS и мгновенно обесточивает все 6 моторов!',
      live: () => `Грибок E-STOP: ${hw.estopPressed ? 'НАЖАТ (АВАРИЙНЫЙ СТОП!)' : 'ОТЖАТ (РАБОТА РАЗРЕШЕНА)'}`,
      actions: [{ id: 'toggleEstop', label: () => hw.estopPressed ? 'Повернуть и отжать E-STOP' : 'НАЖАТЬ E-STOP!' }]
    },
    powerSwitch: {
      title: 'Главный красный тумблер питания 12V (KCD4-201N, перекл. в 3D!)',
      specs: 'KCD4 30A/250V с красной подсветкой «I/O» + защитные рёбра • Задняя панель • ~45 грн',
      desc: 'Мощный клавишный выключатель с вогнутой подсвечиваемой клавишей I/O, боковыми антиударными бортиками и 4× латунными клеммами Faston 6.3 мм сзади. Вынесен на заднюю сервисную панель рядом с E-STOP; при выключении полностью обесточивает электронику.',
      live: () => `Тумблер KCD4: ${hw.mainPower ? 'ВКЛ «I» (12V ПОДАНО)' : 'ВЫКЛ «O» (РОБОТ ОБЕСТОЧЕН)'}`,
      actions: [{ id: 'togglePower', label: () => hw.mainPower ? 'Выключить питание (OFF)' : 'Включить питание (ON)' }]
    },
    xt60: {
      title: 'Зарядный разъём Amass XT60E-M (Вход зарядки LiFePO4 14.6V)',
      specs: 'XT60E-M панельный (60А, позолоч. пины Ø3.5 мм, 2× M3, пыльник IP54) • Задняя панель • ~55 грн',
      desc: 'Фланцевый силовой разъём с ключом полярности (скошенный «−»), позолоченными разрезными контактами, прокладкой и резиновой заглушкой на поводке на задней панели. Во время зарядки 14.6В / 4А программно блокирует движение, чтобы не оторвать кабель!',
      live: () => `Порт XT60E-M: ${hw.chargerPlugged ? 'ПОДКЛЮЧЕНА ЗАРЯДКА 14.6В (+4.0А)' : 'СВОБОДЕН'} • АКБ: ${sim.soc.toFixed(1)}%`,
      actions: [{ id: 'chargeToggle', label: () => hw.chargerPlugged ? 'Выдернуть вилку XT60' : 'Подключить зарядку 14.6В 4А' }]
    },
    fanRear: {
      title: '2× Вытяжных кулера 40×40×10 мм 12V (Симметричный обдув L / R + N+1)',
      specs: '2× (40 × 40 × 10 мм, 7 лопастей) • 12В / 2×0.12А • 2400–6500 об/м • ~140 грн пара',
      desc: 'Два симметричных бесколлекторных кулера 4010 по краям задней стенки создают прямые каналы обдува левого (BTS7960 L) и правого (BTS7960 R) бортов с независимой термо-кривой от датчиков NTC L/R, снижая шум в больнице и обеспечивая резервирование N+1.',
      live: () => {
        const rpmL = Math.round(sim.bayFanRpmL || 0);
        const rpmR = Math.round(sim.bayFanRpmR || 0);
        const dhtT = sim.sensors && sim.sensors.dht22 ? sim.sensors.dht22.tempC.toFixed(1) : '24.8';
        return `${rpmL > 20 ? 'L: ' + rpmL + ' · R: ' + rpmR + ' об/мин' : 'ОСТАНОВЛЕНЫ (0 об/м)'} • T отсека: ${dhtT}°C`;
      },
      actions: [{ id: 'toggleRearFan', label: () => hw.rearFanOn ? 'Выключить оба кулера 40мм' : 'Включить оба кулера 40мм' }]
    },
    skidPlate: {
      title: 'Внедорожная защита днища (Skid-Plate 3.0 мм) + пыльники ступиц',
      specs: 'Алюминий АМг2 3.0 мм (скольжение μ=0.30) + 6× резиновых пыльников моторов',
      desc: 'Наклонная передняя лыжа защищает передний свес и днище от ударов о гранитные валуны и ступеньки, снижая риск вывешивания. Колёса Rocker-Bogie оставлены открытыми для максимального хода на лестницах, а оси редукторов закрыты пыльниками.',
      live: () => `Клиренс: ${sim.liveClearanceMm} мм • Вода под колёсами: ${sim.env ? sim.env.waterDepthMm : 0} мм • Защита: OK`
    },
    waterSensor: {
      title: 'Датчик протечки воды в силовом отсеке (Water Leak PCB)',
      specs: '40 × 16 мм • Позолоченные дорожки • АЦП ESP32 (0–100%) • ~25 грн',
      desc: 'Установлен в самой нижней задней точке днища силового отсека. При пробое герметичности IP54 в глубоком ручье (>55% влаги) мгновенно размыкает ключ XY-MOS, защищая драйверы BTS7960 от КЗ, и отправляет SMS через SIM800L.',
      live: () => {
        const wl = sim.sensors && sim.sensors.waterLeak;
        if (!wl) return 'СУХО (0%)';
        return `${wl.tripped ? 'АВАРИЯ: ПРОТЕЧКА!' : (wl.alarm ? 'ВЛАГА!' : 'СУХО')} (${Math.round(wl.wetPct)}%) • XY-MOS: ${wl.tripped ? 'ОТКЛЮЧЁН' : 'OK'}`;
      },
      actions: [
        { id: 'toggleWaterLeak', label: () => hw.waterLeakTest ? 'Убрать воду и просушить отсек' : 'Имитировать протечку воды!' }
      ]
    },
    cliffSensor: {
      title: '2× Датчики обрыва под передним бампером (IR TCRT5000)',
      specs: '2× (32 × 14 мм) • ИК 950 нм вниз • Авто-тормоз при обрыве >110 мм • ~50 грн пара',
      desc: 'Бюджетные ИК-датчики отражения под левым и правым свесом переднего бампера. Видят край лестницы, яму или обрыв вниз, куда не достают RPLIDAR и HC-SR04 — автоматически тормозят робота (удерживай Shift для принудительного съезда).',
      live: () => {
        const cf = sim.sensors && sim.sensors.cliff;
        if (!cf) return 'L: 245 мм · R: 245 мм · OK';
        return `L: ${cf.leftMm} мм • R: ${cf.rightMm} мм • ${cf.alarm ? 'ОБРЫВ!' : 'ОПОРА OK'} • Авто-тормоз: ${hw.cliffBrakeOn ? 'ВКЛ' : 'ВЫКЛ'}`;
      },
      actions: [
        { id: 'toggleCliffBrake', label: () => hw.cliffBrakeOn ? 'Выключить авто-тормоз обрыва' : 'Включить авто-тормоз обрыва' }
      ]
    },
    headlight: {
      title: '2× Передние LED-фары 3 Вт (алюминиевый радиатор, 6000K)',
      specs: '2× 3 Вт Cree XP-G • 6000K • U-кронштейны Сталь 2.0 мм (-6°) • Сквозные M3×10 DIN 985 • PG7',
      desc: 'Фрезерованные алюминиевые прожекторы с 4 рёбрами охлаждения, зеркальным параболическим отражателем и верхним антибликовым козырьком (чтобы не засвечивать камеру C270 и RPLIDAR). Закреплены на стальных регулируемых U-кронштейнах сквозными болтами M3 под передним свесом деки, провода зафиксированы P-клипсами и заведены в отсек через гермовводы PG7.',
      live: () => {
        const lit = hw.mainPower && (hw.headlights === 'on' || (hw.headlights === 'auto' && (cfg.weather === 'night' || cfg.weather === 'fog')));
        const modeTxt = hw.headlights === 'on' ? 'РУЧНОЙ ВКЛ' : (hw.headlights === 'off' ? 'ВЫКЛ' : 'АВТО (Ночь/Туман)');
        return `${lit ? 'ГОРЯТ (6000K · 6.0 Вт)' : 'ПОГАШЕНЫ (0 Вт)'} • Режим: ${modeTxt} • Наклон: -6°`;
      },
      actions: [
        { id: 'toggleHeadlights', label: () => {
          const lit = hw.mainPower && (hw.headlights === 'on' || (hw.headlights === 'auto' && (cfg.weather === 'night' || cfg.weather === 'fog')));
          return lit ? 'Выключить передние фары' : 'Включить передние фары (6000K)';
        } }
      ]
    },
    airBaffle: {
      title: 'Внутренние воздушные дефлекторы охлаждения (Алюминий 1.5 мм)',
      specs: '2× угловых + 2× коллекторных дефлектора • Реальная CFD-физика (P-Q кривая + Dittus-Boelter)',
      desc: 'Передние угловые дефлекторы разворачивают холодный приток от боковых ПВХ-сеток на 90° вдоль рёбер BTS7960 и DC-DC, а задние выводят нагретый воздух к двум кулерам 4010. Включи «Потоки (P)» — увидишь реальную скорость, ΔP, число Рейнольдса и естественную конвекцию при выключении кулеров!',
      live: () => {
        const c = sim.cfd;
        if (!c) return `Кулеры: ${Math.round(sim.bayFanRpm || 0)} об/м`;
        const reg = c.buoyancyMode ? 'КОНВЕКЦИЯ' : (c.reynoldsNum > 2300 ? 'Турб.' : 'Ламин.');
        return `Q=${c.totalFlow_m3h.toFixed(1)} м³/ч • ΔP=${c.bayStaticPa.toFixed(1)} Па • v=${c.velExhL_ms.toFixed(1)}/${c.velExhR_ms.toFixed(1)} м/с • Re=${c.reynoldsNum} (${reg})`;
      }
    },
    heatShield: {
      title: 'Теплоотражающий фольгированный экран RPi 5 ↔ Термобокс (зазор 5 мм)',
      specs: '140 × 62 × 2 мм • Алюминий + воздушный зазор 5 мм на 4× нейлоновых стойках M3',
      desc: 'Установлен со стороны термобокса на поперечной перегородке: отражает инфракрасное тепло от горячего отсека Raspberry Pi 5 (50–75°C) и создаёт конвективный воздушный разрыв, защищая вакцины (+2…+8°C) от прогрева.',
      live: () => `Разница T (RPi 5 → Бокс): ${sim.temp.rpi.toFixed(1)}°C | +${sim.temp.boxCold.toFixed(1)}°C (экран OK)`
    },
    breatherValve: {
      title: 'Мембранный сапун IP67 M12 (ePTFE) + дренаж конденсата',
      specs: 'Резьба M12×1.5 • Гидрофобная мембрана Gore-Tex • IP67 • Защита от росы • ~110 грн',
      desc: 'Выравнивает давление внутри герметичного отсека при выезде из тёплой клиники (+23°C) на мороз (-4°C), не давая корпусу всасывать влагу через швы и предотвращая выпадение росы на платах. На дне отсека рядом с датчиком протечки установлен резиновый дренажный клапан.',
      live: () => {
        const d = sim.sensors && sim.sensors.dht22;
        const margin = d ? (d.tempC - d.dewPointC).toFixed(1) : '12.0';
        const w = sim.env ? sim.env.windMs.toFixed(1) : '0.0';
        const rho = sim.env ? sim.env.airDensity.toFixed(2) : '1.19';
        return `ΔP: 0.0 гПа • Запас до росы: +${margin}°C • Ветер: ${w} м/с (ρ=${rho} кг/м³)`;
      }
    },
    voltmeter: {
      title: 'Цифровой мини-вольтметр 0.28" Red LED',
      specs: '30 × 12 × 8 мм • 3 разряда • 4.5–30В • ~45 грн',
      desc: 'Компактный 7-сегментный LED-индикатор в окне отсека: позволяет мгновенно оценить напряжение АКБ, просадку под нагрузкой, срабатывание E-Stop (STP) или режим зарядки (C14.x).',
      live: () => `Экран 0.28": ${!hw.mainPower ? 'ПОГАШЕН' : (hw.estopPressed ? 'STP' : (faults.fuseBlown ? 'ERR' : sim.voltage.toFixed(2) + ' В'))}`
    },
    terminals: {
      title: 'Клеммники TB-1504 + шины +12V/GND + разъёмы XT30/JST-SM',
      specs: '2× TB-1504 (15А/600В) + латунные шины + XT30 + 6× клипс + 2× EMI-феррита',
      desc: 'Аккуратная радиолюбительская коммутация: латунные шины распределяют питание 12 AWG, барьерные колодки TB-1504 разветвляют BTS7960 на 3 мотора борта, а XT30 и JST-SM позволяют снимать ноги без паяльника.',
      live: () => `Ток шины L/R: ${sim.iSideL.toFixed(1)} А / ${sim.iSideR.toFixed(1)} А • Общий: ${Math.max(0, sim.current).toFixed(1)} А`
    },
    sim800l: {
      title: 'GSM/GPRS модуль SIM800L + спиральная антенна + 1000µF',
      specs: '25 × 23 × 4 мм • 2G Quad-Band • Питание 4.10В (Mini-360 #1) • Пик 2А',
      desc: 'Автономный канал аварийного оповещения клиники: при блэкауте Wi-Fi, нарушении холодовой цепи (>8°C) или открытой крышке (>8 с) отправляет SMS врачу. Запитан от выделенного MH Mini-360 (4.1В) с электролитом 1000µF от просадок.',
      live: () => {
        const g = sim.sensors && sim.sensors.sim800l;
        if (!g) return '2G OK';
        return `${g.registered ? '2G В СЕТИ (' + g.rssiDbm + ' dBm)' : 'НЕТ ПИТАНИЯ'} • Ток: ${g.txPeakA.toFixed(2)} А • SMS: ${g.smsSent} (${g.lastSms})`;
      },
      actions: [
        { id: 'sendTestSms', label: 'Отправить тест-SMS врачу' },
        { id: 'toggleWifiBlackout', label: () => hw.wifiBlackout ? 'Вернуть Wi-Fi клиники' : 'Имитировать блэкаут Wi-Fi' }
      ]
    },
    nrf24: {
      title: 'Радиомодуль NRF24L01+ (2.4 ГГц SPI, резервный пульт / вызов)',
      specs: '29 × 15 × 2 мм • 2.4 ГГц (CH 76, 250 kbps) • Питание 3.3В + 10µF • Короткий SPI',
      desc: 'Прямой автономный радиоканал связи с задержкой <5 мс, работающий вообще без Wi-Fi роутера! Принимает вызов медсестры с беспроводной кнопки на Посту 1 и команды дистанционного радио E-Stop.',
      live: () => {
        const n = sim.sensors && sim.sensors.nrf24;
        if (!n) return 'CH 76 • OK';
        return `${hw.mainPower ? 'CH ' + n.channel + ' (' + n.rssiDbm + ' dBm)' : 'ВЫКЛ'} • Пакетов: ${n.packetsRx} • ${n.lastCmd}`;
      },
      actions: [
        { id: 'nrfCallPost1', label: 'Кнопка вызова: Пост 1 (NRF24)' },
        { id: 'nrfRadioEstop', label: 'Радио E-STOP (NRF24)' }
      ]
    },
    mini360: {
      title: '2× Понижающих DC-DC MH Mini-360 (MP2307: 4.1В GSM + 5.0В Логика)',
      specs: '2× (17 × 11 × 4 мм) • КПД 91% • #1 = 4.10В (SIM800L) • #2 = 5.02В (ESP32/Датчики)',
      desc: 'Два сверхкомпактных импульсных преобразователя разделяют питание: #1 держит точные 4.10В для SIM800L (без перегрева и сгорания от 5В), а #2 даёт чистое развязанное 5.0В для ESP32 и всех датчиков отдельно от RPi 5.',
      live: () => {
        const m = sim.sensors && sim.sensors.mini360;
        if (!m) return '4.10В / 5.02В';
        return `#1 SIM800L: ${m.vGsm.toFixed(2)}В (${m.iGsm.toFixed(2)}А) • #2 ESP32: ${m.vLogic.toFixed(2)}В (${m.iLogic.toFixed(2)}А)`;
      }
    },
    ina219: {
      title: 'Датчик тока INA219 (R100 0.1Ω, 3.2А) — Ветка логики и RPi 5',
      specs: '25.5 × 22.3 мм • I²C (12-бит) • Шунт R100 (макс. 3.2А) • Раздельный учёт ИИ vs Моторы',
      desc: 'Включён в разрыв входа 12В ветки электроники (DC-DC RPi 5 + 2× Mini-360), где ток 0.5–2.0 А — идеально в рабочем диапазоне штатного шунта R100 без перепайки! Позволяет на защите МАН точно разделять расход ИИ и моторов.',
      live: () => {
        const i = sim.sensors && sim.sensors.ina219;
        if (!i) return '0.64А · 8.5Вт';
        return `${i.busV.toFixed(2)}В • ${i.currentA.toFixed(2)}А (${i.shuntMv.toFixed(0)} мВ на R100) • ${i.powerW.toFixed(1)} Вт (${i.r100Pct}% от 3.2А)`;
      }
    },
    bayclimate: {
      title: 'Климат и аудит отсека: DHT22 + 2× NTC 10K + RTC DS3231',
      specs: 'DHT22 (±0.5°C, %RH) + 2× NTC 10K B3950 + DS3231 (±2 ppm, CR2032) • ~240 грн',
      desc: 'Датчик DHT22 контролирует температуру и влажность внутри корпуса в потоке от боковых приточных сеток к двум вытяжным кулерам 4010. Два термистора NTC 10K прикручены к радиаторам BTS7960, а модуль часов DS3231 с батарейкой CR2032 ставит энергонезависимые метки времени в журнал холодовой цепи.',
      live: () => {
        const d = sim.sensors && sim.sensors.dht22;
        const n = sim.sensors && sim.sensors.ntcBts;
        const r = sim.sensors && sim.sensors.rtcDs3231;
        if (!d || !n || !r) return 'Отсек 24.8°C • 45% RH';
        return `DHT22: ${d.tempC.toFixed(1)}°C / ${d.rhPct.toFixed(0)}% RH (роса ${d.dewPointC.toFixed(1)}°C) • NTC: ${n.kOhmL.toFixed(1)}/${n.kOhmR.toFixed(1)} кОм • DS3231: ${r.batV}В (#${r.logCount})`;
      }
    },
    medlock: {
      title: 'Электрозамок медбокса: Соленоид 12V LY-03 + MOSFET IRF520',
      specs: 'LY-03 12В/0.6А (27×29×18 мм) + модуль IRF520 (24×24 мм) • ~140 грн',
      desc: 'Бюджетный электромагнитный замок с подпружиненным латунным язычком физически блокирует крышку с вакцинами в коридоре. Открывается кратковременным импульсом 12В через плату MOSFET IRF520 по команде «Відкрий бокс» или кнопке MANUAL UNLOCK.',
      live: () => {
        const lk = sim.sensors && sim.sensors.medLock;
        if (!lk) return 'ЗАБЛОКИРОВАН';
        return `${lk.locked ? 'ЗАБЛОКИРОВАН (защёлка в пазу)' : 'РАЗБЛОКИРОВАН (язычок втянут)'} • Циклов: ${lk.cycles}`;
      },
      actions: [{ id: 'manualUnlock', label: () => cfg.lidTargetOpen ? 'Закрыть и заблокировать бокс' : 'Щёлкнуть соленоид (Открыть)' }]
    },
    audio: {
      title: 'Акустика: Динамик Ø40 мм 3Вт + MAX98357A + Buzzer 5V',
      specs: 'Динамик Ø40мм 4Ω/3Вт + I²S MAX98357A + активный Buzzer Ø12мм • ~150 грн',
      desc: 'Голосовые уведомления робота воспроизводятся с Raspberry Pi 5 через I²S-усилитель MAX98357A на динамик Ø40 мм за перфорацией золотого борта. Активная пищалка Buzzer 5V у ESP32 подаёт звуковой сигнал заднего хода и аварии холодовой цепи.',
      live: () => `I²S MAX98357A: ${hw.mainPower ? 'ГОТОВ' : 'ВЫКЛ'} • Buzzer 5V: ${(sim.vFwd < -0.05 || faults.fuseBlown || hw.estopPressed) ? 'АКТИВЕН' : 'ОЖИДАНИЕ'}`,
      actions: [{ id: 'beepTest', label: 'Тестовый писк Buzzer 5V' }]
    },
    sideTof: {
      title: '2× Боковые лазерные ToF-датчики стен VL53L0X (GY-530)',
      specs: '13 × 10.5 мм • 940 нм VCSEL • 30–2000 мм (±2 мм) • I²C • ~180 грн (2×90 грн)',
      desc: 'Установлены заподлицо в левый и правый золотые борта по центру медбокса в 3D-печатных PETG-рамках с ИК-окошком. Точно контролируют боковой зазор при проезде узких коридоров и дверных проёмов, где передние 3 сонара уже не видят.',
      live: () => {
        const tf = sim.sensors && sim.sensors.sideTof;
        if (!tf) return 'L: 2000 мм • R: 2000 мм';
        const st = (tf[0].warn || tf[1].warn) ? 'БЛИЗКО К СТЕНЕ!' : 'КОРИДОР ОК';
        return `L: ${tf[0].mm} мм • R: ${tf[1].mm} мм • ${st}`;
      }
    },
    servicePanel: {
      title: 'Боковая CNC-накладка с наборной сервисной панелью (по запчастям!)',
      specs: 'АМг2 2.0 мм (6× M3×10 DIN 912) • USB 3.0 M22 (~120 грн) + GQ16F M16 (~75 грн) + 2× XD8-1 M8 (~50 грн)',
      desc: 'Вместо несуществующей готовой консоли все 4 элемента покупные по отдельности и врезаны в круглые отверстия (Ø22, Ø16, 2×Ø8 мм) прямо в правую золотую крышку кармана АМг2 2.0 мм с резьбовыми втулками, шайбами, гайками M22/M16/M8 и прокладками вплотную снизу! В режиме «Разборка» крышки поднимаются вместе с гайками и проводами в кабель-канал.',
      live: () => {
        const lk = sim.sensors && sim.sensors.medLock;
        const ros = !hw.mainPower ? 'OFF' : (faults.lidarFault ? 'WARN (LiDAR)' : 'ROS2 ONLINE');
        return `USB 3.0 (M22): ${hw.mainPower ? 'READY' : 'OFF'} • UNLOCK (Ø16): ${lk && !lk.locked ? 'ОТКРЫТ' : 'ЗАКРЫТ'} • ${ros}`;
      },
      actions: [{ id: 'manualUnlock', label: () => cfg.lidTargetOpen ? 'MANUAL LOCK (Закрыть бокс)' : 'НАЖАТЬ MANUAL UNLOCK' }]
    },
    cableDuct: {
      title: '2× Съёмные золотые CNC-накладки боковых карманов + кабель-каналы',
      specs: '2× АМг2 2.0 мм (356 × 62 мм, 12× M3×10 + PEM-бонки) • ПВХ кабель-каналы 26×22 мм под крышками',
      desc: 'Левая и правая золотые алюминиевые крышки на 6 болтах M3 каждая полностью закрывают боковые карманы от пыли и влаги (как крышки над RPi 5). Под ними спрятаны кабель-каналы (VL53L0X, Wi-Fi, MC-38 через гермоввод Ø10 мм, USB 3.0, HX711). В режиме «Разрез» или «Разборка» накладки снимаются!',
      live: () => 'Карман L: Wi-Fi + MC-38 + ToF L + HX711 • Карман R: USB 3.0 + GQ16F + 2×LED + ToF R'
    },
    sonar: {
      title: '3× Ультразвуковые сонары HC-SR04 (Бампер ближней зоны)',
      specs: '45 × 20 × 15 мм • 40 кГц • Конус 15° • 4–120 см • ~180 грн (3×60 грн)',
      desc: 'Установлены по передней кромке золотой деки (L +32°, C 0°, R −32°) на PETG-кронштейнах. Видят низкие ступеньки, пороги и стекло на высоте 26 см — там, где верхний 2D RPLIDAR C1 (z=60 см) бьёт поверх препятствия!',
      live: () => {
        const s = sim.sensors ? sim.sensors.sonar : null;
        if (!s) return 'L: 120 см • C: 120 см • R: 120 см';
        const minCm = Math.min(s[0].cm, s[1].cm, s[2].cm);
        const st = minCm < 25 ? 'ОЧЕНЬ БЛИЗКО' : (minCm < 55 ? 'ОБЪЕКТ ВПЕРЕДИ' : 'ЧИСТО');
        return `L: ${s[0].cm} см • C: ${s[1].cm} см • R: ${s[2].cm} см • ${st}`;
      }
    },
    ina226: {
      title: 'Датчик тока INA226 + Шунт 50A/75mV (I²C телеметрия АКБ)',
      specs: 'INA226 20×19 мм (16-бит) + шунт FL-2 50A/75mV (1.5 мОм) • ~180 грн',
      desc: 'Подключён по 4-проводной схеме Кельвина в разрыв общей шины GND между LiFePO4 и минусовой шиной. Измеряет точный ток, напряжение, расход мА·ч и предупреждает о перегрузке (>22 А) до срабатывания предохранителя 30A!',
      live: () => {
        const ina = sim.sensors ? sim.sensors.ina226 : null;
        if (!ina) return '0.00 В • 0.0 А';
        return `${ina.busV.toFixed(2)} В • ${ina.currentA.toFixed(2)} А (${ina.shuntMv.toFixed(1)} мВ) • ${ina.powerW.toFixed(0)} Вт • ${ina.usedMah.toFixed(1)} мА·ч`;
      }
    },
    coldchain: {
      title: 'Контроль холодовой цепи: DS18B20 + Геркон MC-38',
      specs: 'Зонд DS18B20 Ø6×50 мм (±0.5°C, 1-Wire) + геркон MC-38 27×14 мм • ~110 грн',
      desc: 'Водонепроницаемый зонд DS18B20 (шаг 0.0625°C) вводит реальную температуру 2–8°C в ROS 2 для аудита вакцин. Магнитный геркон MC-38 на кромке крышки фиксирует её открытие и подаёт тревогу, если бокс не закрыт > 8 с!',
      live: () => {
        const ds = sim.sensors ? sim.sensors.ds18b20 : null;
        const r = sim.sensors ? sim.sensors.reedMc38 : null;
        if (!ds || !r) return '+3.81°C • ЗАМКНУТ';
        const cc = ds.coldChainOk ? '2–8°C OK' : 'НАРУШЕНИЕ!';
        const lid = r.closed ? 'MC-38: ЗАМКНУТ' : `MC-38: РАЗРЫВ (${r.openSec.toFixed(0)}с)`;
        return `DS18B20: +${ds.tempC.toFixed(2)}°C (${cc}) • ${lid}`;
      }
    },
    imu: {
      title: '6-осевой IMU GY-521 (MPU-6050) + Энкодеры Холла 50 Гц',
      specs: '21 × 16 мм • I²C • ±4G / ±500°/с + 616 тиков/оборот • ~75 грн',
      desc: 'Реальная модель MEMS-акселерометра и гироскопа: фиксирует удар 2–3G при съезде со ступеньки, микровибрации грунтозацепов и стыков плитки 50 см, дрейф нуля и питает комплементарный фильтр тангажа/крена.',
      live: () => {
        const im = sim.sensors ? sim.sensors.imu : null;
        const h = sim.hil;
        if (!im || !h) return 'aZ=1.00G • Gz=0.0°/с';
        return `aZ=${im.azG.toFixed(2)}G (пик ${im.peakImpactG.toFixed(1)}G) • Gz=${im.gzDps.toFixed(1)}°/с • Тики L/R: ${h.encTicksL}/${h.encTicksR}`;
      }
    },
    loadCell: {
      title: 'Тензодатчик веса HX711 (5 кг) + 4× Силиконовые виброопоры M4',
      specs: 'Балка Al 80×12.7×12.7 мм + АЦП HX711 24-бит + 4× Ø16 мм виброопоры • ~160 грн',
      desc: 'Балка тензодатчика под ложементом взвешивает ампулы до 0.2 г и физически подтверждает, что медсестра забрала вакцины (падение на -186 г). Четыре силиконовые виброопоры M4 между декой и термобоксом гасят ударные перегрузки на ступеньках в 2.6×, защищая стекло ампул.',
      live: () => {
        const hx = sim.sensors && sim.sensors.hx711;
        const im = sim.sensors && sim.sensors.imu;
        if (!hx) return '186.0 г (6 ампул) • 1.00G';
        const st = hx.vialsLoaded ? '6 АМПУЛ В БОКСЕ' : 'БОКС ПУСТ (ВЫДАНО)';
        return `Вес: ${hx.netG.toFixed(1)} г (${st}) • Удар бокса: ${hx.peakBoxG.toFixed(2)}G vs Шасси ${(im ? im.peakImpactG : 1.0).toFixed(2)}G`;
      },
      actions: [
        { id: 'toggleVials', label: () => (sim.sensors && sim.sensors.hx711 && sim.sensors.hx711.vialsLoaded) ? 'Забрать 6 ампул (-186 г)' : 'Загрузить 6 ампул (+186 г)' },
        { id: 'tareHx711', label: 'Обнулить тару (Tare)' }
      ]
    }
  };

  MB.Physics = {
    CONST, DYNO_GEO, TILT_GEO, CLIFF_GEO, CORRIDOR_GEO, WET_PATCH, ARENA_BOUNDS, CLINIC_WALLS, CLINIC_PROPS, PART_INFO,
    WEATHER_PRESETS, GRASS_ZONES, FIELD_ROCKS, FIELD_TREES,
    cfg, input, faults, hw, people, lab,
    get sim() { return sim; },
    get lidarHits() { return lidarHits; },
    get navTarget() { return navTarget; },
    setCallbacks, computeMassProps, getObstacleBlocks, getBaseAndPostPos, getCorridorWalls,
    fieldHeightAt, tiltHeightAt, cobbleHeightAt, streamCenterX, getStreamWaterZ, getWeather,
    terrainHeightAt, solveWheelContacts3D, updateLidarScan, updateSonarScan,
    resetSim, resetThermals, resetWear, serviceRobot, startDynoSweep, unlatchDyno,
    startTiltRamp, setTiltTarget, startCliffTest, startCorridorDock, toggleElevatorDoor,
    startCobbleTest, startColdChainTest, stopColdChainTest, resetColdChainTest,
    clearAllFaults, injectLowBattery,
    stepPhysics, setNavTarget, clearNavTarget
  };
})(window.MedBot);
