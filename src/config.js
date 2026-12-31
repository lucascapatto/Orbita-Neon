// Órbita Neon — Configurações e constantes globais (Fase 1: modularização)
// Todos os valores abaixo foram extraídos fielmente de Orbita_Neon_v111_teste.html
// para garantir 100% de paridade na jogabilidade, física, colisões e IA.

export const TAU = Math.PI * 2;
export const MAX_SCORE = 999999;                       // teto da pontuação (seis dígitos)
export const LEVELS = 5;                               // estágios de dificuldade ao longo da pontuação máxima (nível 5 = massa máxima)
/* escala da nave em relação ao buraco negro: a nave encolhe de novo (0,46 → 0,30). Com a velocidade que
   ela voa agora, um casco menor no quadro faz a velocidade parecer o que é: ~25% da altura da tela e
   1/58 da volta da casca no tamanho máximo. */
export const SHIP_BASE = 0.62;      // escala antiga (referência física)
export const SHIP_SCALE = 0.115;    // v27: multiplicador único (1 unidade local = 1 metro real → 12.0 × 8.4 × 3.2 m)
export const SHIP_K = 0.30 / SHIP_BASE;   // preserva 100% da física, sk() e distância de câmera em 3ª pessoa
export const SHIP_REF_DIMS = {
  length: 12.0,
  wingspan: 8.4,
  height: 3.2,
  cockpitLen: 2.8,
  cockpitInnerW: 1.05,
  pilotHeightM: 1.75,
  pilotHeightF: 1.65,
  eyeAboveSeat: 0.78,
  eyeAboveDash: 0.15,
  eyeToDash: 0.55,
  stickToThrottle: 0.70,
};
/* escala realista: o buraco negro é pequeno em 0 pontos (raio 0,3) e cresce até 5,2 na pontuação máxima;
   a nave, os asteroides, os tiros e tudo o que voa encolhem na mesma proporção (wscale), e a velocidade
   máxima da nave passa a ser a velocidade de uma órbita circular real na casca: v = c·√(R/(2·casca)). */
export const R_MIN = 0.3;            // raio do horizonte com 0 pontos (≈ 26 px de raio na tela em 900p)
export const HOLE_K = 0.68;          // buraco negro menor (1 = tamanho antigo)
export const R_MAX = 5.2 * HOLE_K;            // raio do horizonte com a pontuação máxima
/* régua do jogo: uma miniatura em escala do Sagitário A* — 1 unidade = 36.000 km (o Sgr A* de verdade é 118×
   maior). As proporções são as mesmas (horizonte 0,3–5,2 u, casca 7,5 u), então os % da luz são os mesmos; o que
   muda é o tamanho: a volta na casca leva 40 s com o horizonte pequeno e 9,6 s no máximo. */
export const C_US = 8.32757;         // velocidade da luz em unidades por segundo (299.792 km/s ÷ 36.000 km/u)
export const MATCH_TIME = 3600;                        // teto do relógio: 60 minutos

// Nave, céu e partículas
export const SKY_R = 780;
export const INFALL_N = 300;
export const SHIP_TAIL = 5.65;     // v27: distância do centro ao escapamento traseiro (m)
export const SHIP_TAIL_X = 0;      // propulsor principal central
export const SHIP_W = 8.4;         // v27: envergadura real do modelo (m)
export const SHIP_H = 3.2;         // v27: altura total real do modelo (m)
export const P_MAX = 1400;
export const PUFF_MAX = 16;
export const GRAIN_MAX = 300;

