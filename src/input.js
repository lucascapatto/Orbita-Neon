// Órbita Neon — Camada de entrada (teclado, mouse, controles touch, giroscópio e gamepad)
// Fase 4: controles touch responsivos, feedback háptico seguro e botão INFO (body.dev).

import {
  HAPTIC_CFG,
  LEVELS,
  MATCH_TIME,
  MAX_SCORE,
} from './config.js';
import { Sound } from './audio.js';

const T = window.THREE;

export function createInput(ctx) {
// Feedback háptico seguro (Android Chrome/TWA/WebView); ignora se indisponível ou aba oculta
function haptic(kind) {
  try {
    if (document.hidden || typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') return false;
    const pattern = HAPTIC_CFG[kind] !== undefined ? HAPTIC_CFG[kind] : HAPTIC_CFG.ui;
    return !!navigator.vibrate(pattern);
  } catch (e) {
    return false;
  }
}
/* ======================================================================
   ENTRADA
   ====================================================================== */
const input = { yl: false, yr: false, left: false, right: false, up: false, down: false, fire: false, pointerFire: false, missile: false, nitro: false, ax: 0, ay: 0 };
const keyMap = { KeyA: 'yl', ArrowLeft: 'left', KeyD: 'yr', ArrowRight: 'right', KeyW: 'up', ArrowUp: 'pup', KeyS: 'down', ArrowDown: 'pdown', Space: 'fire', KeyQ: 'yl', KeyE: 'yr' };
function isTypingOrAuthBlocked(e) {
  if (ctx.isAuthGateOpen && ctx.isAuthGateOpen()) return true;
  if (ctx.isMpModalOpen && ctx.isMpModalOpen()) return true;
  const t = e && e.target;
  const ae = typeof document !== 'undefined' ? document.activeElement : null;
  const isField = (el) => !!(el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable));
  return isField(t) || isField(ae);
}
window.addEventListener('keydown', (e) => {
  if (isTypingOrAuthBlocked(e)) return;
  if (keyMap[e.code]) { input[keyMap[e.code]] = true; e.preventDefault(); }
  if (e.code === 'Space') e.preventDefault();
  if ((e.code === 'Space' || e.code === 'Enter') && !e.repeat && ctx.isTutorialPaused && ctx.isTutorialPaused()) {
    e.preventDefault();
    if (ctx.advanceTutorialStep) ctx.advanceTutorialStep();
    return;
  }
  if (e.code === 'Escape' && !document.getElementById('info').classList.contains('hidden')) { Sound.init(); Sound.ui_cancel(); ctx.openInfo(false); return; }
  if (e.code === 'Escape' && ctx.state.camMode) { Sound.init(); Sound.ui_cancel(); ctx.setCamMode(false); return; }
  if (e.code === 'Escape' && ctx.state.mode === 'paused' && (cfgPanel.classList.contains('on') || helpPanel.classList.contains('on'))) {
    Sound.init(); Sound.ui_cancel(); setCfg(false); helpPanel.classList.remove('on'); return;
  }
  if (e.code === 'KeyP' || e.code === 'Escape') ctx.togglePause();
  if (e.code === 'KeyV' && !e.repeat && ctx.cycleCamView) ctx.cycleCamView();
  if (e.code === 'KeyC' && !e.repeat) {
    if (document.body.classList.contains('dev')) ctx.toggleCamMode();
    else if (ctx.cycleCamView) ctx.cycleCamView();
  }
  if (e.code === 'KeyR' && ctx.state.mode === 'over') ctx.startGameFaded();
  if (e.code === 'KeyM') ctx.toggleMute();
  if (e.code === 'KeyB' && !e.repeat) ctx.useBomb();
  if (e.code === 'KeyF' && !e.repeat) ctx.fireMissile();
  if ((e.code === 'ShiftLeft' || e.code === 'ShiftRight' || e.code === 'KeyN') && !e.repeat) toggleNitro();
  if (e.code === 'KeyI' && !e.repeat) setDevMode(!document.body.classList.contains('dev'));
  if (e.code === 'KeyG' && !e.repeat) toggleGod();
  if (e.code === 'KeyK' && !e.repeat) toggleNoAst();
});
window.addEventListener('keyup', (e) => {
  if (isTypingOrAuthBlocked(e)) return;
  if (keyMap[e.code]) { input[keyMap[e.code]] = false; e.preventDefault(); }
});

// toque: arrastar = joystick analógico sobre a casca; mouse: clique atira
let drag = null;
ctx.canvas.addEventListener('pointerdown', (e) => {
  if (ctx.state.mode !== 'playing' && !ctx.state.camMode) return;
  if (e.pointerType === 'touch') {
    if (!ctx.state.camMode && !document.body.classList.contains('padoff')) return;   // com os controles na tela, tocar o cenário não mexe na nave
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY };
    try { ctx.canvas.setPointerCapture(e.pointerId); } catch (err) {}
  } else input.pointerFire = true;
});
ctx.canvas.addEventListener('pointermove', (e) => {
  if (!drag || e.pointerId !== drag.id || (ctx.state.mode !== 'playing' && !ctx.state.camMode)) return;
  const R = 90;
  const dx = ctx.clamp((e.clientX - drag.x) / ctx.frameScale, -R, R), dy = ctx.clamp((e.clientY - drag.y) / ctx.frameScale, -R, R);
  const v = soft(dx / R, -dy / R); input.ax = v[0] * 0.75; input.ay = v[1];
});
function endDrag(e) {
  if (drag && e.pointerId === drag.id) { drag = null; input.ax = 0; input.ay = 0; }
  if (e.pointerType !== 'touch') input.pointerFire = false;
}
ctx.canvas.addEventListener('pointerup', endDrag);
ctx.canvas.addEventListener('pointercancel', endDrag);
window.addEventListener('pointerup', (e) => { if (e.pointerType !== 'touch') input.pointerFire = false; });

