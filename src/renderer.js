// Órbita Neon — Módulo de renderização WebGL, pós-processamento e céu procedural
// Fase 2: bloom seletivo dual-scale, lente gravitacional, paralaxe 4 camadas e CA dinâmica escalados por qScale.

import {
  SKY_R,
  TAU,
  VFX_CFG,
} from './config.js';

const T = window.THREE;

export function gpuFail(title, text) {
  const el = document.getElementById('gpuMsg');
  if (!el) return;
  const h = document.getElementById('gpuTitle'), t = document.getElementById('gpuText');
  if (h && title) h.textContent = title;
  if (t && text) t.textContent = text;
  el.classList.add('on');
  document.body.classList.remove('playing', 'info-open');
  const hud = document.getElementById('hud'); if (hud) hud.classList.add('off');
  ['menu', 'pause', 'over', 'info'].forEach((id) => { const n = document.getElementById(id); if (n) n.classList.add('hidden'); });
  const tt = document.getElementById('touch'); if (tt) tt.classList.remove('on');
  const ct = document.getElementById('curtain'); if (ct) ct.style.display = 'none';
}
export function webglAvailable() {
  try {
    const c = document.createElement('canvas');
    return !!(c.getContext('webgl2') || c.getContext('webgl') || c.getContext('experimental-webgl'));
  } catch (e) { return false; }
}
(function wireGpuBtn() {
  const b = document.getElementById('gpuBtn');
  if (b) b.addEventListener('click', () => location.reload());
})();

export function createRenderer(ctx) {


const canvas = document.getElementById('game');
// Dimensões dinâmicas acompanhando 100% da viewport real (portrait e landscape sem faixas pretas)
let FRAME_W = window.innerWidth || document.documentElement.clientWidth || 390;
let FRAME_H = window.innerHeight || document.documentElement.clientHeight || 844;
let frameScale = 1;
function fitFrame() {
  const fr = document.getElementById('frame');
  if (fr) {
    fr.style.width = '';
    fr.style.height = '';
    fr.style.transform = 'none';
  }
  const frRect = fr ? fr.getBoundingClientRect() : null;
  const w = Math.max(1, Math.round(Math.max(window.innerWidth || 0, document.documentElement.clientWidth || 0, frRect ? frRect.width : 0)));
  const h = Math.max(1, Math.round(Math.max(window.innerHeight || 0, document.documentElement.clientHeight || 0, frRect ? frRect.height : 0)));
  FRAME_W = w;
  FRAME_H = h;
  frameScale = 1;
  document.body.classList.toggle('baixo', h < 500 || (w > h && h < 620));
  document.body.classList.toggle('landscape', w > h);
}
// Resolução interna nítida respeitando teto mobile para manter 60 FPS
const basePixelRatio = () => Math.min(2.0, window.devicePixelRatio || 1);
fitFrame();
const renderer = new T.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
renderer.setPixelRatio(basePixelRatio());
renderer.setSize(FRAME_W, FRAME_H, false);
renderer.autoClear = true;
const isWebGL2 = renderer.capabilities.isWebGL2;

// a GPU pode ser recolhida pelo sistema (memória apertada, aba em segundo plano):
// avisa em vez de deixar o jogo congelado numa tela preta
canvas.addEventListener('webglcontextlost', (ev) => {
  ev.preventDefault();
  gpuFail('SINAL PERDIDO NA GPU', 'O navegador recolheu a GPU (costuma acontecer com a memória apertada ou a aba muito tempo em segundo plano). A missão parou aqui — recarregue para voltar ao início.');
});

const scene = new T.Scene();
scene.background = new T.Color(0x050B1A);
const camera = new T.PerspectiveCamera(58, FRAME_W / FRAME_H, 0.1, 3000);
camera.position.set(0, 26, 50);
const topN = new T.Vector3(0, 1, 0), topUp = new T.Vector3(0, 0, 1), _topN = new T.Vector3();   // vista de cima da órbita

// Iluminação espacial de alto contraste: ambiente baixo para sombras duras e recorte frio para silhueta limpa
scene.add(new T.AmbientLight(0x283a5c, 0.55));
const holeLight = new T.PointLight(0x5fe0ff, 3.0, 220, 1.6);
scene.add(holeLight);
const shipLight = new T.PointLight(0xcfe0ff, 2.5, 95, 1.0);
scene.add(shipLight);
const rimLight = new T.DirectionalLight(0x9ac4ff, 1.48);
rimLight.position.set(22, 36, 30);
scene.add(rimLight);
// Luzes de recorte: âmbar sutil oposto e ciano frio lateral para destacar silhuetas contra o espaço escuro
const hazardRim = new T.DirectionalLight(0xffa650, 0.42); hazardRim.position.set(-30, -12, -28); scene.add(hazardRim);
const allyRim = new T.DirectionalLight(0x35e6ff, 0.58); allyRim.position.set(-22, 14, 30); scene.add(allyRim);

// IBL leve (executado uma única vez na inicialização): mapa equiretangular inspirado no céu/nebulosa e no disco de acreção
(function buildIBL() {
  if (!T.PMREMGenerator) return;
  const W = 256, H = 128;
  const envCanvas = document.createElement('canvas');
  envCanvas.width = W;
  envCanvas.height = H;
  const ex = envCanvas.getContext('2d');
  if (!ex) return;

  // Gradiente espacial profundo
  const bg = ex.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0.0, '#030816');
  bg.addColorStop(0.48, '#08162f');
  bg.addColorStop(1.0, '#050a18');
  ex.fillStyle = bg;
  ex.fillRect(0, 0, W, H);

  // Faixa diagonal da nebulosa em índigo e ciano
  ex.save();
  ex.translate(W * 0.5, H * 0.42);
  ex.rotate(-0.26);
  const neb = ex.createLinearGradient(0, -34, 0, 34);
  neb.addColorStop(0.0, 'rgba(65, 205, 255, 0)');
  neb.addColorStop(0.35, 'rgba(65, 205, 255, 0.34)');
  neb.addColorStop(0.60, 'rgba(115, 130, 230, 0.28)');
  neb.addColorStop(1.0, 'rgba(65, 205, 255, 0)');
  ex.fillStyle = neb;
  ex.fillRect(-W, -34, W * 2, 68);
  ex.restore();

  // Reflexo quente do disco de acreção no hemisfério inferior/frontal
  const diskGlow = ex.createRadialGradient(W * 0.50, H * 0.72, 2, W * 0.50, H * 0.72, 58);
  diskGlow.addColorStop(0.0, 'rgba(255, 232, 196, 0.92)');
  diskGlow.addColorStop(0.32, 'rgba(255, 148, 68, 0.65)');
  diskGlow.addColorStop(0.68, 'rgba(255, 58, 72, 0.30)');
  diskGlow.addColorStop(1.0, 'rgba(255, 58, 72, 0)');
  ex.fillStyle = diskGlow;
  ex.fillRect(0, 0, W, H);

  // Faixa especular fria ciano no hemisfério superior (dobra luz no canopy e dorso)
  const topStrip = ex.createRadialGradient(W * 0.30, H * 0.26, 2, W * 0.30, H * 0.26, 62);
  topStrip.addColorStop(0.0, 'rgba(120, 235, 255, 0.58)');
  topStrip.addColorStop(0.55, 'rgba(65, 165, 255, 0.18)');
  topStrip.addColorStop(1.0, 'rgba(65, 165, 255, 0)');
  ex.fillStyle = topStrip;
  ex.fillRect(0, 0, W, H);

  // Pequenos pontos estelares determinísticos para brilho especular ao inclinar a nave
  ex.fillStyle = 'rgba(225, 245, 255, 0.85)';
  for (let i = 0; i < 28; i++) {
    const sx = ((i * 73 + 19) % 256);
    const sy = ((i * 41 + 13) % 104) + 8;
    const sr = (i % 5 === 0) ? 1.8 : 1.0;
    ex.beginPath();
    ex.arc(sx, sy, sr, 0, TAU);
    ex.fill();
  }

  let envSrcTex = null;
  let pmrem = null;
  try {
    envSrcTex = new T.CanvasTexture(envCanvas);
    envSrcTex.mapping = T.EquirectangularReflectionMapping;
    if (T.sRGBEncoding !== undefined) envSrcTex.encoding = T.sRGBEncoding;
    pmrem = new T.PMREMGenerator(renderer);
    pmrem.compileEquirectangularShader();
    const envRT = pmrem.fromEquirectangular(envSrcTex);
    scene.environment = envRT.texture;
  } catch (e) {
    // Fallback silencioso caso o driver não suporte PMREM
  } finally {
    if (envSrcTex) envSrcTex.dispose();
    if (pmrem) pmrem.dispose();
  }
})();