// Asteroides, cascas e poeira
export const AST_MAX = 260;
export const DUST_MAX = 260;         // poeira: objeto de cena, sem dano, com limite próprio (comporta também a casca expansiva v17)
export const AST_SHELLS = [1];               // só a casca da nave no meio
export const LIMIT_OUT = 13;                 // casca-limite externa (× o raio da casca da nave): gera e destrói o que a toca
export const DUST_SIZE = 0.034;              // raio (na casca) do "tamanho de poeira": o tamanho de um objeto nos limites
export const DUST_CONTACT = 0.075;           // raio de contato mínimo da poeira nas colisões (maior que o desenho, para elas se tocarem)
export const AST_TIERS = {           // grande parte em dois médios; cada médio parte em dois pequenos
  big:   { r: 0.78, hp: 3, score: 500, next: ['med', 'med', 'small', 'small'] },
  med:   { r: 0.52, hp: 2, score: 300, next: ['small', 'small', 'small'] },
  small: { r: 0.32, hp: 1, score: 200, next: null },
};
export const ALT_LEVELS = 30;
export const LEVEL_SHELLS = Array.from({ length: ALT_LEVELS - 1 }, (_, i) => 1 + (i + 1) * (LIMIT_OUT - 1) / ALT_LEVELS);
export const START_SHELL = LEVEL_SHELLS[LEVEL_SHELLS.length - 1];   // camada 10 (a dos asteroides é a 1)
export const AST_BOUNCE = 0.25;   // quanto a rocha devolve da batida (0 = não quica, 1 = bola de bilhar)

