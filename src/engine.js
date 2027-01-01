// Órbita Neon — Motor principal, estado de jogo, loop e medidor de performance (FPS / frame-time)
// Fase 1: orquestração ES Module preservando 100% da jogabilidade original.

import {
  ACCEL_BASE,
  ACCEL_BASE2,
  ACCEL_POW,
  ACCEL_POW2,
  ACCEL_RATE1,
  ACCEL_RATE2,
  AUDIO_CFG,
  LIM_COOL_T,
  AST_TIERS,
  AUTO_RAMP,
  BH_ZONE_CFG,
  BOMB_CD,
  BOSS_HP_MAX,
  BOSS_MODE_LABEL,
  BOSS_SEEKER_AMMO,
  BULLET_REACH,
  C_US,
  DEATH_T,
  DIFF_SHELL_CFG,
  DUST_CONTACT,
  DUST_SIZE,
  HEAT_COOL,
  HEAT_HOLD,
  HEAT_LOCK_COOL,
  HEAT_RESUME,
  HEAT_SHOT,
  HOLE_K,
  HUD_CFG,
  INTRO_PHI0,
  INTRO_R0,
  INTRO_T,
  LEVELS,
  LEVEL_SHELLS,
  LIMIT_OUT,
  LIM_HEAT_T,
  LOW_LIMIT,
  MATCH_TIME,
  MAX_SCORE,
  NITRO_HEAT_COOL,
  NITRO_HEAT_HOLD,
  NITRO_HEAT_LOCK_COOL,
  NITRO_HEAT_RESUME,
  NITRO_HEAT_USE,
  NITRO_MUL,
  NITRO_RECHARGE,
  NITRO_TIME,
  PERF_METER_CFG,
  PHYSICS_CFG,
  R_MAX,
  R_MIN,
  SHIP_H,
  SHIP_K,
  SHIP_REF_DIMS,
  SHIP_SCALE,
  SHIP_TAIL,
  SHIP_TAIL_X,
  SHIP_W,
  SLOW_EDGE,
  START_SHELL,
  TUTORIAL_CFG,
  TUTORIAL_STEPS,
  TURN_STOP,
  TURN_STOP_POW,
  VFX_CFG,
} from './config.js';
import { Sound } from './audio.js';
import { createRenderer, webglAvailable, gpuFail } from './renderer.js';
import { createEntities } from './entities.js';
import { createInput } from './input.js';
import { createAuthManager } from './auth.js';
import { createMultiplayerManager } from './mp.js';

const T = window.THREE;

(function bootstrap() {
  if (!webglAvailable()) {
    gpuFail(null, null);
    return;
  }

  const ctx = {};
  let authMgr = null;
  let mpMgr = null;


const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const lerp = (a, b, t) => a + (b - a) * t;
const damp = (a, b, l, dt) => a + (b - a) * (1 - Math.exp(-l * dt));
const rnd = (a, b) => (b === undefined ? Math.random() * a : a + Math.random() * (b - a));
const fmtBR = (v, d = 1) => v.toFixed(d).replace('.', ',');
// distância da câmera (zoom) conforme o raio do horizonte: com o buraco negro pequeno a câmera fica mais
// longe — o bastante para a casca e o horizonte caberem juntos no quadro — e volta à distância antiga
// (R / R_MAX) perto do tamanho máximo. Os objetos do mundo acompanham essa escala.
const camZoomFor = (R) => Math.max(R / R_MAX, Math.min(1.16, 1.16 - 0.125 * (R / HOLE_K - R_MIN)));   // objetos mantêm a escala
const wscale = () => camZoomFor(state.R);
const sk = () => SHIP_K * wscale();            // SHIP_K na escala do buraco negro atual
const fmtScore = (n) => String(Math.max(0, Math.min(MAX_SCORE, Math.round(n)))).padStart(6, '0');
const fmtTime = (s) => {
  const t = Math.max(0, Math.min(MATCH_TIME, Math.floor(s)));
  const m = Math.floor(t / 60), ss = t % 60;
  return (m < 10 ? '0' : '') + m + ':' + (ss < 10 ? '0' : '') + ss;
};

/* ======================================================================
   RENDERER, CENA, CÂMERA
   ====================================================================== */

/* ======================================================================
   ESTADO DO JOGO
   ====================================================================== */
const state = {
  mode: 'menu', // menu | playing | paused | over
  score: 0, level: 0, hull: 100, combo: 0, comboT: 0,
  invuln: 0, shieldPulse: 0, god: false, noAst: false, showHits: false, hideShells: true, sensors: true,
  diffShell: DIFF_SHELL_CFG.startShell, camView: 0, tutorial: false,
  camMode: false, camPrev: null, camSaved: null, cam: { az: 0, el: 0.5, dist: 14 }, run: 0, time: 0, R: R_MIN, Rtarget: R_MIN, speedMul: 1, slow: 1,
  flash: 0, hurt: 0, fade: 0, shake: 0, hitstop: 0, motionBlur: 0, spawnT: 0, fireCD: 0, toasts: 0, spin: 0, camPsi: 0.69, bombCD: 0, missileCD: 0, nitro: 1, nitroOn: false, nitroArmed: false, nitroLock: false, nitroHeat: 0, nitroHeatHold: 0, heat: 0, heatHold: 0, overheat: false,
  best: 0, victoryT: 0, victoryR0: 3, finalScale: false, introT: 0, introTh: 1.45,
};
// Estado e vetores fixos de camera shake direcional e hitstop (zero alocações no loop)
const _shakeKick = new T.Vector3();
const _shakeDir = new T.Vector3();
const _shakeAxis = new T.Vector3();
const _shakeQ = new T.Quaternion();
function triggerHitstop(dur) {
  if (dur > 0 && state.mode === 'playing') state.hitstop = Math.max(state.hitstop, dur);
}
function addShake(amount, fromPos) {
  const a = Math.max(0, amount || 0);
  state.shake = Math.min(1.5, Math.max(state.shake, a));
  if (fromPos && fromPos.isVector3 && ctx.ship) {
    _shakeDir.copy(ctx.ship.position).sub(fromPos);
    const len = _shakeDir.length();
    if (len > 1e-4) {
      _shakeDir.multiplyScalar((VFX_CFG.shake.dirKick * Math.min(1.2, a)) / len);
      _shakeKick.add(_shakeDir);
    }
  }
}
// Vetores fixos para áudio espacial 360° (panning estéreo + distância ao casco, zero alocações)
const _panV = new T.Vector3(), _panRight = new T.Vector3(), _panRel = new T.Vector3();
const _spatialOut = { pan: 0, dist: 0, normDist: 0 };
function spatialFromWorld(worldPos, out) {
  const res = out || _spatialOut;
  if (!worldPos || !ctx.camera || typeof worldPos.x !== 'number') {
    res.pan = 0; res.dist = 0; res.normDist = 0;
    return res;
  }
  const refPos = ctx.ship ? ctx.ship.position : ctx.camera.position;
  _panRel.copy(worldPos).sub(refPos);
  const dist = _panRel.length();
  let pan = 0;
  if (dist > 1e-4) {
    _panRight.set(1, 0, 0).applyQuaternion(ctx.camera.quaternion);
    pan = clamp((_panRel.dot(_panRight) / dist) * AUDIO_CFG.maxPan, -AUDIO_CFG.maxPan, AUDIO_CFG.maxPan);
  }
  const vac = AUDIO_CFG.vacuum;
  res.pan = pan;
  res.dist = dist;
  res.normDist = clamp((dist - vac.nearDist) / Math.max(1e-3, vac.farDist - vac.nearDist), 0, 1);
  return res;
}
function panFromWorld(worldPos) {
  return spatialFromWorld(worldPos, _spatialOut).pan;
}
try { state.best = parseInt(localStorage.getItem('horizonte_best') || '0', 10) || 0; } catch (e) { state.best = 0; }
const SHELL_R = 7.5;                                         // raio da casca (unidades de jogo, antes da escala de tela)
// velocidade orbital real na casca em volta de um buraco negro de horizonte R (rad/s):
// v = √(GM/r) = c·√(R/(2·casca)). A 100% a nave voa nessa velocidade — e o HUD mostra o % da luz verdadeiro.
const orbSpeed = (R) => (C_US / SHELL_R) * Math.sqrt(Math.max(0, R) / (2 * SHELL_R));
const SPD_MAX = orbSpeed(3);                                  // referência: a orbital com o horizonte em 3 (28,5°/s)
const SPD_CRUISE = SPD_MAX * 0.355;                           // cruzeiro: 35,5% da máxima (soltar mantém)
const R_FIXO = 5 * HOLE_K;                                              // buraco negro de tamanho fixo
state.R = state.Rtarget = R_FIXO;
const speedF = (R) => 0.6;                                      // ritmo de voo constante          // fator relativo à referência (horizonte 3 = 1)
const SPD_REF3 = speedF(3);                                   // = 1: a referência de manejo (curva e aceleração)
// Manejo ligado à velocidade: parada a nave gira sobre ela mesma bem mais rápido (pivô);
// conforme ganha velocidade o giro fica mais pesado e na velocidade máxima volta a ser o de sempre (1×).
const turnGain = (spdFrac) => 1 + (TURN_STOP - 1) * Math.pow(1 - clamp(spdFrac, 0, 1), TURN_STOP_POW);
// Aceleração exponencial em duas etapas: (1) da parada até a velocidade máxima (a orbital do horizonte
// daquele momento) e (2) da máxima até a do nitro (1,6×). Nos dois trechos o ganho cresce com a
// velocidade — começa devagar e "estoura" no fim — para a variação de velocidade ser sentida.
function accelExp(vel, maxV, target, dt, scale, gain) {
  // acelerar: ganho crescente (etapa 1 até 1×, etapa 2 até NITRO_MUL×); frear/mantar: curva exponencial decrescente
  const sc = scale === undefined ? 1 : scale;
  const g = gain === undefined ? 1 : gain;
  if (target <= vel) return damp(vel, target, 2.6 * sc, dt);
  const u = vel / Math.max(1e-9, maxV);
  let k, rate;
  if (u < 1) { k = ACCEL_BASE + (1 - ACCEL_BASE) * Math.pow(clamp(u, 0, 1), ACCEL_POW); rate = ACCEL_RATE1; }
  else { const w = clamp((u - 1) / (NITRO_MUL - 1), 0, 1); k = ACCEL_BASE2 + (1 - ACCEL_BASE2) * Math.pow(w, ACCEL_POW2); rate = ACCEL_RATE2; }
  return Math.min(target, vel + maxV * rate * sc * g * k * dt);
}
const WORLD_UP = new T.Vector3(0, 1, 0);
const view = { aspect: 1.6, narrow: 0, ns: 1, obj: 1, camD: 0.98, camIn: 0.68, camQChase: 0.25, thetaChase: 1.40, restR: 1.514, psiChase: 0.69, psiTop: 0.38, bhY: 0.982, shipYTop: 0.80 };
function computeView() {
  const a = ctx.FRAME_W / ctx.FRAME_H;
  view.aspect = a;
  view.narrow = clamp((1.25 - a) / 0.8, 0, 1);
  view.ns = 1;                                        // fixo: limites da nave sempre em 7,5 e 37,5
  view.obj = 1;                                       // fixo: o tamanho dos objetos não depende da tela
  view.camD = lerp(0.617, 0.769, view.narrow);      // distância da câmera à nave (em raios da casca) — a nave é pequena, a câmera fica perto
  view.camIn = lerp(0.68, 0.62, view.narrow);      // quanto o ponto mirado fica à frente da nave (em raios da casca)
  view.camQChase = lerp(0.25, 0.28, view.narrow);  // mira em baixa velocidade (nave um pouco acima do centro)
  view.thetaChase = lerp(1.40, 1.30, view.narrow); // ângulo (rad) com a nave parada: atrás dela, olhando o horizonte
  // A câmera orbita o CENTRO do buraco negro em distância fixa: o horizonte fica sempre no mesmo
  // ponto (e do mesmo tamanho) da tela; o que muda com a velocidade é só o ângulo da câmera.
  const cr = Math.cos(view.thetaChase), sr = Math.sin(view.thetaChase);
  view.restR = Math.sqrt(1 + view.camD * view.camD + 2 * view.camD * cr);   // distância câmera–centro do buraco negro (em raios da casca)
  view.psiChase = Math.atan2(view.camD * sr, 1 + view.camD * cr);           // ângulo da câmera atrás da vertical da nave, em repouso
  // ponto da tela onde o centro do buraco negro fica travado (o mesmo do repouso)
  const rx0 = -view.camD * sr, ry0 = 1 + view.camD * cr;
  const tx0 = view.camIn * sr - view.camQChase * cr;
  const ty0 = 1 - view.camIn * cr - view.camQChase * sr;
  const alpha0 = Math.atan2(ty0 - ry0, tx0 - rx0);
  const betaB0 = Math.atan2(-ry0, -rx0);
  const h66 = Math.tan(33 * Math.PI / 180);
  view.bhY = 0.5 - 0.5 * Math.tan(betaB0 - alpha0) / h66;
  // ângulo a toda velocidade: a nave chega à parte inferior da tela (y = shipYTop), com o buraco negro parado
  const deltaB = Math.atan((2 * view.bhY - 1) * h66);
  const deltaS = Math.atan((2 * view.shipYTop - 1) * h66);
  const sigmaTop = deltaB - deltaS;
  let lo = 0, hi = view.psiChase;
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2;
    const cx = -view.restR * Math.sin(mid), cy = view.restR * Math.cos(mid);
    const sigma = Math.atan2(1 - cy, -cx) - Math.atan2(-cy, -cx);
    if (sigma > sigmaTop) hi = mid; else lo = mid;
  }
  view.psiTop = (lo + hi) / 2;
  view.bhYBase = view.bhY;                 // trava original do horizonte (quando ele é grande)
}
const shellR = () => SHELL_R * view.ns;
// escala pelo distanciamento do raio da casca: quanto mais longe da casca (para dentro ou para fora), menor o objeto
const shellSizeF = (rFrac) => 1 / (1 + 1.6 * Math.max(0, 1 - rFrac));   // só encolhe da casca para dentro
/* ---- LIMITES: a borda do buraco negro (embaixo) e a casca-limite externa (em cima) ----
   o objeto tem o tamanho normal na casca da nave e para fora dela; só encolhe até poeira indo para o horizonte */
const horizonFrac = () => Math.max(0.02, state.R / SHELL_R);            // borda do horizonte em fração do raio da casca
function limitSizeF(rFrac, rBase) {
  let t = (1 - rFrac) / Math.max(0.05, 1 - horizonFrac());   // da casca para fora o tamanho é sempre o normal
  t = clamp(t, 0, 1);
  const k = t * t * (3 - 2 * t);
  const dust = DUST_SIZE * view.obj * wscale();
  return rBase <= dust ? 1 : 1 + (dust / rBase - 1) * k;
}
// nave, chefe, tiros e mísseis também encolhem da casca para o horizonte (até 20% do tamanho)
const objSizeF = (p) => {
  const t = clamp((1 - p.length() / shellR()) / Math.max(0.05, 1 - horizonFrac()), 0, 1);
  return 1 - 0.8 * t * t * (3 - 2 * t);
};
// perto do buraco negro tudo fica mais lento: 100% na casca, caindo até 35% na borda
const slowF = (p) => 1 - (1 - SLOW_EDGE) * (1 - objSizeF(p)) / 0.8;
const shipHalf = () => 0.5 * sk() * objSizeF(ctx.ship.position);    // raio de contato da nave
const astRadius = (a) => a.radius * a.grow * (a.diffSizeMul !== undefined ? a.diffSizeMul : 1) * limitSizeF(a.shell, a.radius);   // raio efetivo (desenho e colisão)
const dustRadius = (d) => d.radius * (d.grow || 0) * limitSizeF(d.shell, d.radius);
const dustContactR = (d) => Math.max(dustRadius(d), DUST_CONTACT * wscale());   // área de contato da poeira
const bhRotRate = () => 0.0134 * speedF(state.R) * state.speedMul;   // giro do disco (mesmo ritmo visual de antes, √R e o nível)
// asteroides: giram na toada da nave — ~0,6× a velocidade máxima dela no começo, ~1× no fim — e cada nível
// acelera a esteira; é ela que traz as pedras para perto de você.
const astRate = () => SPD_MAX * speedF(state.R) * (1.8 + 0.28 * (state.speedMul - 1.5));
const camPsiFor = (spdFrac) => lerp(view.psiChase, view.psiTop, clamp(spdFrac, 0, 1));
const _cB = new T.Vector3(), _cU = new T.Vector3(), _cD = new T.Vector3(), _cW = new T.Vector3();
function camPose(psi, Rs, dir, head, fov, outPos, outTgt, outUp, zoom, shipPos) {
  // psi = ângulo da câmera em torno do centro do buraco negro (0 = vertical sobre a nave; psiChase = atrás e acima)
  const R = view.restR, cp = Math.cos(psi), sp = Math.sin(psi);
  outPos.copy(dir).multiplyScalar(Rs * R * cp).addScaledVector(head, -Rs * R * sp);
  // zoom: aproxima a câmera da nave na proporção da escala do mundo (a mira é refeita a partir dela)
  if (zoom && shipPos) outPos.sub(shipPos).multiplyScalar(zoom).add(shipPos);
  _cB.copy(outPos).multiplyScalar(-1).normalize();                  // direção câmera -> centro do buraco negro
  _cU.copy(dir).addScaledVector(_cB, -dir.dot(_cB));                // "cima" no plano (radial da nave, rumo)
  if (_cU.lengthSq() < 1e-6) _cU.copy(head);
  _cU.normalize();
  const h = Math.tan(fov * Math.PI / 360);
  let dB = Math.atan((2 * view.bhY - 1) * h);                       // o horizonte fica sempre no mesmo ponto da tela
  if (shipPos) {
    // com a câmera colada na nave, a mira não sobe tanto que a nave saia pelo alto do quadro
    _cW.copy(shipPos).sub(outPos).normalize();
    const gap = Math.acos(clamp(_cW.dot(_cB), -1, 1));
    dB = Math.max(dB, gap - 0.34);
  }
  _cD.copy(_cB).multiplyScalar(Math.cos(dB)).addScaledVector(_cU, Math.sin(dB));
  outTgt.copy(outPos).addScaledVector(_cD, Rs);
  if (outUp) outUp.copy(_cU).multiplyScalar(Math.cos(dB)).addScaledVector(_cB, -Math.sin(dB));
}
const _d0 = new T.Vector3(Math.cos(0.75), 0, Math.sin(0.75));
const _h0 = new T.Vector3(0, 0, 1);
const _spawnD = _d0.clone();
const _spawnH = _h0.clone();
// Atualiza o ponto/rumo base de spawn: P1/Solo/Tutorial em 0° e P2 em 180° (lado oposto no mesmo plano orbital)
function updateSpawnBasis() {
  const isP2 = !!(mpMgr && mpMgr.isInMatch() && mpMgr.getState().mySlot === 'P2');
  if (isP2) {
    _spawnD.copy(_d0).negate();
    _spawnH.copy(_h0).negate();
  } else {
    _spawnD.copy(_d0);
    _spawnH.copy(_h0);
  }
}
// Aplica as cores reais de equipe: P1/Solo/Tutorial = Azul, P2 = Vermelho
function syncArenaTeamPalettes() {
  if (!ctx.applyShipTeamPalette || !ctx.ship) return;
  if (!(mpMgr && mpMgr.isInMatch())) {
    ctx.applyShipTeamPalette(ctx.ship, 'blue');
    if (ctx.remoteShip) ctx.applyShipTeamPalette(ctx.remoteShip, 'red');
    return;
  }
  const isP2 = mpMgr.getState().mySlot === 'P2';
  ctx.applyShipTeamPalette(ctx.ship, isP2 ? 'red' : 'blue');
  if (ctx.remoteShip) ctx.applyShipTeamPalette(ctx.remoteShip, isP2 ? 'blue' : 'red');
}
const shipState = {
  dir: _d0.clone(),          // posição sobre a casca (direção unitária)
  head: _h0.clone(),         // rumo de voo (tangente unitária sobre a casca)
  vel: SPD_CRUISE * speedF(R_MIN),   // velocidade angular ao longo do rumo (rad/s)
  face: _h0.clone(),         // para onde o nariz aponta (segue o rumo; vira para o alvo ao atirar)
  aimVec: new T.Vector3(), aimT: 0,
  bank: 0, alive: true, fall: 0, alt: 1, pitch: 0,
};

/* ---------- voo livre 3D ---------- */
Object.assign(shipState, {
  pos: new T.Vector3(), q: new T.Quaternion(), fwd: new T.Vector3(0, 0, 1), up: new T.Vector3(0, 1, 0),
  velocity: new T.Vector3(), w: new T.Vector3(), camQ: new T.Quaternion(), camPull: 0, lim: 0, auto: 0,
  orbCamAz: 0, orbCamEl: 0.48, diffSide: 0, diffCrossed: false, diffFx: 0,
});
const _camF = new T.Vector3(), _camU = new T.Vector3();
const _orb = new T.Quaternion(), _ax = new T.Vector3(), _vt = new T.Vector3();
const _fq = new T.Quaternion(), _fe = new T.Euler(), _fn = new T.Vector3(), _fv = new T.Vector3(), _fm = new T.Matrix4();

function syncFree() {                       // parte da posição/rumo atuais da órbita
  const s = shipState;
  s.pos.copy(s.dir).multiplyScalar(s.alt * shellR());
  _fm.makeBasis(_fn.crossVectors(s.dir, s.head), s.dir, s.head);
  s.q.setFromRotationMatrix(_fm);
  s.fwd.copy(s.head); s.up.copy(s.dir); s.w.set(0, 0, 0);
  s.camQ.copy(s.q); s.camPull = 0;
  s.lim = 0; s.auto = 0; s.orbit = 0; s.lockT = null; s.attackOn = false; s.chase = false; s.topU = 0; s.apNitro = false;
  s.orbCamAz = 0; s.orbCamEl = 0.48;
  s.diffSide = 0; s.diffCrossed = false; s.diffFx = 0;
  s.velocity.copy(s.head).multiplyScalar(s.vel * shellR());
}
// v18: zonas críticas do buraco negro (corte automático do piloto e contato fatal com o horizonte)
const bhFatalR = () => state.R * view.ns * BH_ZONE_CFG.fatalMul;
const bhCritR = () => state.R * view.ns * BH_ZONE_CFG.critMul;
function disengageAutopilotNearBh() {
  const s = shipState;
  const had = !!(s.auto || s.orbit || s.attackOn || s.chase || s.lockT);
  s.auto = 0; s.orbit = 0; s.attackOn = false; s.chase = false; s.lockT = null; s.lockFiring = false; s.lim = 0;
  if (s.apNitro) { state.nitroArmed = false; s.apNitro = false; }
  if (had) {
    Sound.overheat();
    toast('ZONA CRÍTICA', 'PILOTO AUTOMÁTICO DESLIGADO');
  }
}
/* ---------- limite de nível: forçar abaixo do nível 5 ou acima do 30 esquenta; em 100% o piloto automático traz de volta ---------- */
const _am = new T.Matrix4(), _aq = new T.Quaternion(), _af = new T.Vector3(), _au = new T.Vector3();
function limitHeat(dt, r, vr, Rs) {
  const s = shipState, a = r / Rs;
  if (!state.tutorial && r <= bhCritR()) { s.lim = 0; return; }
  if (s.auto) return;
  const below = a < LOW_LIMIT - 0.005, above = a > START_SHELL + 0.005;
  // esquenta enquanto fica além do limite e não está voltando
  if ((below && vr < 0.05) || (above && vr > -0.05)) s.lim = Math.min(1, s.lim + dt / LIM_HEAT_T);
  else s.lim = Math.max(0, s.lim - dt / LIM_COOL_T);
  if (s.lim >= 1) {
    s.auto = below ? LOW_LIMIT : START_SHELL;      // fator da casca de destino
    s.autoT = 0; s.autoVr = vr;                    // parte do movimento atual, sem tranco
    Sound.overheat();
    toast('PILOTO AUTOMÁTICO', below ? 'VOLTANDO AO NÍVEL 5' : 'VOLTANDO AO NÍVEL 30');
  }
}
// assume aos poucos: a velocidade vertical e o giro do bico entram em rampa; ao chegar nivelada, desliga
function autoReturn(dt, r, Rs) {
  const s = shipState, diff = s.auto * Rs - r;
  s.autoT += dt;
  const u = Math.min(1, s.autoT / AUTO_RAMP), ease = u * u * (3 - 2 * u);
  const alvo = Math.sign(diff) * Math.min(1.8, Math.abs(diff) * 0.8 + 0.08);   // freia perto do destino
  s.autoVr += (alvo - s.autoVr) * (1 - Math.exp(-2.5 * ease * dt));
  const vr = s.autoVr;
  _fn.copy(s.pos).normalize();
  _au.copy(s.head).addScaledVector(_fn, -s.head.dot(_fn)).normalize();      // rumo nivelado
  const tilt = clamp(vr * 0.25, -0.4, 0.4);                                 // o bico acompanha a subida e nivela na chegada
  _af.copy(_au).multiplyScalar(Math.cos(tilt)).addScaledVector(_fn, Math.sin(tilt));
  _au.copy(_fn).addScaledVector(_af, -_fn.dot(_af)).normalize();           // "cima" da nave
  _am.makeBasis(_fv.crossVectors(_au, _af), _au, _af);
  _aq.setFromRotationMatrix(_am);
  const passo = Math.min(s.q.angleTo(_aq) * (1 - Math.exp(-2.0 * dt)), 0.7 * dt);   // giro limitado a ~40°/s
  s.q.rotateTowards(_aq, passo * ease);
  if (Math.abs(diff) < 0.04 && s.q.angleTo(_aq) < 0.05) { s.auto = 0; s.q.copy(_aq); s.velocity.addScaledVector(_fn, -s.velocity.dot(_fn)); toast('PILOTO AUTOMÁTICO', 'DESLIGADO'); }
  return vr;
}
/* ---------- pilotos automáticos: órbita na casca atual e trava de direção num alvo ---------- */
const lockRange = () => ctx.aimRange() * 3;      // três vezes o alcance da mira/míssil
const tgtObj = (t) => t.isBoss ? ctx.bossShip : (t.isRemote ? ctx.remoteShip : t.mesh);
const tgtAlive = (t) => t.isBoss
  ? (bossState.active && bossState.hp > 0)
  : (t.isRemote
    ? !!(mpMgr && mpMgr.isInMatch() && ctx.remoteShip && ctx.remoteShip.visible && !mpMgr.getPeer().dead)
    : (t.hp > 0 && ctx.asteroids.indexOf(t) >= 0));
const _lk = new T.Vector3();
function lockCandidate() {                    // o que está mais perto da linha do bico
  let best = null, bs = Math.cos(0.25);       // cone de ~14°
  const look = (t) => {
    _lk.copy(tgtObj(t).position).sub(shipState.pos);
    const d = _lk.length();
    if (d > lockRange() || d < 1e-3) return;
    const c = _lk.dot(shipState.fwd) / d;
    const k = clamp(-shipState.pos.dot(_lk) / (d * d), 0, 1);
    if (_lk.multiplyScalar(k).add(shipState.pos).length() < state.R * view.ns) return;   // atrás do buraco negro
    const score = (t.isBoss || t.isRemote) ? c + 0.03 : c;     // inimigo/oponente têm preferência
    if (score > bs) { bs = score; best = t; }
  };
  if (syncRemoteTarget()) look(remoteTarget);
  if (bossState.active) look(bossState);
  for (const a of ctx.asteroids) if (a.grow >= 0.4) look(a);
  return best;
}
function toggleOrbit() {
  const s = shipState;
  if (state.mode !== 'playing' || s.auto) return;
  if (s.orbit) { s.orbit = 0; toast('PILOTO AUTOMÁTICO', 'DESLIGADO'); return; }
  if (!state.tutorial && s.pos.length() <= bhCritR()) { toast('ZONA CRÍTICA', 'PILOTO AUTOMÁTICO INDISPONÍVEL'); return; }
  let n = 0;
  const shells = [1, ...LEVEL_SHELLS];
  shells.forEach((k, i) => { if (Math.abs(k - s.alt) < Math.abs(shells[n] - s.alt)) n = i; });
  s.orbit = shells[n]; s.lockT = null; s.attackOn = false; s.chase = false;
  s.orbCamAz = 0; s.orbCamEl = 0.48;
  toast('PILOTO AUTOMÁTICO', 'ORBITANDO O NÍVEL ' + (n + 1));
}
// alvo do ataque automático: o da linha do bico ou, se não houver, o visível mais próximo dentro do alcance
function attackCandidate() {
  const front = lockCandidate();
  if (front) return front;
  let best = null, bd = ctx.aimRange();
  const look = (t) => {
    _lk.copy(tgtObj(t).position).sub(shipState.pos);
    const d = _lk.length();
    if (d >= bd || d < 1e-3) return;
    const k = clamp(-shipState.pos.dot(_lk) / (d * d), 0, 1);
    if (_lk.multiplyScalar(k).add(shipState.pos).length() < state.R * view.ns) return;   // atrás do buraco negro
    bd = d; best = t;
  };
  if (syncRemoteTarget()) look(remoteTarget);
  if (bossState.active) look(bossState);
  for (const a of ctx.asteroids) if (a.grow >= 0.4) look(a);
  return best;
}
const _lkAim = new T.Vector3(), _lkVel = new T.Vector3(), _lkLast = new T.Vector3(), _lkTmp = new T.Vector3();
// calcula onde o alvo vai estar e devolve a velocidade suave para chegar à melhor distância de tiro
function attackSpeed(dt, speedMax) {
  const s = shipState, t = s.lockT, p = tgtObj(t).position, Rs = shellR();
  if (s.lockNew) { s.lockNew = false; _lkVel.set(0, 0, 0); _lkLast.copy(p); }
  else if (dt > 0) { _lkTmp.copy(p).sub(_lkLast).divideScalar(dt); _lkVel.lerp(_lkTmp, 1 - Math.exp(-6 * dt)); _lkLast.copy(p); }
  const bolt = Math.max(1e-3, ctx.boltW() * Rs + Math.max(0, s.velocity.dot(s.fwd)));
  let fly = p.distanceTo(s.pos) / bolt;
  for (let i = 0; i < 2; i++) { _lkAim.copy(p).addScaledVector(_lkVel, fly); fly = _lkAim.distanceTo(s.pos) / bolt; }
  const rad = (t.isBoss || t.isRemote) ? t.radius : astRadius(t);
  const d = p.distanceTo(s.pos), ideal = rad + 10 * shipHalf();
  s.lockRad = rad;
  _lkTmp.copy(_lkAim).sub(s.pos).normalize();
  s.lockErr = Math.acos(clamp(_lkTmp.dot(s.fwd), -1, 1));
  const e = clamp((d - ideal) / Math.max(1e-3, ideal), -1, 1);
  // nitro: liga só quando está longe e alinhado; corta cedo para dar tempo de frear
  const gap = (d - ideal) / Rs;                             // distância que sobra, na unidade da velocidade
  if (!state.nitroArmed && !state.nitroLock && state.nitro > 0.35 && s.lockErr < 0.2 && gap > 0.9 * speedMax) { state.nitroArmed = true; s.apNitro = true; }
  else if (s.apNitro && (s.lockErr > 0.45 || gap < 0.55 * speedMax)) { state.nitroArmed = false; s.apNitro = false; }
  if (e > 0 && s.lockErr > 0.6) return 0;                  // primeiro vira, depois avança
  // acompanha a velocidade do alvo e soma a correção proporcional à distância
  const along = _lkVel.dot(_lkTmp) / Rs;
  return clamp(along + gap * 1.1, -0.3 * speedMax, speedMax);
}
// dispara a rajada inteira quando alinhado; termina ao superaquecer
function attackFire(dt) {
  const s = shipState;
  s.lockTime += dt;
  const d = tgtObj(s.lockT).position.distanceTo(s.pos);
  // bomba: dois ou mais asteroides por perto
  if (state.bombCD <= 0 && ctx.asteroids.filter((a) => a.grow >= 0.4 && a.mesh.position.distanceTo(ctx.ship.position) <= ctx.aimRange() * 0.7).length >= 2) {
    ctx.useBomb(); s.apBomba = state.time; toast('IA', 'BOMBA');
    if (!tgtAlive(s.lockT)) return;
  }
  // míssil: alvo à frente e distante, ou o inimigo/adversário
  if (state.missileCD <= 0 && s.lockTime > 0.6 && s.lockErr < 0.3 && (s.lockT.isBoss || s.lockT.isRemote || d > ctx.aimRange() * 0.5)) { ctx.fireMissile(); s.apMissil = state.time; }
  // bipe: quanto mais alinhado, mais rápido e agudo
  if (state.sensors !== false && !s.lockFiring && (s.bipT = (s.bipT || 0) - dt) <= 0) {
    const e = Math.min(1, s.lockErr);
    s.bipT = 0.12 + e * 0.5; Sound.beep(1100 - e * 500, 0.05, 0.08);
  }
  const atirava = s.lockFiring;
  setTimeout(() => { if (!atirava && s.lockFiring && state.sensors !== false) { Sound.beep(1500, 0.08, 0.12); setTimeout(() => Sound.beep(1900, 0.1, 0.12), 90); } }, 0);
  if (!s.lockFiring && s.lockTime > 0.35 && !state.overheat && d < BULLET_REACH * shellR() * 0.9 && s.lockErr < Math.atan(s.lockRad * 0.6 / Math.max(1e-3, d)) + 0.02) s.lockFiring = true;
  if (!s.lockFiring && s.lockTime > 8) { const t = nearestTarget(s.lockT); if (t) engage(t); else s.lockTime = 0; }   // sem linha de tiro: troca de alvo
}
function nearestTarget(skip) {                // o alvo visível mais próximo, a qualquer distância
  let best = null, bd = Infinity;
  const look = (t) => {
    if (t === skip) return;
    _lk.copy(tgtObj(t).position).sub(shipState.pos);
    const d = _lk.length();
    if (d >= bd || d < 1e-3) return;
    const k = clamp(-shipState.pos.dot(_lk) / (d * d), 0, 1);
    if (_lk.multiplyScalar(k).add(shipState.pos).length() < state.R * view.ns) return;   // atrás do buraco negro
    bd = d; best = t;
  };
  if (syncRemoteTarget()) look(remoteTarget);
  if (bossState.active && bossState.hp > 0) look(bossState);
  for (const a of ctx.asteroids) if (a.grow >= 0.4 && a.hp > 0) look(a);
  return best;
}
function engage(t) {
  const s = shipState;
  s.lockT = t; s.lockTime = 0; s.lockNew = true; s.lockFiring = false; s.lockErr = Math.PI; s.lockRad = 0;
  _lkAim.copy(tgtObj(t).position);
}
function toggleLock() {
  const s = shipState;
  if (state.mode !== 'playing' || s.auto) return;
  if (s.attackOn) { s.attackOn = false; s.lockT = null; toast('ATAQUE AUTOMÁTICO', 'DESLIGADO'); return; }
  if (!state.tutorial && s.pos.length() <= bhCritR()) { toast('ZONA CRÍTICA', 'PILOTO AUTOMÁTICO INDISPONÍVEL'); return; }
  const t = nearestTarget();
  if (!t) { toast('ATAQUE', 'NENHUM ALVO'); return; }
  s.attackOn = true; s.chase = false; s.orbit = 0; engage(t);
  toast('ATAQUE AUTOMÁTICO', 'LIGADO');
}
function cycleTarget() {
  const s = shipState;
  if (state.mode !== 'playing' || s.auto) return;
  if (!s.lockT) { toggleLock(); return; }
  const next = nearestTarget(s.lockT);
  if (!next) { toggleLock(); return; }
  s.attackOn = true; s.chase = false; s.orbit = 0; engage(next);
  toast('ALVO', next.isRemote ? 'ADVERSÁRIO' : (next.isBoss ? 'NAVE INIMIGA' : 'PRÓXIMO ALVO'));
}
// perseguição: o alvo mais centrado à frente do bico; só aponta e segue, sem usar armas
function chaseCandidate() {
  let best = null, bc = 0.5;                  // até 60° do bico
  const look = (t) => {
    _lk.copy(tgtObj(t).position).sub(shipState.pos);
    const d = _lk.length();
    if (d < 1e-3) return;
    const c = _lk.dot(shipState.fwd) / d;
    if (c <= bc) return;
    const k = clamp(-shipState.pos.dot(_lk) / (d * d), 0, 1);
    if (_lk.multiplyScalar(k).add(shipState.pos).length() < state.R * view.ns) return;   // atrás do buraco negro
    bc = c; best = t;
  };
  if (syncRemoteTarget()) look(remoteTarget);
  if (bossState.active && bossState.hp > 0) look(bossState);
  for (const a of ctx.asteroids) if (a.grow >= 0.4 && a.hp > 0) look(a);
  return best;
}
function toggleChase(preferOffscreenV) {
  const s = shipState;
  if (state.mode !== 'playing' || s.auto) return;
  if (s.chase) { s.chase = false; s.lockT = null; toast('PERSEGUIÇÃO', 'DESLIGADA'); return; }
  if (!state.tutorial && s.pos.length() <= bhCritR()) { toast('ZONA CRÍTICA', 'PILOTO AUTOMÁTICO INDISPONÍVEL'); return; }
  let t = null;
  if (preferOffscreenV) {
    const W = window.innerWidth || ctx.FRAME_W || 414;
    const H = window.innerHeight || ctx.FRAME_H || 896;
    updateOffscreenNear3(W, H);
    if (_offAst3[0]) t = _offAst3[0];
  }
  if (!t) t = chaseCandidate() || (preferOffscreenV ? nearestTarget() : null);
  if (!t) { toast('PERSEGUIÇÃO', 'NENHUM ALVO DISPONÍVEL'); return; }
  s.chase = true; s.attackOn = false; s.orbit = 0; engage(t);
  toast('PERSEGUIÇÃO', preferOffscreenV && _offAst3[0] === t ? 'ALVO V MAIS PRÓXIMO' : 'LIGADA');
}
document.getElementById('btn4Btn').addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); toggleChase(false); });
const apBtns = [['orbBtn', 'ÓRBITA', toggleOrbit], ['lockBtn', 'TRAVA', toggleLock]].map(([id, label, fn]) => {
  const b = document.createElement('button');
  b.type = 'button'; b.id = id; b.setAttribute('aria-label', label);
  b.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); fn(); });
  document.getElementById('touch').appendChild(b);
  return b;
});
let apTick = 0;
function updateAutopilot(dt) {
  const s = shipState;
  if (s.auto) { s.orbit = 0; s.lockT = null; s.attackOn = false; s.chase = false; }
  if (s.lockT && !tgtAlive(s.lockT)) s.lockT = null;
  if (s.attackOn && !s.lockT) { const t = nearestTarget(); if (t) engage(t); }   // destruiu: vai ao próximo mais perto
  else if (s.attackOn && s.lockTime > 0.8) {                                     // há um bem mais perto? troca
    const t = nearestTarget(s.lockT);
    if (t && tgtObj(t).position.distanceTo(s.pos) < 0.65 * tgtObj(s.lockT).position.distanceTo(s.pos)) engage(t);
  }
  if ((apTick -= dt) > 0) return;
  apTick = 0.2;
  // v17: posicionamento de #orbBtn e #lockBtn 100% controlado pelo CSS responsivo (sem left/top inline)
  apBtns[0].classList.toggle('on', !!s.orbit);
  if (s.chase) {
    if (!s.lockT) { const t = chaseCandidate(); if (t) engage(t); else s.chase = false; }   // sumiu: pega o próximo à frente
    else s.lockTime += dt;                        // suaviza o início do giro (no ataque, quem conta é attackFire)
  }
  const b3 = document.getElementById('btn3Btn');
  if (b3) b3.classList.toggle('on', state.camView > 0);
  const b4 = document.getElementById('btn4Btn');
  if (b4) {
    b4.classList.toggle('on', !!s.chase);
    b4.classList.toggle('ready', !s.chase && !!chaseCandidate());   // há alvo à frente
  }
  apBtns[1].classList.toggle('on', !!s.attackOn);
  apBtns[1].classList.toggle('ready', !s.attackOn && !!nearestTarget());
}
function freeFlight(dt, rate) {
  const s = shipState, Rs = shellR(), c = (v) => clamp(v, -1, 1), k = (x) => x ? 1 : 0;
  const pitch = ctx.invY * c(k(ctx.input.pup) - k(ctx.input.pdown) + ctx.look.y + ctx.tilt.y + ctx.pad.ry);          // analógico esquerdo (eixo 1): subir / descer o bico
  const yaw = c(k(ctx.input.yl) - k(ctx.input.yr) + ctx.pad.yl - ctx.pad.yr + ctx.pad.left - ctx.pad.right - ctx.input.ax - ctx.pad.ax) - ctx.tilt.x * 2;   // analógico direito (eixo 2) / D-pad: leme / guinada
  const roll = c(k(ctx.input.right) - k(ctx.input.left) + ctx.look.x + ctx.pad.rx);   // analógico esquerdo (eixo 0): girar no eixo em relação ao bico
  const a = 1 - Math.exp(-5 * dt);
  const vf = clamp(Math.abs(s.vel) / Math.max(1e-6, SPD_MAX * speedF(state.R)), 0, 1);   // 0 = parado, 1 = velocidade máxima
  rate *= 0.85 - 0.45 * vf;                                  // quanto mais rápido, mais suave a direção
  const man = s.auto || s.orbit || s.lockT ? 0 : 1, manYaw = s.auto || s.lockT ? 0 : 1;                               // no piloto automático os comandos de direção não valem
  s.w.x += (man * pitch * rate - s.w.x) * a;
  s.w.y += (manYaw * yaw * rate - s.w.y) * a;
  s.w.z += (man * roll * rate * 2 - s.w.z) * a;
  _fq.setFromEuler(_fe.set(s.w.x * dt, s.w.y * dt, s.w.z * dt));             // eixos locais
  s.q.multiply(_fq).normalize();
  if (s.orbit) {                               // nivela o voo, mantendo o rumo (o leme escolhe a direção)
    _fn.copy(s.pos).normalize();
    _au.set(0, 0, 1).applyQuaternion(s.q);
    _au.addScaledVector(_fn, -_au.dot(_fn)).normalize();
    _am.makeBasis(_fv.crossVectors(_fn, _au), _fn, _au);
    s.q.slerp(_aq.setFromRotationMatrix(_am), 1 - Math.exp(-2.5 * dt));
  } else if (s.lockT) {                        // bico apontado para o alvo
    _af.copy(_lkAim).sub(s.pos).normalize();
    _au.set(0, 1, 0).applyQuaternion(s.q);
    _au.addScaledVector(_af, -_au.dot(_af)).normalize();
    _am.makeBasis(_fv.crossVectors(_au, _af), _au, _af);
    _aq.setFromRotationMatrix(_am);
    const u = Math.min(1, s.lockTime / 0.7), ease = u * u * (3 - 2 * u);      // começa o giro sem tranco
    s.q.rotateTowards(_aq, Math.min(s.q.angleTo(_aq) * (1 - Math.exp(-5 * dt)), 1.9 * dt) * ease);
  }
  s.fwd.set(0, 0, 1).applyQuaternion(s.q);
  s.up.set(0, 1, 0).applyQuaternion(s.q);
  s.velocity.lerp(_fv.copy(s.fwd).multiplyScalar(s.vel * Rs), 1 - Math.exp(-6 * dt));
  // SEM piloto automático: nada puxa a nave de volta a camada nenhuma. O voo é medido em relação ao buraco negro:
  // nivelada, fica na altura em que está; com o bico inclinado, sobe ou desce até o piloto mudar.
  const fatalR = bhFatalR(), critR = bhCritR();
  const tutSafeR = Math.min(Rs, state.R * view.ns * BH_ZONE_CFG.tutorialSafeMul);
  const hi = Rs * LIMIT_OUT, m = Rs * 0.08;
  let r = s.pos.length();
  if (!state.tutorial && r <= critR) disengageAutopilotNearBh();
  _fn.copy(s.pos).divideScalar(Math.max(1e-5, r));
  let vr = s.velocity.dot(_fn);
  _vt.copy(s.velocity).addScaledVector(_fn, -vr);
  // Amortecimento inferior apenas no modo Tutorial; fora dele, encostar no horizonte é fatal
  if (state.tutorial && vr < 0) vr *= 1 - clamp((tutSafeR + m - r) / m, 0, 1);
  if (vr > 0) vr *= 1 - clamp((r - (hi - m)) / m, 0, 1);
  limitHeat(dt, r, vr, Rs);
  if (s.orbit) vr = clamp((s.orbit * Rs - r) * 1.1, -2.2, 2.2);
  if (s.auto) { s.lim = Math.max(0, s.lim - dt / LIM_COOL_T); vr = autoReturn(dt, r, Rs); }   // (os comandos zeram suavemente: man = 0)
  s.velocity.copy(_vt).addScaledVector(_fn, vr);
  r = Math.min(hi, r + vr * slowF(s.pos) * dt);
  if (state.tutorial) {
    if (r < tutSafeR) r = Math.min(tutSafeR, r + Rs * 0.35 * dt);
  } else if (r <= fatalR) {
    // Contato fatal com o horizonte/corpo do buraco negro
    s.pos.copy(_fn).multiplyScalar(fatalR);
    s.dir.copy(_fn);
    s.alt = fatalR / Rs;
    ctx.ship.position.copy(s.pos);
    state.hull = 0;
    ctx.ripple(s.pos, 1.0);
    Sound.boom(true);
    gameOver('dead');
    return true;
  }
  // parte horizontal: gira posição, nave, velocidade e câmera juntas em volta do buraco negro
  _orb.identity();
  const vt = _vt.length(), sl = slowF(s.pos);
  if (vt > 1e-6) _orb.setFromAxisAngle(_ax.crossVectors(_fn, _vt).normalize(), vt * sl * dt / r);
  s.pos.copy(_fn).applyQuaternion(_orb).multiplyScalar(r);
  s.q.premultiply(_orb).normalize();
  s.camQ.premultiply(_orb).normalize();
  s.velocity.applyQuaternion(_orb);
  s.fwd.applyQuaternion(_orb); s.up.applyQuaternion(_orb);
  // o resto do jogo (sensores, inimigo, colisões) continua lendo dir, head e alt
  s.dir.copy(s.pos).normalize();
  s.alt = s.pos.length() / Rs;
  _fv.copy(s.fwd).addScaledVector(s.dir, -s.fwd.dot(s.dir));
  if (_fv.lengthSq() < 0.01) _fv.copy(s.head).addScaledVector(s.dir, -s.head.dot(s.dir));
  s.head.copy(_fv).normalize();
  return false;
}

