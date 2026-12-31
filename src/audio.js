// Órbita Neon — Mixer de áudio mobile-safe e modelo acústico híbrido (Web Audio API)
// Fase 3 / v14: barramentos cabine/mundo/sísmico/drone, atenuação e passa-baixa no vácuo,
// condução sonora pelo casco, camadas de impacto (transiente + corpo grave por massa/velocidade),
// efeito "Carga Sísmica" com micro-silêncio dramático e controle estrito de polifonia.

import { AUDIO_PATHS, AUDIO_CFG } from './config.js';

export const Sound = (function () {
  let ctx = null;
  let master = null;
  let compressor = null;
  let sfxBus = null;
  let cabinBus = null;
  let worldBus = null;
  let seismicBus = null;
  let droneBus = null;
  let droneGain = null;
  let noiseBuf = null;
  let clickBuf = null;
  let muted = false;
  let unlocked = false;
  let loading = false;
  let hasPanner = false;
  let hasCompressor = false;
  let duckTimer = null;
  let worldDuckTimer = null;
  let lastDuckPreset = null;
  let lastPan = 0;
  let worldDuckLevel = 1.0;
  let droneDuckLevel = 1.0;
  let lastSeismicAt = -9;
  let seismicCount = 0;
  let impactCount = 0;
  let boomCount = 0;
  let culledCount = 0;
  let lastAcoustic = null;

  // Controle de polifonia: vozes ativas ordenadas por início (mais antiga primeiro)
  const activeVoices = [];

  // SFX desenhados a partir da cena da nave (48 kHz, pico -1 dBFS): laser = WAV, os longos = MP3
  const SFX_CFG = {
    laser: { gain: -6.0, gj: 1.5, pj: 1.5, minGap: 0.025, cat: 'laser' },
    emp: { gain: -2.0, gj: 1.0, pj: 0.5, minGap: 0.08, cat: 'emp' },
    thruster: { gain: -3.0, gj: 0.8, pj: 1.0, minGap: 0.5, cat: 'thruster' },
    hull: { gain: -7.0, gj: 0.8, pj: 0.5, minGap: 0.15, cat: 'hull' },
  };
  const bufs = {
    laser: null, emp: null, thruster: null, hull: null,
    ui_hover: null, ui_click: null, ui_cancel: null, ui_start: null,
  };
  const lastAt = { laser: -9, emp: -9, thruster: -9, hull: -9 };
  const lastSynthAt = {
    impact: -9, rockCollide: -9, boom: -9, seismic: -9, missile: -9,
    uiHover: -9, uiClick: -9, uiCancel: -9, uiStart: -9,
  };
  const uiCounts = { hover: 0, click: 0, cancel: 0, start: 0 };
  let lastUiSound = null;

  function clamp(v, a, b) {
    return v < a ? a : (v > b ? b : v);
  }

  function clampPan(pan) {
    if (typeof pan !== 'number' || !Number.isFinite(pan)) return 0;
    const lim = AUDIO_CFG.maxPan;
    return clamp(pan, -lim, lim);
  }

  function pitchMul(semis) {
    return Math.pow(2, semis / 12);
  }

  function extractOpt(panOrOpts) {
    if (panOrOpts && typeof panOrOpts === 'object') return panOrOpts;
    return { pan: typeof panOrOpts === 'number' ? panOrOpts : 0 };
  }

  function getBusNode(busName) {
    if (busName === 'cabin') return cabinBus || sfxBus || master;
    if (busName === 'seismic') return seismicBus || sfxBus || master;
    return worldBus || sfxBus || master;
  }

  function pruneVoice(voice) {
    const idx = activeVoices.indexOf(voice);
    if (idx !== -1) activeVoices.splice(idx, 1);
  }

  function stealVoice(voice) {
    pruneVoice(voice);
    const now = ctx ? ctx.currentTime : 0;
    const gains = voice.gains;
    for (let i = 0; i < gains.length; i++) {
      try {
        const g = gains[i];
        if (g && g.gain && typeof g.gain.setTargetAtTime === 'function') {
          g.gain.cancelScheduledValues(now);
          g.gain.setTargetAtTime(0.0001, now, 0.004);
        }
      } catch (e) {}
    }
    const sources = voice.sources;
    for (let i = 0; i < sources.length; i++) {
      try {
        const s = sources[i];
        if (s && typeof s.stop === 'function') s.stop(now + 0.012);
      } catch (e) {}
    }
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

  // Registra uma voz simples ou multicamada como 1 única unidade lógica e desconecta todos os nós ao terminar
  function registerVoice(cat, sources, gains, extras) {
    const srcList = Array.isArray(sources) ? sources.filter(Boolean) : (sources ? [sources] : []);
    const gainList = Array.isArray(gains) ? gains.filter(Boolean) : (gains ? [gains] : []);
    const extraList = Array.isArray(extras) ? extras.filter(Boolean) : (extras ? [extras] : []);
    const voice = { cat, sources: srcList, gains: gainList, extras: extraList, startedAt: ctx ? ctx.currentTime : 0 };
    if (!srcList.length) return voice;
    activeVoices.push(voice);
    let remaining = srcList.length;
    const onDone = () => {
      remaining--;
      if (remaining > 0) return;
      pruneVoice(voice);
      for (let i = 0; i < srcList.length; i++) { try { srcList[i].disconnect(); } catch (e) {} }
      for (let i = 0; i < gainList.length; i++) { try { gainList[i].disconnect(); } catch (e) {} }
      for (let i = 0; i < extraList.length; i++) { try { extraList[i].disconnect(); } catch (e) {} }
    };
    for (let i = 0; i < srcList.length; i++) {
      srcList[i].onended = onDone;
    }
    return voice;
  }

  // Cria nó de destino com StereoPannerNode opcional no barramento alvo (cabine, mundo ou sísmico)
  function connectOut(node, pan, targetBus) {
    const p = clampPan(pan);
    lastPan = p;
    const dest = targetBus || worldBus || sfxBus || master;
    if (ctx && typeof ctx.createStereoPanner === 'function') {
      hasPanner = true;
      const panner = ctx.createStereoPanner();
      panner.pan.value = p;
      node.connect(panner).connect(dest);
      return panner;
    }
    node.connect(dest);
    return null;
  }

  // Calcula atenuação por distância, filtro passa-baixa no vácuo, condução no casco e escala por massa/velocidade
  function computeAcousticProfile(opts) {
    const vac = AUDIO_CFG.vacuum;
    const hasDist = opts && typeof opts.dist === 'number' && Number.isFinite(opts.dist);
    const isHull = !!(opts && opts.isHull);
    const dist = hasDist ? Math.max(0, opts.dist) : undefined;
    if (hasDist && !isHull && dist > vac.maxAudibleDist) {
      const culled = {
        culled: true,
        dist,
        normDist: 1,
        distGain: 0,
        cutoffHz: vac.cutoffFarHz,
        durScale: vac.minDurScale,
        hullConduct: 0,
        bodyDelay: vac.maxDelaySec,
        mass: clamp((opts && opts.massNorm) || 1, 0.12, 8.0),
        speedF: clamp(((opts && opts.speed) || 8) / 10, 0.45, 1.65),
        bodyFreq0: 110,
        bodyFreq1: 38,
        bus: (opts && opts.bus) || 'world',
      };
      lastAcoustic = culled;
      return culled;
    }

    let normDist = 0.15;
    let distGain = 0.88;
    let cutoffHz = 2600;
    let durScale = 0.92;
    let hullConduct = isHull ? 1.0 : 0.45;
    let bodyDelay = 0;

    if (hasDist) {
      normDist = clamp((dist - vac.nearDist) / Math.max(1e-3, vac.farDist - vac.nearDist), 0, 1);
      distGain = 1 - (1 - vac.minDistGain) * Math.pow(normDist, 0.78);
      cutoffHz = vac.cutoffNearHz * Math.pow(vac.cutoffFarHz / vac.cutoffNearHz, normDist);
      durScale = 1 - (1 - vac.minDurScale) * normDist;
      hullConduct = isHull ? 1.0 : Math.pow(Math.max(0, 1 - normDist * 2.2), 1.6);
      bodyDelay = isHull ? 0 : normDist * vac.maxDelaySec;
    }

    const mass = clamp((opts && opts.massNorm) || (opts && opts.big ? 2.8 : 1.0), 0.12, 8.0);
    const speedF = clamp(((opts && opts.speed) || 8) / 10, 0.45, 1.65);
    // Asteroides maiores ressoam em subgrave mais profundo; pequenos soam secos e agudos
    const bodyFreq0 = clamp(128 / Math.pow(mass, 0.24), 56, 195);
    const bodyFreq1 = Math.max(24, bodyFreq0 * 0.34);

    const profile = {
      culled: false,
      dist: hasDist ? Number(dist.toFixed(2)) : null,
      normDist: Number(normDist.toFixed(3)),
      distGain: Number(distGain.toFixed(3)),
      cutoffHz: Math.round(cutoffHz),
      durScale: Number(durScale.toFixed(3)),
      hullConduct: Number(hullConduct.toFixed(3)),
      bodyDelay: Number(bodyDelay.toFixed(4)),
      mass: Number(mass.toFixed(3)),
      speedF: Number(speedF.toFixed(3)),
      bodyFreq0: Number(bodyFreq0.toFixed(1)),
      bodyFreq1: Number(bodyFreq1.toFixed(1)),
      bus: (opts && opts.bus) || 'world',
    };
    lastAcoustic = profile;
    return profile;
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

  // Ducking coordenado no drone e opcionalmente nos sons externos (cabine e sísmico permanecem íntegros)
  function duckDrone(depth, holdSec, releaseSec, worldDepth) {
    const d = clamp(depth, 0.04, 1.0);
    const hold = Math.max(0.04, holdSec || 0.15);
    const rel = Math.max(0.08, releaseSec || 0.40);
    droneDuckLevel = d;
    if (duckTimer) { clearTimeout(duckTimer); duckTimer = null; }
    if (ctx && droneBus) {
      const now = ctx.currentTime;
      droneBus.gain.cancelScheduledValues(now);
      droneBus.gain.setTargetAtTime(AUDIO_CFG.droneBaseGain * d, now, 0.015);
    }
    duckTimer = setTimeout(() => {
      duckTimer = null;
      droneDuckLevel = 1.0;
      if (ctx && droneBus) {
        droneBus.gain.setTargetAtTime(AUDIO_CFG.droneBaseGain, ctx.currentTime, rel * 0.35);
      }
    }, Math.round(hold * 1000));

    if (typeof worldDepth === 'number' && worldDepth < 0.999) {
      const wd = clamp(worldDepth, 0.03, 1.0);
      worldDuckLevel = wd;
      if (worldDuckTimer) { clearTimeout(worldDuckTimer); worldDuckTimer = null; }
      if (ctx && worldBus) {
        const now = ctx.currentTime;
        worldBus.gain.cancelScheduledValues(now);
        worldBus.gain.setTargetAtTime(AUDIO_CFG.worldGain * wd, now, 0.014);
      }
      worldDuckTimer = setTimeout(() => {
        worldDuckTimer = null;
        worldDuckLevel = 1.0;
        if (ctx && worldBus) {
          worldBus.gain.setTargetAtTime(AUDIO_CFG.worldGain, ctx.currentTime, rel * 0.35);
        }
      }, Math.round(hold * 1000));
    }
  }

  function duck(presetName) {
    const p = AUDIO_CFG.ducking[presetName];
    if (!p) return;
    lastDuckPreset = presetName;
    duckDrone(p.depth, p.hold, p.release, p.worldDepth);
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
    const o = opt || {};
    const gdb = cfg.gain + (o.gainDb !== undefined ? o.gainDb : 0) + (Math.random() * 2 - 1) * cfg.gj;
    const semis = (o.pitch !== undefined ? o.pitch : 0) + (Math.random() * 2 - 1) * cfg.pj;
    const distGain = o.distGain !== undefined ? o.distGain : 1.0;
    const delay = o.delay !== undefined ? Math.max(0, o.delay) : 0;
    const s = ctx.createBufferSource();
    s.buffer = b;
    s.playbackRate.value = pitchMul(semis);
    const g = ctx.createGain();
    g.gain.value = Math.max(0.0001, Math.pow(10, gdb / 20) * distGain);
    const extras = [];
    let tail = s;
    // Filtro passa-baixa para sons externos atenuados no vácuo
    if (typeof o.cutoffHz === 'number' && o.cutoffHz < 3900) {
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = Math.max(120, o.cutoffHz);
      lp.Q.value = 0.85;
      tail.connect(lp);
      tail = lp;
      extras.push(lp);
    }
    tail.connect(g);
    const panner = connectOut(g, o.pan, getBusNode(o.bus || 'cabin'));
    if (panner) extras.push(panner);
    registerVoice(cfg.cat, s, g, extras);
    s.start(now + delay);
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

    // 4 barramentos persistentes (custo zero por som)
    cabinBus = ctx.createGain();
    cabinBus.gain.value = AUDIO_CFG.cabinGain;
    cabinBus.connect(master);

    worldBus = ctx.createGain();
    worldBus.gain.value = AUDIO_CFG.worldGain;
    worldBus.connect(master);

    seismicBus = ctx.createGain();
    seismicBus.gain.value = AUDIO_CFG.seismicGain;
    seismicBus.connect(master);

    sfxBus = worldBus; // referência legada

    droneBus = ctx.createGain();
    droneBus.gain.value = AUDIO_CFG.droneBaseGain;
    droneBus.connect(master);

    const sr = ctx.sampleRate || 48000;
    // Buffer reutilizável de ruído branco (1.2s)
    const len = Math.floor(sr * 1.2);
    noiseBuf = ctx.createBuffer(1, len, sr);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;

    // Buffer reutilizável de transiente seco (~22ms) para resposta tátil imediata em impactos/fraturas
    const cLen = Math.max(128, Math.floor(sr * 0.022));
    clickBuf = ctx.createBuffer(1, cLen, sr);
    const cd = clickBuf.getChannelData(0);
    for (let i = 0; i < cLen; i++) {
      const u = i / cLen;
      const env = Math.exp(-u * 14.0);
      const grain = Math.sin(i * 0.62) * 0.45 + (Math.random() * 2 - 1) * 0.55;
      cd[i] = grain * env;
    }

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

  function tone(type, f0, f1, dur, vol, delay, cat, pan, pitchJitterSemis, busName, cutoffHz) {
    if (!ctx || muted) return;
    const vCat = cat || 'ui';
    enforcePolyphony(vCat);
    const safeDur = Math.max(0.025, dur || 0.08);
    const t = ctx.currentTime + Math.max(0, delay || 0);
    const pj = pitchJitterSemis ? pitchMul((Math.random() * 2 - 1) * pitchJitterSemis) : 1;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(Math.max(20, f0 * pj), t);
    if (f1) o.frequency.exponentialRampToValueAtTime(Math.max(20, f1 * pj), t + safeDur);
    const peak = Math.max(0.0002, vol);
    const atk = Math.min(0.012, safeDur * 0.28);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + atk);
    g.gain.exponentialRampToValueAtTime(0.0001, t + safeDur);
    const extras = [];
    let tail = o;
    if (typeof cutoffHz === 'number' && cutoffHz < 3900) {
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = Math.max(120, cutoffHz);
      lp.Q.value = 0.7;
      tail.connect(lp);
      tail = lp;
      extras.push(lp);
    }
    tail.connect(g);
    const panner = connectOut(g, pan, getBusNode(busName || 'cabin'));
    if (panner) extras.push(panner);
    registerVoice(vCat, o, g, extras);
    o.start(t);
    o.stop(t + safeDur + 0.04);
  }

  function burst(dur, vol, f0, f1, cat, pan, pitchJitterSemis, busName, delay) {
    if (!ctx || muted || !noiseBuf) return;
    const vCat = cat || 'boom';
    enforcePolyphony(vCat);
    const safeDur = Math.max(0.03, dur || 0.2);
    const t = ctx.currentTime + Math.max(0, delay || 0);
    const pj = pitchJitterSemis ? pitchMul((Math.random() * 2 - 1) * pitchJitterSemis) : 1;
    const s = ctx.createBufferSource();
    s.buffer = noiseBuf;
    s.loop = true;
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.setValueAtTime(Math.max(40, f0 * pj), t);
    f.frequency.exponentialRampToValueAtTime(Math.max(30, f1 * pj), t + safeDur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(Math.max(0.0002, vol), t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + safeDur);
    s.connect(f).connect(g);
    const extras = [f];
    const panner = connectOut(g, pan, getBusNode(busName || 'world'));
    if (panner) extras.push(panner);
    registerVoice(vCat, s, g, extras);
    s.start(t);
    s.stop(t + safeDur + 0.05);
  }

  // Impacto em camadas (transiente imediato + corpo grave por massa/velocidade + detritos) no vácuo/casco
  function impact(panOrOpts) {
    const opts = extractOpt(panOrOpts);
    const prof = computeAcousticProfile(opts);
    if (prof.culled) { culledCount++; return; }
    if (!ctx || muted || !clickBuf) return;
    const now = ctx.currentTime;
    const cd = opts.rockCollide ? AUDIO_CFG.cooldowns.rockCollide : AUDIO_CFG.cooldowns.impact;
    const key = opts.rockCollide ? 'rockCollide' : 'impact';
    if (now - lastSynthAt[key] < cd) return;
    lastSynthAt[key] = now;
    impactCount++;
    enforcePolyphony('impact');

    const dest = getBusNode('world');
    const sources = [];
    const gains = [];
    const extras = [];
    const pj = pitchMul((Math.random() * 2 - 1) * 2.2);

    // Camada 1: transiente tátil imediato (colisão rocha-rocha usa bandpass mais seco e grave)
    const cSrc = ctx.createBufferSource();
    cSrc.buffer = clickBuf;
    const massPitch = opts.rockCollide ? clamp(1 / Math.pow(prof.mass, 0.14), 0.72, 1.12) : 1.0;
    cSrc.playbackRate.value = pj * massPitch * (opts.rockCollide ? 0.76 : 1.0);
    const cFilt = ctx.createBiquadFilter();
    if (opts.rockCollide) {
      cFilt.type = 'bandpass';
      cFilt.frequency.value = Math.min(prof.cutoffHz, clamp(860 * massPitch, 650, 1150));
      cFilt.Q.value = 1.65;
    } else {
      cFilt.type = 'lowpass';
      cFilt.frequency.value = Math.max(180, prof.cutoffHz);
      cFilt.Q.value = 0.9;
    }
    const cGain = ctx.createGain();
    cGain.gain.value = Math.max(0.0002, (opts.rockCollide ? 0.20 : 0.22) * prof.speedF * prof.distGain);
    cSrc.connect(cFilt).connect(cGain);
    const cPan = connectOut(cGain, opts.pan, dest);
    sources.push(cSrc); gains.push(cGain); extras.push(cFilt);
    if (cPan) extras.push(cPan);
    cSrc.start(now);

    // Camada 2: corpo grave escalado pela massa (mais curto e seco em batidas rocha-rocha)
    const tBody = now + prof.bodyDelay;
    const bodyBase = (0.11 + 0.08 * clamp(prof.mass, 0.3, 3.0)) * (opts.rockCollide ? 0.55 : 1.0);
    const bodyDur = Math.max(0.04, bodyBase * prof.durScale);
    const bOsc = ctx.createOscillator();
    bOsc.type = opts.rockCollide ? 'sine' : 'triangle';
    bOsc.frequency.setValueAtTime(Math.max(24, prof.bodyFreq0 * (opts.rockCollide ? 0.88 : 1.0) * pitchMul((Math.random() * 2 - 1) * 1.4)), tBody);
    bOsc.frequency.exponentialRampToValueAtTime(Math.max(20, prof.bodyFreq1 * (opts.rockCollide ? 0.82 : 1.0)), tBody + bodyDur);
    const bGain = ctx.createGain();
    const bVol = Math.max(0.0002, (0.10 + 0.18 * prof.hullConduct) * prof.speedF * prof.distGain * (opts.rockCollide ? 0.78 : 1.0));
    bGain.gain.setValueAtTime(0.0001, tBody);
    bGain.gain.exponentialRampToValueAtTime(bVol, tBody + Math.min(0.008, bodyDur * 0.24));
    bGain.gain.exponentialRampToValueAtTime(0.0001, tBody + bodyDur);
    bOsc.connect(bGain);
    const bPan = connectOut(bGain, opts.pan, dest);
    sources.push(bOsc); gains.push(bGain);
    if (bPan) extras.push(bPan);
    bOsc.start(tBody);
    bOsc.stop(tBody + bodyDur + 0.03);

    // Camada 3: cascalho/atrito seco (rockCollide) ou chiado de impacto de energia
    if ((opts.rockCollide || opts.rubble || prof.hullConduct > 0.38) && noiseBuf) {
      const nDur = opts.rockCollide
        ? Math.max(0.055, Math.min(0.095, 0.085 * prof.durScale))
        : Math.max(0.05, 0.14 * prof.durScale);
      const nSrc = ctx.createBufferSource();
      nSrc.buffer = noiseBuf;
      nSrc.loop = true;
      const nFilt = ctx.createBiquadFilter();
      if (opts.rockCollide) {
        nFilt.type = 'bandpass';
        nFilt.frequency.setValueAtTime(Math.min(prof.cutoffHz, clamp(760 * massPitch, 420, 880)), tBody);
        nFilt.frequency.exponentialRampToValueAtTime(Math.max(160, Math.min(prof.cutoffHz, 340)), tBody + nDur);
        nFilt.Q.value = 1.35;
      } else {
        nFilt.type = 'lowpass';
        nFilt.frequency.setValueAtTime(Math.max(180, prof.cutoffHz * 0.95), tBody);
        nFilt.frequency.exponentialRampToValueAtTime(Math.max(90, prof.cutoffHz * 0.25), tBody + nDur);
      }
      const nGain = ctx.createGain();
      const nVol = Math.max(0.0002, (opts.rockCollide ? 0.13 : (opts.rubble ? 0.14 : 0.10)) * prof.distGain * prof.speedF);
      nGain.gain.setValueAtTime(nVol, tBody);
      nGain.gain.exponentialRampToValueAtTime(0.0001, tBody + nDur);
      nSrc.connect(nFilt).connect(nGain);
      const nPan = connectOut(nGain, opts.pan, dest);
      sources.push(nSrc); gains.push(nGain); extras.push(nFilt);
      if (nPan) extras.push(nPan);
      nSrc.start(tBody);
      nSrc.stop(tBody + nDur + 0.03);
    }

    registerVoice('impact', sources, gains, extras);
  }

  // Explosão / fratura em 3 camadas com filtro passa-baixa no vácuo, micro-atraso realista e condução no casco
  function boom(big, panOrOpts) {
    const opts = extractOpt(panOrOpts);
    const prof = computeAcousticProfile({
      pan: opts.pan,
      dist: opts.dist,
      massNorm: opts.massNorm,
      speed: opts.speed,
      isHull: opts.isHull,
      big: !!big,
      bus: 'world',
    });
    if (prof.culled) { culledCount++; return; }
    if (!ctx || muted) return;
    const now = ctx.currentTime;
    if (!opts.isBoss && now - lastSynthAt.boom < AUDIO_CFG.cooldowns.boom) return;
    lastSynthAt.boom = now;
    boomCount++;
    enforcePolyphony('boom');

    const dest = getBusNode('world');
    const sources = [];
    const gains = [];
    const extras = [];
    const pj = pitchMul((Math.random() * 2 - 1) * 1.8);
    const massBoost = clamp(Math.pow(prof.mass, 0.16), 0.78, 1.38);

    // Camada 1: transiente tátil imediato (resposta rápida ao disparo/explosão)
    if (clickBuf) {
      const cSrc = ctx.createBufferSource();
      cSrc.buffer = clickBuf;
      cSrc.playbackRate.value = pj * (big ? 0.72 : 0.95);
      const cFilt = ctx.createBiquadFilter();
      cFilt.type = 'lowpass';
      cFilt.frequency.value = Math.max(180, prof.cutoffHz);
      const cGain = ctx.createGain();
      cGain.gain.value = Math.max(0.0002, (big ? 0.28 : 0.20) * prof.distGain * prof.speedF);
      cSrc.connect(cFilt).connect(cGain);
      const cPan = connectOut(cGain, opts.pan, dest);
      sources.push(cSrc); gains.push(cGain); extras.push(cFilt);
      if (cPan) extras.push(cPan);
      cSrc.start(now);
    }

    const tBody = now + prof.bodyDelay;
    // Camada 2: ruído de fratura filtrado pelo vácuo (entra com micro-atraso se muito distante)
    if (noiseBuf) {
      const nDur = Math.max(0.12, (0.36 + (big ? 0.24 : 0)) * prof.durScale * (opts.fromBomb ? 0.75 : 1.0));
      const fStart = Math.max(140, Math.min(2400, prof.cutoffHz * 1.15) * pj);
      const fEnd = Math.max(42, 65 + 55 * (1 - prof.normDist));
      const nSrc = ctx.createBufferSource();
      nSrc.buffer = noiseBuf;
      nSrc.loop = true;
      const nFilt = ctx.createBiquadFilter();
      nFilt.type = 'lowpass';
      nFilt.frequency.setValueAtTime(fStart, tBody);
      nFilt.frequency.exponentialRampToValueAtTime(fEnd, tBody + nDur);
      const nGain = ctx.createGain();
      const nVol = Math.max(0.0002, (big ? 0.42 : 0.31) * prof.distGain * prof.speedF * (opts.isMissile ? 1.15 : 1.0));
      nGain.gain.setValueAtTime(nVol, tBody);
      nGain.gain.exponentialRampToValueAtTime(0.0001, tBody + nDur);
      nSrc.connect(nFilt).connect(nGain);
      const nPan = connectOut(nGain, opts.pan, dest);
      sources.push(nSrc); gains.push(nGain); extras.push(nFilt);
      if (nPan) extras.push(nPan);
      nSrc.start(tBody);
      nSrc.stop(tBody + nDur + 0.05);
    }

    // Camada 3: corpo subgrave proporcional à massa e amplificado pela condução no casco
    const bDur = Math.max(0.12, (0.34 + (big ? 0.18 : 0)) * prof.durScale);
    const bOsc = ctx.createOscillator();
    bOsc.type = 'sine';
    bOsc.frequency.setValueAtTime(Math.max(28, prof.bodyFreq0 * pitchMul((Math.random() * 2 - 1) * 1.2)), tBody);
    bOsc.frequency.exponentialRampToValueAtTime(Math.max(20, prof.bodyFreq1), tBody + bDur);
    const bGain = ctx.createGain();
    const bVol = Math.max(0.0002, (big ? 0.28 : 0.20) * massBoost * prof.distGain * (0.55 + 0.70 * prof.hullConduct));
    bGain.gain.setValueAtTime(0.0001, tBody);
    bGain.gain.exponentialRampToValueAtTime(bVol, tBody + Math.min(0.014, bDur * 0.22));
    bGain.gain.exponentialRampToValueAtTime(0.0001, tBody + bDur);
    bOsc.connect(bGain);
    const bPan = connectOut(bGain, opts.pan, dest);
    sources.push(bOsc); gains.push(bGain);
    if (bPan) extras.push(bPan);
    bOsc.start(tBody);
    bOsc.stop(tBody + bDur + 0.05);

    registerVoice('boom', sources, gains, extras);
    if (big || prof.mass >= 2.2 || opts.isBoss) duck('bigBoom');
  }

  // Efeito "Carga Sísmica": micro-silêncio dramático (~0.24s–0.28s) nos sons externos seguido de subgrave expansivo
  function seismic(opts) {
    const o = extractOpt(opts);
    const preset = o.preset || 'emp';
    const silence = preset === 'bossKill' ? AUDIO_CFG.seismic.bossSilence : AUDIO_CFG.seismic.empSilence;
    const intensity = clamp(o.intensity !== undefined ? o.intensity : 1.0, 0.5, 1.5);
    const now = ctx ? ctx.currentTime : performance.now() / 1000;
    if (ctx && now - lastSynthAt.seismic < AUDIO_CFG.cooldowns.seismic) return;
    lastSynthAt.seismic = now;
    lastSeismicAt = now;
    seismicCount++;

    // Fase 1: ducking rápido no mundo externo e no drone (micro-silêncio dramático)
    lastDuckPreset = preset;
    duckDrone(
      preset === 'bossKill' ? AUDIO_CFG.ducking.bossKill.depth : AUDIO_CFG.seismic.droneDepth,
      silence + 0.06,
      AUDIO_CFG.seismic.releaseSec,
      preset === 'bossKill' ? AUDIO_CFG.ducking.bossKill.worldDepth : AUDIO_CFG.seismic.worldDepth
    );
    if (!ctx || muted) return;

    enforcePolyphony('seismic');
    const dest = getBusNode('seismic');
    const sources = [];
    const gains = [];
    const extras = [];

    // Pulso curto de implosão/armação antes do silêncio
    const armOsc = ctx.createOscillator();
    armOsc.type = 'sine';
    armOsc.frequency.setValueAtTime(880, now);
    armOsc.frequency.exponentialRampToValueAtTime(160, now + 0.09);
    const armGain = ctx.createGain();
    armGain.gain.setValueAtTime(0.0001, now);
    armGain.gain.exponentialRampToValueAtTime(0.18 * intensity, now + 0.012);
    armGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.09);
    armOsc.connect(armGain);
    const armPan = connectOut(armGain, o.pan, dest);
    sources.push(armOsc); gains.push(armGain);
    if (armPan) extras.push(armPan);
    armOsc.start(now);
    armOsc.stop(now + 0.11);

    // Fase 2: explosão sísmica sincronizada com a onda de choque visual
    const tDrop = now + silence;
    if (bufs.emp) {
      const empSrc = ctx.createBufferSource();
      empSrc.buffer = bufs.emp;
      empSrc.playbackRate.value = pitchMul(preset === 'bossKill' ? -1.5 : 0);
      const empGain = ctx.createGain();
      empGain.gain.value = Math.min(1.0, 0.78 * intensity);
      empSrc.connect(empGain);
      const empPan = connectOut(empGain, o.pan, dest);
      sources.push(empSrc); gains.push(empGain);
      if (empPan) extras.push(empPan);
      empSrc.start(tDrop);
    }

    // Subgrave fundamental expansivo
    const subOsc = ctx.createOscillator();
    subOsc.type = 'sine';
    subOsc.frequency.setValueAtTime(96, tDrop);
    subOsc.frequency.exponentialRampToValueAtTime(26, tDrop + 0.85);
    const subGain = ctx.createGain();
    subGain.gain.setValueAtTime(0.0001, tDrop);
    subGain.gain.exponentialRampToValueAtTime(0.34 * intensity, tDrop + 0.025);
    subGain.gain.exponentialRampToValueAtTime(0.0001, tDrop + 0.85);
    subOsc.connect(subGain);
    const subPan = connectOut(subGain, o.pan, dest);
    sources.push(subOsc); gains.push(subGain);
    if (subPan) extras.push(subPan);
    subOsc.start(tDrop);
    subOsc.stop(tDrop + 0.90);

    // Harmônico ressonante (assinatura metálica da carga sísmica)
    const harmOsc = ctx.createOscillator();
    harmOsc.type = 'sawtooth';
    harmOsc.frequency.setValueAtTime(190, tDrop);
    harmOsc.frequency.exponentialRampToValueAtTime(52, tDrop + 0.68);
    const harmFilt = ctx.createBiquadFilter();
    harmFilt.type = 'lowpass';
    harmFilt.Q.value = 4.2;
    harmFilt.frequency.setValueAtTime(520, tDrop);
    harmFilt.frequency.exponentialRampToValueAtTime(95, tDrop + 0.68);
    const harmGain = ctx.createGain();
    harmGain.gain.setValueAtTime(0.0001, tDrop);
    harmGain.gain.exponentialRampToValueAtTime(0.14 * intensity, tDrop + 0.022);
    harmGain.gain.exponentialRampToValueAtTime(0.0001, tDrop + 0.68);
    harmOsc.connect(harmFilt).connect(harmGain);
    const harmPan = connectOut(harmGain, o.pan, dest);
    sources.push(harmOsc); gains.push(harmGain); extras.push(harmFilt);
    if (harmPan) extras.push(harmPan);
    harmOsc.start(tDrop);
    harmOsc.stop(tDrop + 0.72);

    registerVoice('seismic', sources, gains, extras);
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

  // ---------- v16: sons futuristas procedurais de interface (cabinBus, imunes ao ducking externo) ----------
  function uiToneLayer(dest, type, f0, f1, dur, vol, delay, sources, gains, extras) {
    const now = ctx.currentTime + (delay || 0);
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(Math.max(20, f0), now);
    if (f1) o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), now + dur);
    const atk = Math.min(0.012, dur * 0.25);
    g.gain.setValueAtTime(0.0001, now);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, vol), now + atk);
    g.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    o.connect(g).connect(dest);
    sources.push(o);
    gains.push(g);
    o.start(now);
    o.stop(now + dur + 0.03);
  }

  // ---------- v17: áudios reais de UI no cabinBus com fallback procedural da v16 ----------
  function playUiSample(key, gainLin) {
    const buf = bufs[key];
    if (!buf || !ctx || muted) return false;
    const now = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const g = ctx.createGain();
    g.gain.value = gainLin;
    src.connect(g).connect(getBusNode('cabin'));
    registerVoice('ui', src, g);
    src.start(now);
    return true;
  }

  function uiHover() {
    if (!ctx || muted) return;
    const now = ctx.currentTime;
    if (now - lastSynthAt.uiHover < AUDIO_CFG.cooldowns.uiHover) return;
    lastSynthAt.uiHover = now;
    enforcePolyphony('ui');
    if (!playUiSample('ui_hover', 0.32)) {
      const sources = [], gains = [], extras = [];
      uiToneLayer(getBusNode('cabin'), 'sine', 1380, 1880, 0.048, 0.045, 0, sources, gains, extras);
      registerVoice('ui', sources, gains, extras);
    }
    uiCounts.hover++;
    lastUiSound = 'ui_hover';
  }

  function uiClick() {
    if (!ctx || muted) return;
    const now = ctx.currentTime;
    if (now - lastSynthAt.uiClick < AUDIO_CFG.cooldowns.uiClick) return;
    lastSynthAt.uiClick = now;
    enforcePolyphony('ui');
    if (!playUiSample('ui_click', 0.56)) {
      const dest = getBusNode('cabin');
      const sources = [], gains = [], extras = [];
      uiToneLayer(dest, 'triangle', 980, 1480, 0.075, 0.095, 0, sources, gains, extras);
      uiToneLayer(dest, 'sine', 1960, 2340, 0.075, 0.055, 0.022, sources, gains, extras);
      if (clickBuf) {
        const s = ctx.createBufferSource();
        s.buffer = clickBuf;
        const hp = ctx.createBiquadFilter();
        hp.type = 'highpass';
        hp.frequency.value = 1600;
        const g = ctx.createGain();
        g.gain.value = 0.06;
        s.connect(hp).connect(g).connect(dest);
        sources.push(s); gains.push(g); extras.push(hp);
        s.start(now);
      }
      registerVoice('ui', sources, gains, extras);
    }
    uiCounts.click++;
    lastUiSound = 'ui_click';
  }

  function uiCancel() {
    if (!ctx || muted) return;
    const now = ctx.currentTime;
    if (now - lastSynthAt.uiCancel < AUDIO_CFG.cooldowns.uiCancel) return;
    lastSynthAt.uiCancel = now;
    enforcePolyphony('ui');
    if (!playUiSample('ui_cancel', 0.54)) {
      const dest = getBusNode('cabin');
      const sources = [], gains = [], extras = [];
      uiToneLayer(dest, 'triangle', 420, 190, 0.115, 0.10, 0, sources, gains, extras);
      uiToneLayer(dest, 'sine', 210, 115, 0.125, 0.065, 0, sources, gains, extras);
      registerVoice('ui', sources, gains, extras);
    }
    uiCounts.cancel++;
    lastUiSound = 'ui_cancel';
  }

  function uiStart() {
    if (!ctx || muted) return;
    const now = ctx.currentTime;
    if (now - lastSynthAt.uiStart < AUDIO_CFG.cooldowns.uiStart) return;
    lastSynthAt.uiStart = now;
    enforcePolyphony('ui');
    if (!playUiSample('ui_start', 0.68)) {
      const dest = getBusNode('cabin');
      const sources = [], gains = [], extras = [];
      // Acorde/sweep ascendente futurista de decolagem (~420ms) + subgrave leve
      uiToneLayer(dest, 'triangle', 220, 440, 0.38, 0.11, 0, sources, gains, extras);
      uiToneLayer(dest, 'sine', 330, 660, 0.36, 0.085, 0.03, sources, gains, extras);
      uiToneLayer(dest, 'sine', 440, 880, 0.34, 0.065, 0.07, sources, gains, extras);
      uiToneLayer(dest, 'sine', 92, 62, 0.42, 0.14, 0, sources, gains, extras);
      registerVoice('ui', sources, gains, extras);
    }
    uiCounts.start++;
    lastUiSound = 'ui_start';
  }

  function ui(kind) {
    if (kind === 'hover' || kind === 'ui_hover') uiHover();
    else if (kind === 'click' || kind === 'ui_click') uiClick();
    else if (kind === 'cancel' || kind === 'ui_cancel') uiCancel();
    else if (kind === 'start' || kind === 'ui_start') uiStart();
  }

  return {
    init,
    setDrone,
    duck,
    duckDrone,
    seismic,
    impact,
    ui,
    ui_hover: uiHover,
    ui_click: uiClick,
    ui_cancel: uiCancel,
    ui_start: uiStart,
    setMuted(v) {
      muted = !!v;
      if (master) master.gain.value = muted ? 0 : AUDIO_CFG.masterGain;
    },
    isMuted() { return muted; },
    getStats() {
      return {
        unlocked,
        state: ctx ? ctx.state : 'uninitialized',
        activeVoices: activeVoices.length,
        maxVoices: AUDIO_CFG.maxVoices,
        muted,
        hasPanner,
        hasCompressor,
        hasBuses: !!(cabinBus && worldBus && seismicBus && droneBus),
        lastDuckPreset,
        lastPan,
        worldDuckLevel,
        droneDuckLevel,
        lastSeismicAt,
        seismicCount,
        impactCount,
        boomCount,
        culledCount,
        lastAcoustic,
        lastUiSound,
        uiCounts: { hover: uiCounts.hover, click: uiCounts.click, cancel: uiCounts.cancel, start: uiCounts.start },
        uiBuffersLoaded: {
          hover: !!bufs.ui_hover,
          click: !!bufs.ui_click,
          cancel: !!bufs.ui_cancel,
          start: !!bufs.ui_start,
        },
      };
    },
    // Alertas internos / cabine / rádio (sempre nítidos, imunes ao ducking externo)
    beep(f, dur, vol, pan) { tone('sine', f, f, dur, vol, 0, 'beep', pan, 0.25, 'cabin'); },
    shoot(low, panOrOpts) {
      const opts = extractOpt(panOrOpts);
      const isExternal = !!(opts.isEnemy || (typeof opts.dist === 'number' && Number.isFinite(opts.dist)));
      if (isExternal) {
        const prof = computeAcousticProfile({ pan: opts.pan, dist: opts.dist, bus: 'world' });
        if (prof.culled) { culledCount++; return; }
        play('laser', {
          gainDb: low ? -1.0 : 0,
          pitch: low ? -4.0 : 0,
          pan: opts.pan,
          bus: 'world',
          cutoffHz: prof.cutoffHz,
          distGain: prof.distGain,
          delay: prof.bodyDelay * 0.4,
        });
      } else {
        play('laser', low ? { gainDb: -1.0, pitch: -4.0, pan: opts.pan, bus: 'cabin' } : { pan: opts.pan, bus: 'cabin' });
      }
    },
    bomb(panOrOpts) {
      const opts = extractOpt(panOrOpts);
      seismic({ pan: opts.pan, preset: 'emp', intensity: opts.intensity !== undefined ? opts.intensity : 1.0 });
    },
    // Condução estrutural direta no casco da nave + transiente de cabine
    hit(panOrOpts) {
      const opts = extractOpt(panOrOpts);
      play('hull', { pan: opts.pan, bus: 'seismic' });
      tone('sine', 74, 28, 0.26, 0.26, 0, 'hull', opts.pan, 0.5, 'seismic');
      if (ctx && !muted && clickBuf) {
        const now = ctx.currentTime;
        const cSrc = ctx.createBufferSource();
        cSrc.buffer = clickBuf;
        const cGain = ctx.createGain();
        cGain.gain.value = 0.20;
        cSrc.connect(cGain);
        const cPan = connectOut(cGain, opts.pan, getBusNode('cabin'));
        registerVoice('hull', cSrc, cGain, cPan ? [cPan] : null);
        cSrc.start(now);
      }
      duck('shipHit');
    },
    nitro(pan) { play('thruster', { pan, bus: 'cabin' }); },
    boom,
    level() {
      [523, 659, 784, 1046].forEach((f, i) => tone('triangle', f, f, 0.18, 0.11, i * 0.085, 'ui', 0, 0, 'cabin'));
    },
    over() {
      tone('sawtooth', 240, 42, 1.3, 0.22, 0, 'boom', 0, 0, 'seismic');
      burst(1.0, 0.3, 900, 50, 'boom', 0, 0, 'seismic');
      duck('bossKill');
    },
    pickup(panOrOpts) {
      const opts = extractOpt(panOrOpts);
      if (typeof opts.dist === 'number' && Number.isFinite(opts.dist)) {
        const prof = computeAcousticProfile({ pan: opts.pan, dist: opts.dist, bus: 'world' });
        if (prof.culled) { culledCount++; return; }
        tone('sine', 880, 1320, 0.15 * prof.durScale, 0.07 * prof.distGain * (0.92 + Math.random() * 0.16), 0, 'pickup', opts.pan, 1.0, 'world', prof.cutoffHz);
      } else {
        tone('sine', 880, 1320, 0.15, 0.07 * (0.92 + Math.random() * 0.16), 0, 'pickup', opts.pan, 1.0, 'cabin');
      }
    },
    missile(panOrOpts) {
      const opts = extractOpt(panOrOpts);
      if (ctx && ctx.currentTime - lastSynthAt.missile < AUDIO_CFG.cooldowns.missile) return;
      if (ctx) lastSynthAt.missile = ctx.currentTime;
      const isExternal = !!(opts.isEnemy || (typeof opts.dist === 'number' && Number.isFinite(opts.dist)));
      if (isExternal) {
        const prof = computeAcousticProfile({ pan: opts.pan, dist: opts.dist, bus: 'world' });
        if (prof.culled) { culledCount++; return; }
        burst(0.35 * prof.durScale, 0.22 * prof.distGain, Math.min(1800, prof.cutoffHz), Math.max(90, Math.min(300, prof.cutoffHz * 0.4)), 'missile', opts.pan, 1.2, 'world');
        tone('sawtooth', 520, 140, 0.30 * prof.durScale, 0.10 * prof.distGain, 0, 'missile', opts.pan, 1.0, 'world', prof.cutoffHz);
        tone('square', 260, 90, 0.25 * prof.durScale, 0.06 * prof.distGain, 0.03, 'missile', opts.pan, 1.0, 'world', prof.cutoffHz);
      } else {
        burst(0.35, 0.22, 1800, 300, 'missile', opts.pan, 1.2, 'cabin');
        tone('sawtooth', 520, 140, 0.3, 0.1, 0, 'missile', opts.pan, 1.0, 'cabin');
        tone('square', 260, 90, 0.25, 0.06, 0.03, 'missile', opts.pan, 1.0, 'cabin');
      }
    },
    overheat(pan) {
      burst(0.55, 0.3, 4200, 600, 'ui', pan, 0.8, 'cabin');
      tone('square', 740, 180, 0.3, 0.07, 0, 'ui', pan, 0.6, 'cabin');
    },
  };
})();