// Projéteis, armas e chefe
export const BULLET_MAX = 96;
export const BOSS_BULLET_MAX = 36;
export const BOSS_HP_MAX = 100;
export const BOSS_BULLET_DMG = 14;
// ---- inteligência própria do chefe: recursos e desgaste dele
export const BOSS_SPEED = 1.0;             // velocidade máxima do chefe (× a sua): as duas naves são iguais
export const BOSS_TRANSIT_R = 1.0;         // acima de ~57° de distância (CAÇA) ele vem em velocidade de trânsito…
export const BOSS_TRANSIT_MUL = 1.5;       // …1,5× a de combate: entra logo na luta quando nasce do outro lado
export const BOSS_SPAWN_INVULN = 2.0;      // ao nascer atrás do buraco negro, atravessa a nuvem de pedras sem tomar dano
export const BOSS_TURN = 1.15;             // agilidade de curva: a mesma da sua nave (× sqrt(sizeF))
export const BOSS_HULL_DESGASTE = 0;       // casco avariado NÃO tira velocidade (as naves são iguais)
export const BOSS_BURST_MIN = 4, BOSS_BURST_MAX = 6;   // tiros por rajada do canhão
export const BOSS_BURST_GAP = 0.20;        // intervalo entre tiros: o mesmo do seu canhão (state.fireCD = 0.20)
export const BOSS_GUN_HEAT = 0.07;         // calor do canhão por tiro — o mesmo do seu (HEAT_SHOT)
export const BOSS_GUN_COOL = 0.35, BOSS_GUN_LOCK_COOL = 0.48, BOSS_GUN_RESUME = 0.30;   // iguais às do seu canhão
export const BOSS_NITRO_MUL = 1.6;         // o mesmo nitro que o seu (NITRO_MUL)
export const BOSS_NITRO_TIME = 2.4;        // carga cheia em segundos de nitro ligado (igual ao seu)
export const BOSS_NITRO_RECHARGE = 5.5;    // recarga completa (s) — igual à sua
export const BOSS_NITRO_HEAT = 0.4167;     // calor por segundo de nitro (1 = superaquece e trava) — 1 / 2,4 como o seu
export const BOSS_NITRO_COOL = 0.12, BOSS_NITRO_LOCK_COOL = 0.22, BOSS_NITRO_RESUME = 0.30;   // iguais às do seu nitro
export const BOSS_DASH_CD_MIN = 16, BOSS_DASH_CD_MAX = 24;  // intervalo entre investidas (s)
export const BOSS_RETREAT_HULL = 30;       // casco abaixo disso (em %) → fuga para reparar
export const BOSS_REPAIR_TO = 45;          // teto do reparo de emergência
export const BOSS_REPAIR_RATE = 2.2;       // casco reparado por segundo durante a fuga
export const BOSS_REPAIR_CD = 22;          // intervalo mínimo entre duas fugas para reparo (s)
export const BOSS_SEEKER_CD = 11;          // recarga do disparo teleguiado (s)
export const BOSS_SEEKER_AMMO = 4;         // munição de tiros teleguiados por combate
export const BOSS_SEEKER_DMG = 16;
// As armas são múltiplos da velocidade MÁXIMA da sua nave naquele instante (a orbital do horizonte):
// o tiro comum voa a 2,2× a velocidade máxima e o alcance é fixo em radianos — ~2 rad (114°) de arco —
// então o tempo de voo encurta junto com a volta na casca e os números do manual valem sempre.
export const BOLT_RATIO = 2.2;             // o tiro (o SEU e o do chefe, o mesmo) — 2,2× a velocidade máxima da nave
export const BOSS_SEEKER_RATIO = 1.5;      // teleguiado do chefe: mais lento que o tiro comum
export const BOSS_SEEKER_TURN_RATIO = 2.0; // curva máxima do teleguiado: 2× a velocidade máxima da nave (rad/s)
export const BULLET_REACH = 2.0;           // alcance do tiro (rad): ~114° de arco — o mesmo para os dois canhões
export const BULLET_HIT = 0.10;            // meia-espessura do tiro na colisão (o desenho tem ±0,085; era 0,32 e parecia acertar de longe)
export const BOSS_SEEKER_REACH = 1.9;      // combustível do teleguiado (rad): ~1,9 rad
export const BOSS_MIN_FIRE_RANGE = 0.50;   // o chefe só atira daqui para longe (rad): colado não daria tempo de desviar
export const BOSS_MODE_LABEL = { hunt: 'CAÇA', orbit: 'ÓRBITA', attack: 'ATAQUE', dash: 'INVESTIDA', evade: 'ESQUIVA', retreat: 'FUGA' };
export const BOMB_CD = 7;   // recarga da bomba (s)
export const BOMB_RAD = 1.15; // alcance da bomba (rad sobre a casca ≈ 66°): pega quem passa acima e abaixo
export const MISSILE_RATIO = 2.8; // o míssil persegue a 2,8× a velocidade máxima da nave (um pouco mais que o tiro)
export const MISSILE_TURN = 2.4; // agilidade do míssil ao perseguir o alvo (1/s)
export const MISSILE_CD = 3.5;   // recarga do míssil (s)
export const NITRO_MUL = 1.6;    // quanto o nitro passa do máximo de velocidade
export const NITRO_TIME = 2.4;   // duração de uma carga completa de nitro (s)
export const NITRO_RECHARGE = 5.5; // recarga completa do nitro (s)
// calor do nitro: sobe PROPORCIONAL ao uso (1 carga inteira = 1 calor inteiro) e esfria devagar quando solta.
// Com o calor do zero, a carga inteira se acaba exatamente quando o calor chega a 100% — ou seja, o
// superaquecimento acontece no 0% da carga; se o nitro já estiver quente de um uso anterior, ele chega antes.
export const NITRO_HEAT_USE = 1 / 2.4;    // calor por segundo de nitro ligado (= 1/NITRO_TIME: carga cheia → 100% de calor)
export const NITRO_HEAT_HOLD = 0.5;       // pausa antes de começar a esfriar depois de soltar (s)
export const NITRO_HEAT_COOL = 0.12;      // esfriamento por segundo (nitro solto)
export const NITRO_HEAT_LOCK_COOL = 0.22; // esfriamento por segundo (superaquecido → ~3,2 s para liberar)
export const NITRO_HEAT_RESUME = 0.30;    // calor em que o nitro libera de novo
export const HEAT_SHOT = 0.07;   // aquecimento do canhão por tiro (~2 s de tiro contínuo até 100%)
export const HEAT_HOLD = 0.35;   // pausa antes de começar a esfriar depois do último tiro (s)
export const HEAT_COOL = 0.35;   // esfriamento por segundo (tiro solto)
export const HEAT_LOCK_COOL = 0.48; // esfriamento por segundo (superaquecido → ~1,5 s para liberar)
export const HEAT_RESUME = 0.30; // a que ponto do aquecimento o canhão libera de novo
export const MISSILE_MAX = 3;
// tamanho real do míssil em relação à nave (300 m, conforme a escala do jogo): ~15 m de comprimento
export const MISSILE_REAL_M = 30;          // comprimento real do míssil (m) — 1/10 da nave de 300 m
export const SHIP_MODEL_LEN = 12.0;        // v27: comprimento real do modelo da nave (nariz +6.0 → cauda -6.0 m)
export const MISSILE_MODEL_LEN = 1.26;     // comprimento do modelo do míssil (nariz 0,60 → bocal -0,66), em unidades do modelo
export const BOMB_ONDA = 0.9, BOMB_POR_QUADRO = 3;      // s até o alcance máximo; teto de destruições por quadro
export const BOMB_FX_T = 1.3;                       // duração (s)

