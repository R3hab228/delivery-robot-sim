// DELIVERY ROBOT v1.2 — Multi-Source Physical Acoustic Engine (Load-Coupled Hardware Sounds + Component Stethoscope!)
window.MedBot = window.MedBot || {};

(function (MB) {
  'use strict';

  let ctx = null;
  let enabled = false;
  let focusPartId = null;

  // Multi-source continuous hardware channels
  let motorOsc = null, motorSub = null, motorGain = null;       // 6x JGB37-520 1:56 metal gearbox whine
  let pwmOsc = null, pwmFilter = null, pwmGain = null;          // 2x BTS7960 H-bridge PWM winding whine
  let dcdcOsc = null, dcdcGain = null;                          // DC-DC 12V->5V buck inductor coil whine (~6.15 kHz)
  let rpiFanFilter = null, rpiFanTone = null, rpiFanGain = null;// RPi 5 Active Cooler 30mm blower (0..8000 RPM)
  let bayFanFilter = null, bayFanTone = null, bayFanGain = null;// Rear 40x40x10mm 12V exhaust fan (6500 RPM, 7 blades)
  let lidarOsc = null, lidarLfo = null, lidarGain = null;       // Slamtec RPLIDAR C1 10 Hz (600 RPM) turret hum
  let streamFilter = null, streamGain = null;                   // Mountain stream babble + tire water wading splash
  let grassFilter = null, grassGain = null;                     // Tall alpine grass rustle under 6x6 wheels
  let weatherFilter = null, weatherGain = null;                 // Rainfall patter / alpine mountain wind ambience
  let hydOsc = null, hydSub = null, hydGain = null;             // Hydraulic Tilt-Table pump hum
  let doorFilter = null, doorGain = null;                       // Pneumatic sliding hospital elevator doors

  function initAudio() {
    if (ctx) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ctx = new AC();

    // Shared white/pink airflow noise buffer (2.0 s seamless loop)
    const buf = ctx.createBuffer(1, ctx.sampleRate * 2.0, ctx.sampleRate);
    const data = buf.getChannelData(0);
    let b0 = 0, b1 = 0, b2 = 0;
    for (let i = 0; i < data.length; i++) {
      const w = Math.random() * 2 - 1;
      b0 = 0.997 * b0 + w * 0.029;
      b1 = 0.985 * b1 + w * 0.032;
      b2 = 0.950 * b2 + w * 0.048;
      data[i] = (b0 + b1 + b2 + w * 0.18) * 1.4;
    }

    // 1. 6x JGB37-520 1:56 All-Metal Spur Gearbox + Brush Grit
    motorOsc = ctx.createOscillator();
    motorSub = ctx.createOscillator();
    motorGain = ctx.createGain();
    const motorFilter = ctx.createBiquadFilter();
    motorOsc.type = 'sawtooth';
    motorSub.type = 'triangle';
    motorFilter.type = 'bandpass';
    motorFilter.frequency.value = 640;
    motorFilter.Q.value = 1.7;
    motorGain.gain.value = 0.0;
    motorOsc.connect(motorFilter);
    motorSub.connect(motorFilter);
    motorFilter.connect(motorGain);
    motorGain.connect(ctx.destination);
    motorOsc.start();
    motorSub.start();

    // 2. 2x BTS7960 H-Bridge Audible PWM Switching Whine (load-dependent 1.8..3.8 kHz!)
    pwmOsc = ctx.createOscillator();
    pwmFilter = ctx.createBiquadFilter();
    pwmGain = ctx.createGain();
    pwmOsc.type = 'triangle';
    pwmOsc.frequency.value = 2150;
    pwmFilter.type = 'bandpass';
    pwmFilter.frequency.value = 2400;
    pwmFilter.Q.value = 4.5;
    pwmGain.gain.value = 0.0;
    pwmOsc.connect(pwmFilter);
    pwmFilter.connect(pwmGain);
    pwmGain.connect(ctx.destination);
    pwmOsc.start();

    // 3. DC-DC 12V->5V Buck Inductor Coil Whine (~6.15 kHz, intensifies with RPi 5 AI load!)
    dcdcOsc = ctx.createOscillator();
    dcdcGain = ctx.createGain();
    dcdcOsc.type = 'sine';
    dcdcOsc.frequency.value = 6150;
    dcdcGain.gain.value = 0.0;
    dcdcOsc.connect(dcdcGain);
    dcdcGain.connect(ctx.destination);
    dcdcOsc.start();

    // 4. RPi 5 Active Cooler 30 mm Centrifugal Blower (Airflow + 9-blade BPF whistle!)
    const rpiNoise = ctx.createBufferSource();
    rpiNoise.buffer = buf; rpiNoise.loop = true;
    rpiFanFilter = ctx.createBiquadFilter();
    rpiFanFilter.type = 'bandpass';
    rpiFanFilter.frequency.value = 1100;
    rpiFanFilter.Q.value = 2.4;
    rpiFanTone = ctx.createOscillator();
    rpiFanTone.type = 'sine';
    rpiFanTone.frequency.value = 480;
    const rpiToneGain = ctx.createGain();
    rpiToneGain.gain.value = 0.22;
    rpiFanGain = ctx.createGain();
    rpiFanGain.gain.value = 0.0;
    rpiNoise.connect(rpiFanFilter);
    rpiFanFilter.connect(rpiFanGain);
    rpiFanTone.connect(rpiToneGain);
    rpiToneGain.connect(rpiFanGain);
    rpiFanGain.connect(ctx.destination);
    rpiNoise.start();
    rpiFanTone.start();

    // 5. Rear 40x40x10 mm 12V Brushless Exhaust Fan (6500 RPM, 7-blade 525 Hz hum + PVC intake mesh airflow!)
    const bayNoise = ctx.createBufferSource();
    bayNoise.buffer = buf; bayNoise.loop = true;
    bayFanFilter = ctx.createBiquadFilter();
    bayFanFilter.type = 'bandpass';
    bayFanFilter.frequency.value = 720;
    bayFanFilter.Q.value = 1.6;
    bayFanTone = ctx.createOscillator();
    bayFanTone.type = 'triangle';
    bayFanTone.frequency.value = 525;
    const bayToneGain = ctx.createGain();
    bayToneGain.gain.value = 0.12;
    bayFanGain = ctx.createGain();
    bayFanGain.gain.value = 0.0;
    bayNoise.connect(bayFanFilter);
    bayFanFilter.connect(bayFanGain);
    bayFanTone.connect(bayToneGain);
    bayToneGain.connect(bayFanGain);
    bayFanGain.connect(ctx.destination);
    bayNoise.start();
    bayFanTone.start();

    // 6. Slamtec RPLIDAR C1 10 Hz (600 RPM) Optical Turret Purr (265 Hz spindle modulated at exact 10.0 Hz!)
    lidarOsc = ctx.createOscillator();
    lidarLfo = ctx.createOscillator();
    const lfoDepth = ctx.createGain();
    lidarGain = ctx.createGain();
    lidarOsc.type = 'sine';
    lidarOsc.frequency.value = 265;
    lidarLfo.type = 'sine';
    lidarLfo.frequency.value = 10.0; // Exact 10 Hz scan rotation!
    lfoDepth.gain.value = 28;
    lidarLfo.connect(lfoDepth);
    lfoDepth.connect(lidarOsc.frequency);
    lidarGain.gain.value = 0.0;
    lidarOsc.connect(lidarGain);
    lidarGain.connect(ctx.destination);
    lidarOsc.start();
    lidarLfo.start();

    // 7. Mountain Stream Babble + Wheel Wading Splash
    const streamNoise = ctx.createBufferSource();
    streamNoise.buffer = buf; streamNoise.loop = true;
    streamFilter = ctx.createBiquadFilter();
    streamFilter.type = 'bandpass';
    streamFilter.frequency.value = 920;
    streamFilter.Q.value = 1.1;
    streamGain = ctx.createGain();
    streamGain.gain.value = 0.0;
    streamNoise.connect(streamFilter);
    streamFilter.connect(streamGain);
    streamGain.connect(ctx.destination);
    streamNoise.start();

    // 8. Tall-Grass Rustling Under Wheels
    const grassNoise = ctx.createBufferSource();
    grassNoise.buffer = buf; grassNoise.loop = true;
    grassFilter = ctx.createBiquadFilter();
    grassFilter.type = 'bandpass';
    grassFilter.frequency.value = 2850;
    grassFilter.Q.value = 1.8;
    grassGain = ctx.createGain();
    grassGain.gain.value = 0.0;
    grassNoise.connect(grassFilter);
    grassFilter.connect(grassGain);
    grassGain.connect(ctx.destination);
    grassNoise.start();

    // 9. Weather Ambience (Steady Rainfall Patter / Alpine Wind)
    const wthNoise = ctx.createBufferSource();
    wthNoise.buffer = buf; wthNoise.loop = true;
    weatherFilter = ctx.createBiquadFilter();
    weatherFilter.type = 'bandpass';
    weatherFilter.frequency.value = 1600;
    weatherFilter.Q.value = 0.7;
    weatherGain = ctx.createGain();
    weatherGain.gain.value = 0.0;
    wthNoise.connect(weatherFilter);
    weatherFilter.connect(weatherGain);
    weatherGain.connect(ctx.destination);
    wthNoise.start();

    // 10. Hydraulic Tilt-Table Industrial Pump Hum (116 Hz + 232 Hz filtered saw/triangle)
    hydOsc = ctx.createOscillator();
    hydSub = ctx.createOscillator();
    const hydFilter = ctx.createBiquadFilter();
    hydGain = ctx.createGain();
    hydOsc.type = 'sawtooth'; hydOsc.frequency.value = 116;
    hydSub.type = 'triangle'; hydSub.frequency.value = 232;
    hydFilter.type = 'lowpass'; hydFilter.frequency.value = 340;
    hydGain.gain.value = 0.0;
    hydOsc.connect(hydFilter); hydSub.connect(hydFilter);
    hydFilter.connect(hydGain); hydGain.connect(ctx.destination);
    hydOsc.start(); hydSub.start();

    // 11. Pneumatic Sliding Hospital Elevator Door Rumble
    const doorNoise = ctx.createBufferSource();
    doorNoise.buffer = buf; doorNoise.loop = true;
    doorFilter = ctx.createBiquadFilter();
    doorFilter.type = 'bandpass'; doorFilter.frequency.value = 380; doorFilter.Q.value = 1.9;
    doorGain = ctx.createGain(); doorGain.gain.value = 0.0;
    doorNoise.connect(doorFilter); doorFilter.connect(doorGain); doorGain.connect(ctx.destination);
    doorNoise.start();
  }

  function ensureCtx() {
    initAudio();
    if (ctx && ctx.state === 'suspended') ctx.resume();
    return ctx;
  }

  function setEnabled(on) {
    enabled = on;
    if (on) {
      ensureCtx();
    } else if (ctx && motorGain) {
      const now = ctx.currentTime;
      [motorGain, pwmGain, dcdcGain, rpiFanGain, bayFanGain, lidarGain, streamGain, grassGain, weatherGain, hydGain, doorGain].forEach(g => {
        if (g) g.gain.setTargetAtTime(0, now, 0.04);
      });
    }
  }

  function setFocusPart(partId) {
    focusPartId = partId || null;
  }

  let lastThumpT = 0, lastClunkT = 0, lastRevBeepT = 0;

  function playThump(intensity) {
    if (!enabled || !ctx) return;
    const now = ctx.currentTime;
    if (now - lastThumpT < 0.14) return;
    lastThumpT = now;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = 'sine';
    o.frequency.setValueAtTime(115, now);
    o.frequency.exponentialRampToValueAtTime(34, now + 0.11);
    const amp = Math.min(0.18, 0.05 + intensity * 0.08);
    g.gain.setValueAtTime(amp, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.13);
    o.connect(g); g.connect(ctx.destination);
    o.start(now); o.stop(now + 0.14);
  }

  function playClunk(intensity) {
    if (!enabled || !ctx) return;
    const now = ctx.currentTime;
    if (now - lastClunkT < 0.12) return;
    lastClunkT = now;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = 'triangle';
    o.frequency.setValueAtTime(420 + intensity * 180, now);
    o.frequency.exponentialRampToValueAtTime(140, now + 0.032);
    g.gain.setValueAtTime(Math.min(0.06, 0.02 + intensity * 0.035), now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.038);
    o.connect(g); g.connect(ctx.destination);
    o.start(now); o.stop(now + 0.042);
  }

  function focusMul(matchIds) {
    if (!focusPartId) return 1.0;
    return matchIds.indexOf(focusPartId) >= 0 ? 2.6 : 0.48;
  }

  function update(sim) {
    if (!enabled || !ctx || !motorGain) return;
    const now = ctx.currentTime;
    const P = MB.Physics;
    const hw = P && P.hw ? P.hw : { mainPower: true, estopPressed: false, rearFanOn: true };
    const faults = P ? P.faults : {};
    const pwrOn = hw.mainPower;

    // 1. 6x JGB37-520 Metal Gearbox Whine
    let avgOmega = 0;
    for (let i = 0; i < 6; i++) avgOmega += Math.abs(sim.wheels[i].omega);
    avgOmega /= 6;
    const driveI = Math.max(0, (sim.iSideL || 0) + (sim.iSideR || 0));
    const maxDuty = Math.max(Math.abs(sim.dutyL || 0), Math.abs(sim.dutyR || 0));
    const mFreq = 112 + avgOmega * 56 + driveI * 4.5;
    motorOsc.frequency.setTargetAtTime(mFreq, now, 0.03);
    motorSub.frequency.setTargetAtTime(mFreq * 0.5, now, 0.03);
    const mVol = pwrOn ? Math.min(0.085, (avgOmega * 0.0044 + driveI * 0.0018) * focusMul(['wheel', 'btsL', 'btsR'])) : 0;
    motorGain.gain.setTargetAtTime(mVol, now, 0.04);

    // 2. 2x BTS7960 H-Bridge Audible PWM Whine (scales with real PWM duty + motor current!)
    const pwmActive = pwrOn && !hw.estopPressed && !faults.fuseBlown && (maxDuty > 0.03 || driveI > 0.4);
    const pwmFreq = 1920 + maxDuty * 1450 + driveI * 35;
    pwmOsc.frequency.setTargetAtTime(pwmFreq, now, 0.04);
    pwmFilter.frequency.setTargetAtTime(pwmFreq, now, 0.04);
    const pwmVol = pwmActive ? Math.min(0.032, (0.0018 + driveI * 0.00085 + maxDuty * 0.0045) * focusMul(['btsL', 'btsR', 'xymos', 'terminals'])) : 0;
    pwmGain.gain.setTargetAtTime(pwmVol, now, 0.04);

    // 3. DC-DC 12V->5V Buck Inductor Coil Whine (subtle 6.15 kHz, shifts with RPi 5 power draw!)
    const rpiW = sim.rpiPowerW || 4.0;
    dcdcOsc.frequency.setTargetAtTime(5950 + rpiW * 45, now, 0.08);
    const dcdcVol = pwrOn ? Math.min(0.016, (0.0007 + (rpiW / 14) * 0.0018) * focusMul(['dcdc', 'mini360', 'esp32'])) : 0;
    dcdcGain.gain.setTargetAtTime(dcdcVol, now, 0.08);

    // 4. RPi 5 Active Cooler 30 mm Blower (0 / 3000 / 5000 / 8000 RPM + Dust Clogging Backpressure Strain!)
    const lab = P && P.lab ? P.lab : null;
    const dustFrac = (lab && lab.dust) ? (lab.dust.clogPct / 100.0) : 0;
    const fanNorm = pwrOn ? (sim.fanRpm || 0) / 8000 : 0;
    rpiFanFilter.frequency.setTargetAtTime((650 + fanNorm * 1450) * (1.0 + dustFrac * 0.34), now, 0.09);
    rpiFanTone.frequency.setTargetAtTime(Math.max(120, ((sim.fanRpm || 0) / 60) * 9 * (1.0 + dustFrac * 0.16)), now, 0.09);
    const rpiVol = fanNorm > 0.01 ? Math.min(0.042, fanNorm * (0.018 + dustFrac * 0.010) * focusMul(['rpi5'])) : 0;
    rpiFanGain.gain.setTargetAtTime(rpiVol, now, 0.09);

    // 5. Rear 40x40x10 mm 12V Brushless Exhaust Fan (Real 2400..6500 RPM + Dust-Clogged Static Vacuum Acoustic Strain!)
    const bayRpm = sim.bayFanRpm || 0;
    const bayNorm = Math.min(1.15, bayRpm / 6500.0);
    if (bayFanTone && bayFanFilter) {
      const bpfHz = Math.max(90, (bayRpm / 60.0) * 7.0 * (1.0 + dustFrac * 0.18));
      bayFanTone.frequency.setTargetAtTime(bpfHz, now, 0.06);
      bayFanFilter.frequency.setTargetAtTime((420 + bayNorm * 580) * (1.0 + dustFrac * 0.38), now, 0.06);
    }
    const bayVol = bayRpm > 80 ? Math.min(0.042, (0.002 + bayNorm * (0.0082 + dustFrac * 0.006)) * focusMul(['fanRear', 'bayclimate', 'powerbay'])) : 0;
    bayFanGain.gain.setTargetAtTime(bayVol, now, 0.07);

    // 6. Slamtec RPLIDAR C1 10 Hz Optical Turret Hum
    const lidarOn = pwrOn && !faults.lidarFault;
    const lidarVol = lidarOn ? Math.min(0.022, 0.0038 * focusMul(['lidar'])) : 0;
    lidarGain.gain.setTargetAtTime(lidarVol, now, 0.08);

    // 6b. Nature & Weather Ambience (Mountain Stream + Wading Splash, Tall Grass Rustle, Rain/Wind!)
    const env = sim.env || { waterDepthMm: 0, inGrass: false, streamDist: 9.9 };
    const spd = Math.hypot(sim.vFwd || 0, sim.vLat || 0);
    const cfg = P ? P.cfg : { obsType: 'clinic', weather: 'sun' };
    if (streamGain && streamFilter) {
      const prox = cfg.obsType === 'field' ? Math.max(0, 1.0 - env.streamDist / 2.2) : 0;
      const splash = (env.waterDepthMm > 4 && spd > 0.04) ? Math.min(0.042, spd * 0.055) : 0;
      streamFilter.frequency.setTargetAtTime(splash > 0.005 ? 1450 : (720 + Math.sin(now * 2.3) * 140), now, 0.08);
      streamGain.gain.setTargetAtTime(prox * 0.012 + splash, now, 0.08);
    }
    if (grassGain) {
      const gVol = (env.inGrass && spd > 0.04) ? Math.min(0.028, spd * 0.042) : 0;
      grassGain.gain.setTargetAtTime(gVol, now, 0.06);
    }
    if (weatherGain && weatherFilter) {
      let wVol = 0, wFreq = 420;
      if (cfg.weather === 'rain') { wVol = 0.018; wFreq = 1850; }
      else if (cfg.weather === 'snow') { wVol = 0.011; wFreq = 360 + Math.sin(now * 0.6) * 80; }
      else if (cfg.weather === 'fog' || cfg.obsType === 'field') { wVol = 0.006; wFreq = 320 + Math.sin(now * 0.4) * 60; }
      weatherFilter.frequency.setTargetAtTime(wFreq, now, 0.15);
      weatherGain.gain.setTargetAtTime(wVol, now, 0.15);
    }

    // 7. Automatic Reverse Warning Buzzer (5V piezo beep while backing up!) + 6-Test Real Hardware Acoustic Triggers!
    if (pwrOn && sim.vFwd < -0.07 && now - lastRevBeepT > 0.65) {
      lastRevBeepT = now;
      playBuzzerAlert(1);
    }
    if (lab) {
      if (hydGain) {
        const hFlow = (cfg.obsType === 'tilt' && lab.tilt) ? lab.tilt.hydraulicFlow : 0;
        hydGain.gain.setTargetAtTime(hFlow > 0.05 ? 0.036 * hFlow : 0, now, 0.05);
      }
      if (doorGain) {
        const dMov = (cfg.obsType === 'corridor' && lab.corridor && lab.corridor.doorMoving);
        doorGain.gain.setTargetAtTime(dMov ? 0.026 : 0, now, 0.06);
      }
      if (lab.corridor && lab.corridor.chimeFlag) {
        lab.corridor.chimeFlag = false;
        playElevatorChime();
      }
      if (lab.cliff && lab.cliff.alarmSoundFlag) {
        lab.cliff.alarmSoundFlag = false;
        playCliffAlarm();
      }
      if (lab.cobble) {
        if (lab.cobble.thumpFlag > 0.35) {
          playThump(lab.cobble.thumpFlag * 0.72);
          lab.cobble.thumpFlag = 0;
        }
        if (lab.cobble.clinkFlag) {
          lab.cobble.clinkFlag = false;
          playGlassClink();
        }
      }
      if (lab.cold && lab.cold.breachSoundFlag) {
        lab.cold.breachSoundFlag = false;
        playBuzzerAlert(3);
      }
      if (lab.dust && lab.dust.throttleSoundFlag) {
        lab.dust.throttleSoundFlag = false;
        playBuzzerAlert(2);
      }
    }

    if (sim.impactG > 1.55) playThump(sim.impactG - 1.0);
    if (sim.lashClunk > 0.28) playClunk(sim.lashClunk);
  }

  function playClick(pitch) {
    if (!enabled || !ctx) return;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = 'sine';
    o.frequency.value = pitch || 520;
    g.gain.setValueAtTime(0.04, ctx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.08);
    o.connect(g); g.connect(ctx.destination);
    o.start(); o.stop(ctx.currentTime + 0.09);
  }

  function playEstopClick(pressed) {
    const c = ensureCtx(); if (!c) return;
    const now = c.currentTime;
    const o = c.createOscillator(), g = c.createGain();
    o.type = 'triangle';
    o.frequency.setValueAtTime(pressed ? 240 : 380, now);
    o.frequency.exponentialRampToValueAtTime(pressed ? 62 : 130, now + 0.075);
    g.gain.setValueAtTime(0.22, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.085);
    o.connect(g); g.connect(c.destination);
    o.start(now); o.stop(now + 0.09);
    const o2 = c.createOscillator(), g2 = c.createGain();
    o2.type = 'square';
    o2.frequency.setValueAtTime(pressed ? 1180 : 1520, now + 0.015);
    o2.frequency.exponentialRampToValueAtTime(420, now + 0.045);
    g2.gain.setValueAtTime(0.06, now + 0.015);
    g2.gain.exponentialRampToValueAtTime(0.0001, now + 0.05);
    o2.connect(g2); g2.connect(c.destination);
    o2.start(now + 0.015); o2.stop(now + 0.055);
  }

  function playSwitchToggle(on) {
    const c = ensureCtx(); if (!c) return;
    const now = c.currentTime;
    const o = c.createOscillator(), g = c.createGain();
    o.type = 'square';
    o.frequency.setValueAtTime(on ? 1650 : 1120, now);
    o.frequency.exponentialRampToValueAtTime(on ? 540 : 360, now + 0.030);
    g.gain.setValueAtTime(0.09, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.034);
    o.connect(g); g.connect(c.destination);
    o.start(now); o.stop(now + 0.038);
  }

  function playSolenoidSnap(unlock) {
    const c = ensureCtx(); if (!c) return;
    const now = c.currentTime;
    const o = c.createOscillator(), g = c.createGain();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(unlock ? 1480 : 920, now);
    o.frequency.exponentialRampToValueAtTime(unlock ? 310 : 220, now + 0.045);
    g.gain.setValueAtTime(0.14, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.052);
    o.connect(g); g.connect(c.destination);
    o.start(now); o.stop(now + 0.055);
  }

  function playBootBeep() {
    const c = ensureCtx(); if (!c) return;
    const now = c.currentTime;
    [[0.04, 2400, 0.07], [0.15, 3150, 0.09]].forEach(([dt, freq, dur]) => {
      const o = c.createOscillator(), g = c.createGain();
      o.type = 'square';
      o.frequency.setValueAtTime(freq, now + dt);
      g.gain.setValueAtTime(0.055, now + dt);
      g.gain.setValueAtTime(0.055, now + dt + dur * 0.8);
      g.gain.exponentialRampToValueAtTime(0.0001, now + dt + dur);
      o.connect(g); g.connect(c.destination);
      o.start(now + dt); o.stop(now + dt + dur + 0.01);
    });
  }

  function playBuzzerAlert(count) {
    const c = ensureCtx(); if (!c) return;
    const now = c.currentTime;
    const n = count || 2;
    for (let i = 0; i < n; i++) {
      const t0 = now + i * 0.13;
      const o = c.createOscillator(), g = c.createGain();
      o.type = 'square';
      o.frequency.setValueAtTime(2750, t0);
      g.gain.setValueAtTime(0.06, t0);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.085);
      o.connect(g); g.connect(c.destination);
      o.start(t0); o.stop(t0 + 0.09);
    }
  }

  function playFusePop() {
    const c = ensureCtx(); if (!c) return;
    const now = c.currentTime;
    const o = c.createOscillator(), g = c.createGain();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(2200, now);
    o.frequency.exponentialRampToValueAtTime(95, now + 0.065);
    g.gain.setValueAtTime(0.18, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.072);
    o.connect(g); g.connect(c.destination);
    o.start(now); o.stop(now + 0.075);
  }

  // Authentic SIM800L 2G GSM 217 Hz TDMA transmission micro-burst!
  function playGsmBurst() {
    const c = ensureCtx(); if (!c) return;
    const now = c.currentTime;
    [0.0, 0.09, 0.18, 0.34, 0.43].forEach(dt => {
      const o = c.createOscillator(), g = c.createGain();
      o.type = 'sawtooth';
      o.frequency.setValueAtTime(217, now + dt);
      g.gain.setValueAtTime(0.028, now + dt);
      g.gain.exponentialRampToValueAtTime(0.0001, now + dt + 0.055);
      o.connect(g); g.connect(c.destination);
      o.start(now + dt); o.stop(now + dt + 0.06);
    });
  }

  // Authentic Hospital Elevator Two-Tone Arrival Chime (Ding-Dong: A5 880 Hz -> E5 659 Hz!)
  function playElevatorChime() {
    if (!enabled || !ctx) return;
    const now = ctx.currentTime;
    [[0.0, 880, 0.42], [0.24, 659.25, 0.62]].forEach(([dt, freq, dur]) => {
      const o = ctx.createOscillator(), o2 = ctx.createOscillator(), g = ctx.createGain();
      o.type = 'sine'; o.frequency.setValueAtTime(freq, now + dt);
      o2.type = 'triangle'; o2.frequency.setValueAtTime(freq * 2.0, now + dt);
      const g2 = ctx.createGain(); g2.gain.value = 0.14;
      g.gain.setValueAtTime(0.085, now + dt);
      g.gain.exponentialRampToValueAtTime(0.0001, now + dt + dur);
      o.connect(g); o2.connect(g2); g2.connect(g); g.connect(ctx.destination);
      o.start(now + dt); o.stop(now + dt + dur + 0.02);
      o2.start(now + dt); o2.stop(now + dt + dur + 0.02);
    });
  }

  // Urgent TCRT5000 Cliff-Edge Descending Piezo Double-Beep + Brief Tire Brake Chirp
  function playCliffAlarm() {
    if (!enabled || !ctx) return;
    const now = ctx.currentTime;
    [[0.0, 2950, 0.09], [0.12, 2150, 0.11]].forEach(([dt, freq, dur]) => {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.type = 'square';
      o.frequency.setValueAtTime(freq, now + dt);
      g.gain.setValueAtTime(0.075, now + dt);
      g.gain.exponentialRampToValueAtTime(0.0001, now + dt + dur);
      o.connect(g); g.connect(ctx.destination);
      o.start(now + dt); o.stop(now + dt + dur + 0.01);
    });
  }

  // Subtle Borosilicate Vaccine Glass Vial Clink (triggers only if excessive >1.82G reaches vials!)
  let lastClinkT = 0;
  function playGlassClink() {
    if (!enabled || !ctx) return;
    const now = ctx.currentTime;
    if (now - lastClinkT < 0.28) return;
    lastClinkT = now;
    [3680, 5140].forEach((freq, idx) => {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.type = 'sine'; o.frequency.setValueAtTime(freq, now);
      g.gain.setValueAtTime(idx === 0 ? 0.032 : 0.018, now);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 0.065);
      o.connect(g); g.connect(ctx.destination);
      o.start(now); o.stop(now + 0.07);
    });
  }

  MB.Audio = {
    setEnabled, setFocusPart, update, playClick,
    playEstopClick, playSwitchToggle, playSolenoidSnap,
    playBootBeep, playBuzzerAlert, playFusePop, playGsmBurst,
    playElevatorChime, playCliffAlarm, playGlassClink,
    isEnabled: () => enabled
  };
})(window.MedBot);
