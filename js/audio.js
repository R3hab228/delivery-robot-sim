// DELIVERY ROBOT v1.2 — Procedural Web Audio Synthesizer (JGB37-520 Motor Whine + RPi 5 Fan)
window.MedBot = window.MedBot || {};

(function (MB) {
  'use strict';

  let ctx = null;
  let motorOsc = null, motorSub = null, motorGain = null;
  let fanFilter = null, fanGain = null;
  let enabled = false;

  function initAudio() {
    if (ctx) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ctx = new AC();

    // DC Geared Motor PWM + Gearbox Whine
    motorOsc = ctx.createOscillator();
    motorSub = ctx.createOscillator();
    motorGain = ctx.createGain();
    const motorFilter = ctx.createBiquadFilter();
    motorOsc.type = 'sawtooth';
    motorSub.type = 'triangle';
    motorFilter.type = 'bandpass';
    motorFilter.frequency.value = 620;
    motorFilter.Q.value = 1.6;
    motorGain.gain.value = 0.0;
    motorOsc.connect(motorFilter);
    motorSub.connect(motorFilter);
    motorFilter.connect(motorGain);
    motorGain.connect(ctx.destination);
    motorOsc.start();
    motorSub.start();

    // RPi 5 Active Cooler Fan Airflow Hum (Filtered Noise)
    const buf = ctx.createBuffer(1, ctx.sampleRate * 1.5, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    const noise = ctx.createBufferSource();
    noise.buffer = buf;
    noise.loop = true;
    fanFilter = ctx.createBiquadFilter();
    fanFilter.type = 'bandpass';
    fanFilter.frequency.value = 950;
    fanFilter.Q.value = 2.0;
    fanGain = ctx.createGain();
    fanGain.gain.value = 0.0;
    noise.connect(fanFilter);
    fanFilter.connect(fanGain);
    fanGain.connect(ctx.destination);
    noise.start();
  }

  function setEnabled(on) {
    enabled = on;
    if (on) {
      initAudio();
      if (ctx && ctx.state === 'suspended') ctx.resume();
    } else if (ctx && motorGain && fanGain) {
      motorGain.gain.setTargetAtTime(0, ctx.currentTime, 0.04);
      fanGain.gain.setTargetAtTime(0, ctx.currentTime, 0.05);
    }
  }

  let lastThumpT = 0, lastClunkT = 0;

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

  function update(sim) {
    if (!enabled || !ctx || !motorGain) return;
    const now = ctx.currentTime;
    let avgOmega = 0;
    for (let i = 0; i < 6; i++) avgOmega += Math.abs(sim.wheels[i].omega);
    avgOmega /= 6;
    const loadI = Math.max(0, sim.current - 1.0);
    const freq = 110 + avgOmega * 52 + loadI * 5;
    motorOsc.frequency.setTargetAtTime(freq, now, 0.03);
    motorSub.frequency.setTargetAtTime(freq * 0.5, now, 0.03);
    const mVol = Math.min(0.065, (avgOmega * 0.004 + loadI * 0.0022));
    motorGain.gain.setTargetAtTime(mVol, now, 0.04);

    const fanNorm = (sim.fanRpm || 0) / 8000;
    fanFilter.frequency.setTargetAtTime(600 + fanNorm * 1200, now, 0.1);
    fanGain.gain.setTargetAtTime(fanNorm * 0.018, now, 0.1);

    if (sim.impactG > 1.55) playThump(sim.impactG - 1.0);
    if (sim.lashClunk > 0.28) playClunk(sim.lashClunk);
  }

  function ensureCtx() {
    initAudio();
    if (ctx && ctx.state === 'suspended') ctx.resume();
    return ctx;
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

  // Heavy industrial E-Stop mushroom push / twist-release latch click!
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
    // Secondary metallic latch snap
    const o2 = c.createOscillator(), g2 = c.createGain();
    o2.type = 'square';
    o2.frequency.setValueAtTime(pressed ? 1180 : 1520, now + 0.015);
    o2.frequency.exponentialRampToValueAtTime(420, now + 0.045);
    g2.gain.setValueAtTime(0.06, now + 0.015);
    g2.gain.exponentialRampToValueAtTime(0.0001, now + 0.05);
    o2.connect(g2); g2.connect(c.destination);
    o2.start(now + 0.015); o2.stop(now + 0.055);
  }

  // Crisp KCD1 red rocker switch snap!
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

  // Sharp metallic electromagnetic snap of 12V LY-03 solenoid lock!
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

  // Authentic active 5V piezo buzzer double-beep on ESP32 boot!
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

  // Active 5V piezo buzzer alert / test chirp!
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

  // Sharp electrical arc/pop when 30A fuse blows!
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

  MB.Audio = {
    setEnabled, update, playClick,
    playEstopClick, playSwitchToggle, playSolenoidSnap,
    playBootBeep, playBuzzerAlert, playFusePop,
    isEnabled: () => enabled
  };
})(window.MedBot);