// Física orbital, aceleração, limites e cutscenes
export const TURN_STOP = 2.6;                        // giro parado, em múltiplos do giro normal
export const TURN_STOP_POW = 0.75;                   // queda do bônus com a velocidade (0 = parada, 1 = máxima)
export const ACCEL_T1 = 4.0;                       // s da parada até a velocidade máxima
export const ACCEL_T2 = 1.0;                       // s da velocidade máxima até a do nitro
export const ACCEL_BASE = 0.10, ACCEL_POW = 3.0;   // etapa 1: ganho no início (10%) e curvatura
export const ACCEL_BASE2 = 0.12, ACCEL_POW2 = 2.2; // etapa 2 (máxima → nitro)
export const ACCEL_RATE1 = 1.3202 * (4.0 / ACCEL_T1);   // I1 / T1, I1 = ∫ du/(0,10+0,90u³) = 5,281
export const ACCEL_RATE2 = 2.3733 * (1.0 / ACCEL_T2);   // 0,6·I2 / T2, I2 = ∫ dw/(0,12+0,88w^2,2) = 3,956
export const SLOW_EDGE = 0.35;
export const LIM_HEAT_T = 4.0, LIM_COOL_T = 3.0;          // segundos para encher e para esvaziar a barra
export const LOW_LIMIT = LEVEL_SHELLS[3];                 // nível 5 (mesma numeração do botão ÓRBITA; o nível 1 é a casca 1)
export const AUTO_RAMP = 2.0;                             // segundos para o piloto automático assumir por inteiro
export const DEATH_T = 6.5;                       // duração da queda (s)
export const INTRO_T = 7.0;                 // duração da entrada (s)
export const INTRO_PHI0 = -0.50;            // ângulo de onde ela vem, no plano casca–rumo (atrás/alto da câmera)
export const INTRO_R0 = 3.0;                // raio de onde ela parte (em raios da casca)
export const RIP_N = 16;

// Caminhos relativos dos efeitos sonoros extraídos
export const AUDIO_PATHS = {
  laser: './assets/audio/laser.wav',
  emp: './assets/audio/emp.mp3',
  thruster: './assets/audio/thruster.mp3',
  hull: './assets/audio/hull.mp3',
  ui_hover: './assets/audio/ui_hover.mp3',
  ui_click: './assets/audio/ui_click.mp3',
  ui_cancel: './assets/audio/ui_cancel.mp3',
  ui_start: './assets/audio/ui_start.mp3',
};