/* ---------- cenas: chegada, derrota, tempo esgotado e vitória ---------- */
const scene3 = { mode: '', kind: '', t: 0, boom: false, seq: 0, p0: new T.Vector3(), q0: new T.Quaternion(), v0: new T.Vector3(), cam: new T.Vector3(), tgt: new T.Vector3(), up: new T.Vector3() };
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * t * (t * (t * 6 - 15) + 10); };
const _ca = new T.Vector3(), _cb = new T.Vector3(), _cf = new T.Vector3(), _cu = new T.Vector3(), _cq = new T.Quaternion(), _cz = new T.Vector3(0, 0, 1);
function introPath(p, out) {               // vem de trás e de fora e termina mergulhando reto para o centro, na velocidade de cruzeiro
  const Rs = shellR(), vT = SPD_CRUISE * speedF(state.R) * Rs * 4.2, q = 1 - p;
  return out.copy(_spawnD).multiplyScalar(Rs * START_SHELL + (vT + 6) * Math.pow(q, 2.4)).addScaledVector(_spawnH, -22 * q * q * q * q * q);
}
const _dn = new T.Vector3(), _dt = new T.Vector3(), _ds = new T.Vector3();
function deathFrame(t) {                   // espiral: começa na velocidade da nave e acelera até o horizonte
  const p = clamp(t / DEATH_T, 0, 1), r0 = Math.max(1e-3, scene3.p0.length()), hole = state.R * view.ns * 1.06;
  _dn.copy(scene3.p0).normalize();
  _dt.copy(scene3.v0).addScaledVector(_dn, -scene3.v0.dot(_dn));
  const w0 = Math.min(0.5, _dt.length() / r0);
  if (_dt.lengthSq() < 1e-4) _dt.set(0, 0, 1).applyQuaternion(scene3.q0).addScaledVector(_dn, -_dt.dot(_dn));
  _dt.normalize(); _ds.crossVectors(_dn, _dt).normalize();
  const th = w0 * DEATH_T * p * (1 - 0.5 * p) + 3.6 * p * p * p;
  _dn.applyAxisAngle(_ds, th); _dt.applyAxisAngle(_ds, th);
  return { p, r: r0 <= hole ? r0 * (1 - 0.12 * Math.pow(p, 1.6)) : r0 + (hole - r0) * Math.pow(p, 2.4) };
}
// quanto a nave já encolheu na queda (1 = normal; 0,1 = quase um ponto, junto ao horizonte)
const deathShrink = (p) => 1 - 0.9 * smooth(0.5, 0.97, p);
function deathShip() {
  const t = scene3.t, f = deathFrame(t);
  ctx.ship.position.copy(_dn).multiplyScalar(f.r);
  // rodopio que ganha força e depois se alinha com a queda
  ctx.ship.quaternion.copy(scene3.q0).multiply(_cq.setFromEuler(_fe.set(1.1 * t * smooth(0, 1.5, t), 0.7 * t * smooth(0, 1.5, t), 2.2 * t)));
  _fm.lookAt(_ca.copy(_dn).negate(), _cb.set(0, 0, 0), _dt);
  ctx.ship.quaternion.slerp(_cq.setFromRotationMatrix(_fm), smooth(0.62, 0.9, f.p));
  ctx.ship.visible = f.p < 0.97;
  const q = ctx.ship.position;
  if (ctx.ship.visible) for (let k = 0, m = deathShrink(f.p), e = 0.2 * m; k < 3; k++) ctx.emitParticle(q.x + rnd(-e, e), q.y + rnd(-e, e), q.z + rnd(-e, e), m * rnd(-1, 1), m * rnd(-1, 1), m * rnd(-1, 1), rnd(0.5, 1.3) * (0.4 + 0.6 * m), m * rnd(0.5, 1.8), 1.0, rnd(0.3, 0.75), 0.2, 0, 1);
  else if (!scene3.boom) {                 // ao cruzar o horizonte: uma grande ondulação
    scene3.boom = true; state.shake = 0.25; Sound.boom(true);
    ctx.ripple(q, 2.2);
  }
  if (t >= DEATH_T && scene3.finish) { const fn = scene3.finish; scene3.finish = null; fn(); }
}
function deathCam() {
  const k = sk(), f = deathFrame(scene3.t), p = f.p, P = _ca.copy(_dn).multiplyScalar(f.r);
  // 1) volta de perto  2) sobe e abre o plano com o buraco negro ao fundo  3) mergulha atrás dela
  const wide = smooth(0.18, 0.55, p), dive = smooth(0.7, 1, p), ang = -2.6 * smooth(0, 0.6, p);
  _cb.copy(_dt).multiplyScalar(-Math.cos(ang)).addScaledVector(_ds, Math.sin(ang))
    .multiplyScalar(k * (5.5 + 7 * wide - 7 * dive)).addScaledVector(_dn, k * (1.6 + 13 * wide - 6 * dive)).add(P);
  const look = 0.4 * wide * (1 - dive);
  _cf.copy(P).multiplyScalar(1 - look);
  _cu.copy(_dt).addScaledVector(_ds, 0.45 * Math.sin(p * Math.PI * 2)).normalize();
  const m = smooth(0, 1.2, scene3.t);
  camPos.copy(scene3.cam).lerp(_cb, m);
  camTarget.copy(scene3.tgt).lerp(_cf, m);
  _cUp.copy(scene3.up).lerp(_cu, m).normalize();
  // esticamento pela gravidade antes de sumir
  const st = smooth(0.72, 0.96, p), sc = ctx.ship.scale.x * deathShrink(p);
  ctx.ship.scale.set(sc * (1 - 0.5 * st), sc * (1 - 0.5 * st), sc * (1 + 0.8 * st));
}
function sceneShip(dt) {
  if (scene3.mode !== state.mode && state.mode !== 'paused') {   // guarda o quadro em que a cena começa
    if (!(scene3.mode === 'intro' && state.mode === 'playing')) {
      scene3.p0.copy(ctx.ship.position); scene3.q0.copy(ctx.ship.quaternion); scene3.v0.copy(shipState.velocity);
      scene3.cam.copy(camPos); scene3.tgt.copy(camTarget); scene3.up.copy(ctx.camera.up);
    }
    scene3.mode = state.mode; scene3.t = 0; scene3.boom = false;
  }
  const t = (scene3.t += dt);
  if (state.mode === 'intro') {
    const p = clamp(state.introT / INTRO_T, 0, 1);
    introPath(p, ctx.ship.position);
    introPath(Math.min(1, p + 0.01), _ca).sub(introPath(Math.max(0, p - 0.01), _cb)).normalize();
    _fm.makeBasis(_cf.crossVectors(_spawnD, _spawnH), _spawnD, _spawnH);
    ctx.ship.quaternion.setFromRotationMatrix(_fm).premultiply(_cq.setFromUnitVectors(_spawnH, _ca));
    ctx.ship.quaternion.multiply(_cq.setFromAxisAngle(_cz, Math.PI * 2 * smooth(0.12, 0.68, p)));   // tonneau
    ctx.ship.visible = true;
  } else if (state.mode === 'victory') {
    const p = clamp(state.victoryT / VICTORY_DIVE, 0, 1);
    ctx.ship.position.copy(scene3.p0).addScaledVector(scene3.v0, 0.8 * (1 - Math.exp(-state.victoryT / 0.8)))
      .multiplyScalar(1 - Math.pow(smooth(0.1, 1, p), 1.4));
    _cf.set(0, 0, 1).applyQuaternion(scene3.q0);
    _cq.setFromUnitVectors(_cf, _ca.copy(scene3.p0).normalize().negate());
    ctx.ship.quaternion.copy(scene3.q0).slerp(_cq.multiply(scene3.q0), smooth(0, 0.4, p));
    ctx.ship.quaternion.multiply(_cq.setFromAxisAngle(_cz, Math.PI * 4 * smooth(0.45, 1, p)));
  } else if (state.mode === 'over' && scene3.kind === 'dead') {
    deathShip();
  } else if (state.mode === 'over' && scene3.kind !== 'win') {
    const dead = scene3.kind !== 'time', tau = dead ? 1.6 : 0.9;
    ctx.ship.position.copy(scene3.p0).addScaledVector(scene3.v0, tau * (1 - Math.exp(-t / tau)));
    ctx.ship.quaternion.copy(scene3.q0);
    if (dead) ctx.ship.quaternion.multiply(_cq.setFromEuler(_fe.set(t * t * 1.3, t * 0.8, t * 3.2)));
    ctx.ship.visible = !(dead && t > 1.3);
    if (dead && !scene3.boom) {
      const big = t > 1.3, n = big ? 90 : (Math.random() < 0.25 ? 3 : 0), q = ctx.ship.position, v = big ? 11 : 3;
      for (let k = 0; k < n; k++) ctx.emitParticle(q.x, q.y, q.z, rnd(-v, v), rnd(-v, v), rnd(-v, v), rnd(0.3, big ? 1.4 : 0.6), rnd(0.8, 2.4), 1.0, rnd(0.3, 0.8), 0.25, 0, 1.2);
      if (big) for (let k = 0; k < 14; k++) ctx.emitParticle(q.x, q.y, q.z, rnd(-2, 2), rnd(-2, 2), rnd(-2, 2), rnd(0.5, 1.0), rnd(5, 9), 1.0, rnd(0.55, 0.85), 0.35, 0, 1);   // clarão
      if (big) { scene3.boom = true; state.shake = 1.3; Sound.boom(true); }
    }
  }
}
function sceneCam() {
  if (state.mode === 'menu') {             // tela inicial: câmera livre passeando pelo cenário, sem a nave
    const t = state.time, H = ctx.bh.scale.x, Rs = shellR();
    const n = _cu.set(0, 0, 1).applyQuaternion(ctx.disk.quaternion);
    const e1 = _cf.copy(_d0).addScaledVector(n, -_d0.dot(n)).normalize();
    const e2 = _cb.crossVectors(n, e1);
    const az = t * 0.075, el = 0.14 + 0.42 * Math.sin(t * 0.097);        // volta, passando por cima e por baixo do disco
    const far = 0.5 + 0.5 * Math.cos(t * 0.13);                           // alterna plano geral e aproximação
    const d = H * 7 + (Rs * 2.4 - H * 7) * far * far;
    camPos.copy(e1).multiplyScalar(Math.cos(az) * Math.cos(el)).addScaledVector(e2, Math.sin(az) * Math.cos(el)).addScaledVector(n, Math.sin(el)).multiplyScalar(d);
    camTarget.copy(e1).multiplyScalar(Math.sin(t * 0.17) * H * 1.5).addScaledVector(e2, Math.cos(t * 0.11) * H * 1.5);
    _cUp.copy(n);
    ctx.ship.scale.setScalar(1e-5);
    return;
  }
  if (state.mode !== 'intro' && state.mode !== 'victory' && state.mode !== 'over') return;
  if (state.mode === 'over' && scene3.kind === 'dead') { deathCam(); return; }
  const k = sk(), t = scene3.t, P = ctx.ship.position;
  if (state.mode === 'intro') {            // gira da lateral até a posição de voo: sem corte na passagem
    const p = clamp(state.introT / INTRO_T, 0, 1), e = smooth(0, 1, p), far = 1 + 1.1 * (1 - e);   // e suaviza início e fim
    // câmera presa à direção do voo (sem acompanhar o tonneau): termina igual à câmera de jogo
    introPath(Math.min(1, p + 0.002), _cf).sub(introPath(Math.max(0, p - 0.002), _cu)).normalize();
    _cu.copy(_spawnD).applyQuaternion(_cq.setFromUnitVectors(_spawnH, _cf));
    _ca.copy(_cf).multiplyScalar(-5.2 * k).addScaledVector(_cu, 1.5 * k).multiplyScalar(far).applyAxisAngle(_cu, 2.3 * (1 - e));
    camPos.copy(P).add(_ca);
    camTarget.copy(P).addScaledVector(_cf, 6 * k * smooth(0.35, 1, p)).addScaledVector(_cu, -1.3 * k * smooth(0.35, 1, p));
    _cUp.copy(_cu);
    return;
  }
  const win = state.mode === 'victory' || scene3.kind === 'win';
  _cf.set(0, 0, 1).applyQuaternion(scene3.q0); _cu.set(0, 1, 0).applyQuaternion(scene3.q0);
  if (win) {                               // atrás da nave, abrindo o plano enquanto ela mergulha
    const p = state.mode === 'victory' ? clamp(state.victoryT / VICTORY_DIVE, 0, 1) : 1;
    _cb.copy(scene3.p0).normalize();
    _ca.copy(_cb).multiplyScalar(5.2 + 9 * smooth(0, 0.7, p)).addScaledVector(_cu, 2.5).applyAxisAngle(_cb, 1.4 * smooth(0.2, 1, p)).multiplyScalar(k);
    _ca.add(P);
    const min = state.R * view.ns * 3.2;
    if (_ca.length() < min) _ca.setLength(min);
    _cb.copy(P).multiplyScalar(1 - smooth(0.2, 0.75, p));
  } else {                                 // contorna a nave e se afasta
    const e = smooth(0, 3.5, t);
    _ca.copy(_cf).multiplyScalar(-5.2).addScaledVector(_cu, 1.5 + 2.5 * e).applyAxisAngle(_cu, 0.35 * t).multiplyScalar(k * (1 + 1.2 * e)).add(P);
    _cb.copy(P);
  }
  const m = smooth(0, 1.1, state.mode === 'victory' ? state.victoryT : t + (win ? 2 : 0));
  camPos.copy(scene3.cam).lerp(_ca, m);
  camTarget.copy(scene3.tgt).lerp(_cb, m);
  _cUp.copy(scene3.up).lerp(_cu, m).normalize();
}