/* ======================================================================
   TEXTURAS PROCEDURAIS
   ====================================================================== */
function makeTex(size, draw) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const x = c.getContext('2d');
  draw(x, size);
  const t = new T.CanvasTexture(c);
  t.needsUpdate = true;
  return t;
}
const glowTex = makeTex(256, (x, s) => {
  const g = x.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.18, 'rgba(255,255,255,0.72)');
  g.addColorStop(0.42, 'rgba(255,255,255,0.22)');
  g.addColorStop(0.72, 'rgba(255,255,255,0.05)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g; x.fillRect(0, 0, s, s);
});
const discTex = makeTex(256, (x, s) => {
  const cx = s / 2;
  const g = x.createRadialGradient(cx, cx, 0, cx, cx, cx);
  g.addColorStop(0.0, 'rgba(0,0,0,1)');
  g.addColorStop(0.90, 'rgba(0,0,0,1)');
  g.addColorStop(0.955, 'rgba(0,0,0,0.92)');
  g.addColorStop(1.0, 'rgba(0,0,0,0)');
  x.fillStyle = g; x.fillRect(0, 0, s, s);
});
const ringTex = makeTex(512, (x, s) => {
  const cx = s / 2;
  const g = x.createRadialGradient(cx, cx, 0, cx, cx, cx);
  g.addColorStop(0.00, 'rgba(255,255,255,0)');
  g.addColorStop(0.30, 'rgba(255,255,255,0)');
  g.addColorStop(0.385, 'rgba(255,215,170,0.10)');
  g.addColorStop(0.44, 'rgba(255,236,210,0.95)');
  g.addColorStop(0.47, 'rgba(255,255,250,1)');
  g.addColorStop(0.50, 'rgba(255,205,140,0.55)');
  g.addColorStop(0.56, 'rgba(255,150,80,0.14)');
  g.addColorStop(0.68, 'rgba(255,120,60,0.03)');
  g.addColorStop(1.00, 'rgba(255,100,40,0)');
  x.fillStyle = g; x.fillRect(0, 0, s, s);
});
// aro de fóton + arcos lenteados (a imagem do disco dobrada por cima e por baixo da sombra)
const lensTex = makeTex(512, (x, s) => {
  const c = s / 2;
  const arc = (r, a0, a1, w, col, alpha, blur) => {
    x.save();
    x.globalAlpha = alpha;
    x.strokeStyle = col;
    x.lineWidth = w;
    x.lineCap = 'round';
    x.shadowColor = col;
    x.shadowBlur = blur;
    x.beginPath();
    x.arc(c, c, r, a0, a1);
    x.stroke();
    x.restore();
  };
  // brilho quente ao redor do aro
  arc(90, 0, TAU, 22, 'rgba(255,120,40,1)', 0.20, 42);
  // aro de fóton: anel fino incandescente colado ao horizonte
  arc(88, 0, TAU, 7, 'rgba(255,232,196,1)', 0.60, 20);
  arc(88, 0, TAU, 3, 'rgba(255,246,222,1)', 0.75, 7);
  // arcada lenteada de cima (o lado distante do disco dobrado sobre a sombra)
  arc(134, 3.52, 5.90, 34, 'rgba(255,112,36,1)', 0.26, 34);
  arc(131, 3.56, 5.86, 15, 'rgba(255,168,84,1)', 0.42, 18);
  arc(130, 3.62, 5.80, 6, 'rgba(255,210,150,1)', 0.55, 8);
  // arcada de baixo (menos intensa)
  arc(134, 0.36, 2.76, 30, 'rgba(255,112,36,1)', 0.22, 30);
  arc(131, 0.40, 2.72, 13, 'rgba(255,160,78,1)', 0.36, 16);
  arc(130, 0.46, 2.66, 5, 'rgba(255,206,140,1)', 0.46, 7);
  // anéis lenteados fracos mais longe
  arc(170, 0, TAU, 3, 'rgba(255,160,110,1)', 0.12, 10);
  arc(196, 0, TAU, 2, 'rgba(255,140,95,1)', 0.07, 8);
});