// Casca de dificuldade expansiva (v17): cresce até a última casca em 60 minutos
// e encolhe/acelera qualquer objeto que a atravesse, com poeira orbital autorreposta.
export const DIFF_SHELL_CFG = {
  startShell: 1.0,
  endShell: LIMIT_OUT,
  shrinkFactor: 0.68,
  speedBoost: 1.48,
  dustTargetHigh: 96,
  dustTargetLow: 44,
  dustBandHalf: 0.14,
  dustDisperseDist: 0.42,
  replenishRate: 18,
};

// Zonas críticas do buraco negro (v18): colisão fatal no horizonte e corte do piloto automático
export const BH_ZONE_CFG = {
  fatalMul: 1.06,        // contato fatal com o horizonte/aro de fótons (× Rw)
  critMul: 1.48,         // zona crítica: desliga automaticamente o piloto automático (× Rw)
  tutorialSafeMul: 1.35, // margem segura mantida apenas durante o modo Tutorial (× Rw)
};

// Tutorial interativo guiado com pausas breves no piloto automático (v19)
export const TUTORIAL_CFG = {
  firstDelaySec: 1.5,   // voo inicial antes da 1ª pausa guiada
  gapSec: 2.1,          // voo livre entre passos
  eventWaitMaxSec: 3.0, // tempo máximo esperando gatilho de evento antes de exibir o passo
  pauseSec: 3.4,        // duração automática de cada pausa (ou avanço imediato por toque/botão)
};
export const TUTORIAL_STEPS = [
  {
    id: 'sensors',
    badge: 'SENSORES EM "V"',
    title: 'SENSORES SEMPRE ATIVOS',
    body: 'O "V" ciano aponta o buraco negro e os 3 laranjas mostram os asteroides próximos — traço mais grosso indica maior proximidade.',
    color: '#48d8ff',
    kind: 'chevron',
  },
  {
    id: 'camera',
    badge: 'CÂMERA / VISÃO',
    title: 'TERCEIRA PESSOA · CABINE · BICO',
    body: 'Toque em Câmera (ou tecla V / D-pad ↑) para alternar entre Terceira Pessoa, Cabine 3D e Bico / HUD limpa.',
    color: '#5dffb2',
    kind: 'dom',
    elId: 'btn3Btn',
    fallbackElId: 'camBtn',
  },
  {
    id: 'combat',
    badge: 'COMBATE',
    title: 'MÍSSIL E LASER TÉRMICO',
    body: 'Míssil na esquerda (botão 2) e tiro principal na direita. O laser cria clarão localizado exatamente no ponto de impacto.',
    color: '#e26eff',
    kind: 'dom',
    elId: 'missileBtn',
    extraElIds: ['fireBtn'],
    fallbackKind: 'gun',
  },
  {
    id: 'mobility',
    badge: 'MOBILIDADE',
    title: 'NITRO, PILOTO E MODO ORBITAL',
    body: 'Na direita: Nitro (2), Piloto automático (3) e Orbitar (4). Em órbita (ou D-pad →), o analógico esquerdo gira a câmera ao redor do alvo.',
    color: '#00f0ff',
    kind: 'dom',
    elId: 'orbBtn',
    extraElIds: ['nitroBtn', 'lockBtn'],
    fallbackKind: 'rightCluster',
  },
  {
    id: 'diff_shell',
    badge: 'CASCA DE POEIRA',
    title: 'FRONTEIRA EXPANSIVA (60 MIN)',
    body: 'Esta faixa de poeira em órbita cresce ao longo de 60 minutos: quem a atravessa fica menor (0,68×) e mais rápido (1,48×), com reposição automática.',
    color: '#ffb347',
    kind: 'diffDust',
  },
  {
    id: 'bh_danger',
    badge: 'ZONA CRÍTICA',
    title: 'HORIZONTE FATAL DO BURACO NEGRO',
    body: 'Perto demais do buraco negro o piloto automático desliga sozinho e encostar no horizonte destrói a nave (protegida apenas no Tutorial).',
    color: '#ff5a6a',
    kind: 'blackHole',
  },
];