/* ---------- largada: a nave entra em mergulho de bico e é capturada pela casca ---------- */
// p = 0..1: devolve o ângulo no plano (phi), o raio em raios da casca (r) e a inclinação do nariz
// para dentro (th: 0 = tangente à casca, pi/2 = bico apontado no buraco negro)
function introState(p) {
  // ângulo no plano casca–rumo: derivada suave também na partida (não estala o bico no começo)
  const sp = 0.8 * p + 0.2 * p * p * (3 - 2 * p);
  const dsp = 0.8 + 0.2 * 6 * p * (1 - p);
  const phi = INTRO_PHI0 * (1 - sp);
  const dphi = -INTRO_PHI0 * dsp;                  // dφ/dp
  // raio: mergulha até 0,88 raios da casca (fundo redondo, sem quina) e sobe de volta para 1
  const PD = 0.52, DIP = 0.88;
  let r, dr;
  if (p < PD) {
    const q = 1 - p / PD;
    r = DIP + (INTRO_R0 - DIP) * Math.pow(q, 3.0);
    dr = -(INTRO_R0 - DIP) * 3.0 * q * q / PD;
  } else {
    const t = (p - PD) / (1 - PD);
    const e = t * t * (3 - 2 * t);
    r = DIP + (1 - DIP) * e;
    dr = (1 - DIP) * 6 * t * (1 - t) / (1 - PD);
  }
  const th = clamp(Math.atan2(-dr, Math.max(1e-5, r * dphi)), -0.9, 1.5);
  return { phi: phi, r: r, th: th };
}

// alvo remoto pré-alocado para Multiplayer Arena PvP (zero alocações por frame)
const remoteTarget = {
  isRemote: true,
  mesh: null,
  dir: new T.Vector3(1, 0, 0),
  radius: 0.72,
};
function syncRemoteTarget() {
  if (!(mpMgr && mpMgr.isInMatch() && ctx.remoteShip && ctx.remoteShip.visible)) return false;
  if (mpMgr.getPeer().dead) return false;
  remoteTarget.mesh = ctx.remoteShip;
  remoteTarget.dir.copy(ctx.remoteShip.position).normalize();
  remoteTarget.radius = 0.72 * wscale();
  return true;
}

// estado da nave inimiga (chefe do nível 5): voa sobre a casca como a nave do jogador,
// com inteligência própria (modo, plano, recursos e desgaste)
const bossState = {
  mesh: ctx.bossShip,
  isBoss: true,
  active: false,
  spawned: false,
  hp: 0,
  maxHp: BOSS_HP_MAX,
  radius: 1.05 * sk(),
  grow: 0,
  born: 0,
  flash: 0,
  bumpCD: 0,
  invuln: 0,
  dir: new T.Vector3(-1, 0, 0),
  head: new T.Vector3(0, 0, 1),
  face: new T.Vector3(0, 0, 1),
  vel: SPD_CRUISE * speedF(R_MIN),
  bank: 0,
  // ---- IA própria: modo atual, plano e recursos
  mode: 'hunt',          // hunt (caça) | orbit (órbita) | attack (passada) | dash (investida) | evade (esquiva) | retreat (fuga)
  modeT: 0,
  strafeSide: 1, sideT: 0,            // lado da órbita em volta do jogador
  orbitR: 1.70,                       // distância (rad) em que ele orbita você
  attackCD: 2,                        // espera para a próxima passada de ataque (s)
  evadeVec: new T.Vector3(0, 0, 1),   // direção lateral da esquiva
  evadeT: 0.8, evadeCD: 0,
  dashT: 0, dashCD: 2,
  nitro: 1, nitroOn: false, nitroHeat: 0, nitroLock: false,
  gunHeat: 0, gunLock: false,
  burst: 0, burstCD: 0,
  repairCD: 0,
  seekerCD: 4, seekerAmmo: BOSS_SEEKER_AMMO,
  hurtT: 0,
};
// vetores temporários só da IA do chefe (não se misturam com os do jogador)
const _bA = new T.Vector3(), _bB = new T.Vector3(), _bC = new T.Vector3(), _bD = new T.Vector3();
const _bE = new T.Vector3(), _bF = new T.Vector3(), _bG = new T.Vector3();
const _bH = new T.Vector3(), _bI = new T.Vector3();   // ponto de mira com avanço e a tangente até ele

// zera a inteligência da nave inimiga (novo combate / chefe destruído)
function resetBossAI() {
  const B = bossState;
  B.mode = 'hunt'; B.modeT = 0;
  B.strafeSide = Math.random() < 0.5 ? 1 : -1; B.sideT = rnd(12, 20);
  B.orbitR = 1.70; B.attackCD = 2;
  B.evadeVec.set(0, 0, 1); B.evadeT = 0.8; B.evadeCD = 0;
  B.dashT = 0; B.dashCD = 8;
  B.nitro = 1; B.nitroOn = false; B.nitroHeat = 0; B.nitroLock = false;
  B.gunHeat = 0; B.gunLock = false;
  B.burst = 0; B.burstCD = 1.0;
  B.repairCD = 0;
  B.seekerCD = 4; B.seekerAmmo = BOSS_SEEKER_AMMO;
  B.hurtT = 0;
  B.vel = SPD_CRUISE * speedF(state.R);
}

/* ---------- UI ---------- */
const $ = (id) => document.getElementById(id);
const ui = {
  hud: $('hud'), score: $('scoreVal'), level: $('levelVal'), time: $('timeVal'), combo: $('combo'), toast: $('toast'),
  bossHud: $('bossHud'), bossLabel: $('bossLabel'), bossVal: $('bossVal'), bossBar: $('bossBar'),
  hullBox: $('hullBox'), hullBar: $('hullBar'), hullVal: $('hullVal'),
  velBar: $('velBar'), velVal: $('velVal'), bomb: $('bombBtn'), missile: $('missileBtn'),
  nitroBox: $('nitroBox'), nitroBar: $('nitroBar'), nitroVal: $('nitroVal'), nitro: $('nitroBtn'),
  heatBox: $('heatBox'), heatBar: $('heatBar'), heatVal: $('heatVal'),
  bombBox: $('bombBox'), bombBar: $('bombBar'), bombVal: $('bombVal'), devInfo: $('devInfo'),
  menu: $('menu'), pause: $('pause'), over: $('over'),
  bestMenu: $('bestMenu'), finalScore: $('finalScore'), finalMass: $('finalMass'), finalBest: $('finalBest'), overText: $('overText'),
  overBadge: $('overBadge'), overTitle: $('overTitle'), overMenuBtn: $('overMenuBtn'), overMpStatus: $('overMpStatus'),
  muteBtn: $('muteBtn'),
};
ui.bestMenu.textContent = fmtScore(state.best);
let lastHud = { score: -1, hull: -1, level: '', time: '', boss: '', vel: -1, bomb: '', bombBar: -1, missile: '', nitro: '', nitroOn: false, nitroWarm: false, heat: -1, overheat: false, dev: '' };
let realFps = 60;
let perfEmaMs = 16.67;

function toast(title, small) {
  ui.toast.innerHTML = title + (small ? '<small>' + small + '</small>' : '');
  ui.toast.classList.add('on');
  clearTimeout(toast._t);
  toast._t = setTimeout(() => ui.toast.classList.remove('on'), 1600);
}

function setMode(mode) {
  state.mode = mode;
  document.body.classList.toggle('playing', mode === 'playing');
  document.body.classList.toggle('paused', mode === 'paused');
  document.body.classList.toggle('tutorial', !!state.tutorial && (mode === 'playing' || mode === 'paused'));
  ui.hud.classList.toggle('off', mode === 'menu' || mode === 'over' || mode === 'victory' || mode === 'intro');
  ui.menu.classList.toggle('hidden', mode !== 'menu' || !!(authMgr && authMgr.isOpen()) || !!(mpMgr && mpMgr.isModalOpen()));
  if (ctx.remoteShip && !(mpMgr && mpMgr.isInMatch() && (mode === 'playing' || mode === 'paused' || mode === 'intro'))) {
    ctx.remoteShip.visible = false;
  }
  ui.pause.classList.toggle('hidden', mode !== 'paused');
  { const pb = document.getElementById('pauseBtn'); if (pb) pb.textContent = mode === 'paused' ? '▶' : 'II'; }
  ui.over.classList.toggle('hidden', mode !== 'over');
  if (mode === 'over' && typeof aimG !== 'undefined' && aimG) aimG.clearRect(0, 0, hudW, hudH);
  { const ie = document.getElementById('info'); if (ie) ie.classList.add('hidden'); document.body.classList.remove('info-open'); }
  ctx.touchEl.classList.toggle('on', mode === 'playing');
  if (mode !== 'paused') ctx.setCfg(false);
  if (mode !== 'playing') { const hp = document.getElementById('helpPanel'); if (hp) hp.classList.remove('on'); state.nitroArmed = false; state.nitroOn = false; }
  if (mode !== 'playing') { ctx.input.burst = false; ctx.input.fire = false; ctx.input.pointerFire = false; ctx.input.left = ctx.input.right = ctx.input.up = ctx.input.down = ctx.input.pup = ctx.input.pdown = ctx.input.yl = ctx.input.yr = false; ctx.input.ax = 0; ctx.input.ay = 0; ctx.drag = null; if (typeof ctx.stickReset === 'function') ctx.stickReset(); if (typeof ctx.stickRReset === 'function') ctx.stickRReset(); }
}

// Alternância de câmeras (v20): 0 = Terceira pessoa, 1 = Cabine 3D real, 2 = Bico / HUD limpa
const CAM_VIEW_LABELS = ['TERCEIRA PESSOA', 'CABINE 3D', 'BICO / HUD LIMPA'];
function syncCamViewButtons() {
  const cb = document.getElementById('camBtn');
  if (cb) {
    cb.classList.toggle('fp', state.camView > 0);
    cb.setAttribute('aria-pressed', String(state.camView > 0));
  }
  const b3 = document.getElementById('btn3Btn');
  if (b3) b3.classList.toggle('on', state.camView > 0);
}
function cycleCamView() {
  state.camView = (state.camView + 1) % 3;
  syncCamViewButtons();
  toast('CÂMERA', CAM_VIEW_LABELS[state.camView]);
  return state.camView;
}

/* ---------- esmaecimento entre telas (cortina preta) ---------- */
const curtain = document.getElementById('curtain');
let curtainT = 0, startFadeBusy = false;
function curtainTo(opacity, ms) {
  clearTimeout(curtainT);
  curtain.style.transition = 'opacity ' + ms + 'ms ease';
  curtain.style.pointerEvents = opacity > 0 ? 'auto' : 'none';
  curtain.style.opacity = String(opacity);
  curtainT = setTimeout(() => { curtain.style.pointerEvents = 'none'; }, ms + 80);
}
function fadeToBlack(ms, done) {              // cena → preto; done roda com a tela já escura
  curtainTo(1, ms);
  setTimeout(done, ms + 50);
}
function startGameFaded() {                   // sai da tela inicial / do resultado esmaecendo e entra na partida
  if (startFadeBusy || state.mode === 'playing' || state.mode === 'intro') return;
  startFadeBusy = true;
  state.tutorial = false;
  Sound.init();                               // o clique no botão libera o áudio antes de escurecer
  fadeToBlack(420, () => {
    updateSpawnBasis();
    syncArenaTeamPalettes();
    startGame();
    requestAnimationFrame(() => { curtainTo(0, 720); startFadeBusy = false; });
  });
}
// Modo Tutorial / Demo Guiado (v19): piloto automático com pausas curtas e ponteiro em "V"
function startTutorialFaded() {
  if (startFadeBusy || state.mode === 'playing' || state.mode === 'intro') return;
  startFadeBusy = true;
  Sound.init();
  fadeToBlack(360, () => {
    Sound.setDrone(1);
    updateSpawnBasis();
    syncArenaTeamPalettes();
    resetGame();
    state.tutorial = true;
    endIntro();
    const tgt = nearestTarget();
    shipState.attackOn = true;
    shipState.chase = false;
    shipState.orbit = 0;
    if (tgt) engage(tgt);
    startTutorialGuide();
    toast('MODO TUTORIAL', 'TUTORIAL INTERATIVO INICIADO');
    requestAnimationFrame(() => { curtainTo(0, 620); startFadeBusy = false; });
  });
}
function exitTutorialTakeover() {
  if (!state.tutorial) return;
  stopTutorialGuide();
  state.tutorial = false;
  shipState.attackOn = false;
  shipState.lockT = null;
  shipState.lockFiring = false;
  shipState.chase = false;
  document.body.classList.remove('tutorial');
  toast('CONTROLE MANUAL', 'VOCÊ ASSUMIU A NAVE');
}
function returnToMenu() {
  stopTutorialGuide();
  if (mpMgr && mpMgr.isInRoom()) mpMgr.leaveRoom(true);
  updateSpawnBasis();
  syncArenaTeamPalettes();
  state.tutorial = false;
  shipState.attackOn = false;
  shipState.lockT = null;
  shipState.lockFiring = false;
  shipState.chase = false;
  shipState.orbit = 0;
  Sound.setDrone(0);
  fadeToBlack(320, () => {
    resetGame();
    setMode('menu');
    requestAnimationFrame(() => curtainTo(0, 560));
  });
}

/* ---------- Tutorial Interativo Guiado (v19, zero alocações por frame) ---------- */
const tutState = {
  active: false,
  paused: false,
  done: false,
  stepIdx: -1,
  runTimer: 0,
  pauseElapsed: 0,
  uiT: 0,
  targetX: 0,
  targetY: 0,
  targetR: 28,
  pointerVisible: false,
  color: '#48d8ff',
  cardX: 0,
  cardY: 0,
  cardW: 260,
  cardH: 130,
};
const _tutExtras = [
  { x: 0, y: 0, r: 0, active: false },
  { x: 0, y: 0, r: 0, active: false },
  { x: 0, y: 0, r: 0, active: false },
];
const _tutWorldTmp = new T.Vector3();
const _tutProjTmp = { x: 0, y: 0, ok: false, inView: false };
const _tutTouchIds = ['btn3Btn', 'lockBtn', 'btn4Btn', 'orbBtn', 'missileBtn', 'nitroBtn'];
let tutOverlayEl = null, tutCanvasEl = null, tutG = null, tutCardEl = null;
let tutStepLabelEl = null, tutStepTopicEl = null, tutCardTitleEl = null, tutCardBodyEl = null;
let tutProgressBarEl = null, tutBadgeEl = null, tutBarEl = null;
let tutW = 0, tutH = 0, tutDpr = 1;

function ensureTutDom() {
  if (tutOverlayEl) return true;
  tutOverlayEl = document.getElementById('tutOverlay');
  tutCanvasEl = document.getElementById('tutCanvas');
  tutG = tutCanvasEl ? tutCanvasEl.getContext('2d') : null;
  tutCardEl = document.getElementById('tutCard');
  tutStepLabelEl = document.getElementById('tutStepLabel');
  tutStepTopicEl = document.getElementById('tutStepTopic');
  tutCardTitleEl = document.getElementById('tutCardTitle');
  tutCardBodyEl = document.getElementById('tutCardBody');
  tutProgressBarEl = document.getElementById('tutProgressBar');
  tutBadgeEl = document.getElementById('tutBadge');
  tutBarEl = document.getElementById('tutorialBar');
  return !!(tutOverlayEl && tutCanvasEl && tutG && tutCardEl);
}

function clearTutCanvas() {
  if (tutG && tutW > 0 && tutH > 0) {
    tutG.setTransform(tutDpr, 0, 0, tutDpr, 0, 0);
    tutG.clearRect(0, 0, tutW, tutH);
  }
}

function isTutorialPaused() {
  return !!(state.mode === 'playing' && state.tutorial && tutState.active && tutState.paused);
}

function resolveTutorialTarget(step, W, H) {
  _tutExtras[0].active = false;
  _tutExtras[1].active = false;
  _tutExtras[2].active = false;
  let tx = W * 0.5, ty = H * 0.42, tr = 30;
  const touchVisible = !!(ctx.touchEl && ctx.touchEl.classList.contains('on') && !document.body.classList.contains('padoff'));

  if (step.kind === 'chevron') {
    let ch = null;
    for (let i = 0; i < 3; i++) {
      if (_hudSymState.chevrons.asteroids[i] && _hudSymState.chevrons.asteroids[i].visible) {
        ch = _hudSymState.chevrons.asteroids[i];
        break;
      }
    }
    if (!ch && _hudSymState.chevrons.blackHole && _hudSymState.chevrons.blackHole.visible) {
      ch = _hudSymState.chevrons.blackHole;
    }
    if (!ch) {
      drawAim(0, true);
      for (let i = 0; i < 3; i++) {
        if (_hudSymState.chevrons.asteroids[i] && _hudSymState.chevrons.asteroids[i].visible) {
          ch = _hudSymState.chevrons.asteroids[i];
          break;
        }
      }
      if (!ch && _hudSymState.chevrons.blackHole && _hudSymState.chevrons.blackHole.visible) {
        ch = _hudSymState.chevrons.blackHole;
      }
    }
    if (ch) {
      tx = ch.x; ty = ch.y; tr = 24;
      let ei = 0;
      for (let i = 0; i < 3 && ei < 3; i++) {
        const other = _hudSymState.chevrons.asteroids[i];
        if (other && other.visible && other !== ch) {
          _tutExtras[ei].x = other.x; _tutExtras[ei].y = other.y; _tutExtras[ei].r = 20; _tutExtras[ei].active = true;
          ei++;
        }
      }
      const bhCh = _hudSymState.chevrons.blackHole;
      if (bhCh && bhCh.visible && bhCh !== ch && ei < 3) {
        _tutExtras[ei].x = bhCh.x; _tutExtras[ei].y = bhCh.y; _tutExtras[ei].r = 22; _tutExtras[ei].active = true;
      }
    } else {
      tx = W * 0.34; ty = H * 0.32; tr = 24;
    }
  } else if (step.kind === 'dom') {
    let el = touchVisible && step.elId ? document.getElementById(step.elId) : null;
    let rect = el ? el.getBoundingClientRect() : null;
    if (!rect || rect.width <= 0 || rect.height <= 0) {
      el = step.fallbackElId ? document.getElementById(step.fallbackElId) : null;
      rect = el ? el.getBoundingClientRect() : null;
    }
    if (rect && rect.width > 0 && rect.height > 0) {
      tx = rect.left + rect.width * 0.5;
      ty = rect.top + rect.height * 0.5;
      tr = Math.max(rect.width, rect.height) * 0.56;
      if (touchVisible && step.extraElIds) {
        let ei = 0;
        for (let i = 0; i < step.extraElIds.length && ei < 3; i++) {
          const exEl = document.getElementById(step.extraElIds[i]);
          if (!exEl) continue;
          const er = exEl.getBoundingClientRect();
          if (er.width > 0 && er.height > 0) {
            _tutExtras[ei].x = er.left + er.width * 0.5;
            _tutExtras[ei].y = er.top + er.height * 0.5;
            _tutExtras[ei].r = Math.max(er.width, er.height) * 0.54;
            _tutExtras[ei].active = true;
            ei++;
          }
        }
      }
    } else if (step.fallbackKind === 'gun') {
      tx = _hudSymState.gun.x || W * 0.5;
      ty = _hudSymState.gun.y || H * 0.48;
      tr = 30;
    } else if (step.fallbackKind === 'rightCluster') {
      tx = W * 0.78; ty = H * 0.58; tr = 34;
    }
  } else if (step.kind === 'diffDust') {
    let bestD2 = Infinity, found = false;
    const sx = ctx.ship.position.x, sy = ctx.ship.position.y, sz = ctx.ship.position.z;
    ctx.camera.updateMatrixWorld();
    for (let i = 0; i < ctx.dust.length; i++) {
      const d = ctx.dust[i];
      if (!d || !d.isDiffDust || !d.mesh) continue;
      project3DTo2D(d.mesh.position, _tutProjTmp, W, H);
      if (!_tutProjTmp.ok || !_tutProjTmp.inView) continue;
      if (_tutProjTmp.x < W * 0.22 || _tutProjTmp.x > W * 0.78 || _tutProjTmp.y < H * 0.24 || _tutProjTmp.y > H * 0.72) continue;
      const dx = d.mesh.position.x - sx, dy = d.mesh.position.y - sy, dz = d.mesh.position.z - sz;
      const d2 = dx * dx + dy * dy + dz * dz;
      if (d2 < bestD2) {
        bestD2 = d2;
        tx = _tutProjTmp.x;
        ty = _tutProjTmp.y;
        tr = 34;
        found = true;
      }
    }
    if (!found) {
      const Rs = shellR();
      _tutWorldTmp.copy(ctx.ship.position).addScaledVector(shipState.fwd, 8).normalize().multiplyScalar(Rs * (state.diffShell || 1));
      project3DTo2D(_tutWorldTmp, _tutProjTmp, W, H);
      if (_tutProjTmp.ok && _tutProjTmp.inView && _tutProjTmp.x > W * 0.16 && _tutProjTmp.x < W * 0.84 && _tutProjTmp.y > H * 0.20 && _tutProjTmp.y < H * 0.78) {
        tx = _tutProjTmp.x; ty = _tutProjTmp.y; tr = 36;
      } else {
        tx = W * 0.5; ty = H * 0.38; tr = 36;
      }
    }
  } else if (step.kind === 'blackHole') {
    let found = false;
    if (ctx.bh) {
      ctx.bh.getWorldPosition(_tutWorldTmp);
      ctx.camera.updateMatrixWorld();
      project3DTo2D(_tutWorldTmp, _tutProjTmp, W, H);
      if (_tutProjTmp.ok && _tutProjTmp.inView && _tutProjTmp.x > W * 0.12 && _tutProjTmp.x < W * 0.88 && _tutProjTmp.y > H * 0.18 && _tutProjTmp.y < H * 0.80) {
        tx = _tutProjTmp.x;
        ty = _tutProjTmp.y;
        tr = clamp(Math.min(W, H) * 0.12, 34, 58);
        found = true;
      }
    }
    if (!found) {
      const bhCh = _hudSymState.chevrons.blackHole;
      if (bhCh && bhCh.visible) { tx = bhCh.x; ty = bhCh.y; tr = 28; }
      else { tx = W * 0.5; ty = H * 0.40; tr = 40; }
    }
  }

  tutState.targetX = clamp(tx, 28, W - 28);
  tutState.targetY = clamp(ty, 28, H - 28);
  tutState.targetR = tr;
}

function layoutTutorialCard(W, H) {
  if (!tutCardEl) return;
  const cw = tutCardEl.offsetWidth || 268;
  const ch = tutCardEl.offsetHeight || 132;
  const isTouch = document.body.classList.contains('touch') && !document.body.classList.contains('padoff');
  const isLow = document.body.classList.contains('baixo') || H < 500;
  const lowTouchLand = isLow && isTouch && W > H;
  const barRect = tutBarEl ? tutBarEl.getBoundingClientRect() : null;
  const barBottom = (barRect && barRect.bottom > 0) ? barRect.bottom : (isLow ? 82 : 112);

  let safeL, safeR, safeTop, safeBot;
  if (lowTouchLand) {
    // Mantém #tutCard estritamente na coluna central livre dos 2 clusters #touch em 896x414
    safeL = 216;
    safeR = W - 216;
    safeTop = Math.max(88, barBottom + 10);
    safeBot = H - 14;
  } else {
    safeL = 14;
    safeR = W - 14;
    safeTop = Math.max(118, barBottom + 12);
    let touchMinTop = H - 24;
    if (isTouch) {
      for (let i = 0; i < _tutTouchIds.length; i++) {
        const el = document.getElementById(_tutTouchIds[i]);
        if (!el) continue;
        const r = el.getBoundingClientRect();
        if (r.width > 0 && r.height > 0 && r.top < touchMinTop) touchMinTop = r.top;
      }
      safeBot = Math.min(H - 220, touchMinTop - 16);
    } else {
      safeBot = H - 24;
    }
  }

  const maxX = Math.max(safeL, safeR - cw);
  const maxY = Math.max(safeTop, safeBot - ch);
  const tx = tutState.targetX, ty = tutState.targetY, pad = tutState.targetR + 18;

  // Avalia candidatas sem alocar array (escolhe a posição segura mais afastada do alvo)
  let bestX = safeL, bestY = safeTop, bestScore = -1e9;
  const tryCand = (cx, cy) => {
    const x = clamp(cx, safeL, maxX);
    const y = clamp(cy, safeTop, maxY);
    const nearX = Math.max(x, Math.min(tx, x + cw));
    const nearY = Math.max(y, Math.min(ty, y + ch));
    const d = Math.hypot(tx - nearX, ty - nearY);
    const score = d >= pad ? (2000 - Math.abs(y - (safeTop + safeBot - ch) * 0.5) * 0.1 + Math.min(d, 140)) : (d - 1000);
    if (score > bestScore) { bestScore = score; bestX = x; bestY = y; }
  };

  if (lowTouchLand) {
    const midX = (safeL + safeR - cw) * 0.5;
    tryCand(safeL, safeTop);
    tryCand(safeR - cw, safeTop);
    tryCand(safeL, maxY);
    tryCand(safeR - cw, maxY);
    tryCand(midX, safeTop);
    tryCand(midX, maxY);
  } else {
    const midX = (safeL + safeR - cw) * 0.5;
    tryCand(midX, safeTop);
    tryCand(midX, maxY);
    tryCand(midX, ty - pad - ch);
    tryCand(midX, ty + pad);
  }

  tutState.cardX = bestX;
  tutState.cardY = bestY;
  tutState.cardW = cw;
  tutState.cardH = ch;
  tutCardEl.style.left = Math.round(bestX) + 'px';
  tutCardEl.style.top = Math.round(bestY) + 'px';
}

function drawTutorialOverlay() {
  if (!ensureTutDom() || !tutState.paused) return;
  const W = window.innerWidth || ctx.FRAME_W || 414;
  const H = window.innerHeight || ctx.FRAME_H || 896;
  const dpr = Math.min(HUD_CFG.maxDpr, window.devicePixelRatio || 1);
  if (W !== tutW || H !== tutH || dpr !== tutDpr) {
    tutW = W; tutH = H; tutDpr = dpr;
    tutCanvasEl.width = Math.round(W * dpr);
    tutCanvasEl.height = Math.round(H * dpr);
  }
  const g = tutG;
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, W, H);

  const tx = tutState.targetX, ty = tutState.targetY, tr = tutState.targetR;
  const col = tutState.color;
  const pulse = 0.5 + 0.5 * Math.sin(tutState.uiT * 6.0);

  // 1) Escurecimento suave com recorte evenodd no alvo principal e extras
  g.save();
  g.fillStyle = 'rgba(2, 8, 22, 0.44)';
  g.beginPath();
  g.rect(0, 0, W, H);
  g.moveTo(tx + tr + 6, ty);
  g.arc(tx, ty, tr + 6, 0, Math.PI * 2, true);
  for (let i = 0; i < 3; i++) {
    const ex = _tutExtras[i];
    if (!ex.active) continue;
    g.moveTo(ex.x + ex.r + 5, ex.y);
    g.arc(ex.x, ex.y, ex.r + 5, 0, Math.PI * 2, true);
  }
  g.fill('evenodd');
  g.restore();

  // 2) Anéis luminosos sutis no alvo principal e extras
  g.save();
  g.strokeStyle = col;
  g.lineWidth = 2.2;
  g.shadowColor = col;
  g.shadowBlur = 10 + pulse * 8;
  g.globalAlpha = 0.82 + pulse * 0.18;
  g.beginPath();
  g.arc(tx, ty, tr + 4 + pulse * 3, 0, Math.PI * 2);
  g.stroke();

  g.lineWidth = 1.4;
  g.shadowBlur = 5;
  g.globalAlpha = 0.55 + pulse * 0.2;
  for (let i = 0; i < 3; i++) {
    const ex = _tutExtras[i];
    if (!ex.active) continue;
    g.beginPath();
    g.arc(ex.x, ex.y, ex.r + 3, 0, Math.PI * 2);
    g.stroke();
  }
  g.restore();

  // 3) Ponteiro duplo em "V" (chevron aberto) partindo da direção do card até o alvo
  const cardCx = tutState.cardX + tutState.cardW * 0.5;
  const cardCy = tutState.cardY + tutState.cardH * 0.5;
  let dx = tx - cardCx, dy = ty - cardCy;
  if (Math.hypot(dx, dy) < 1) { dx = 0; dy = 1; }
  const ang = Math.atan2(dy, dx);
  const ca = Math.cos(ang), sa = Math.sin(ang);

  const distOff = tr + 18 + (1 - pulse) * 9;
  const px = clamp(tx - ca * distOff, 18, W - 18);
  const py = clamp(ty - sa * distOff, 18, H - 18);

  // Linha guia tracejada da borda do card até o ponteiro
  const startX = clamp(cardCx, tutState.cardX + 10, tutState.cardX + tutState.cardW - 10);
  const startY = clamp(cardCy, tutState.cardY + 10, tutState.cardY + tutState.cardH - 10);
  const guideDist = Math.hypot(px - startX, py - startY);
  if (guideDist > tr * 0.5 + 24) {
    g.save();
    g.strokeStyle = col;
    g.globalAlpha = 0.48;
    g.lineWidth = 1.5;
    g.setLineDash([5, 6]);
    g.beginPath();
    g.moveTo(startX, startY);
    g.lineTo(px - ca * 14, py - sa * 14);
    g.stroke();
    g.restore();
  }

  // Eco traseiro + chevron principal nítido apontando para o alvo
  g.save();
  g.globalAlpha = 0.45 + pulse * 0.2;
  drawChevronV(g, px - ca * 12, py - sa * 12, ang, 16, 2.2, col, 6);
  g.restore();
  drawChevronV(g, px, py, ang, 22, 3.6, col, 14);
  tutState.pointerVisible = true;
}