/* ======================================================================
   PÓS-PROCESSAMENTO (bloom + aberração cromática + vinheta + grão)
   ====================================================================== */
const rtOpts = { minFilter: T.LinearFilter, magFilter: T.LinearFilter, format: T.RGBAFormat,
  type: isWebGL2 ? T.HalfFloatType : T.UnsignedByteType, depthBuffer: false };
const rtOptsLow = { minFilter: T.LinearFilter, magFilter: T.LinearFilter, format: T.RGBAFormat,
  type: T.UnsignedByteType, depthBuffer: false };
const rtScene = new T.WebGLRenderTarget(2, 2, Object.assign({}, rtOpts, { depthBuffer: true, samples: isWebGL2 ? 2 : 0 }));
const rtSceneNoMsaa = new T.WebGLRenderTarget(2, 2, Object.assign({}, rtOptsLow, { depthBuffer: true, samples: 0 }));
const rtBright = new T.WebGLRenderTarget(2, 2, rtOpts);
const rtBlurA = new T.WebGLRenderTarget(2, 2, rtOpts);
const rtBlurB = new T.WebGLRenderTarget(2, 2, rtOpts);
const rtBrightLow = new T.WebGLRenderTarget(2, 2, rtOptsLow);
const rtBlurLowA = new T.WebGLRenderTarget(2, 2, rtOptsLow);
const rtBlurLowB = new T.WebGLRenderTarget(2, 2, rtOptsLow);
const rtBlurWideA = new T.WebGLRenderTarget(2, 2, rtOpts);
const rtBlurWideB = new T.WebGLRenderTarget(2, 2, rtOpts);

const fsCam = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1);
const fsGeo = new T.PlaneGeometry(2, 2);
const FS_VERT = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
function makePass(frag, uniforms) {
  const mat = new T.ShaderMaterial({ uniforms, vertexShader: FS_VERT, fragmentShader: frag, depthTest: false, depthWrite: false });
  const sc = new T.Scene();
  sc.add(new T.Mesh(fsGeo, mat));
  return { scene: sc, mat };
}
// Extração seletiva de brilho: combina luminância + croma para destacar emissivos neon (ciano vs. carmesim)
const passBright = makePass(
  'uniform sampler2D tDiffuse; uniform float uThreshold; uniform float uKnee; uniform float uChromaBoost; varying vec2 vUv;\n' +
  'void main(){\n' +
  '  vec3 c = texture2D(tDiffuse, vUv).rgb;\n' +
  '  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));\n' +
  '  float ch = max(c.r, max(c.g, c.b)) - min(c.r, min(c.g, c.b));\n' +
  '  float score = l + ch * uChromaBoost;\n' +
  '  float w = smoothstep(uThreshold, uThreshold + uKnee, score);\n' +
  '  gl_FragColor = vec4(c * w, 1.0);\n' +
  '}',
  {
    tDiffuse: { value: null },
    uThreshold: { value: VFX_CFG.bloom.threshold },
    uKnee: { value: VFX_CFG.bloom.knee },
    uChromaBoost: { value: VFX_CFG.bloom.chromaBoost },
  }
);
const passBlur = makePass(
  'uniform sampler2D tDiffuse; uniform vec2 uDir; varying vec2 vUv;\n' +
  'void main(){ vec3 s = texture2D(tDiffuse, vUv).rgb * 0.227027;\n' +
  '  s += (texture2D(tDiffuse, vUv + uDir * 1.3846).rgb + texture2D(tDiffuse, vUv - uDir * 1.3846).rgb) * 0.316216;\n' +
  '  s += (texture2D(tDiffuse, vUv + uDir * 3.2307).rgb + texture2D(tDiffuse, vUv - uDir * 3.2307).rgb) * 0.070270;\n' +
  '  gl_FragColor = vec4(s, 1.0); }',
  { tDiffuse: { value: null }, uDir: { value: new T.Vector2() } }
);
// Composição final: lente gravitacional, aberração cromática dinâmica, bloom dual-scale e ACES Filmic leve
const passComp = makePass(
  'uniform sampler2D tScene; uniform sampler2D tBloom; uniform sampler2D tBloomWide;\n' +
  'uniform float uTime; uniform float uFlash; uniform float uHurt; uniform float uShake; uniform float uFade;\n' +
  'uniform float uTightW; uniform float uWideW;\n' +
  'uniform vec2 uBhUv; uniform float uBhRad; uniform float uAspect; uniform float uLensStrength;\n' +
  'uniform float uMaxLensOffset; uniform float uLensOuterMul;\n' +
  'uniform float uCaBase; uniform float uCaHurt; uniform float uCaFlash; uniform float uCaShake;\n' +
  'uniform float uMotionBlur; uniform float uMbEdgeStart; uniform float uMbEdgeEnd;\n' +
  'varying vec2 vUv;\n' +
  'float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }\n' +
  'vec3 acesLight(vec3 x){ return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }\n' +
  'void main(){\n' +
  '  vec2 lUv = vUv;\n' +
  '  if (uLensStrength > 0.0001 && uBhRad > 0.001) {\n' +
  '    vec2 toBh = vUv - uBhUv;\n' +
  '    vec2 aspectD = vec2(toBh.x * uAspect, toBh.y);\n' +
  '    float dist = length(aspectD);\n' +
  '    float innerR = uBhRad * 0.92;\n' +
  '    float outerR = max(innerR + 0.05, uBhRad * uLensOuterMul);\n' +
  '    if (dist > 0.0005 && dist < outerR) {\n' +
  '      float fall = 1.0 - smoothstep(innerR, outerR, dist);\n' +
  '      float mask = smoothstep(innerR * 0.72, innerR * 1.18, dist);\n' +
  '      float bend = (uLensStrength * uBhRad / max(dist, innerR)) * fall * fall * mask;\n' +
  '      bend = min(bend, uMaxLensOffset);\n' +
  '      vec2 dirN = aspectD / dist;\n' +
  '      lUv = clamp(vUv - vec2(dirN.x / max(uAspect, 0.2), dirN.y) * bend, vec2(0.001), vec2(0.999));\n' +
  '    }\n' +
  '  }\n' +
  '  vec2 d = vUv - 0.5; float r2 = dot(d, d);\n' +
  '  float caAmt = uCaBase + uHurt * uHurt * uCaHurt + uFlash * uCaFlash + uShake * uCaShake;\n' +
  '  vec2 ca = d * (0.28 + r2 * 2.1) * caAmt;\n' +
  '  vec3 base = vec3(\n' +
  '    texture2D(tScene, clamp(lUv + ca * 1.15, vec2(0.001), vec2(0.999))).r,\n' +
  '    texture2D(tScene, lUv).g,\n' +
  '    texture2D(tScene, clamp(lUv - ca * 0.95, vec2(0.001), vec2(0.999))).b\n' +
  '  );\n' +
  '  if (uMotionBlur > 0.0005) {\n' +
  '    float radDist = length(d);\n' +
  '    float edgeMask = smoothstep(uMbEdgeStart, uMbEdgeEnd, radDist);\n' +
  '    if (edgeMask > 0.001) {\n' +
  '      vec2 mbStep = d * (uMotionBlur * edgeMask);\n' +
  '      vec3 mbAcc = base * 0.34;\n' +
  '      mbAcc += texture2D(tScene, clamp(lUv - mbStep * 0.35, vec2(0.001), vec2(0.999))).rgb * 0.26;\n' +
  '      mbAcc += texture2D(tScene, clamp(lUv - mbStep * 0.72, vec2(0.001), vec2(0.999))).rgb * 0.22;\n' +
  '      mbAcc += texture2D(tScene, clamp(lUv - mbStep * 1.15, vec2(0.001), vec2(0.999))).rgb * 0.18;\n' +
  '      base = mix(base, mbAcc, edgeMask);\n' +
  '    }\n' +
  '  }\n' +
  '  vec3 bloom = texture2D(tBloom, lUv).rgb * uTightW + texture2D(tBloomWide, lUv).rgb * uWideW;\n' +
  '  vec3 col = base + bloom;\n' +
  '  col = mix(col / (1.0 + col * 0.20), acesLight(col * 1.08), 0.55);\n' +
  '  col += vec3(1.0, 0.72, 0.42) * uFlash * 0.26;\n' +
  '  float vig = smoothstep(0.94, 0.28, length(d * vec2(1.0, 0.92)) * 1.12);\n' +
  '  col *= mix(0.40, 1.0, vig);\n' +
  '  col = mix(col, col * vec3(1.0, 0.42, 0.38) + vec3(0.36, 0.02, 0.03) * (1.0 - vig), uHurt * 0.85);\n' +
  '  col += (hash(vUv * 900.0 + uTime) - 0.5) * 0.020;\n' +
  '  col *= uFade;\n' +
  '  gl_FragColor = vec4(max(col, 0.0), 1.0); }',
  {
    tScene: { value: null },
    tBloom: { value: null },
    tBloomWide: { value: null },
    uTime: { value: 0 },
    uFlash: { value: 0 },
    uHurt: { value: 0 },
    uShake: { value: 0 },
    uFade: { value: 1 },
    uTightW: { value: VFX_CFG.bloom.tightWeight },
    uWideW: { value: VFX_CFG.bloom.wideWeight },
    uBhUv: { value: new T.Vector2(0.5, 0.5) },
    uBhRad: { value: 0.1 },
    uAspect: { value: 1.0 },
    uLensStrength: { value: VFX_CFG.lens.strength },
    uMaxLensOffset: { value: VFX_CFG.lens.maxOffset },
    uLensOuterMul: { value: VFX_CFG.lens.outerMul },
    uCaBase: { value: VFX_CFG.ca.base },
    uCaHurt: { value: VFX_CFG.ca.hurtBoost },
    uCaFlash: { value: VFX_CFG.ca.flashBoost },
    uCaShake: { value: VFX_CFG.ca.shakeBoost },
    uMotionBlur: { value: 0 },
    uMbEdgeStart: { value: VFX_CFG.motionBlur.edgeStart },
    uMbEdgeEnd: { value: VFX_CFG.motionBlur.edgeEnd },
  }
);