// controles de toque: alavanca analógica + atirar + bomba
const touchEl = document.getElementById('touch');
const stick = document.getElementById('stick');
const stickKnob = document.getElementById('stickKnob');
const bombBtn = document.getElementById('bombBtn');
const missileBtn = document.getElementById('missileBtn');
const fireBtn = document.getElementById('fireBtn');
const nitroBtn = document.getElementById('nitroBtn');
const orbBtn = document.getElementById('orbBtn');
const lockBtn = document.getElementById('lockBtn');
const btn3Btn = document.getElementById('btn3Btn');
const btn4Btn = document.getElementById('btn4Btn');
const infoOverlayEl = document.getElementById('info');
// Estado visual cacheado para atualizar classes apenas quando mudarem (zero churn no DOM)
const _vis = {
  apFire: false, apNitro: false, apBomb: false, apMissile: false, apLock: false, apChase: false, apKnob: false,
  actFire: false, actNitro: false, actBomb: false, actMissile: false, actLock: false, actOrb: false, actChase: false, actCam: false,
  actStick: false, actCross: false,
  padStickMoved: false, padStickX: 999, padStickY: 999,
};
let padBombGlowUntil = 0;
let padMissileGlowUntil = 0;
function setCls(el, cls, key, on) {
  const b = !!on;
  if (_vis[key] === b) return;
  _vis[key] = b;
  if (el) el.classList.toggle(cls, b);
}
let stickId = null;
// suaviza o analógico: ignora tremidas no centro e responde devagar perto dele
function soft(x, y) {
  const m = Math.min(1, Math.hypot(x, y));
  if (m < 0.08) return [0, 0];
  const k = Math.pow((m - 0.08) / 0.92, 1.8) / m;
  return [x * k, y * k];
}
// volta ao centro aos poucos (cerca de meio segundo)
function easeBack(el, apply) {
  cancelAnimationFrame(el._anim);
  const t0 = performance.now();
  const step = (now) => { const t = Math.max(0, now - t0) / 1000; const k = t > 0.6 ? 0 : Math.exp(-t / 0.15); apply(k); if (k > 0) el._anim = requestAnimationFrame(step); };
  el._anim = requestAnimationFrame(step);
}
function stickMove(e) {
  cancelAnimationFrame(stick._anim);
  const r = stick.getBoundingClientRect();
  const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
  const R = r.width * 0.42;
  let dx = e.clientX - cx, dy = e.clientY - cy;
  const len = Math.hypot(dx, dy) || 1;
  if (len > R) { dx = dx / len * R; dy = dy / len * R; }
  if (Math.abs(dx) < R * 0.18) dx = 0;
  if (Math.abs(dy) < R * 0.18) dy = 0;
  const v = soft(dx / R, -dy / R); look.x = v[0] * 0.7; look.y = v[1] * 0.7;
  stickKnob.style.transform = 'translate(' + (dx / ctx.frameScale).toFixed(1) + 'px,' + (dy / ctx.frameScale).toFixed(1) + 'px)';
}
function stickReset() {
  stickId = null;
  const x0 = look.x, y0 = look.y, m = /\((-?[\d.]+)px,\s*(-?[\d.]+)px/.exec(stickKnob.style.transform), px = m ? +m[1] : 0, py = m ? +m[2] : 0;
  easeBack(stick, (k) => { look.x = x0 * k; look.y = y0 * k; stickKnob.style.transform = 'translate(' + (px * k).toFixed(1) + 'px,' + (py * k).toFixed(1) + 'px)'; });
  stick.classList.remove('active');
}
stick.addEventListener('pointerdown', (e) => {
  if (ctx.state.mode !== 'playing' && !ctx.state.camMode) return;
  e.preventDefault();
  stickId = e.pointerId;
  try { stick.setPointerCapture(e.pointerId); } catch (err) {}
  stick.classList.add('active'); stickMove(e);
});
stick.addEventListener('pointermove', (e) => { if (stickId === e.pointerId) stickMove(e); });
['pointerup', 'pointercancel', 'lostpointercapture'].forEach((ev) => stick.addEventListener(ev, (e) => { if (stickId === e.pointerId) stickReset(); }));
// ---- comando por inclinação do aparelho (liga/desliga no botão INCLINAR)
const tilt = { x: 0, y: 0 };
let tiltOn = false, tiltZero = null, tiltSeen = false;
const tiltBtn = document.createElement('button');
tiltBtn.type = 'button'; tiltBtn.textContent = 'INCLINAR'; tiltBtn.id = 'tiltBtn'; tiltBtn.setAttribute('aria-pressed', 'false');
touchEl.appendChild(tiltBtn);
function onTilt(e) {
  if (!tiltOn || e.beta === null || e.gamma === null) return;
  tiltSeen = true;
  if (ctx.state.mode !== 'playing') { tiltZero = null; tilt.x = tilt.y = 0; return; }
  const D = Math.PI / 180, b = e.beta * D, g = e.gamma * D;
  const a = ((screen.orientation && screen.orientation.angle) || window.orientation || 0) * D;
  const ux = -Math.cos(b) * Math.sin(g), uy = Math.sin(b), uz = Math.cos(b) * Math.cos(g);
  const side = ux * Math.cos(a) - uy * Math.sin(a), up = ux * Math.sin(a) + uy * Math.cos(a);
  const roll = Math.asin(Math.max(-1, Math.min(1, -side))) / D, pitch = Math.atan2(up, uz) / D;
  if (!tiltZero) tiltZero = { roll, pitch, a };
  if (tiltZero.a !== a) tiltZero = { roll, pitch, a };
  const f = (d, range = 25, dead = 3, gain = 0.7) => { if (d > 180) d -= 360; if (d < -180) d += 360; return Math.sign(d) * Math.min(1, Math.max(0, Math.abs(d) - dead) / range) * gain; };
  tilt.x = f(roll - tiltZero.roll, 12, 1.5, 1); tilt.y = -f(pitch - tiltZero.pitch);
}
window.addEventListener('deviceorientation', onTilt);

['touchstart', 'touchend', 'click'].forEach((ev) => tiltBtn.addEventListener(ev, (e) => e.stopPropagation()));
tiltBtn.addEventListener('pointerup', (e) => {
  e.preventDefault(); e.stopPropagation();
  tiltOn = !tiltOn; tiltZero = null; tiltSeen = false; tilt.x = tilt.y = 0;
  tiltBtn.textContent = tiltOn ? 'LIGANDO…' : 'INCLINAR';
  tiltBtn.setAttribute('aria-pressed', 'false');
  if (!tiltOn) return;
  try { const p = window.DeviceOrientationEvent && DeviceOrientationEvent.requestPermission && DeviceOrientationEvent.requestPermission(); if (p) p.catch(() => {}); } catch (err) {}
  setTimeout(() => {
    if (!tiltOn) return;
    if (!tiltSeen) { tiltOn = false; tiltBtn.textContent = 'SEM SENSOR'; return; }
    tiltBtn.textContent = 'INCLINAR ✓'; tiltBtn.setAttribute('aria-pressed', 'true');
  }, 1200);
});
const stickR = document.getElementById('stickR'), stickRKnob = document.getElementById('stickRKnob');
const look = { x: 0, y: 0, sx: 0, sy: 0 };
let stickRId = null;
function stickRMove(e) {
  const r = stickR.getBoundingClientRect(), R = r.width * 0.42;
  let dx = e.clientX - r.left - r.width / 2, dy = e.clientY - r.top - r.height / 2;
  const len = Math.hypot(dx, dy) || 1;
  if (len > R) { dx *= R / len; dy *= R / len; }
  const v = soft(dx / R, -dy / R); look.x = v[0] * 0.7; look.y = v[1] * 0.7;
  stickRKnob.style.transform = 'translate(' + dx / ctx.frameScale + 'px,' + dy / ctx.frameScale + 'px)';
}
function stickRReset() { stickRId = null; look.x = look.y = 0; stickRKnob.style.transform = 'translate(0,0)'; }
/* ---------- alavanca de potência (fica onde soltar) e barra do leme (volta ao centro) ---------- */
input.lever = 0;
const mk = (id, parent) => { const el = document.createElement('div'); el.id = id; parent.appendChild(el); return el; };
const leverEl = mk('lever', touchEl), leverKnob = mk('leverKnob', leverEl);
const rudEl = mk('rudder', touchEl), rudKnob = mk('rudKnob', rudEl);
stickR.style.display = 'none';
const _apV = new T.Vector3(), _apQ = new T.Quaternion();
let apShown = false, apX = 0, apY = 0, apL = 0;
function showAutopilot(dt, speedMax) {
  const s = ctx.shipState, on = ctx.state.mode === 'playing' && !!(s.lockT || s.orbit);
  velFrac = ctx.clamp(s.vel / speedMax, 0, 1);
  if (crossY0 !== null) crossDraw(crossDedoX, crossDedoY);   // segurando: o botão é livre
  else {
    const cxDraw = (on && s.lockT) ? apX : (pad.ax !== 0 ? pad.ax : crossX);
    const cyDraw = (!on && pad.ay !== 0) ? -pad.ay : (1 - 2 * velFrac);
    crossDraw(cxDraw, cyDraw);                               // solto: altura da potência ou feedback do controle
  }
  setCls(fireBtn, 'apx', 'apFire', on && !!s.lockT && !!s.lockFiring && !ctx.state.overheat);
  setCls(nitroBtn, 'apx', 'apNitro', on && !!ctx.state.nitroOn);
  setCls(bombBtn, 'apx', 'apBomb', on && ctx.state.time - (s.apBomba ?? -9) < 0.5);
  setCls(missileBtn, 'apx', 'apMissile', on && ctx.state.time - (s.apMissil ?? -9) < 0.5);
  setCls(lockBtn, 'apx', 'apLock', on && !!s.attackOn && !!s.lockT);
  setCls(btn4Btn, 'apx', 'apChase', on && !!s.chase && !!s.lockT);
  if (_vis.apKnob !== on) {
    _vis.apKnob = on;
    stickKnob.classList.toggle('apk', on);
    crossKnob.classList.toggle('apk', on);
  }
  if (!on) {
    if (apShown) { apShown = false; apX = apY = 0; stickKnob.style.transform = 'translate(0,0)'; setLever(input.lever); }
    return;
  }
  if (!apShown) { apShown = true; apL = ctx.clamp(s.vel / speedMax, 0, 1); }
  // para onde o piloto está virando: direção do alvo (ou nivelamento, na órbita) no referencial da nave
  if (s.lockT) _apV.copy(ctx._lkAim).sub(s.pos); else _apV.copy(s.fwd).addScaledVector(s.dir, -s.fwd.dot(s.dir));
  _apV.normalize().applyQuaternion(_apQ.copy(s.q).invert());
  const k = 1 - Math.exp(-10 * dt);
  apX += (ctx.clamp(-Math.atan2(_apV.x, _apV.z) * 2, -1, 1) - apX) * k;
  apY += (ctx.clamp(Math.asin(ctx.clamp(_apV.y, -1, 1)) * 3 * invY, -1, 1) - apY) * k;
  const antes = apL;
  apL += (ctx.clamp(s.vel / speedMax, 0, 1) - apL) * k;
  const R = stick.offsetWidth * 0.36, n = Math.max(1, Math.hypot(apX, apY));
  stickKnob.style.transform = 'translate(' + (apX / n * R).toFixed(1) + 'px,' + (apY / n * R).toFixed(1) + 'px)';
  leverEl.style.setProperty('--p', (apL * 100).toFixed(1) + '%');
}
function setLever(p) { input.lever = p; leverEl.style.setProperty('--p', (p * 100).toFixed(1) + '%'); }
function setRudder(x) { rudKnob.style.left = (50 + x * 40) + '%'; const v = soft(x, 0); input.ax = v[0] * 0.75; }
function slider(el, onMove, onEnd) {
  let id = null;
  el.addEventListener('pointerdown', (e) => {
    if (ctx.state.mode !== 'playing' && !ctx.state.camMode) return;
    e.preventDefault(); e.stopPropagation(); id = e.pointerId; cancelAnimationFrame(el._anim);
    try { el.setPointerCapture(id); } catch (err) {}
    onMove(e, el.getBoundingClientRect());
  });
  el.addEventListener('pointermove', (e) => { if (e.pointerId === id) onMove(e, el.getBoundingClientRect()); });
  ['pointerup', 'pointercancel', 'lostpointercapture'].forEach((ev) => el.addEventListener(ev, (e) => { if (e.pointerId === id) { id = null; if (onEnd) onEnd(); } }));
}
// cruz (+): um só analógico central; horizontal = leme (volta ao centro), vertical = potência (a velocidade fica)
const crossEl = mk('cross', touchEl), crossKnob = mk('crossKnob', crossEl);
let crossX = 0, crossY = 0, crossY0 = null, crossBase = 0, crossPot = 0, crossFreio = false, velFrac = 0;
let crossDedoX = 0, crossDedoY = 0;                                     // posição do dedo no + (só para o desenho)
function crossDraw(x, y) { crossKnob.style.left = (50 + x * 34) + '%'; crossKnob.style.top = (50 + y * 34) + '%'; }
const dead = (v) => Math.abs(v) < 0.18 ? 0 : ctx.clamp(v, -1, 1);       // zona morta: um eixo não puxa o outro
slider(crossEl, (e, r) => {
  crossX = dead((e.clientX - r.left - r.width / 2) / (r.width * 0.36));
  const y = (e.clientY - r.top - r.height / 2) / (r.height * 0.36);        // -1 topo, 1 fundo
  if (crossY0 === null) { crossY0 = y; crossBase = velFrac; }
  const sobe = (crossY0 - y) / 2;                                          // subida do dedo desde o toque
  crossPot = sobe > 0.09 ? ctx.clamp(crossBase + sobe, 0, 1) : 0;              // só para cima aumenta a potência
  crossFreio = y >= 0.9;                                                   // só todo abaixado freia
  setRudder(crossX);
  crossDedoX = ctx.clamp((e.clientX - r.left - r.width / 2) / (r.width * 0.36), -1, 1);
  crossDedoY = ctx.clamp(y, -1, 1);
  crossDraw(crossDedoX, crossDedoY);
}, () => { crossX = 0; crossY0 = null; crossPot = 0; crossFreio = false; setRudder(0); });
setLever(0); setRudder(0);

stickR.addEventListener('pointerdown', (e) => {
  if (ctx.state.mode !== 'playing' && !ctx.state.camMode) return;
  e.preventDefault(); stickRId = e.pointerId;
  try { stickR.setPointerCapture(e.pointerId); } catch (err) {}
  stickRMove(e);
});
stickR.addEventListener('pointermove', (e) => { if (stickRId === e.pointerId) stickRMove(e); });
['pointerup', 'pointercancel', 'lostpointercapture'].forEach((ev) => stickR.addEventListener(ev, (e) => { if (stickRId === e.pointerId) stickRReset(); }));
bombBtn.addEventListener('pointerdown', (e) => { e.preventDefault(); haptic('bomb'); ctx.useBomb(); });
function toggleNitro() {
  if (ctx.state.mode !== 'playing') return;
  if (ctx.state.nitroArmed) { ctx.state.nitroArmed = false; haptic('ui'); return; }
  if (ctx.state.nitroLock || ctx.state.nitro < 0.10) return;   // abaixo de 10% não arma: ligaria e zeraria no mesmo toque
  ctx.state.nitroArmed = true;
  haptic('nitro');
}
nitroBtn.addEventListener('pointerdown', (e) => { e.preventDefault(); toggleNitro(); });
// painel de teste do modo desenvolvedor (pontos, tempo, invocar inimigo, imunidade e asteroides)
function refreshDevToggles() {
  const bg = document.getElementById('devGod'), bn = document.getElementById('devNoAst'), bsu = document.getElementById('devSummon');
  const bh = document.getElementById('devHits');
  if (bg) { bg.textContent = ctx.state.god ? 'IMUNIDADE: LIGADA' : 'IMUNIDADE: DESLIGADA'; bg.classList.toggle('on', !!ctx.state.god); }
  if (bn) { bn.textContent = ctx.state.noAst ? 'SEM ASTEROIDES: LIGADO' : 'SEM ASTEROIDES: DESLIGADO'; bn.classList.toggle('on', !!ctx.state.noAst); }
  if (bsu) bsu.classList.toggle('on', !!ctx.bossState.active);
  if (bh) { bh.textContent = ctx.state.showHits ? 'ÁREAS DE CONTATO: LIGADO' : 'ÁREAS DE CONTATO: DESLIGADO'; bh.classList.toggle('on', !!ctx.state.showHits); }
  const bsh = document.getElementById('devShells');
  if (bsh) { bsh.textContent = ctx.state.hideShells ? 'CASCAS: OCULTAS' : 'CASCAS: VISÍVEIS'; bsh.classList.toggle('on', !ctx.state.hideShells); }
  const bcm = document.getElementById('devCam');
  if (bcm) { bcm.textContent = ctx.state.camMode ? 'MODO CÂMERA: LIGADO' : 'MODO CÂMERA: DESLIGADO'; bcm.classList.toggle('on', !!ctx.state.camMode); }
}


function toggleShells() {
  ctx.state.hideShells = !ctx.state.hideShells;
  ctx.applyShellVisibility();
  refreshDevToggles();
  ctx.toast('CASCAS', ctx.state.hideShells ? 'TODAS OCULTAS' : 'CASCAS VISÍVEIS');
}
// botão de nível: sobe um estágio por clique (chega ao 5 e chama o chefe)
function devLevelUp() {
  if (ctx.state.mode !== 'playing' && ctx.state.mode !== 'paused') return;
  if (ctx.state.level >= LEVELS) { ctx.toast('NÍVEL', 'JÁ ESTÁ NO MÁXIMO'); return; }
  const nl = ctx.state.level + 1;
  ctx.state.score = Math.max(ctx.state.score, Math.min(MAX_SCORE, Math.ceil(nl * MAX_SCORE / LEVELS)));   // pontos acompanham o nível
  ctx.ui.score.textContent = ctx.fmtScore(ctx.state.score);
  ctx.levelUp(nl);
}
// invocar inimigo: traz a nave inimiga (chefe) para a casca agora, mesmo antes do nível 5 — sempre uma nova, casco cheio, vinda de trás do buraco negro
function devSummonEnemy() {
  if (ctx.state.mode !== 'playing' && ctx.state.mode !== 'paused') return;
  ctx.clearBoss();
  ctx.spawnBoss();
  refreshDevToggles();
  ctx.toast('INIMIGO', 'NAVE INIMIGA INVOCADA');
}
// imunidade: as DUAS naves (a sua e a inimiga) ficam sem tomar dano nenhum — tiro, asteroide ou encostão
function toggleGod() {
  ctx.state.god = !ctx.state.god;
  refreshDevToggles();
  ctx.toast('IMUNIDADE', ctx.state.god ? 'AS DUAS NAVES NÃO SOFREM DANO' : 'DANO NORMAL');
}
// limpa todos os asteroide da casca e bloqueia os novos; desligar volta a gerar
function toggleNoAst() {
  ctx.state.noAst = !ctx.state.noAst;
  if (ctx.state.noAst) {
    for (let i = ctx.asteroids.length - 1; i >= 0; i--) ctx.removeAsteroid(i, true);
    ctx.state.shake = Math.max(ctx.state.shake, 0.5);
  } else {
    ctx.state.spawnT = 0;
  }
  refreshDevToggles();
  ctx.toast('ASTEROIDES', ctx.state.noAst ? 'TODOS DESTRUÍDOS — NOVOS BLOQUEADOS' : 'GERAÇÃO RETOMADA');
}
{
  const bl = document.getElementById('devLevel'), bt = document.getElementById('devTime');
  const bsu = document.getElementById('devSummon');
  const bg = document.getElementById('devGod'), bn = document.getElementById('devNoAst');
  const bh = document.getElementById('devHits');
  const live = () => ctx.state.mode === 'playing' || ctx.state.mode === 'paused';
  if (bl) bl.addEventListener('click', (e) => { e.preventDefault(); bl.blur(); if (live()) devLevelUp(); });
  if (bt) bt.addEventListener('click', (e) => { e.preventDefault(); bt.blur(); if (live()) ctx.state.run = Math.min(MATCH_TIME, ctx.state.run + 300); });
  if (bsu) bsu.addEventListener('click', (e) => { e.preventDefault(); bsu.blur(); if (live()) devSummonEnemy(); });
  if (bg) bg.addEventListener('click', (e) => { e.preventDefault(); bg.blur(); toggleGod(); });
  if (bn) bn.addEventListener('click', (e) => { e.preventDefault(); bn.blur(); toggleNoAst(); });
  if (bh) bh.addEventListener('click', (e) => { e.preventDefault(); bh.blur(); ctx.toggleHitShells(); });
  const bsh = document.getElementById('devShells');
  if (bsh) bsh.addEventListener('click', (e) => { e.preventDefault(); bsh.blur(); toggleShells(); });
  const bcm = document.getElementById('devCam');
  if (bcm) bcm.addEventListener('click', (e) => { e.preventDefault(); bcm.blur(); ctx.toggleCamMode(); });
}
const helpBtn = document.getElementById('helpBtn'), helpPanel = document.getElementById('helpPanel');
// botão de configurações (só na pausa): abre o painel com inclinar, inverter, botões e sensores
const cfgBtn = document.getElementById('cfgBtn'), cfgPanel = document.getElementById('cfgPanel');
function setCfg(on) {
  cfgPanel.classList.toggle('on', on);
  cfgBtn.setAttribute('aria-expanded', String(on));
}
cfgBtn.addEventListener('click', () => { cfgBtn.blur(); helpPanel.classList.remove('on'); setCfg(!cfgPanel.classList.contains('on')); });
helpBtn.addEventListener('click', () => { setCfg(false); helpPanel.classList.toggle('on'); });
// botão INFO (desenvolvedor): liga/desliga a linha de diagnóstico e o painel de teste; começa desativado
const devBtn = document.getElementById('devBtn');
function setDevMode(on) {
  document.body.classList.toggle('dev', !!on);
  // o INFO mostra só o diagnóstico: as cascas não mudam de aparência
}
setDevMode(false);
devBtn.addEventListener('click', () => { devBtn.blur(); haptic('ui'); setDevMode(!document.body.classList.contains('dev')); });
missileBtn.addEventListener('pointerdown', (e) => { e.preventDefault(); haptic('missile'); ctx.fireMissile(); });
fireBtn.addEventListener('pointerdown', (e) => { e.preventDefault(); haptic('fire'); input.fire = true; if (!ctx.state.overheat) input.burst = true; });
['pointerup', 'pointercancel', 'pointerleave'].forEach((ev) => fireBtn.addEventListener(ev, (e) => { e.preventDefault(); input.fire = false; }));
const isTouch = matchMedia('(pointer: coarse)').matches || ('ontouchstart' in window);
if (isTouch) {
  document.body.classList.add('touch');
  const onFirstTouchFs = () => {
    if (ctx.tryAutoFullscreen) ctx.tryAutoFullscreen();
  };
  window.addEventListener('pointerdown', onFirstTouchFs, { once: true, passive: true });
}


// ---------- Controle Bluetooth / Gamepad API (zero alocações por frame) ----------
const PAD_DEADZONE = 0.15;
const PAD_CURVE = 1.65;
const _ls = { x: 0, y: 0 };
const _rs = { x: 0, y: 0 };
const pad = {
  ax: 0, ay: 0, rx: 0, ry: 0,
  up: 0, down: 0, yl: 0, yr: 0,
  left: 0, right: 0, fire: false,
  connected: false, active: false, id: '',
  prev: new Uint8Array(18),
};
let preferredPadIndex = -1;
let lastConnectedIndex = -1;
let padUiActive = false;
let padToastTimer = 0;
const padToastEl = document.getElementById('padToast');

// Deadzone 1D com curva suave para gatilhos e eixos escalares
function dz(v) {
  const av = Math.abs(v);
  if (av <= PAD_DEADZONE) return 0;
  const norm = Math.min(1, (av - PAD_DEADZONE) / (1 - PAD_DEADZONE));
  return Math.sign(v) * Math.pow(norm, 1.4);
}

// Deadzone radial com curva suave, escrevendo diretamente no objeto reutilizável (sem alocação)
function radialStick(x, y, out) {
  const m = Math.hypot(x, y);
  if (m <= PAD_DEADZONE) {
    out.x = 0;
    out.y = 0;
    return;
  }
  const norm = Math.min(1, (m - PAD_DEADZONE) / (1 - PAD_DEADZONE));
  const scaled = Math.pow(norm, PAD_CURVE) / m;
  out.x = x * scaled;
  out.y = y * scaled;
}

function readAxis(g, i) {
  return (g && g.axes && i < g.axes.length) ? (g.axes[i] || 0) : 0;
}

function readBtn(g, i) {
  if (!g || !g.buttons || i >= g.buttons.length || !g.buttons[i]) return 0;
  const bt = g.buttons[i];
  return bt.value || (bt.pressed ? 1 : 0);
}

function formatPadName(rawId) {
  const clean = String(rawId || '')
    .replace(/\([^)]*\)/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toUpperCase();
  if (!clean) return 'CONTROLE BLUETOOTH';
  return clean.length > 26 ? clean.slice(0, 26).trim() : clean;
}

function showPadToast(msg, isOff) {
  if (!padToastEl) return;
  padToastEl.textContent = msg;
  padToastEl.classList.toggle('off', !!isOff);
  padToastEl.classList.add('on');
  clearTimeout(padToastTimer);
  padToastTimer = setTimeout(() => {
    padToastEl.classList.remove('on');
  }, 2400);
}

function setGamepadActive(on) {
  const next = !!on;
  if (next === padUiActive) return;
  padUiActive = next;
  pad.active = next;
  document.body.classList.toggle('gamepad-active', next);
}

function zeroPadState() {
  pad.ax = 0; pad.ay = 0; pad.rx = 0; pad.ry = 0;
  pad.up = 0; pad.down = 0; pad.yl = 0; pad.yr = 0;
  pad.left = 0; pad.right = 0; pad.fire = false;
}

function safeGetGamepads() {
  try {
    if (typeof navigator === 'undefined' || typeof navigator.getGamepads !== 'function') return null;
    return navigator.getGamepads() || null;
  } catch (err) {
    return null;
  }
}

function findActiveGamepad(pads) {
  if (!pads) return null;
  const len = pads.length || 0;
  if (preferredPadIndex >= 0 && preferredPadIndex < len) {
    const pref = pads[preferredPadIndex];
    if (pref && pref.connected) return pref;
  }
  for (let i = 0; i < len; i++) {
    const g = pads[i];
    if (g && g.connected) return g;
  }
  return null;
}

// Restaura imediatamente a opacidade dos controles touch ao tocar na tela
window.addEventListener('pointerdown', (e) => {
  if (e.pointerType === 'touch') setGamepadActive(false);
}, { passive: true });
window.addEventListener('touchstart', () => {
  setGamepadActive(false);
}, { passive: true });

window.addEventListener('gamepadconnected', (e) => {
  const g = e && e.gamepad;
  if (!g) return;
  preferredPadIndex = g.index;
  lastConnectedIndex = g.index;
  pad.connected = true;
  pad.id = g.id || '';
  showPadToast('🎮 CONECTADO · ' + formatPadName(pad.id), false);
});

function clearPadActiveVisuals() {
  setCls(fireBtn, 'is-active', 'actFire', false);
  setCls(nitroBtn, 'is-active', 'actNitro', false);
  setCls(bombBtn, 'is-active', 'actBomb', false);
  setCls(missileBtn, 'is-active', 'actMissile', false);
  setCls(lockBtn, 'is-active', 'actLock', false);
  setCls(orbBtn, 'is-active', 'actOrb', false);
  setCls(btn3Btn, 'is-active', 'actCam', false);
  setCls(btn4Btn, 'is-active', 'actChase', false);
  setCls(stick, 'is-active', 'actStick', false);
  setCls(crossEl, 'is-active', 'actCross', false);
  if (_vis.padStickMoved && stickId === null && !apShown) {
    _vis.padStickMoved = false;
    _vis.padStickX = 999;
    _vis.padStickY = 999;
    stickKnob.style.transform = 'translate(0,0)';
  }
}

// Navegação de foco de UI via controle Bluetooth (array pré-alocado, ativo somente fora de playing)
const _padUiList = [];
let _padUiIdx = -1;
let _padUiEl = null;
let _padNavAt = 0;

function clearPadUiFocus() {
  if (_padUiEl) {
    _padUiEl.classList.remove('ui-focus');
    _padUiEl = null;
  }
  _padUiIdx = -1;
}

function setPadUiFocus(idx) {
  const el = _padUiList[idx] || null;
  if (_padUiEl && _padUiEl !== el) _padUiEl.classList.remove('ui-focus');
  _padUiIdx = el ? idx : -1;
  _padUiEl = el;
  if (_padUiEl) _padUiEl.classList.add('ui-focus');
}

function pushVisibleBtn(idOrEl) {
  const el = typeof idOrEl === 'string' ? document.getElementById(idOrEl) : idOrEl;
  if (!el || el.offsetParent === null) return;
  _padUiList.push(el);
}

function collectPadUiButtons(mode, infoOpen) {
  _padUiList.length = 0;
  if (infoOpen) {
    pushVisibleBtn('infoBack');
  } else if (mode === 'menu') {
    pushVisibleBtn('startBtn');
    pushVisibleBtn('tutorialBtn');
    pushVisibleBtn('infoBtn');
  } else if (mode === 'over') {
    pushVisibleBtn('againBtn');
  } else if (mode === 'paused') {
    if (cfgPanel && cfgPanel.classList.contains('on')) {
      const box = document.getElementById('pauseOpts');
      if (box) {
        for (let i = 0; i < box.children.length; i++) {
          if (box.children[i].tagName === 'BUTTON') pushVisibleBtn(box.children[i]);
        }
      }
      pushVisibleBtn('cfgClose');
    } else {
      pushVisibleBtn('resumeBtn');
      pushVisibleBtn('cfgBtn');
      pushVisibleBtn('helpBtn');
      pushVisibleBtn('muteBtn');
      pushVisibleBtn('devBtn');
    }
  }
}

window.addEventListener('gamepaddisconnected', (e) => {
  const g = e && e.gamepad;
  const discIdx = g ? g.index : -1;
  if (discIdx === lastConnectedIndex || discIdx === preferredPadIndex) {
    zeroPadState();
    clearPadActiveVisuals();
    pad.prev.fill(0);
    const other = findActiveGamepad(safeGetGamepads());
    if (other && other.index !== discIdx) {
      preferredPadIndex = other.index;
      lastConnectedIndex = other.index;
      pad.connected = true;
      pad.id = other.id || '';
      showPadToast('🎮 CONECTADO · ' + formatPadName(pad.id), false);
    } else {
      preferredPadIndex = -1;
      lastConnectedIndex = -1;
      pad.connected = false;
      pad.id = '';
      setGamepadActive(false);
      showPadToast('🎮 CONTROLE DESCONECTADO', true);
    }
  }
});

function pollPad() {
  if ((ctx.isAuthGateOpen && ctx.isAuthGateOpen()) || (ctx.isMpModalOpen && ctx.isMpModalOpen())) {
    zeroPadState();
    clearPadActiveVisuals();
    return;
  }
  const g = findActiveGamepad(safeGetGamepads());
  if (!g) {
    if (pad.connected) {
      preferredPadIndex = -1;
      lastConnectedIndex = -1;
      pad.connected = false;
      pad.id = '';
      pad.prev.fill(0);
      setGamepadActive(false);
      showPadToast('🎮 CONTROLE DESCONECTADO', true);
    }
    zeroPadState();
    clearPadActiveVisuals();
    return;
  }

  // Detecta controle conectado antes do registro dos listeners ou sem evento gamepadconnected
  if (!pad.connected || g.index !== lastConnectedIndex) {
    preferredPadIndex = g.index;
    lastConnectedIndex = g.index;
    pad.connected = true;
    pad.id = g.id || '';
    showPadToast('🎮 CONECTADO · ' + formatPadName(pad.id), false);
  }

  // Mapeamento dos analógicos (espelhando #stick esquerdo e #cross direito):
  // Analógico esquerdo (eixo 0): girar no eixo em relação ao bico (rx / roll)
  // Analógico esquerdo (eixo 1): subir / descer o bico (ry / pitch, respeita invY)
  radialStick(readAxis(g, 0), readAxis(g, 1), _ls);
  pad.rx = _ls.x;
  pad.ry = -_ls.y;

  // Analógico direito (eixo 2): leme / guinada (ax / yaw via -ctx.pad.ax)
  // Analógico direito (eixo 3): aceleração (cima) / freio (baixo) (ay / throttle)
  radialStick(readAxis(g, 2), readAxis(g, 3), _rs);
  const dUp = readBtn(g, 12) > 0.5 ? 1 : 0;
  const dDown = readBtn(g, 13) > 0.5 ? 1 : 0;
  const dLeft = readBtn(g, 14) > 0.5 ? 1 : 0;
  const dRight = readBtn(g, 15) > 0.5 ? 1 : 0;
  pad.ax = ctx.clamp(_rs.x, -1, 1);
  pad.ay = -_rs.y;
  pad.left = 0;
  pad.right = 0;
  pad.yl = 0;
  pad.yr = 0;

  // Leitura escalar dos botões do padrão Standard Gamepad
  const bA = readBtn(g, 0) > 0.5 ? 1 : 0;
  const bB = readBtn(g, 1) > 0.5 ? 1 : 0;
  const bX = readBtn(g, 2) > 0.5 ? 1 : 0;
  const bY = readBtn(g, 3) > 0.5 ? 1 : 0;
  const bLB = readBtn(g, 4) > 0.5 ? 1 : 0;
  const bRB = readBtn(g, 5) > 0.5 ? 1 : 0;
  const bLT = readBtn(g, 6) > 0.35 ? 1 : 0;
  const bRT = readBtn(g, 7) > 0.25 ? 1 : 0;
  const bSelect = readBtn(g, 8) > 0.5 ? 1 : 0;
  const bStart = readBtn(g, 9) > 0.5 ? 1 : 0;
  const bL3 = readBtn(g, 10) > 0.5 ? 1 : 0;
  const bR3 = readBtn(g, 11) > 0.5 ? 1 : 0;

  const mode = ctx.state.mode;
  const playing = mode === 'playing';
  const infoOpen = !!(infoOverlayEl && !infoOverlayEl.classList.contains('hidden'));
  const prev = pad.prev;
  const nowMs = performance.now();

  // Tiro contínuo: RT/R2 ou A/Cross
  pad.fire = playing && (bA === 1 || bRT === 1);

  // Bomba EMP: LB/L1 ou X/Square
  const bombEdge = (bLB === 1 && !prev[4]) || (bX === 1 && !prev[2]);
  if (bombEdge && playing) {
    padBombGlowUntil = nowMs + 350;
    haptic('bomb');
    ctx.useBomb();
  }

  // Nitro / aceleração: RB/R1 ou B/Circle (em B também fecha painéis abertos fora da partida)
  const bClosedPanel = (bB === 1 && !prev[1]) && (
    infoOpen ||
    (mode === 'paused' && (cfgPanel.classList.contains('on') || helpPanel.classList.contains('on')))
  );
  if (bB === 1 && !prev[1] && infoOpen) {
    if (ctx.triggerUiFx) ctx.triggerUiFx(document.getElementById('infoBack'), 'cancel');
    ctx.openInfo(false);
    clearPadUiFocus();
  } else if (bB === 1 && !prev[1] && mode === 'paused' && (cfgPanel.classList.contains('on') || helpPanel.classList.contains('on'))) {
    if (ctx.triggerUiFx) ctx.triggerUiFx(document.getElementById('cfgClose'), 'cancel');
    setCfg(false);
    helpPanel.classList.remove('on');
    clearPadUiFocus();
  } else {
    const nitroEdge = (bRB === 1 && !prev[5]) || (bB === 1 && !prev[1]);
    if (nitroEdge && playing) toggleNitro();
  }
  const nitroHeld = !bClosedPanel && (bRB === 1 || bB === 1);
  pad.up = (playing && nitroHeld && !ctx.state.nitroOn && (ctx.state.nitroLock || ctx.state.nitro < 0.10)) ? 1 : 0;
  pad.down = 0;

  // Trava de mira (Y/Triangle) e troca direta de alvo (R3)
  if (bY === 1 && !prev[3] && playing && ctx.toggleLock) ctx.toggleLock();
  if (bR3 === 1 && !prev[11] && playing && ctx.cycleTarget) ctx.cycleTarget();

  // Míssil teleguiado (LT/L2)
  if (bLT === 1 && !prev[6] && playing) {
    padMissileGlowUntil = nowMs + 350;
    haptic('missile');
    ctx.fireMissile();
  }

  // Modos auxiliares v17: D-pad direita = Órbita, D-pad esquerda = Seguir mais próximo dos 3 em V, D-pad cima / Select = Câmera
  const orbitEdge = (dRight === 1 && !prev[15]);
  const chaseEdgeV = (dLeft === 1 && !prev[14]);
  const chaseEdgeL3 = (bL3 === 1 && !prev[10]);
  const camEdge = (dUp === 1 && !prev[12]) || (bSelect === 1 && !prev[8]);
  if (orbitEdge && playing && ctx.toggleOrbit) ctx.toggleOrbit();
  if (chaseEdgeV && playing && ctx.toggleChase) ctx.toggleChase(true);
  else if (chaseEdgeL3 && playing && ctx.toggleChase) ctx.toggleChase(false);
  if (camEdge && playing && ctx.cycleCamView) ctx.cycleCamView();

  // Navegação de UI fora da partida (D-pad / analógico esquerdo com debounce, zero custo em playing)
  if (playing) {
    clearPadUiFocus();
  } else {
    const navNext = (dDown === 1 && !prev[13]) || (dRight === 1 && !prev[15]) || (_ls.y > 0.55 || _ls.x > 0.55);
    const navPrev = (dUp === 1 && !prev[12]) || (dLeft === 1 && !prev[14]) || (_ls.y < -0.55 || _ls.x < -0.55);
    if ((navNext || navPrev) && (nowMs - _padNavAt >= 200)) {
      collectPadUiButtons(mode, infoOpen);
      if (_padUiList.length > 0) {
        _padNavAt = nowMs;
        let nextIdx = _padUiIdx;
        if (nextIdx < 0 || nextIdx >= _padUiList.length) nextIdx = 0;
        else nextIdx = (nextIdx + (navNext ? 1 : -1) + _padUiList.length) % _padUiList.length;
        setPadUiFocus(nextIdx);
        Sound.init();
        Sound.ui_hover();
      }
    }
  }

  // Start/Menu: fecha manual, inicia/reinicia no menu ou pausa/retoma durante a partida
  if (bStart === 1 && !prev[9]) {
    if (infoOpen) {
      if (ctx.triggerUiFx) ctx.triggerUiFx(document.getElementById('infoBack'), 'cancel');
      ctx.openInfo(false);
      clearPadUiFocus();
    } else if (mode === 'menu' || mode === 'over') {
      const targetBtn = document.getElementById(mode === 'menu' ? 'startBtn' : 'againBtn');
      if (ctx.triggerUiFx) ctx.triggerUiFx(targetBtn, 'start');
      else Sound.init();
      if (ctx.tryAutoFullscreen) ctx.tryAutoFullscreen();
      ctx.startGameFaded();
    } else if (mode === 'playing' || mode === 'paused') {
      if (ctx.triggerUiFx) ctx.triggerUiFx(document.getElementById('pauseBtn'), 'click');
      ctx.togglePause();
    }
  } else if (bA === 1 && !prev[0] && playing && ctx.isTutorialPaused && ctx.isTutorialPaused()) {
    if (ctx.advanceTutorialStep) ctx.advanceTutorialStep();
  } else if (bA === 1 && !prev[0] && !playing) {
    if (_padUiEl && document.body.contains(_padUiEl)) {
      _padUiEl.click();
    } else if (!infoOpen && (mode === 'menu' || mode === 'over')) {
      const targetBtn = document.getElementById(mode === 'menu' ? 'startBtn' : 'againBtn');
      if (ctx.triggerUiFx) ctx.triggerUiFx(targetBtn, 'start');
      else Sound.init();
      if (ctx.tryAutoFullscreen) ctx.tryAutoFullscreen();
      ctx.startGameFaded();
    }
  }

  // Feedback visual ao vivo nos botões touch (apenas durante playing e quando o estado mudar)
  if (!playing) {
    clearPadActiveVisuals();
  } else {
    setCls(fireBtn, 'is-active', 'actFire', pad.fire);
    setCls(nitroBtn, 'is-active', 'actNitro', nitroHeld || !!ctx.state.nitroOn);
    setCls(bombBtn, 'is-active', 'actBomb', (bLB === 1 || bX === 1) || nowMs < padBombGlowUntil);
    setCls(missileBtn, 'is-active', 'actMissile', bLT === 1 || nowMs < padMissileGlowUntil);
    setCls(lockBtn, 'is-active', 'actLock', bY === 1 || bR3 === 1);
    setCls(orbBtn, 'is-active', 'actOrb', dRight === 1);
    setCls(btn3Btn, 'is-active', 'actCam', dUp === 1 || bSelect === 1);
    setCls(btn4Btn, 'is-active', 'actChase', bL3 === 1 || dLeft === 1);
    const stickActive = pad.rx !== 0 || pad.ry !== 0;
    const crossActive = pad.ax !== 0 || pad.ay !== 0 || pad.up > 0;
    setCls(stick, 'is-active', 'actStick', stickActive);
    setCls(crossEl, 'is-active', 'actCross', crossActive);
    if (stickId === null && !apShown) {
      if (stickActive) {
        const R = (stick.offsetWidth || 112) * 0.34;
        const px = Math.round(pad.rx * R);
        const py = Math.round(-pad.ry * R);
        if (px !== _vis.padStickX || py !== _vis.padStickY) {
          _vis.padStickX = px;
          _vis.padStickY = py;
          _vis.padStickMoved = true;
          stickKnob.style.transform = 'translate(' + px + 'px,' + py + 'px)';
        }
      } else if (_vis.padStickMoved) {
        _vis.padStickMoved = false;
        _vis.padStickX = 999;
        _vis.padStickY = 999;
        stickKnob.style.transform = 'translate(0,0)';
      }
    }
  }

  // Atenua parcialmente controles touch (0.42) assim que qualquer eixo ou botão for utilizado
  const anyInput = (
    _ls.x !== 0 || _ls.y !== 0 || _rs.x !== 0 || _rs.y !== 0 ||
    bA || bB || bX || bY || bLB || bRB || bLT || bRT ||
    bSelect || bStart || bL3 || bR3 || dUp || dDown || dLeft || dRight
  );
  if (anyInput) setGamepadActive(true);

  prev[0] = bA; prev[1] = bB; prev[2] = bX; prev[3] = bY;
  prev[4] = bLB; prev[5] = bRB; prev[6] = bLT; prev[7] = bRT;
  prev[8] = bSelect; prev[9] = bStart; prev[10] = bL3; prev[11] = bR3;
  prev[12] = dUp; prev[13] = dDown; prev[14] = dLeft; prev[15] = dRight;
}

const camKeys = {}, camPtr = new Map();
window.addEventListener('keydown', (e) => { camKeys[e.code] = true; });
window.addEventListener('keyup', (e) => { camKeys[e.code] = false; });
window.addEventListener('blur', () => { for (const k in camKeys) camKeys[k] = false; camPtr.clear(); });
function camAxes() {
  const c = ctx.state.cam, cp = Math.cos(c.pitch);
  const f = new T.Vector3(Math.sin(c.yaw) * cp, Math.sin(c.pitch), Math.cos(c.yaw) * cp);
  const r = new T.Vector3(-Math.cos(c.yaw), 0, Math.sin(c.yaw));
  return { f, r, u: r.clone().cross(f) };
}

let invY = 1;
const invBtn = document.getElementById('invBtn');
function setInvY(on) { invY = on ? -1 : 1; invBtn.setAttribute('aria-pressed', String(on)); }
try { setInvY(localStorage.getItem('orbita_inverter_y') === '1'); } catch (e) {}
invBtn.addEventListener('click', () => {
  setInvY(invY === 1);
  try { localStorage.setItem('orbita_inverter_y', invY === -1 ? '1' : '0'); } catch (e) {}
  invBtn.blur();
});
document.getElementById('padBtn').addEventListener('click', (e) => {
  document.body.classList.toggle('padoff');
  stickReset(); stickRReset(); input.fire = false;
  e.currentTarget.blur();
});
ctx.applyShellVisibility();
refreshDevToggles();


  Object.assign(ctx, {
    camKeys,
    dead,
    devSummonEnemy,
    dz,
    haptic,
    input,
    isTouch,
    look,
    mk,
    pad,
    pollPad,
    refreshDevToggles,
    setCfg,
    setDevMode,
    showAutopilot,
    stickRReset,
    stickReset,
    tilt,
    toggleNitro,
    toggleShells,
    touchEl,
  });
  Object.defineProperty(ctx, 'crossFreio', { enumerable: true, configurable: true, get: () => crossFreio, set: (v) => { crossFreio = v; } });
  Object.defineProperty(ctx, 'crossPot', { enumerable: true, configurable: true, get: () => crossPot, set: (v) => { crossPot = v; } });
  Object.defineProperty(ctx, 'drag', { enumerable: true, configurable: true, get: () => drag, set: (v) => { drag = v; } });
  Object.defineProperty(ctx, 'invY', { enumerable: true, configurable: true, get: () => invY, set: (v) => { invY = v; } });
  Object.defineProperty(ctx, 'velFrac', { enumerable: true, configurable: true, get: () => velFrac, set: (v) => { velFrac = v; } });
  return ctx;
}