function updateTutBadge() {
  if (!tutBadgeEl) return;
  if (tutState.done) {
    tutBadgeEl.textContent = 'TUTORIAL CONCLUÍDO · DEMO LIVRE';
  } else {
    const shown = Math.max(0, tutState.stepIdx + 1);
    tutBadgeEl.textContent = 'TUTORIAL GUIADO · ' + shown + '/' + TUTORIAL_STEPS.length;
  }
}

function startTutorialGuide() {
  ensureTutDom();
  tutState.active = true;
  tutState.paused = false;
  tutState.done = false;
  tutState.stepIdx = -1;
  tutState.runTimer = 0;
  tutState.pauseElapsed = 0;
  tutState.uiT = 0;
  tutState.pointerVisible = false;
  document.body.classList.remove('tut-done');
  if (tutOverlayEl) {
    tutOverlayEl.classList.remove('on');
    tutOverlayEl.setAttribute('aria-hidden', 'true');
  }
  clearTutCanvas();
  updateTutBadge();
}

function finishTutorialGuide(skipped) {
  tutState.paused = false;
  tutState.done = true;
  tutState.pointerVisible = false;
  document.body.classList.add('tut-done');
  if (tutOverlayEl) {
    tutOverlayEl.classList.remove('on');
    tutOverlayEl.setAttribute('aria-hidden', 'true');
  }
  clearTutCanvas();
  updateTutBadge();
  toast(
    skipped ? 'TUTORIAL PULADO' : 'TUTORIAL CONCLUÍDO',
    'DEMO LIVRE COM PILOTO AUTOMÁTICO'
  );
}

function enterTutorialStep(idx) {
  if (!ensureTutDom() || idx < 0 || idx >= TUTORIAL_STEPS.length) return;
  const step = TUTORIAL_STEPS[idx];
  tutState.active = true;
  tutState.done = false;
  tutState.paused = true;
  tutState.stepIdx = idx;
  tutState.pauseElapsed = 0;
  tutState.color = step.color || '#48d8ff';
  document.body.classList.remove('tut-done');

  tutOverlayEl.style.setProperty('--tut-col', tutState.color);
  if (tutStepLabelEl) tutStepLabelEl.textContent = 'PASSO ' + (idx + 1) + ' / ' + TUTORIAL_STEPS.length;
  if (tutStepTopicEl) tutStepTopicEl.textContent = step.badge;
  if (tutCardTitleEl) tutCardTitleEl.textContent = step.title;
  if (tutCardBodyEl) tutCardBodyEl.textContent = step.body;
  if (tutProgressBarEl) tutProgressBarEl.style.transform = 'scaleX(1)';
  updateTutBadge();

  tutOverlayEl.classList.add('on');
  tutOverlayEl.setAttribute('aria-hidden', 'false');

  const W = window.innerWidth || ctx.FRAME_W || 414;
  const H = window.innerHeight || ctx.FRAME_H || 896;
  resolveTutorialTarget(step, W, H);
  layoutTutorialCard(W, H);
  drawTutorialOverlay();
  Sound.ui_hover();
}

function advanceTutorialStep() {
  if (!tutState.active) return;
  if (tutOverlayEl) {
    tutOverlayEl.classList.remove('on');
    tutOverlayEl.setAttribute('aria-hidden', 'true');
  }
  clearTutCanvas();
  tutState.paused = false;
  tutState.pointerVisible = false;
  tutState.runTimer = 0;
  tutState.pauseElapsed = 0;
  if (tutState.stepIdx >= TUTORIAL_STEPS.length - 1) {
    finishTutorialGuide(false);
  }
}

function skipTutorialGuide() {
  if (!state.tutorial) return;
  tutState.active = true;
  finishTutorialGuide(true);
}

function stopTutorialGuide() {
  tutState.active = false;
  tutState.paused = false;
  tutState.done = false;
  tutState.stepIdx = -1;
  tutState.runTimer = 0;
  tutState.pauseElapsed = 0;
  tutState.pointerVisible = false;
  document.body.classList.remove('tut-done');
  if (tutOverlayEl) {
    tutOverlayEl.classList.remove('on');
    tutOverlayEl.setAttribute('aria-hidden', 'true');
  }
  clearTutCanvas();
}

function updateTutorialGuide(dt) {
  if (!tutState.active || state.mode !== 'playing' || !state.tutorial) return;
  if (tutState.paused) {
    tutState.uiT += dt;
    tutState.pauseElapsed += dt;
    if (tutProgressBarEl) {
      const frac = clamp(1 - tutState.pauseElapsed / TUTORIAL_CFG.pauseSec, 0, 1);
      tutProgressBarEl.style.transform = 'scaleX(' + frac.toFixed(4) + ')';
    }
    drawTutorialOverlay();
    if (tutState.pauseElapsed >= TUTORIAL_CFG.pauseSec) {
      advanceTutorialStep();
    }
    return;
  }
  if (tutState.done) return;
  const nextIdx = tutState.stepIdx + 1;
  if (nextIdx >= TUTORIAL_STEPS.length) return;
  tutState.runTimer += dt;
  const minDelay = nextIdx === 0 ? TUTORIAL_CFG.firstDelaySec : TUTORIAL_CFG.gapSec;
  if (tutState.runTimer < minDelay) return;

  let ready = true;
  if (nextIdx === 0) {
    const hasCh = !!(_hudSymState.chevrons.blackHole.visible || _hudSymState.chevrons.asteroids[0].visible);
    ready = hasCh || tutState.runTimer >= minDelay + TUTORIAL_CFG.eventWaitMaxSec * 0.45;
  } else if (nextIdx === 2) {
    ready = (state.fireCD > 0 || state.kills > 0) || tutState.runTimer >= minDelay + TUTORIAL_CFG.eventWaitMaxSec * 0.5;
  }
  if (ready) enterTutorialStep(nextIdx);
}

function getTutorialState() {
  return {
    active: tutState.active,
    paused: tutState.paused,
    done: tutState.done,
    stepIdx: tutState.stepIdx,
    stepId: tutState.stepIdx >= 0 && tutState.stepIdx < TUTORIAL_STEPS.length ? TUTORIAL_STEPS[tutState.stepIdx].id : null,
    targetX: tutState.targetX,
    targetY: tutState.targetY,
    targetR: tutState.targetR,
    pointerVisible: tutState.pointerVisible,
    cardX: tutState.cardX,
    cardY: tutState.cardY,
    cardW: tutState.cardW,
    cardH: tutState.cardH,
    pauseElapsed: tutState.pauseElapsed,
  };
}

/* ---------- modo câmera (desenvolvedor): o jogo fica em pause e a câmera roda livre ao redor do buraco negro ---------- */
function setCamMode(on) {
  on = !!on;
  if (on === state.camMode) return;
  if (on) {
    if (state.mode !== 'playing' && state.mode !== 'paused') { toast('MODO CÂMERA', 'SÓ COM A PARTIDA EM ANDAMENTO'); return; }
    state.camPrev = state.mode;
    state.camSaved = { pos: ctx.camera.position.clone(), quat: ctx.camera.quaternion.clone(), fov: ctx.camera.fov };
    const f = ctx.camera.getWorldDirection(new T.Vector3());
    Object.assign(state.cam, { yaw: Math.atan2(f.x, f.z), pitch: Math.asin(clamp(f.y, -1, 1)), pos: ctx.camera.position.clone(), last: 0 });
    state.camMode = true;
    state.cam.q = null;
    document.body.classList.add('cam');
    if (state.mode === 'playing') setMode('paused');
    toast('MODO CÂMERA', 'MESMOS COMANDOS DA NAVE');
  } else {
    state.camMode = false;
    document.body.classList.remove('cam');
    if (state.camPrev === 'playing') setMode('playing');
    else if (state.camSaved) { ctx.camera.position.copy(state.camSaved.pos); ctx.camera.quaternion.copy(state.camSaved.quat); ctx.camera.fov = state.camSaved.fov; ctx.camera.updateProjectionMatrix(); }
    state.camPrev = null; state.camSaved = null;
    toast('MODO CÂMERA', 'DESLIGADO');
  }
  ctx.refreshDevToggles();
}
function toggleCamMode() { setCamMode(!state.camMode); }

function applyCamMode() {
  const c = state.cam, now = performance.now(), dt = c.last ? Math.min(0.05, (now - c.last) / 1000) : 0;
  c.last = now;
  const k = (...n) => (n.some((x) => ctx.camKeys[x]) ? 1 : 0), lim = (v) => clamp(v, -1, 1);
  if (!c.q) { c.q = ctx.camera.quaternion.clone().multiply(new T.Quaternion(0, 1, 0, 0)); c.vel = 0; c.w = new T.Vector3(); }   // +Z = frente, como na nave
  const pitch = ctx.invY * lim(k('ArrowUp') - k('ArrowDown') + ctx.look.y + ctx.tilt.y + ctx.pad.ry);
  const yaw = lim(k('KeyA', 'KeyQ') - k('KeyD', 'KeyE') + ctx.pad.yl - ctx.pad.yr + ctx.pad.left - ctx.pad.right - ctx.input.ax - ctx.pad.ax) - ctx.tilt.x * 2;
  const roll = lim(k('ArrowRight') - k('ArrowLeft') + ctx.look.x + ctx.pad.rx);
  const gas = lim(k('KeyW') - k('KeyS') + ctx.input.ay + (ctx.input.lever || 0) + ctx.pad.ay + ctx.pad.up - ctx.pad.down);
  c.w.lerp(new T.Vector3(pitch * 1.4, yaw * 1.4, roll * 2.8), 1 - Math.exp(-8 * dt));
  c.q.multiply(new T.Quaternion().setFromEuler(new T.Euler(c.w.x * dt, c.w.y * dt, c.w.z * dt))).normalize();
  if (gas > 0) c.vel = Math.min(14, c.vel + 10 * gas * dt);        // acelera
  else if (gas < 0) c.vel = Math.max(0, c.vel + 20 * gas * dt);    // só freia, sem ré
  c.pos.addScaledVector(new T.Vector3(0, 0, 1).applyQuaternion(c.q), c.vel * dt);
  ctx.camera.position.copy(c.pos);
  ctx.camera.quaternion.copy(c.q).multiply(new T.Quaternion(0, 1, 0, 0));
}
// inverter cima/baixo: a escolha do jogador fica salva no aparelho

function spawnInitialField() {
  const mix = ['big', 'med', 'small'];
  LEVEL_SHELLS.forEach((k, i) => { for (let n = 0; n < ctx.boundQuota(i); n++) ctx.spawnBound(i, state.time - 2, true); });
  for (let i = 0; i < 18; i++) {
    if (i < 6) ctx.spawnAsteroid(false, { tier: mix[i % 3], dir: ctx.dirAheadShip(0.34, 0.9), born: state.time - 2 });
    else {
      const q = Math.random();
      ctx.spawnAsteroid(i % 2 === 0, { tier: q < 0.22 ? 'big' : q < 0.55 ? 'med' : 'small', born: state.time - 2 });
    }
  }
  if (ctx.populateDiffShellDust) ctx.populateDiffShellDust();
}

function resetGame() {
  // vindo da tela inicial: aproveita o campo (e a poeira) que já está lá, sem gerar tudo de novo
  const reuse = state.mode === 'menu' && ctx.asteroids.length > 0;
  if (reuse) ctx.asteroids.forEach((x) => { x.born = Math.min(x.born, state.time - 2); x.diffSide = 0; x.diffCrossed = false; x.diffFx = 0; x.diffSizeMul = 1; });
  if (!reuse) ctx.clearAsteroids();
  if (!reuse) ctx.clearDust();
  ctx.clearBoss();
  ctx.bullets.forEach((b) => { b.alive = false; b.mesh.visible = false; });
  ctx.clearParticles();
  state.score = 0; state.level = 0; state.hull = 100; state.combo = 0; state.comboT = 0; state.kills = 0;
  state.R = R_FIXO; state.Rtarget = R_FIXO; state.speedMul = 1; state.slow = 1;
  state.diffShell = DIFF_SHELL_CFG.startShell;
  state.victoryT = 0; state.finalScale = false;
  ctx.bombFila = []; ctx.bombSom = -9; state.run = 0; state.invuln = 1.6; state.coast = false; state.shieldHit = false; state.shieldPulse = 0; ctx.clearPuffs(); state.flash = 0; state.hurt = 0; state.shake = 0; state.hitstop = 0; state.motionBlur = 0; _shakeKick.set(0, 0, 0); state.spawnT = 0; state.fireCD = 0; state.bombCD = 0; state.missileCD = 0;
  state.nitro = 1; state.nitroOn = false; state.nitroArmed = false; state.nitroLock = false;
  state.nitroHeat = 0; state.nitroHeatHold = 0;
  state.heat = 0; state.heatHold = 0; state.overheat = false; ctx.input.burst = false; ctx.input.lever = 0; { const kn = document.getElementById('leverKnob'); if (kn) kn.style.top = '90%'; }
  ctx.missiles.forEach((m) => { m.alive = false; m.target = null; m.obj.visible = false; });
  updateSpawnBasis();
  syncArenaTeamPalettes();
  if (ctx.remoteShip) ctx.remoteShip.visible = false;
  shipState.dir.copy(_spawnD); shipState.head.copy(_spawnH); shipState.face.copy(_spawnH); shipState.vel = SPD_CRUISE * speedF(state.R); shipState.alt = START_SHELL; shipState.pitch = 0; bossState.alt = 1;
  syncFree();
  shipState.diffSide = 0; shipState.diffCrossed = false; shipState.diffFx = 0;
  bossState.diffSide = 0; bossState.diffCrossed = false; bossState.diffFx = 0;
  shipState.aimT = 0; shipState.bank = 0; shipState.fall = 0; shipState.alive = true;
  introPath(0, ctx.ship.position);
  ctx.ship.visible = true;
  ctx.shipPxEl.style.display = 'none';
  ctx.ship.scale.setScalar(SHIP_SCALE * view.obj * wscale());
  ctx.bossShip.scale.setScalar(SHIP_SCALE * view.obj * wscale());
  const Rs0 = shellR();
  state.camPsi = camPsiFor(0.185 / 0.52);
  camPose(state.camPsi, Rs0, shipState.dir, shipState.head, ctx.camera.fov, camPos, camTarget, _cUp);
  ui.combo.classList.remove('on');
  if (!reuse && !state.noAst) spawnInitialField();
  if (!reuse) for (let i = 0; i < 44; i++) { ctx.spawnDust(); if (ctx.dust.length) ctx.dust[ctx.dust.length - 1].born = state.time - 1; }
  if (ctx.populateDiffShellDust) ctx.populateDiffShellDust();
  syncCamViewButtons();
  lastHud = { score: -1, hull: -1, level: '', time: '', boss: '', vel: -1, bomb: '', bombBar: -1, missile: '', nitro: '', nitroOn: false, nitroWarm: false, heat: -1, overheat: false, dev: '' };
}

function startGame() {
  stopTutorialGuide();
  state.tutorial = false;
  Sound.init();
  Sound.setDrone(1);
  resetGame();                       // os asteroides já nascem aqui, antes da partida começar
  setMode('intro');
  state.introT = 0;
  state.introTh = 1.45;
  state.fade = 0.0;                  // sem fade: o campo e a chegada da nave já aparecem
}

// fim da largada: a nave encosta na casca no ponto/rumo iniciais (0° para P1/Solo, 180° para P2) e o jogador assume o controle
function endIntro() {
  updateSpawnBasis();
  shipState.dir.copy(_spawnD); shipState.head.copy(_spawnH); shipState.face.copy(_spawnH);
  shipState.bank = 0; shipState.vel = 0;   // a partida começa parada, de frente para o buraco negro
  shipState.alt = START_SHELL; syncFree();
  // entrega a nave com o bico apontado para o centro do buraco negro
  const s = shipState;
  s.q.premultiply(_fq.setFromUnitVectors(_spawnH, _fn.copy(s.dir).negate())).normalize();
  s.camQ.copy(s.q);
  s.fwd.copy(s.dir).negate(); s.up.copy(s.head);
  s.velocity.copy(s.fwd).multiplyScalar(s.vel * shellR());
  ctx.ship.position.copy(s.pos);
  ctx.ship.quaternion.copy(s.q);
  setMode('playing');
}

// animação de vitória: a nave mergulha em espiral até o centro do buraco negro e encolhe até virar
// um ponto, enquanto o buraco negro cresce até o tamanho máximo; só então vem o quadro de VITÓRIA
const VICTORY_DIVE = 6.0;                       // duração do mergulho (s)
function startVictoryDive() {
  setMode('victory');
  state.victoryT = 0;
  state.victoryR0 = state.R;
  state.finalScale = true;
  state.shake = Math.max(state.shake, 0.8);
  Sound.setDrone(0.5);
}

function gameOver(kind) {                       // 'dead' (padrão) | 'win' | 'time' | 'mp_win' | 'mp_lose'
  stopTutorialGuide();
  const mpWin = kind === 'mp_win', mpLose = kind === 'mp_lose';
  const isMpRoom = !!(mpMgr && (mpMgr.isInMatch() || mpMgr.isInRoom()));
  const isMpEnd = mpWin || mpLose;
  const win = kind === 'win' || mpWin, timeout = kind === 'time';
  shipState.alive = false;
  if (mpMgr && mpMgr.isInMatch()) {
    if (!mpWin) mpMgr.sendEvent('gameover', kind || 'dead');
    mpMgr.markMatchEnded();
  }
  if (state.score > state.best) {
    state.best = state.score;
    try { localStorage.setItem('horizonte_best', String(state.best)); } catch (e) {}
  }
  if (authMgr && !state.tutorial) {
    authMgr.recordMatchResult({ score: state.score, timeSec: state.run, isTutorial: false });
  }
  ui.finalScore.textContent = fmtScore(state.score);
  ui.finalMass.textContent = Math.round(clamp(state.score / MAX_SCORE, 0, 1) * 100) + '%';
  ui.finalBest.textContent = fmtScore(state.best);
  ui.bestMenu.textContent = fmtScore(state.best);
  ui.over.classList.toggle('over-win', win);
  if (mpWin) {
    const peerName = (mpMgr && mpMgr.getPeer().name) || 'ADVERSÁRIO';
    ui.overBadge.textContent = 'ADVERSÁRIO DESTRUÍDO';
    ui.overTitle.textContent = 'VITÓRIA';
    ui.overText.innerHTML = 'Você derrotou <b>' + peerName + '</b> na arena em <b>' + fmtTime(state.run) + '</b>, com <b>' + Math.round(Math.max(0, state.hull)) + '% de casco</b> restante.';
  } else if (mpLose) {
    const peer = mpMgr ? mpMgr.getPeer() : null;
    const peerHp = peer ? Math.round(clamp(peer.hull, 0, 100)) : 0;
    ui.overBadge.textContent = 'NAVE DESTRUÍDA';
    ui.overTitle.textContent = 'DERROTA';
    ui.overText.innerHTML = 'Sua nave foi destruída na arena após <b>' + fmtTime(state.run) + '</b>. Adversário ficou com <b>' + peerHp + '% de casco</b>.';
  } else if (win) {
    ui.overBadge.textContent = 'INIMIGO DESTRUÍDO';
    ui.overTitle.textContent = 'VITÓRIA';
    ui.overText.innerHTML = 'Você destruiu a <b>nave inimiga</b> no nível 5 em <b>' + fmtTime(state.run) + '</b>, com <b>' + Math.round(clamp(state.score / MAX_SCORE, 0, 1) * 100) + '% de aproximação</b> e <b>' + state.kills + '</b> alvos destruídos.';
  } else if (timeout) {
    ui.overBadge.textContent = 'TEMPO ESGOTADO';
    ui.overTitle.textContent = 'MISSÃO ENCERRADA';
    ui.overText.innerHTML = 'Os <b>60 minutos</b> acabaram com <b>' + Math.round(clamp(state.score / MAX_SCORE, 0, 1) * 100) + '% de aproximação</b> e <b>' + state.kills + '</b> asteroides destruídos.';
  } else {
    ui.overBadge.textContent = 'SINAL PERDIDO';
    ui.overTitle.textContent = 'NAVE DESTRUÍDA';
    ui.overText.innerHTML = state.score > 0
      ? 'Você chegou a <b>' + Math.round(clamp(state.score / MAX_SCORE, 0, 1) * 100) + '% de aproximação</b> e destruiu <b>' + state.kills + '</b> asteroides antes de ser puxado para o horizonte de eventos.'
      : 'A nave foi puxada para o horizonte de eventos antes de destruir o primeiro asteroide.';
  }
  const againEl = $('againBtn');
  if (againEl) {
    againEl.disabled = false;
    againEl.textContent = (isMpEnd || isMpRoom) ? 'Revanche' : 'Jogar de novo';
  }
  if (ui.overMenuBtn) ui.overMenuBtn.classList.toggle('hidden', !(isMpEnd || isMpRoom));
  if (ui.overMpStatus) {
    const showSt = isMpEnd || isMpRoom;
    ui.overMpStatus.classList.toggle('hidden', !showSt);
    ui.overMpStatus.textContent = showSt ? 'Pronto para revanche na mesma sala' : '';
  }
  setMode('over');
  ui.over.classList.add('pending');            // o quadro espera a tela escurecer
  scene3.kind = kind || 'dead';
  const seq = ++scene3.seq;
  const show = (ms) => {
    if (state.mode !== 'over' || seq !== scene3.seq) return;
    fadeToBlack(ms, () => {
      ui.over.classList.remove('pending');
      curtainTo(0, 800);
    });
  };
  scene3.finish = null;
  if (isMpEnd) setTimeout(() => show(450), mpWin ? 0 : 900);
  else if (scene3.kind === 'dead') scene3.finish = () => show(1400);
  else setTimeout(() => show(520), win ? 0 : 2000);
  Sound.setDrone(0.0);
  if (win) Sound.level(); else Sound.over();
  state.shake = win ? 0.6 : 1.2;
}

function levelUp(nl) {
  state.level = nl;
  // velocidade orbital: ×1,5 já no nível 1 e ×5 no nível 4; no nível 5 mantém ×5 e surge o chefe
  const nlv = Math.min(nl, LEVELS);
  state.speedMul = nlv <= 1 ? 1.5 : nlv >= 4 ? 5 : 1.5 + (nlv - 1) * (3.5 / 3);
  const before = state.hull;
  state.hull = Math.min(100, state.hull + 22);
  state.flash = 1;
  state.shake = Math.max(state.shake, 0.5);
  if (nl >= 5) {
    ctx.spawnBoss();
    toast('NÍVEL 5 — CHEFE', 'NAVE INIMIGA DETECTADA · DERROTE-A PARA VENCER');
  } else {
    toast('NÍVEL ' + nl, 'ASTEROIDES MAIS RÁPIDOS' + (state.hull > before ? ' · CASCO +' + Math.round(state.hull - before) : ''));
  }
  Sound.level();
  for (let i = 0; i < 3; i++) ctx.spawnAsteroid(false);   // sempre de trás do buraco negro
}

// a régua da dificuldade: o que estiver mais adiantado, a pontuação ou o relógio
function difficultyProgress() {
  return clamp(Math.max(state.score / MAX_SCORE, state.run / MATCH_TIME), 0, 1);
}
function refreshLevel() {
  const nl = Math.min(LEVELS, Math.floor(difficultyProgress() * LEVELS));
  if (nl > state.level && state.mode === 'playing') levelUp(nl);
}
function addScore(n) {
  if (state.score >= MAX_SCORE) return;                 // 999999 é o máximo: não sobe mais
  state.score = Math.min(MAX_SCORE, state.score + n);
  refreshLevel();
  // a vitória passa a ser derrotar o chefe do nível 5 (bater 100% não encerra mais a partida)
}

/* ---------- mira (alvo do míssil) e disparo ---------- */
function findTarget() {
  let best = null, bestScore = 1e9;
  // Arena PvP: prioriza a nave adversária se estiver visível e sem oclusão
  if (syncRemoteTarget()) {
    _v3b.copy(ctx.remoteShip.position).project(ctx.camera);
    if (Math.abs(_v3b.x) <= 0.98 && Math.abs(_v3b.y) <= 0.96 && _v3b.z <= 1) {
      let occluded = false;
      _v3c.copy(ctx.remoteShip.position).sub(ctx.camera.position);
      const ll = _v3c.lengthSq();
      const tcl = -ctx.camera.position.dot(_v3c) / Math.max(ll, 1e-6);
      if (tcl > 0 && tcl < 1) {
        _v3b.copy(ctx.camera.position).addScaledVector(_v3c, tcl);
        if (_v3b.length() < state.R * view.ns * 1.04) occluded = true;
      }
      if (!occluded) return { a: remoteTarget };
    }
  }
  // considera a nave inimiga (chefe do nível 5) como alvo prioritário se estiver visível e sem oclusão
  if (bossState.active) {
    const angB = Math.acos(clamp(bossState.dir.dot(shipState.dir), -1, 1));
    if (angB <= 2.4) {
      _v3b.copy(ctx.bossShip.position).project(ctx.camera);
      if (Math.abs(_v3b.x) <= 0.98 && Math.abs(_v3b.y) <= 0.96 && _v3b.z <= 1) {
        let occluded = false;
        _v3c.copy(ctx.bossShip.position).sub(ctx.camera.position);
        const ll = _v3c.lengthSq();
        const tcl = -ctx.camera.position.dot(_v3c) / Math.max(ll, 1e-6);
        if (tcl > 0 && tcl < 1) {
          _v3b.copy(ctx.camera.position).addScaledVector(_v3c, tcl);
          if (_v3b.length() < state.R * view.ns * 1.04) occluded = true;
        }
        if (!occluded) return { a: bossState };
      }
    }
  }
  for (let i = 0; i < ctx.asteroids.length; i++) {
    const a = ctx.asteroids[i];
    if (a.grow < 0.4) continue;
    const ang = Math.acos(clamp(a.dir.dot(shipState.dir), -1, 1));
    if (ang > 2.2) continue;
    _v3b.copy(a.mesh.position).project(ctx.camera);
    if (Math.abs(_v3b.x) > 0.98 || Math.abs(_v3b.y) > 0.96 || _v3b.z > 1) continue;
    // escondido atrás do buraco negro?
    _v3c.copy(a.mesh.position).sub(ctx.camera.position);
    const ll = _v3c.lengthSq();
    const tcl = -ctx.camera.position.dot(_v3c) / Math.max(ll, 1e-6);
    if (tcl > 0 && tcl < 1) {
      _v3b.copy(ctx.camera.position).addScaledVector(_v3c, tcl);
      if (_v3b.length() < state.R * view.ns * 1.04) continue;
    }
    const to = _v3c.copy(a.mesh.position).sub(ctx.ship.position);
    const score = to.angleTo(shipState.fwd) + to.length() * 0.03;            // o mais alinhado com o bico, em 3D
    if (score < bestScore) { bestScore = score; best = a; }
  }
  return best ? { a: best } : null;
}

/* ---------- mira e simbologia HUD (v15: Lead PIP, FPM e telemetria compacta) ---------- */
let aimCv = document.getElementById('hudSym');
if (!aimCv) {
  aimCv = document.createElement('canvas');
  aimCv.id = 'hudSym';
  aimCv.setAttribute('aria-hidden', 'true');
  document.body.appendChild(aimCv);
}
const aimG = aimCv.getContext('2d');
let hudW = 0, hudH = 0, hudDpr = 1;
const _safe = { top: 0, right: 0, bottom: 0, left: 0 };
function refreshSafeInsets() {
  try {
    const cs = getComputedStyle(document.documentElement);
    _safe.top = parseFloat(cs.getPropertyValue('--sat')) || 0;
    _safe.right = parseFloat(cs.getPropertyValue('--sar')) || 0;
    _safe.bottom = parseFloat(cs.getPropertyValue('--sab')) || 0;
    _safe.left = parseFloat(cs.getPropertyValue('--sal')) || 0;
  } catch (e) {
    _safe.top = _safe.right = _safe.bottom = _safe.left = 0;
  }
}
refreshSafeInsets();
window.addEventListener('resize', refreshSafeInsets, { passive: true });
window.addEventListener('orientationchange', refreshSafeInsets, { passive: true });

// Vetores, pontos 2D, traços e caches pré-alocados (zero alocações por frame)
const _hudP = new T.Vector3(), _hudCamP = new T.Vector3(), _hudLead = new T.Vector3();
const _hudVel = new T.Vector3(), _hudRelPos = new T.Vector3(), _hudRelVel = new T.Vector3();
const _hudTmp = new T.Vector3(), _hudFpmWorld = new T.Vector3();
const _arrP = new T.Vector3(), _arrV = new T.Vector3(), _arrN = new T.Vector3();
let _enemyArrowEl = null, _holeArrowEl = null;