/* ======================================================================
   FUNDO: ESTRELAS + NEBULOSAS
   ====================================================================== */
let skyStarMat, skyMidMat, skyFlareMat;
(function buildSky() {
  const SKY_R = 780;
  // grande círculo da galáxia: estrelas e nuvens se concentram em volta deste plano
  const bandN = new T.Vector3(0.40, 0.82, 0.41).normalize();
  const bU = new T.Vector3().crossVectors(bandN, new T.Vector3(0, 0, 1)).normalize();
  const bV = new T.Vector3().crossVectors(bandN, bU).normalize();

  const dirOnSky = (bandMix) => {
    let dx, dy, dz;
    if (Math.random() < bandMix) {
      const a = ctx.rnd(0, TAU);
      const g = (Math.random() + Math.random() + Math.random() - 1.5) * 0.44;
      dx = bU.x * Math.cos(a) + bV.x * Math.sin(a) + bandN.x * g;
      dy = bU.y * Math.cos(a) + bV.y * Math.sin(a) + bandN.y * g;
      dz = bU.z * Math.cos(a) + bV.z * Math.sin(a) + bandN.z * g;
    } else {
      const u = ctx.rnd(-1, 1), a = ctx.rnd(0, TAU), s = Math.sqrt(1 - u * u);
      dx = Math.cos(a) * s; dy = u; dz = Math.sin(a) * s;
    }
    const l = Math.hypot(dx, dy, dz);
    return [dx / l, dy / l, dz / l];
  };

  // --- poeira de estrelas: densidade reduzida para destacar nave, tiros e asteroides ---
  {
    const N = 1650, BAND = 0.58;
    const pos = new Float32Array(N * 3), col = new Float32Array(N * 3);
    const sz = new Float32Array(N), ph = new Float32Array(N);
    const c = new T.Color();
    for (let i = 0; i < N; i++) {
      const d = dirOnSky(BAND);
      const R = SKY_R + ctx.rnd(-40, 120);
      pos[i * 3] = d[0] * R; pos[i * 3 + 1] = d[1] * R; pos[i * 3 + 2] = d[2] * R;
      // temperatura de cor: maioria branca/azulada, algumas amarelas/laranjas
      const t = Math.random();
      if (t < 0.56) c.setHSL(ctx.rnd(0.55, 0.62), ctx.rnd(0.04, 0.26), ctx.rnd(0.84, 1.0));
      else if (t < 0.80) c.setHSL(ctx.rnd(0.56, 0.63), ctx.rnd(0.55, 0.85), ctx.rnd(0.78, 0.96));
      else if (t < 0.96) c.setHSL(ctx.rnd(0.07, 0.13), ctx.rnd(0.45, 0.80), ctx.rnd(0.76, 0.94));
      else c.setHSL(ctx.rnd(0.44, 0.52), ctx.rnd(0.55, 0.80), ctx.rnd(0.84, 0.98));
      const br = 0.32 + Math.pow(Math.random(), 1.8) * 0.58;
      col[i * 3] = c.r * br; col[i * 3 + 1] = c.g * br; col[i * 3 + 2] = c.b * br;
      sz[i] = 1.2 + Math.pow(Math.random(), 3.0) * 1.8;
      ph[i] = Math.random();
    }
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.BufferAttribute(pos, 3));
    g.setAttribute('aColor', new T.BufferAttribute(col, 3));
    g.setAttribute('aSize', new T.BufferAttribute(sz, 1));
    g.setAttribute('aPhase', new T.BufferAttribute(ph, 1));
    skyStarMat = new T.ShaderMaterial({
      uniforms: { uTime: { value: 0 }, uPR: { value: renderer.getPixelRatio() } },
      vertexShader: `
        attribute vec3 aColor;
        attribute float aSize;
        attribute float aPhase;
        uniform float uTime;
        uniform float uPR;
        varying vec3 vC;
        varying float vA;
        void main() {
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mv;
          float tw = 0.74 + 0.26 * sin(uTime * 1.5 + aPhase * 6.2831);
          vC = aColor;
          vA = tw;
          gl_PointSize = max(1.1, aSize * uPR);
        }`,
      fragmentShader: `
        varying vec3 vC;
        varying float vA;
        void main() {
          vec2 p = (gl_PointCoord - 0.5) * 2.0;
          float d = length(p);
          float a = clamp(1.0 - d * d, 0.0, 1.0);
          a = a * a * 0.62;
          gl_FragColor = vec4(vC * vA, a * vA);
        }`,
      transparent: true, depthWrite: false, blending: T.AdditiveBlending
    });
    const p = new T.Points(g, skyStarMat);
    p.frustumCulled = false;
    p.renderOrder = -20;
    scene.add(p);
  }

  // --- estrelas médias: pontos com halo suave (densidade reduzida) ---
  {
    const M = 140;
    const pos = new Float32Array(M * 3), col = new Float32Array(M * 3);
    const sz = new Float32Array(M), ph = new Float32Array(M);
    const c = new T.Color();
    for (let i = 0; i < M; i++) {
      const d = dirOnSky(0.62);
      const R = SKY_R - 10;
      pos[i * 3] = d[0] * R; pos[i * 3 + 1] = d[1] * R; pos[i * 3 + 2] = d[2] * R;
      const t = Math.random();
      if (t < 0.50) c.setHSL(ctx.rnd(0.55, 0.62), ctx.rnd(0.05, 0.30), ctx.rnd(0.88, 1.0));
      else if (t < 0.78) c.setHSL(ctx.rnd(0.56, 0.63), ctx.rnd(0.50, 0.85), ctx.rnd(0.80, 0.96));
      else c.setHSL(ctx.rnd(0.07, 0.13), ctx.rnd(0.45, 0.78), ctx.rnd(0.80, 0.95));
      const br = 0.45 + Math.pow(Math.random(), 1.7) * 0.45;
      col[i * 3] = c.r * br; col[i * 3 + 1] = c.g * br; col[i * 3 + 2] = c.b * br;
      sz[i] = 2.2 + Math.pow(Math.random(), 1.8) * 3.2;
      ph[i] = Math.random();
    }
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.BufferAttribute(pos, 3));
    g.setAttribute('aColor', new T.BufferAttribute(col, 3));
    g.setAttribute('aSize', new T.BufferAttribute(sz, 1));
    g.setAttribute('aPhase', new T.BufferAttribute(ph, 1));
    const mat = new T.ShaderMaterial({
      uniforms: { uTime: { value: 0 }, uPR: { value: renderer.getPixelRatio() } },
      vertexShader: `
        attribute vec3 aColor;
        attribute float aSize;
        attribute float aPhase;
        uniform float uTime;
        uniform float uPR;
        varying vec3 vC;
        varying float vA;
        void main() {
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mv;
          vC = aColor;
          vA = 0.78 + 0.22 * sin(uTime * 1.3 + aPhase * 6.2831);
          gl_PointSize = aSize * uPR;
        }`,
      fragmentShader: `
        varying vec3 vC;
        varying float vA;
        void main() {
          vec2 p = (gl_PointCoord - 0.5) * 2.0;
          float d = length(p);
          float a = clamp((exp(-d * d * 3.0) - 0.011) / 0.989, 0.0, 1.0);
          gl_FragColor = vec4(vC * vA, a * vA);
        }`,
      transparent: true, depthWrite: false, blending: T.AdditiveBlending
    });
    skyMidMat = mat;
    const p = new T.Points(g, mat);
    p.frustumCulled = false;
    p.renderOrder = -19;
    scene.add(p);
  }

  // --- estrelas brilhantes com brilho em cruz (poucas, para pontuação discreta) ---
  {
    const M = 24;
    const pos = new Float32Array(M * 3), col = new Float32Array(M * 3);
    const sz = new Float32Array(M), ph = new Float32Array(M);
    const c = new T.Color();
    for (let i = 0; i < M; i++) {
      const d = dirOnSky(0.72);
      const R = SKY_R - 20;
      pos[i * 3] = d[0] * R; pos[i * 3 + 1] = d[1] * R; pos[i * 3 + 2] = d[2] * R;
      const t = Math.random();
      if (t < 0.45) c.setHSL(ctx.rnd(0.56, 0.62), ctx.rnd(0.35, 0.60), ctx.rnd(0.90, 1.0));
      else if (t < 0.78) c.setHSL(ctx.rnd(0.58, 0.64), ctx.rnd(0.65, 0.90), ctx.rnd(0.82, 0.96));
      else c.setHSL(ctx.rnd(0.07, 0.12), ctx.rnd(0.45, 0.70), ctx.rnd(0.86, 0.98));
      col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
      sz[i] = 10 + Math.pow(Math.random(), 2.2) * 32;
      ph[i] = Math.random();
    }
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.BufferAttribute(pos, 3));
    g.setAttribute('aColor', new T.BufferAttribute(col, 3));
    g.setAttribute('aSize', new T.BufferAttribute(sz, 1));
    g.setAttribute('aPhase', new T.BufferAttribute(ph, 1));
    skyFlareMat = new T.ShaderMaterial({
      uniforms: { uTime: { value: 0 }, uPR: { value: renderer.getPixelRatio() } },
      vertexShader: `
        attribute vec3 aColor;
        attribute float aSize;
        attribute float aPhase;
        uniform float uTime;
        uniform float uPR;
        varying vec3 vC;
        varying float vA;
        void main() {
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mv;
          vC = aColor;
          vA = 0.80 + 0.20 * sin(uTime * 1.1 + aPhase * 6.2831);
          gl_PointSize = max(6.0, aSize * uPR * 2.0);
        }`,
      fragmentShader: `
        varying vec3 vC;
        varying float vA;
        void main() {
          vec2 p = (gl_PointCoord - 0.5) * 2.0;
          float d = length(p);
          float qx = abs(p.x), qy = abs(p.y);
          float core = exp(-d * d * 46.0);
          float halo = exp(-d * d * 6.0) * 0.26;
          float sx = exp(-qx * 85.0) * exp(-qy * 4.2);
          float sy = exp(-qy * 85.0) * exp(-qx * 4.2);
          float a = core + halo + (sx + sy) * 0.55;
          a *= 1.0 - smoothstep(0.78, 1.0, d);
          a *= vA * 0.72;
          gl_FragColor = vec4(vC * vA, a);
        }`,
      transparent: true, depthWrite: false, blending: T.AdditiveBlending
    });
    const p = new T.Points(g, skyFlareMat);
    p.frustumCulled = false;
    p.renderOrder = -19;
    scene.add(p);
  }

  // --- nuvens de poeira: textura procedural com fbm + filamentos ---
  function makeNebulaTex(size, seed) {
    const cv = document.createElement('canvas');
    cv.width = cv.height = size;
    const x = cv.getContext('2d');
    const img = x.createImageData(size, size);
    const D = img.data;
    const hash = (ix, iy) => {
      const n = Math.sin(ix * 127.1 + iy * 311.7 + seed * 74.7) * 43758.5453;
      return n - Math.floor(n);
    };
    const vnoise = (px, py) => {
      const ix = Math.floor(px), iy = Math.floor(py);
      let fx = px - ix, fy = py - iy;
      fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy);
      const a = hash(ix, iy), b = hash(ix + 1, iy), c = hash(ix, iy + 1), d = hash(ix + 1, iy + 1);
      return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
    };
    const fbm = (px, py, oct) => {
      let v = 0, amp = 0.5, f = 1;
      for (let i = 0; i < oct; i++) {
        v += amp * vnoise(px * f, py * f);
        f *= 2.03; amp *= 0.5;
      }
      return v;
    };
    for (let y = 0; y < size; y++) {
      for (let xx = 0; xx < size; xx++) {
        const u = xx / size, v = y / size;
        const wx = fbm(u * 3.1 + 11.3, v * 3.1 + 4.7, 2) * 2.4;
        const wy = fbm(u * 3.1 + 27.1, v * 3.1 + 9.2, 2) * 2.4;
        let n = fbm(u * 4.2 + wx, v * 4.2 + wy, 4);
        const r = 1 - Math.abs(fbm(u * 6.5 + wx * 1.5, v * 6.5 + wy * 1.5, 3) * 2 - 1);
        n = n * 0.76 + Math.pow(r, 2.6) * 0.30;
        const dx = (u - 0.5) * 2, dy = (v - 0.5) * 2;
        const rr = Math.sqrt(dx * dx + dy * dy);
        const mask = Math.max(0, 1 - rr * rr);
        let a = Math.max(0, n - 0.44) * 2.3;
        a = Math.min(1, a);
        a = Math.pow(a, 1.55) * mask;
        const k = Math.max(0, Math.min(1, (n - 0.48) * 2.6));
        const o = (y * size + xx) * 4;
        D[o] = 34 + k * 96;
        D[o + 1] = 40 + k * 104;
        D[o + 2] = 86 + k * 130;
        D[o + 3] = a * 255;
      }
    }
    x.putImageData(img, 0, 0);
    const tex = new T.CanvasTexture(cv);
    tex.needsUpdate = true;
    return tex;
  }
  const nebTexA = makeNebulaTex(384, 3.7);
  const nebTexB = makeNebulaTex(384, 9.1);

  const nebs = [];
  const NEB = 18;
  for (let i = 0; i < NEB; i++) {
    const a = (i / NEB) * TAU + ctx.rnd(-0.16, 0.16);
    const g = ctx.rnd(-0.10, 0.10);
    const dx = bU.x * Math.cos(a) + bV.x * Math.sin(a) + bandN.x * g;
    const dy = bU.y * Math.cos(a) + bV.y * Math.sin(a) + bandN.y * g;
    const dz = bU.z * Math.cos(a) + bV.z * Math.sin(a) + bandN.z * g;
    const l = Math.hypot(dx, dy, dz);
    const R = 640;
    nebs.push({
      tex: i % 2 ? nebTexB : nebTexA,
      tint: [0x8f9bd8, 0x7a82c2, 0xa6b0e0, 0x8c8ad0][i % 4],
      pos: [dx / l * R, dy / l * R, dz / l * R],
      scale: ctx.rnd(420, 820),
      rot: Math.random() * TAU,
      op: ctx.rnd(0.30, 0.60)
    });
  }
  nebs.forEach((n) => {
    const mat = new T.SpriteMaterial({
      map: n.tex, color: n.tint, transparent: true, opacity: n.op,
      blending: T.AdditiveBlending, depthWrite: false, rotation: n.rot
    });
    const sp = new T.Sprite(mat);
    sp.position.set(n.pos[0], n.pos[1], n.pos[2]);
    sp.scale.setScalar(n.scale);
    sp.renderOrder = -18;
    scene.add(sp);
  });
})();


