// Órbita Neon — Módulo de áudio (Web Audio API: amostras externas + motores sintetizados)
// Fase 1: amostras extraídas para ./assets/audio/ com API integralmente preservada para a Fase 3.

import { AUDIO_PATHS } from './config.js';

export const Sound = (function () {
  let ctx = null, master = null, noiseBuf = null, droneGain = null, muted = false;

  // SFX desenhados a partir da cena da nave (48 kHz, pico -1 dBFS): laser = WAV, os longos = MP3
  const SFX_CFG = {
    laser: { gain: -6.0, gj: 1.5, pj: 1.5, minGap: 0.025 },
    emp: { gain: -2.0, gj: 1.0, pj: 0.5, minGap: 0.08 },
    thruster: { gain: -3.0, gj: 0.8, pj: 1.0, minGap: 0.5 },
    hull: { gain: -7.0, gj: 0.8, pj: 0.5, minGap: 0.15 },
  };
  const bufs = { laser: null, emp: null, thruster: null, hull: null };
  const lastAt = { laser: -9, emp: -9, thruster: -9, hull: -9 };
  let loading = false;

  // Tira o silêncio de padding do codificador nas duas pontas (corte no zero)
  function trimDecoded(buf) {
    const chs = [];
    for (let c = 0; c < buf.numberOfChannels; c++) chs.push(buf.getChannelData(c));
    const n = buf.length, thr = 1e-4;
    const env = (i) => {
      let m = 0;
      for (let c = 0; c < chs.length; c++) {
        const v = Math.abs(chs[c][i]);
        if (v > m) m = v;
      }
      return m;
    };
    let a = 0, b = n - 1;
    while (a < n && env(a) < thr) a++;
    while (b > a && env(b) < thr) b--;
    if (a <= 1 && b >= n - 2) return buf;
    a = Math.max(0, a - 1);
    b = Math.min(n - 1, b + 1);
    const out = ctx.createBuffer(chs.length, b - a + 1, buf.sampleRate);
    for (let c = 0; c < chs.length; c++) out.copyToChannel(chs[c].subarray(a, b + 1), c);
    return out;
  }

  function loadSamples() {
    if (loading || !ctx) return;
    loading = true;
    Object.keys(AUDIO_PATHS).forEach((key) => {
      fetch(AUDIO_PATHS[key])
        .then((res) => (res.ok ? res.arrayBuffer() : null))
        .then((ab) => {
          if (!ab || !ctx) return;
          ctx.decodeAudioData(
            ab,
            (decoded) => {
              try { bufs[key] = trimDecoded(decoded); } catch (e) { bufs[key] = decoded; }
            },
            () => {}
          );
        })
        .catch(() => {});
    });
  }

  function play(name, opt) {
    if (!ctx || muted) return;
    const b = bufs[name];
    if (!b) return;
    const cfg = SFX_CFG[name], now = ctx.currentTime;
    if (now - lastAt[name] < cfg.minGap) return;
    lastAt[name] = now;
    const gdb = cfg.gain + (opt && opt.gainDb !== undefined ? opt.gainDb : 0) + (Math.random() * 2 - 1) * cfg.gj;
    const semis = (opt && opt.pitch !== undefined ? opt.pitch : 0) + (Math.random() * 2 - 1) * cfg.pj;
    const s = ctx.createBufferSource();
    s.buffer = b;
    s.playbackRate.value = Math.pow(2, semis / 12);
    const g = ctx.createGain();
    g.gain.value = Math.pow(10, gdb / 20);
    s.connect(g).connect(master);
    s.start(now);
  }

  function init() {
    if (ctx) {
      if (ctx.state === 'suspended') ctx.resume();
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    try { ctx = new AC({ sampleRate: 48000 }); } catch (e) { ctx = new AC(); } // mantém os stems a 48 kHz
    master = ctx.createGain();
    master.gain.value = muted ? 0 : 0.5;
    master.connect(ctx.destination);
    const len = Math.floor(ctx.sampleRate * 1.2);
    noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;

    // Zumbido grave do buraco negro
    droneGain = ctx.createGain();
    droneGain.gain.value = 0.0;
    droneGain.connect(master);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 170;
    lp.Q.value = 2;
    lp.connect(droneGain);
    [43.5, 44.1, 65.2].forEach((f, i) => {
      const o = ctx.createOscillator();
      o.type = i === 2 ? 'triangle' : 'sawtooth';
      o.frequency.value = f;
      const g = ctx.createGain();
      g.gain.value = i === 2 ? 0.14 : 0.3;
      o.connect(g).connect(lp);
      o.start();
    });
    const sn = ctx.createBufferSource();
    sn.buffer = noiseBuf;
    sn.loop = true;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 240;
    bp.Q.value = 1.1;
    const ng = ctx.createGain();
    ng.gain.value = 0.22;
    sn.connect(bp).connect(ng).connect(droneGain);
    sn.start();
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 0.07;
    const lg = ctx.createGain();
    lg.gain.value = 70;
    lfo.connect(lg).connect(bp.frequency);
    lfo.start();
    loadSamples();
  }

  function setDrone(level) {
    if (ctx && droneGain) droneGain.gain.setTargetAtTime(level, ctx.currentTime, 0.6);
  }

  function tone(type, f0, f1, dur, vol, delay) {
    if (!ctx || muted) return;
    const t = ctx.currentTime + (delay || 0);
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    if (f1) o.frequency.exponentialRampToValueAtTime(Math.max(1, f1), t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(master);
    o.start(t);
    o.stop(t + dur + 0.04);
  }

  function burst(dur, vol, f0, f1) {
    if (!ctx || muted) return;
    const t = ctx.currentTime;
    const s = ctx.createBufferSource();
    s.buffer = noiseBuf;
    s.loop = true;
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.setValueAtTime(f0, t);
    f.frequency.exponentialRampToValueAtTime(Math.max(30, f1), t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f).connect(g).connect(master);
    s.start(t);
    s.stop(t + dur + 0.05);
  }

  return {
    init,
    setDrone,
    setMuted(v) {
      muted = v;
      if (master) master.gain.value = muted ? 0 : 0.5;
    },
    isMuted() { return muted; },
    // SFX baseados nas amostras da cena da nave
    beep(f, dur, vol) { tone('sine', f, f, dur, vol, 0); },
    shoot(low) { play('laser', low ? { gainDb: -1.0, pitch: -4.0 } : null); },
    bomb() { play('emp'); },
    hit() { play('hull'); },
    nitro() { play('thruster'); },
    // Sons sintetizados
    boom(big) { burst(0.42 + (big ? 0.25 : 0), 0.42, 1500, 80); tone('sine', 130, 34, 0.42, 0.26); },
    level() { [523, 659, 784, 1046].forEach((f, i) => tone('triangle', f, f, 0.18, 0.11, i * 0.085)); },
    over() { tone('sawtooth', 240, 42, 1.3, 0.22); burst(1.0, 0.3, 900, 50); },
    pickup() { tone('sine', 880, 1320, 0.15, 0.07); },
    missile() { burst(0.35, 0.22, 1800, 300); tone('sawtooth', 520, 140, 0.3, 0.1); tone('square', 260, 90, 0.25, 0.06, 0.03); },
    overheat() { burst(0.55, 0.3, 4200, 600); tone('square', 740, 180, 0.3, 0.07); },
  };
})();