// Configuração do medidor discreto de FPS / frame-time (visível no modo INFO)
export const PERF_METER_CFG = {
  emaAlpha: 0.15,
  updateIntervalMs: 200,
};

// Parâmetros de pós-processamento, lente gravitacional, paralaxe, hitstop e camera shake (Fase 2)
export const VFX_CFG = {
  bloom: {
    threshold: 0.56,
    knee: 0.42,
    chromaBoost: 0.45,
    tightWeight: 0.62,
    wideWeight: 0.52,
    qScaleWideMin: 0.72,
    qScalePasses2Min: 0.80,
  },
  lens: {
    strength: 0.042,
    maxOffset: 0.055,
    outerMul: 3.4,
    qScaleMin: 0.60,
  },
  ca: {
    base: 0.0035,
    hurtBoost: 0.022,
    flashBoost: 0.008,
    shakeBoost: 0.006,
  },
  hitstop: {
    bigAst: 0.032,
    shipHurt: 0.048,
    bossMissile: 0.036,
    bossKill: 0.075,
    slowScale: 0.04,
  },
  shake: {
    decay: 2.35,
    posAmp: 0.52,
    rollAmp: 0.038,
    dirKick: 0.42,
  },
  motionBlur: {
    strength: 0.028,
    edgeStart: 0.20,
    edgeEnd: 0.72,
    speedThreshold: 0.58,
    qScaleMin: 0.75,
  },
  // Impacto e destruição no vácuo (v12): flash térmico rápido, poeira sem atrito e choque com atraso
  impact: {
    flashMinLife: 0.08,
    flashMaxLife: 0.14,
    flashMaxCount: 10,
    dustMaxCount: 220,
    dustMinLife: 0.90,
    dustMaxLife: 1.40,
    shockMaxCount: 6,
    shockDelay: 0.048,
    qScaleLow: 0.75,
  },
};

// Parâmetros do mixer Web Audio mobile-safe e modelo acústico híbrido vácuo/casco (Fase 3 / v14)
export const AUDIO_CFG = {
  maxVoices: 14,
  categoryLimits: {
    laser: 3,
    impact: 3,
    boom: 3,
    hull: 2,
    missile: 2,
    emp: 1,
    seismic: 1,
    thruster: 1,
    pickup: 2,
    beep: 2,
    ui: 3,
  },
  cooldowns: {
    impact: 0.032,
    rockCollide: 0.075,
    boom: 0.045,
    seismic: 0.25,
    missile: 0.06,
    uiHover: 0.06,
    uiClick: 0.045,
    uiCancel: 0.06,
    uiStart: 0.25,
  },
  masterGain: 0.55,
  sfxGain: 1.0,
  cabinGain: 1.0,
  worldGain: 1.0,
  seismicGain: 1.0,
  droneBaseGain: 1.0,
  maxPan: 0.85,
  compressor: {
    threshold: -14,
    knee: 18,
    ratio: 8,
    attack: 0.003,
    release: 0.16,
  },
  vacuum: {
    nearDist: 3.2,        // proximidade direta / condução sólida pelo casco (u)
    farDist: 34.0,        // distância de abafamento máximo no vácuo (u)
    maxAudibleDist: 65.0, // corte acústico no vácuo profundo (economia de vozes/CPU)
    cutoffNearHz: 4200,   // passa-baixa próximo ao casco
    cutoffFarHz: 320,     // passa-baixa distante no vácuo
    minDistGain: 0.14,    // ganho mínimo antes do corte
    maxDelaySec: 0.105,   // micro-atraso realista do corpo grave em impactos muito distantes
    minDurScale: 0.48,    // redução de duração em impactos distantes (mais secos)
  },
  seismic: {
    empSilence: 0.24,     // micro-silêncio dramático (~0.24s) na Bomba EMP antes do subgrave
    bossSilence: 0.28,    // micro-silêncio (~0.28s) na destruição do chefe
    worldDepth: 0.06,     // profundidade do ducking nos sons externos
    droneDepth: 0.08,     // profundidade do ducking no drone
    releaseSec: 0.72,     // recuperação gradual após a onda de choque
  },
  ducking: {
    bigBoom: { depth: 0.28, worldDepth: 0.72, hold: 0.16, release: 0.45 },
    emp: { depth: 0.15, worldDepth: 0.06, hold: 0.35, release: 0.70 },
    shipHit: { depth: 0.32, worldDepth: 0.55, hold: 0.14, release: 0.40 },
    bossKill: { depth: 0.10, worldDepth: 0.05, hold: 0.55, release: 0.90 },
  },
};