const _ptTgt = { x: 0, y: 0, ok: false, inView: false };
const _ptPip = { x: 0, y: 0, ok: false, inView: false };
const _ptGun = { x: 0, y: 0, ok: false, inView: false };
const _ptFpm = { x: 0, y: 0, ok: false, inView: false };
const _ptShip = { x: 0, y: 0, ok: false, inView: false };
const _dashPip = [4, 4], _dashSensor = [2, 7], _dashLeadGuide = [5, 4], _dashEmpty = [];
const _leadRes = { dist: 0, rangeRate: 0, tLead: 0, leadDist: 0, inRange: false, valid: false };
let _lastDistInt = -1, _lastRateInt = 999999, _distStr = '', _rateStr = '';
let aimObj = null, aimSpin = 0, aimDrawn = false;

const _hudSymState = {
  viewport: { w: 0, h: 0, dpr: 1 },
  safeInsets: _safe,
  fpm: { visible: false, x: 0, y: 0, speed: 0 },
  target: {
    active: false, locked: false, isBoss: false, x: 0, y: 0,
    distUnits: 0, distMeters: 0, rangeRateUnits: 0, rangeRateMeters: 0,
    distText: '', rateText: '', labelX: 0, labelY: 0,
  },
  pip: { visible: false, x: 0, y: 0, tLead: 0, inRange: false, onTarget: false },
  gun: { x: 0, y: 0 },
  chevrons: {
    blackHole: { visible: false, x: 0, y: 0, angle: 0, dist: 0, stroke: 0 },
    asteroids: [
      { visible: false, x: 0, y: 0, angle: 0, dist: 0, stroke: 0 },
      { visible: false, x: 0, y: 0, angle: 0, dist: 0, stroke: 0 },
      { visible: false, x: 0, y: 0, angle: 0, dist: 0, stroke: 0 },
    ],
  },
};

// Buffers pré-alocados para os 3 asteroides mais próximos fora da tela (zero alocações por frame)
const _offAst3 = [null, null, null];
const _offAst3D = [Infinity, Infinity, Infinity];
const _offCamP = new T.Vector3(), _offNdc = new T.Vector3();
const _orbF = new T.Vector3(), _orbR = new T.Vector3(), _orbU = new T.Vector3(), _orbOff = new T.Vector3(), _orbPiv = new T.Vector3();
// Inércia e recuo da câmera em primeira pessoa (cabine / bico)
let _fpSwayX = 0, _fpSwayY = 0, _fpRoll = 0, _fpRecoilZ = 0, _fpPrevVel = 0;

function updateOffscreenNear3(W, H) {
  _offAst3[0] = null; _offAst3[1] = null; _offAst3[2] = null;
  _offAst3D[0] = Infinity; _offAst3D[1] = Infinity; _offAst3D[2] = Infinity;
  if (!ctx.camera || !ctx.ship) return;
  ctx.camera.updateMatrixWorld();
  const inv = ctx.camera.matrixWorldInverse;
  const list = ctx.asteroids;
  const sx = ctx.ship.position.x, sy = ctx.ship.position.y, sz = ctx.ship.position.z;
  for (let i = 0; i < list.length; i++) {
    const a = list[i];
    if (!a || a.grow < 0.4 || a.hp <= 0) continue;
    const p = a.mesh.position;
    _offCamP.copy(p).applyMatrix4(inv);
    _offNdc.copy(p).project(ctx.camera);
    const inView = (_offCamP.z < -0.05) && Math.abs(_offNdc.x) <= 0.94 && Math.abs(_offNdc.y) <= 0.90;
    if (inView) continue;
    const dx = p.x - sx, dy = p.y - sy, dz = p.z - sz;
    const d2 = dx * dx + dy * dy + dz * dz;
    if (d2 >= _offAst3D[2]) continue;
    if (d2 < _offAst3D[0]) {
      _offAst3[2] = _offAst3[1]; _offAst3D[2] = _offAst3D[1];
      _offAst3[1] = _offAst3[0]; _offAst3D[1] = _offAst3D[0];
      _offAst3[0] = a; _offAst3D[0] = d2;
    } else if (d2 < _offAst3D[1]) {
      _offAst3[2] = _offAst3[1]; _offAst3D[2] = _offAst3D[1];
      _offAst3[1] = a; _offAst3D[1] = d2;
    } else {
      _offAst3[2] = a; _offAst3D[2] = d2;
    }
  }
}

// Desenha um chevron "V" aberto (apenas 2 arestas, sem base) apontando na direção (ang)
function drawChevronV(g, x, y, ang, size, lineW, color, glow) {
  const ca = Math.cos(ang), sa = Math.sin(ang);
  const wing = size * 0.62;
  const tipX = x + ca * (size * 0.52);
  const tipY = y + sa * (size * 0.52);
  const backX = x - ca * (size * 0.44);
  const backY = y - sa * (size * 0.44);
  const px = -sa * wing, py = ca * wing;
  g.save();
  g.strokeStyle = color;
  g.lineWidth = lineW;
  g.lineCap = 'round';
  g.lineJoin = 'round';
  if (glow) { g.shadowColor = color; g.shadowBlur = glow; }
  g.beginPath();
  g.moveTo(backX + px, backY + py);
  g.lineTo(tipX, tipY);
  g.lineTo(backX - px, backY - py);
  g.stroke();
  g.restore();
}

function getTargetVelocity(t, out) {
  if (!t) return out.set(0, 0, 0);
  if (t.isRemote) return out.set(0, 0, 0);
  if (t.isBoss) {
    const sp = Math.abs(bossState.vel || 0) * (bossState.alt || 1) * shellR() * slowF(ctx.bossShip.position);
    return out.copy(bossState.head).multiplyScalar(sp);
  }
  return ctx.getAsteroidVel ? ctx.getAsteroidVel(t, out) : out.set(0, 0, 0);
}

// Solver quadrático exato de interceptação relativa: |r + v_rel * t|^2 = (v_b * t)^2
function solveLeadIntercept(shipPos, shipVel, tgtPos, tgtVel, boltSpeed, maxReach, outLead) {
  _hudRelPos.copy(tgtPos).sub(shipPos);
  const dist = _hudRelPos.length();
  _hudRelVel.copy(tgtVel).sub(shipVel);
  const rangeRate = dist > 1e-4 ? (_hudRelPos.dot(_hudRelVel) / dist) : 0;
  const vb = Math.max(0.5, boltSpeed);
  const a = _hudRelVel.lengthSq() - vb * vb;
  const b = _hudRelPos.dot(_hudRelVel);
  const c = dist * dist;
  let t = dist / vb;
  let valid = true;
  if (Math.abs(a) < 1e-5) {
    if (b < -1e-5) t = -c / (2 * b);
    else valid = false;
  } else {
    const disc = b * b - a * c;
    if (disc >= 0) {
      const sq = Math.sqrt(disc);
      const t1 = (-b - sq) / a;
      const t2 = (-b + sq) / a;
      if (t1 > 0 && t2 > 0) t = Math.min(t1, t2);
      else if (t1 > 0) t = t1;
      else if (t2 > 0) t = t2;
      else valid = false;
    } else {
      valid = false;
    }
  }
  t = Number.isFinite(t) ? clamp(t, 0, HUD_CFG.pipMaxLeadTime) : 0;
  outLead.copy(tgtPos).addScaledVector(_hudRelVel, t);
  const leadDist = outLead.distanceTo(shipPos);
  _leadRes.dist = Number.isFinite(dist) ? dist : 0;
  _leadRes.rangeRate = Number.isFinite(rangeRate) ? rangeRate : 0;
  _leadRes.tLead = t;
  _leadRes.leadDist = Number.isFinite(leadDist) ? leadDist : 0;
  _leadRes.valid = valid;
  _leadRes.inRange = valid && _leadRes.leadDist <= maxReach;
  return _leadRes;
}

// Projeção 3D→2D blindada contra pontos atrás da câmera e valores não finitos (zero NaN)
function project3DTo2D(worldPos, out, W, H) {
  if (!worldPos || !Number.isFinite(worldPos.x) || !Number.isFinite(worldPos.y) || !Number.isFinite(worldPos.z)) {
    out.ok = false; out.inView = false; return out;
  }
  _hudCamP.copy(worldPos).applyMatrix4(ctx.camera.matrixWorldInverse);
  if (!Number.isFinite(_hudCamP.z) || _hudCamP.z >= -0.05) {
    out.ok = false; out.inView = false; return out;
  }
  _hudP.copy(worldPos).project(ctx.camera);
  if (!Number.isFinite(_hudP.x) || !Number.isFinite(_hudP.y) || !Number.isFinite(_hudP.z) || _hudP.z > 1 || _hudP.z < -1) {
    out.ok = false; out.inView = false; return out;
  }
  out.x = (_hudP.x + 1) * 0.5 * W;
  out.y = (1 - _hudP.y) * 0.5 * H;
  out.ok = Number.isFinite(out.x) && Number.isFinite(out.y);
  out.inView = out.ok && out.x >= -36 && out.x <= W + 36 && out.y >= -36 && out.y <= H + 36;
  return out;
}

function drawAim(dt, playing) {
  if (!aimG) return;
  const W = window.innerWidth || ctx.FRAME_W || 414;
  const H = window.innerHeight || ctx.FRAME_H || 896;
  const dpr = Math.min(HUD_CFG.maxDpr, window.devicePixelRatio || 1);
  if (W !== hudW || H !== hudH || dpr !== hudDpr) {
    hudW = W; hudH = H; hudDpr = dpr;
    aimCv.width = Math.round(W * dpr);
    aimCv.height = Math.round(H * dpr);
  }
  _hudSymState.viewport.w = W;
  _hudSymState.viewport.h = H;
  _hudSymState.viewport.dpr = dpr;

  const g = aimG;
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  if (aimDrawn) { g.clearRect(0, 0, W, H); aimDrawn = false; }

  if (!playing) {
    aimObj = null;
    _hudSymState.fpm.visible = false;
    _hudSymState.target.active = false;
    _hudSymState.pip.visible = false;
    return;
  }

  ctx.camera.updateMatrixWorld();
  const isTouch = document.body.classList.contains('touch');
  const isLow = document.body.classList.contains('baixo') || H < 500;
  const padTop = _safe.top + (isLow ? 48 : 60);
  const padBot = _safe.bottom + (isTouch ? (isLow ? 96 : 168) : 28);
  const padL = _safe.left + 16;
  const padR = _safe.right + 16;
  const u = clamp(Math.min(W, H) / 400, 0.85, 1.35);

  const Rs = shellR(), s = shipState, reach = BULLET_REACH * Rs;
  const boltSpd = Math.max(0.5, ctx.boltW() * Rs);

  // Prioridade: alvo travado (lockT) -> alvo mais alinhado/chefe à frente (findTarget)
  let activeTarget = null;
  let isLocked = false;
  if (s.lockT && tgtAlive(s.lockT)) {
    activeTarget = s.lockT;
    isLocked = true;
  } else {
    const tg = findTarget();
    const cand = tg && tg.a;
    if (cand) {
      const cObj = tgtObj(cand);
      if (cand.isBoss || cand.isRemote || (cObj && cObj.position.distanceTo(ctx.ship.position) <= ctx.aimRange() * 1.45)) {
        activeTarget = cand;
      }
    }
  }
  aimObj = activeTarget || null;

  _ptTgt.ok = false; _ptTgt.inView = false;
  _ptPip.ok = false; _ptPip.inView = false;
  let lr = null;
  if (activeTarget) {
    const tgtPos = tgtObj(activeTarget).position;
    getTargetVelocity(activeTarget, _hudVel);
    lr = solveLeadIntercept(ctx.ship.position, s.velocity, tgtPos, _hudVel, boltSpd, reach, _hudLead);
    project3DTo2D(tgtPos, _ptTgt, W, H);
    project3DTo2D(_hudLead, _ptPip, W, H);
    if (_ptPip.ok && !_ptPip.inView && _ptTgt.ok && _ptTgt.inView) {
      _ptPip.x = clamp(_ptPip.x, padL + 14 * u, W - padR - 14 * u);
      _ptPip.y = clamp(_ptPip.y, padTop + 14 * u, H - padBot - 14 * u);
      _ptPip.inView = true;
    }
    _hudSymState.pip.tLead = lr.tLead;
    _hudSymState.pip.inRange = lr.inRange;
  } else {
    _hudSymState.pip.tLead = 0;
    _hudSymState.pip.inRange = false;
  }

  // Mira central fixa do nariz da nave (sempre mantida dentro da área útil)
  const distGun = activeTarget ? clamp(lr.leadDist, 2.0, reach) : reach * 0.35;
  _hudTmp.copy(ctx.ship.position).addScaledVector(s.fwd, distGun);
  project3DTo2D(_hudTmp, _ptGun, W, H);
  if (!_ptGun.ok) {
    for (let k = 0.6; !_ptGun.ok && k > 0.05; k *= 0.5) {
      _hudTmp.copy(ctx.ship.position).addScaledVector(s.fwd, distGun * k);
      project3DTo2D(_hudTmp, _ptGun, W, H);
    }
  }
  if (!_ptGun.ok) { _ptGun.x = W * 0.5; _ptGun.y = H * 0.5; _ptGun.ok = true; _ptGun.inView = true; }
  _ptGun.x = clamp(_ptGun.x, padL + 22 * u, W - padR - 22 * u);
  _ptGun.y = clamp(_ptGun.y, padTop + 22 * u, H - padBot - 22 * u);
  _hudSymState.gun.x = _ptGun.x;
  _hudSymState.gun.y = _ptGun.y;

  const onTarget = !!(
    activeTarget && _ptPip.ok && _ptPip.inView && lr.inRange &&
    Math.hypot(_ptGun.x - _ptPip.x, _ptGun.y - _ptPip.y) <= HUD_CFG.pipAlignPx * u
  );
  aimSpin += dt * (onTarget ? 4.0 : 1.0);
  aimDrawn = true;

  // ---------- 1) Vetor de Trajetória / Velocidade (FPM / Velocity Vector) ----------
  const speedLin = s.velocity.length();
  _hudSymState.fpm.visible = false;
  _hudSymState.fpm.speed = Number.isFinite(speedLin) ? speedLin : 0;
  if (Number.isFinite(speedLin) && speedLin >= HUD_CFG.fpmMinSpeed) {
    _hudFpmWorld.copy(ctx.ship.position).addScaledVector(s.velocity, HUD_CFG.fpmProjDist / speedLin);
    project3DTo2D(_hudFpmWorld, _ptFpm, W, H);
    if (
      _ptFpm.ok && _ptFpm.inView &&
      _ptFpm.x >= padL && _ptFpm.x <= W - padR &&
      _ptFpm.y >= padTop && _ptFpm.y <= H - padBot
    ) {
      const sepFpm = Math.hypot(_ptFpm.x - _ptGun.x, _ptFpm.y - _ptGun.y);
      g.save();
      if (sepFpm > 16 * u) {
        g.strokeStyle = 'rgba(90, 225, 255, 0.22)';
        g.lineWidth = 1.0 * u;
        g.beginPath();
        g.moveTo(_ptGun.x, _ptGun.y);
        g.lineTo(_ptFpm.x, _ptFpm.y);
        g.stroke();
      }
      const fr = 7.2 * u;
      g.strokeStyle = 'rgba(110, 240, 255, 0.86)';
      g.lineWidth = 1.6 * u;
      g.beginPath();
      g.arc(_ptFpm.x, _ptFpm.y, fr, 0, Math.PI * 2);
      g.stroke();
      // Três hastes curtas minimalistas (esquerda, direita e superior) estilo HUD de caça
      g.beginPath();
      g.moveTo(_ptFpm.x - fr, _ptFpm.y);
      g.lineTo(_ptFpm.x - fr - 6.8 * u, _ptFpm.y);
      g.moveTo(_ptFpm.x + fr, _ptFpm.y);
      g.lineTo(_ptFpm.x + fr + 6.8 * u, _ptFpm.y);
      g.moveTo(_ptFpm.x, _ptFpm.y - fr);
      g.lineTo(_ptFpm.x, _ptFpm.y - fr - 5.2 * u);
      g.stroke();
      g.restore();

      _hudSymState.fpm.visible = true;
      _hudSymState.fpm.x = _ptFpm.x;
      _hudSymState.fpm.y = _ptFpm.y;
    }
  }

  // ---------- 2) Alvo, linha tracejada e Lead PIP preditivo ----------
  _hudSymState.target.active = false;
  _hudSymState.pip.visible = false;
  if (activeTarget) {
    const rTgt = (isLocked ? 21 : 19) * u;
    const pipCol = onTarget ? '#5dff8a' : (lr.inRange ? '#48d8ff' : '#8a93ad');
    const tgtCol = isLocked
      ? (activeTarget.isRemote
        ? (ctx.remoteShip && ctx.remoteShip.userData.team === 'blue' ? '#00f0ff' : '#ff4d5e')
        : (activeTarget.isBoss ? '#ff4d5e' : '#5dff8a'))
      : (lr.inRange ? '#ff5a6a' : '#8a93ad');

    // Sensores extras do piloto automático (sem duplicar círculo do PIP)
    if (isLocked && state.sensors !== false && _ptPip.ok && _ptPip.inView) {
      project3DTo2D(ctx.ship.position, _ptShip, W, H);
      if (_ptShip.ok) {
        const sCol = s.lockFiring ? '#ff4d5e' : '#ffd24a';
        g.save();
        g.strokeStyle = sCol;
        g.lineWidth = 1.3 * u;
        _dashSensor[0] = 2 * u; _dashSensor[1] = 7 * u;
        g.setLineDash(_dashSensor);
        g.lineDashOffset = -state.time * 30 * u;
        g.beginPath();
        g.moveTo(_ptShip.x, _ptShip.y);
        g.lineTo(_ptPip.x, _ptPip.y);
        g.stroke();
        g.setLineDash(_dashEmpty);
        if (s.lockFiring) {
          g.font = '700 ' + (9.5 * u).toFixed(1) + 'px ui-monospace,SFMono-Regular,Menlo,monospace';
          g.fillStyle = sCol;
          g.textAlign = 'center';
          g.fillText('FOGO', _ptPip.x, _ptPip.y - 14 * u);
        }
        g.restore();
      }
    }

    // Retículo do alvo (losango se travado + cantoneiras limpas sem alocar arrays)
    if (_ptTgt.ok && _ptTgt.inView) {
      g.save();
      g.strokeStyle = tgtCol;
      g.lineWidth = 1.8 * u;
      if (isLocked) {
        g.beginPath();
        g.moveTo(_ptTgt.x, _ptTgt.y - rTgt);
        g.lineTo(_ptTgt.x + rTgt, _ptTgt.y);
        g.lineTo(_ptTgt.x, _ptTgt.y + rTgt);
        g.lineTo(_ptTgt.x - rTgt, _ptTgt.y);
        g.closePath();
        g.stroke();
      }
      const br = isLocked ? rTgt * 1.18 : rTgt;
      const arm = br * 0.48;
      g.beginPath();
      // Canto sup-esq
      g.moveTo(_ptTgt.x - br, _ptTgt.y - arm); g.lineTo(_ptTgt.x - br, _ptTgt.y - br); g.lineTo(_ptTgt.x - arm, _ptTgt.y - br);
      // Canto sup-dir
      g.moveTo(_ptTgt.x + br, _ptTgt.y - arm); g.lineTo(_ptTgt.x + br, _ptTgt.y - br); g.lineTo(_ptTgt.x + arm, _ptTgt.y - br);
      // Canto inf-dir
      g.moveTo(_ptTgt.x + br, _ptTgt.y + arm); g.lineTo(_ptTgt.x + br, _ptTgt.y + br); g.lineTo(_ptTgt.x + arm, _ptTgt.y + br);
      // Canto inf-esq
      g.moveTo(_ptTgt.x - br, _ptTgt.y + arm); g.lineTo(_ptTgt.x - br, _ptTgt.y + br); g.lineTo(_ptTgt.x - arm, _ptTgt.y + br);
      g.stroke();
      g.restore();
    }

    // Linha tracejada ligando alvo → Lead PIP
    if (_ptTgt.ok && _ptTgt.inView && _ptPip.ok && _ptPip.inView) {
      const segLen = Math.hypot(_ptPip.x - _ptTgt.x, _ptPip.y - _ptTgt.y);
      if (segLen > 6 * u) {
        g.save();
        g.strokeStyle = onTarget ? 'rgba(93, 255, 138, 0.82)' : 'rgba(72, 216, 255, 0.55)';
        g.lineWidth = 1.2 * u;
        _dashLeadGuide[0] = 4 * u; _dashLeadGuide[1] = 4 * u;
        g.setLineDash(_dashLeadGuide);
        g.beginPath();
        g.moveTo(_ptTgt.x, _ptTgt.y);
        g.lineTo(_ptPip.x, _ptPip.y);
        g.stroke();
        g.setLineDash(_dashEmpty);
        g.restore();
      }
    }

    // Marcador Lead PIP (círculo tracejado + ponto central + destaque quando alinhado)
    if (_ptPip.ok && _ptPip.inView) {
      const pr = 8.5 * u;
      g.save();
      g.strokeStyle = pipCol;
      g.lineWidth = (onTarget ? 2.0 : 1.6) * u;
      _dashPip[0] = 4 * u; _dashPip[1] = 4 * u;
      g.setLineDash(_dashPip);
      g.beginPath();
      g.arc(_ptPip.x, _ptPip.y, pr, 0, Math.PI * 2);
      g.stroke();
      g.setLineDash(_dashEmpty);

      if (onTarget) {
        // Anel interno fino e 4 micro-ticks diagonais indicando solução de tiro pronta
        g.beginPath();
        g.arc(_ptPip.x, _ptPip.y, pr * 0.52, 0, Math.PI * 2);
        const tk0 = pr + 1.5 * u, tk1 = pr + 5.0 * u;
        g.moveTo(_ptPip.x + tk0 * 0.707, _ptPip.y + tk0 * 0.707); g.lineTo(_ptPip.x + tk1 * 0.707, _ptPip.y + tk1 * 0.707);
        g.moveTo(_ptPip.x - tk0 * 0.707, _ptPip.y + tk0 * 0.707); g.lineTo(_ptPip.x - tk1 * 0.707, _ptPip.y + tk1 * 0.707);
        g.moveTo(_ptPip.x + tk0 * 0.707, _ptPip.y - tk0 * 0.707); g.lineTo(_ptPip.x + tk1 * 0.707, _ptPip.y - tk1 * 0.707);
        g.moveTo(_ptPip.x - tk0 * 0.707, _ptPip.y - tk0 * 0.707); g.lineTo(_ptPip.x - tk1 * 0.707, _ptPip.y - tk1 * 0.707);
        g.stroke();
      }
      g.fillStyle = pipCol;
      g.beginPath();
      g.arc(_ptPip.x, _ptPip.y, 1.8 * u, 0, Math.PI * 2);
      g.fill();
      g.restore();

      _hudSymState.pip.visible = true;
      _hudSymState.pip.x = _ptPip.x;
      _hudSymState.pip.y = _ptPip.y;
      _hudSymState.pip.tLead = lr.tLead;
      _hudSymState.pip.inRange = lr.inRange;
      _hudSymState.pip.onTarget = onTarget;
    }

    // ---------- 3) Telemetria compacta do alvo (Distância e Range Rate) ----------
    if (_ptTgt.ok && _ptTgt.inView) {
      const distMeters = lr.dist * HUD_CFG.metersPerUnit;
      const distInt = Math.round(distMeters);
      const rateMeters = lr.rangeRate * HUD_CFG.metersPerUnit;
      const rateInt = Math.round(rateMeters);
      if (distInt !== _lastDistInt) {
        _lastDistInt = distInt;
        _distStr = distInt < 1000 ? (distInt + 'm') : ((distMeters / 1000).toFixed(1) + 'km');
      }
      if (rateInt !== _lastRateInt) {
        _lastRateInt = rateInt;
        _rateStr = rateInt > 0 ? ('+' + rateInt + ' m/s') : (rateInt + ' m/s');
      }

      const boxW = 64 * u;
      let tx = _ptTgt.x + rTgt + 8 * u;
      let alignLeft = true;
      if (tx + boxW > W - padR) {
        tx = _ptTgt.x - rTgt - 8 * u;
        alignLeft = false;
      }
      let ty = clamp(_ptTgt.y - 2 * u, padTop + 12 * u, H - padBot - 18 * u);
      const cxLabel = alignLeft ? tx + boxW * 0.5 : tx - boxW * 0.5;
      // Evita qualquer sobreposição sobre o centro da mira fixa do nariz
      if (Math.hypot(cxLabel - _ptGun.x, ty - _ptGun.y) < 34 * u) {
        const upY = _ptGun.y - 38 * u;
        const dnY = _ptGun.y + 38 * u;
        ty = upY >= padTop + 12 * u ? upY : Math.min(H - padBot - 18 * u, dnY);
      }

      const rateCol = (rateMeters < -75 && distMeters < 320)
        ? '#ff7d6b'
        : (rateMeters <= 0 ? '#6bf7b8' : '#9cc8e8');

      g.save();
      g.font = '700 ' + (10 * u).toFixed(1) + 'px ui-monospace,SFMono-Regular,Menlo,monospace';
      g.textAlign = alignLeft ? 'left' : 'right';
      g.textBaseline = 'middle';
      g.shadowColor = 'rgba(2, 6, 18, 0.88)';
      g.shadowBlur = 4;
      g.fillStyle = '#d8f6ff';
      g.fillText(_distStr, tx, ty - 5.5 * u);
      g.fillStyle = rateCol;
      g.fillText(_rateStr, tx, ty + 6.0 * u);
      g.restore();

      _hudSymState.target.active = true;
      _hudSymState.target.locked = isLocked;
      _hudSymState.target.isBoss = !!activeTarget.isBoss;
      _hudSymState.target.x = _ptTgt.x;
      _hudSymState.target.y = _ptTgt.y;
      _hudSymState.target.distUnits = lr.dist;
      _hudSymState.target.distMeters = distMeters;
      _hudSymState.target.rangeRateUnits = lr.rangeRate;
      _hudSymState.target.rangeRateMeters = rateMeters;
      _hudSymState.target.distText = _distStr;
      _hudSymState.target.rateText = _rateStr;
      _hudSymState.target.labelX = tx;
      _hudSymState.target.labelY = ty;
    }
  }

  // ---------- 4) Mira central fixa do nariz da nave ----------
  const gunCol = onTarget ? '#5dff8a' : (activeTarget && !lr.inRange ? '#8a93ad' : '#62e6ff');
  const gr = 17 * u;
  g.save();
  g.strokeStyle = gunCol;
  g.lineWidth = 2.0 * u;
  for (let i = 0; i < 4; i++) {
    const b = aimSpin + i * (Math.PI * 0.5);
    g.beginPath();
    g.arc(_ptGun.x, _ptGun.y, gr, b, b + 0.96);
    g.stroke();
  }
  g.beginPath();
  g.arc(_ptGun.x, _ptGun.y, 2.3 * u, 0, Math.PI * 2);
  g.stroke();
  if (onTarget) {
    g.font = '700 ' + (9.5 * u).toFixed(1) + 'px ui-monospace,SFMono-Regular,Menlo,monospace';
    g.textAlign = 'center';
    g.fillStyle = gunCol;
    g.fillText('NA MIRA', _ptGun.x, Math.min(H - padBot - 4 * u, _ptGun.y + gr + 13 * u));
  } else if (activeTarget && !lr.inRange) {
    g.font = '700 ' + (9.5 * u).toFixed(1) + 'px ui-monospace,SFMono-Regular,Menlo,monospace';
    g.textAlign = 'center';
    g.fillStyle = gunCol;
    g.fillText('LONGE', _ptGun.x, Math.min(H - padBot - 4 * u, _ptGun.y + gr + 13 * u));
  }
  g.restore();

  // ---------- 5) Indicadores de borda em "V" (chevron aberto, sem base) — v18 ----------
  const lowTouchLand = isLow && isTouch && !document.body.classList.contains('padoff') && W > H;
  const chPadL = lowTouchLand ? (_safe.left + 216) : (padL + 10 * u);
  const chPadR = lowTouchLand ? (_safe.right + 216) : (padR + 10 * u);
  const chPadTop = padTop + (lowTouchLand ? 12 : 14) * u;
  const chPadBot = lowTouchLand ? (_safe.bottom + (state.camView === 1 ? 34 : 28) * u) : (padBot + 14 * u);
  const cxEdge = (chPadL + (W - chPadR)) * 0.5;
  const cyEdge = lowTouchLand ? ((chPadTop + (H - chPadBot)) * 0.5) : (H * 0.5);
  const rxEdge = Math.max(48, (W - chPadL - chPadR) * 0.5);
  const ryEdge = lowTouchLand
    ? Math.max(48, (H - chPadTop - chPadBot) * 0.5)
    : Math.max(48, H * 0.5 - Math.max(padTop, padBot) * 0.65 - 12 * u);

  // 5a) Buraco negro: "V" ciano quando fora da tela, espessura dinâmica pela distância até o horizonte
  const chBh = _hudSymState.chevrons.blackHole;
  chBh.visible = false;
  if (ctx.bh) {
    ctx.bh.getWorldPosition(_arrP);
    _arrV.copy(_arrP).applyMatrix4(ctx.camera.matrixWorldInverse);
    _arrN.copy(_arrP).project(ctx.camera);
    const bhSeen = _arrV.z < -0.05 && Math.abs(_arrN.x) <= 0.90 && Math.abs(_arrN.y) <= 0.85;
    if (!bhSeen) {
      let sx = _arrV.x, sy = -_arrV.y;
      if (Math.hypot(sx, sy) < 1e-4) { sx = 0; sy = 1; }
      const ang = Math.atan2(sy, sx);
      const ca = Math.cos(ang), sa = Math.sin(ang);
      const ex = clamp(cxEdge + ca * rxEdge * 0.96, chPadL, W - chPadR);
      const ey = clamp(cyEdge + sa * ryEdge * 0.92, chPadTop, H - chPadBot);
      const distBh = Math.max(0.1, ctx.ship.position.length() - state.R * view.ns);
      const closeBh = clamp(1 - (distBh - 2.0) / 48.0, 0, 1);
      const lwBh = lerp(1.4, 4.8, closeBh * closeBh) * u;
      drawChevronV(g, ex, ey, ang, (14 + closeBh * 7) * u, lwBh, '#48d8ff', 6 + closeBh * 6);
      chBh.visible = true; chBh.x = ex; chBh.y = ey; chBh.angle = ang; chBh.dist = distBh; chBh.stroke = lwBh;
    }
  }

  // 5b) 3 asteroides mais próximos fora da tela: "V" aberto com espessura dinâmica pela distância
  updateOffscreenNear3(W, H);
  for (let i = 0; i < 3; i++) {
    const chA = _hudSymState.chevrons.asteroids[i];
    chA.visible = false;
    const a = _offAst3[i];
    if (!a) continue;
    _arrP.copy(a.mesh.position);
    _arrV.copy(_arrP).applyMatrix4(ctx.camera.matrixWorldInverse);
    let sx = _arrV.x, sy = -_arrV.y;
    if (Math.hypot(sx, sy) < 1e-4) { sx = 0; sy = -1; }
    const ang = Math.atan2(sy, sx);
    const ca = Math.cos(ang), sa = Math.sin(ang);
    const ex = clamp(cxEdge + ca * rxEdge * 0.95, chPadL, W - chPadR);
    const ey = clamp(cyEdge + sa * ryEdge * 0.90, chPadTop, H - chPadBot);
    const distA = Math.sqrt(_offAst3D[i]);
    const closeA = clamp(1 - (distA - 2.5) / 55.0, 0, 1);
    const lwA = lerp(1.3, 4.6, closeA * closeA) * u;
    const colA = (i === 0 && closeA > 0.45) ? '#ff5a48' : '#ff8c42';
    drawChevronV(g, ex, ey, ang, (11 + closeA * 7) * u, lwA, colA, 4 + closeA * 5);
    chA.visible = true; chA.x = ex; chA.y = ey; chA.angle = ang; chA.dist = distA; chA.stroke = lwA;
  }

  // 5c) Adversário Multiplayer Arena PvP 2P: marcador holográfico ou chevron em "V" na cor real (P1 Azul/Ciano, P2 Vermelho)
  if (playing && mpMgr && mpMgr.isInMatch() && ctx.remoteShip && ctx.remoteShip.visible) {
    const peer = mpMgr.getPeer();
    const label = peer.slot || (mpMgr.getState().mySlot === 'P1' ? 'P2' : 'P1');
    const peerIsBlue = ctx.remoteShip.userData.team === 'blue' || label === 'P1';
    const pCol = peerIsBlue ? '#00f0ff' : '#ff3b5c';
    const pTxtIn = peerIsBlue ? '#d8fbff' : '#ffd6de';
    const pTxtOut = peerIsBlue ? '#8cf5ff' : '#ff8fa3';
    _arrP.copy(ctx.remoteShip.position);
    _arrV.copy(_arrP).applyMatrix4(ctx.camera.matrixWorldInverse);
    _arrN.copy(_arrP).project(ctx.camera);
    const inView = _arrV.z < 0 && Math.abs(_arrN.x) < 0.94 && Math.abs(_arrN.y) < 0.92;
    g.save();
    g.font = '800 ' + (10 * u).toFixed(1) + 'px ui-monospace,SFMono-Regular,Menlo,monospace';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    if (inView) {
      const px = (_arrN.x + 1) * 0.5 * W;
      const py = (1 - _arrN.y) * 0.5 * H;
      const dr = 10 * u;
      g.strokeStyle = pCol;
      g.lineWidth = 1.9 * u;
      g.shadowColor = pCol;
      g.shadowBlur = 9;
      g.beginPath();
      g.moveTo(px, py - dr);
      g.lineTo(px + dr, py);
      g.lineTo(px, py + dr);
      g.lineTo(px - dr, py);
      g.closePath();
      g.stroke();
      g.fillStyle = pTxtIn;
      g.fillText(label, px, Math.max(padTop + 10 * u, py - dr - 9 * u));
    } else {
      let sx = _arrV.x, sy = -_arrV.y;
      if (Math.hypot(sx, sy) < 1e-4) { sx = 0; sy = -1; }
      const ang = Math.atan2(sy, sx);
      const ca = Math.cos(ang), sa = Math.sin(ang);
      const ex = clamp(cxEdge + ca * rxEdge * 0.94, chPadL, W - chPadR);
      const ey = clamp(cyEdge + sa * ryEdge * 0.90, chPadTop, H - chPadBot);
      drawChevronV(g, ex, ey, ang, 16 * u, 2.8 * u, pCol, 10);
      g.fillStyle = pTxtOut;
      g.shadowColor = pCol;
      g.shadowBlur = 6;
      g.fillText(label, ex - ca * 18 * u, ey - sa * 18 * u);
    }
    g.restore();
  }
}