// Paralaxe profunda em 4 camadas (densidade reduzida em ~72% e pontos circulares suaves para não competir com os asteroides)
const parallaxStars = [
  [0.86, 210, 520, 2.2, 0x6f8fd6, 0.28, 0.0],
  [0.68, 170, 410, 2.5, 0xa8c2f0, 0.34, 0.0],
  [0.44, 120, 290, 2.9, 0x8ef2ff, 0.38, 0.10],
  [0.22,  60, 185, 3.3, 0xd8f8ff, 0.28, 0.14],
].map(([f, n, R, size, color, baseOpacity, nitroBoost]) => {
  const p = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const u = Math.random() * 2 - 1, a = Math.random() * Math.PI * 2, q = Math.sqrt(1 - u * u), r = R * (0.8 + Math.random() * 0.4);
    p.set([Math.cos(a) * q * r, u * r, Math.sin(a) * q * r], i * 3);
  }
  const g = new T.BufferGeometry(); g.setAttribute('position', new T.BufferAttribute(p, 3));
  const mat = new T.PointsMaterial({ color, map: glowTex, size, sizeAttenuation: false, transparent: true, opacity: baseOpacity, blending: T.AdditiveBlending, depthWrite: false });
  const pts = new T.Points(g, mat);
  pts.frustumCulled = false; scene.add(pts);
  return { pts, mat, f, baseOpacity, nitroBoost };
});
const starCounts = { skyDust: 1650, skyMid: 140, skyFlare: 24, parallax: [210, 170, 120, 60], total: 2374 };

