// Órbita Neon — Mixer de áudio mobile-safe (Web Audio API)
// Fase 3: desbloqueio no primeiro gesto, barramentos + compressor/limiter, panning estéreo,
// ducking em explosões críticas, variação de pitch/ganho e controle estrito de polifonia.

import { AUDIO_PATHS, AUDIO_CFG } from './config.js';

export const Sound = (function () {
  let ctx = null;
  let master = null;
  let compressor = null;
  let sfxBus = null;
  let droneBus = null;
  let droneGain = null;
  let noiseBuf = null;
  let muted = false;
  let unlocked = false;
  let loading = false;
  let hasPanner = false;
  let hasCompressor = false;
  let duckTimer = null;
  let lastDuckPreset = null;
  let lastPan = 0;

  // Controle de polifonia: vozes ativas ordenadas por início (mais antiga primeiro)
  const activeVoices = [];

  // SFX desenhados a partir da cena da nave (48 kHz, pico -1 dBFS): laser = WAV, os longos = MP3
  const SFX_CFG = {
    laser: { gain: -6.0, gj: 1.5, pj: 1.5, minGap: 0.025, cat: 'laser' },
    emp: { gain: -2.0, gj: 1.0, pj: 0.5, minGap: 0.08, cat: 'emp' },
    thruster: { gain: -3.0, gj: 0.8, pj: 1.0, minGap: 0.5, cat: 'thruster' },
    hull: { gain: -7.0, gj: 0.8, pj: 0.5, minGap: 0.15, cat: 'hull' },
  };
  const bufs = { laser: null, emp: null, thruster: null, hull: null };
  const lastAt = { laser: -9, emp: -9, thruster: -9, hull: -9 };

  function clampPan(pan) {
    if (typeof pan !== 'number' || !Number.isFinite(pan)) return 0;
    const lim = AUDIO_CFG.maxPan;
    return Math.max(-lim, Math.min(lim, pan));
  }

  function pitchMul(semis) {
    return Math.pow(2, semis / 12);
  }

  function pruneVoice(voice) {
    const idx = activeVoices.indexOf(voice);
    if (idx !== -1) activeVoices.splice(idx, 1);
  }

  function stealVoice(voice) {
    pruneVoice(voice);
    try {
      const now = ctx ? ctx.currentTime : 0;
      if (voice.gain && voice.gain.gain && typeof voice.gain.gain.setTargetAtTime === 'function') {
        voice.gain.gain.cancelScheduledValues(now);
        voice.gain.gain.setTargetAtTime(0.0001, now, 0.004);
      }
      if (voice.node && typeof voice.node.stop === 'function') {
        voice.node.stop(now + 0.012);
      }
    } catch (e) {}
  }

  function enforcePolyphony(cat) {
    const catLim = AUDIO_CFG.categoryLimits[cat] || 4;
    // Limite por categoria: rouba a voz mais antiga da mesma categoria
    let catCount = 0;
    let oldestCat = null;
    for (let i = 0; i < activeVoices.length; i++) {
      const v = activeVoices[i];
      if (v.cat === cat) {
        if (!oldestCat) oldestCat = v;
        catCount++;
      }
    }
    while (catCount >= catLim && oldestCat) {
      stealVoice(oldestCat);
      catCount--;
      oldestCat = null;
      for (let i = 0; i < activeVoices.length; i++) {
        if (activeVoices[i].cat === cat) { oldestCat = activeVoices[i]; break; }
      }
    }
    // Teto global de vozes simultâneas (evita distorção e picos de CPU no celular)
    while (activeVoices.length >= AUDIO_CFG.maxVoices) {
      stealVoice(activeVoices[0]);
    }
  }

  function registerVoice(cat, node, gain) {
    const voice = { cat, node, gain, startedAt: ctx ? ctx.currentTime : 0 };
    activeVoices.push(voice);
    if (node) {
      node.onended = () => {
        pruneVoice(voice);
        try { node.disconnect(); } catch (e) {}
        try { if (gain) gain.disconnect(); } catch (e) {}
      };
    }
    return voice;
  }

  // Cria nó de destino com StereoPannerNode opcional (fallback seguro se indisponível)
  function connectOut(node, pan) {
    const p = clampPan(pan);
    lastPan = p;
    if (ctx && typeof ctx.createStereoPanner === 'function') {
      hasPanner = true;
      const panner = ctx.createStereoPanner();
      panner.pan.value = p;
      node.connect(panner).connect(sfxBus || master);
      return panner;
    }
    node.connect(sfxBus || master);
    return null;
  }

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
    if (loading || !ctx || typeof fetch !== 'function') return;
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

  // Pulso silencioso de 1 sample para destravar iOS Safari / WebView Android no primeiro toque
  function unlockSilentPulse() {
    if (!ctx || unlocked) return;
    try {
      const b = ctx.createBuffer(1, 1, ctx.sampleRate || 48000);
      const s = ctx.createBufferSource();
      s.buffer = b;
      s.connect(ctx.destination);
      s.start(0);
      unlocked = true;
    } catch (e) {
      unlocked = ctx.state === 'running';
    }
  }

  function duckDrone(depth, holdSec, releaseSec) {
    if (!ctx || !droneBus) return;
    const now = ctx.currentTime;
    const d = Math.max(0.05, Math.min(1.0, depth));
    const hold = Math.max(0.04, holdSec || 0.15);
    const rel = Math.max(0.08, releaseSec || 0.40);
    if (duckTimer) { clearTimeout(duckTimer); duckTimer = null; }
    droneBus.gain.cancelScheduledValues(now);
    droneBus.gain.setTargetAtTime(AUDIO_CFG.droneBaseGain * d, now, 0.025);
    duckTimer = setTimeout(() => {
      duckTimer = null;
      if (ctx && droneBus) {
        droneBus.gain.setTargetAtTime(AUDIO_CFG.droneBaseGain, ctx.currentTime, rel * 0.35);
      }
    }, Math.round(hold * 1000));
  }

  function duck(presetName) {
    const p = AUDIO_CFG.ducking[presetName];
    if (!p) return;
    lastDuckPreset = presetName;
    duckDrone(p.depth, p.hold, p.release);
  }

  function play(name, opt) {
    if (!ctx || muted) return;
    const b = bufs[name];
    if (!b) return;
    const cfg = SFX_CFG[name];
    const now = ctx.currentTime;
    if (now - lastAt[name] < cfg.minGap) return;
    lastAt[name] = now;
    enforcePolyphony(cfg.cat);
    const gdb = cfg.gain + (opt && opt.gainDb !== undefined ? opt.gainDb : 0) + (Math.random() * 2 - 1) * cfg.gj;
    const semis = (opt && opt.pitch !== undefined ? opt.pitch : 0) + (Math.random() * 2 - 1) * cfg.pj;
    const s = ctx.createBufferSource();
    s.buffer = b;
    s.playbackRate.value = pitchMul(semis);
    const g = ctx.createGain();
    g.gain.value = Math.pow(10, gdb / 20);
    s.connect(g);
    connectOut(g, opt && opt.pan);
    registerVoice(cfg.cat, s, g);
    s.start(now);
  }

  function init() {
    if (ctx) {
      if (ctx.state === 'suspended' && !muted) {
        try { const p = ctx.resume(); if (p && p.catch) p.catch(() => {}); } catch (e) {}
      }
      unlockSilentPulse();
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    try { ctx = new AC({ sampleRate: 48000 }); } catch (e) { ctx = new AC(); } // mantém os stems a 48 kHz

    // Barramento master com compressor/limiter suave para evitar clipping no celular
    master = ctx.createGain();
    master.gain.value = muted ? 0 : AUDIO_CFG.masterGain;
    if (typeof ctx.createDynamicsCompressor === 'function') {
      hasCompressor = true;
      compressor = ctx.createDynamicsCompressor();
      compressor.threshold.value = AUDIO_CFG.compressor.threshold;
      compressor.knee.value = AUDIO_CFG.compressor.knee;
      compressor.ratio.value = AUDIO_CFG.compressor.ratio;
      compressor.attack.value = AUDIO_CFG.compressor.attack;
      compressor.release.value = AUDIO_CFG.compressor.release;
      master.connect(compressor).connect(ctx.destination);
    } else {
      master.connect(ctx.destination);
    }

    hasPanner = typeof ctx.createStereoPanner === 'function';

    // Barramento SFX dedicado
    sfxBus = ctx.createGain();
    sfxBus.gain.value = AUDIO_CFG.sfxGain;
    sfxBus.connect(master);

    // Barramento do drone/ambiência (alvo do ducking)
    droneBus = ctx.createGain();
    droneBus.gain.value = AUDIO_CFG.droneBaseGain;
    droneBus.connect(master);

    const len = Math.floor((ctx.sampleRate || 48000) * 1.2);
    noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate || 48000);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;

    // Zumbido grave do buraco negro
    droneGain = ctx.createGain();
    droneGain.gain.value = 0.0;
    droneGain.connect(droneBus);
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

    unlockSilentPulse();
    loadSamples();
  }

  function setDrone(level) {
    if (ctx && droneGain) droneGain.gain.setTargetAtTime(level, ctx.currentTime, 0.6);
  }

  function tone(type, f0, f1, dur, vol, delay, cat, pan, pitchJitterSemis) {
    if (!ctx || muted) return;
    const vCat = cat || 'ui';
    enforcePolyphony(vCat);
    const t = ctx.currentTime + (delay || 0);
    const pj = pitchJitterSemis ? pitchMul((Math.random() * 2 - 1) * pitchJitterSemis) : 1;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(Math.max(1, f0 * pj), t);
    if (f1) o.frequency.exponentialRampToValueAtTime(Math.max(1, f1 * pj), t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, vol), t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g);
    connectOut(g, pan);
    registerVoice(vCat, o, g);
    o.start(t);
    o.stop(t + dur + 0.04);
  }

  function burst(dur, vol, f0, f1, cat, pan, pitchJitterSemis) {
    if (!ctx || muted || !noiseBuf) return;
    const vCat = cat || 'boom';
    enforcePolyphony(vCat);
    const t = ctx.currentTime;
    const pj = pitchJitterSemis ? pitchMul((Math.random() * 2 - 1) * pitchJitterSemis) : 1;
    const s = ctx.createBufferSource();
    s.buffer = noiseBuf;
    s.loop = true;
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.setValueAtTime(Math.max(40, f0 * pj), t);
    f.frequency.exponentialRampToValueAtTime(Math.max(30, f1 * pj), t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(Math.max(0.0002, vol), t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f).connect(g);
    connectOut(g, pan);
    registerVoice(vCat, s, g);
    s.start(t);
    s.stop(t + dur + 0.05);
  }

  // Listeners globais de desbloqueio mobile e suspensão em segundo plano
  function handleFirstGesture() {
    init();
    if (unlocked && ctx && ctx.state !== 'suspended') {
      window.removeEventListener('pointerdown', handleFirstGesture, true);
      window.removeEventListener('touchstart', handleFirstGesture, true);
      window.removeEventListener('keydown', handleFirstGesture, true);
    }
  }
  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    window.addEventListener('pointerdown', handleFirstGesture, { capture: true, passive: true });
    window.addEventListener('touchstart', handleFirstGesture, { capture: true, passive: true });
    window.addEventListener('keydown', handleFirstGesture, { capture: true, passive: true });
    window.addEventListener('pagehide', () => {
      if (ctx && ctx.state === 'running' && typeof ctx.suspend === 'function') {
        try { const p = ctx.suspend(); if (p && p.catch) p.catch(() => {}); } catch (e) {}
      }
    });
  }
  if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
    document.addEventListener('visibilitychange', () => {
      if (!ctx) return;
      if (document.hidden) {
        if (ctx.state === 'running' && typeof ctx.suspend === 'function') {
          try { const p = ctx.suspend(); if (p && p.catch) p.catch(() => {}); } catch (e) {}
        }
      } else if (!muted && ctx.state === 'suspended' && typeof ctx.resume === 'function') {
        try { const p = ctx.resume(); if (p && p.catch) p.catch(() => {}); } catch (e) {}
      }
    });
  }

  return {
    init,
    setDrone,
    duck,
    duckDrone,
    setMuted(v) {
      muted = !!v;
      if (master) master.gain.value = muted ? 0 : AUDIO_CFG.masterGain;
    },
    isMuted() { return muted; },
    getStats() {
      return {
        unlocked,
        activeVoices: activeVoices.length,
        maxVoices: AUDIO_CFG.maxVoices,
        muted,
        hasPanner,
        hasCompressor,
        lastDuckPreset,
        lastPan,
      };
    },
    // SFX baseados nas amostras da cena da nave (com panning estéreo opcional)
    beep(f, dur, vol, pan) { tone('sine', f, f, dur, vol, 0, 'beep', pan, 0.25); },
    shoot(low, pan) { play('laser', low ? { gainDb: -1.0, pitch: -4.0, pan } : { pan }); },
    bomb(pan) { play('emp', { pan }); duck('emp'); },
    hit(pan) { play('hull', { pan }); duck('shipHit'); },
    nitro(pan) { play('thruster', { pan }); },
    // Sons sintetizados (com variação de pitch/ganho, pan e ducking em explosões grandes)
    boom(big, pan) {
      const vol = (big ? 0.44 : 0.36) * (0.92 + Math.random() * 0.16);
      burst(0.42 + (big ? 0.25 : 0), vol, 1500, 80, 'boom', pan, 1.8);
      tone('sine', 130, 34, 0.42 + (big ? 0.12 : 0), big ? 0.28 : 0.22, 0, 'boom', pan, 1.4);
      if (big) duck('bigBoom');
    },
    level() {
      [523, 659, 784, 1046].forEach((f, i) => tone('triangle', f, f, 0.18, 0.11, i * 0.085, 'ui', 0, 0));
    },
    over() {
      tone('sawtooth', 240, 42, 1.3, 0.22, 0, 'boom', 0, 0);
      burst(1.0, 0.3, 900, 50, 'boom', 0, 0);
      duck('bossKill');
    },
    pickup(pan) { tone('sine', 880, 1320, 0.15, 0.07 * (0.92 + Math.random() * 0.16), 0, 'pickup', pan, 1.0); },
    missile(pan) {
      burst(0.35, 0.22, 1800, 300, 'missile', pan, 1.2);
      tone('sawtooth', 520, 140, 0.3, 0.1, 0, 'missile', pan, 1.0);
      tone('square', 260, 90, 0.25, 0.06, 0.03, 'missile', pan, 1.0);
    },
    overheat(pan) {
      burst(0.55, 0.3, 4200, 600, 'ui', pan, 0.8);
      tone('square', 740, 180, 0.3, 0.07, 0, 'ui', pan, 0.6);
    },
  };
})();