/* ======================================================================
   LOOP
   ====================================================================== */
const clock = new T.Clock();
const camTarget = new T.Vector3(0, 0, 0);
let camPos = new T.Vector3(0, 20, 40);
const _mat = new T.Matrix4();
const _v3a = new T.Vector3(), _v3b = new T.Vector3(), _v3c = new T.Vector3();
const _cP = new T.Vector3(), _cT = new T.Vector3(), _cUp = new T.Vector3();

function update(dt) {
  state.time += dt;
  if (state.mode === 'intro') {
    state.introT += dt;
    const ipT = clamp(state.introT / INTRO_T, 0, 1);
    const ipS = introState(ipT);
    if (state.introT < dt * 2) state.introTh = ipS.th;
    // segue a curva com inércia (sem trocar de direção aos trancos)...
    state.introTh += (ipS.th - state.introTh) * (1 - Math.exp(-4.6 * dt));
    // ...e nos últimos 18% volta suave para a tangente exata da casca
    if (ipT > 0.82) {
      const b = (ipT - 0.82) / 0.18;
      state.introTh += (ipS.th - state.introTh) * (b * b * (3 - 2 * b)) * 0.55;
    }
    if (state.introT >= INTRO_T) { state.introTh = 0; endIntro(); }   // só então a partida começa
  }
  const playing = state.mode === 'playing';
  if (state.mode === 'menu') state.slow = 1;
  if (state.mode === 'victory') {
    state.victoryT += dt;
    if (state.victoryT >= VICTORY_DIVE) { gameOver('win'); return; }
  }
  const diveP = state.mode === 'victory' ? clamp(state.victoryT / VICTORY_DIVE, 0, 1) : 0;

  // ---- crescimento do buraco negro: tamanho mínimo em 0 pontos, máximo em 999.999 (e não passa disso)
  state.R = state.Rtarget = R_FIXO;                     // mesmo tamanho em qualquer cena e pontuação
  const R = state.R;
  const Rw = R * view.ns;
  const Rs = shellR();
  ctx.bh.scale.setScalar(Rw);
  ctx.disk.scale.setScalar(5.4); 
  ctx.halo.scale.setScalar(5.0);
  ctx.photon.scale.setScalar(6.4); ctx.photon.visible = false;   // brilho largo desligado: cobria a tela
  ctx.bh.children.forEach((o) => { if (o.isPoints && o.geometry === ctx.infallGeo) o.visible = false; });
  ctx.haloMat.opacity = 0.14 + Math.sin(state.time * 1.3) * 0.02;
  ctx.rimMat.uniforms.uInt.value = 0.55 + Math.sin(state.time * 2.1) * 0.09;
  const rotRate = bhRotRate();                          // rotação do buraco negro (proporcional à massa e ao nível)
  const sizeF = speedF(state.R);                        // fator da velocidade orbital na casca (√R ÷ √3)
  state.spin += dt * rotRate;
  ctx.diskMat.uniforms.uTime.value = state.spin;
  ctx.diskMat.uniforms.uHeat.value = 0.7 + state.level * 0.03;
  ctx.infallMat.uniforms.uTime.value = state.spin;
  ctx.infallMat.uniforms.uR.value = Rw;
  ctx.holeLight.intensity = 2.3 + state.level * 0.04;
  ctx.shellMesh.scale.setScalar(Rs);
  ctx.shellWire.scale.setScalar(Rs * 1.002);
  ctx.limitMesh.scale.setScalar(Rs * LIMIT_OUT);
  ctx.limitWire.scale.setScalar(Rs * LIMIT_OUT * 1.002);
  for (let i = 0; i < ctx.astShellWires.length; i++) ctx.astShellWires[i].scale.setScalar(Rs * ctx.astShellWires[i].userData.k);
  ctx.holeShellWire.scale.setScalar(Rw * 1.01);
  // v17: somente a casca de dificuldade expansiva cresce ao longo de 60 minutos (até LIMIT_OUT)
  state.diffShell = lerp(DIFF_SHELL_CFG.startShell, DIFF_SHELL_CFG.endShell, clamp(state.run / MATCH_TIME, 0, 1));
  if (ctx.diffShellMesh) ctx.diffShellMesh.scale.setScalar(Rs * state.diffShell);
  if (ctx.diffShellMat) ctx.diffShellMat.uniforms.uTime.value = state.time;

  // ---- nave: voa sobre a casca (rumo + velocidade), câmera sempre atrás dela
  const ss = shipState;
  const flying = state.mode === 'playing';
  let steer = 0, throttle = 0;
  if (state.mode === 'menu') {
    steer = Math.sin(state.time * 0.33) * 0.85;
    throttle = 0.15 + Math.sin(state.time * 0.21) * 0.35;
  } else if (playing) {
    throttle = clamp((ctx.input.up ? 1 : 0) - (ctx.input.down ? 1 : 0) + ctx.input.ay + ctx.pad.ay + ctx.pad.up - ctx.pad.down, -1, 1);
  }
  // ---- nitro: liga/desliga com um toque (tecla ou botão); gasta a carga e recarrega depois
  const wasNitro = state.nitroOn;
  if (!playing) state.nitroArmed = false;
  // aquecimento do nitro: o calor sobe junto com o uso (proporcional) e a carga vai até o 0%.
  // O superaquecimento é SEMPRE no 0%: quando a barra zera ele esquenta de vez, trava e só volta depois de esfriar.
  if (state.nitroLock) {
    state.nitroArmed = false;
    state.nitroHeat = Math.max(0, state.nitroHeat - NITRO_HEAT_LOCK_COOL * dt);
    if (state.nitroHeat <= NITRO_HEAT_RESUME) state.nitroLock = false;
  }
  const wantNitro = playing && state.nitroArmed && !state.nitroLock && state.nitro > 0.001;
  if (wantNitro) {
    const burn = Math.min(state.nitro, dt / NITRO_TIME);   // carga consumida neste frame
    state.nitro = Math.max(0, state.nitro - burn);
    state.nitroHeat = Math.min(1, state.nitroHeat + burn * NITRO_TIME * NITRO_HEAT_USE);
    state.nitroHeatHold = NITRO_HEAT_HOLD;
    if (state.nitro <= 0.001) {                            // 0% da carga = o aquecimento: superaquece e trava
      state.nitro = 0; state.nitroHeat = 1; state.nitroLock = true; state.nitroArmed = false;
      Sound.overheat();
      toast('NITRO SUPERAQUECIDO', 'AGUARDE ESFRIAR');
    }
  } else {
    if (state.nitro <= 0.001) state.nitroArmed = false;     // zerou: não reacende sozinho (era daqui que vinha o barulho em série)
    state.nitro = Math.min(1, state.nitro + dt / NITRO_RECHARGE);
    if (state.nitroHeatHold > 0) state.nitroHeatHold -= dt;
    else if (!state.nitroLock) state.nitroHeat = Math.max(0, state.nitroHeat - NITRO_HEAT_COOL * dt);
  }
  state.nitroOn = wantNitro;
  if (wantNitro && !wasNitro) Sound.nitro();        // só toca quando o nitro realmente acende
  // v17: travessia da casca expansiva de dificuldade altera velocidade e tamanho da nave
  const prevShipCross = !!shipState.diffCrossed;
  const shipDiffFx = ctx.checkDiffCrossing ? ctx.checkDiffCrossing(shipState, shipState.alt, dt) : 0;
  if (playing && !prevShipCross && shipState.diffCrossed) {
    toast('CASCA EXPANSIVA', 'ESCALA REDUZIDA · VELOCIDADE AMPLIADA');
  }
  const shipDiffSpdMul = 1 + (DIFF_SHELL_CFG.speedBoost - 1) * shipDiffFx;
  const shipDiffSzMul = 1 + (DIFF_SHELL_CFG.shrinkFactor - 1) * shipDiffFx;
  const bossDiffFx = (bossState.active && ctx.checkDiffCrossing) ? ctx.checkDiffCrossing(bossState, bossState.alt, dt) : 0;
  const bossDiffSzMul = 1 + (DIFF_SHELL_CFG.shrinkFactor - 1) * bossDiffFx;
  // velocidade da nave presa só ao raio aparente do buraco negro (3/R = inverso do raio, 2πR):
  // o teto de referência é no buraco negro pequeno; quanto maior ele aparece, menos graus por segundo
  const cruise = SPD_CRUISE * sizeF * shipDiffSpdMul;
  const speedMax = SPD_MAX * sizeF * shipDiffSpdMul;
  const speedCap = speedMax * (state.nitroOn ? NITRO_MUL : 1);
  let speedGoal = ss.vel;                                 // sem ré: soltar mantém a velocidade
  if (state.mode === 'menu') speedGoal = cruise * (1 + 0.30 * Math.sin(state.time * 0.21));
  else if (state.mode === 'over') speedGoal = 0.04;
  else if (throttle > 0) speedGoal = Math.max(speedCap, ss.vel);   // a sobra do nitro fica: só o freio reduz
  else if (throttle < 0) speedGoal = 0;                   // para trás só freia, nunca inverte
  const byLever = playing && throttle === 0 && !document.body.classList.contains('padoff');
  // o manche não dá potência: a nave mantém a velocidade (com um mínimo de cruzeiro) e só freia com ele todo abaixado
  const freio = byLever && ctx.crossFreio;
  if (freio) { speedGoal = 0; state.coast = false; }
  else if (byLever) speedGoal = Math.max(ss.vel, ctx.crossPot * speedMax);
  // inércia: o que o nitro deu fica, até o jogador frear ou mexer na alavanca
  if (state.nitroOn) state.coast = true;
  else if (!playing || throttle < 0) state.coast = false;
  if (state.coast && byLever) speedGoal = Math.max(speedGoal, ss.vel);
  if (state.nitroOn) speedGoal = Math.max(speedGoal, speedCap);
  if (flying && state.tutorial) {
    if (!ss.attackOn) ss.attackOn = true;
    if (state.hull < 35) state.hull = 35;
  }
  if (flying) updateAutopilot(dt);
  ctx.showAutopilot(dt, speedMax);
  if (ss.orbit) speedGoal = Math.max(speedGoal, cruise);      // parada não orbita
  if (ss.lockT) { const v = attackSpeed(dt, speedMax); if (!state.nitroOn || !state.nitroArmed) { speedGoal = v; state.coast = false; } }
  else if (ss.apNitro) { state.nitroArmed = false; ss.apNitro = false; }   // ataque desligado: solta o nitro do piloto
  speedGoal = clamp(speedGoal, -speedMax * 0.35, speedMax * NITRO_MUL);
  ss.vel = accelExp(ss.vel, speedMax, speedGoal, dt, Math.max(0.5, sizeF / SPD_REF3) * (ss.lockT ? 2.2 : 1), throttle > 0 ? clamp(throttle, 0, 1) : 1);
  if (byLever && speedGoal === 0 && Math.abs(ss.vel) < 1e-4) ss.vel = 0;
  if (state.mode === 'victory') ss.vel = damp(ss.vel, SPD_MAX * speedF(state.R) * (0.5 + 2.6 * diveP), 2.0, dt);   // espirala mais rápido caindo
  const spdFrac = clamp(ss.vel / Math.max(1e-4, speedMax), 0, 1);
  let mbTarget = 0;
  if (playing) {
    const mbThr = VFX_CFG.motionBlur.speedThreshold;
    const hiSpd = clamp((spdFrac - mbThr) / Math.max(0.01, 1 - mbThr), 0, 1);
    mbTarget = clamp(hiSpd * 0.55 + (state.nitroOn ? 0.55 : 0), 0, 1);
  } else if (state.mode === 'victory') {
    mbTarget = clamp(diveP * 0.6, 0, 1);
  }
  state.motionBlur = damp(state.motionBlur, mbTarget, 6.0, dt);
  if (state.mode === 'over') ss.fall = Math.min(1, ss.fall + dt * 0.38);

  // vira o rumo em torno da normal da casca (steer > 0 = direita na tela)
  // o giro depende da velocidade: parada a nave gira sobre ela mesma 2,6× mais rápido; a 100% fica o de sempre
  if (flying && freeFlight(dt, 1.15 * turnGain(spdFrac) * Math.pow(sizeF / SPD_REF3, 0.5))) return;
  if (steer !== 0) {
    const dA = steer * 1.15 * turnGain(spdFrac) * Math.pow(sizeF / SPD_REF3, 0.5) * dt;
    ctx._v1.crossVectors(ss.dir, ss.head);                      // "esquerda" no plano tangente
    ctx._v2.copy(ss.head).multiplyScalar(Math.cos(dA)).addScaledVector(ctx._v1, -Math.sin(dA));
    ss.head.copy(ctx._v2);
    ss.head.addScaledVector(ss.dir, -ss.head.dot(ss.dir)).normalize();
  }
  // avança pela geodésica sobre a casca
  const av = Math.abs(ss.vel) * dt;
  if (!flying && av > 1e-6 && state.mode !== 'intro') {
    const cs = Math.cos(av), sn = Math.sin(av) * (ss.vel >= 0 ? 1 : -1);
    const nd = ctx._v1.copy(ss.dir).multiplyScalar(cs).addScaledVector(ss.head, sn);
    const nh = ctx._v2.copy(ss.dir).multiplyScalar(-sn).addScaledVector(ss.head, cs);
    ss.dir.copy(nd).normalize();
    ss.head.copy(nh).addScaledVector(ss.dir, -nh.dot(ss.dir)).normalize();
  }

  if (playing) {
    state.run = Math.min(MATCH_TIME, state.run + dt);
    refreshLevel();
    if (state.run >= MATCH_TIME) { gameOver('time'); return; }   // 60:00 = fim da missão
    state.invuln = Math.max(0, state.invuln - dt);
    state.shieldPulse = Math.max(0, state.shieldPulse - dt * 2.2);
    state.bombCD = Math.max(0, state.bombCD - dt);
    ctx.bombWave();
    state.missileCD = Math.max(0, state.missileCD - dt);
    state.fireCD -= dt;
    // canhão esquenta a cada tiro; em 100% superaquece e só volta depois de esfriar
    let fired = false;
    if (shipState.lockT && !shipState.chase) attackFire(dt);
    const autoShot = !!(shipState.lockT && shipState.lockFiring);
    if ((autoShot || ctx.input.fire || ctx.input.burst || ctx.input.pointerFire || ctx.pad.fire) && state.fireCD <= 0 && !state.overheat) {
      ctx.fireBullet();
      state.fireCD = ctx.input.burst || autoShot ? 0.08 : 0.20;
      fired = true;
      state.heat = Math.min(1, state.heat + HEAT_SHOT);
      state.heatHold = HEAT_HOLD;
      if (state.heat >= 1) {
        state.overheat = true;
        ctx.input.burst = false;
        Sound.overheat();
        toast('SUPERAQUECIDO', 'AGUARDE ESFRIAR');
      }
    }
    if (fired) { /* ainda atirando: não esfria */ }
    else if (state.overheat) state.heat = Math.max(0, state.heat - HEAT_LOCK_COOL * dt);
    else if (state.heatHold > 0) state.heatHold -= dt;
    else state.heat = Math.max(0, state.heat - HEAT_COOL * dt);
    if (state.overheat && state.heat <= HEAT_RESUME) state.overheat = false;
  }

  // nariz: sempre no rumo do voo (a nave não vira para mirar)
  ss.aimT = 0;
  ctx._v1.copy(ss.head);
  ss.face.lerp(ctx._v1, 1 - Math.exp(-11 * dt));
  ss.face.addScaledVector(ss.dir, -ss.face.dot(ss.dir));
  if (ss.face.lengthSq() < 1e-6) ss.face.copy(ss.head);
  ss.face.normalize();
  ss.bank = damp(ss.bank, clamp(steer * (state.chase === false ? 0.42 : 0.9), -0.9, 0.9), 6, dt);
  // subir e descer (visão Ace Combat): o nariz inclina e a nave muda de altura em relação ao buraco negro
  if (flying) { ss.pitch = 0; ss.bank = 0; }

  // posição e orientação: +Y para fora da casca, +Z para a frente
  if (state.mode === 'intro') {
    // largada: vem de trás/por baixo da câmera no mergulho de bico e manobra para a órbita da casca (0° ou 180°)
    const ip = introState(clamp(state.introT / INTRO_T, 0, 1));
    ctx._v1.copy(_spawnD).multiplyScalar(Math.cos(ip.phi)).addScaledVector(_spawnH, Math.sin(ip.phi));      // radial (fora)
    _v3c.copy(_spawnD).multiplyScalar(-Math.sin(ip.phi)).addScaledVector(_spawnH, Math.cos(ip.phi));    // tangente do rumo
    ctx.ship.position.copy(ctx._v1).multiplyScalar(ip.r * Rs);
    const ci = Math.cos(state.introTh), si = Math.sin(state.introTh);
    _v3a.copy(_v3c).multiplyScalar(ci).addScaledVector(ctx._v1, -si);    // frente: da tangente para dentro (bico no buraco)
    _v3b.copy(ctx._v1).multiplyScalar(ci).addScaledVector(_v3c, si);     // cima acompanha
    ctx._v2.crossVectors(_v3b, _v3a).normalize();                        // direita
    _mat.makeBasis(ctx._v2, _v3b, _v3a);
    ctx.ship.quaternion.setFromRotationMatrix(_mat);
  } else if (flying || state.mode === 'paused') {
    ctx.ship.position.copy(ss.pos); ctx.ship.quaternion.copy(ss.q);
  } else {
    const diveRad = state.mode === 'victory' ? (1 - Math.pow(diveP, 2.2)) : (1 - ss.fall * 0.92);
    ctx.ship.position.copy(ss.dir).multiplyScalar(Rs * diveRad * ss.alt);
    ctx._v1.copy(ss.dir);
    ctx._v2.crossVectors(ctx._v1, ss.face).normalize();
    _v3a.copy(ss.face);
    if (state.mode === 'victory') {
      // no mergulho a nave inclina o nariz para o centro do buraco negro: mergulha de bico, não de lado
      const th = Math.min(1, diveP * 2.4) * (Math.PI * 0.52);
      const cth = Math.cos(th), sth = Math.sin(th);
      _v3a.copy(ss.face).multiplyScalar(cth).addScaledVector(ss.dir, -sth).normalize();   // frente: da tangente para dentro
      ctx._v1.copy(ss.dir).multiplyScalar(cth).addScaledVector(ss.face, sth).normalize();     // cima acompanha
      ctx._v2.crossVectors(ctx._v1, _v3a).normalize();
    }
    _mat.makeBasis(ctx._v2, ctx._v1, _v3a);
    ctx.ship.quaternion.setFromRotationMatrix(_mat);
    ctx.ship.rotateX(-ss.pitch);
    ctx.ship.rotateZ(ss.bank);
  }
    ctx.ship.visible = true;                         // sem piscar: o dano aparece no escudo

  // escudo de energia: aceso enquanto a nave está invulnerável (dano ou largada), apaga suave no fim
    sceneShip(dt);
  const shieldOn = playing && state.invuln > 0 && state.shieldHit;
  if (!(state.invuln > 0)) state.shieldAge = 0;
  ctx.shield.visible = shieldOn;
  ctx.shieldGlow.visible = shieldOn;
  if (shieldOn) {
    state.shieldAge = (state.shieldAge || 0) + dt;
    const shA = Math.min(1, state.invuln / 0.45, state.shieldAge / 0.45);   // transparente no começo e no fim
    ctx.shieldMat.uniforms.uTime.value = state.time;
    ctx.shieldMat.uniforms.uAlpha.value = shA;
    ctx.shieldMat.uniforms.uPulse.value = state.shieldPulse;
    ctx.shieldMat.uniforms.uCenter.value.copy(ctx.ship.position);
    ctx.shieldMat.uniforms.uImpact.value.copy(ctx.shieldImpactDir);
    ctx.shieldGlowMat.opacity = shA * (0.16 + 0.26 * state.shieldPulse);
    ctx.shieldGlow.scale.setScalar(18.5 * (1 + 0.08 * state.shieldPulse));
  }

  // impulso do motor: 0 parado, cresce com a velocidade (1 = máximo, até 1,6 no nitro)
  const introOn = state.mode === 'intro';
  // na abertura o rastro morre junto com a freada e chega a zero antes de a partida começar
  const introK = introOn ? 1 - smooth(0.4, 0.96, state.introT / INTRO_T) : 1;
  const thr = introOn ? 0.42 * introK : clamp(Math.abs(ss.vel) / Math.max(1e-4, speedMax), 0, 1.6);
  if (playing || introOn) {
    // rastro dos motores: tamanho, comprimento e força acompanham a velocidade — parado, não sai rastro
    const fwd = ctx._v2.set(0, 0, 1).applyQuaternion(ctx.ship.quaternion);
    const rightV = _v3a.set(1, 0, 0).applyQuaternion(ctx.ship.quaternion);
    const shS = ctx.ship.scale.x;
    const isRedShip = ctx.ship.userData.team === 'red';
    const exR = isRedShip ? 1.0 : 0.45;
    const exG = isRedShip ? 0.36 : 0.85;
    const exB = isRedShip ? 0.22 : 1.0;
    if (introOn ? introK > 0.01 : thr > 0.05) {
      const f = Math.min(1, thr);                     // 0..1 (o nitro passa de 1)
      const jit = 0.25 * shS;
      for (let kk = 0; kk < 2; kk++) {
        if (introOn && Math.random() > introK) continue;
        const side = kk === 0 ? -1 : 1;
        const ex = ctx.ship.position.x - fwd.x * SHIP_TAIL * shS + rightV.x * side * SHIP_TAIL_X * shS;
        const ey = ctx.ship.position.y - fwd.y * SHIP_TAIL * shS + rightV.y * side * SHIP_TAIL_X * shS;
        const ez = ctx.ship.position.z - fwd.z * SHIP_TAIL * shS + rightV.z * side * SHIP_TAIL_X * shS;
        ctx.emitParticle(ex + rnd(-jit, jit), ey + rnd(-jit, jit), ez + rnd(-jit, jit),
          -fwd.x * introK * rnd(2, 5) * (0.35 + 0.65 * f) + rnd(-0.7, 0.7) * (0.35 + 0.65 * f),
          -fwd.y * introK * rnd(2, 5) * (0.35 + 0.65 * f) + rnd(-0.5, 0.5) * (0.35 + 0.65 * f),
          -fwd.z * introK * rnd(2, 5) * (0.35 + 0.65 * f) + rnd(-0.7, 0.7) * (0.35 + 0.65 * f),
          rnd(0.25, 0.5) * (0.4 + 0.6 * f), rnd(0.9, 1.5) * (0.45 + 0.55 * f) * introK, exR, exG, exB, 0, 2.2);
      }
    }
  }
  if (playing) {
    // spawn contínuo: os asteroides surgem do outro lado, atrás do buraco negro
    const target = Math.min(58, Math.round(18 + state.level * 3.2));
    state.spawnT -= dt;
    if (!state.noAst && ctx.asteroids.length < target && state.spawnT <= 0) {
      ctx.spawnAsteroid(false);                                                 // sempre de trás do buraco negro
      state.spawnT = Math.max(0.16, rnd(0.28, 0.62) - state.level * 0.02);
    }
    // emissões radiais: o buraco negro solta asteroides pelas bordas (para fora) e a casca-limite externa (para dentro)
    if (!state.noAst && ctx.asteroids.filter((o) => !o.bound).length < target + 6 + 30) {
      state.limAstT = (state.limAstT === undefined ? rnd(0.6, 1.2) : state.limAstT) - dt;
      if (state.limAstT <= 0) { state.limAstT = rnd(0.3, 0.5); ctx.spawnRadialAsteroid(false); }
    }
    if (state.comboT > 0) {
      state.comboT -= dt;
      if (state.comboT <= 0) state.combo = 0;
    }
  }

  ctx.engineGlows.forEach((gl, i) => {
    const f = Math.min(1, thr);
    const sc = (0.76 + Math.sin(state.time * 30 + i * 2) * 0.08 + (playing ? 0.12 : 0) + (state.nitroOn ? 0.32 : 0)) * (0.28 + 0.72 * f);
    gl.scale.setScalar(sc * (gl.userData.k || 1));
    gl.material.opacity = 0.38 * Math.min(1, thr * 1.4);   // halo sutil para destacar o jato de plasma
  });
  ctx.updatePlasmaExhaust(ctx.ship, state.time, thr, state.nitroOn ? 1 : 0, dt);
  if (mpMgr && mpMgr.isInMatch()) {
    _mpTxRef.ship = ctx.ship;
    _mpTxRef.remoteShip = ctx.remoteShip;
    _mpTxRef.updatePlasmaExhaust = ctx.updatePlasmaExhaust;
    _mpTxRef.drawS = ctx.ship.userData.drawS || ctx.ship.scale.x;
    _mpTxRef.time = state.time;
    _mpTxRef.vel = shipState.vel;
    _mpTxRef.hull = state.hull;
    _mpTxRef.nitro = state.nitro;
    _mpTxRef.score = state.score;
    _mpTxRef.firing = !!(ctx.input.fire || ctx.input.pointerFire || shipState.lockFiring);
    _mpTxRef.inIntro = introOn;
    mpMgr.update(dt, performance.now(), _mpTxRef);
  }

  ctx.updateAsteroids(dt);
  ctx.updateBoss(dt);
  ctx.updateBossBullets(dt);
  ctx.updateDust(dt);
  ctx.updateBullets(dt);
  ctx.updateMissiles(dt);
  ctx.updateDecor(dt);
  ctx.updateParticles(dt);
  if (state.showHits) ctx.updateHitShells();

  // ---- câmera: orbita o centro do buraco negro em distância fixa (o buraco negro não sai do lugar);
  // quanto mais rápida a nave, mais a câmera sobe e a nave desce até o centro da tela
  const fpMode = (state.mode === 'playing' || state.mode === 'paused') && state.camView > 0 && (ss.topU || 0) < 0.05;
  let targetFov = playing ? 66 + Math.min(4, state.level * 0.4) + (state.nitroOn ? 4.5 : 0) + spdFrac * 8 : 64;
  if (fpMode && state.camView === 1) {
    const aspect = Math.max(0.35, ctx.camera.aspect || ((window.innerWidth || 896) / Math.max(1, window.innerHeight || 414)));
    const fpBase = aspect >= 1.2
      ? 76
      : clamp(2 * Math.atan(Math.tan(46 * Math.PI / 180) / aspect) * 180 / Math.PI, 76, 116);
    targetFov = fpBase + (state.nitroOn ? 4.0 : 0) + spdFrac * 4.0;
  }
  ctx.camera.fov = damp(ctx.camera.fov, targetFov, fpMode ? 6.0 : 1.5, dt);
  ctx.camera.updateProjectionMatrix();
  // trava do horizonte: quando o buraco negro é pequeno, a mira sobe só o bastante para a borda de cima
  // dele continuar dentro do quadro (com o horizonte grande, vale a trava original)
  {
    const hTan = Math.tan(ctx.camera.fov * Math.PI / 360);
    const rNdc = Math.tan(Math.asin(clamp((R * view.ns) / Math.max(1e-3, view.restR * Rs), 0, 0.999))) / hTan;
    view.bhY = Math.min(view.bhYBase, 0.93 + rNdc * 0.5);
  }
  state.camPsi = damp(state.camPsi, camPsiFor(spdFrac), 3.2, dt);
  const camRefPos = state.mode === 'intro' ? _v3c.copy(_spawnD).multiplyScalar(Rs) : ctx.ship.position;
  camPose(state.camPsi, Rs, ss.dir, ss.head, ctx.camera.fov, _cP, _cT, _cUp, wscale(), camRefPos);
  if ((state.mode === 'playing' || state.mode === 'paused')) {
    // a nave manobra primeiro e a câmera vem atrás (só visual: não interfere no voo)
    ss.camQ.slerp(ss.q, 1 - Math.exp(-7 * dt));
    ss.camPull = damp(ss.camPull, 0.16 * spdFrac + (state.nitroOn ? 0.14 : 0), 2.2, dt);
    const k = sk(), F = _camF.set(0, 0, 1).applyQuaternion(ss.camQ), U = _camU.set(0, 1, 0).applyQuaternion(ss.camQ);
    _orbOff.copy(F).multiplyScalar(-5.2 * k * (1 + ss.camPull)).addScaledVector(U, 1.5 * k);
    _cP.copy(ctx.ship.position).add(_orbOff);
    _cT.copy(ctx.ship.position).addScaledVector(F, 6 * k).addScaledVector(U, -1.3 * k);   // olha um pouco para baixo, para ver o buraco negro
    _cUp.copy(U);
  }
  // órbita: a câmera sobe suavemente e olha de cima; com modo orbital ativo, analógico esquerdo move a câmera holisticamente
  let topE = 0;
  if (state.mode === 'playing' || state.mode === 'paused') {
    const u0 = ss.topU || 0;
    if (state.mode === 'playing') ss.topU = clamp(u0 + (ss.orbit ? dt : -dt) / 1.4, 0, 1);
    if (ss.topU > 0) {
      if (u0 === 0) ctx.topUp.copy(ss.head); else ctx.topUp.lerp(ss.head, 1 - Math.exp(-5 * dt));
      ctx.topN.copy(ctx.ship.position).normalize();
      ctx.topUp.addScaledVector(ctx.topN, -ctx.topUp.dot(ctx.topN)).normalize();
      topE = ss.topU * ss.topU * (3 - 2 * ss.topU);
      if (playing && ss.orbit) {
        const orbAx = clamp(ctx.look.x + ctx.pad.rx + (ctx.input.right ? 1 : 0) - (ctx.input.left ? 1 : 0), -1, 1);
        const orbAy = clamp(ctx.look.y + ctx.pad.ry + (ctx.input.pup ? 1 : 0) - (ctx.input.pdown ? 1 : 0), -1, 1);
        if (Math.abs(orbAx) > 0.04) ss.orbCamAz = (ss.orbCamAz + orbAx * 2.1 * dt) % (Math.PI * 2);
        if (Math.abs(orbAy) > 0.04) ss.orbCamEl = clamp(ss.orbCamEl + orbAy * 1.45 * dt, -0.78, 1.38);
      }
      if (Math.abs(ss.orbCamAz) > 1e-4 || Math.abs(ss.orbCamEl - 0.48) > 1e-4) {
        // Pivô holístico: nave (ou ponto médio suave com alvo travado)
        _orbPiv.copy(ctx.ship.position);
        if (ss.lockT && tgtAlive(ss.lockT)) {
          _orbPiv.lerp(tgtObj(ss.lockT).position, 0.32);
        }
        _orbU.copy(ctx.topN);
        _orbF.copy(ctx.topUp);
        _orbR.crossVectors(_orbF, _orbU).normalize();
        const dist = 9.5 * sk();
        const cEl = Math.cos(ss.orbCamEl), sEl = Math.sin(ss.orbCamEl);
        const cAz = Math.cos(ss.orbCamAz), sAz = Math.sin(ss.orbCamAz);
        _orbOff.set(0, 0, 0)
          .addScaledVector(_orbR, cEl * sAz * dist)
          .addScaledVector(_orbF, -cEl * cAz * dist)
          .addScaledVector(_orbU, sEl * dist);
        _cP.lerp(ctx._topN.copy(_orbPiv).add(_orbOff), topE);
        _cT.lerp(_orbPiv, topE);
        _cUp.lerp(ss.orbCamEl > 1.22 ? _orbF : _orbU, topE).normalize();
      } else {
        _cP.lerp(ctx._topN.copy(ctx.ship.position).addScaledVector(ctx.topN, 9 * sk()), topE);
        _cT.lerp(ctx.ship.position, topE);
        _cUp.lerp(ctx.topUp, topE).normalize();
      }
    }
  }
  // a câmera sobe aproximando-se da nave: encolhe a nave na mesma proporção para o tamanho aparente não mudar
  const shipD = Math.sqrt(view.restR * view.restR + 1 - 2 * view.restR * Math.cos(state.camPsi));
  const shipS = SHIP_SCALE * view.obj * (shipD / view.camD) * wscale();
  let drawS = shipS * objSizeF(ctx.ship.position) * shipDiffSzMul;
  if (state.mode === 'victory') {
    // mergulho: a nave encolhe até virar 1 pixel exatamente ao cruzar o horizonte (a casca do buraco negro)
    // e, de lá até o centro, fica com esse único pixel caindo
    const dpx = camPos.distanceTo(ctx.ship.position);
    const fyPx = (ctx.FRAME_H * 0.5) / Math.tan(ctx.camera.fov * Math.PI / 360);
    const px1 = dpx / (fyPx * SHIP_W);                                  // escala em que a nave tem 1 pixel de largura
    const rho = ctx.ship.position.length() / Math.max(1e-4, R * view.ns);   // distância da nave em raios do horizonte
    const rho0 = SHELL_R / Math.max(0.5, state.victoryR0);              // idem no começo do mergulho
    const tp = clamp((rho - 1) / Math.max(0.02, rho0 - 1), 0, 1);
    ctx.ship.scale.setScalar(Math.max(shipS * tp, px1));
    ctx.ship.visible = rho > 1;                                             // dentro do horizonte quem cai é o pixel
    if (rho <= 1) {
      ctx._v1.copy(ctx.ship.position).project(ctx.camera);
      ctx.shipPxEl.style.display = 'block';
      ctx.shipPxEl.style.left = Math.round((ctx._v1.x * 0.5 + 0.5) * ctx.FRAME_W - 0.5) + 'px';
      ctx.shipPxEl.style.top = Math.round((0.5 - ctx._v1.y * 0.5) * ctx.FRAME_H - 0.5) + 'px';
    } else {
      ctx.shipPxEl.style.display = 'none';
    }
  } else {
    ctx.ship.scale.setScalar(drawS); ctx.ship.userData.drawS = drawS;
    ctx.shipPxEl.style.display = 'none';
  }
  ctx.bossShip.scale.setScalar(shipS * objSizeF(ctx.bossShip.position) * bossDiffSzMul);
  // v20: câmeras em primeira pessoa usando a geometria 3D real da nave (1 = Cabine 3D, 2 = Bico / HUD limpa)
  {
    const safeDt = Math.max(0.001, dt);
    const accel = (ss.vel - _fpPrevVel) / safeDt;
    _fpPrevVel = ss.vel;
    const isFiring = playing && (state.fireCD > 0.04 || !!(ctx.input.fire || ctx.input.burst || ctx.input.pointerFire || ctx.pad.fire));
    const swayXT = clamp(-(ss.w.y * 0.6 + ss.w.z * 0.25), -1, 1);
    const swayYT = clamp(ss.w.x * 0.55 - accel * 0.45, -1, 1);
    const rollT = clamp(-ss.w.y * 0.08 - ss.w.z * 0.05, -0.14, 0.14);
    const recoilT = clamp((state.nitroOn ? 0.35 : 0) + (isFiring ? 0.18 : 0) + state.hurt * 0.55 + state.shake * 0.25, 0, 1);
    _fpSwayX = damp(_fpSwayX, swayXT, 8.5, dt);
    _fpSwayY = damp(_fpSwayY, swayYT, 8.5, dt);
    _fpRoll = damp(_fpRoll, rollT, 8.0, dt);
    _fpRecoilZ = damp(_fpRecoilZ, recoilT, 14.0, dt);
    const fpActive = (state.mode === 'playing' || state.mode === 'paused') && state.camView > 0 && (ss.topU || 0) < 0.05;
    // Plano near dinâmico evita clipping do painel/hastes/mãos/bico 3D mesmo após atravessar a casca expansiva (0.68×)
    const wantNear = fpActive ? clamp(drawS * 0.08, 0.005, 0.025) : 0.1;
    if (Math.abs(ctx.camera.near - wantNear) > 1e-4) {
      ctx.camera.near = wantNear;
      ctx.camera.updateProjectionMatrix();
    }
    // Cabine única sempre visível (v29): canopy translúcido, armações, interior e piloto nunca são ocultados entre modos
    if (ctx.ship.userData.cockpitGroup) ctx.ship.userData.cockpitGroup.visible = true;
    if (ctx.ship.userData.canopyMesh) ctx.ship.userData.canopyMesh.visible = true;
    if (ctx.ship.userData.pilotExternalGroup) ctx.ship.userData.pilotExternalGroup.visible = true;
    if ((state.mode === 'playing' || state.mode === 'paused') && ctx.updateCockpitRig) {
      ctx.updateCockpitRig(dt, ss.w.y, ss.w.x, ss.w.z, spdFrac, !!state.nitroOn, _fpRecoilZ, state.hull, state.nitro, state.missileCD <= 0, state.bombCD <= 0, state.heat);
    }
    if (fpActive) {
      const F = _camF.set(0, 0, 1).applyQuaternion(ss.q);
      const U = _camU.set(0, 1, 0).applyQuaternion(ss.q);
      const Rgt = _orbR.crossVectors(F, U).normalize();
      if (state.camView === 1) {
        // Cabine 1ª pessoa Raised Seat (v29): olhos sempre à frente do visor do piloto (z >= 1.35 m)
        const aspect = Math.max(0.35, ctx.camera.aspect || ((window.innerWidth || 896) / Math.max(1, window.innerHeight || 414)));
        const zPortraitBack = aspect < 1.2 ? -0.02 : 0;
        _cP.copy(ctx.ship.position)
          .addScaledVector(F, (1.40 + zPortraitBack - _fpRecoilZ * 0.03) * drawS)
          .addScaledVector(U, (1.15 + _fpSwayY * 0.024) * drawS)
          .addScaledVector(Rgt, _fpSwayX * 0.032 * drawS);
        _cT.copy(_cP)
          .addScaledVector(F, 20)
          .addScaledVector(U, (aspect < 1.2 ? -0.80 : -1.20) + _fpSwayY * 0.14);
        _shakeQ.setFromAxisAngle(F, _fpRoll * 0.85);
        _cUp.copy(U).applyQuaternion(_shakeQ);
      } else {
        // Bico / HUD limpa: à frente da ponta do bico 3D (z = +6.00 m), visão totalmente desobstruída
        _cP.copy(ctx.ship.position)
          .addScaledVector(F, (6.35 - _fpRecoilZ * 0.16) * drawS)
          .addScaledVector(U, (0.44 + _fpSwayY * 0.06) * drawS)
          .addScaledVector(Rgt, _fpSwayX * 0.06 * drawS);
        _cT.copy(_cP).addScaledVector(F, 20);
        _shakeQ.setFromAxisAngle(F, _fpRoll * 0.35);
        _cUp.copy(U).applyQuaternion(_shakeQ);
      }
      ctx.ship.visible = true;
    } else if (state.mode !== 'victory') {
      ctx.ship.visible = true;
    }
  }
  camPos.copy(_cP); camTarget.copy(_cT);
  if (state.mode === 'victory') {
    // no mergulho a câmera gira suavemente para o buraco negro: ele fica no centro da tela e a nave cai
    // na direção dele (a virada acontece no primeiro ~0,9 s do mergulho)
    const kc = clamp(diveP / 0.15, 0, 1);
    const ks = kc * kc * (3 - 2 * kc);
    camTarget.multiplyScalar(1 - ks);
    _cUp.lerp(ss.dir, ks).normalize();
  }
  state.shake = Math.max(0, state.shake - dt * VFX_CFG.shake.decay);
  const sh = state.shake * state.shake * VFX_CFG.shake.posAmp;
  const kickDecay = Math.exp(-9.5 * dt);
  _shakeKick.multiplyScalar(kickDecay);
  sceneCam();
  const st = state.time;
  const sx = (Math.sin(st * 47.0) * 0.65 + Math.sin(st * 83.0 + 1.3) * 0.35) * sh + _shakeKick.x;
  const sy = (Math.cos(st * 53.0 + 0.7) * 0.65 + Math.sin(st * 79.0 + 2.1) * 0.35) * sh + _shakeKick.y;
  const sz = (Math.sin(st * 61.0 + 1.9) * 0.55 + Math.cos(st * 97.0 + 0.4) * 0.45) * sh + _shakeKick.z;
  ctx.camera.position.set(camPos.x + sx, camPos.y + sy, camPos.z + sz);
  ctx.shipLight.position.copy(camPos).addScaledVector(ss.dir, Rs * 0.35);
  if (state.shake > 0.005) {
    const rollAng = Math.sin(st * 41.0 + 0.5) * state.shake * state.shake * VFX_CFG.shake.rollAmp;
    _shakeAxis.copy(camTarget).sub(camPos).normalize();
    _shakeQ.setFromAxisAngle(_shakeAxis, rollAng);
    _cUp.applyQuaternion(_shakeQ);
  }
  ctx.camera.up.copy(_cUp);
  ctx.camera.lookAt(camTarget);
  ctx.look.sx = damp(ctx.look.sx, ctx.look.x, 8, dt); ctx.look.sy = damp(ctx.look.sy, ctx.look.y, 8, dt);

  // ---- barras curvas de velocidade e escudo
  if (playing) {
    const barra = (id, frac, nome, baixo) => {
      const g = document.getElementById(id), v = Math.round(clamp(frac, 0, 1) * 100);
      if (g._v === v) return; g._v = v;
      g.querySelector('.val').style.strokeDasharray = v + ' 100';
      g.querySelector('.val').style.opacity = v ? 1 : 0;
      g.classList.toggle('low', !!baixo);
      const pad = document.getElementById(id === 'gSpeed' ? 'cross' : 'stick');
      pad.style.setProperty('--p', v + '%'); pad.classList.toggle('low', !!baixo);
    };
    barra('gSpeed', Math.abs(ss.vel) / Math.max(1e-4, speedMax * NITRO_MUL), 'VELOC.', false);   // 100% = máximo com nitro
    barra('gShield', state.hull / 100, 'ESCUDO', state.hull <= 34);
  }

  // ---- retículo de mira
  if (playing) {
    const tg = null;
    if (tg) {
      ctx.reticle.position.copy(tg.a.mesh.position);
      const sz = astRadius(tg.a) * 3.2 + 0.55;
      ctx.reticle.scale.setScalar(sz);
      ctx.reticleMat.opacity = damp(ctx.reticleMat.opacity, 0.62, 10, dt);
      ctx.reticleMat.rotation += dt * 0.9;
    } else ctx.reticleMat.opacity = damp(ctx.reticleMat.opacity, 0, 10, dt);
  } else ctx.reticleMat.opacity = 0;

  // ---- MIRA: círculo = para onde os tiros vão; losango = onde levar o círculo para acertar o alvo
  ctx.reticle.visible = false;
  drawAim(dt, playing);

  // ---- sensor de direção do inimigo (zero alocações por frame)
  {
    const el = _enemyArrowEl || (_enemyArrowEl = document.getElementById('enemyArrow'));
    const show = !!(el && state.sensors !== false && state.mode === 'playing' && bossState.active && ctx.bossShip.visible);
    if (el) el.style.display = show ? 'block' : 'none';
    if (show) {
      ctx.camera.updateMatrixWorld();
      _arrV.copy(ctx.bossShip.position).applyMatrix4(ctx.camera.matrixWorldInverse);
      _arrN.copy(ctx.bossShip.position).project(ctx.camera);
      const seen = _arrV.z < 0 && Math.abs(_arrN.x) < 0.9 && Math.abs(_arrN.y) < 0.85;
      const W = ctx.FRAME_W, H = ctx.FRAME_H, a = Math.atan2(_arrV.y, _arrV.x), r = Math.min(W, H) * 0.34;
      const x = seen ? (_arrN.x + 1) * W / 2 : W / 2 + Math.cos(a) * r;
      const y = seen ? (1 - _arrN.y) * H / 2 : H / 2 - Math.sin(a) * r;
      el.classList.toggle('on', seen);
      el.style.transform = 'translate(' + x + 'px,' + y + 'px)';
      el.firstElementChild.style.transform = seen ? 'none' : 'rotate(' + (-a) + 'rad)';
    }
  }

  // ---- indicador legado do buraco negro desativado: v17 desenha chevron em "V" em #hudSym
  {
    const el = _holeArrowEl || (_holeArrowEl = document.getElementById('holeArrow'));
    if (el && el.style.display !== 'none') el.style.display = 'none';
  }

  // ---- efeitos de tela
  state.flash = Math.max(0, state.flash - dt * 2.6);
  state.hurt = Math.max(0, state.hurt - dt * 1.8);
  state.fade = damp(state.fade, 0, 3.2, dt);

  // ---- HUD
  if (playing) {
    if (lastHud.score !== state.score) { lastHud.score = state.score; ui.score.textContent = fmtScore(state.score); }
    const hp = Math.max(0, Math.round(state.hull));
    if (lastHud.hull !== hp) {
      lastHud.hull = hp;
      ui.hullBar.style.width = hp + '%';
      ui.hullVal.textContent = hp + '%';
      ui.hullBox.classList.toggle('low', hp <= 34);
    }
    const tTxt = fmtTime(state.run);
    if (lastHud.time !== tTxt) { lastHud.time = tTxt; ui.time.textContent = tTxt; }
    // barra de vida do chefe: visível só enquanto ele existir (o rótulo mostra o que a IA está fazendo)
    if (bossState.active) {
      const bHp = Math.max(0, Math.round((bossState.hp / bossState.maxHp) * 100));
      const bMode = BOSS_MODE_LABEL[bossState.mode] || 'ÓRBITA';
      const bKey = '1|' + bHp + '|' + bMode;
      if (lastHud.boss !== bKey) {
        lastHud.boss = bKey;
        ui.bossHud.classList.remove('hidden');
        ui.bossBar.style.width = bHp + '%';
        ui.bossVal.textContent = bHp + '%';
        if (ui.bossLabel) ui.bossLabel.textContent = 'NAVE INIMIGA — CHEFE · ' + bMode;
      }
    } else if (lastHud.boss !== '0') {
      lastHud.boss = '0';
      ui.bossHud.classList.add('hidden');
    }
    // a barra é a fração do máximo possível (com nitro); o número diz a velocidade na régua do jogo: % da luz
    // (a velocidade máxima é a orbital do horizonte daquele momento — ver A escala no manual)
    const pctLuz = 100 * Math.abs(ss.vel) * SHELL_R / C_US;
    const velKmS = Math.abs(ss.vel) * 27e4;               // 1 rad na casca = 270 mil km (7,5 u × 36 mil km)
    const velFrac = clamp(ss.vel / Math.max(1e-4, speedMax * NITRO_MUL), 0, 1) * 100;
    const vKey = pctLuz.toFixed(0) + '|' + velFrac.toFixed(0);
    if (lastHud.vel !== vKey) { lastHud.vel = vKey; ui.velBar.style.width = velFrac.toFixed(1) + '%'; ui.velVal.textContent = Math.round(pctLuz) + '% da luz · ' + Math.round(velKmS / 1000) + ' mil km/s'; }
    const bTxt = state.bombCD > 0 ? Math.ceil(state.bombCD) + 's' : 'BOMBA';
    if (lastHud.bomb !== bTxt) { lastHud.bomb = bTxt; ui.bomb.textContent = bTxt; ui.bomb.classList.toggle('cool', state.bombCD > 0); }
    const mTxt = state.missileCD > 0 ? Math.ceil(state.missileCD) + 's' : 'MÍSSIL';
    if (lastHud.missile !== mTxt) { lastHud.missile = mTxt; ui.missile.textContent = mTxt; ui.missile.classList.toggle('cool', state.missileCD > 0); }
    const nPct = Math.round(state.nitro * 100);
    const nKey = nPct + '|' + (state.nitroLock ? 1 : 0);
    if (lastHud.nitro !== nKey) {
      lastHud.nitro = nKey; ui.nitroBar.style.width = nPct + '%';
      ui.nitroVal.textContent = state.nitroLock ? 'AQUECIDO' : nPct + '%';
      ui.nitro.classList.toggle('empty', nPct < 10 || state.nitroLock);
      ui.nitroBox.classList.toggle('over', state.nitroLock);
    }
    const ntWarm = state.nitroHeat >= 0.5;
    if (lastHud.nitroWarm !== ntWarm) {
      lastHud.nitroWarm = ntWarm;
      ui.nitroBox.classList.toggle('warm', ntWarm && !state.nitroLock);
    }
    if (lastHud.nitroOn !== state.nitroOn) { lastHud.nitroOn = state.nitroOn; ui.nitro.classList.toggle('on', state.nitroOn); }
    const bPct = Math.round((1 - state.bombCD / BOMB_CD) * 100);
    if (lastHud.bombBar !== bPct) {
      lastHud.bombBar = bPct;
      ui.bombBar.style.width = bPct + '%';
      ui.bombVal.textContent = state.bombCD > 0 ? Math.ceil(state.bombCD) + 's' : 'PRONTA';
      ui.bombBox.classList.toggle('cool', state.bombCD > 0);
    }
    if (document.body.classList.contains('dev')) {
      const dTxt = 'FPS ' + realFps + ' · ' + perfEmaMs.toFixed(1) + ' ms · AST ' + ctx.asteroids.length + ' · PÓ ' + ctx.dust.length + ' · NITRO ' + Math.round(state.nitroHeat * 100) + '% · CANHÃO ' + Math.round(state.heat * 100) + '%';
      if (lastHud.dev !== dTxt) { lastHud.dev = dTxt; ui.devInfo.textContent = dTxt; }
    }
    const lim = shipState.lim, lb = $('limBox');
    lb.style.display = lim > 0.005 || shipState.auto ? '' : 'none';
    $('limBar').style.width = Math.round(lim * 100) + '%';
    $('limVal').textContent = shipState.auto ? 'PILOTO AUTOMÁTICO' : Math.round(lim * 100) + '%';
    lb.classList.toggle('over', !!shipState.auto);
    const hPct = Math.round(state.heat * 100);
    if (lastHud.heat !== hPct || lastHud.overheat !== state.overheat) {
      lastHud.heat = hPct; lastHud.overheat = state.overheat;
      ui.heatBar.style.width = hPct + '%';
      ui.heatVal.textContent = state.overheat ? 'SUPERAQUECIDO' : hPct + '%';
      ui.heatBox.classList.toggle('over', state.overheat);
    }
    if (state.combo >= 2) {
      ui.combo.textContent = 'COMBO ×' + state.combo + '  (+' + Math.round(state.combo * 12) + '%)';
      ui.combo.classList.add('on');
    } else ui.combo.classList.remove('on');
  }
}



  Object.assign(ctx, {
    R_FIXO,
    SPD_MAX,
    SPD_REF3,
    _bA,
    _bB,
    _bC,
    _bD,
    _bE,
    _bF,
    _bG,
    _bH,
    _bI,
    _d0,
    _lkAim,
    _mat,
    _v3a,
    _v3b,
    accelExp,
    addScore,
    addShake,
    advanceTutorialStep,
    isTutorialPaused,
    isAuthGateOpen: () => !!(authMgr && authMgr.isOpen()),
    isMpModalOpen: () => !!(mpMgr && mpMgr.isModalOpen()),
    isMpMatch: () => !!(mpMgr && mpMgr.isInMatch()),
    onLocalMpEvent: (ev, d) => { if (mpMgr && mpMgr.isInMatch()) mpMgr.sendEvent(ev, d); },
    astRadius,
    astRate,
    bossState,
    clamp,
    computeView,
    cycleCamView,
    cycleTarget,
    damp,
    dustContactR,
    fmtScore,
    gameOver,
    horizonFrac,
    levelUp,
    limitSizeF,
    objSizeF,
    openInfo,
    panFromWorld,
    spatialFromWorld,
    resetBossAI,
    rnd,
    setCamMode,
    shellR,
    shellSizeF,
    shipHalf,
    shipState,
    sk,
    slowF,
    speedF,
    startGameFaded,
    startVictoryDive,
    state,
    toast,
    toggleCamMode,
    toggleChase,
    toggleLock,
    toggleMute,
    toggleOrbit,
    togglePause,
    triggerHitstop,
    tryAutoFullscreen,
    ui,
    view,
    wscale,
  });
  Object.defineProperty(ctx, 'aimObj', { enumerable: true, configurable: true, get: () => aimObj, set: (v) => { aimObj = v; } });

  // Inicializa os subsistemas na ordem de dependência segura
  createRenderer(ctx);
  createEntities(ctx);
  computeView();
  _h0.set(0, 0, 1).applyQuaternion(ctx.disk.quaternion);
  _h0.addScaledVector(_d0, -_h0.dot(_d0)).normalize();
  updateSpawnBasis();
  shipState.head.copy(_spawnH);
  shipState.face.copy(_spawnH);
  createInput(ctx);
  ctx.canvas.addEventListener('wheel', (e) => {
    if (!state.camMode) return;
    e.preventDefault();
    state.cam.pos.addScaledVector(ctx.camera.getWorldDirection(new T.Vector3()), -e.deltaY * 0.02);
  }, { passive: false });
  state.sensors = true;
  document.body.classList.toggle('padoff', !ctx.isTouch);
  ctx.resize();

