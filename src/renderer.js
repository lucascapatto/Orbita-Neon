// Órbita Neon — Módulo de renderização WebGL, pós-processamento e céu procedural
// Fase 1: instâncias fixas (_renderSize, _diskNormal, _ringQ) reutilizadas entre frames.

import {
  SKY_R,
  TAU,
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
// quadro lógico fixo: tudo é desenhado em 390 x 844 e depois ampliado/reduzido por igual
let FRAME_W = 390, FRAME_H = 844;
let frameScale = 1;
function fitFrame() {
  const r = document.getElementById('safe').getBoundingClientRect();
  frameScale = Math.max(0.01, Math.min(r.width / FRAME_W, r.height / FRAME_H));
  const x = r.left + (r.width - FRAME_W * frameScale) / 2, y = r.top + (r.height - FRAME_H * frameScale) / 2;
  document.getElementById('frame').style.transform = 'translate(' + x + 'px,' + y + 'px) scale(' + frameScale + ')';
}
// resolução interna: acompanha o tamanho final do quadro, para não borrar quando ampliado
const basePixelRatio = () => Math.min(2.5, Math.min(window.devicePixelRatio || 1, 1.6) * frameScale);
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

scene.add(new T.AmbientLight(0x35466b, 1.15));
const holeLight = new T.PointLight(0x5fe0ff, 3.0, 220, 1.6);
scene.add(holeLight);
const shipLight = new T.PointLight(0xcfe0ff, 2.5, 95, 1.0);
scene.add(shipLight);
const rimLight = new T.DirectionalLight(0x8fb8ff, 0.85);
rimLight.position.set(18, 40, 26);
scene.add(rimLight);
// luzes de recorte: carmesim/âmbar por trás e ciano de lado
const hazardRim = new T.DirectionalLight(0xffa650, 0.55); hazardRim.position.set(-30, -12, -28); scene.add(hazardRim);
const allyRim = new T.DirectionalLight(0x35e6ff, 0.45); allyRim.position.set(-22, 14, 30); scene.add(allyRim);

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
const rtScene = new T.WebGLRenderTarget(2, 2, Object.assign({}, rtOpts, { depthBuffer: true, samples: isWebGL2 ? 4 : 0 }));
const rtBright = new T.WebGLRenderTarget(2, 2, rtOpts);
const rtBlurA = new T.WebGLRenderTarget(2, 2, rtOpts);
const rtBlurB = new T.WebGLRenderTarget(2, 2, rtOpts);

const fsCam = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1);
const fsGeo = new T.PlaneGeometry(2, 2);
const FS_VERT = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
function makePass(frag, uniforms) {
  const mat = new T.ShaderMaterial({ uniforms, vertexShader: FS_VERT, fragmentShader: frag, depthTest: false, depthWrite: false });
  const sc = new T.Scene();
  sc.add(new T.Mesh(fsGeo, mat));
  return { scene: sc, mat };
}
const passBright = makePass(
  'uniform sampler2D tDiffuse; uniform float uThreshold; uniform float uKnee; varying vec2 vUv;\n' +
  'void main(){ vec3 c = texture2D(tDiffuse, vUv).rgb; float l = dot(c, vec3(0.2126,0.7152,0.0722));\n' +
  '  float w = smoothstep(uThreshold, uThreshold + uKnee, l); gl_FragColor = vec4(c * w, 1.0); }',
  { tDiffuse: { value: null }, uThreshold: { value: 0.58 }, uKnee: { value: 0.5 } }
);
const passBlur = makePass(
  'uniform sampler2D tDiffuse; uniform vec2 uDir; varying vec2 vUv;\n' +
  'void main(){ vec3 s = texture2D(tDiffuse, vUv).rgb * 0.227027;\n' +
  '  s += (texture2D(tDiffuse, vUv + uDir * 1.3846).rgb + texture2D(tDiffuse, vUv - uDir * 1.3846).rgb) * 0.316216;\n' +
  '  s += (texture2D(tDiffuse, vUv + uDir * 3.2307).rgb + texture2D(tDiffuse, vUv - uDir * 3.2307).rgb) * 0.070270;\n' +
  '  gl_FragColor = vec4(s, 1.0); }',
  { tDiffuse: { value: null }, uDir: { value: new T.Vector2() } }
);
const passComp = makePass(
  'uniform sampler2D tScene; uniform sampler2D tBloom; uniform float uTime; uniform float uFlash; uniform float uHurt; uniform float uFade; varying vec2 vUv;\n' +
  'float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }\n' +
  'void main(){\n' +
  '  vec2 d = vUv - 0.5; float r2 = dot(d, d);\n' +
  '  vec2 ca = d * r2 * 0.010;\n' +
  '  vec3 base = vec3(texture2D(tScene, vUv + ca).r, texture2D(tScene, vUv).g, texture2D(tScene, vUv - ca).b);\n' +
  '  vec3 bloom = texture2D(tBloom, vUv).rgb;\n' +
  '  vec3 col = base + bloom * 0.95;\n' +
  '  col = col / (1.0 + col * 0.20);\n' +
  '  col += vec3(1.0, 0.72, 0.42) * uFlash * 0.30;\n' +
  '  float vig = smoothstep(0.92, 0.28, length(d * vec2(1.0, 0.92)) * 1.12);\n' +
  '  col *= mix(0.42, 1.0, vig);\n' +
  '  col = mix(col, col * vec3(1.0, 0.42, 0.38) + vec3(0.34, 0.02, 0.02) * (1.0 - vig), uHurt * 0.85);\n' +
  '  col += (hash(vUv * 900.0 + uTime) - 0.5) * 0.022;\n' +
  '  col *= uFade;\n' +
  '  gl_FragColor = vec4(max(col, 0.0), 1.0); }',
  { tScene: { value: null }, tBloom: { value: null }, uTime: { value: 0 }, uFlash: { value: 0 }, uHurt: { value: 0 }, uFade: { value: 1 } }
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

  // --- poeira de estrelas: milhares de pontos miúdos ---
  {
    const N = 14000, BAND = 0.58;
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
      const br = 0.62 + Math.pow(Math.random(), 1.5) * 1.15;
      col[i * 3] = c.r * br; col[i * 3 + 1] = c.g * br; col[i * 3 + 2] = c.b * br;
      sz[i] = 1.8 + Math.pow(Math.random(), 2.8) * 3.0;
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
          gl_PointSize = max(1.5, aSize * uPR);
        }`,
      fragmentShader: `
        varying vec3 vC;
        varying float vA;
        void main() {
          vec2 p = (gl_PointCoord - 0.5) * 2.0;
          float d = length(p);
          float a = clamp(1.0 - d * d * 0.30, 0.0, 1.0);
          gl_FragColor = vec4(vC * vA, a * vA);
        }`,
      transparent: true, depthWrite: false, blending: T.AdditiveBlending
    });
    const p = new T.Points(g, skyStarMat);
    p.frustumCulled = false;
    p.renderOrder = -20;
    scene.add(p);
  }

  // --- estrelas médias: pontos com halo suave ---
  {
    const M = 800;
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
      const br = 0.85 + Math.pow(Math.random(), 1.5) * 0.65;
      col[i * 3] = c.r * br; col[i * 3 + 1] = c.g * br; col[i * 3 + 2] = c.b * br;
      sz[i] = 3.2 + Math.pow(Math.random(), 1.6) * 5.0;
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

  // --- estrelas brilhantes com brilho em cruz (as que saltam aos olhos) ---
  {
    const M = 84;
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
      sz[i] = 13 + Math.pow(Math.random(), 2.0) * 46;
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
          a *= vA;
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


// estrelas miúdas em duas camadas de paralaxe
const parallaxStars = [[0.72, 2200, 420, 1.3, 0x9fb4e8], [0.4, 900, 260, 1.8, 0xe6f4ff]].map(([f, n, R, size, color]) => {
  const p = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const u = Math.random() * 2 - 1, a = Math.random() * Math.PI * 2, q = Math.sqrt(1 - u * u), r = R * (0.8 + Math.random() * 0.4);
    p.set([Math.cos(a) * q * r, u * r, Math.sin(a) * q * r], i * 3);
  }
  const g = new T.BufferGeometry(); g.setAttribute('position', new T.BufferAttribute(p, 3));
  const pts = new T.Points(g, new T.PointsMaterial({ color, size, sizeAttenuation: false, transparent: true, opacity: 0.7, depthWrite: false }));
  pts.frustumCulled = false; scene.add(pts);
  return { pts, f };
});

// Instâncias fixas reutilizadas entre frames para eliminar alocações no loop
const _renderSize = new T.Vector2();
const _diskNormal = new T.Vector3();
const _ringQ = new T.Quaternion();

function render() {
  ctx.updateRipples();
  ctx.updateBombShell();
  for (const l of parallaxStars) l.pts.position.copy(camera.position).multiplyScalar(l.f);
  ctx.photonRing.quaternion.copy(ctx.bh.getWorldQuaternion(_ringQ).invert().multiply(camera.quaternion));
  camera.updateMatrixWorld();
  _diskNormal.set(0, 0, 1).applyQuaternion(ctx.disk.quaternion).transformDirection(camera.matrixWorldInverse);
  ctx.photonRing.material.uniforms.uN.value.copy(_diskNormal);
  const size = renderer.getDrawingBufferSize(_renderSize);
  if (skyStarMat) { const t = performance.now() * 0.001; skyStarMat.uniforms.uTime.value = t; skyMidMat.uniforms.uTime.value = t; skyFlareMat.uniforms.uTime.value = t; }
  // pass 1: cena
  renderer.setRenderTarget(rtScene);
  renderer.clear();
  renderer.render(scene, camera);
  // pass 2: brilho
  passBright.mat.uniforms.tDiffuse.value = rtScene.texture;
  renderer.setRenderTarget(rtBright);
  renderer.render(passBright.scene, fsCam);
  // pass 3: blur ping-pong
  const bw = size.x / 2, bh2 = size.y / 2;
  let src = rtBright;
  for (let i = 0; i < 2; i++) {
    passBlur.mat.uniforms.tDiffuse.value = src.texture;
    passBlur.mat.uniforms.uDir.value.set((1.0 + i) / bw, 0);
    renderer.setRenderTarget(rtBlurA);
    renderer.render(passBlur.scene, fsCam);
    passBlur.mat.uniforms.tDiffuse.value = rtBlurA.texture;
    passBlur.mat.uniforms.uDir.value.set(0, (1.0 + i) / bh2);
    renderer.setRenderTarget(rtBlurB);
    renderer.render(passBlur.scene, fsCam);
    src = rtBlurB;
  }
  // pass 4: composição
  passComp.mat.uniforms.tScene.value = rtScene.texture;
  passComp.mat.uniforms.tBloom.value = rtBlurB.texture;
  passComp.mat.uniforms.uTime.value = ctx.state.time;
  passComp.mat.uniforms.uFlash.value = ctx.state.flash;
  passComp.mat.uniforms.uHurt.value = ctx.state.hurt;
  passComp.mat.uniforms.uFade.value = 1 - ctx.state.fade;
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
  rtScene.setSize(dbs.x, dbs.y);
  rtBright.setSize(Math.max(2, dbs.x / 2), Math.max(2, dbs.y / 2));
  rtBlurA.setSize(Math.max(2, dbs.x / 2), Math.max(2, dbs.y / 2));
  rtBlurB.setSize(Math.max(2, dbs.x / 2), Math.max(2, dbs.y / 2));
  ctx.pMat.uniforms.uScale.value = dbs.y * 0.24;
  ctx.infallMat.uniforms.uScale.value = dbs.y * 0.24;
  ctx.computeView();
}
window.addEventListener('resize', resize);



  Object.assign(ctx, {
    _topN,
    camera,
    canvas,
    discTex,
    fitFrame,
    glowTex,
    holeLight,
    lensTex,
    render,
    resize,
    ringTex,
    scene,
    shipLight,
    topN,
    topUp,
  });
  Object.defineProperty(ctx, 'FRAME_H', { enumerable: true, configurable: true, get: () => FRAME_H, set: (v) => { FRAME_H = v; } });
  Object.defineProperty(ctx, 'FRAME_W', { enumerable: true, configurable: true, get: () => FRAME_W, set: (v) => { FRAME_W = v; } });
  Object.defineProperty(ctx, 'frameScale', { enumerable: true, configurable: true, get: () => frameScale, set: (v) => { frameScale = v; } });
  Object.defineProperty(ctx, 'qScale', { enumerable: true, configurable: true, get: () => qScale, set: (v) => { qScale = v; } });
  return ctx;
}