// Instâncias fixas reutilizadas entre frames para eliminar alocações no loop
const _renderSize = new T.Vector2();
const _diskNormal = new T.Vector3();
const _ringQ = new T.Quaternion();
const _bhProj = new T.Vector3();
const _bhEdge = new T.Vector3();
const _camRight = new T.Vector3();
const _bhUv = new T.Vector2(0.5, 0.5);
const sceneStats = { calls: 0, triangles: 0, points: 0, lines: 0 };

function render() {
  ctx.updateRipples();
  ctx.updateBombShell();
  const nitroOn = ctx.state.nitroOn ? 1 : 0;
  for (let i = 0; i < parallaxStars.length; i++) {
    const l = parallaxStars[i];
    l.pts.position.copy(camera.position).multiplyScalar(l.f);
    if (l.nitroBoost > 0) {
      l.mat.opacity = l.baseOpacity + nitroOn * l.nitroBoost;
    }
  }
  ctx.photonRing.quaternion.copy(ctx.bh.getWorldQuaternion(_ringQ).invert().multiply(camera.quaternion));
  camera.updateMatrixWorld();
  _diskNormal.set(0, 0, 1).applyQuaternion(ctx.disk.quaternion).transformDirection(camera.matrixWorldInverse);
  ctx.photonRing.material.uniforms.uN.value.copy(_diskNormal);
  const size = renderer.getDrawingBufferSize(_renderSize);
  if (skyStarMat) { const t = performance.now() * 0.001; skyStarMat.uniforms.uTime.value = t; skyMidMat.uniforms.uTime.value = t; skyFlareMat.uniforms.uTime.value = t; }

  // pass 1: cena principal (desativa MSAA e usa UnsignedByteType quando qScale <= 0.75)
  const lowBw = qScale <= 0.75;
  const activeRtScene = lowBw ? rtSceneNoMsaa : rtScene;
  const activeRtBright = lowBw ? rtBrightLow : rtBright;
  const activeRtBlurA = lowBw ? rtBlurLowA : rtBlurA;
  const activeRtBlurB = lowBw ? rtBlurLowB : rtBlurB;
  renderer.setRenderTarget(activeRtScene);
  renderer.clear();
  renderer.render(scene, camera);
  sceneStats.calls = renderer.info.render.calls;
  sceneStats.triangles = renderer.info.render.triangles;
  sceneStats.points = renderer.info.render.points;
  sceneStats.lines = renderer.info.render.lines;

  // pass 2: extração seletiva de brilho (neon ciano / carmesim)
  passBright.mat.uniforms.tDiffuse.value = activeRtScene.texture;
  renderer.setRenderTarget(activeRtBright);
  renderer.render(passBright.scene, fsCam);

  // pass 3: blur dual-scale escalonado automaticamente por qScale
  const bloomDiv = qScale <= 0.72 ? 3 : 2;
  const bw = Math.max(2, size.x / bloomDiv), bh2 = Math.max(2, size.y / bloomDiv);
  const blurPasses = qScale >= VFX_CFG.bloom.qScalePasses2Min ? 2 : 1;
  let src = activeRtBright;
  for (let i = 0; i < blurPasses; i++) {
    passBlur.mat.uniforms.tDiffuse.value = src.texture;
    passBlur.mat.uniforms.uDir.value.set((1.0 + i) / bw, 0);
    renderer.setRenderTarget(activeRtBlurA);
    renderer.render(passBlur.scene, fsCam);
    passBlur.mat.uniforms.tDiffuse.value = activeRtBlurA.texture;
    passBlur.mat.uniforms.uDir.value.set(0, (1.0 + i) / bh2);
    renderer.setRenderTarget(activeRtBlurB);
    renderer.render(passBlur.scene, fsCam);
    src = activeRtBlurB;
  }

  let wideTex = activeRtBlurB.texture;
  let wideW = VFX_CFG.bloom.wideWeight;
  if (qScale >= VFX_CFG.bloom.qScaleWideMin) {
    const ww = Math.max(2, size.x / 4), wh = Math.max(2, size.y / 4);
    let wSrc = activeRtBlurB;
    for (let i = 0; i < 2; i++) {
      passBlur.mat.uniforms.tDiffuse.value = wSrc.texture;
      passBlur.mat.uniforms.uDir.value.set((1.8 + i * 1.1) / ww, 0);
      renderer.setRenderTarget(rtBlurWideA);
      renderer.render(passBlur.scene, fsCam);
      passBlur.mat.uniforms.tDiffuse.value = rtBlurWideA.texture;
      passBlur.mat.uniforms.uDir.value.set(0, (1.8 + i * 1.1) / wh);
      renderer.setRenderTarget(rtBlurWideB);
      renderer.render(passBlur.scene, fsCam);
      wSrc = rtBlurWideB;
    }
    wideTex = rtBlurWideB.texture;
  } else {
    wideW *= ctx.clamp((qScale - 0.55) / Math.max(0.01, VFX_CFG.bloom.qScaleWideMin - 0.55), 0.15, 1.0);
  }

  // Projeção do buraco negro em screen-space para a lente gravitacional (escalada por qScale)
  const aspect = size.x / Math.max(1, size.y);
  _bhProj.copy(ctx.bh.position).project(camera);
  let lensStr = 0;
  let bhRad = 0;
  if (_bhProj.z >= -1.0 && _bhProj.z <= 1.0) {
    _bhUv.set(_bhProj.x * 0.5 + 0.5, _bhProj.y * 0.5 + 0.5);
    _camRight.setFromMatrixColumn(camera.matrixWorld, 0).normalize();
    _bhEdge.copy(ctx.bh.position).addScaledVector(_camRight, ctx.state.R).project(camera);
    const dx = (_bhEdge.x - _bhProj.x) * 0.5 * aspect;
    const dy = (_bhEdge.y - _bhProj.y) * 0.5;
    bhRad = Math.hypot(dx, dy);
    const qLens = ctx.clamp((qScale - VFX_CFG.lens.qScaleMin) / Math.max(0.01, 1.0 - VFX_CFG.lens.qScaleMin), 0, 1);
    lensStr = VFX_CFG.lens.strength * qLens;
  }

  // pass 4: composição (lente + aberração cromática dinâmica + bloom dual-scale + ACES leve)
  const u = passComp.mat.uniforms;
  u.tScene.value = activeRtScene.texture;
  u.tBloom.value = activeRtBlurB.texture;
  u.tBloomWide.value = wideTex;
  u.uTightW.value = VFX_CFG.bloom.tightWeight;
  u.uWideW.value = wideW;
  u.uBhUv.value.copy(_bhUv);
  u.uBhRad.value = bhRad;
  u.uAspect.value = aspect;
  u.uLensStrength.value = lensStr;
  u.uTime.value = ctx.state.time;
  u.uFlash.value = ctx.state.flash;
  u.uHurt.value = ctx.state.hurt;
  u.uShake.value = ctx.state.shake;
  u.uFade.value = 1 - ctx.state.fade;
  let mbAmt = 0;
  if (qScale > VFX_CFG.motionBlur.qScaleMin) {
    const qMb = ctx.clamp((qScale - VFX_CFG.motionBlur.qScaleMin) / Math.max(0.01, 1.0 - VFX_CFG.motionBlur.qScaleMin), 0, 1);
    mbAmt = (ctx.state.motionBlur || 0) * VFX_CFG.motionBlur.strength * qMb;
  }
  u.uMotionBlur.value = mbAmt;
  renderer.setRenderTarget(null);
  renderer.render(passComp.scene, fsCam);
}