// opções que saíram da tela de jogo e foram para o menu de pausa
{
  const box = document.getElementById('pauseOpts');
  try { localStorage.removeItem('orbita_formato'); } catch (e) {}
  ['tiltBtn', 'invBtn', 'padBtn'].forEach((id) => { const el = document.getElementById(id); if (el) box.appendChild(el); });
  const fsBtn = document.getElementById('fsBtn');
  const authFsBtn = document.getElementById('authFsBtn');
  const menuFsBtn = document.getElementById('menuFsBtn');
  const fsCornerBtns = [authFsBtn, menuFsBtn].filter(Boolean);
  const fsAtivo = () => !!(document.fullscreenElement || document.webkitFullscreenElement);
  let fsResizeTimer = 0;
  let fsErrTimer = 0;
  const fsSync = (doResize) => {
    const ativo = fsAtivo();
    const lbl = ativo ? 'Sair da tela cheia' : 'Entrar em tela cheia';
    document.body.classList.toggle('fs', ativo);
    if (fsBtn) {
      clearTimeout(fsErrTimer);
      fsBtn.textContent = ativo ? '⛶ SAIR DA TELA CHEIA' : '⛶ TELA CHEIA';
      fsBtn.setAttribute('aria-pressed', String(ativo));
      fsBtn.title = lbl;
    }
    for (let i = 0; i < fsCornerBtns.length; i++) {
      const b = fsCornerBtns[i];
      b.setAttribute('aria-pressed', String(ativo));
      b.title = lbl;
      b.setAttribute('aria-label', lbl);
    }
    if (doResize) {
      ctx.resize();
      clearTimeout(fsResizeTimer);
      fsResizeTimer = setTimeout(ctx.resize, 120);
    }
  };
  const fsFalhou = () => {
    if (fsBtn) fsBtn.textContent = '⛶ TELA CHEIA INDISPONÍVEL';
    for (let i = 0; i < fsCornerBtns.length; i++) {
      fsCornerBtns[i].title = 'Tela cheia indisponível';
      fsCornerBtns[i].setAttribute('aria-label', 'Tela cheia indisponível');
    }
    clearTimeout(fsErrTimer);
    fsErrTimer = setTimeout(() => fsSync(false), 2200);
  };
  const toggleFullscreen = (ev) => {
    if (ev && ev.currentTarget && typeof ev.currentTarget.blur === 'function') ev.currentTarget.blur();
    if (fsBtn) fsBtn.blur();
    try {
      if (fsAtivo()) {
        const sair = document.exitFullscreen || document.webkitExitFullscreen;
        if (!sair) { fsFalhou(); return; }
        const p = sair.call(document);
        if (p && typeof p.catch === 'function') p.catch(fsFalhou);
      } else {
        const de = document.documentElement;
        const entrar = de.requestFullscreen || de.webkitRequestFullscreen;
        if (!entrar) { fsFalhou(); return; }
        const p = entrar === de.requestFullscreen ? entrar.call(de, { navigationUI: 'hide' }) : entrar.call(de);
        if (p && typeof p.catch === 'function') p.catch(fsFalhou);
      }
    } catch (err) {
      fsFalhou();
    }
  };
  if (fsBtn) fsBtn.addEventListener('click', toggleFullscreen);
  for (let i = 0; i < fsCornerBtns.length; i++) {
    fsCornerBtns[i].addEventListener('click', toggleFullscreen);
  }
  ['fullscreenchange', 'webkitfullscreenchange'].forEach((ev) => document.addEventListener(ev, () => fsSync(true)));
  fsSync(false);
  // ---- atmosfera (só visual): mais concentrada no buraco negro e dissipando suavemente até a casca-limite externa
  const ATM_H = 16.0;                                // altura de escala ampliada para envolver suavemente as 30 cascas
  const ATM_TOPO = SHELL_R * view.ns * LIMIT_OUT;    // exatamente até a última casca-limite externa (13 × 7,5 = 97,5 u)
  const atmMat = new T.ShaderMaterial({
    uniforms: { uRh: { value: 3.4 }, uRo: { value: ATM_TOPO }, uH: { value: ATM_H }, uK: { value: 0.014 } },
    vertexShader: 'varying vec3 vW; void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
    fragmentShader: [
      'uniform float uRh, uRo, uH, uK; varying vec3 vW;',
      'void main(){',
      '  vec3 d = normalize(vW - cameraPosition);',
      '  float b = dot(cameraPosition, d), c = dot(cameraPosition, cameraPosition);',
      '  float ho = b * b - c + uRo * uRo; if (ho <= 0.0) discard;',
      '  float t0 = max(0.0, -b - sqrt(ho)), t1 = -b + sqrt(ho);',
      '  float hi = b * b - c + uRh * uRh;',                       // o buraco negro tapa o que está atrás
      '  if (hi > 0.0 && -b - sqrt(hi) > 0.0) t1 = min(t1, -b - sqrt(hi));',
      '  if (t1 <= t0) discard;',
      '  float tc = -b, h = max(uRh, sqrt(max(0.0, c - b * b)));',
      '  float u0 = atan((t0 - tc) / h), du = (atan((t1 - tc) / h) - u0) / 8.0, soma = 0.0;',
      '  for (int i = 0; i < 8; i++) {',
      '    float u = u0 + du * (float(i) + 0.5), cu = cos(u);',
      '    vec3 p = cameraPosition + d * (tc + h * tan(u));',
      '    float alt = max(0.0, length(p) - uRh);',
      '    float resto = clamp(1.0 - alt / max(0.001, uRo - uRh), 0.0, 1.0);',   // zera suavemente na casca-limite externa
      '    float dens = exp(-alt / uH) * resto + 0.28 * pow(resto, 1.35);',
      '    soma += dens * h * du / (cu * cu);',
      '  }',
      '  float a = 1.0 - exp(-uK * soma);',
      '  vec3 cor = mix(vec3(0.08, 0.32, 0.70), vec3(0.28, 0.76, 0.98), a);',
      '  gl_FragColor = vec4(cor, a * 0.45);',
      '}'].join('\n'),
    side: T.BackSide, transparent: true, depthWrite: false, depthTest: true, blending: T.AdditiveBlending,
  });
  const atm = new T.Mesh(new T.SphereGeometry(1, 48, 32), atmMat);
  atm.frustumCulled = false; atm.renderOrder = -5;
  ctx.scene.add(atm);
  const ATM_NIVEIS = [['DESLIGADA', 0], ['LEVE', 0.014], ['FORTE', 0.030]];
  let atmN = 1;
  try { const v = localStorage.getItem('orbita_atmosfera'); if (v !== null && ATM_NIVEIS[+v]) atmN = +v; } catch (e) {}
  const atmBtn = document.createElement('button');
  atmBtn.type = 'button'; atmBtn.id = 'atmBtn'; atmBtn.style.gridColumn = '1 / -1';
  box.appendChild(atmBtn);
  if (fsBtn) box.appendChild(fsBtn);
  const atmAplica = () => {
    const rh = R_FIXO * view.ns;
    const ro = SHELL_R * view.ns * LIMIT_OUT;
    atmMat.uniforms.uRh.value = rh;
    atmMat.uniforms.uRo.value = ro;
    atm.scale.setScalar(ro * 1.02);
    atmMat.uniforms.uK.value = ATM_NIVEIS[atmN][1];
    atm.visible = atmN > 0;
    atmBtn.textContent = 'ATMOSFERA: ' + ATM_NIVEIS[atmN][0];
    ctx.atmInfo = { rh, ro, scaleH: ATM_H, limitOut: ro, level: ATM_NIVEIS[atmN][0] };
  };
  atmBtn.addEventListener('click', () => {
    atmN = (atmN + 1) % ATM_NIVEIS.length;
    try { localStorage.setItem('orbita_atmosfera', String(atmN)); } catch (e) {}
    atmBtn.blur(); atmAplica();
  });
  atmAplica();
}