// Padrões de feedback háptico para controles touch e impactos Android (Fase 4)
export const HAPTIC_CFG = {
  fire: 8,
  missile: [14, 24, 18],
  bomb: [28, 30, 45],
  nitro: 16,
  hit: [35, 25, 35],
  bossKill: [40, 30, 60, 30, 80],
  ui: 10,
};

// Parâmetros de física de impacto, momento linear, tumbling e fratura no vácuo (v13)
export const PHYSICS_CFG = {
  laserImpulse: 0.85,      // impulso linear base de um disparo de laser em asteroide médio (mNorm = 1)
  missileImpulse: 2.10,    // impulso linear de um míssil (~2,5x o laser)
  ejectaBeta: 0.65,        // fator de recuo extra por ejeção de detritos (referência missão DART: Δp = (1 + β)·p)
  maxImpactDv: 6.5,        // teto de Δv por impacto individual para manter legibilidade em pedras pequenas
  torqueGain: 3.6,         // ganho de torque por braço de alavanca (r × F)
  maxSpin: 7.0,            // teto de velocidade angular |omega| (rad/s)
  maxTanSpeed: 1.65,       // teto de velocidade tangencial (em múltiplos de astRate·slow·Rs, independente da casca)
  maxVr: 0.85,             // teto de velocidade radial (em cascas/s)
  fractureGrace: 0.14,     // janela de graça (s) contra colisões fantasma entre fragmentos irmãos
  rotFlingScale: 0.60,     // fração da velocidade tangencial rotacional (ω × r) transferida aos fragmentos
  killTransfer: 0.45,      // fração do impulso/torque do golpe fatal transferida ao corpo pai antes da fratura
  sepSpeedMed: [0.65, 1.15],   // velocidade de separação em cone 3D para fragmentos médios (u/s)
  sepSpeedSmall: [1.10, 1.95], // velocidade de separação em cone 3D para fragmentos pequenos (u/s)
  rubbleChipsHigh: 5,      // lascas sólidas (grains) por golpe em asteroide grande (qScale alto)
  rubbleChipsLow: 2,       // lascas sólidas quando qScale <= 0.75
  rubbleDustHigh: 7,       // poeira mineral no vácuo por golpe em asteroide grande (qScale alto)
  rubbleDustLow: 3,        // poeira mineral quando qScale <= 0.75
};

// Parâmetros de simbologia HUD de caça / combate espacial (v15: Lead PIP, FPM e telemetria)
export const HUD_CFG = {
  metersPerUnit: 25,       // escala tática próxima ao retículo (1 u = 25 m -> faixas legíveis de 50–900 m e ±10–120 m/s)
  pipAlignPx: 20,          // tolerância de alinhamento (em unidades u) para solução de tiro pronta
  pipMaxLeadTime: 3.2,     // limite de tempo de voo previsto (s) para evitar projeções ao infinito
  fpmMinSpeed: 0.28,       // velocidade linear mínima (u/s) para exibir o FPM / Velocity Vector
  fpmProjDist: 16.0,       // distância frontal para projetar o vetor velocidade real da nave (u)
  maxDpr: 2,               // teto de pixel ratio do canvas HUD 2D para linhas nítidas no mobile
};