let qScale = 1;
function resize() {
  fitFrame();
  const w = FRAME_W, h = FRAME_H;
  renderer.setPixelRatio(basePixelRatio() * qScale);
  renderer.setSize(w, h, false);
  if (skyStarMat) skyStarMat.uniforms.uPR.value = skyMidMat.uniforms.uPR.value = skyFlareMat.uniforms.uPR.value = renderer.getPixelRatio();
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  const dbs = renderer.getDrawingBufferSize(_renderSize);
  passComp.mat.uniforms.uAspect.value = dbs.x / Math.max(1, dbs.y);
  const bloomDiv = qScale <= 0.72 ? 3 : 2;
  const bw = Math.max(2, Math.floor(dbs.x / bloomDiv));
  const bh = Math.max(2, Math.floor(dbs.y / bloomDiv));
  rtScene.setSize(dbs.x, dbs.y);
  rtSceneNoMsaa.setSize(dbs.x, dbs.y);
  rtBright.setSize(bw, bh);
  rtBlurA.setSize(bw, bh);
  rtBlurB.setSize(bw, bh);
  rtBrightLow.setSize(bw, bh);
  rtBlurLowA.setSize(bw, bh);
  rtBlurLowB.setSize(bw, bh);
  rtBlurWideA.setSize(Math.max(2, Math.floor(dbs.x / 4)), Math.max(2, Math.floor(dbs.y / 4)));
  rtBlurWideB.setSize(Math.max(2, Math.floor(dbs.x / 4)), Math.max(2, Math.floor(dbs.y / 4)));
  if (ctx.pMat) ctx.pMat.uniforms.uScale.value = dbs.y * 0.24;
  if (ctx.infallMat) ctx.infallMat.uniforms.uScale.value = dbs.y * 0.24;
  if (ctx.computeView) ctx.computeView();
}
let _orientTimer1 = 0;
let _orientTimer2 = 0;
function onOrientationResize() {
  resize();
  clearTimeout(_orientTimer1);
  clearTimeout(_orientTimer2);
  _orientTimer1 = setTimeout(resize, 120);
  _orientTimer2 = setTimeout(resize, 350);
}
window.addEventListener('resize', resize);
window.addEventListener('orientationchange', onOrientationResize);
window.addEventListener('pageshow', resize);
if (window.visualViewport) {
  window.visualViewport.addEventListener('resize', resize);
}

function getVfxDebug() {
  return {
    hasEnv: !!scene.environment,
    motionBlur: passComp.mat.uniforms.uMotionBlur.value,
  };
}

  Object.assign(ctx, {
    _topN,
    camera,
    canvas,
    discTex,
    fitFrame,
    getVfxDebug,
    glowTex,
    holeLight,
    lensTex,
    render,
    renderer,
    resize,
    ringTex,
    scene,
    sceneStats,
    shipLight,
    starCounts,
    topN,
    topUp,
  });
  Object.defineProperty(ctx, 'FRAME_H', { enumerable: true, configurable: true, get: () => FRAME_H, set: (v) => { FRAME_H = v; } });
  Object.defineProperty(ctx, 'FRAME_W', { enumerable: true, configurable: true, get: () => FRAME_W, set: (v) => { FRAME_W = v; } });
  Object.defineProperty(ctx, 'frameScale', { enumerable: true, configurable: true, get: () => frameScale, set: (v) => { frameScale = v; } });
  Object.defineProperty(ctx, 'qScale', { enumerable: true, configurable: true, get: () => qScale, set: (v) => { qScale = v; } });
  return ctx;
}