function togglePause() {
  if (state.camMode) { setCamMode(false); return; }
  if (state.mode === 'playing') setMode('paused');
  else if (state.mode === 'paused') setMode('playing');
}

function toggleMute() {
  Sound.setMuted(!Sound.isMuted());
  ui.muteBtn.textContent = Sound.isMuted() ? '✕' : '♪';
  ui.muteBtn.style.color = Sound.isMuted() ? '#ff8a6a' : '';
}


// Medidor discreto de FPS e frame-time (visível somente quando body.dev está ativo via botão INFO)
const perfMeterEl = document.getElementById('perfMeter');
let perfLastNow = performance.now();
let perfLastDraw = 0;

let qAcc = 0, qFrames = 0;
function loop() {
  requestAnimationFrame(loop);
  const _now = performance.now();
  const _frameMs = Math.max(0.1, _now - perfLastNow);
  perfLastNow = _now;
  perfEmaMs = perfEmaMs + (Math.min(250, _frameMs) - perfEmaMs) * PERF_METER_CFG.emaAlpha;
  realFps = Math.round(1000 / Math.max(1, perfEmaMs));
  if (perfMeterEl && document.body.classList.contains('dev') && (_now - perfLastDraw >= PERF_METER_CFG.updateIntervalMs)) {
    perfLastDraw = _now;
    perfMeterEl.textContent = realFps + ' FPS · ' + perfEmaMs.toFixed(1) + ' ms';
    perfMeterEl.className = realFps >= 50 ? 'ok' : (realFps >= 30 ? 'warn' : 'low');
  }
  const raw = clock.getDelta();
  const dt = Math.min(0.05, raw);
  // qualidade adaptativa: convergência rápida se o FPS cair severamente (<22), ajuste suave abaixo de 40
  qAcc += raw; qFrames++;
  if (qAcc > 0.6) {
    const fps = qFrames / qAcc;
    if (fps < 22 && ctx.qScale > 0.55) {
      qAcc = 0; qFrames = 0;
      ctx.qScale = Math.max(0.55, ctx.qScale * 0.7);
      ctx.resize();
    } else if (qAcc > 1.2) {
      qAcc = 0; qFrames = 0;
      if (fps < 40 && ctx.qScale > 0.55) {
        ctx.qScale = Math.max(0.55, ctx.qScale * 0.8);
        ctx.resize();
      }
    }
  }
  ctx.pollPad();
  const tutFrozen = state.mode === 'playing' && state.tutorial && tutState.paused;
  if (state.mode !== 'paused') {
    if (!tutFrozen) {
      let simDt = dt;
      if (state.hitstop > 0) {
        state.hitstop = Math.max(0, state.hitstop - dt);
        simDt = dt * VFX_CFG.hitstop.slowScale;
      }
      update(simDt);
    }
    if (state.mode === 'playing' && state.tutorial) updateTutorialGuide(dt);
  }
  if (state.camMode) applyCamMode();
  ctx.render();
}

/* ---------- tela cheia automática silenciosa (sem botão extra) ---------- */
let autoFsTried = false;
function tryAutoFullscreen() {
  if (autoFsTried) return;
  autoFsTried = true;
  try {
    if (document.fullscreenElement || document.webkitFullscreenElement) return;
    const de = document.documentElement;
    const fn = de.requestFullscreen || de.webkitRequestFullscreen;
    if (!fn) return;
    const p = fn === de.requestFullscreen ? fn.call(de, { navigationUI: 'hide' }) : fn.call(de);
    if (p && typeof p.catch === 'function') p.catch(() => {});
  } catch (err) { /* navegador bloqueou ou não suporta */ }
}

/* ---------- botões e feedback audiovisual de UI (v19) ---------- */
const UI_BTN_SEL = '.btn:not([data-ui="manual"]), #authGate button:not([data-ui="manual"]), #mpModal button:not([data-ui="manual"]), #pauseOpts > button, #utils button, #devPanel button, #tutorialBar button, #tutCard button';
const _uiFlashTimers = new WeakMap();
function triggerUiFx(el, kind) {
  const k = kind || 'click';
  if (k === 'hover') {
    Sound.ui_hover();
    return;
  }
  Sound.init();
  Sound.ui(k);
  if (el && el.classList) {
    el.classList.remove('ui-flash');
    void el.offsetWidth;
    el.classList.add('ui-flash');
    const prevT = _uiFlashTimers.get(el);
    if (prevT) clearTimeout(prevT);
    _uiFlashTimers.set(el, setTimeout(() => {
      el.classList.remove('ui-flash');
      _uiFlashTimers.delete(el);
    }, 300));
  }
  if (ctx.haptic) ctx.haptic('ui');
}
ctx.triggerUiFx = triggerUiFx;

document.addEventListener('pointerenter', (e) => {
  if (e.pointerType !== 'mouse' || !(e.target instanceof Element)) return;
  const btn = e.target.closest(UI_BTN_SEL);
  if (btn) Sound.ui_hover();
}, { capture: true, passive: true });

document.addEventListener('click', (e) => {
  if (!(e.target instanceof Element)) return;
  const btn = e.target.closest(UI_BTN_SEL);
  if (!btn) return;
  let kind = 'click';
  if (btn.dataset.ui === 'start') kind = 'start';
  else if (btn.dataset.ui === 'cancel') kind = 'cancel';
  else if (btn.id === 'cfgBtn') {
    const cp = document.getElementById('cfgPanel');
    if (cp && cp.classList.contains('on')) kind = 'cancel';
  } else if (btn.id === 'helpBtn') {
    const hp = document.getElementById('helpPanel');
    if (hp && hp.classList.contains('on')) kind = 'cancel';
  }
  triggerUiFx(btn, kind);
}, { capture: true });

$('startBtn').addEventListener('click', () => { tryAutoFullscreen(); startGameFaded(); });
{ const tb = document.getElementById('tutorialBtn'); if (tb) tb.addEventListener('click', () => { tryAutoFullscreen(); startTutorialFaded(); }); }
{ const ts = document.getElementById('tutSkipBtn'); if (ts) ts.addEventListener('click', () => { skipTutorialGuide(); ts.blur(); }); }
{ const tt = document.getElementById('tutTakeoverBtn'); if (tt) tt.addEventListener('click', () => { exitTutorialTakeover(); tt.blur(); }); }
{ const tm = document.getElementById('tutMenuBtn'); if (tm) tm.addEventListener('click', () => { returnToMenu(); tm.blur(); }); }
{
  const tn = document.getElementById('tutNextBtn');
  if (tn) tn.addEventListener('click', (e) => { e.stopPropagation(); advanceTutorialStep(); tn.blur(); });
  const to = document.getElementById('tutOverlay');
  if (to) to.addEventListener('click', (e) => {
    if (tutState.paused && !e.target.closest('#tutCard')) advanceTutorialStep();
  });
  window.addEventListener('resize', () => {
    if (!tutState.paused || !ensureTutDom()) return;
    const step = TUTORIAL_STEPS[tutState.stepIdx];
    if (!step) return;
    const W = window.innerWidth || ctx.FRAME_W || 414;
    const H = window.innerHeight || ctx.FRAME_H || 896;
    resolveTutorialTarget(step, W, H);
    layoutTutorialCard(W, H);
    drawTutorialOverlay();
  });
}
{ const cb = document.getElementById('camBtn'); if (cb) cb.addEventListener('click', () => { cycleCamView(); cb.blur(); }); }
{
  const b3 = document.getElementById('btn3Btn');
  if (b3) b3.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    e.stopPropagation();
    Sound.init();
    triggerUiFx(b3, 'click');
    cycleCamView();
  }, { passive: false });
}
function openInfo(open) {
  const ie = document.getElementById('info');
  ie.classList.toggle('hidden', !open);
  ui.menu.classList.toggle('hidden', open);
  document.body.classList.toggle('info-open', open);
  if (open) ie.querySelector('.info-scroll').scrollTop = 0;
}
$('infoBtn').addEventListener('click', () => openInfo(true));
$('infoBack').addEventListener('click', () => openInfo(false));
{
  const cc = document.getElementById('cfgClose');
  if (cc) cc.addEventListener('click', () => {
    const cp = document.getElementById('cfgPanel');
    const cb = document.getElementById('cfgBtn');
    if (cp) cp.classList.remove('on');
    if (cb) cb.setAttribute('aria-expanded', 'false');
    cc.blur();
  });
}
$('againBtn').addEventListener('click', () => {
  if (mpMgr && (mpMgr.isMatchEnded() || mpMgr.isInRoom())) {
    const againEl = $('againBtn');
    if (againEl) againEl.disabled = true;
    if (ui.overMpStatus) {
      ui.overMpStatus.classList.remove('hidden');
      ui.overMpStatus.textContent = 'Aguardando adversário aceitar revanche...';
    }
    mpMgr.requestRematch();
    return;
  }
  tryAutoFullscreen();
  startGameFaded();
});
if (ui.overMenuBtn) ui.overMenuBtn.addEventListener('click', () => { ui.overMenuBtn.blur(); returnToMenu(); });
$('resumeBtn').addEventListener('click', () => setMode('playing'));
ui.muteBtn.addEventListener('click', toggleMute);
{ const pb = document.getElementById('pauseBtn'); if (pb) pb.addEventListener('click', () => { togglePause(); pb.blur(); }); }
document.addEventListener('visibilitychange', () => { if (document.hidden && state.mode === 'playing') setMode('paused'); });

/* ---------- autenticação e perfil de piloto (v22) ---------- */
function syncPilotChip(prof) {
  const chip = document.getElementById('pilotChip');
  if (!chip) return;
  if (!prof) {
    chip.textContent = 'PILOTO CONVIDADO';
    return;
  }
  const sym = prof.gender === 'F' ? '♀' : '♂';
  const name = String(prof.displayName || 'PILOTO').toUpperCase();
  chip.textContent = `${sym} ${name}`;
}
authMgr = createAuthManager({
  Sound,
  triggerUiFx,
  onSessionReady(prof) {
    if (prof && prof.mode === 'firebase') {
      state.best = Math.max(0, Number(prof.bestScore) || 0);
    } else if (prof) {
      state.best = Math.max(state.best, Number(prof.bestScore) || 0);
    }
    ui.bestMenu.textContent = fmtScore(state.best);
    if (ctx.setPilotGender) ctx.setPilotGender(prof && prof.gender === 'F' ? 'F' : 'M');
    syncPilotChip(prof);
    setMode('menu');
  },
  onProfileSync(prof) {
    if (prof) {
      state.best = Math.max(state.best, Number(prof.bestScore) || 0);
      ui.bestMenu.textContent = fmtScore(state.best);
      if (ctx.setPilotGender) ctx.setPilotGender(prof.gender === 'F' ? 'F' : 'M');
      syncPilotChip(prof);
    }
  },
  onSignOut() {
    stopTutorialGuide();
    if (mpMgr && mpMgr.isInRoom()) mpMgr.leaveRoom(true);
    if (mpMgr && mpMgr.isModalOpen()) mpMgr.closeModal();
    updateSpawnBasis();
    syncArenaTeamPalettes();
    if (ctx.setPilotGender) ctx.setPilotGender('M');
    state.tutorial = false;
    ctx.setCfg(false);
    syncPilotChip(null);
    setMode('menu');
  },
});

/* ---------- Multiplayer 2P via WebSockets (v24) ---------- */
const _mpTxRef = {
  ship: null, remoteShip: null, updatePlasmaExhaust: null,
  drawS: 1, time: 0, vel: 0, hull: 100, nitro: 100, score: 0, firing: false, inIntro: false,
};
mpMgr = createMultiplayerManager({
  Sound,
  triggerUiFx,
  getPlayerInfo() {
    const prof = authMgr ? authMgr.getProfile() : null;
    if (!prof) return { name: 'PILOTO', gender: 'M' };
    return {
      name: prof.sessionTag || prof.displayName || 'PILOTO',
      gender: prof.gender === 'F' ? 'F' : 'M',
    };
  },
  onMatchStart() {
    tryAutoFullscreen();
    stopTutorialGuide();
    state.tutorial = false;
    state.hull = 100;
    state.invuln = 0;
    ui.over.classList.remove('over-win', 'pending');
    const againEl = $('againBtn');
    if (againEl) { againEl.disabled = false; againEl.textContent = 'Revanche'; }
    if (ui.overMenuBtn) ui.overMenuBtn.classList.add('hidden');
    if (ui.overMpStatus) { ui.overMpStatus.classList.add('hidden'); ui.overMpStatus.textContent = ''; }
    updateSpawnBasis();
    syncArenaTeamPalettes();
    startGame();
    curtainTo(0, 420);
  },
  onPeerEvent(msg) {
    if (msg.ev === 'fire' || msg.ev === 'missile' || msg.ev === 'bomb' || msg.ev === 'fx') {
      if (state.mode === 'playing' || state.mode === 'intro' || state.mode === 'paused') {
        ctx.spawnRemoteShot(msg.ev, msg.d);
      }
      return;
    }
    if (msg.ev === 'damage') {
      if (ctx.remoteShip && ctx.remoteShip.visible) {
        const peerFlash = ctx.remoteShip.userData.team === 'blue' ? 0x56d8ff : 0xff4a38;
        ctx.spawnThermalFlash(ctx.remoteShip.position, 1.2 * wscale(), 0.78, peerFlash);
      }
      return;
    }
    if (msg.ev === 'gameover') {
      if (state.mode === 'playing' || state.mode === 'intro' || state.mode === 'paused') {
        if (ctx.remoteShip && ctx.remoteShip.visible) {
          ctx.spawnRemoteExplosion(ctx.remoteShip.position, true, ctx.remoteShip.userData.team);
          ctx.remoteShip.visible = false;
        }
        gameOver('mp_win');
      }
    }
  },
  onRematchStatus(msg) {
    if (!ui.overMpStatus) return;
    ui.overMpStatus.classList.remove('hidden');
    if (msg && msg.from && mpMgr && msg.from === mpMgr.getState().mySlot) {
      ui.overMpStatus.textContent = 'Aguardando adversário aceitar revanche...';
    } else {
      ui.overMpStatus.textContent = 'Adversário pronto para revanche!';
    }
  },
  onPeerLeft(info) {
    if (ctx.remoteShip) ctx.remoteShip.visible = false;
    syncArenaTeamPalettes();
    if (state.mode === 'playing') {
      toast('ADVERSÁRIO SAIU', info && info.disconnected ? 'CONEXÃO ENCERRADA' : 'SALA 1/2');
    } else if (state.mode === 'over' && ui.overMpStatus) {
      ui.overMpStatus.classList.remove('hidden');
      ui.overMpStatus.textContent = 'Adversário saiu da sala.';
      const againEl = $('againBtn');
      if (againEl) againEl.disabled = true;
    }
  },
  onReturnMenu() {
    setMode('menu');
  },
});
{
  const mpBtn = document.getElementById('mpBtn');
  if (mpBtn) mpBtn.addEventListener('click', () => { mpBtn.blur(); mpMgr.openModal(); });
}

{
  const ml = document.getElementById('menuLogoutBtn');
  if (ml) ml.addEventListener('click', () => { ml.blur(); authMgr.signOutSession(); });
  const cl = document.getElementById('cfgLogoutBtn');
  if (cl) cl.addEventListener('click', () => {
    cl.blur();
    const cp = document.getElementById('cfgPanel');
    const cb = document.getElementById('cfgBtn');
    if (cp) cp.classList.remove('on');
    if (cb) cb.setAttribute('aria-expanded', 'false');
    authMgr.signOutSession();
  });
}

/* ---------- inicialização ---------- */
state.kills = 0;
spawnInitialField();                                      // o campo da tela inicial é o mesmo que a partida usa
for (let i = 0; i < 44; i++) { ctx.spawnDust(); if (ctx.dust.length) ctx.dust[ctx.dust.length - 1].born = state.time - 1; }
setMode('menu');
loop();
/* a tela inicial aparece em esmaecimento: a cortina começa preta e clareia sobre o campo já rodando */
requestAnimationFrame(() => requestAnimationFrame(() => curtainTo(0, 900)));

// ganchos para teste automatizado
window.__HORIZONTE__ = {
  ripple: ctx.ripple, gameOver,
  state, shipState, asteroids: ctx.asteroids, input: ctx.input, bullets: ctx.bullets, ship: ctx.ship, camera: ctx.camera, startGame, setMode,
  spawnAsteroid: ctx.spawnAsteroid, addScore, addShake, triggerHitstop, panFromWorld, spatialFromWorld, AUDIO_CFG, HUD_CFG, getHudSymbology: () => _hudSymState, drawAim, triggerUiFx, Sound, useBomb: ctx.useBomb, damageShip: ctx.damageShip, fireBullet: ctx.fireBullet, fireMissile: ctx.fireMissile, missiles: ctx.missiles, toggleNitro: ctx.toggleNitro,
  emitParticle: ctx.emitParticle, emitVacuumDust: ctx.emitVacuumDust, spawnGrains: ctx.spawnGrains,
  spawnThermalFlash: ctx.spawnThermalFlash, spawnShockwave: ctx.spawnShockwave, spawnRockCollisionVfx: ctx.spawnRockCollisionVfx, getVfxCounts: ctx.getVfxCounts, removeAsteroid: ctx.removeAsteroid,
  get qScale() { return ctx.qScale; }, set qScale(v) { ctx.qScale = v; ctx.resize(); },
  get shipPos() { return ctx.ship.position.clone(); },
  get bulletCount() { return ctx.bullets.filter((b) => b.alive).length; },
  findTarget, unbind: ctx.unbind, grains: ctx.grains, toggleOrbit, toggleLock, toggleChase, lockCandidate, cycleTarget, pad: ctx.pad, pollPad: ctx.pollPad,
  cycleCamView, startTutorialFaded, exitTutorialTakeover, returnToMenu, endIntro,
  getTutorialState, triggerTutorialStep: enterTutorialStep, advanceTutorialStep, skipTutorialGuide, TUTORIAL_STEPS,
  getDiffDustCount: ctx.getDiffDustCount, diffShellMesh: ctx.diffShellMesh, DIFF_SHELL_CFG,
  BH_ZONE_CFG, disk: ctx.disk, photonRing: ctx.photonRing, bhFatalR, bhCritR,
  cockpitGroup: ctx.ship.userData.cockpitGroup, pilotAnchor: ctx.ship.userData.pilotAnchor,
  cockpitRig: ctx.cockpitRig, pilotExternalGroup: ctx.pilotExternalGroup,
  setPilotGender: ctx.setPilotGender, SHIP_REF_DIMS,
  auth: authMgr,
  mp: mpMgr,
  remoteShip: ctx.remoteShip,
  remoteTarget,
  bossBullets: ctx.bossBullets,
  spawnRemoteShot: ctx.spawnRemoteShot,
  spawnRemoteExplosion: ctx.spawnRemoteExplosion,
  applyShipTeamPalette: ctx.applyShipTeamPalette,
  syncArenaTeamPalettes,
  getSpawnBasis: () => ({ d: _spawnD.clone(), h: _spawnH.clone(), d0: _d0.clone() }),
  START_SHELL,
  shellR,
  getOffscreenNear3: () => _offAst3,
  get particleCount() { return ctx.getParticleCount(); },
  get grainCount() { return ctx.getGrainCount(); },
  getPerfStats() {
    const ri = ctx.renderer.info;
    const ss = ctx.sceneStats || ri.render;
    return {
      fps: realFps,
      frameMs: Number(perfEmaMs.toFixed(2)),
      qScale: Number(ctx.qScale.toFixed(3)),
      calls: ss.calls,
      triangles: ss.triangles,
      lines: ss.lines,
      points: ss.points,
      geometries: ri.memory.geometries,
      textures: ri.memory.textures,
      programs: ri.programs ? ri.programs.length : 0,
      particleCount: ctx.getParticleCount(),
      grainCount: ctx.getGrainCount(),
      asteroids: ctx.asteroids.length,
      dust: ctx.dust.length,
      hasIBL: !!(ctx.scene && ctx.scene.environment),
      astInstancedBatches: ctx.astInstMeshes ? ctx.astInstMeshes.length : 0,
      motionBlurUniform: ctx.getVfxDebug ? Number(ctx.getVfxDebug().motionBlur.toFixed(5)) : 0,
      starCount: ctx.starCounts ? ctx.starCounts.total : 0,
      atmRadius: ctx.atmInfo ? ctx.atmInfo.ro : 0,
    };
  },
  killAll() { for (let i = ctx.asteroids.length - 1; i >= 0; i--) { state.kills++; addScore(25); ctx.removeAsteroid(i, true); } },
  dust: ctx.dust, decor: ctx.decor, hitAsteroid: ctx.hitAsteroid, splitAsteroid: ctx.splitAsteroid, collideAsteroids: ctx.collideAsteroids, AST_TIERS, PHYSICS_CFG, getAsteroidVel: ctx.getAsteroidVel, updateAsteroids: ctx.updateAsteroids, spawnDust: ctx.spawnDust, dustBurst: ctx.dustBurst,
  spawnRadialAsteroid: ctx.spawnRadialAsteroid, consumeAsteroid: ctx.consumeAsteroid, astRadius, dustRadius, dustContactR, limitSizeF, horizonFrac, LIMIT_OUT, collideDust: ctx.collideDust, toggleShells: ctx.toggleShells, astShellWires: ctx.astShellWires, holeShellWire: ctx.holeShellWire, setCamMode, toggleCamMode, SHELL_DEV: ctx.SHELL_DEV, applyShellDevHighlight: ctx.applyShellDevHighlight,
  devSummonEnemy: ctx.devSummonEnemy, setDevMode: ctx.setDevMode, togglePause,
  get dustCount() { return ctx.dust.length; },
  tierCount(t) { let n = 0; for (const a of ctx.asteroids) if (a.tier === t) n++; return n; },
  spawnBehind() { ctx.spawnAsteroid(false); },
  bossState, bossBullets: ctx.bossBullets, spawnBoss: ctx.spawnBoss, hitBoss: ctx.hitBoss, clearBoss: ctx.clearBoss, updateBoss: ctx.updateBoss, updateBossBullets: ctx.updateBossBullets, updateBullets: ctx.updateBullets, fireBossBullet: ctx.fireBossBullet, fireBossSeeker: ctx.fireBossSeeker, resetBossAI,
};

// Registro seguro do Service Worker offline-first (Fase 4/6: atualização imediata PWA / TWA)
if (
  typeof navigator !== 'undefined' &&
  'serviceWorker' in navigator &&
  typeof location !== 'undefined' &&
  (location.protocol === 'https:' || location.protocol === 'http:')
) {
  const hadController = !!navigator.serviceWorker.controller;
  let swReloaded = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController || swReloaded) return;
    swReloaded = true;
    location.reload();
  });
  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register('./service-worker.js', { scope: './', updateViaCache: 'none' })
      .then((reg) => {
        reg.update().catch(() => {});
        document.addEventListener('visibilitychange', () => {
          if (document.visibilityState === 'visible') reg.update().catch(() => {});
        });
      })
      .catch(() => {});
  });
}

})();
