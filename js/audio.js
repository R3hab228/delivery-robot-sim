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

  MB.Audio = { setEnabled, update, playClick, isEnabled: () => enabled };
})(window.MedBot);
