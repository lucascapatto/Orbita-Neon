// Órbita Neon — Entidades 3D, buraco negro, naves, partículas, asteroides, armas e IA do chefe
// Fase 1: lógica de física, colisão e IA preservada integralmente.

import {
  AST_BOUNCE,
  AST_MAX,
  AST_SHELLS,
  AST_TIERS,
  AUDIO_CFG,
  BOLT_RATIO,
  BOMB_CD,
  BOMB_FX_T,
  BOMB_ONDA,
  BOMB_POR_QUADRO,
  BOSS_BULLET_DMG,
  BOSS_BULLET_MAX,
  BOSS_BURST_GAP,
  BOSS_BURST_MAX,
  BOSS_BURST_MIN,
  BOSS_DASH_CD_MAX,
  BOSS_DASH_CD_MIN,
  BOSS_GUN_COOL,
  BOSS_GUN_HEAT,
  BOSS_GUN_LOCK_COOL,
  BOSS_GUN_RESUME,
  BOSS_HP_MAX,
  BOSS_HULL_DESGASTE,
  BOSS_MIN_FIRE_RANGE,
  BOSS_NITRO_COOL,
  BOSS_NITRO_HEAT,
  BOSS_NITRO_LOCK_COOL,
  BOSS_NITRO_MUL,
  BOSS_NITRO_RECHARGE,
  BOSS_NITRO_RESUME,
  BOSS_NITRO_TIME,
  BOSS_REPAIR_CD,
  BOSS_REPAIR_RATE,
  BOSS_REPAIR_TO,
  BOSS_RETREAT_HULL,
  BOSS_SEEKER_CD,
  BOSS_SEEKER_DMG,
  BOSS_SEEKER_RATIO,
  BOSS_SEEKER_REACH,
  BOSS_SEEKER_TURN_RATIO,
  BOSS_SPAWN_INVULN,
  BOSS_SPEED,
  BOSS_TRANSIT_MUL,
  BOSS_TRANSIT_R,
  BOSS_TURN,
  BULLET_HIT,
  BULLET_MAX,
  BULLET_REACH,
  DIFF_SHELL_CFG,
  DUST_MAX,
  GRAIN_MAX,
  INFALL_N,
  LEVEL_SHELLS,
  LIMIT_OUT,
  MISSILE_CD,
  MISSILE_MAX,
  MISSILE_MODEL_LEN,
  MISSILE_RATIO,
  MISSILE_REAL_M,
  MISSILE_TURN,
  PHYSICS_CFG,
  PUFF_MAX,
  P_MAX,
  RIP_N,
  SHIP_MODEL_LEN,
  SHIP_REF_DIMS,
  SHIP_SCALE,
  SHIP_TAIL,
  SHIP_TAIL_X,
  START_SHELL,
  TAU,
  VFX_CFG,
} from './config.js';
import { Sound } from './audio.js';

const T = window.THREE;

export function createEntities(ctx) {
/* ======================================================================
   BURACO NEGRO
   ====================================================================== */
const bh = new T.Group();
ctx.scene.add(bh);

// horizonte de eventos
const horizonMat = new T.MeshBasicMaterial({ color: 0x000000 });
const horizon = new T.Mesh(new T.SphereGeometry(1, 48, 32), horizonMat);
bh.add(horizon);

// aro de fóton (fresnel)
const rimMat = new T.ShaderMaterial({
  uniforms: { uColor: { value: new T.Color(0x5ff4ff) }, uPower: { value: 3.2 }, uInt: { value: 0.4 } },
  vertexShader: 'varying vec3 vN; varying vec3 vV; void main(){ vec4 mv = modelViewMatrix * vec4(position,1.0); vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }',
  fragmentShader: 'uniform vec3 uColor; uniform float uPower; uniform float uInt; varying vec3 vN; varying vec3 vV; void main(){ float f = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), uPower); gl_FragColor = vec4(uColor * f * uInt, f); }',
  transparent: true, blending: T.AdditiveBlending, depthWrite: false,
});
const rim = new T.Mesh(new T.SphereGeometry(1.045, 48, 32), rimMat);
bh.add(rim);

// disco de acreção (v18: alcance radial estendido e maior densidade de raios no mesmo shader)
const diskMat = new T.ShaderMaterial({
  uniforms: { uTime: { value: 0 }, uHeat: { value: 1 }, uR: { value: 3 } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `
    uniform float uTime; uniform float uHeat; varying vec2 vUv;
    float hash(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
    float noise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
      float a = hash(i), b = hash(i+vec2(1.0,0.0)), c = hash(i+vec2(0.0,1.0)), d = hash(i+vec2(1.0,1.0));
      return mix(mix(a,b,f.x), mix(c,d,f.x), f.y); }
    float fbm(vec2 p){ float v = 0.0, a = 0.55; for(int i=0;i<5;i++){ v += a*noise(p); p = mat2(1.6,1.2,-1.2,1.6)*p; a *= 0.5; } return v; }
    void main(){
      vec2 p = vUv*2.0 - 1.0; float r = length(p);
      if(r < 0.195 || r > 1.0) discard;
      float rr = (r - 0.195) / 0.805;
      vec2 dir = p / max(r, 1e-4);
      float d = uTime * (2.2 / (0.24 + rr * 1.55));
      float cs = cos(d), sn = sin(d);
      vec2 q = mat2(cs, -sn, sn, cs) * dir;
      float sw = fbm(q * 2.6 + vec2(rr * 5.0, uTime * 0.08));
      // v18: mais raios distribuídos ao longo de todo o novo comprimento radial (sem overdraw extra no mobile)
      float bands = fbm(vec2(rr * 240.0 + sw * 2.6, sw * 2.0));
      float thin = pow(0.5 + 0.5 * sin(rr * 460.0 + sw * 9.5), 3.6);
      float micro = pow(0.5 + 0.5 * sin(rr * 720.0 - sw * 5.5), 4.5) * (1.0 - smoothstep(0.74, 0.99, rr));
      float outerRings = pow(0.5 + 0.5 * sin(rr * 310.0 + sw * 6.0 + 1.7), 3.2) * smoothstep(0.18, 0.45, rr) * (1.0 - smoothstep(0.84, 1.0, rr));
      float amber = smoothstep(0.50, 0.72, fbm(vec2(rr * 108.0 + 7.3, sw)));
      vec3 col = mix(vec3(0.0, 0.16, 0.24), vec3(0.04, 0.72, 0.82), smoothstep(0.3, 0.7, bands));
      col = mix(col, vec3(1.0, 0.62, 0.30), amber * 0.9);
      col = mix(col, vec3(0.75, 1.0, 1.0), (thin * 0.78 + micro * 0.60 + outerRings * 0.52) * exp(-rr * 1.45));
      float knot = exp(-pow((rr - 0.18) / 0.06, 2.0)) * pow(max(0.0, q.x), 40.0);   // ponto quente em órbita
      float inten = (0.14 + 1.45 * bands * bands + 0.85 * thin + 0.55 * micro + 0.50 * outerRings) * (0.38 + 0.88 * exp(-rr * 1.45)) * uHeat;
      float edge = smoothstep(0.0, 0.035, rr) * (1.0 - smoothstep(0.72, 1.0, r));
      gl_FragColor = vec4(col * inten + vec3(0.8, 1.0, 1.0) * knot * 1.6, edge);
    }`,
  transparent: true, blending: T.AdditiveBlending, depthWrite: false, side: T.DoubleSide,
});
const diskGeo = new T.PlaneGeometry(2, 2);
const disk = new T.Mesh(diskGeo, diskMat);
disk.rotation.set(-Math.PI / 2 + 0.34, 0, 0.08);
disk.renderOrder = 3;
bh.add(disk);

// metade da FRENTE do disco: redesenhada por cima do aro redondo (cobre o aro de verdade)
const frontMat = diskMat.clone();
frontMat.uniforms = diskMat.uniforms;               // mesmo movimento e brilho do disco
frontMat.blending = T.NormalBlending;               // cobre o que está atrás, em vez de só somar luz
frontMat.vertexShader = 'varying vec2 vUv; varying float vSide; void main(){ vUv = uv; vec4 w = modelMatrix * vec4(position, 1.0); vec3 c = modelMatrix[3].xyz; vSide = dot(normalize(w.xyz - c), normalize(cameraPosition - c)); gl_Position = projectionMatrix * viewMatrix * w; }';
frontMat.fragmentShader = diskMat.fragmentShader
  .replace('varying vec2 vUv;', 'varying vec2 vUv; varying float vSide;')
  .replace('knot * 1.6, edge);', 'knot * 1.6, edge * smoothstep(0.0, 0.18, vSide) * (1.0 - smoothstep(0.76, 0.98, r)));');
const diskFront = new T.Mesh(diskGeo, frontMat);
diskFront.renderOrder = 8;                          // o aro redondo é 7
disk.add(diskFront);                                // acompanha posição, inclinação e tamanho do disco

// máscara preta: garante um centro absolutamente negro (horizonte de eventos)
const occluderMat = new T.SpriteMaterial({ map: ctx.discTex, color: 0x000000, transparent: true, depthWrite: false });
const occluder = new T.Sprite(occluderMat);
occluder.renderOrder = 6;
occluder.scale.setScalar(2.3);
bh.add(occluder);

// halo suave
const haloMat = new T.SpriteMaterial({ map: ctx.glowTex, color: 0x14b8d8, transparent: true, opacity: 0.26, blending: T.AdditiveBlending, depthWrite: false });
const halo = new T.Sprite(haloMat);
halo.renderOrder = 1;
bh.add(halo);

// aro de fóton brilhante
const photonMat = new T.SpriteMaterial({ map: ctx.lensTex, color: 0xffffff, transparent: true, opacity: 0.95, blending: T.AdditiveBlending, depthWrite: false });
const photon = new T.Sprite(photonMat);
photon.renderOrder = 4;
bh.add(photon);

// partículas em espiral caindo no buraco
const infallGeo = new T.BufferGeometry();
{
  const pos = new Float32Array(INFALL_N * 3);
  const aAng = new Float32Array(INFALL_N), aRad = new Float32Array(INFALL_N), aY = new Float32Array(INFALL_N),
    aSpd = new Float32Array(INFALL_N), aSize = new Float32Array(INFALL_N), aLife0 = new Float32Array(INFALL_N);
  for (let i = 0; i < INFALL_N; i++) {
    aAng[i] = ctx.rnd(TAU); aRad[i] = 0.52 + Math.pow(Math.random(), 0.7) * 0.48; aY[i] = ctx.rnd(-0.12, 0.12);
    aSpd[i] = ctx.rnd(0.45, 1.5); aSize[i] = ctx.rnd(1.0, 2.6); aLife0[i] = Math.random();
  }
  infallGeo.setAttribute('position', new T.BufferAttribute(pos, 3));
  infallGeo.setAttribute('aAng', new T.BufferAttribute(aAng, 1));
  infallGeo.setAttribute('aRad', new T.BufferAttribute(aRad, 1));
  infallGeo.setAttribute('aY', new T.BufferAttribute(aY, 1));
  infallGeo.setAttribute('aSpd', new T.BufferAttribute(aSpd, 1));
  infallGeo.setAttribute('aSize', new T.BufferAttribute(aSize, 1));
  infallGeo.setAttribute('aLife0', new T.BufferAttribute(aLife0, 1));
  infallGeo.boundingSphere = new T.Sphere(new T.Vector3(), 100);
}
const infallMat = new T.ShaderMaterial({
  uniforms: { uTime: { value: 0 }, uR: { value: 3 }, uScale: { value: 800 } },
  vertexShader: `
    attribute float aAng, aRad, aY, aSpd, aSize, aLife0;
    uniform float uTime, uR, uScale;
    varying float vA; varying float vT;
    void main(){
      float life = fract(uTime * 0.040 * aSpd + aLife0);
      float rad = mix(aRad * uR * 2.25, uR * 1.18, pow(life, 1.6));
      float ang = aAng + life * 2.2 * aSpd + (1.0 - life) * 1.5;
      vec3 pos = vec3(cos(ang) * rad, aY * uR * (1.0 - life * 0.9), sin(ang) * rad);
      float tilt = 0.34; float cy = cos(tilt), sy = sin(tilt);
      pos = vec3(pos.x, pos.y * cy - pos.z * sy, pos.y * sy + pos.z * cy);
      vec4 mv = modelViewMatrix * vec4(pos, 1.0);
      gl_Position = projectionMatrix * mv;
      gl_PointSize = aSize * uScale / max(-mv.z, 1.0);
      vA = sin(life * 3.14159) * (0.25 + 0.55 * (1.0 - life));
      vT = life;
    }`,
  fragmentShader: `
    varying float vA; varying float vT;
    void main(){
      vec2 c = gl_PointCoord - 0.5; float d = length(c);
      if(d > 0.5) discard;
      float a = smoothstep(0.5, 0.02, d) * vA;
      vec3 col = mix(vec3(1.0, 0.30, 0.05), vec3(1.0, 0.72, 0.30), 1.0 - vT);
      gl_FragColor = vec4(col * a * 0.42, a);
    }`,
  transparent: true, blending: T.AdditiveBlending, depthWrite: false,
});
const infall = new T.Points(infallGeo, infallMat);
infall.frustumCulled = false;
infall.renderOrder = 2;
ctx.scene.add(infall);

/* ======================================================================
   NAVE (JOGADOR + CHEFE DO NÍVEL 5)
   Modelo conforme a prancha de conceito: caça angular de casco grafite,
   asas em delta com faixas de luz ciano, duas nacelas no ombro com
   escapamentos em caixa e um propulsor redondo central. O chefe do
   nível 5 usa a mesma forma na paleta vermelha.
   ====================================================================== */
const ship = new T.Group();
let engineGlows = [];
const bossShip = new T.Group();
let bossEngineGlows = [];
let bossHullMat = null;

// casco facetado: anéis (meia seção, do topo à quilha) ligados ao longo de z (com UVs para PBR procedural)
function shipLoftGeo(stations) {
  const rings = stations.map((st) => {
    const h = st.ring, r = [];
    for (let i = 0; i < h.length; i++) r.push([h[i][0], h[i][1], st.z]);
    for (let i = h.length - 2; i >= 1; i--) r.push([-h[i][0], h[i][1], st.z]);
    return r;
  });
  const v = [];
  const uv = [];
  const pushPt = (p) => {
    v.push(p[0], p[1], p[2]);
    uv.push(p[0] * 0.55 + p[1] * 0.35, p[2] * 0.45);
  };
  for (let i = 0; i < rings.length - 1; i++) {
    const A = rings[i], B = rings[i + 1], n = A.length;
    for (let j = 0; j < n; j++) {
      const k = (j + 1) % n;
      pushPt(A[j]); pushPt(A[k]); pushPt(B[k]);
      pushPt(A[j]); pushPt(B[k]); pushPt(B[j]);
    }
  }
  const last = rings[rings.length - 1];
  for (let j = 0; j < last.length; j++) {
    const k = (j + 1) % last.length;
    pushPt(last[j]); pushPt(last[k]); pushPt([0, 0, last[j][2]]);
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.BufferAttribute(new Float32Array(v), 3));
  g.setAttribute('uv', new T.BufferAttribute(new Float32Array(uv), 2));
  g.computeVertexNormals();
  return g;
}
// placa extrudada a partir de um contorno no plano x-z (lista [[x, z], ...])
function shipPlateGeo(pts, depth, bevel) {
  const sh = new T.Shape();
  pts.forEach((p, i) => { if (i === 0) sh.moveTo(p[0], -p[1]); else sh.lineTo(p[0], -p[1]); });
  sh.closePath();
  const g = new T.ExtrudeGeometry(sh, { depth, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 1, steps: 1, curveSegments: 1 });
  g.rotateX(-Math.PI / 2);
  g.computeVertexNormals();
  return g;
}

// Texturas PBR procedurais compartilhadas entre a nave do jogador e o chefe (metal escovado gasto + painéis + rebites)
function makeShipPbrMaps() {
  const S = 256;
  const cRough = document.createElement('canvas');
  const cMetal = document.createElement('canvas');
  const cBump = document.createElement('canvas');
  cRough.width = cMetal.width = cBump.width = S;
  cRough.height = cMetal.height = cBump.height = S;
  const rCtx = cRough.getContext('2d');
  const mCtx = cMetal.getContext('2d');
  const bCtx = cBump.getContext('2d');
  const rImg = rCtx.createImageData(S, S);
  const mImg = mCtx.createImageData(S, S);
  const bImg = bCtx.createImageData(S, S);
  const rD = rImg.data, mD = mImg.data, bD = bImg.data;

  // Pseudo-ruído determinístico rápido para manter visual consistente e sem custo por frame
  const hash = (ix, iy) => {
    const n = Math.sin(ix * 127.1 + iy * 311.7) * 43758.5453123;
    return n - Math.floor(n);
  };

  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const idx = (y * S + x) * 4;
      // Linhas de metal escovado no eixo longitudinal + variação suave de oxidação/fuligem
      const brush = (hash(x >> 2, y) - 0.5) * 18 + Math.sin(y * 0.42 + x * 0.03) * 6;
      const mottle = Math.sin(x * 0.065) * Math.cos(y * 0.055) * 14 + Math.sin((x + y) * 0.09) * 8;
      // Grade de painéis aeronáuticos (linhas principais a cada 64 px e secundárias a cada 32 px)
      const gx = x & 63, gy = y & 63;
      const isMajorSeam = gx === 0 || gy === 0 || gx === 63 || gy === 63;
      const isBevel = !isMajorSeam && (gx === 1 || gy === 1);
      const isSubSeam = ((x & 31) === 0 && (y & 63) < 40) || ((y & 31) === 0 && (x & 63) < 48);
      // Desgaste metálico nas bordas dos painéis
      const edgeWear = (gx < 4 || gx > 59 || gy < 4 || gy > 59) && !isMajorSeam ? 1 : 0;
      const scratch = hash(x, (y >> 1) + 77) > 0.992 ? 1 : 0;
      // Rebites sutis junto às junções principais
      const rivet = (!isMajorSeam && ((gx === 5 || gx === 58) && (gy % 16 === 8) || (gy === 5 || gy === 58) && (gx % 16 === 8))) ? 1 : 0;

      let rough = 128 + brush * 0.8 + mottle;
      let metal = 228 + brush * 0.25 - Math.max(0, mottle) * 0.9;
      let bump = 128 + brush * 0.55;

      if (isMajorSeam) {
        rough = 188;
        metal = 120;
        bump = 70;
      } else if (isSubSeam) {
        rough = 168;
        metal = 148;
        bump = 92;
      } else if (isBevel) {
        rough = 72;
        metal = 242;
        bump = 170;
      } else if (edgeWear) {
        const wearAmt = 0.5 + 0.5 * hash(x >> 1, y >> 1);
        rough -= 42 * wearAmt;
        metal += 10 * wearAmt;
        bump += 8 * wearAmt;
      }
      if (scratch) {
        rough = 54;
        metal = 245;
        bump = 158;
      }
      if (rivet) {
        rough = 92;
        bump = 188;
      }

      const rv = ctx.clamp(Math.round(rough), 38, 220);
      const mv = ctx.clamp(Math.round(metal), 96, 250);
      const bv = ctx.clamp(Math.round(bump), 40, 215);
      rD[idx] = rD[idx + 1] = rD[idx + 2] = rv; rD[idx + 3] = 255;
      mD[idx] = mD[idx + 1] = mD[idx + 2] = mv; mD[idx + 3] = 255;
      bD[idx] = bD[idx + 1] = bD[idx + 2] = bv; bD[idx + 3] = 255;
    }
  }

  rCtx.putImageData(rImg, 0, 0);
  mCtx.putImageData(mImg, 0, 0);
  bCtx.putImageData(bImg, 0, 0);

  const mkTex = (cv) => {
    const tex = new T.CanvasTexture(cv);
    tex.wrapS = T.RepeatWrapping;
    tex.wrapT = T.RepeatWrapping;
    tex.anisotropy = 4;
    tex.needsUpdate = true;
    return tex;
  };
  return { roughMap: mkTex(cRough), metalMap: mkTex(cMetal), bumpMap: mkTex(cBump) };
}
const shipPbrMaps = makeShipPbrMaps();

// Geometrias compartilhadas do jato de plasma animado e pequenos greebles repetidos (escala real v27 em metros)
const plasmaOuterGeo = new T.CylinderGeometry(0.48, 0.05, 3.3, 14, 10, true);
plasmaOuterGeo.translate(0, -1.65, 0);
plasmaOuterGeo.rotateX(Math.PI / 2);
const plasmaCoreGeo = new T.CylinderGeometry(0.26, 0.025, 2.2, 10, 6, true);
plasmaCoreGeo.translate(0, -1.10, 0);
plasmaCoreGeo.rotateX(Math.PI / 2);
const petalGeoShared = new T.BoxGeometry(0.24, 0.07, 0.68);
const actuatorGeoShared = new T.BoxGeometry(0.065, 0.08, 0.40);

const PLASMA_VERT = `
  uniform float uTime;
  uniform float uThrust;
  uniform float uNitro;
  varying float vAlong;
  varying vec2 vUv;
  varying vec3 vN;
  varying vec3 vV;
  void main() {
    vUv = uv;
    vAlong = clamp(1.0 - uv.y, 0.0, 1.0);
    vec3 p = position;
    float ang = atan(p.y, p.x);
    float turb = sin(uTime * 34.0 + vAlong * 12.0 + ang * 3.0) * 0.055 * vAlong * (0.4 + uThrust * 0.6 + uNitro * 0.4);
    p.xy *= 1.0 + turb;
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    vN = normalize(normalMatrix * normal);
    vV = normalize(-mv.xyz);
    gl_Position = projectionMatrix * mv;
  }`;

const PLASMA_FRAG = `
  uniform float uTime;
  uniform float uThrust;
  uniform float uNitro;
  uniform float uIsCore;
  uniform vec3 uCoreCol;
  uniform vec3 uMidCol;
  uniform vec3 uEdgeCol;
  varying float vAlong;
  varying vec2 vUv;
  varying vec3 vN;
  varying vec3 vV;
  void main() {
    float spd = 14.0 + uThrust * 12.0 + uNitro * 10.0;
    float fil = 0.5 + 0.5 * sin(vAlong * 16.0 - uTime * spd + sin(vUv.x * 18.8495 + uTime * 5.0) * 1.4);
    float mach = pow(0.5 + 0.5 * sin(vAlong * 22.0 - uTime * (18.0 + uNitro * 8.0)), 4.0) * (0.35 + uNitro * 0.65);
    float env = smoothstep(0.0, 0.07, vAlong) * pow(max(0.0, 1.0 - vAlong), 1.25);
    float fres = pow(abs(dot(normalize(vN), normalize(vV))), 0.72);
    float vis = smoothstep(0.02, 0.16, uThrust);
    vec3 col = mix(uEdgeCol, uMidCol, clamp(fil * 0.72 + mach * 0.38 + uNitro * 0.18, 0.0, 1.0));
    col = mix(col, uCoreCol, clamp(uIsCore * 0.72 + (1.0 - vAlong) * 0.52 + mach * 0.42, 0.0, 1.0));
    float intensity = env * fres * vis * (uIsCore > 0.5 ? (0.95 + uNitro * 0.32) : (0.62 + fil * 0.36 + mach * 0.44 + uNitro * 0.24));
    gl_FragColor = vec4(col * intensity, clamp(intensity, 0.0, 0.92));
  }`;

function makePlasmaExhaust(isBoss) {
  const group = new T.Group();
  group.position.set(0, 0.28, -5.78);
  const mkMat = (isCore) => new T.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uThrust: { value: 0 },
      uNitro: { value: 0 },
      uIsCore: { value: isCore ? 1 : 0 },
      uCoreCol: { value: new T.Color(isBoss ? 0xffeed2 : 0xcfffff) },
      uMidCol: { value: new T.Color(isBoss ? 0xff422e : 0x1fdcff) },
      uEdgeCol: { value: new T.Color(isBoss ? 0x8f0a16 : 0x0b3dff) },
    },
    vertexShader: PLASMA_VERT,
    fragmentShader: PLASMA_FRAG,
    transparent: true,
    depthWrite: false,
    blending: T.AdditiveBlending,
    side: T.DoubleSide,
  });
  const outerMat = mkMat(false);
  const coreMat = mkMat(true);
  const outer = new T.Mesh(plasmaOuterGeo, outerMat);
  const core = new T.Mesh(plasmaCoreGeo, coreMat);
  outer.renderOrder = 5;
  core.renderOrder = 6;
  group.add(outer);
  group.add(core);
  group.visible = false;
  return { group, outerMat, coreMat, smoothThrust: 0, smoothNitro: 0 };
}

function updatePlasmaExhaust(grp, time, thrust, nitroOn, dt) {
  const ex = grp && grp.userData.exhaust;
  if (!ex) return;
  const k = 1 - Math.exp(-12 * Math.max(0.001, dt || 0.016));
  ex.smoothThrust += (ctx.clamp(thrust, 0, 1.6) - ex.smoothThrust) * k;
  ex.smoothNitro += ((nitroOn ? 1 : 0) - ex.smoothNitro) * k;
  const vis = ex.smoothThrust > 0.015;
  ex.group.visible = vis;
  if (!vis) return;
  const flutter = Math.sin(time * 48.0) * 0.03;
  const radS = 0.84 + ex.smoothThrust * 0.20 + ex.smoothNitro * 0.14 + flutter * 0.35;
  const lenS = 0.42 + ex.smoothThrust * 1.15 + ex.smoothNitro * 0.85 + flutter * 1.8;
  ex.group.scale.set(radS, radS, lenS);
  const ou = ex.outerMat.uniforms, cu = ex.coreMat.uniforms;
  ou.uTime.value = cu.uTime.value = time;
  ou.uThrust.value = cu.uThrust.value = ex.smoothThrust;
  ou.uNitro.value = cu.uNitro.value = ex.smoothNitro;
}

// Paletas pré-definidas por equipe (P1/Solo/Tutorial = Preto fosco + Azul/Ciano, P2 = Vermelho/Laranja)
const SHIP_TEAM_PALETTES = {
  blue: {
    hull: 0x26303c, hullEm: 0x07121c,
    wing: 0x1d2530, wingEm: 0x050e17,
    plate: 0x151c25, accent: 0x3b4859, dark: 0x0f141c,
    glow: 0x00f0ff, nozzle: 0xb6f8ff,
    glass: 0x2296d8, glassEm: 0x062d48,
    line: 0x090e14, frame: 0x5c6e80,
    dashGreen: 0x5dffb2, dashAmber: 0xffb84d,
    spriteGlow: 0x6fdcff,
    exCore: 0xcfffff, exMid: 0x1fdcff, exEdge: 0x0b3dff,
    laser: 0xa8f0ff, flash: 0x56d8ff,
    suit: 0x12161e, gloveGlow: 0x00f0ff,
  },
  red: {
    hull: 0xa62028, hullEm: 0x2a0508,
    wing: 0x841820, wingEm: 0x200406,
    plate: 0x68141a, accent: 0xb83840, dark: 0x24080d,
    glow: 0xff4a38, nozzle: 0xff9e7a,
    glass: 0xc84838, glassEm: 0x3b0c08,
    line: 0x2b0407, frame: 0xb05058,
    dashGreen: 0xff7055, dashAmber: 0xffb347,
    spriteGlow: 0xff3b3b,
    exCore: 0xffeed2, exMid: 0xff422e, exEdge: 0x8f0a16,
    laser: 0xff5a48, flash: 0xff4a38,
    suit: 0x141216, gloveGlow: 0xff4a38,
  },
};
let localMissileMats = null;

function buildShip(grp, glows, isBoss, isEnemy, withCockpitDetail) {
  const enemy = !!isBoss || !!isEnemy;
  const pal = enemy ? SHIP_TEAM_PALETTES.red : SHIP_TEAM_PALETTES.blue;
  // Materiais PBR procedurais com aparência de metal aeroespacial gasto (reutilizando texturas compartilhadas)
  const pbr = (color, extra) => new T.MeshStandardMaterial(Object.assign({
    color,
    metalness: 0.84,
    roughness: 0.44,
    roughnessMap: shipPbrMaps.roughMap,
    metalnessMap: shipPbrMaps.metalMap,
    bumpMap: shipPbrMaps.bumpMap,
    bumpScale: 0.015,
    envMapIntensity: 1.25,
    flatShading: true,
    side: T.DoubleSide,
  }, extra));
  const hullHex = pal.hull;
  const glowHex = pal.glow;
  const hullMat = pbr(hullHex, {
    metalness: 0.86, roughness: 0.44, bumpScale: 0.016, envMapIntensity: 1.25,
    emissive: pal.hullEm, emissiveIntensity: 0.45,
  });
  const wingMat = pbr(pal.wing, {
    metalness: 0.80, roughness: 0.50, bumpScale: 0.014, envMapIntensity: 1.15,
    emissive: pal.wingEm, emissiveIntensity: 0.42,
  });
  const plateMat = pbr(pal.plate, {
    metalness: 0.90, roughness: 0.36, bumpScale: 0.015, envMapIntensity: 1.35,
  });
  const accentMat = new T.MeshStandardMaterial({
    color: pal.accent,
    metalness: 0.92,
    roughness: 0.30,
    roughnessMap: shipPbrMaps.roughMap,
    bumpMap: shipPbrMaps.bumpMap,
    bumpScale: 0.010,
    envMapIntensity: 1.45,
    flatShading: true,
    side: T.DoubleSide,
  });
  const darkMat = new T.MeshStandardMaterial({
    color: pal.dark,
    metalness: 0.55,
    roughness: 0.68,
    bumpMap: shipPbrMaps.bumpMap,
    bumpScale: 0.010,
    envMapIntensity: 0.85,
    flatShading: true,
    side: T.DoubleSide,
  });
  const glowMat = new T.MeshBasicMaterial({ color: glowHex, side: T.DoubleSide });
  const nozzleMat = new T.MeshBasicMaterial({ color: pal.nozzle, side: T.DoubleSide });
  const glassMat = new T.MeshStandardMaterial({
    color: pal.glass,
    metalness: 0.10,
    roughness: 0.06,
    envMapIntensity: 0.70,
    transparent: true,
    opacity: 0.20,
    depthWrite: false,
    emissive: pal.glassEm,
    emissiveIntensity: 0.04,
    flatShading: false,
    side: T.DoubleSide,
  });
  const lineMat = new T.LineBasicMaterial({ color: pal.line });
  const frameMat = new T.LineBasicMaterial({ color: pal.frame });
  const dashGreenMat = new T.MeshBasicMaterial({ color: pal.dashGreen, side: T.DoubleSide });
  const dashAmberMat = new T.MeshBasicMaterial({ color: pal.dashAmber, side: T.DoubleSide });
  const glowCol = pal.spriteGlow;
  grp.userData.team = enemy ? 'red' : 'blue';
  grp.userData.hullColorHex = hullHex;
  grp.userData.glowColorHex = glowHex;
  const V = (x, y, z) => new T.Vector3(x, y, z);

  const add = (geo, mat, parent, x, y, z) => {
    const m = new T.Mesh(geo, mat);
    m.position.set(x || 0, y || 0, z || 0);
    (parent || grp).add(m);
    return m;
  };
  const box = (w, h, d, mat, parent, x, y, z) => add(new T.BoxGeometry(w, h, d), mat, parent, x, y, z);
  const edges = (mesh, mat) => mesh.add(new T.LineSegments(new T.EdgesGeometry(mesh.geometry, 18), mat || lineMat));
  const lines = (pts, parent) => (parent || grp).add(new T.Line(new T.BufferGeometry().setFromPoints(pts.map((p) => V(p[0], p[1], p[2]))), lineMat));
  // faixa de luz: fita achatada que acompanha uma sequência de pontos sobre a superfície
  const strip = (pts, w, parent) => {
    const v = [];
    for (let i = 0; i < pts.length - 1; i++) {
      const a = V(...pts[i]), b = V(...pts[i + 1]), d = b.clone().sub(a).normalize();
      const s = V(d.z, 0, -d.x).normalize().multiplyScalar(w / 2);
      a.addScaledVector(d, -w * 0.3); b.addScaledVector(d, w * 0.3);
      const q = [a.clone().add(s), a.clone().sub(s), b.clone().sub(s), b.clone().add(s)];
      [0, 1, 2, 0, 2, 3].forEach((k) => v.push(q[k].x, q[k].y, q[k].z));
    }
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(v, 3));
    add(g, glowMat, parent);
  };
  // placa facetada: contorno no plano x-z com altura própria em cada ponto (com UVs para PBR)
  const slab = (pts, top, bot, mat, parent) => {
    const n = pts.length, v = [], uv = [];
    const tri = T.ShapeUtils.triangulateShape(pts.map((p) => new T.Vector2(p[0], p[1])), []);
    const put = (i, f) => {
      const px = pts[i][0], pz = pts[i][1], py = f(px, pz);
      v.push(px, py, pz);
      uv.push(px * 0.55 + py * 0.4, pz * 0.55);
    };
    tri.forEach((t) => { t.forEach((i) => put(i, top)); t.forEach((i) => put(i, bot)); });
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      put(i, top); put(j, top); put(j, bot); put(i, top); put(j, bot); put(i, bot);
    }
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(v, 3));
    g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
    g.computeVertexNormals();
    const m = add(g, mat, parent);
    edges(m);
    return m;
  };

  // ---- fuselagem unificada v27 (1 unidade = 1 metro): comprimento 12.0 m (z: -6.00 .. +6.00), envergadura 8.4 m (x: ±4.20), altura 3.2 m (y: -0.75 .. +2.45)
  // Bico em cinzel angular descendo de y=0.88 (z=+2.22) até y=0.48 (z=+6.00) para a ponta fina aparecer logo acima do console central em 1ª pessoa.
  // A seção entre z=0.55 e z=2.12 é rebaixada no dorso (y=0.56) formando a banheira real do cockpit (sem atravessar mostradores, botões ou piloto).
  // z, dorso, [x,y] ombro, [x,y] quina lateral, quilha inferior
  const F = [
    [6.00, 0.48, 0.16, 0.36, 0.22, 0.18, 0.12],
    [4.60, 0.70, 0.42, 0.52, 0.68, 0.16, -0.14],
    [3.35, 0.85, 0.64, 0.58, 1.04, 0.14, -0.34],
    [2.22, 0.88, 0.72, 0.62, 1.18, 0.10, -0.46],
    [2.12, 0.56, 0.72, 0.60, 1.18, 0.10, -0.46],
    [0.55, 0.56, 0.82, 0.62, 1.24, 0.08, -0.52],
    [0.45, 0.90, 0.82, 0.66, 1.24, 0.08, -0.52],
    [-2.20, 0.96, 0.84, 0.68, 1.20, 0.06, -0.54],
    [-4.30, 0.84, 0.74, 0.58, 1.04, 0.05, -0.46],
    [-5.55, 0.66, 0.58, 0.46, 0.84, 0.04, -0.32],
  ];
  edges(add(shipLoftGeo(F.map((s) => ({ z: s[0], ring: [[0, s[1]], [s[2], s[3]], [s[4], s[5]], [0, s[6]]] }))), hullMat));
  const at = (z) => {                                  // seção da fuselagem interpolada em z
    let i = 0;
    while (i < F.length - 2 && z < F[i + 1][0]) i++;
    const k = ctx.clamp((F[i][0] - z) / (F[i][0] - F[i + 1][0]), 0, 1);
    return F[i].map((v, j) => v + (F[i + 1][j] - v) * k);
  };
  const skin = (sx, z, t) => { const s = at(z); return [sx * (s[2] + (s[4] - s[2]) * t), s[3] + (s[5] - s[3]) * t + 0.045, z]; };

  const wTop = (x) => 0.24 - 0.12 * ctx.clamp((x - 1.2) / 3.0, 0, 1);
  const wBot = (x) => -0.14 + 0.07 * ctx.clamp((x - 1.2) / 3.0, 0, 1);
  const wp = (x, z) => [x, wTop(x) + 0.025, z];

  [-1, 1].forEach((sx) => {
    const side = new T.Group();
    side.scale.x = sx;
    grp.add(side);
    // ---- asa em delta angular até x = ±4.20 (envergadura total exata: 8.40 m)
    slab([[1.05, 1.95], [1.92, 0.55], [4.20, -2.55], [4.08, -3.55], [2.45, -3.65], [0.95, -4.45]], wTop, wBot, wingMat, side);
    // placas em relevo e linhas de painel (prancha ortográfica)
    slab([[1.65, -0.55], [2.48, -0.92], [3.35, -2.15], [2.85, -2.70], [1.72, -2.42]], (x) => wTop(x) + 0.045, wTop, plateMat, side);
    slab([[2.15, -2.95], [3.78, -3.20], [3.72, -3.42], [2.22, -3.48]], (x) => wTop(x) + 0.032, wTop, plateMat, side);
    lines([wp(1.92, 0.55), wp(2.55, -0.92), wp(4.06, -2.68)], side);
    lines([wp(1.52, -2.78), wp(4.08, -3.12)], side);
    lines([wp(2.45, -3.65), wp(2.32, -2.45), wp(2.48, -0.92)], side);
    // entrantes/grelhas traseiras superiores
    for (let i = 0; i < 4; i++) box(0.055, 0.035, 0.28, darkMat, side, 3.12 + i * 0.14, wTop(3.3) + 0.02, -2.28 - i * 0.11);
    // carenagem chanfrada sobre o ombro + friso metálico
    slab([[0.64, 0.90], [1.26, 0.35], [1.34, -1.95], [0.76, -2.55]], (x, z) => at(z)[1] * 0.78 + 0.08, (x, z) => at(z)[1] * 0.62, plateMat, side);
    box(0.11, 0.06, 2.05, accentMat, side, 1.02, 0.64, -0.92).rotation.y = -0.05;
    // entradas de ar duplas dianteiras (fiel à vista frontal/lateral da prancha)
    const intake = box(0.68, 0.52, 1.55, plateMat, side, 1.45, 0.18, 2.40);
    intake.rotation.set(0.03, -0.10, 0.08);
    edges(intake);
    box(0.50, 0.36, 0.16, darkMat, side, 1.49, 0.16, 3.14).rotation.y = -0.10;
    box(0.06, 0.38, 0.68, accentMat, side, 1.48, 0.16, 2.86).rotation.y = -0.10;
    box(0.44, 0.045, 0.08, glowMat, side, 1.48, 0.29, 3.19).rotation.y = -0.10;
    // carenagem de escape lateral auxiliar (prancha vista traseira)
    box(0.64, 0.36, 1.65, plateMat, side, 1.24, 0.20, -4.65);
    box(0.46, 0.18, 0.08, glowMat, side, 1.24, 0.20, -5.50);
    box(0.40, 0.12, 0.06, nozzleMat, side, 1.24, 0.20, -5.52);
    // derivas traseiras inclinadas duplas (topo exato y = +2.45 m)
    const fin = new T.Group();
    fin.position.set(1.48, 0.68, -3.75);
    fin.rotation.z = -0.34;
    side.add(fin);
    slab([[-0.08, 0.88], [0.08, 0.88], [0.08, -1.06], [-0.08, -1.06]], () => 1.88, () => 0.0, plateMat, fin);
    box(0.18, 0.12, 1.56, accentMat, fin, 0, 0.06, -0.06);
    box(0.055, 1.62, 0.085, glowMat, fin, 0, 0.88, -1.00);
    // quilhas ventrais angulares (base exata y = -0.75 m → altura total exata 3.20 m)
    const vFin = box(0.075, 0.56, 1.25, plateMat, side, 1.38, -0.46, -3.45);
    vFin.rotation.z = 0.28;
    edges(vFin);
    box(0.045, 0.42, 0.065, glowMat, side, 1.44, -0.50, -4.05).rotation.z = 0.28;
    // winglet na ponta da asa
    const winglet = box(0.09, 0.42, 0.96, accentMat, side, 4.14, 0.24, -3.05);
    winglet.rotation.z = -0.44;
    edges(winglet);
    // canards dianteiros agressivos (chefe do nível 5)
    if (isBoss) {
      slab([[0.58, 4.35], [1.62, 3.45], [1.46, 2.92], [0.64, 3.25]], () => 0.18, () => 0.04, accentMat, side);
      strip([[0.72, 0.20, 4.12], [1.50, 0.20, 3.40]], 0.055, side);
    }
    // filetes neon contínuos nas asas (vistas superior e inferior da prancha)
    strip([wp(1.56, 0.92), wp(2.38, -1.42), wp(3.78, -2.86), wp(4.14, -2.62)], 0.095, side);
    strip([[1.76, wBot(1.76) - 0.02, -0.20], [3.86, wBot(3.86) - 0.02, -2.86]], 0.06, side);
    box(0.09, 0.07, 0.26, glowMat, side, 4.16, 0.02, -3.38);
    // canhão sob a asa (x = ±2.85, y = -0.28, boca em z = +0.85)
    const tube = (r0, r1, len, z, mat) => { const m = add(new T.CylinderGeometry(r0, r1, len, 10), mat, side, 2.85, -0.28, z); m.rotation.x = Math.PI / 2; };
    box(0.24, 0.22, 0.82, darkMat, side, 2.85, -0.14, -1.65);
    tube(0.20, 0.20, 1.75, -1.65, plateMat);
    tube(0.11, 0.20, 0.48, -2.72, darkMat);
    tube(0.11, 0.11, 1.65, 0.02, darkMat);
    tube(0.15, 0.15, 0.18, -0.58, accentMat);
    tube(0.14, 0.14, 0.28, 0.68, accentMat);
    tube(0.08, 0.08, 0.12, 0.86, glowMat);
    box(0.06, 0.06, 1.25, glowMat, side, 3.04, -0.28, -1.65);
    // filetes neon laterais ao longo do bico e fuselagem (visíveis na ponta em 1ª pessoa)
    strip([skin(sx, 5.65, 0.90), skin(sx, 4.60, 0.88), skin(sx, 3.35, 0.82), skin(sx, 2.25, 0.68), skin(sx, 0.55, 0.42), skin(sx, -1.80, 0.34)], 0.065);
    lines([skin(sx, 5.75, 0.15), skin(sx, 3.40, 0.20), skin(sx, 0.55, 0.12)]);
    // trilhos laterais da moldura do canopy
    box(0.14, 0.12, 2.80, plateMat, null, sx * 0.62, 0.84, 1.95).rotation.x = 0.04;
  });

  // ---- dorso traseiro: espinha angular, grelhas e reforços
  slab([[-0.44, 0.58], [0.44, 0.58], [0.60, -1.55], [0.40, -3.55], [-0.40, -3.55], [-0.60, -1.55]], (x, z) => at(z)[1] + 0.12, (x, z) => at(z)[1] - 0.10, plateMat);
  box(0.46, 0.18, 0.72, darkMat, null, 0, 1.06, -2.55);
  box(0.24, 0.08, 0.30, accentMat, null, 0, 1.18, -2.48);
  for (let i = 0; i < 5; i++) box(0.54, 0.04, 0.08, darkMat, null, 0, 1.02, -3.15 - i * 0.16);
  // Crista dorsal exclusiva do chefe
  if (isBoss) {
    box(0.10, 0.55, 1.18, accentMat, null, 0, 1.38, -2.05).rotation.x = 0.26;
    box(0.06, 0.09, 0.92, glowMat, null, 0, 1.58, -2.35).rotation.x = 0.26;
  }

  // ---- propulsor redondo central vetorial detalhado (12 pétalas + atuadores + anéis brilhantes)
  const cyl = (r1, r2, len, z, mat) => { const m = add(new T.CylinderGeometry(r1, r2, len, 20, 1, true), mat, null, 0, 0.28, z); m.rotation.x = Math.PI / 2; return m; };
  edges(cyl(0.62, 0.70, 0.78, -4.45, hullMat));
  edges(cyl(0.76, 0.76, 0.44, -5.06, plateMat));
  cyl(0.66, 0.80, 0.62, -5.56, darkMat);
  [-4.76, -5.30].forEach((z) => add(new T.TorusGeometry(0.74, 0.048, 8, 28), glowMat, null, 0, 0.28, z));
  for (let i = 0; i < 12; i++) {
    const a = i * Math.PI / 6;
    const ca = Math.cos(a), sa = Math.sin(a);
    const pHolder = new T.Group();
    pHolder.position.set(ca * 0.74, 0.28 + sa * 0.74, -5.62);
    pHolder.rotation.z = a + Math.PI / 2;
    const petal = new T.Mesh(petalGeoShared, i % 2 === 0 ? plateMat : accentMat);
    petal.rotation.x = 0.20;
    pHolder.add(petal);
    grp.add(pHolder);
    const aHolder = new T.Group();
    aHolder.position.set(ca * 0.81, 0.28 + sa * 0.81, -5.20);
    aHolder.rotation.z = a + Math.PI / 2;
    aHolder.add(new T.Mesh(actuatorGeoShared, darkMat));
    grp.add(aHolder);
  }
  add(new T.TorusGeometry(0.58, 0.036, 6, 24), glowMat, null, 0, 0.28, -5.68);
  add(new T.RingGeometry(0.32, 0.62, 24), nozzleMat, null, 0, 0.28, -5.80);
  add(new T.CircleGeometry(0.62, 22), nozzleMat, null, 0, 0.28, -5.84);
  const cm = new T.SpriteMaterial({ map: ctx.glowTex, color: glowCol, transparent: true, opacity: 0.95, blending: T.AdditiveBlending, depthWrite: false });
  const cg = new T.Sprite(cm);
  cg.position.set(0, 0.28, -6.10);
  cg.scale.setScalar(4.0);
  cg.userData.k = 0.9;
  grp.add(cg);
  glows.push(cg);

  // ---- canopy elevado de vidro oco indexado (v29: normais suaves reais sem faixas facetadas nem tampa frontal)
  const canopyShellGeo = (stations) => {
    const SEG = 14;
    const sLen = stations.length;
    const pLen = SEG + 1;
    const pos = [];
    const uv = [];
    const idx = [];
    for (let i = 0; i < sLen; i++) {
      const [z, w, h, bY] = stations[i];
      const vCoord = i / (sLen - 1);
      for (let j = 0; j < pLen; j++) {
        const a = Math.PI * (j / SEG); // 0 (+X) → π (-X)
        pos.push(Math.cos(a) * w, bY + Math.pow(Math.sin(a), 0.82) * h, z);
        uv.push(j / SEG, vCoord);
      }
    }
    for (let i = 0; i < sLen - 1; i++) {
      for (let j = 0; j < SEG; j++) {
        const a = i * pLen + j;
        const b = (i + 1) * pLen + j;
        const c = (i + 1) * pLen + j + 1;
        const d = i * pLen + j + 1;
        idx.push(a, b, c, a, c, d);
      }
    }
    // Fecha discretamente apenas a extremidade traseira atrás do encosto (sem tampa vertical dianteira bloqueando a mira)
    const backCenterIdx = pos.length / 3;
    const lastSt = stations[sLen - 1];
    pos.push(0, lastSt[3], lastSt[0]);
    uv.push(0.5, 1);
    const lastRow = (sLen - 1) * pLen;
    for (let j = 0; j < SEG; j++) {
      idx.push(backCenterIdx, lastRow + j + 1, lastRow + j);
    }
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    return g;
  };
  const C = [
    [3.35, 0.28, 0.03, 0.84],
    [3.02, 0.42, 0.26, 0.83],
    [2.68, 0.53, 0.50, 0.82],
    [2.32, 0.59, 0.69, 0.82],
    [1.96, 0.60, 0.80, 0.82],
    [1.20, 0.59, 0.84, 0.82],
    [0.55, 0.48, 0.48, 0.84],
  ];
  const canopy = add(canopyShellGeo(C), glassMat);
  canopy.name = 'canopyMesh';
  canopy.renderOrder = 4;
  canopy.visible = true;

  // ---- piloto sentado sempre visível (v29: posicionado em z=1.18 m, sempre atrás da câmera 1ª pessoa e com ampla folga na bolha)
  const suitMat = new T.MeshStandardMaterial({
    color: pal.suit,
    metalness: 0.24,
    roughness: 0.62,
    envMapIntensity: 0.9,
    flatShading: true,
    side: T.DoubleSide,
  });
  const gloveGlowMat = new T.MeshBasicMaterial({ color: pal.gloveGlow, side: T.DoubleSide });
  const visorMat = new T.MeshStandardMaterial({
    color: 0x05090f,
    metalness: 0.95,
    roughness: 0.08,
    envMapIntensity: 1.8,
  });

  const pilotExternalGroup = new T.Group();
  pilotExternalGroup.name = 'pilotExternalGroup';
  // Assento em y = 0.42 m, costas/capacete em z = 1.18 m (frente do visor em ~1.32 m, sempre atrás dos olhos 1ª pessoa em z=1.40 m)
  pilotExternalGroup.position.set(0, 0.42, 1.18);
  // Encosto elevado, torso, ombros, braços superiores discretos e capacete com visor e filete neon
  box(0.42, 0.72, 0.14, darkMat, pilotExternalGroup, 0, 0.38, -0.22).rotation.x = 0.12;
  box(0.38, 0.48, 0.24, suitMat, pilotExternalGroup, 0, 0.30, -0.02);
  box(0.48, 0.14, 0.22, suitMat, pilotExternalGroup, 0, 0.48, -0.02);
  box(0.40, 0.035, 0.24, gloveGlowMat, pilotExternalGroup, 0, 0.50, -0.02);
  // Braços superiores indo dos ombros (±0.24, 0.46, 0.00) em direção aos cotovelos (±0.38, 0.36, 0.34)
  [-1, 1].forEach((sx) => {
    const uArm = add(new T.CylinderGeometry(0.052, 0.044, 0.38, 8), suitMat, pilotExternalGroup, sx * 0.31, 0.41, 0.17);
    uArm.rotation.set(1.28, 0, sx * 0.38);
    const sStripe = box(0.022, 0.020, 0.26, gloveGlowMat, pilotExternalGroup, sx * 0.32, 0.46, 0.17);
    sStripe.rotation.set(0.28, sx * 0.36, 0);
  });
  const helm = add(new T.SphereGeometry(0.145, 12, 10), suitMat, pilotExternalGroup, 0, 0.76, 0.0);
  helm.scale.set(0.92, 1.05, 1.04);
  const visor = add(new T.SphereGeometry(0.125, 10, 8), visorMat, pilotExternalGroup, 0, 0.76, 0.06);
  visor.scale.set(0.88, 0.72, 0.85);
  box(0.024, 0.04, 0.24, gloveGlowMat, pilotExternalGroup, 0, 0.89, 0.0);
  pilotExternalGroup.visible = true;
  grp.add(pilotExternalGroup);

  // ---- cockpit interno único (v29: sempre visível em 1ª pessoa, 3ª pessoa e câmera livre — zero troca de modelo)
  const pilotAnchor = new T.Group();
  pilotAnchor.name = 'pilotAnchor';
  pilotAnchor.position.set(0, 1.15, 1.40);
  grp.add(pilotAnchor);

  let cockpitGroup = null;
  let cockpitRig = null;
  if (withCockpitDetail) {
    cockpitGroup = new T.Group();
    cockpitGroup.name = 'cockpitGroup';
    cockpitGroup.visible = true; // cabine única sempre visível em todos os modos de visão
    grp.add(cockpitGroup);

    // Helpers locais (executados uma única vez) para perfis chanfrados em ExtrudeGeometry
    const mkExtrudeXZ = (pts, depth, bevel, curveSegs = 2) => {
      const sh = new T.Shape();
      pts.forEach((p, i) => { if (i === 0) sh.moveTo(p[0], -p[1]); else sh.lineTo(p[0], -p[1]); });
      sh.closePath();
      const g = new T.ExtrudeGeometry(sh, {
        depth,
        bevelEnabled: bevel > 0,
        bevelThickness: bevel,
        bevelSize: bevel,
        bevelSegments: 2,
        steps: 1,
        curveSegments: curveSegs,
      });
      g.rotateX(-Math.PI / 2);
      g.computeVertexNormals();
      return g;
    };
    const mkExtrudeXY = (pts, depth, bevel, curveSegs = 2) => {
      const sh = new T.Shape();
      pts.forEach((p, i) => { if (i === 0) sh.moveTo(p[0], p[1]); else sh.lineTo(p[0], p[1]); });
      sh.closePath();
      const g = new T.ExtrudeGeometry(sh, {
        depth,
        bevelEnabled: bevel > 0,
        bevelThickness: bevel,
        bevelSize: bevel,
        bevelSegments: 2,
        steps: 1,
        curveSegments: curveSegs,
      });
      g.computeVertexNormals();
      return g;
    };

    // Atlas de textura único para os 3 mostradores holográficos (384×96, zero alocações por frame)
    const dashCv = document.createElement('canvas');
    dashCv.width = 384;
    dashCv.height = 96;
    const dashCtx2d = dashCv.getContext('2d');
    const dashTex = new T.CanvasTexture(dashCv);
    dashTex.minFilter = T.LinearFilter;
    dashTex.magFilter = T.LinearFilter;
    const mkDashGeo = (u0, u1, w, h) => {
      const geo = new T.PlaneGeometry(w, h);
      const uv = geo.attributes.uv;
      for (let i = 0; i < uv.count; i++) {
        uv.setX(i, uv.getX(i) > 0.5 ? u1 : u0);
      }
      uv.needsUpdate = true;
      return geo;
    };
    const dashScreenMat = new T.MeshBasicMaterial({
      map: dashTex,
      transparent: true,
      opacity: 0.96,
      side: T.DoubleSide,
    });

    // Materiais internos foscos lisos (sem bumpMap, roughnessMap ou metalnessMap do casco externo)
    const cockpitFloorMat = new T.MeshStandardMaterial({
      color: enemy ? 0x100507 : 0x070a0f,
      metalness: 0.08,
      roughness: 0.94,
      envMapIntensity: 0.20,
      side: T.DoubleSide,
    });
    const cockpitDarkMat = new T.MeshStandardMaterial({
      color: enemy ? 0x16070a : 0x0b0f16,
      metalness: 0.18,
      roughness: 0.84,
      envMapIntensity: 0.55,
      side: T.DoubleSide,
    });
    const cockpitPanelMat = new T.MeshStandardMaterial({
      color: enemy ? 0x240a0f : 0x141b26,
      metalness: 0.28,
      roughness: 0.72,
      envMapIntensity: 0.75,
      side: T.DoubleSide,
    });

    // ---- Banheira e assoalho interno preto fosco (elimina vazamento do bumpMap metálico externo)
    const floorPlate = box(1.36, 0.03, 1.62, cockpitFloorMat, cockpitGroup, 0, 0.585, 1.38);
    floorPlate.name = 'cockpitFloorPlate';
    // Antepara frontal sob o painel e paredes laterais internas vedando toda a banheira
    box(1.22, 0.32, 0.04, cockpitFloorMat, cockpitGroup, 0, 0.73, 2.15);
    [-1, 1].forEach((sx) => {
      box(0.05, 0.30, 1.56, cockpitFloorMat, cockpitGroup, sx * 0.59, 0.73, 1.38);
    });
    // Túnel central inferior chanfrado (entre as pernas do piloto, visível em 414×896 abaixo dos botões)
    const centerTunnelGeo = mkExtrudeXY([
      [-0.125, -0.05],
      [0.125, -0.05],
      [0.095, 0.05],
      [-0.095, 0.05],
    ], 0.80, 0.008, 2);
    const centerTunnel = add(centerTunnelGeo, cockpitDarkMat, cockpitGroup, 0, 0.635, 1.15);
    centerTunnel.name = 'cockpitCenterTunnel';
    edges(centerTunnel, frameMat);
    [-1, 1].forEach((sx) => {
      box(0.008, 0.006, 0.72, glowMat, cockpitGroup, sx * 0.098, 0.686, 1.54);
    });
    for (let k = 0; k < 3; k++) {
      box(0.020, 0.009, 0.015, k === 1 ? dashAmberMat : glowMat, cockpitGroup, (k - 1) * 0.042, 0.692, 1.80);
    }
    for (let k = 0; k < 2; k++) {
      box(0.018, 0.008, 0.014, k === 0 ? dashGreenMat : glowMat, cockpitGroup, (k === 0 ? -0.030 : 0.030), 0.692, 1.71);
    }

    // ---- Coifa superior / glareshield envolvente em "U" chanfrado (ExtrudeGeometry)
    // Borda dianteira em z = 2.22, topo em y = 0.881 m (alinhado exatamente onde o bico começa: F[3] = [2.22, 0.88])
    const glareGeo = mkExtrudeXZ([
      [0, 2.22],
      [0.34, 2.18],
      [0.585, 2.04],
      [0.585, 1.48],
      [0.40, 1.48],
      [0.40, 1.94],
      [0.28, 2.02],
      [0, 2.04],
      [-0.28, 2.02],
      [-0.40, 1.94],
      [-0.40, 1.48],
      [-0.585, 1.48],
      [-0.585, 2.04],
      [-0.34, 2.18],
    ], 0.016, 0.007, 2);
    const glareMesh = add(glareGeo, cockpitPanelMat, cockpitGroup, 0, 0.858, 0);
    glareMesh.name = 'cockpitGlareShield';
    edges(glareMesh, frameMat);
    // Filetes neon acompanhando o recorte interno em "U" da coifa
    strip([
      [0.39, 0.882, 1.93],
      [0.275, 0.882, 2.012],
      [0, 0.882, 2.032],
      [-0.275, 0.882, 2.012],
      [-0.39, 0.882, 1.93],
    ], 0.008, cockpitGroup);

    // ---- Corpo do painel principal abaixado (~38% menor) e inclinado em direção ao piloto
    // Face traseira voltada para o piloto (-Z); rotation.x positivo inclina o topo (+Y) para a frente (+Z)
    const dashBodyGeo = mkExtrudeXY([
      [-0.45, 0.055],
      [-0.36, 0.072],
      [0.36, 0.072],
      [0.45, 0.055],
      [0.42, -0.025],
      [0.17, -0.074],
      [-0.17, -0.074],
      [-0.42, -0.025],
    ], 0.14, 0.010, 2);
    const dashBody = add(dashBodyGeo, cockpitDarkMat, cockpitGroup, 0, 0.785, 2.030);
    dashBody.rotation.x = 0.28;
    dashBody.name = 'cockpitDashBody';
    edges(dashBody, frameMat);

    // Moldura chanfrada inferior integrando o painel ao túnel central (elimina degraus)
    const lowerHoodGeo = mkExtrudeXY([
      [-0.17, 0.042],
      [0.17, 0.042],
      [0.135, -0.048],
      [-0.135, -0.048],
    ], 0.14, 0.008, 2);
    const lowerHood = add(lowerHoodGeo, cockpitDarkMat, cockpitGroup, 0, 0.708, 1.968);
    lowerHood.rotation.x = 0.45;
    edges(lowerHood, frameMat);

    // ---- Abas / bancadas laterais envolventes chanfradas (fecham completamente o vão até a coifa e hastes)
    const mkSideWingGeo = (sx) => mkExtrudeXZ([
      [sx * 0.34, 1.40],
      [sx * 0.59, 1.40],
      [sx * 0.59, 2.13],
      [sx * 0.39, 2.13],
      [sx * 0.34, 2.02],
    ], 0.075, 0.008, 2);
    [-1, 1].forEach((sx) => {
      const wing = add(mkSideWingGeo(sx), cockpitDarkMat, cockpitGroup, 0, 0.665, 0);
      wing.name = sx > 0 ? 'cockpitSideWingL' : 'cockpitSideWingR';
      edges(wing, frameMat);
      // Carenagem superior inclinada ligando a bancada lateral até a coifa em "U" (zero fresta sob as hastes)
      const cheek = box(0.20, 0.13, 0.22, cockpitPanelMat, cockpitGroup, sx * 0.49, 0.798, 2.035);
      cheek.rotation.set(0.24, 0, 0);
      edges(cheek, frameMat);
      // Filete neon lateral ao longo da bancada
      box(0.009, 0.007, 0.64, glowMat, cockpitGroup, sx * 0.365, 0.750, 1.74);
      // Botões laterais discretos
      for (let k = 0; k < 3; k++) {
        box(0.022, 0.011, 0.022, k === 1 ? dashAmberMat : glowMat, cockpitGroup, sx * 0.435, 0.752, 1.62 + k * 0.085);
      }
      // Base/luva chanfrada de encaixe da haste do canopy na aba do painel
      const mount = box(0.062, 0.075, 0.088, cockpitDarkMat, cockpitGroup, sx * 0.568, 0.855, 2.030);
      mount.rotation.x = -0.18;
      edges(mount, frameMat);
    });

    // ---- 3 mostradores holográficos voltados para o piloto (inclinados acompanhando o painel baixo)
    const scrLeft = new T.Mesh(mkDashGeo(0.0, 1 / 3, 0.162, 0.092), dashScreenMat);
    scrLeft.position.set(0.192, 0.796, 1.986);
    scrLeft.rotation.set(-0.28, Math.PI + 0.22, 0);
    scrLeft.renderOrder = 2;
    cockpitGroup.add(scrLeft);

    const scrMid = new T.Mesh(mkDashGeo(1 / 3, 2 / 3, 0.190, 0.100), dashScreenMat);
    scrMid.position.set(0, 0.800, 1.980);
    scrMid.rotation.set(-0.26, Math.PI, 0);
    scrMid.renderOrder = 2;
    cockpitGroup.add(scrMid);

    const scrRight = new T.Mesh(mkDashGeo(2 / 3, 1.0, 0.162, 0.092), dashScreenMat);
    scrRight.position.set(-0.192, 0.796, 1.986);
    scrRight.rotation.set(-0.28, Math.PI - 0.22, 0);
    scrRight.renderOrder = 2;
    cockpitGroup.add(scrRight);

    // ---- Painel central de botões táticos luminosos abaixo do display central (coplanar em grupo inclinado)
    const btnPanel = new T.Group();
    btnPanel.position.set(0, 0.710, 1.946);
    btnPanel.rotation.x = 0.45;
    cockpitGroup.add(btnPanel);
    box(0.24, 0.082, 0.022, cockpitPanelMat, btnPanel, 0, 0, 0);
    for (let row = 0; row < 2; row++) {
      for (let col = -2; col <= 2; col++) {
        const bMat = (row === 0 && (col === -1 || col === 1)) ? dashAmberMat : ((col === 0 && row === 1) ? dashGreenMat : glowMat);
        box(0.026, 0.017, 0.010, bMat, btnPanel, col * 0.040, 0.017 - row * 0.032, -0.014);
      }
    }

    // ---- Arco superior fino contínuo do canopy elevado + nervuras longitudinais + arco traseiro (TubeGeometry)
    const archCurve = new T.CatmullRomCurve3([
      V(0.568, 0.77, 2.06),
      V(0.578, 0.89, 2.06),
      V(0.570, 1.10, 2.06),
      V(0.505, 1.36, 2.06),
      V(0.410, 1.52, 2.07),
      V(0.220, 1.575, 2.08),
      V(0.000, 1.588, 2.08),
      V(-0.220, 1.575, 2.08),
      V(-0.410, 1.52, 2.07),
      V(-0.505, 1.36, 2.06),
      V(-0.570, 1.10, 2.06),
      V(-0.578, 0.89, 2.06),
      V(-0.568, 0.77, 2.06),
    ]);
    const canopyArchMesh = new T.Mesh(new T.TubeGeometry(archCurve, 36, 0.014, 6, false), cockpitPanelMat);
    canopyArchMesh.name = 'canopyArchMesh';
    cockpitGroup.add(canopyArchMesh);
    // Nervuras longitudinais discretas ligando os ombros do arco frontal ao arco traseiro
    [-1, 1].forEach((sx) => {
      const ribCurve = new T.CatmullRomCurve3([
        V(sx * 0.410, 1.52, 2.07),
        V(sx * 0.440, 1.56, 1.48),
        V(sx * 0.390, 1.42, 0.88),
      ]);
      const rib = new T.Mesh(new T.TubeGeometry(ribCurve, 12, 0.012, 5, false), cockpitDarkMat);
      cockpitGroup.add(rib);
    });
    // Arco traseiro fino fechando a armação da bolha atrás do encosto do piloto
    const rearArchCurve = new T.CatmullRomCurve3([
      V(0.515, 0.84, 0.88),
      V(0.485, 1.18, 0.88),
      V(0.390, 1.42, 0.88),
      V(0.200, 1.495, 0.88),
      V(0.000, 1.515, 0.88),
      V(-0.200, 1.495, 0.88),
      V(-0.390, 1.42, 0.88),
      V(-0.485, 1.18, 0.88),
      V(-0.515, 0.84, 0.88),
    ]);
    const canopyRearArchMesh = new T.Mesh(new T.TubeGeometry(rearArchCurve, 28, 0.012, 6, false), cockpitDarkMat);
    canopyRearArchMesh.name = 'canopyRearArchMesh';
    cockpitGroup.add(canopyRearArchMesh);

    // ---- Mão ESQUERDA (+X = +0.35 m): Manche principal (Joystick) apoiado na bancada lateral
    const stickBase = new T.Group();
    stickBase.position.set(0.35, 0.74, 1.93);
    cockpitGroup.add(stickBase);
    add(new T.CylinderGeometry(0.048, 0.068, 0.05, 12), cockpitDarkMat, stickBase, 0, 0.01, 0);
    add(new T.TorusGeometry(0.052, 0.006, 6, 16), glowMat, stickBase, 0, 0.035, 0).rotation.x = Math.PI / 2;

    const stickPivot = new T.Group();
    stickPivot.position.set(0, 0.03, 0);
    stickBase.add(stickPivot);
    add(new T.CylinderGeometry(0.018, 0.022, 0.145, 10), cockpitPanelMat, stickPivot, 0, 0.075, -0.01).rotation.x = -0.14;
    box(0.048, 0.055, 0.052, cockpitDarkMat, stickPivot, 0, 0.148, -0.018);
    box(0.018, 0.018, 0.014, dashAmberMat, stickPivot, -0.012, 0.172, -0.036); // botão tático no topo
    box(0.016, 0.014, 0.010, glowMat, stickPivot, 0.014, 0.168, -0.038);

    // Antebraço + luva esquerda segurando o manche (preto fosco + filete neon da equipe)
    const leftArmGroup = new T.Group();
    leftArmGroup.position.set(0.01, 0.115, -0.02);
    stickPivot.add(leftArmGroup);
    const lForearm = add(new T.CylinderGeometry(0.036, 0.050, 0.36, 10), suitMat, leftArmGroup, 0.085, -0.055, -0.18);
    lForearm.rotation.set(1.20, 0.0, 0.38);
    const lCuff = add(new T.TorusGeometry(0.040, 0.006, 6, 14), gloveGlowMat, leftArmGroup, 0.035, -0.012, -0.068);
    lCuff.rotation.set(0.35, -0.35, 0);
    // Palma e dorso da luva abraçando o cabo + filete neon
    box(0.066, 0.086, 0.066, suitMat, leftArmGroup, -0.006, 0.006, -0.005);
    box(0.014, 0.066, 0.046, gloveGlowMat, leftArmGroup, 0.026, 0.010, -0.010);
    for (let f = 0; f < 3; f++) {
      box(0.026, 0.016, 0.038, suitMat, leftArmGroup, -0.034, 0.030 - f * 0.022, 0.018);
    }

    // ---- Mão DIREITA (-X = -0.35 m): Alavanca de aceleração (Throttle) — distância manche ↔ acelerador = 0.70 m exatos
    const thrBase = new T.Group();
    thrBase.position.set(-0.35, 0.74, 1.93);
    cockpitGroup.add(thrBase);
    box(0.11, 0.045, 0.22, cockpitDarkMat, thrBase, 0, 0.01, 0);
    box(0.014, 0.008, 0.17, glowMat, thrBase, 0.038, 0.034, 0);

    const throttlePivot = new T.Group();
    throttlePivot.position.set(0, 0.03, 0);
    thrBase.add(throttlePivot);
    box(0.024, 0.11, 0.032, cockpitPanelMat, throttlePivot, 0.02, 0.055, 0);
    box(0.115, 0.044, 0.062, cockpitDarkMat, throttlePivot, -0.008, 0.115, 0);
    box(0.095, 0.010, 0.014, glowMat, throttlePivot, -0.008, 0.138, 0.016);

    // Antebraço + luva direita segurando o throttle (preto fosco + filete neon da equipe)
    const rightArmGroup = new T.Group();
    rightArmGroup.position.set(-0.01, 0.125, -0.01);
    throttlePivot.add(rightArmGroup);
    const rForearm = add(new T.CylinderGeometry(0.036, 0.050, 0.36, 10), suitMat, rightArmGroup, -0.085, -0.055, -0.18);
    rForearm.rotation.set(1.20, 0.0, -0.38);
    const rCuff = add(new T.TorusGeometry(0.040, 0.006, 6, 14), gloveGlowMat, rightArmGroup, -0.035, -0.012, -0.068);
    rCuff.rotation.set(0.35, 0.35, 0);
    box(0.098, 0.056, 0.072, suitMat, rightArmGroup, 0.0, 0.014, -0.005);
    box(0.076, 0.014, 0.048, gloveGlowMat, rightArmGroup, 0.0, 0.042, -0.010);
    for (let f = 0; f < 3; f++) {
      box(0.020, 0.020, 0.034, suitMat, rightArmGroup, -0.028 + f * 0.028, 0.0, 0.032);
    }

    cockpitRig = {
      stickBase,
      thrBase,
      stickPivot,
      throttlePivot,
      leftArmGroup,
      rightArmGroup,
      glareMesh,
      dashBody,
      canopyArchMesh,
      canopyRearArchMesh,
      gloveGlowMat,
      suitMat,
      cockpitFloorMat,
      cockpitDarkMat,
      cockpitPanelMat,
      pilotExternalGroup,
      dashCv,
      dashCtx2d,
      dashTex,
      lastDashMs: -1,
      lastDashKey: '',
      dims: SHIP_REF_DIMS,
    };
    updateCockpitDisplays(cockpitRig, 100, 0, 1, false, true, true, 0, enemy ? 'red' : 'blue', true);
  }

  grp.userData.cockpitGroup = cockpitGroup;
  grp.userData.pilotAnchor = pilotAnchor;
  grp.userData.pilotExternalGroup = pilotExternalGroup;
  grp.userData.cockpitRig = cockpitRig;
  grp.userData.canopyMesh = canopy;
  grp.userData.canopyMat = glassMat;

  // Jato de plasma animado reagindo à aceleração e nitro (cor inimiga para chefe/adversário PvP)
  const exhaust = makePlasmaExhaust(enemy);
  grp.add(exhaust.group);
  grp.userData.exhaust = exhaust;
  grp.userData.teamMaterials = {
    hullMat, wingMat, plateMat, accentMat, darkMat, glowMat, nozzleMat,
    glassMat, lineMat, frameMat, dashGreenMat, dashAmberMat,
    suitMat, gloveGlowMat,
    cockpitFloorMat: cockpitRig ? cockpitRig.cockpitFloorMat : null,
    cockpitDarkMat: cockpitRig ? cockpitRig.cockpitDarkMat : null,
    cockpitPanelMat: cockpitRig ? cockpitRig.cockpitPanelMat : null,
    glowSprites: glows, exhaust,
  };

  grp.scale.setScalar(SHIP_SCALE);
  return hullMat;
}

// Redesenha o atlas único 384×96 dos 3 mostradores holográficos do cockpit (throttled ~10 Hz)
function updateCockpitDisplays(rig, hull, speedFrac, nitroFrac, nitroOn, missileReady, bombReady, heatFrac, team, force) {
  if (!rig || !rig.dashCtx2d || !rig.dashTex) return;
  const now = performance.now();
  const hPct = Math.max(0, Math.min(100, Math.round(hull)));
  const sPct = Math.max(0, Math.min(100, Math.round(speedFrac * 100)));
  const nPct = Math.max(0, Math.min(100, Math.round(nitroFrac * 100)));
  const htPct = Math.max(0, Math.min(100, Math.round(heatFrac * 100)));
  const key = `${team}|${hPct}|${sPct}|${nPct}|${nitroOn ? 1 : 0}|${missileReady ? 1 : 0}|${bombReady ? 1 : 0}|${htPct}`;
  if (!force && (key === rig.lastDashKey || now - rig.lastDashMs < 95)) return;
  rig.lastDashKey = key;
  rig.lastDashMs = now;

  const g = rig.dashCtx2d;
  const isRed = team === 'red';
  const main = isRed ? '#ff4a38' : '#00f0ff';
  const soft = isRed ? 'rgba(255,74,56,0.22)' : 'rgba(0,240,255,0.22)';
  const warn = '#ffae42';
  const bg = isRed ? '#140608' : '#04121d';

  g.fillStyle = bg;
  g.fillRect(0, 0, 384, 96);

  // Moldura e divisórias dos 3 mostradores
  g.strokeStyle = main;
  g.lineWidth = 2;
  for (let i = 0; i < 3; i++) {
    g.strokeRect(i * 128 + 4, 4, 120, 88);
  }

  g.font = '700 11px ui-monospace, SFMono-Regular, Menlo, monospace';
  g.textAlign = 'center';
  g.textBaseline = 'middle';

  // Painel 1 (Esquerda no mundo): CASCO / ESCUDO
  g.fillStyle = soft;
  g.beginPath();
  g.arc(64, 44, 24, 0, TAU);
  g.fill();
  g.strokeStyle = hPct <= 34 ? '#ff3b5c' : main;
  g.lineWidth = 4;
  g.beginPath();
  g.arc(64, 44, 24, -Math.PI * 0.5, -Math.PI * 0.5 + TAU * (hPct / 100));
  g.stroke();
  g.fillStyle = '#e8fbff';
  g.font = '800 16px ui-monospace, SFMono-Regular, Menlo, monospace';
  g.fillText(`${hPct}%`, 64, 45);
  g.font = '700 10px ui-monospace, SFMono-Regular, Menlo, monospace';
  g.fillStyle = main;
  g.fillText('CASCO', 64, 80);

  // Painel 2 (Centro): VELOCIDADE / NITRO
  g.strokeStyle = soft;
  g.lineWidth = 6;
  g.beginPath();
  g.arc(192, 50, 29, Math.PI * 0.85, Math.PI * 2.15);
  g.stroke();
  g.strokeStyle = nitroOn ? warn : main;
  g.lineWidth = 5;
  g.beginPath();
  g.arc(192, 50, 29, Math.PI * 0.85, Math.PI * 0.85 + Math.PI * 1.3 * (sPct / 100));
  g.stroke();
  g.fillStyle = nitroOn ? warn : '#e8fbff';
  g.font = '800 18px ui-monospace, SFMono-Regular, Menlo, monospace';
  g.fillText(`${sPct}`, 192, 46);
  g.fillStyle = main;
  g.font = '700 9px ui-monospace, SFMono-Regular, Menlo, monospace';
  g.fillText(nitroOn ? 'NITRO ON' : `NITRO ${nPct}%`, 192, 81);

  // Painel 3 (Direita no mundo): MÍSSIL / EMP / CALOR
  g.textAlign = 'left';
  g.font = '700 11px ui-monospace, SFMono-Regular, Menlo, monospace';
  g.fillStyle = missileReady ? '#5dffb2' : warn;
  g.fillText(missileReady ? '● MÍSSIL OK' : '○ MÍSSIL CD', 268, 25);
  g.fillStyle = bombReady ? '#5dffb2' : warn;
  g.fillText(bombReady ? '● EMP OK' : '○ EMP CD', 268, 46);
  g.fillStyle = main;
  g.fillText(`CALOR ${htPct}%`, 268, 66);
  g.fillStyle = soft;
  g.fillRect(268, 74, 100, 9);
  g.fillStyle = htPct >= 80 ? '#ff3b5c' : main;
  g.fillRect(268, 74, htPct, 9);

  rig.dashTex.needsUpdate = true;
}

function setPilotGender(gender) {
  const isF = gender === 'F';
  const rig = ship.userData.cockpitRig;
  if (rig) {
    // Proporção levemente mais fina nos antebraços/luvas para piloto feminino
    const sx = isF ? 0.86 : 1.0;
    const sy = isF ? 0.88 : 1.0;
    const sz = isF ? 0.96 : 1.0;
    rig.leftArmGroup.scale.set(sx, sy, sz);
    rig.rightArmGroup.scale.set(sx, sy, sz);
  }
  const pExt = ship.userData.pilotExternalGroup;
  if (pExt) {
    pExt.scale.setScalar(isF ? (1.65 / 1.75) : 1.0);
  }
  ship.userData.pilotGender = isF ? 'F' : 'M';
}

function updateCockpitRig(dt, yaw, pitch, roll, speedFrac, nitroOn, recoil, hull, nitroFrac, missileReady, bombReady, heatFrac) {
  const rig = ship.userData.cockpitRig;
  if (!rig) return;
  const k = 1 - Math.exp(-12 * Math.max(0.001, dt || 0.016));
  const tgtStickX = ctx.clamp(pitch * 0.24 + recoil * 0.06, -0.26, 0.26);
  const tgtStickZ = ctx.clamp(yaw * 0.22 + roll * 0.14, -0.26, 0.26);
  rig.stickPivot.rotation.x += (tgtStickX - rig.stickPivot.rotation.x) * k;
  rig.stickPivot.rotation.z += (tgtStickZ - rig.stickPivot.rotation.z) * k;
  // Acelerador avança conforme velocidade e nitro
  const tgtThrX = ctx.clamp(0.18 - speedFrac * 0.42 - (nitroOn ? 0.18 : 0) + recoil * 0.04, -0.45, 0.25);
  rig.throttlePivot.rotation.x += (tgtThrX - rig.throttlePivot.rotation.x) * k;
  updateCockpitDisplays(rig, hull, speedFrac, nitroFrac, nitroOn, missileReady, bombReady, heatFrac, ship.userData.team || 'blue', false);
}

function applyShipTeamPalette(shipObj, team) {
  if (!shipObj || !shipObj.userData) return;
  const key = team === 'red' ? 'red' : 'blue';
  const pal = SHIP_TEAM_PALETTES[key];
  const tm = shipObj.userData.teamMaterials;
  if (tm) {
    tm.hullMat.color.setHex(pal.hull);
    tm.hullMat.emissive.setHex(pal.hullEm);
    tm.wingMat.color.setHex(pal.wing);
    tm.wingMat.emissive.setHex(pal.wingEm);
    tm.plateMat.color.setHex(pal.plate);
    tm.accentMat.color.setHex(pal.accent);
    tm.darkMat.color.setHex(pal.dark);
    tm.glowMat.color.setHex(pal.glow);
    tm.nozzleMat.color.setHex(pal.nozzle);
    tm.glassMat.color.setHex(pal.glass);
    tm.glassMat.emissive.setHex(pal.glassEm);
    tm.lineMat.color.setHex(pal.line);
    tm.frameMat.color.setHex(pal.frame);
    tm.dashGreenMat.color.setHex(pal.dashGreen);
    tm.dashAmberMat.color.setHex(pal.dashAmber);
    if (tm.suitMat) tm.suitMat.color.setHex(pal.suit);
    if (tm.gloveGlowMat) tm.gloveGlowMat.color.setHex(pal.gloveGlow);
    if (tm.cockpitFloorMat) tm.cockpitFloorMat.color.setHex(key === 'red' ? 0x100507 : 0x070a0f);
    if (tm.cockpitDarkMat) tm.cockpitDarkMat.color.setHex(key === 'red' ? 0x16070a : 0x0b0f16);
    if (tm.cockpitPanelMat) tm.cockpitPanelMat.color.setHex(key === 'red' ? 0x240a0f : 0x141b26);
    if (Array.isArray(tm.glowSprites)) {
      for (let i = 0; i < tm.glowSprites.length; i++) {
        const sp = tm.glowSprites[i];
        if (sp && sp.material && sp.material.color) sp.material.color.setHex(pal.spriteGlow);
      }
    }
    if (tm.exhaust && tm.exhaust.outerMat && tm.exhaust.coreMat) {
      const ou = tm.exhaust.outerMat.uniforms;
      const cu = tm.exhaust.coreMat.uniforms;
      ou.uCoreCol.value.setHex(pal.exCore);
      ou.uMidCol.value.setHex(pal.exMid);
      ou.uEdgeCol.value.setHex(pal.exEdge);
      cu.uCoreCol.value.setHex(pal.exCore);
      cu.uMidCol.value.setHex(pal.exMid);
      cu.uEdgeCol.value.setHex(pal.exEdge);
    }
  }
  const teamChanged = shipObj.userData.team !== key;
  shipObj.userData.team = key;
  shipObj.userData.hullColorHex = pal.hull;
  shipObj.userData.glowColorHex = pal.glow;
  if (teamChanged && shipObj.userData.cockpitRig) {
    updateCockpitDisplays(shipObj.userData.cockpitRig, 100, 0, 1, false, true, true, 0, key, true);
  }

  // Nave local também sincroniza cor dos lasers, mísseis e mostradores do cockpit
  if (shipObj === ship) {
    if (typeof bulletMat !== 'undefined' && bulletMat) {
      bulletMat.color.setHex(pal.laser);
    }
    if (typeof bullets !== 'undefined' && Array.isArray(bullets)) {
      for (let i = 0; i < bullets.length; i++) {
        const bm = bullets[i] && bullets[i].mesh;
        if (bm && bm.children[0] && bm.children[0].material && bm.children[0].material.color) {
          bm.children[0].material.color.setHex(pal.laser);
        }
      }
    }
    if (localMissileMats) {
      localMissileMats.mGlow.emissive.setHex(key === 'red' ? 0xff4a38 : 0x27c4e8);
      localMissileMats.mFace.color.setHex(key === 'red' ? 0xffb090 : 0xb6f8ff);
      if (localMissileMats.mGlow.color) localMissileMats.mGlow.color.setHex(key === 'red' ? 0x3e0a0e : 0x0a343e);
    }
    if (shipObj.userData.cockpitRig) {
      updateCockpitDisplays(
        shipObj.userData.cockpitRig,
        ctx.state ? ctx.state.hull : 100,
        0,
        ctx.state ? ctx.state.nitro : 1,
        !!(ctx.state && ctx.state.nitroOn),
        !(ctx.state && ctx.state.missileCD > 0),
        !(ctx.state && ctx.state.bombCD > 0),
        ctx.state ? ctx.state.heat : 0,
        key,
        true
      );
    }
  }
}
buildShip(ship, engineGlows, false, false, true);
ctx.scene.add(ship);

/* ---------- escudo: bolha de energia hexagonal ao redor da nave ---------- */
const shieldGeo = new T.SphereGeometry(1, 44, 28);
shieldGeo.scale(4.9, 2.4, 6.8);                 // elipsoide que abraça o casco unificado v27 (12.0 × 8.4 × 3.2 m)
const shieldMat = new T.ShaderMaterial({
  uniforms: {
    uTime: { value: 0 }, uAlpha: { value: 0 }, uPulse: { value: 0 }, uHexK: { value: 0.68 },
    uCenter: { value: new T.Vector3() }, uImpact: { value: new T.Vector3(0, 1, 0) }
  },
  transparent: true, depthWrite: false, blending: T.AdditiveBlending,
  vertexShader: `
    varying vec3 vPos; varying vec3 vNObj; varying vec3 vN; varying vec3 vV; varying vec3 vW;
    void main() {
      vPos = position;
      vNObj = normalize(normal);
      vec4 wp = modelMatrix * vec4(position, 1.0);
      vW = wp.xyz;
      vec4 mv = viewMatrix * wp;
      vN = normalize(normalMatrix * normal);
      vV = normalize(-mv.xyz);
      gl_Position = projectionMatrix * mv;
    }`,
  fragmentShader: `
    uniform float uTime, uAlpha, uPulse, uHexK;
    uniform vec3 uCenter, uImpact;
    varying vec3 vPos; varying vec3 vNObj; varying vec3 vN; varying vec3 vV; varying vec3 vW;
    const vec2 HR = vec2(1.0, 1.7320508);
    // distância à borda da célula (0 na borda, 0.5 no centro) e ao vértice mais próximo
    vec2 hexCell(vec2 p) {
      vec2 h = HR * 0.5;
      vec2 a = mod(p, HR) - h;
      vec2 b = mod(p - h, HR) - h;
      vec2 gv = dot(a, a) < dot(b, b) ? a : b;
      vec2 ga = abs(gv);
      float d = max(dot(ga, vec2(0.5, 0.8660254)), ga.x);
      float ed = 0.5 - d;
      float vd = min(length(ga - vec2(0.5, 0.2887)), length(ga - vec2(0.0, 0.5774)));
      return vec2(ed, vd);
    }
    float hexLayer(vec2 p, float w) {
      vec2 c = hexCell(p);
      float line = 1.0 - smoothstep(0.0, w, c.x);
      float node = 1.0 - smoothstep(0.0, w * 2.0, c.y);
      return line + node * 0.55;
    }
    void main() {
      vec3 p = vPos * uHexK;
      vec3 w = pow(abs(normalize(vNObj)), vec3(5.0));
      w /= (w.x + w.y + w.z);
      float hx = hexLayer(p.zy, 0.075) * w.x + hexLayer(p.xz, 0.075) * w.y + hexLayer(p.xy, 0.075) * w.z;
      float hx2 = hexLayer(p.yx * 1.9 + 0.31, 0.085) * w.z + hexLayer(p.zy * 1.9 + 0.31, 0.085) * w.x + hexLayer(p.xz * 1.9 + 0.31, 0.085) * w.y;
      float fres = pow(1.0 - clamp(dot(normalize(vN), normalize(vV)), 0.0, 1.0), 2.2);
      // onda de impacto expandindo do ponto de onde veio o dano
      vec3 wd = normalize(vW - uCenter);
      float ang = acos(clamp(dot(wd, normalize(uImpact)), -1.0, 1.0));
      float ring = exp(-pow((ang - (1.0 - uPulse) * 2.9) * 3.0, 2.0)) * uPulse;
      float shimmer = 0.86 + 0.14 * sin(uTime * 5.5);
      float glow = (hx * (0.50 + 0.40 * fres) + hx2 * 0.08 + fres * 0.88 + 0.015 + ring * 0.9) * shimmer;
      float a = clamp(glow * uAlpha, 0.0, 0.85);
      vec3 col = mix(vec3(0.07, 0.52, 0.78), vec3(0.72, 0.95, 1.0), clamp(fres * 0.50 + hx * 0.45 + ring * 0.8, 0.0, 1.0));
      gl_FragColor = vec4(col, a);
    }`
});
const shield = new T.Mesh(shieldGeo, shieldMat);
shield.frustumCulled = false;
shield.renderOrder = 4;
shield.visible = false;
ship.add(shield);
const shieldGlowMat = new T.SpriteMaterial({ map: ctx.glowTex, color: 0x5fd8ff, transparent: true, opacity: 0, blending: T.AdditiveBlending, depthWrite: false });
const shieldGlow = new T.Sprite(shieldGlowMat);
shieldGlow.scale.setScalar(18.5);
shieldGlow.visible = false;
ship.add(shieldGlow);
const shieldImpactDir = new T.Vector3(0, 1, 0);
// o "pixel" da nave: ao cruzar o horizonte a nave vira um único pixel, que continua caindo até o centro
const shipPxEl = document.getElementById('shipPx');
bossHullMat = buildShip(bossShip, bossEngineGlows, true, false, false);
bossShip.visible = false;
ctx.scene.add(bossShip);
// Nave remota pré-alocada para o modo Multiplayer 2P (v24)
const remoteShip = new T.Group();
const remoteEngineGlows = [];
buildShip(remoteShip, remoteEngineGlows, false, true, false);
remoteShip.visible = false;
ctx.scene.add(remoteShip);

/* ======================================================================
   PARTÍCULAS (CPU): rastros, destroços, explosões
   ====================================================================== */
const pPos = new Float32Array(P_MAX * 3), pCol = new Float32Array(P_MAX * 3), pSize = new Float32Array(P_MAX), pAlpha = new Float32Array(P_MAX);
const pGeo = new T.BufferGeometry();
pGeo.setAttribute('position', new T.BufferAttribute(pPos, 3).setUsage(T.DynamicDrawUsage));
pGeo.setAttribute('aColor', new T.BufferAttribute(pCol, 3).setUsage(T.DynamicDrawUsage));
pGeo.setAttribute('aSize', new T.BufferAttribute(pSize, 1).setUsage(T.DynamicDrawUsage));
pGeo.setAttribute('aAlpha', new T.BufferAttribute(pAlpha, 1).setUsage(T.DynamicDrawUsage));
pGeo.boundingSphere = new T.Sphere(new T.Vector3(), 500);
const pMat = new T.ShaderMaterial({
  uniforms: { uScale: { value: 800 } },
  vertexShader: 'attribute vec3 aColor; attribute float aSize; attribute float aAlpha; uniform float uScale; varying vec3 vC; varying float vA;\n' +
    'void main(){ vec4 mv = modelViewMatrix * vec4(position,1.0); gl_Position = projectionMatrix * mv; gl_PointSize = aSize * uScale / max(-mv.z, 1.0); vC = aColor; vA = aAlpha; }',
  fragmentShader: 'varying vec3 vC; varying float vA; void main(){ vec2 c = gl_PointCoord - 0.5; float d = length(c); if(d > 0.5) discard; float a = smoothstep(0.5, 0.0, d) * vA; gl_FragColor = vec4(vC * a, a); }',
  transparent: true, blending: T.AdditiveBlending, depthWrite: false,
});
const pPoints = new T.Points(pGeo, pMat);
pPoints.frustumCulled = false;
ctx.scene.add(pPoints);
// Pool fixo de partículas (zero alocações em runtime, remoção O(1) por swap)
const plist = Array.from({ length: P_MAX }, () => ({
  x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0,
  life: 0, maxLife: 1, size: 1, r: 1, g: 1, b: 1, grav: 0, drag: 1.5,
}));
let pCount = 0;
const getParticleCount = () => pCount;
const _v1 = new T.Vector3(), _v2 = new T.Vector3();
const _pv = new T.Vector3(), _seg = new T.Vector3(), _cp = new T.Vector3();
// Vetores reutilizáveis para impacto, ejeção em cone e ondas de choque (zero alocações por frame)
const _impDir = new T.Vector3(), _impSide = new T.Vector3(), _impOrtho = new T.Vector3(), _impPush = new T.Vector3();
const _spFwd = new T.Vector3(), _spSide = new T.Vector3(), _spPush = new T.Vector3(), _spNd = new T.Vector3(), _spV = new T.Vector3();
const _hitDirBuf = new T.Vector3();
// Vetores e estruturas reutilizáveis para momento linear DART, torque r×F, colisões e fratura (v13, zero alocações)
const _astVelA = new T.Vector3(), _astVelB = new T.Vector3();
const _hvt = new T.Vector3(), _htq = new T.Vector3(), _hgv = new T.Vector3(), _hvb = new T.Vector3();
const _impUnit = new T.Vector3(), _impBack = new T.Vector3(), _impLever = new T.Vector3(), _impTorque = new T.Vector3();
const _hitSurface = new T.Vector3(), _rayM = new T.Vector3();
const _spUp = new T.Vector3(), _spPos = new T.Vector3(), _spOff = new T.Vector3();
const _spOmegaW = new T.Vector3(), _spTanRot = new T.Vector3(), _spTmpVel = new T.Vector3();
const _ejVel = new T.Vector3(), _ejBasisS = new T.Vector3(), _ejBasisO = new T.Vector3(), _ejDir = new T.Vector3();
const _splitParent = {
  pos: new T.Vector3(), dir: new T.Vector3(), velT: new T.Vector3(),
  velWorld: new T.Vector3(), omega: new T.Vector3(), quat: new T.Quaternion(), rad: 0.5,
};
const _brokenList = [];
let fragSeq = 0;
// Objeto scratch reutilizável para áudio espacial (zero alocações por impacto/explosão)
const _sndSpatial = { pan: 0, dist: 0, normDist: 0 };
const _sndOpt = {
  pan: 0, dist: 0, massNorm: 1, speed: 8, rubble: false, rockCollide: false,
  isEnemy: false, isBoss: false, isMissile: false, isHull: false, fromBomb: false,
  preset: 'emp', intensity: 1,
};
function fillSpatialOpt(worldPos, massNorm, speed, flags) {
  const sp = ctx.spatialFromWorld ? ctx.spatialFromWorld(worldPos, _sndSpatial) : _sndSpatial;
  if (!ctx.spatialFromWorld) {
    sp.pan = ctx.panFromWorld ? ctx.panFromWorld(worldPos) : 0;
    sp.dist = 0;
  }
  _sndOpt.pan = sp.pan;
  _sndOpt.dist = sp.dist;
  _sndOpt.massNorm = massNorm !== undefined ? massNorm : 1;
  _sndOpt.speed = speed !== undefined ? speed : 8;
  _sndOpt.rubble = !!(flags && flags.rubble);
  _sndOpt.rockCollide = !!(flags && flags.rockCollide);
  _sndOpt.isEnemy = !!(flags && flags.isEnemy);
  _sndOpt.isBoss = !!(flags && flags.isBoss);
  _sndOpt.isMissile = !!(flags && flags.isMissile);
  _sndOpt.isHull = !!(flags && flags.isHull);
  _sndOpt.fromBomb = !!(flags && flags.fromBomb);
  _sndOpt.preset = (flags && flags.preset) || 'emp';
  _sndOpt.intensity = (flags && flags.intensity !== undefined) ? flags.intensity : 1;
  return _sndOpt;
}
const _flashColCore = new T.Color(0xeafcff), _flashColCyan = new T.Color(0x4de6ff), _flashWhite = new T.Color(0xffffff);

// 1) Clarão térmico / vaporização de plasma localizado na cor real do projétil (0.08s–0.14s)
const FLASH_MAX = VFX_CFG.impact.flashMaxCount;
const thermalFlashes = Array.from({ length: FLASH_MAX }, () => {
  const mat = new T.SpriteMaterial({
    map: ctx.glowTex,
    color: 0xeafcff,
    transparent: true,
    opacity: 0,
    blending: T.AdditiveBlending,
    depthWrite: false,
  });
  const sp = new T.Sprite(mat);
  sp.visible = false;
  sp.renderOrder = 14;
  ctx.scene.add(sp);
  return {
    sp, mat, t: 1, life: 0.11, r: 1, intensity: 1,
    coreCol: new T.Color(0xeafcff),
    baseCol: new T.Color(0x4de6ff),
  };
});
let flashCursor = 0;
let activeFlashCount = 0;
function spawnThermalFlash(pos, radius, intensity, colorHex) {
  let slot = -1;
  for (let i = 0; i < FLASH_MAX; i++) {
    if (thermalFlashes[i].t >= thermalFlashes[i].life) { slot = i; break; }
  }
  if (slot < 0) {
    slot = flashCursor;
    flashCursor = (flashCursor + 1) % FLASH_MAX;
  }
  const f = thermalFlashes[slot];
  const wasInactive = f.t >= f.life;
  const low = ctx.qScale <= VFX_CFG.impact.qScaleLow;
  f.t = 0;
  f.life = ctx.rnd(VFX_CFG.impact.flashMinLife, VFX_CFG.impact.flashMaxLife);
  f.r = Math.max(0.32, radius) * (low ? 0.85 : 1.0);
  f.intensity = (intensity === undefined ? 0.85 : intensity) * (low ? 0.78 : 1.0);
  if (colorHex !== undefined && colorHex !== null) {
    f.baseCol.setHex(colorHex);
    f.coreCol.copy(f.baseCol).lerp(_flashWhite, 0.35);
  } else {
    f.baseCol.copy(_flashColCyan);
    f.coreCol.copy(_flashColCore);
  }
  f.sp.position.copy(pos);
  f.sp.scale.setScalar(f.r * 1.15);
  f.mat.color.copy(f.coreCol);
  f.mat.opacity = f.intensity;
  f.sp.visible = true;
  if (wasInactive) activeFlashCount++;
}
function updateThermalFlashes(dt) {
  let cnt = 0;
  for (let i = 0; i < FLASH_MAX; i++) {
    const f = thermalFlashes[i];
    if (f.t >= f.life) continue;
    f.t += dt;
    const k = Math.min(1, f.t / f.life);
    if (k >= 1) {
      f.sp.visible = false;
      continue;
    }
    cnt++;
    const ease = 1 - Math.pow(1 - k, 3);
    f.sp.scale.setScalar(f.r * (0.95 + 1.65 * ease));
    f.mat.color.lerpColors(f.coreCol, f.baseCol, Math.min(1, k * 1.35));
    // Decaimento exponencial curto para não ofuscar nem estourar o bloom
    f.mat.opacity = f.intensity * Math.pow(1 - k, 2.35);
    f.sp.visible = true;
  }
  activeFlashCount = cnt;
}

// 2) Nuvem de poeira mineral fina no vácuo (NormalBlending, sem atrito, 0.9s–1.4s)
const VDUST_MAX = VFX_CFG.impact.dustMaxCount;
const vdPos = new Float32Array(VDUST_MAX * 3);
const vdCol = new Float32Array(VDUST_MAX * 3);
const vdSize = new Float32Array(VDUST_MAX);
const vdAlpha = new Float32Array(VDUST_MAX);
const vdGeo = new T.BufferGeometry();
vdGeo.setAttribute('position', new T.BufferAttribute(vdPos, 3).setUsage(T.DynamicDrawUsage));
vdGeo.setAttribute('aColor', new T.BufferAttribute(vdCol, 3).setUsage(T.DynamicDrawUsage));
vdGeo.setAttribute('aSize', new T.BufferAttribute(vdSize, 1).setUsage(T.DynamicDrawUsage));
vdGeo.setAttribute('aAlpha', new T.BufferAttribute(vdAlpha, 1).setUsage(T.DynamicDrawUsage));
vdGeo.boundingSphere = new T.Sphere(new T.Vector3(), 500);
const vdMat = new T.ShaderMaterial({
  uniforms: { uScale: { value: 800 } },
  vertexShader: 'attribute vec3 aColor; attribute float aSize; attribute float aAlpha; uniform float uScale; varying vec3 vC; varying float vA;\n' +
    'void main(){ vec4 mv = modelViewMatrix * vec4(position,1.0); gl_Position = projectionMatrix * mv; gl_PointSize = aSize * uScale / max(-mv.z, 1.0); vC = aColor; vA = aAlpha; }',
  fragmentShader: 'varying vec3 vC; varying float vA; void main(){ vec2 c = gl_PointCoord - 0.5; float d = length(c); if(d > 0.5) discard; float a = smoothstep(0.5, 0.08, d) * vA; gl_FragColor = vec4(vC, a); }',
  transparent: true, blending: T.NormalBlending, depthWrite: false,
});
const vdPoints = new T.Points(vdGeo, vdMat);
vdPoints.frustumCulled = false;
vdPoints.renderOrder = 11;
ctx.scene.add(vdPoints);
const vdList = Array.from({ length: VDUST_MAX }, () => ({
  x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0,
  life: 0, maxLife: 1, size: 1, r: 0.56, g: 0.64, b: 0.74, alpha: 0.25,
}));
let vdCount = 0;
function emitVacuumDust(px, py, pz, vx, vy, vz, life, size, alpha, cr, cg, cb) {
  if (vdCount >= VDUST_MAX) return;
  const ws = ctx.wscale();
  const d = vdList[vdCount++];
  d.x = px; d.y = py; d.z = pz;
  d.vx = vx * ws; d.vy = vy * ws; d.vz = vz * ws;
  d.life = life; d.maxLife = life > 1e-4 ? life : 1e-4;
  d.size = size * ws;
  const tint = ctx.rnd(0.90, 1.12);
  if (cr !== undefined) {
    d.r = cr * tint; d.g = cg * tint; d.b = cb * tint;
  } else {
    d.r = 0.49 * tint; d.g = 0.58 * tint; d.b = 0.69 * tint;
  }
  d.alpha = alpha === undefined ? 0.24 : alpha;
}
function updateVacuumDust(dt) {
  vdMat.uniforms.uScale.value = pMat.uniforms.uScale.value;
  for (let i = vdCount - 1; i >= 0; i--) {
    const d = vdList[i];
    d.life -= dt;
    if (d.life <= 0) {
      vdCount--;
      if (i < vdCount) {
        const tmp = vdList[i];
        vdList[i] = vdList[vdCount];
        vdList[vdCount] = tmp;
      }
      continue;
    }
    // No vácuo espacial não há atrito: velocidade constante até dissipar a opacidade
    d.x += d.vx * dt; d.y += d.vy * dt; d.z += d.vz * dt;
  }
  for (let i = 0; i < vdCount; i++) {
    const d = vdList[i];
    const k = d.life / d.maxLife;
    const grow = 1.0 + (1.0 - k) * 2.1;
    vdPos[i * 3] = d.x; vdPos[i * 3 + 1] = d.y; vdPos[i * 3 + 2] = d.z;
    vdCol[i * 3] = d.r; vdCol[i * 3 + 1] = d.g; vdCol[i * 3 + 2] = d.b;
    vdSize[i] = d.size * grow;
    vdAlpha[i] = d.alpha * k * Math.min(1, (1 - k) * 8 + 0.35);
  }
  vdGeo.setDrawRange(0, vdCount);
  if (vdCount > 0 || vdGeo.attributes.position.needsUpdate) {
    vdGeo.attributes.position.needsUpdate = true;
    vdGeo.attributes.aColor.needsUpdate = true;
    vdGeo.attributes.aSize.needsUpdate = true;
    vdGeo.attributes.aAlpha.needsUpdate = true;
  }
}

// 3) Onda de choque visual sutil (anel translúcido que expande após leve atraso do flash)
const SHOCK_MAX = VFX_CFG.impact.shockMaxCount;
const shockGeo = new T.PlaneGeometry(2, 2);
const shockwaves = Array.from({ length: SHOCK_MAX }, () => {
  const mat = new T.ShaderMaterial({
    uniforms: { uU: { value: 0 }, uStrength: { value: 0.65 } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv * 2.0 - 1.0; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader:
      'uniform float uU; uniform float uStrength; varying vec2 vUv;\n' +
      'void main(){\n' +
      '  float r = length(vUv);\n' +
      '  if (r > 1.0) discard;\n' +
      '  float rad = 0.08 + 0.88 * (1.0 - pow(1.0 - uU, 1.7));\n' +
      '  float w = mix(0.032, 0.068, uU);\n' +
      '  float ring = exp(-pow((r - rad) / w, 2.0));\n' +
      '  float trail = smoothstep(rad - 0.18, rad, r) * smoothstep(rad + 0.015, rad - 0.01, r) * 0.25;\n' +
      '  float fade = pow(1.0 - uU, 1.65) * smoothstep(0.0, 0.08, uU);\n' +
      '  vec3 col = mix(vec3(0.28, 0.82, 1.0), vec3(0.92, 0.99, 1.0), ring) * (ring * 1.15 + trail);\n' +
      '  gl_FragColor = vec4(col * fade * uStrength, fade * (ring + trail) * uStrength);\n' +
      '}',
    transparent: true,
    blending: T.AdditiveBlending,
    depthWrite: false,
    side: T.DoubleSide,
  });
  const mesh = new T.Mesh(shockGeo, mat);
  mesh.visible = false;
  mesh.renderOrder = 13;
  mesh.frustumCulled = false;
  ctx.scene.add(mesh);
  return { mesh, mat, t: 1, delay: 0, life: 0.45, maxR: 4, strength: 0.65 };
});
let shockCursor = 0;
let activeShockCount = 0;
function spawnShockwave(pos, maxRadius, duration, delay, strength) {
  const low = ctx.qScale <= VFX_CFG.impact.qScaleLow;
  const maxAllowed = low ? 2 : SHOCK_MAX;
  let slot = -1;
  let activeNow = 0;
  for (let i = 0; i < SHOCK_MAX; i++) {
    if (shockwaves[i].t < shockwaves[i].life) activeNow++;
    else if (slot < 0) slot = i;
  }
  if (low && activeNow >= maxAllowed) return;
  if (slot < 0) {
    slot = shockCursor;
    shockCursor = (shockCursor + 1) % SHOCK_MAX;
  }
  const s = shockwaves[slot];
  s.t = 0;
  s.delay = delay === undefined ? VFX_CFG.impact.shockDelay : delay;
  s.life = duration === undefined ? 0.42 : duration;
  s.maxR = Math.max(1.2, maxRadius) * (low ? 0.88 : 1.0);
  s.strength = (strength === undefined ? 0.62 : strength) * (low ? 0.72 : 1.0);
  s.mesh.position.copy(pos);
  s.mesh.quaternion.copy(ctx.camera.quaternion);
  s.mesh.scale.setScalar(0.01);
  s.mat.uniforms.uU.value = 0;
  s.mat.uniforms.uStrength.value = s.strength;
  s.mesh.visible = false;
}
function updateShockwaves(dt) {
  let cnt = 0;
  for (let i = 0; i < SHOCK_MAX; i++) {
    const s = shockwaves[i];
    if (s.t >= s.life) continue;
    if (s.delay > 0) {
      s.delay -= dt;
      s.mesh.visible = false;
      cnt++;
      continue;
    }
    s.t += dt;
    const u = Math.min(1, s.t / s.life);
    if (u >= 1) {
      s.mesh.visible = false;
      continue;
    }
    cnt++;
    s.mesh.visible = true;
    s.mesh.quaternion.copy(ctx.camera.quaternion);
    s.mesh.scale.setScalar(s.maxR);
    s.mat.uniforms.uU.value = u;
  }
  activeShockCount = cnt;
}

const puffs = [];   // mantido para compatibilidade com clearPuffs()
function puff(pos, radius, vel, impactDir) {
  spawnGrains(pos, radius, vel);
  const low = ctx.qScale <= VFX_CFG.impact.qScaleLow;
  const count = low ? 6 : 12;
  const hasDir = !!(impactDir && impactDir.lengthSq() > 1e-6);
  if (hasDir) {
    _impDir.copy(impactDir).normalize();
    _impSide.set(Math.abs(_impDir.y) > 0.85 ? 1 : 0, Math.abs(_impDir.y) > 0.85 ? 0 : 1, 0).cross(_impDir).normalize();
    _impOrtho.crossVectors(_impDir, _impSide).normalize();
  }
  for (let k = 0; k < count; k++) {
    let dx, dy, dz;
    if (hasDir) {
      const ang = ctx.rnd(0, TAU), cone = ctx.rnd(0.1, 0.72);
      const sc = Math.sin(cone), cc = Math.cos(cone);
      dx = _impDir.x * cc + (_impSide.x * Math.cos(ang) + _impOrtho.x * Math.sin(ang)) * sc;
      dy = _impDir.y * cc + (_impSide.y * Math.cos(ang) + _impOrtho.y * Math.sin(ang)) * sc;
      dz = _impDir.z * cc + (_impSide.z * Math.cos(ang) + _impOrtho.z * Math.sin(ang)) * sc;
    } else {
      const th = ctx.rnd(TAU), ph = Math.acos(ctx.rnd(-1, 1));
      dx = Math.sin(ph) * Math.cos(th); dy = Math.cos(ph); dz = Math.sin(ph) * Math.sin(th);
    }
    const sp = ctx.rnd(1.4, 5.2) * (0.65 + radius * 0.35);
    const vx = dx * sp + (vel ? vel.x * 0.15 : 0);
    const vy = dy * sp + (vel ? vel.y * 0.15 : 0);
    const vz = dz * sp + (vel ? vel.z * 0.15 : 0);
    emitVacuumDust(
      pos.x + dx * radius * 0.25,
      pos.y + dy * radius * 0.25,
      pos.z + dz * radius * 0.25,
      vx, vy, vz,
      ctx.rnd(VFX_CFG.impact.dustMinLife, VFX_CFG.impact.dustMaxLife),
      ctx.rnd(1.1, 2.5) * (0.6 + radius * 0.32),
      ctx.rnd(0.16, 0.30)
    );
  }
}
// Efeito exclusivo de colisão rocha-rocha (v17): nuvem curta de poeira mineral seca + lascas no contato
const _rcNorm = new T.Vector3(), _rcU = new T.Vector3(), _rcV = new T.Vector3(), _rcVel = new T.Vector3();
function spawnRockCollisionVfx(contactPos, normal, avgVel, closing, minRad, minMassNorm) {
  const low = ctx.qScale <= VFX_CFG.impact.qScaleLow;
  const energy = ctx.clamp((closing / 2.2) * Math.pow(ctx.clamp(minMassNorm, 0.15, 4.0), 0.35), 0.35, 2.2);
  _rcNorm.copy(normal);
  if (_rcNorm.lengthSq() < 1e-6) _rcNorm.set(0, 1, 0);
  else _rcNorm.normalize();
  _rcU.set(Math.abs(_rcNorm.y) > 0.85 ? 1 : 0, Math.abs(_rcNorm.y) > 0.85 ? 0 : 1, 0).cross(_rcNorm).normalize();
  _rcV.crossVectors(_rcNorm, _rcU).normalize();
  const dustCnt = Math.max(low ? 4 : 8, Math.min(low ? 10 : 20, Math.round((low ? 5 : 10) * energy)));
  for (let k = 0; k < dustCnt; k++) {
    const ang = ctx.rnd(0, TAU);
    const ca = Math.cos(ang), sa = Math.sin(ang);
    const lat = ctx.rnd(0.55, 1.0);
    const axial = ctx.rnd(-0.35, 0.35);
    const dx = (_rcU.x * ca + _rcV.x * sa) * lat + _rcNorm.x * axial;
    const dy = (_rcU.y * ca + _rcV.y * sa) * lat + _rcNorm.y * axial;
    const dz = (_rcU.z * ca + _rcV.z * sa) * lat + _rcNorm.z * axial;
    const sp = ctx.rnd(0.9, 3.2) * (0.65 + energy * 0.45);
    const vx = dx * sp + (avgVel ? avgVel.x * 0.25 : 0);
    const vy = dy * sp + (avgVel ? avgVel.y * 0.25 : 0);
    const vz = dz * sp + (avgVel ? avgVel.z * 0.25 : 0);
    // Tons quentes/acinzentados de basalto seco (sem cor ciano/vermelha de laser)
    const rCol = ctx.rnd(0.46, 0.54);
    const gCol = ctx.rnd(0.41, 0.48);
    const bCol = ctx.rnd(0.36, 0.42);
    emitVacuumDust(
      contactPos.x + dx * minRad * 0.12,
      contactPos.y + dy * minRad * 0.12,
      contactPos.z + dz * minRad * 0.12,
      vx, vy, vz,
      ctx.rnd(0.38, 0.72),
      ctx.rnd(0.9, 2.0) * (0.55 + Math.min(1.1, minRad * 0.45)),
      ctx.rnd(0.18, 0.32),
      rCol, gCol, bCol
    );
  }
  const chipCnt = Math.max(2, Math.min(low ? 5 : 11, Math.round((low ? 3 : 6) * energy)));
  _rcVel.copy(avgVel || _rcNorm).multiplyScalar(0.35);
  spawnGrains(contactPos, minRad * 0.9, _rcVel, {
    count: chipCnt,
    spread: 1.0,
    speedMin: 0.9,
    speedMax: 3.1 * (0.7 + energy * 0.35),
    sizeMul: 1.25,
    lifeMin: 4,
    lifeMax: 9,
  });
}
function updatePuffs(dt) {
  // O antigo sprite marrom de combustão foi substituído por poeira mineral no vácuo
  updateThermalFlashes(dt);
  updateVacuumDust(dt);
  updateShockwaves(dt);
}
// grãos: pool fixo de objetos minúsculos que saem da poeira, quicam nas pedras e somem (sem clone/shift)
const grains = Array.from({ length: GRAIN_MAX }, () => ({
  shell: 1, p: new T.Vector3(), v: new T.Vector3(), r: 1, t: 0, life: 1, size: 0.02, rot: 0, spin: 0,
}));
let grainCount = 0;
let grainCursor = 0;
const getGrainCount = () => grainCount;
const _allShells = [1, ...LEVEL_SHELLS];
const _gd = new T.Vector3(), _gup = new T.Vector3();
let grainMesh = null;
const _gm = new T.Object3D(), _gn = new T.Vector3();
function spawnGrains(pos, radius, vel, opts) {
  const n = (opts && opts.count !== undefined) ? opts.count : Math.min(14, Math.round(5 + radius * 8));
  const posLen = pos.length();
  const here = posLen / Math.max(1e-4, ctx.shellR());
  let shell = _allShells[0];
  let bestD = Math.abs(shell - here);
  for (let s = 1; s < _allShells.length; s++) {
    const d = Math.abs(_allShells[s] - here);
    if (d < bestD) { bestD = d; shell = _allShells[s]; }
  }
  _gup.copy(pos).normalize();
  const baseSize = ctx.view.obj * ctx.wscale();
  const useCone = !!(opts && opts.dir && opts.dir.lengthSq() > 1e-6);
  if (useCone) {
    _ejDir.copy(opts.dir).normalize();
    _ejBasisS.set(Math.abs(_ejDir.y) > 0.85 ? 1 : 0, Math.abs(_ejDir.y) > 0.85 ? 0 : 1, 0).cross(_ejDir).normalize();
    _ejBasisO.crossVectors(_ejDir, _ejBasisS).normalize();
  }
  const spread = (opts && opts.spread !== undefined) ? opts.spread : 0.72;
  const sizeMul = (opts && opts.sizeMul !== undefined) ? opts.sizeMul : 1;
  const lifeMin = (opts && opts.lifeMin !== undefined) ? opts.lifeMin : 35;
  const lifeMax = (opts && opts.lifeMax !== undefined) ? opts.lifeMax : 60;
  for (let k = 0; k < n; k++) {
    if (useCone) {
      const ang = ctx.rnd(0, TAU), cone = ctx.rnd(0.08, spread);
      const sc = Math.sin(cone), cc = Math.cos(cone);
      _gd.set(
        _ejDir.x * cc + (_ejBasisS.x * Math.cos(ang) + _ejBasisO.x * Math.sin(ang)) * sc,
        _ejDir.y * cc + (_ejBasisS.y * Math.cos(ang) + _ejBasisO.y * Math.sin(ang)) * sc,
        _ejDir.z * cc + (_ejBasisS.z * Math.cos(ang) + _ejBasisO.z * Math.sin(ang)) * sc
      ).normalize();
    } else {
      _gd.set(ctx.rnd(-1, 1), ctx.rnd(-1, 1), ctx.rnd(-1, 1)).normalize();
    }
    let idx;
    if (grainCount < GRAIN_MAX) {
      idx = grainCount++;
    } else {
      idx = grainCursor;
      grainCursor = (grainCursor + 1) % GRAIN_MAX;
    }
    const g = grains[idx];
    const sp = (opts && opts.speedMin !== undefined && opts.speedMax !== undefined)
      ? ctx.rnd(opts.speedMin, opts.speedMax)
      : radius * ctx.rnd(0.6, 2.6);
    g.v.copy(_gd).multiplyScalar(sp);
    if (vel) g.v.add(vel);
    const vr = g.v.dot(_gup);
    g.v.addScaledVector(_gup, -vr);
    g.p.copy(pos).addScaledVector(_gd, radius * 0.3);
    g.shell = shell;
    g.r = posLen;
    g.t = 0;
    g.life = ctx.rnd(lifeMin, lifeMax);
    g.size = (useCone ? ctx.rnd(0.014, 0.028) : ctx.rnd(0.012, 0.024)) * baseSize * sizeMul;
    g.rot = ctx.rnd(0, 6);
    g.spin = ctx.rnd(-4, 4);
  }
}
function updateGrains(dt) {
  if (!grainMesh) {
    if (!grainCount) return;
    grainMesh = new T.InstancedMesh(dustGeo, dustMat, GRAIN_MAX);
    grainMesh.frustumCulled = false;
    ctx.scene.add(grainMesh);
  }
  const Rs = ctx.shellR();
  const cruzeiro = 0.34 * Math.max(1e-4, ctx.astRate() * ctx.state.slow) * Rs;
  const rLerp = 1 - Math.exp(-0.9 * dt);
  for (let i = grainCount - 1; i >= 0; i--) {
    const g = grains[i];
    g.t += dt;
    if (g.t >= g.life) {
      grainCount--;
      if (i < grainCount) {
        const tmp = grains[i];
        grains[i] = grains[grainCount];
        grains[grainCount] = tmp;
      }
      continue;
    }
    g.r += (g.shell * Rs - g.r) * rLerp;      // assenta na casca mais próxima
    const vl = g.v.length();                  // passo das pedras
    if (vl > 1e-5) g.v.multiplyScalar(ctx.damp(vl, cruzeiro, 0.8, dt) / vl);
    g.p.addScaledVector(g.v, dt).setLength(g.r);
    _gn.copy(g.p).normalize();
    g.v.addScaledVector(_gn, -g.v.dot(_gn));
    for (let j = 0; j < asteroids.length; j++) {  // quica nas pedras
      const a = asteroids[j];
      const rr = ctx.astRadius(a) + g.size;
      if (g.p.distanceToSquared(a.mesh.position) >= rr * rr) continue;
      _gn.copy(g.p).sub(a.mesh.position).normalize();
      g.p.copy(a.mesh.position).addScaledVector(_gn, rr); g.r = g.p.length();
      const vn = g.v.dot(_gn);
      if (vn < 0) g.v.addScaledVector(_gn, -1.3 * vn);
      break;
    }
  }
  for (let i = 0; i < grainCount; i++) {
    const g = grains[i];
    g.rot += g.spin * dt;
    _gm.position.copy(g.p);
    _gm.rotation.set(g.rot, g.rot * 0.7, 0);
    _gm.scale.setScalar(g.size * Math.min(1, (g.life - g.t) / 1.2));   // encolhe até sumir
    _gm.updateMatrix();
    grainMesh.setMatrixAt(i, _gm.matrix);
  }
  grainMesh.count = grainCount;
  grainMesh.instanceMatrix.needsUpdate = true;
}
function clearPuffs() {
  grainCount = 0;
  grainCursor = 0;
  if (grainMesh) grainMesh.count = 0;
  vdCount = 0;
  vdGeo.setDrawRange(0, 0);
  for (let i = 0; i < FLASH_MAX; i++) {
    thermalFlashes[i].t = thermalFlashes[i].life;
    thermalFlashes[i].sp.visible = false;
  }
  activeFlashCount = 0;
  for (let i = 0; i < SHOCK_MAX; i++) {
    shockwaves[i].t = shockwaves[i].life;
    shockwaves[i].delay = 0;
    shockwaves[i].mesh.visible = false;
  }
  activeShockCount = 0;
  for (const c of puffs) { c.t = c.life; c.sp.visible = false; }
}
const getVfxCounts = () => ({
  particles: pCount,
  vdust: vdCount,
  flashes: activeFlashCount,
  shocks: activeShockCount,
  grains: grainCount,
});
function clearParticles() {
  pCount = 0;
  pGeo.setDrawRange(0, 0);
}
function emitParticle(px, py, pz, vx, vy, vz, life, size, r, g, b, grav, drag) {
  if (pCount >= P_MAX) return;
  const ws = ctx.wscale();                 // o efeito encolhe junto com o mundo (a nave e o que voa)
  const p = plist[pCount++];
  p.x = px; p.y = py; p.z = pz;
  p.vx = vx * ws; p.vy = vy * ws; p.vz = vz * ws;
  p.life = life; p.maxLife = life > 1e-4 ? life : 1e-4;
  p.size = size * ws;
  p.r = r; p.g = g; p.b = b;
  p.grav = grav || 0;
  p.drag = drag === undefined ? 1.5 : drag;
}
function updateParticles(dt) {
  updatePuffs(dt);
  updateGrains(dt);
  for (let i = pCount - 1; i >= 0; i--) {
    const p = plist[i];
    p.life -= dt;
    if (p.life <= 0) {
      pCount--;
      if (i < pCount) {
        const tmp = plist[i];
        plist[i] = plist[pCount];
        plist[pCount] = tmp;
      }
      continue;
    }
    if (p.grav > 0) {
      const d2 = p.x * p.x + p.y * p.y + p.z * p.z;
      const d = Math.sqrt(d2) || 1;
      const a = -p.grav * 260 / Math.max(d2, 16);
      p.vx += (p.x / d) * a * dt; p.vy += (p.y / d) * a * dt; p.vz += (p.z / d) * a * dt;
    }
    const dr = Math.exp(-p.drag * dt);
    p.vx *= dr; p.vy *= dr; p.vz *= dr;
    p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
  }
  for (let i = 0; i < pCount; i++) {
    const p = plist[i];
    const k = p.life / p.maxLife;
    pPos[i * 3] = p.x; pPos[i * 3 + 1] = p.y; pPos[i * 3 + 2] = p.z;
    pCol[i * 3] = p.r; pCol[i * 3 + 1] = p.g; pCol[i * 3 + 2] = p.b;
    pSize[i] = p.size * (0.35 + 0.65 * k);
    pAlpha[i] = k * k * 1.2;
  }
  pGeo.setDrawRange(0, pCount);
  pGeo.attributes.position.needsUpdate = true;
  pGeo.attributes.aColor.needsUpdate = true;
  pGeo.attributes.aSize.needsUpdate = true;
  pGeo.attributes.aAlpha.needsUpdate = true;
}

/* ======================================================================
   ASTEROIDES
   ====================================================================== */
/* pedaços de basalto irregulares: icosaedro com saliências e reentrâncias (conforme a prancha
   original — silhueta arredondada e cheia de volumes, não um cristal facetado) */
const rockGeos = [];   // preenchido abaixo, junto com as texturas
const asteroids = [];
const reticleMat = new T.SpriteMaterial({ map: ctx.ringTex, color: 0xaef0ff, transparent: true, opacity: 0.0, blending: T.AdditiveBlending, depthWrite: false, depthTest: false });
const reticle = new T.Sprite(reticleMat);
reticle.renderOrder = 7;
ctx.scene.add(reticle);

// ---- A CASCA: esfera translúcida ao redor do buraco negro onde a nave e os asteroides vivem
const shellMesh = new T.Mesh(new T.SphereGeometry(1, 56, 36), new T.ShaderMaterial({
  uniforms: { uColor: { value: new T.Color(0x6fb0ff) } },
  vertexShader: 'varying vec3 vN; varying vec3 vV; void main(){ vec4 mv = modelViewMatrix * vec4(position,1.0); vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }',
  fragmentShader: 'uniform vec3 uColor; varying vec3 vN; varying vec3 vV; void main(){ float f = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 3.0); float g = f * 0.16 + 0.010; gl_FragColor = vec4(uColor * g, g); }',
  transparent: true, blending: T.AdditiveBlending, depthWrite: false, side: T.DoubleSide,
}));
shellMesh.renderOrder = 1;
ctx.scene.add(shellMesh);
const shellWire = new T.LineSegments(
  new T.WireframeGeometry(new T.SphereGeometry(1, 72, 36)),
  new T.LineBasicMaterial({ color: 0x5f9fff, transparent: true, opacity: 0.085, blending: T.AdditiveBlending, depthWrite: false })
);
ctx.scene.add(shellWire);
// ---- A CASCA-LIMITE EXTERNA (bem maior): também gera asteroides/poeira e destrói o que encosta nela
const limitMesh = new T.Mesh(new T.SphereGeometry(1, 48, 28), new T.ShaderMaterial({
  uniforms: { uColor: { value: new T.Color(0x9d7bff) } },
  vertexShader: 'varying vec3 vN; varying vec3 vV; void main(){ vec4 mv = modelViewMatrix * vec4(position,1.0); vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }',
  fragmentShader: 'uniform vec3 uColor; varying vec3 vN; varying vec3 vV; void main(){ float f = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 3.0); float g = f * 0.085 + 0.006; gl_FragColor = vec4(uColor * g, g); }',
  transparent: true, blending: T.AdditiveBlending, depthWrite: false, side: T.DoubleSide,
}));
limitMesh.renderOrder = 1;
ctx.scene.add(limitMesh);
const limitWire = new T.LineSegments(
  new T.WireframeGeometry(new T.SphereGeometry(1, 48, 24)),
  new T.LineBasicMaterial({ color: 0x8f6dff, transparent: true, opacity: 0.055, blending: T.AdditiveBlending, depthWrite: false })
);
ctx.scene.add(limitWire);
// ---- AS OUTRAS CASCAS: os níveis de altitude e a borda do buraco negro
// 10 níveis iguais entre a camada dos asteroides (1) e a borda externa (LIMIT_OUT): 9 cascas intermediárias
const astShellWires = [];
LEVEL_SHELLS.forEach((k) => {

  const w = new T.LineSegments(
    new T.WireframeGeometry(new T.SphereGeometry(1, 32, 16)),
    new T.LineBasicMaterial({ color: 0x5f9fff, transparent: true, opacity: 0.045, blending: T.AdditiveBlending, depthWrite: false })
  );
  w.userData.k = k;
  ctx.scene.add(w);
  astShellWires.push(w);
});
const holeShellWire = new T.LineSegments(
  new T.WireframeGeometry(new T.SphereGeometry(1, 40, 20)),
  new T.LineBasicMaterial({ color: 0xffb070, transparent: true, opacity: 0.12, blending: T.AdditiveBlending, depthWrite: false })
);
ctx.scene.add(holeShellWire);
// ---- CASCA DE DIFICULDADE EXPANSIVA (v18): fronteira invisível marcada apenas pelas partículas em órbita
// Cresce até a última casca em 60 minutos; quem atravessa reduz tamanho (0.68x) e aumenta velocidade (1.48x).
const diffShellMat = null;
const diffShellMesh = null;

function checkDiffCrossing(obj, shellNow, dt) {
  const ds = ctx.state.diffShell !== undefined ? ctx.state.diffShell : DIFF_SHELL_CFG.startShell;
  const delta = shellNow - ds;
  const side = delta > 0.02 ? 1 : (delta < -0.02 ? -1 : 0);
  if (obj.diffSide === undefined || obj.diffSide === 0) {
    obj.diffSide = side;
  } else if (side !== 0 && side !== obj.diffSide) {
    obj.diffSide = side;
    obj.diffCrossed = true;
  }
  const target = obj.diffCrossed ? 1 : 0;
  if (obj.diffFx === undefined) obj.diffFx = target;
  else if (dt > 0) obj.diffFx = ctx.damp(obj.diffFx, target, 4.5, dt);
  return obj.diffFx;
}
// realce das cascas no modo desenvolvedor: muito mais destaque e uma cor para cada casca
const SHELL_DEV = [
  { wire: shellWire, mesh: shellMesh, col: 0x62e6ff, op: 0.32, seg: [20, 10] },      // casca da nave (camada 1): ciano
  { wire: limitWire, mesh: limitMesh, col: 0xc59bff, op: 0.30, seg: [20, 10] },     // casca-limite externa: violeta
  { wire: holeShellWire, col: 0xff9a4d, op: 0.6, seg: [14, 7] },                    // borda do buraco negro: laranja
];
astShellWires.forEach((w) => {
  // níveis de altitude: verde
  SHELL_DEV.push({ wire: w, col: 0x7dff9c, op: 0.11, seg: [14, 7] });
});
SHELL_DEV.forEach((s2) => {
  s2.baseCol = s2.wire.material.color.getHex();
  s2.baseOp = s2.wire.material.opacity;
  s2.baseGeo = s2.wire.geometry;
  s2.devGeo = new T.WireframeGeometry(new T.SphereGeometry(1, s2.seg[0], s2.seg[1]));   // malha mais limpa para observar
  if (s2.mesh) s2.baseMeshCol = s2.mesh.material.uniforms.uColor.value.getHex();
});
function applyShellDevHighlight(on) {
  SHELL_DEV.forEach((s2) => {
    s2.wire.material.color.setHex(on ? s2.col : s2.baseCol);
    s2.wire.material.opacity = on ? s2.op : s2.baseOp;
    s2.wire.geometry = on ? s2.devGeo : s2.baseGeo;
    if (s2.mesh) s2.mesh.material.uniforms.uColor.value.setHex(on ? s2.col : s2.baseMeshCol);
  });
}
/* basalto cinza-escuro com a rede fina de rachaduras incandescentes da prancha original:
   placas menores, veios estreitos e vermelho-alaranjados (mapa de cor + mapa emissivo, Voronoi) */
/* asteroide vulcânico (prancha frente / 3-4 / costas): placas facetadas de basalto, crateras rasas e lava nas fendas.
   Geometria e textura saem da mesma função, então o brilho cai exatamente dentro dos sulcos. Malha fechada. */
function makeVolcanicRock() {
  const dirs = (n, jit) => Array.from({ length: n }, (_, i) => {
    const y = 1 - 2 * (i + 0.5) / n, q = Math.sqrt(1 - y * y), f = i * 2.39996;
    return new T.Vector3(Math.cos(f) * q + ctx.rnd(-jit, jit), y + ctx.rnd(-jit, jit), Math.sin(f) * q + ctx.rnd(-jit, jit)).normalize();
  });
  const turn = new T.Quaternion().setFromEuler(new T.Euler(ctx.rnd(0, 6.3), ctx.rnd(0, 6.3), ctx.rnd(0, 6.3)));
  const plates = dirs(24, 0.16).map((n) => ({ n: n.applyQuaternion(turn), h: ctx.rnd(0.9, 1.11), tone: ctx.rnd(0.7, 1.15),
    tilt: new T.Vector3(ctx.rnd(-1, 1), ctx.rnd(-1, 1), ctx.rnd(-1, 1)).multiplyScalar(0.2) }));
  const craters = dirs(9, 0.6).map((n) => ({ n, r: ctx.rnd(0.13, 0.27) }));
  const sample = (x, y, z) => {
    // distorção que deixa as fendas tortas
    const wx = x + 0.045 * Math.sin(9 * y + 4 * z) + 0.02 * Math.sin(23 * z);
    const wy = y + 0.045 * Math.sin(8 * z + 5 * x) + 0.02 * Math.sin(21 * x);
    const wz = z + 0.045 * Math.sin(10 * x + 3 * y) + 0.02 * Math.sin(25 * y);
    let d1 = -9, d2 = -9, p = plates[0];
    for (const q of plates) {
      const d = wx * q.n.x + wy * q.n.y + wz * q.n.z;
      if (d > d1) { d2 = d1; d1 = d; p = q; } else if (d > d2) d2 = d;
    }
    const edge = d1 - d2;
    let pit = 0;
    for (const c of craters) {
      const t = Math.hypot(x - c.n.x, y - c.n.y, z - c.n.z) / c.r;
      if (t < 1) pit = Math.max(pit, (1 - t * t) * c.r * 0.32);
    }
    return { p, edge, pit };
  };
  // geometria: cada placa é um plano inclinado; sulco nas bordas (subdivisão 3 equilibra relevo e performance mobile)
  const g = new T.IcosahedronGeometry(1, 3);
  const pos = g.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const v = new T.Vector3().fromBufferAttribute(pos, i).normalize();
    const { p, edge, pit } = sample(v.x, v.y, v.z);
    const face = p.h / Math.max(0.8, v.dot(p.n) + v.dot(p.tilt) - p.n.dot(p.tilt));
    const groove = 0.085 * Math.max(0, 1 - edge / 0.05);
    const grit = 0.022 * Math.sin(17 * v.x + 13 * v.y) * Math.sin(19 * v.z - 11 * v.x);
    v.multiplyScalar(Math.min(1.2, face) - groove - pit + grit);
    pos.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals();
  // texturas (mapa equiretangular, mesmas UVs do icosaedro)
  const W = 512, H = 256;
  const cC = document.createElement('canvas'), eC = document.createElement('canvas');
  cC.width = eC.width = W; cC.height = eC.height = H;
  const cx = cC.getContext('2d'), ex = eC.getContext('2d');
  const cd = cx.createImageData(W, H), ed = ex.createImageData(W, H);
  for (let py = 0; py < H; py++) {
    const inc = ((py + 0.5) / H - 0.5) * Math.PI, ci = Math.cos(inc), y = -Math.sin(inc);
    for (let px = 0; px < W; px++) {
      const az = ((px + 0.5) / W - 0.5) * Math.PI * 2, x = -Math.cos(az) * ci, z = Math.sin(az) * ci;
      const { p, edge, pit } = sample(x, y, z);
      const flow = 0.62 + 0.55 * Math.sin(5 * x + 3 * z) * Math.sin(4 * y - 2 * x);   // trechos quentes e apagados
      const heat = Math.max(0.15, Math.min(1, flow));
      const core = Math.max(0, 1 - edge / (0.006 + 0.014 * heat));
      const halo = Math.pow(Math.max(0, 1 - edge / 0.06), 2);
      const hair = Math.max(0, 1 - Math.abs(Math.sin(11 * x + 3 * Math.sin(9 * y)) + Math.sin(12 * z + 3 * Math.sin(8 * x))) / 0.09) * (halo > 0 || pit > 0 ? 0.3 : 0.7);
      const mott = Math.sin(31 * x + 7 * y) * Math.sin(29 * y - 13 * z) * Math.sin(37 * z + 11 * x);
      let base = 28 * p.tone + 16 * mott + (Math.random() - 0.5) * 16 + 20 * Math.max(0, 1 - Math.abs(edge - 0.05) / 0.022) - 90 * pit;
      base *= (1 - core) * (1 - 0.6 * halo) * (1 - 0.5 * hair);
      const o = (py * W + px) * 4;
      cd.data[o] = base + 5; cd.data[o + 1] = base + 2; cd.data[o + 2] = base; cd.data[o + 3] = 255;
      const lit = core * heat;
      ed.data[o] = 255 * lit + 70 * halo * heat + 55 * hair * heat * heat;
      ed.data[o + 1] = 170 * lit * lit + 9 * halo * heat;
      ed.data[o + 2] = 50 * lit * lit * lit;
      ed.data[o + 3] = 255;
    }
  }
  cx.putImageData(cd, 0, 0); ex.putImageData(ed, 0, 0);
  const mk = (c) => { const t = new T.CanvasTexture(c); t.wrapS = T.RepeatWrapping; t.anisotropy = 4; return t; };
  return { geo: g, map: mk(cC), emissive: mk(eC) };
}
const rockPool = [];
for (let i = 0; i < 5; i++) {
  const r = makeVolcanicRock();
  const fxArray = new Float32Array(AST_MAX * 2);
  const fxAttr = new T.InstancedBufferAttribute(fxArray, 2);
  fxAttr.setUsage(T.DynamicDrawUsage);
  r.geo.setAttribute('aAstFx', fxAttr);
  // Um único material PBR instanciado por geometria: albedo escuro com iluminação dura, leve contorno Fresnel frio (IBL/silhueta) e flash térmico branco-azulado/ciano
  const instMat = new T.MeshStandardMaterial({
    map: r.map, color: 0x8e99a8,
    roughness: 0.84, metalness: 0.14, envMapIntensity: 0.56, flatShading: true,
    emissive: new T.Color(0xffffff), emissiveMap: r.emissive, emissiveIntensity: 0.92,
  });
  instMat.customProgramCacheKey = () => 'orbita-ast-inst-v2';
  instMat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 aAstFx;\nvarying vec2 vAstFx;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvAstFx = aAstFx;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vAstFx;')
      .replace(
        '#include <emissivemap_fragment>',
        '#include <emissivemap_fragment>\n' +
        'totalEmissiveRadiance *= vAstFx.x;\n' +
        'float _rim = pow(1.0 - clamp(abs(dot(normalize(normal), normalize(vViewPosition))), 0.0, 1.0), 2.6);\n' +
        'totalEmissiveRadiance += vec3(0.22, 0.54, 0.78) * (_rim * 0.24);'
      );
  };
  const instMesh = new T.InstancedMesh(r.geo, instMat, AST_MAX);
  instMesh.frustumCulled = false;
  instMesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
  instMesh.count = 0;
  instMesh.visible = false;
  ctx.scene.add(instMesh);
  r.instMat = instMat;
  r.instMesh = instMesh;
  r.fxArray = fxArray;
  r.fxAttr = fxAttr;
  rockPool.push(r);
  rockGeos.push(r.geo);
}
const astInstMeshes = rockPool.map((r) => r.instMesh);
const _astCounts = new Int32Array(rockPool.length);
function syncAsteroidInstances() {
  for (let k = 0; k < rockPool.length; k++) _astCounts[k] = 0;
  for (let i = 0; i < asteroids.length; i++) {
    const a = asteroids[i];
    if (!a.mesh.visible || a.grow <= 0.001) continue;
    a.mesh.updateMatrix();
    const idx = a.rockIdx;
    const rk = rockPool[idx];
    const slot = _astCounts[idx]++;
    rk.instMesh.setMatrixAt(slot, a.mesh.matrix);
    rk.fxArray[slot * 2] = a.baseEmissive;
    rk.fxArray[slot * 2 + 1] = a.flash;
  }
  for (let k = 0; k < rockPool.length; k++) {
    const rk = rockPool[k];
    const c = _astCounts[k];
    rk.instMesh.count = c;
    rk.instMesh.visible = c > 0;
    if (c > 0) {
      rk.instMesh.instanceMatrix.needsUpdate = true;
      rk.fxAttr.needsUpdate = true;
    }
  }
}
const _remVel = new T.Vector3();
const _hitPush = new T.Vector3();
function randomTangent(dir) {
  const t = new T.Vector3(ctx.rnd(-1, 1), ctx.rnd(-1, 1), ctx.rnd(-1, 1));
  t.addScaledVector(dir, -t.dot(dir));
  if (t.lengthSq() < 0.02) t.set(dir.z, 0.1, -dir.x);
  t.addScaledVector(dir, -t.dot(dir));
  return t.normalize();
}
function randomDirAwayFromShip(minAng) {
  const d = new T.Vector3(ctx.rnd(-1, 1), ctx.rnd(-1, 1), ctx.rnd(-1, 1));
  if (d.lengthSq() < 0.05) d.set(1, 0, 0);
  d.normalize();
  for (let tries = 0; tries < 8; tries++) {
    if (Math.acos(ctx.clamp(d.dot(ctx.shipState.dir), -1, 1)) > minAng) break;
    d.set(ctx.rnd(-1, 1), ctx.rnd(-1, 1), ctx.rnd(-1, 1)).normalize();
  }
  return d;
}
function randomUnitDir() {
  const d = new T.Vector3(ctx.rnd(-1, 1), ctx.rnd(-1, 1), ctx.rnd(-1, 1));
  if (d.lengthSq() < 0.05) d.set(1, 0, 0);
  return d.normalize();
}
// ponto da casca à frente da nave (fora do campo de visão), para sempre haver alvo no caminho
function dirAheadShip(minA, maxA) {
  const base = ctx.shipState.dir;
  const t = randomTangent(base);
  const a = ctx.rnd(minA === undefined ? 0.5 : minA, maxA === undefined ? 1.1 : maxA);
  return new T.Vector3().copy(base).multiplyScalar(Math.cos(a)).addScaledVector(t, Math.sin(a)).normalize();
}

// ponto da casca atrás do buraco negro (lado oposto à nave), onde os asteroides surgem
function dirBehindHole(spread) {
  const base = ctx._v3a.copy(ctx.shipState.dir).negate();
  const t = randomTangent(base);
  const a = ctx.rnd(0, spread === undefined ? 0.95 : spread);
  return new T.Vector3().copy(base).multiplyScalar(Math.cos(a)).addScaledVector(t, Math.sin(a)).normalize();
}

// ---------- helpers compartilhados de física de asteroides no vácuo (zero alocações) ----------
function getAsteroidVel(a, out, spdOpt, RsOpt) {
  const Rs = RsOpt !== undefined ? RsOpt : ctx.shellR();
  const spd = spdOpt !== undefined ? spdOpt : Math.max(0.05, ctx.astRate() * ctx.state.slow);
  return out.copy(a.velT).multiplyScalar(a.w * spd * a.shell * Rs).addScaledVector(a.dir, (a.vr || 0) * Rs);
}
function setAsteroidVel(a, v, spdOpt, RsOpt) {
  if (!Number.isFinite(v.x) || !Number.isFinite(v.y) || !Number.isFinite(v.z)) return;
  const Rs = Math.max(1e-4, RsOpt !== undefined ? RsOpt : ctx.shellR());
  const spd = Math.max(0.05, spdOpt !== undefined ? spdOpt : Math.max(0.05, ctx.astRate() * ctx.state.slow));
  const radial = v.dot(a.dir);
  a.vr = ctx.clamp(radial / Rs, -PHYSICS_CFG.maxVr, PHYSICS_CFG.maxVr);
  _spTmpVel.copy(v).addScaledVector(a.dir, -radial);
  const l = _spTmpVel.length();
  const maxTan = PHYSICS_CFG.maxTanSpeed * spd * Rs;
  if (l > 1e-5) {
    a.velT.copy(_spTmpVel).divideScalar(l);
    a.w = Math.min(l, maxTan) / (spd * Math.max(0.15, a.shell) * Rs);
  } else {
    a.w = 0;
  }
}
function computeSurfaceHit(rayStart, rayStep, tClosest, center, radius, out) {
  const L2 = rayStep.lengthSq();
  if (L2 <= 1e-10) return out.copy(center);
  _rayM.copy(rayStart).sub(center);
  const b = _rayM.dot(rayStep);
  const c = _rayM.lengthSq() - radius * radius;
  if (c <= 0) {
    return out.copy(rayStep).normalize().multiplyScalar(-radius).add(center);
  }
  const disc = b * b - L2 * c;
  if (disc >= 0) {
    const tEntry = ctx.clamp((-b - Math.sqrt(disc)) / L2, 0, 1);
    return out.copy(rayStart).addScaledVector(rayStep, tEntry);
  }
  // Caso o acerto ocorra pela folga de colisão (BULLET_HIT / míssil), projeta sobre a casca da esfera
  out.copy(rayStart).addScaledVector(rayStep, ctx.clamp(tClosest, 0, 1)).sub(center);
  if (out.lengthSq() > 1e-10) return out.normalize().multiplyScalar(radius).add(center);
  return out.copy(center);
}
function syncAsteroidSpin(a) {
  if (!Number.isFinite(a.omega.x) || !Number.isFinite(a.omega.y) || !Number.isFinite(a.omega.z)) {
    a.omega.set(0, 0, 0);
  }
  let len = a.omega.length();
  if (len > PHYSICS_CFG.maxSpin) {
    a.omega.multiplyScalar(PHYSICS_CFG.maxSpin / len);
    len = PHYSICS_CFG.maxSpin;
  }
  if (len > 1e-5) {
    a.axis.copy(a.omega).divideScalar(len);
    a.spin = len;
  } else {
    a.spin = 0;
  }
}
function addAsteroidTorque(a, torqueWorld, gain) {
  _twQ.copy(a.mesh.quaternion).invert();
  _twD.copy(torqueWorld).applyQuaternion(_twQ);
  const Ix = a.inertia[0], Iy = a.inertia[1], Iz = a.inertia[2];
  a.omega.x += (_twD.x / Ix) * gain;
  a.omega.y += (_twD.y / Iy) * gain;
  a.omega.z += (_twD.z / Iz) * gain;
  syncAsteroidSpin(a);
}
function emitEjectaPlume(hitPos, backDir, astVel, radius, isRubble, hitCount) {
  const low = ctx.qScale <= VFX_CFG.impact.qScaleLow;
  _ejDir.copy(backDir);
  if (_ejDir.lengthSq() < 1e-6) _ejDir.set(0, 1, 0);
  else _ejDir.normalize();
  _ejBasisS.set(Math.abs(_ejDir.y) > 0.85 ? 1 : 0, Math.abs(_ejDir.y) > 0.85 ? 0 : 1, 0).cross(_ejDir).normalize();
  _ejBasisO.crossVectors(_ejDir, _ejBasisS).normalize();
  // Faíscas e poeira mineral no cone reverso (pluma de ejeção estilo missão DART)
  const sparkCnt = low ? 3 : 6;
  for (let k = 0; k < sparkCnt; k++) {
    const ang = ctx.rnd(0, TAU), cone = ctx.rnd(0.08, 0.72);
    const sc = Math.sin(cone), cc = Math.cos(cone);
    const dx = _ejDir.x * cc + (_ejBasisS.x * Math.cos(ang) + _ejBasisO.x * Math.sin(ang)) * sc;
    const dy = _ejDir.y * cc + (_ejBasisS.y * Math.cos(ang) + _ejBasisO.y * Math.sin(ang)) * sc;
    const dz = _ejDir.z * cc + (_ejBasisS.z * Math.cos(ang) + _ejBasisO.z * Math.sin(ang)) * sc;
    const sp = ctx.rnd(3.4, 9.2);
    const plasma = Math.random() < 0.55;
    emitParticle(
      hitPos.x, hitPos.y, hitPos.z,
      dx * sp, dy * sp, dz * sp,
      ctx.rnd(0.12, 0.30), ctx.rnd(0.42, 1.05),
      plasma ? 0.78 : 0.70, plasma ? 0.94 : 0.78, plasma ? 1.0 : 0.86,
      0.0, 0.28
    );
  }
  const baseDust = low ? 2 : 4;
  const dustCnt = baseDust + (isRubble ? (low ? PHYSICS_CFG.rubbleDustLow : PHYSICS_CFG.rubbleDustHigh) : 0);
  for (let k = 0; k < dustCnt; k++) {
    const ang = ctx.rnd(0, TAU), cone = ctx.rnd(0.12, 0.86);
    const sc = Math.sin(cone), cc = Math.cos(cone);
    const dx = _ejDir.x * cc + (_ejBasisS.x * Math.cos(ang) + _ejBasisO.x * Math.sin(ang)) * sc;
    const dy = _ejDir.y * cc + (_ejBasisS.y * Math.cos(ang) + _ejBasisO.y * Math.sin(ang)) * sc;
    const dz = _ejDir.z * cc + (_ejBasisS.z * Math.cos(ang) + _ejBasisO.z * Math.sin(ang)) * sc;
    const sp = ctx.rnd(1.1, isRubble ? 4.4 : 3.2);
    emitVacuumDust(
      hitPos.x + dx * radius * 0.14,
      hitPos.y + dy * radius * 0.14,
      hitPos.z + dz * radius * 0.14,
      dx * sp + astVel.x * 0.18,
      dy * sp + astVel.y * 0.18,
      dz * sp + astVel.z * 0.18,
      ctx.rnd(VFX_CFG.impact.dustMinLife, VFX_CFG.impact.dustMaxLife),
      ctx.rnd(0.85, isRubble ? 2.1 : 1.5),
      ctx.rnd(0.15, isRubble ? 0.28 : 0.22)
    );
  }
  // Comportamento "rubble pile": asteroide grande libera lascas sólidas antes da fratura final
  if (isRubble) {
    _ejVel.copy(astVel).multiplyScalar(0.35);
    const chipCnt = low ? PHYSICS_CFG.rubbleChipsLow : Math.min(8, PHYSICS_CFG.rubbleChipsHigh + (hitCount >= 2 ? 2 : 0));
    spawnGrains(hitPos, radius, _ejVel, {
      count: chipCnt,
      dir: _ejDir,
      spread: 0.78,
      speedMin: 1.8,
      speedMax: 4.8,
      sizeMul: 1.35,
      lifeMin: 6,
      lifeMax: 12,
    });
  }
}

const ORBIT_SPAWN = false;   // geração na casca da nave desligada por enquanto (true religa)
function spawnAsteroid(anywhere, opts) {
  if (!ORBIT_SPAWN && !(opts && opts.shell !== undefined)) return null;
  if (asteroids.length >= AST_MAX) return null;
  opts = opts || {};
  const Rs = ctx.shellR();
  let tier = opts.tier;
  if (!tier) { const q = Math.random(); tier = q < 0.22 ? 'big' : q < 0.55 ? 'med' : 'small'; }
  const T0 = AST_TIERS[tier];
  const shell = opts.shell !== undefined ? opts.shell
    : (() => { const q = Math.random(); return AST_SHELLS[0]; })();
  const radius = T0.r * (opts.scale || ctx.rnd(0.93, 1.07)) * ctx.view.obj * ctx.wscale();   // tamanho normal na casca (os limites encolhem via limitSizeF)
  const dir = opts.dir ? opts.dir.clone().normalize()
    : (anywhere ? randomDirAwayFromShip((radius + 2.0) / Rs) : dirBehindHole(0.6));
  let velT = opts.velT ? opts.velT.clone() : randomTangent(dir);
  velT.addScaledVector(dir, -velT.dot(dir));
  if (velT.lengthSq() < 1e-6) velT = randomTangent(dir);
  velT.normalize();
  const hp = T0.hp;
  const rockIdx = (Math.random() * rockPool.length) | 0;
  const rock = rockPool[rockIdx];
  const lava = Math.random() < 0.22;
  const mesh = new T.Object3D();
  mesh.scale.setScalar(0.01);
  mesh.position.copy(dir).multiplyScalar(Rs * shell);
  if (opts.quaternion) mesh.quaternion.copy(opts.quaternion);
  mesh.visible = true;
  const w = opts.w !== undefined ? opts.w : (Math.random() < 0.5 ? 1 : -1) * ctx.rnd(0.22, 0.46); // rad/s com sinal
  const axis = new T.Vector3(ctx.rnd(-1, 1), ctx.rnd(-1, 1), ctx.rnd(-1, 1)).normalize();
  const spin = opts.spin !== undefined ? opts.spin : ctx.rnd(-1.4, 1.4);
  const omega = opts.omega ? opts.omega.clone() : axis.clone().multiplyScalar(spin);
  const ast = {
    mesh, rockIdx, rock, radius, tier, shell, hp, maxHp: hp, dir, velT, w, vr: opts.vr !== undefined ? opts.vr : 0,
    born: opts.born !== undefined ? opts.born : ctx.state.time,
    bound: !!opts.bound, home: shell,       // preso: fica na casca em que nasceu até levar uma colisão
    axis, spin, omega,
    inertia: [1.0, ctx.rnd(0.68, 0.85), ctx.rnd(1.18, 1.45)],
    fragGroup: opts.fragGroup || 0,
    fragGraceUntil: opts.fragGraceUntil || 0,
    hitCount: 0,
    hitDir: new T.Vector3(),
    hasHitDir: false,
    flash: 0, lava, grow: 0, bumpT: -9,
    baseEmissive: lava ? 1.28 : 0.98,
  };
  if (opts.omega) syncAsteroidSpin(ast);
  asteroids.push(ast);
  return ast;
}

// grande -> 2 médios + 2 pequenos; médio -> 3 pequenos; herança de inércia (v + ω×r) em cone 3D e janela de graça contra colisões fantasma
function splitAsteroid(dir0, vel0, rad0, kids, shell, vr, w0, hitDir, parentPhys) {
  const Rs = ctx.shellR();
  const spd = Math.max(0.05, ctx.astRate() * ctx.state.slow);
  const low = ctx.qScale <= VFX_CFG.impact.qScaleLow;
  // Mantém retrocompatibilidade se parentPhys não for passado
  const pp = parentPhys || _splitParent;
  if (!parentPhys) {
    pp.dir.copy(dir0).normalize();
    pp.velT.copy(vel0);
    pp.pos.copy(pp.dir).multiplyScalar(shell * Rs);
    pp.velWorld.copy(vel0).multiplyScalar((w0 || 0) * spd * shell * Rs).addScaledVector(pp.dir, (vr || 0) * Rs);
    pp.omega.set(0, 0, 0);
    pp.quat.identity();
    pp.rad = rad0;
  }
  // Base ortonormal do cone 3D na direção do impacto
  if (hitDir && hitDir.lengthSq() > 1e-6) _spFwd.copy(hitDir).normalize();
  else {
    _spFwd.set(ctx.rnd(-1, 1), ctx.rnd(-1, 1), ctx.rnd(-1, 1));
    if (_spFwd.lengthSq() < 1e-4) _spFwd.set(1, 0, 0);
    _spFwd.normalize();
  }
  _spSide.set(Math.abs(_spFwd.y) > 0.85 ? 1 : 0, Math.abs(_spFwd.y) > 0.85 ? 0 : 1, 0).cross(_spFwd).normalize();
  _spUp.crossVectors(_spFwd, _spSide).normalize();

  const grp = ++fragSeq;
  const graceUntil = ctx.state.time + PHYSICS_CFG.fractureGrace;
  _spOmegaW.copy(pp.omega).applyQuaternion(pp.quat);
  const minLen = ctx.state.R * ctx.view.ns + 0.15;
  const maxLen = LIMIT_OUT * Rs - 0.15;

  for (let k = 0; k < kids.length; k++) {
    const isSmall = kids[k] === 'small';
    const az = (k / kids.length) * TAU + ctx.rnd(-0.30, 0.30);
    const coneAng = isSmall ? ctx.rnd(0.45, 1.02) : ctx.rnd(0.32, 0.76);
    const cc = Math.cos(coneAng), sc = Math.sin(coneAng);
    _spPush.copy(_spFwd).multiplyScalar(cc)
      .addScaledVector(_spSide, sc * Math.cos(az))
      .addScaledVector(_spUp, sc * Math.sin(az))
      .normalize();

    const childScale = ctx.rnd(0.76, 1.16);
    const childR = AST_TIERS[kids[k]].r * childScale * ctx.view.obj * ctx.wscale();
    // Deslocamento radial mínimo para evitar sobreposição imediata entre fragmentos
    const sepDist = Math.max(rad0 * 0.78, rad0 * 0.45 + childR * 1.18);
    _spPos.copy(pp.pos).addScaledVector(_spPush, sepDist);
    const rawLen = _spPos.length();
    if (rawLen < 1e-4) _spNd.copy(_spPush);
    else _spNd.copy(_spPos).divideScalar(rawLen);
    const childLen = ctx.clamp(rawLen, minLen + childR, maxLen - childR);
    const childShell = childLen / Rs;

    // Transferência de momento linear + arremesso tangencial rotacional (ω × r) + separação calibrada
    _spOff.copy(_spPush).multiplyScalar(sepDist);
    _spTanRot.crossVectors(_spOmegaW, _spOff).multiplyScalar(PHYSICS_CFG.rotFlingScale);
    const rng = isSmall ? PHYSICS_CFG.sepSpeedSmall : PHYSICS_CFG.sepSpeedMed;
    const sepSp = ctx.rnd(rng[0], rng[1]);
    _spV.copy(pp.velWorld).add(_spTanRot).addScaledVector(_spPush, sepSp);

    const child = spawnAsteroid(false, {
      tier: kids[k],
      dir: _spNd,
      velT: pp.velT,
      scale: childScale,
      born: ctx.state.time - 0.55,
      shell: childShell,
      fragGroup: grp,
      fragGraceUntil: graceUntil,
      quaternion: pp.quat,
    });
    if (!child) continue;
    setAsteroidVel(child, _spV, spd, Rs);
    child.bound = false;
    child.dmgT = ctx.state.time;
    child.grow = 0.768;
    child.mesh.position.copy(_spNd).multiplyScalar(childLen);
    // Herda velocidade angular do corpo original + leve perturbação caótica da fratura
    const jit = isSmall ? 1.15 : 0.65;
    child.omega.copy(pp.omega);
    child.omega.x += ctx.rnd(-jit, jit);
    child.omega.y += ctx.rnd(-jit, jit);
    child.omega.z += ctx.rnd(-jit, jit);
    syncAsteroidSpin(child);

    const px = child.mesh.position.x, py = child.mesh.position.y, pz = child.mesh.position.z;
    const sparks = low ? 2 : 4;
    for (let q = 0; q < sparks; q++) {
      const coneSp = ctx.rnd(3.2, 7.8);
      const jitter = ctx.rnd(-0.55, 0.55);
      const vx = (_spPush.x + _spSide.x * jitter) * coneSp;
      const vy = (_spPush.y + _spSide.y * jitter) * coneSp;
      const vz = (_spPush.z + _spSide.z * jitter) * coneSp;
      const plasma = Math.random() < 0.55;
      emitParticle(px, py, pz, vx, vy, vz, ctx.rnd(0.14, 0.34), ctx.rnd(0.35, 0.9),
        plasma ? 0.78 : 0.72, plasma ? 0.94 : 0.80, plasma ? 1.0 : 0.88, 0.0, 0.25);
    }
  }
}
/* ---------- asteroides presos às cascas dos níveis ---------- */
const boundQuota = (i) => 6;                            // 8 na casca mais baixa até 16 na mais alta (108 no total)
function spawnBound(i, born, anywhere) {
  const k = LEVEL_SHELLS[i];
  // giro dividido pelo raio: a velocidade em linha é a mesma em qualquer nível (lá fora não disparam)
  const w = (Math.random() < 0.5 ? 1 : -1) * ctx.rnd(0.22, 0.46) / k;
  const q = Math.random(), tier = q < 0.22 ? 'big' : q < 0.55 ? 'med' : 'small';
  const rad = AST_TIERS[tier].r * ctx.view.obj * ctx.wscale();
  const dir = anywhere ? dirRandom(k, rad) : dirHidden(k, rad);   // antes da partida: qualquer ponto; na reposição: escondido
  return dir && spawnAsteroid(true, { dir, tier, shell: k, w, bound: true, born });
}
// ponto aleatório da casca k, sem cair em cima de outro nem no lugar onde a nave vai chegar
function dirRandom(k, rad) {
  const Rs = ctx.shellR(), chegada = ctx._d0.clone().multiplyScalar(Rs * START_SHELL);
  for (let n = 0; n < 24; n++) {
    const dir = randomUnitDir(), P = dir.clone().multiplyScalar(k * Rs);
    if (P.distanceTo(chegada) > 8 && asteroids.every((o) => o.mesh.position.distanceTo(P) > rad + o.radius + 0.3)) return dir;
  }
  return null;
}
// ponto da casca k escondido da nave pelo buraco negro: sorteado dentro do cone de sombra, do outro lado dele
const _hs = new T.Vector3(), _hu = new T.Vector3();
function dirHidden(k, rad) {
  const Rs = ctx.shellR(), S = _hs.copy(ctx.shipState.dir).multiplyScalar(ctx.shipState.alt * Rs), d = S.length();
  const half = Math.asin(ctx.clamp((ctx.R_FIXO * ctx.view.ns - rad) / d, 0, 0.99));      // tamanho fixo do buraco negro (na abertura ele ainda está crescendo)
  const axis = S.clone().negate().normalize();
  for (let n = 0; n < 24; n++) {
    const a = Math.acos(1 - Math.random() * (1 - Math.cos(half)));            // uniforme dentro do cone
    _hu.copy(axis).multiplyScalar(Math.cos(a)).addScaledVector(randomTangent(axis), Math.sin(a));
    const b = S.dot(_hu), t = -b + Math.sqrt(b * b - d * d + k * k * Rs * Rs); // onde a linha de visão cruza a casca
    const P = S.clone().addScaledVector(_hu, t);
    // não nasce em cima de outro (bateria na hora e já sairia da casca)
    if (asteroids.every((o) => o.mesh.position.distanceTo(P) > rad + o.radius + 0.3)) return P.normalize();
  }
  return null;                                                                 // sem vaga agora: tenta na próxima reposição
}
// colisão: solta da casca e dá um impulso para fora ou para dentro
function unbind(a, sign) {
  if (!a.bound) return;
  a.bound = false;
  a.vr = ctx.clamp(a.vr + (sign || (Math.random() < 0.5 ? -1 : 1)) * ctx.rnd(0.06, 0.12), -0.5, 0.5);
}
// repõe, um por vez, o que cada casca perdeu
let boundT = 0;
function refillShells(dt) {
  if (ctx.state.noAst || (boundT -= dt) > 0) return;
  boundT = 0.6;
  const n = LEVEL_SHELLS.map(() => 0);
  for (const a of asteroids) if (a.bound) n[LEVEL_SHELLS.indexOf(a.home)]++;
  let worst = -1, miss = 0;
  n.forEach((c, i) => { if (boundQuota(i) - c > miss) { miss = boundQuota(i) - c; worst = i; } });
  if (worst >= 0) spawnBound(worst);
}
// toda pedra destruída na partida vale ponto, mesmo sem tiro (sem combo)
function scoreRock(a) {
  if (ctx.state.mode === 'playing' && a) ctx.addScore((AST_TIERS[a.tier] || AST_TIERS.med).score);
}
function removeAsteroid(i, withBoom, hitDir) {
  const a = asteroids[i];
  const p = a.mesh.position;
  if (withBoom) {
    const low = ctx.qScale <= VFX_CFG.impact.qScaleLow;
    const isBig = a.tier === 'big';
    const hasDir = !!(hitDir && hitDir.lengthSq() > 1e-6);
    if (hasDir) {
      _impDir.copy(hitDir).normalize();
      _impSide.set(Math.abs(_impDir.y) > 0.85 ? 1 : 0, Math.abs(_impDir.y) > 0.85 ? 0 : 1, 0).cross(_impDir).normalize();
      _impOrtho.crossVectors(_impDir, _impSide).normalize();
    }
    // Flash instantâneo de vaporização térmica (0.08s–0.14s, núcleo branco-azulado → ciano)
    if (!bombing) {
      spawnThermalFlash(p, a.radius * (isBig ? 2.5 : 2.0), isBig ? 0.95 : 0.78);
    } else {
      spawnThermalFlash(p, a.radius * 1.6, 0.58);
    }
    // Rajada rápida de plasma e estilhaços finos (em cone oposto ao impacto quando houver direção)
    const baseCnt = bombing ? 5 : Math.round(14 + a.radius * 11);
    const cnt = low ? Math.max(4, Math.round(baseCnt * 0.55)) : baseCnt;
    for (let k = 0; k < cnt; k++) {
      let dx, dy, dz;
      const inCone = hasDir && k < cnt * 0.72;
      if (inCone) {
        const ang = ctx.rnd(0, TAU), cone = ctx.rnd(0.08, 0.68);
        const sc = Math.sin(cone), cc = Math.cos(cone);
        dx = _impDir.x * cc + (_impSide.x * Math.cos(ang) + _impOrtho.x * Math.sin(ang)) * sc;
        dy = _impDir.y * cc + (_impSide.y * Math.cos(ang) + _impOrtho.y * Math.sin(ang)) * sc;
        dz = _impDir.z * cc + (_impSide.z * Math.cos(ang) + _impOrtho.z * Math.sin(ang)) * sc;
      } else {
        const th = ctx.rnd(TAU), ph = Math.acos(ctx.rnd(-1, 1));
        dx = Math.sin(ph) * Math.cos(th); dy = Math.cos(ph); dz = Math.sin(ph) * Math.sin(th);
      }
      const sp = ctx.rnd(inCone ? 5.5 : 2.6, inCone ? 16.5 : 10.5) * (0.65 + a.radius * 0.35);
      const plasma = Math.random() < 0.6;
      // Estilhaços rápidos no vácuo (drag muito baixo) em branco-azulado/ciano ou mineral cinza-prata
      emitParticle(
        p.x, p.y, p.z,
        dx * sp, dy * sp, dz * sp,
        plasma ? ctx.rnd(0.14, 0.38) : ctx.rnd(0.32, 0.78),
        plasma ? ctx.rnd(0.65, 1.65) : ctx.rnd(0.38, 0.95),
        plasma ? ctx.rnd(0.68, 0.98) : 0.72,
        plasma ? ctx.rnd(0.90, 1.0) : 0.79,
        plasma ? 1.0 : 0.88,
        0.0,
        plasma ? 0.45 : 0.08
      );
    }
    ctx.state.flash = Math.max(ctx.state.flash, (isBig ? 0.14 : 0.08) + a.radius * 0.02);
    if (!bombing) {
      dustBurst(a);
      _remVel.copy(a.velT).multiplyScalar(a.w * ctx.astRate() * ctx.state.slow * a.shell * ctx.shellR());
      puff(p, ctx.astRadius(a) * 1.45, _remVel, hasDir ? _impDir : null);
      // Onda de choque fina após leve atraso do clarão em asteroides grandes
      if (isBig) {
        spawnShockwave(p, a.radius * 5.2, 0.48, VFX_CFG.impact.shockDelay, 0.66);
      }
    }
  }
  asteroids.splice(i, 1);
}
function clearAsteroids() {
  asteroids.length = 0;
  syncAsteroidInstances();
}

/* ---------- poeira: objeto solto na casca, sem dano, que só colide (InstancedMesh único) ---------- */
const dust = [];
const dustGeo = new T.IcosahedronGeometry(1, 0);
const dustMat = new T.MeshStandardMaterial({
  color: 0x8d8779, roughness: 1, metalness: 0, flatShading: true,
  emissive: 0x141009, emissiveIntensity: 0.4,
});
const dustInstMesh = new T.InstancedMesh(dustGeo, dustMat, DUST_MAX);
dustInstMesh.frustumCulled = false;
dustInstMesh.count = 0;
ctx.scene.add(dustInstMesh);
const _diffDirTmp = new T.Vector3();
function getDiffDustTarget() {
  const qT = ctx.clamp((ctx.qScale - 0.55) / 0.45, 0, 1);
  return Math.round(DIFF_SHELL_CFG.dustTargetLow + (DIFF_SHELL_CFG.dustTargetHigh - DIFF_SHELL_CFG.dustTargetLow) * qT);
}
function getDiffDustCount() {
  let n = 0;
  for (let i = 0; i < dust.length; i++) {
    if (dust[i].isDiffDust && !dust[i].dispersed) n++;
  }
  return n;
}
function spawnDiffShellDust(bornOffset) {
  const ds = ctx.state.diffShell !== undefined ? ctx.state.diffShell : DIFF_SHELL_CFG.startShell;
  const bandOff = ctx.rnd(-DIFF_SHELL_CFG.dustBandHalf, DIFF_SHELL_CFG.dustBandHalf);
  const shell = Math.max(ctx.horizonFrac() + 0.08, Math.min(LIMIT_OUT - 0.06, ds + bandOff));
  // Reaproveita partícula dispersa ou comum mais antiga caso o pool DUST_MAX esteja cheio
  if (dust.length >= DUST_MAX) {
    let recycle = -1;
    for (let i = 0; i < dust.length; i++) {
      if (dust[i].isDiffDust && dust[i].dispersed) { recycle = i; break; }
    }
    if (recycle < 0) {
      for (let i = 0; i < dust.length; i++) {
        if (!dust[i].isDiffDust) { recycle = i; break; }
      }
    }
    if (recycle < 0) return null;
    const Rs = ctx.shellR();
    const d = dust[recycle];
    const u = ctx.rnd(-1, 1), a = ctx.rnd(0, TAU), q = Math.sqrt(1 - u * u);
    d.dir.set(Math.cos(a) * q, u, Math.sin(a) * q);
    let vt = randomTangent(d.dir);
    d.velT.copy(vt);
    d.radius = ctx.rnd(0.042, 0.072) * ctx.view.obj * ctx.wscale();
    d.shell = shell;
    d.vr = 0;
    d.grow = bornOffset ? 1 : 0;
    d.born = ctx.state.time - (bornOffset || 0);
    d.w = (Math.random() < 0.5 ? 1 : -1) * ctx.rnd(0.28, 0.62);
    d.spin = ctx.rnd(-2.4, 2.4);
    d.isDiffDust = true;
    d.dispersed = false;
    d.bandOff = bandOff;
    d.diffCrossed = false;
    d.diffFx = 0;
    d.diffSide = 0;
    d.mesh.position.copy(d.dir).multiplyScalar(Rs * shell);
    return d;
  }
  const u = ctx.rnd(-1, 1), a = ctx.rnd(0, TAU), q = Math.sqrt(1 - u * u);
  _diffDirTmp.set(Math.cos(a) * q, u, Math.sin(a) * q);
  return spawnDust(_diffDirTmp, {
    shell,
    vr: 0,
    radius: ctx.rnd(0.042, 0.072),
    born: ctx.state.time - (bornOffset || 0),
    w: (Math.random() < 0.5 ? 1 : -1) * ctx.rnd(0.28, 0.62),
    isDiffDust: true,
    bandOff,
  });
}
function populateDiffShellDust() {
  const target = getDiffDustTarget();
  let cur = getDiffDustCount();
  while (cur < target && dust.length < DUST_MAX) {
    if (!spawnDiffShellDust(1.2)) break;
    cur++;
  }
}

function spawnDust(dirOpt, opts) {
  if (!ORBIT_SPAWN && !dirOpt) return null;
  if (dust.length >= DUST_MAX) return null;
  opts = opts || {};
  const Rs = ctx.shellR();
  const radius = (opts.radius !== undefined ? opts.radius : ctx.rnd(0.028, 0.05)) * ctx.view.obj * ctx.wscale();    // fina, mas visível (antes era 0,07-0,16)
  const dir = dirOpt ? dirOpt.clone().normalize() : randomDirAwayFromShip(0.55);
  const shell = opts.shell !== undefined ? opts.shell : 1;
  const mesh = new T.Object3D();
  mesh.position.copy(dir).multiplyScalar(Rs * shell);
  mesh.scale.setScalar(radius * 0.01);
  let velT = opts.velT ? opts.velT.clone() : randomTangent(dir);
  velT.addScaledVector(dir, -velT.dot(dir));
  if (velT.lengthSq() < 1e-6) velT = randomTangent(dir);
  velT.normalize();
  const isDiffDust = !!opts.isDiffDust;
  dust.push({
    mesh, dir, velT, radius, shell,
    vr: opts.vr !== undefined ? opts.vr : (isDiffDust ? 0 : (Math.random() < 0.5 ? -1 : 1) * ctx.rnd(0.09, 0.19)),
    grow: 0,
    born: opts.born !== undefined ? opts.born : ctx.state.time,
    w: opts.w !== undefined ? opts.w : (Math.random() < 0.5 ? 1 : -1) * ctx.rnd(0.10, 0.34),
    axis: new T.Vector3(ctx.rnd(-1, 1), ctx.rnd(-1, 1), ctx.rnd(-1, 1)).normalize(), spin: ctx.rnd(-2.2, 2.2),
    isDiffDust,
    dispersed: false,
    bandOff: opts.bandOff || 0,
    diffSide: 0,
    diffCrossed: false,
    diffFx: 0,
  });
  return dust[dust.length - 1];
}
// asteroide nascido das bordas: do buraco negro (sobe para fora) ou da casca-limite externa (desce para dentro)
function spawnRadialAsteroid(fromHole) {
  if (asteroids.length >= AST_MAX) return null;
  const dir = randomUnitDir();
  const shell = fromHole ? ctx.horizonFrac() + 0.03 : LIMIT_OUT - 0.03;
  const vr = (fromHole ? 1 : -1) * ctx.rnd(0.13, 0.22);
  return spawnAsteroid(true, { dir, shell, vr, born: ctx.state.time - 0.15 });
}
// o buraco negro engole (atHole) ou a casca-limite externa desfaz: some sem pontos e sem estilhaços grandes
function consumeAsteroid(i, atHole) {
  const a = asteroids[i];
  const p = a.mesh.position;
  if (atHole) ripple(p, a.tier === 'big' ? 1.3 : a.tier === 'med' ? 1.0 : 0.75);   // no buraco negro: só ondinhas
  else for (let k = 0; k < 10; k++) {
    const t = randomTangent(a.dir), sp = ctx.rnd(2, 6);
    emitParticle(p.x, p.y, p.z, t.x * sp, t.y * sp, t.z * sp, ctx.rnd(0.2, 0.5), ctx.rnd(0.6, 1.2), 0.8, 0.72, 0.95, 0.15, 1.0);
  }
  scoreRock(a);
  removeAsteroid(i, false);
}
// poeira solta quando um asteroide é destruído: quanto maior a pedra, mais pedrinhas e maiores
function dustBurst(a) {
  const q = a.tier === 'big' ? 6 : a.tier === 'med' ? 4 : 2;
  const rad = a.tier === 'big' ? ctx.rnd(0.050, 0.075) : a.tier === 'med' ? ctx.rnd(0.038, 0.060) : ctx.rnd(0.028, 0.048);
  const base = a.dir, Rs = ctx.shellR();
  const off = Math.min(0.55, (a.radius / Rs) * 1.6);
  for (let k = 0; k < q; k++) {
    if (dust.length >= DUST_MAX) break;
    const t = randomTangent(base);
    const ang = off * ctx.rnd(0.25, 1);
    const d = new T.Vector3().copy(base).multiplyScalar(Math.cos(ang)).addScaledVector(t, Math.sin(ang)).normalize();
    spawnDust(d, {
      radius: rad * ctx.rnd(0.8, 1.15),
      velT: randomTangent(d),
      born: ctx.state.time - 0.3,
      w: (a.w || 0.3) * ctx.rnd(0.55, 1.35),
    });
  }
}
function clearDust() {
  dust.length = 0;
  dustInstMesh.count = 0;
}
// as poeiras também batem umas nas outras: se empurram, espalham e trocam de direção (como os asteroides)
function collideDust(Rs) {
  for (let i = 0; i < dust.length; i++) {
    const a = dust[i];
    if ((a.grow || 0) < 0.4) continue;
    const ra = ctx.dustContactR(a);
    for (let j = i + 1; j < dust.length; j++) {
      const b = dust[j];
      if ((b.grow || 0) < 0.4) continue;
      const dot = ctx.clamp(a.dir.dot(b.dir), -1, 1);
      if (dot < 0.998) continue;
      const rb = ctx.dustContactR(b);
      const sum = ra + rb;
      const ang = Math.acos(dot) * Rs;
      const dz = (a.shell - b.shell) * Rs;
      if (ang * ang + dz * dz >= sum * sum) continue;
      _v1.set(0, 0, 0).addScaledVector(b.dir, 1).addScaledVector(a.dir, -dot);
      if (_v1.lengthSq() < 1e-9) continue;
      _v1.normalize();
      const push = ((sum - ang) / Rs) * 0.5;
      a.dir.addScaledVector(_v1, -push).normalize();
      b.dir.addScaledVector(_v1, push).normalize();
      const va = a.velT.dot(_v1), vb = b.velT.dot(_v1);
      if (va - vb > 0.001) {
        const dv = (va - vb) * 0.9;
        a.velT.addScaledVector(_v1, -dv);
        b.velT.addScaledVector(_v1, dv);
        a.velT.addScaledVector(a.dir, -a.velT.dot(a.dir)).normalize();
        b.velT.addScaledVector(b.dir, -b.velT.dot(b.dir)).normalize();
        a.w += 0.02; b.w -= 0.02;                      // giro lateral: espalha o bolo de poeira
        // Pressão forte dispersa partículas da casca expansiva (acionando reposição automática)
        if (dv > 0.25) {
          if (a.isDiffDust && !a.dispersed) { a.dispersed = true; a.vr += (Math.random() < 0.5 ? -1 : 1) * 0.26; }
          if (b.isDiffDust && !b.dispersed) { b.dispersed = true; b.vr += (Math.random() < 0.5 ? -1 : 1) * 0.26; }
        }
      }
    }
  }
}

let diffReplenishAcc = 0;
function updateDust(dt) {
  const Rs = ctx.shellR();
  const spd = ctx.astRate() * ctx.state.slow * 1.15;
  const ds = ctx.state.diffShell !== undefined ? ctx.state.diffShell : DIFF_SHELL_CFG.startShell;
  let activeDiffDust = 0;
  for (let i = dust.length - 1; i >= 0; i--) {
    const d = dust[i];
    if (d.isDiffDust && !d.dispersed) {
      const targetS = Math.max(ctx.horizonFrac() + 0.08, Math.min(LIMIT_OUT - 0.06, ds + (d.bandOff || 0)));
      d.shell += (targetS - d.shell) * Math.min(1, dt * 3.5);
      if (Math.abs(d.shell - ds) > DIFF_SHELL_CFG.dustDisperseDist) {
        d.dispersed = true;
      } else {
        activeDiffDust++;
      }
    }
    const diffFx = d.isDiffDust ? 0 : checkDiffCrossing(d, d.shell, dt);
    const dSpdMul = 1 + (DIFF_SHELL_CFG.speedBoost - 1) * diffFx;
    const dSzMul = 1 + (DIFF_SHELL_CFG.shrinkFactor - 1) * diffFx;
    if (d.vr) d.shell += d.vr * dSpdMul * dt;              // poeira nascida dos limites ou dispersa: viaja radialmente
    const th = d.w * spd * dSpdMul * dt * 1.7;
    const cs = Math.cos(th), sn = Math.sin(th);
    const nd = _v1.copy(d.dir).multiplyScalar(cs).addScaledVector(d.velT, sn);
    const nt = _pv.copy(d.dir).multiplyScalar(-sn).addScaledVector(d.velT, cs);
    d.dir.copy(nd).normalize();
    d.velT.copy(nt).addScaledVector(d.dir, -nt.dot(d.dir)).normalize();
    const grow = ctx.clamp((ctx.state.time - d.born) / 0.9, 0, 1);
    d.grow = grow;
    const dR = d.radius * grow * dSzMul * ctx.limitSizeF(d.shell, d.radius);
    const rWorld = d.shell * Rs;
    if (grow > 0.5 && (rWorld - dR <= ctx.state.R * ctx.view.ns || rWorld + dR >= LIMIT_OUT * Rs)) {
      // tocou o buraco negro ou a casca-limite externa: some (engolida / quebrada)
      if (rWorld - dR <= ctx.state.R * ctx.view.ns) ripple(d.mesh.position, 0.3);
      dust.splice(i, 1); continue;
    }
    for (let j = 0; j < asteroids.length; j++) {
      const a = asteroids[j];
      if (a.grow < 0.4) continue;
      const dot = ctx.clamp(a.dir.dot(d.dir), -1, 1);
      if (dot < 0.97) continue;
      const ang = Math.acos(dot) * Rs;
      const rr = ctx.astRadius(a) + ctx.dustContactR(d);
      if (Math.abs(a.shell - d.shell) * Rs > rr) continue;
      if (ang >= rr) continue;
      _v2.copy(d.dir).addScaledVector(a.dir, -dot);
      if (_v2.lengthSq() < 1e-9) break;
      _v2.normalize();
      d.dir.addScaledVector(_v2, (rr - ang) / Rs).normalize();
      // quica na pedra: reflete o rumo para longe dela e dá um giro lateral (muda de direção de verdade)
      const vn = d.velT.dot(_v2);
      d.velT.addScaledVector(_v2, -2 * Math.min(0, vn) + 0.18);
      d.velT.addScaledVector(d.dir, -d.velT.dot(d.dir)).normalize();
      d.w += ctx.rnd(-0.02, 0.02);
      if (d.isDiffDust && !d.dispersed) {
        d.dispersed = true;
        d.vr = (d.shell >= ds ? 1 : -1) * ctx.rnd(0.22, 0.42);
      }
      break;
    }
    d.mesh.position.copy(d.dir).multiplyScalar(Rs * d.shell);
    d.mesh.scale.setScalar(dR);
    d.mesh.rotateOnAxis(d.axis, d.spin * dt);
  }
  for (let i = 0; i < dust.length; i++) {
    const m = dust[i].mesh;
    m.updateMatrix();
    dustInstMesh.setMatrixAt(i, m.matrix);
  }
  dustInstMesh.count = dust.length;
  dustInstMesh.instanceMatrix.needsUpdate = true;
  collideDust(Rs);
  // Reposição automática de poeira orbital da casca de dificuldade expansiva (escalada por qScale)
  const diffTarget = getDiffDustTarget();
  if (activeDiffDust < diffTarget) {
    diffReplenishAcc += DIFF_SHELL_CFG.replenishRate * dt;
    while (diffReplenishAcc >= 1 && activeDiffDust < diffTarget) {
      diffReplenishAcc -= 1;
      if (!spawnDiffShellDust(0)) break;
      activeDiffDust++;
    }
  } else {
    diffReplenishAcc = 0;
  }
  if (dust.length < 70 && Math.random() < dt * 1.0) spawnDust();   // teto mais baixo: menos poeira parada na órbita
  // poeira nascendo da borda externa: da casca-limite, descendo para dentro
  if (ctx.state.mode === 'playing') {
    ctx.state.limDustT = (ctx.state.limDustT === undefined ? ctx.rnd(0.5, 1.0) : ctx.state.limDustT) - dt;
    if (ctx.state.limDustT <= 0) {
      ctx.state.limDustT = ctx.rnd(0.55, 1.10);
      spawnDust(randomUnitDir(), { shell: LIMIT_OUT - 0.015, vr: -ctx.rnd(0.09, 0.16), born: ctx.state.time - 0.2 });
    }
  }
}

// sem pedras falsas de cenário (a lista fica vazia)
const decor = [];
function updateDecor(dt) {
  const Rs = ctx.shellR();
  const sz = ctx.view.obj;
  const RwH = ctx.state.R * ctx.view.ns;                        // raio do horizonte: os de baixo acompanham o crescimento
  const innerBot = RwH * 1.18, innerTop = Rs * 0.93;
  for (let i = 0; i < decor.length; i++) {
    const d = decor[i];
    const th = d.w * ctx.slowF(d.mesh.position) * dt * 0.7 * (0.4 + ctx.state.speedMul * 0.6);
    const cs = Math.cos(th), sn = Math.sin(th);
    const nd = _v1.copy(d.dir).multiplyScalar(cs).addScaledVector(d.velT, sn);
    const nt = _pv.copy(d.dir).multiplyScalar(-sn).addScaledVector(d.velT, cs);
    d.dir.copy(nd); d.velT.copy(nt);
    const rNow = d.inner ? innerBot + (innerTop - innerBot) * d.k : Rs * d.k;
    d.mesh.position.copy(d.dir).multiplyScalar(rNow);
    d.mesh.scale.setScalar(d.radius * sz * ctx.wscale() * ctx.shellSizeF(rNow / Rs));
    d.mesh.rotateOnAxis(d.axis, d.spin * dt);
  }
}

/* ======================================================================
   PROJÉTEIS
   ====================================================================== */
/* tiro laser: raio de plasma de ponta acesa e cauda longa com estrias elétricas (como a referência) */
function makeLaserBoltTex() {
  const W = 512, H = 128;
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const x = c.getContext('2d');
  const img = x.createImageData(W, H);
  for (let py = 0; py < H; py++) {
    for (let px = 0; px < W; px++) {
      const u = px / (W - 1);
      const v = (py - H / 2) / (H / 2);
      const env = u < 0.065 ? Math.pow(u / 0.065, 0.7) : Math.pow(1 - (u - 0.065) / 0.935, 2.8);
      const halfW = Math.max(0.012, 0.24 * Math.pow(env, 0.95));
      const d = Math.abs(v) / halfW;
      const streak = 0.55 + 0.45 * Math.sin(u * 46 + Math.sin(u * 17 + v * 3.0) * 2.6 + v * 4.0);
      const wisp = Math.pow(0.5 + 0.5 * Math.sin(u * 21 + Math.sin(u * 8 + v * 5.0) * 3.2 + v * 9.0), 3.0);
      const core = Math.exp(-d * d * 5.2);
      const halo = Math.exp(-d * d * 1.6);
      let I = core * (0.80 + 0.20 * streak) * env + halo * (0.26 + 0.20 * wisp) * (0.55 + 0.45 * streak) * env;
      I = Math.min(1, I);
      const val = 255 * Math.pow(I, 1.1);
      const o = (py * W + px) * 4;
      img.data[o] = val; img.data[o + 1] = val; img.data[o + 2] = val; img.data[o + 3] = 255;
    }
  }
  x.putImageData(img, 0, 0);
  const t = new T.CanvasTexture(c); t.needsUpdate = true;
  return t;
}
const laserTex = makeLaserBoltTex();
// dois planos cruzados ao longo do eixo do voo (z): o raio aparece de qualquer ângulo
const bulletGeo = (() => {
  const w = 0.085, zF = 0.36, zB = -0.52;
  const p = [], uv = [];
  const quad = (ax, ay) => {
    const A = [-ax, -ay, zF], B = [ax, ay, zF], C = [ax, ay, zB], D = [-ax, -ay, zB];
    p.push(...A, ...B, ...C, ...A, ...C, ...D);
    uv.push(0, 0, 0, 1, 1, 1, 0, 0, 1, 1, 1, 0);
  };
  quad(w, 0);   // face no plano XZ
  quad(0, w);   // face no plano YZ
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.BufferAttribute(new Float32Array(p), 3));
  g.setAttribute('uv', new T.BufferAttribute(new Float32Array(uv), 2));
  g.computeBoundingSphere();
  return g;
})();
const bulletMat = new T.MeshBasicMaterial({ map: laserTex, color: 0xa8f0ff, transparent: true, blending: T.AdditiveBlending, depthWrite: false, side: T.DoubleSide });
// brilho de cabeça (sprite sempre de frente): o raio continua visível quando voa no eixo da câmera
function boltGlow(m, color) {
  const sp = new T.Sprite(new T.SpriteMaterial({ map: ctx.glowTex, color: color, transparent: true, opacity: 0.5, blending: T.AdditiveBlending, depthWrite: false }));
  sp.position.set(0, 0, 0.20);
  sp.scale.setScalar(0.30);
  m.add(sp);
  return sp;
}
const bullets = [];
for (let i = 0; i < BULLET_MAX; i++) {
  const m = new T.Mesh(bulletGeo, bulletMat);
  m.visible = false;
  boltGlow(m, 0xa8f0ff);
  ctx.scene.add(m);
  bullets.push({ mesh: m, pos: new T.Vector3(), vel: new T.Vector3(), range: 0, dir: new T.Vector3(1, 0, 0), velT: new T.Vector3(0, 0, 1), life: 0, alive: false });
}
let bulletCursor = 0;

// tiros da nave inimiga (chefe do nível 5) e projéteis remotos Arena PvP (vermelho/laranja para P2/chefe, azul/ciano para P1)
const bossBulletMat = new T.MeshBasicMaterial({ map: laserTex, color: 0xff5a48, transparent: true, blending: T.AdditiveBlending, depthWrite: false, side: T.DoubleSide });
const bossSeekerMat = new T.MeshBasicMaterial({ map: laserTex, color: 0xffb347, transparent: true, blending: T.AdditiveBlending, depthWrite: false, side: T.DoubleSide });   // tiro teleguiado: laranja
const remoteBlueBulletMat = new T.MeshBasicMaterial({ map: laserTex, color: 0x66e8ff, transparent: true, blending: T.AdditiveBlending, depthWrite: false, side: T.DoubleSide });
const remoteBlueSeekerMat = new T.MeshBasicMaterial({ map: laserTex, color: 0x38d8ff, transparent: true, blending: T.AdditiveBlending, depthWrite: false, side: T.DoubleSide });
const bossBullets = [];
for (let i = 0; i < BOSS_BULLET_MAX; i++) {
  const m = new T.Mesh(bulletGeo, bossBulletMat);
  m.visible = false;
  boltGlow(m, 0xff5a48);
  ctx.scene.add(m);
  bossBullets.push({ mesh: m, pos: new T.Vector3(), vel: new T.Vector3(), range: 0, dir: new T.Vector3(1, 0, 0), velT: new T.Vector3(0, 0, 1), life: 0, alive: false,
    homing: false, isRemote: false, team: 'red', speed: 0.25, turn: 0, dmg: 14 });
}
let bossBulletCursor = 0;
const boltW = () => ctx.SPD_MAX * ctx.speedF(ctx.state.R) * BOLT_RATIO;   // velocidade do tiro sobre a casca (rad/s) — a mesma para os dois canhões, acompanhando a órbita
const missileSpeed = () => ctx.SPD_MAX * ctx.speedF(ctx.state.R) * MISSILE_RATIO * ctx.shellR();   // u/s
const missiles = [];
let missileCursor = 0;
(function buildMissiles() {
  // modelo conforme a prancha de conceito: casco em cunha grafite, faixas de luz ciano,
  // nariz afilado facetado, quatro aletas em X com bordos acesos e propulsor de anéis ciano
  const mHull = new T.MeshStandardMaterial({ color: 0x333d48, metalness: 0.55, roughness: 0.45, emissive: 0x0a1218, emissiveIntensity: 0.5, flatShading: true, side: T.DoubleSide });
  const mDark = new T.MeshStandardMaterial({ color: 0x1a2129, metalness: 0.5, roughness: 0.55, flatShading: true, side: T.DoubleSide });
  const mGlow = new T.MeshStandardMaterial({ color: 0x0a343e, emissive: 0x27c4e8, emissiveIntensity: 1.7, roughness: 0.35, metalness: 0.1, side: T.DoubleSide });
  const mFace = new T.MeshBasicMaterial({ color: 0xb6f8ff });
  localMissileMats = { mGlow, mFace };
  const mHullGeo = shipLoftGeo([
    { z: 0.60, ring: [[0, 0.006], [0.007, 0.004], [0.013, 0.0], [0, -0.006]] },
    { z: 0.46, ring: [[0, 0.024], [0.040, 0.018], [0.068, 0.0], [0, -0.024]] },
    { z: 0.26, ring: [[0, 0.049], [0.088, 0.036], [0.146, 0.002], [0, -0.044]] },
    { z: 0.02, ring: [[0, 0.074], [0.137, 0.053], [0.214, 0.006], [0, -0.062]] },
    { z: -0.26, ring: [[0, 0.078], [0.140, 0.055], [0.212, 0.006], [0, -0.060]] },
    { z: -0.50, ring: [[0, 0.058], [0.104, 0.040], [0.158, 0.004], [0, -0.046]] },
    { z: -0.60, ring: [[0, 0.050], [0.086, 0.033], [0.130, 0.002], [0, -0.040]] },
  ]);
  const finGeo = shipPlateGeo([[0.10, -0.10], [0.16, -0.12], [0.42, -0.45], [0.425, -0.57], [0.20, -0.43], [0.10, -0.30]], 0.020, 0.006);
  const finEdgeGeo = shipPlateGeo([[0.115, -0.105], [0.42, -0.445], [0.437, -0.485], [0.132, -0.145]], 0.008, 0);
  function missileModel() {
    const g = new T.Group();
    g.add(new T.Mesh(mHullGeo, mHull));
    // detalhe dorsal
    const spine = new T.Mesh(new T.BoxGeometry(0.075, 0.050, 0.30), mDark);
    spine.position.set(0, 0.082, -0.06);
    g.add(spine);
    // faixas de luz ciano: dorso, chevron do nariz e laterais
    const topStrip = new T.Mesh(new T.BoxGeometry(0.014, 0.008, 0.30), mGlow);
    topStrip.position.set(0, 0.104, -0.06);
    g.add(topStrip);
    const noseChev = new T.Mesh(new T.BoxGeometry(0.010, 0.008, 0.19), mGlow);
    noseChev.position.set(0, 0.048, 0.26);
    noseChev.rotation.x = 0.34;
    g.add(noseChev);
    [-1, 1].forEach((sx) => {
      const strip = new T.Mesh(new T.BoxGeometry(0.010, 0.012, 0.46), mGlow);
      strip.position.set(sx * 0.198, 0.018, -0.08);
      strip.rotation.z = sx * 0.16;
      g.add(strip);
    });
    // quatro aletas em X, com o bordo de ataque aceso
    [45, 135, 225, 315].forEach((deg) => {
      const fin = new T.Group();
      fin.rotation.z = deg * Math.PI / 180;
      fin.add(new T.Mesh(finGeo, mDark));
      fin.add(new T.Mesh(finEdgeGeo, mGlow));
      g.add(fin);
    });
    // propulsor: bocal escuro com anéis ciano e núcleo aceso
    const nozzle = new T.Mesh(new T.CylinderGeometry(0.115, 0.14, 0.09, 12), mDark);
    nozzle.rotation.x = Math.PI / 2;
    nozzle.position.set(0, 0, -0.60);
    g.add(nozzle);
    const ring1 = new T.Mesh(new T.TorusGeometry(0.100, 0.007, 4, 18), mGlow);
    ring1.position.set(0, 0, -0.648);
    g.add(ring1);
    const ring2 = new T.Mesh(new T.TorusGeometry(0.058, 0.006, 4, 14), mGlow);
    ring2.position.set(0, 0, -0.650);
    g.add(ring2);
    const core = new T.Mesh(new T.CircleGeometry(0.038, 12), mFace);
    core.rotation.y = Math.PI;
    core.position.set(0, 0, -0.652);
    g.add(core);
    const gm = new T.SpriteMaterial({ map: ctx.glowTex, color: 0x8fefff, transparent: true, opacity: 0.9, blending: T.AdditiveBlending, depthWrite: false });
    const gs = new T.Sprite(gm);
    gs.position.set(0, 0, -0.72);
    gs.scale.setScalar(0.85);
    g.add(gs);
    return g;
  }
  for (let i = 0; i < MISSILE_MAX; i++) {
    const g = missileModel();
    g.visible = false;
    ctx.scene.add(g);
    missiles.push({ obj: g, vel: new T.Vector3(0, 0, 1), target: null, life: 0, alive: false });
  }
})();


/* ---------- marcações de área de contato dos objetos (botão no modo INFO) ---------- */
const hitShells = [];
const hitShellGeo = new T.SphereGeometry(1, 14, 9);
const HIT_MAT = {
  ast: new T.MeshBasicMaterial({ color: 0x74ffb2, wireframe: true, transparent: true, opacity: 0.55, depthWrite: false }),
  dust: new T.MeshBasicMaterial({ color: 0xd7cf96, wireframe: true, transparent: true, opacity: 0.45, depthWrite: false }),
  ship: new T.MeshBasicMaterial({ color: 0x66d9ff, wireframe: true, transparent: true, opacity: 0.8, depthWrite: false }),
  boss: new T.MeshBasicMaterial({ color: 0xff7e5c, wireframe: true, transparent: true, opacity: 0.75, depthWrite: false }),
  shot: new T.MeshBasicMaterial({ color: 0xffd166, wireframe: true, transparent: true, opacity: 0.6, depthWrite: false }),
};
let hitShellN = 0;
function hitShellPut(pos, r, mat) {
  if (!(r > 1e-4)) return;
  let m = hitShells[hitShellN];
  if (!m) {
    m = new T.Mesh(hitShellGeo, mat);
    m.frustumCulled = false;
    m.renderOrder = 6;
    ctx.scene.add(m);
    hitShells[hitShellN] = m;
  }
  m.material = mat;
  m.position.copy(pos);
  m.scale.setScalar(r);
  m.visible = true;
  hitShellN++;
}
// desenha uma casca em volta de cada objeto com a área de contato que as colisões usam
function updateHitShells() {
  hitShellN = 0;
  for (let i = 0; i < asteroids.length; i++) { const a = asteroids[i]; if (a.grow > 0.05) hitShellPut(a.mesh.position, ctx.astRadius(a), HIT_MAT.ast); }
  for (let i = 0; i < dust.length; i++) { const d = dust[i]; hitShellPut(d.mesh.position, ctx.dustContactR(d), HIT_MAT.dust); }
  if (ship.visible) hitShellPut(ship.position, ctx.shipHalf(), HIT_MAT.ship);
  if (ctx.bossState.active && bossShip.visible) hitShellPut(bossShip.position, ctx.bossState.radius, HIT_MAT.boss);
  for (let i = 0; i < BULLET_MAX; i++) { const b = bullets[i]; if (b.alive) hitShellPut(b.mesh.position, BULLET_HIT * ctx.wscale(), HIT_MAT.shot); }
  for (let i = 0; i < BOSS_BULLET_MAX; i++) { const bb = bossBullets[i]; if (bb.alive) hitShellPut(bb.mesh.position, (bb.homing ? 0.55 * ctx.sk() + 0.16 * ctx.wscale() : 0.40 * ctx.sk() + 0.10 * ctx.wscale()), HIT_MAT.shot); }
  for (let k = hitShellN; k < hitShells.length; k++) hitShells[k].visible = false;
}
function toggleHitShells() {
  ctx.state.showHits = !ctx.state.showHits;
  if (ctx.state.showHits) applyShellVisibility();
  else for (let k = 0; k < hitShells.length; k++) hitShells[k].visible = false;
  ctx.refreshDevToggles();
  ctx.toast('ÁREAS DE CONTATO', ctx.state.showHits ? 'CASCAS DE COLISÃO VISÍVEIS' : 'MARCAÇÕES OCULTAS');
}
// mostra/oculta TODAS as cascas: a casca da nave (do jogo) e a casca-limite externa
function applyShellVisibility() {
  const v = !ctx.state.hideShells;
  shellMesh.visible = v; shellWire.visible = v;
  limitMesh.visible = v; limitWire.visible = v;
  holeShellWire.visible = v;
  for (let i = 0; i < astShellWires.length; i++) astShellWires[i].visible = v;
}

function clearBoss() {
  ctx.bossState.active = false;
  ctx.bossState.spawned = false;
  ctx.bossState.hp = 0;
  ctx.bossState.grow = 0;
  ctx.bossState.flash = 0;
  ctx.bossState.bumpCD = 0;
  ctx.bossState.invuln = 0;
  ctx.resetBossAI();
  bossShip.visible = false;
  for (let i = 0; i < BOSS_BULLET_MAX; i++) {
    bossBullets[i].alive = false;
    bossBullets[i].mesh.visible = false;
  }
  if (ctx.ui.bossHud) ctx.ui.bossHud.classList.add('hidden');
  if (typeof ctx.refreshDevToggles === 'function') ctx.refreshDevToggles();
}

function spawnBoss() {
  if (ctx.bossState.spawned) return;
  ctx.bossState.spawned = true;
  ctx.bossState.active = true;
  ctx.bossState.hp = BOSS_HP_MAX;
  ctx.bossState.maxHp = BOSS_HP_MAX;
  ctx.bossState.grow = 1;
  ctx.bossState.born = ctx.state.time;
  ctx.bossState.flash = 0;
  ctx.bossState.bumpCD = 0;
  ctx.bossState.invuln = BOSS_SPAWN_INVULN;
  ctx.bossState.bank = 0;
  ctx.resetBossAI();
  // nasce do outro lado, atrás do buraco negro (escondida atrás dele), já encarando a nave
  ctx.bossState.dir.copy(dirBehindHole(0.32)).normalize();
  const toPlayer = ctx._v3b.copy(ctx.shipState.dir).addScaledVector(ctx.bossState.dir, -ctx.shipState.dir.dot(ctx.bossState.dir));
  if (toPlayer.lengthSq() < 1e-6) toPlayer.copy(randomTangent(ctx.bossState.dir));
  else toPlayer.normalize();
  ctx.bossState.head.copy(toPlayer);
  ctx.bossState.face.copy(toPlayer);
  const Rs = ctx.shellR();
  bossShip.position.copy(ctx.bossState.dir).multiplyScalar(Rs);
  _v1.copy(ctx.bossState.dir);
  _v2.crossVectors(_v1, ctx.bossState.face).normalize();
  ctx._v3a.copy(ctx.bossState.face);
  ctx._mat.makeBasis(_v2, _v1, ctx._v3a);
  bossShip.quaternion.setFromRotationMatrix(ctx._mat);
  bossShip.visible = true;
  if (ctx.ui.bossHud) {
    ctx.ui.bossHud.classList.remove('hidden');
    ctx.ui.bossBar.style.width = '100%';
    ctx.ui.bossVal.textContent = '100%';
  }
  if (typeof ctx.refreshDevToggles === 'function') ctx.refreshDevToggles();
}

function hitBoss(dmg, hx, hy, hz) {
  if (!ctx.bossState.active || ctx.state.god) return;
  ctx.bossState.hp = Math.max(0, ctx.bossState.hp - dmg);
  ctx.bossState.flash = 1;
  ctx.bossState.hurtT = 1;
  ctx.state.combo = Math.min(20, ctx.state.combo + 1);
  ctx.state.comboT = 3.2;
  for (let k = 0; k < 10; k++) {
    emitParticle(hx, hy, hz, ctx.rnd(-6, 6), ctx.rnd(-4, 7), ctx.rnd(-6, 6), ctx.rnd(0.18, 0.48), ctx.rnd(0.7, 1.5), 1.0, ctx.rnd(0.25, 0.55), 0.25, 0.1, 1.8);
  }
  if (ctx.bossState.hp <= 0) {
    ctx.bossState.active = false;
    ctx.bossState.grow = 0;
    bossShip.visible = false;
    for (let i = 0; i < BOSS_BULLET_MAX; i++) {
      bossBullets[i].alive = false;
      bossBullets[i].mesh.visible = false;
    }
    if (ctx.ui.bossHud) ctx.ui.bossHud.classList.add('hidden');
    if (typeof ctx.refreshDevToggles === 'function') ctx.refreshDevToggles();
    const p = bossShip.position;
    const low = ctx.qScale <= VFX_CFG.impact.qScaleLow;
    spawnThermalFlash(p, 5.2 * ctx.wscale(), 1.0);
    spawnShockwave(p, 16.0 * ctx.wscale(), 0.72, VFX_CFG.impact.shockDelay, 0.92);
    const bossCnt = low ? 52 : 95;
    for (let k = 0; k < bossCnt; k++) {
      const th = ctx.rnd(TAU), ph = Math.acos(ctx.rnd(-1, 1)), sp = ctx.rnd(4, 22);
      const dx = Math.sin(ph) * Math.cos(th), dy = Math.cos(ph), dz = Math.sin(ph) * Math.sin(th);
      const plasma = Math.random() < 0.72;
      emitParticle(p.x, p.y, p.z, dx * sp, dy * sp, dz * sp,
        plasma ? ctx.rnd(0.22, 0.65) : ctx.rnd(0.55, 1.35),
        plasma ? ctx.rnd(0.9, 2.4) : ctx.rnd(0.6, 1.5),
        plasma ? ctx.rnd(0.75, 1.0) : 0.76,
        plasma ? ctx.rnd(0.90, 1.0) : 0.84,
        plasma ? 1.0 : 0.92,
        0.0,
        plasma ? 0.55 : 0.08);
    }
    puff(p, 3.2 * ctx.wscale(), null, null);
    ctx.state.flash = 0.75;
    ctx.addShake(1.25, bossShip.position);
    ctx.triggerHitstop(VFX_CFG.hitstop.bossKill);
    ctx.state.kills++;
    ctx.addScore(25000);
    Sound.seismic(fillSpatialOpt(bossShip.position, 5.0, 16, { isBoss: true, preset: 'bossKill', intensity: 1.25 }));
    if (ctx.haptic) ctx.haptic('bossKill');
    ctx.startVictoryDive();
  } else {
    Sound.pickup(fillSpatialOpt(bossShip.position, 1.5, 10, { isEnemy: true }));
  }
}

function fireBossBullet(homing) {
  if (!ctx.bossState.active) return;
  const b = bossBullets[bossBulletCursor];
  bossBulletCursor = (bossBulletCursor + 1) % BOSS_BULLET_MAX;
  if (b.alive) { b.alive = false; b.mesh.visible = false; }
  const Rs = ctx.shellR();
  const own = Math.abs(ctx.bossState.vel || 0) * Rs;
  const szf0 = ctx.speedF(ctx.state.R);
  const spd = (homing ? ctx.SPD_MAX * szf0 * BOSS_SEEKER_RATIO : boltW()) * Rs + own;
  // mira em 3D, prevendo onde o jogador estará, com um pouco de erro
  const tFly = Math.min(1.5, bossShip.position.distanceTo(ship.position) / spd);
  const fwd = _pv.copy(ship.position).addScaledVector(ctx.shipState.velocity, tFly).sub(bossShip.position).normalize();
  _v2.randomDirection().addScaledVector(fwd, -_v2.dot(fwd)).normalize();
  const sa = homing ? ctx.rnd(0.20, 0.40) : ctx.rnd(0, 0.04);
  fwd.multiplyScalar(Math.cos(sa)).addScaledVector(_v2, Math.sin(sa)).normalize();
  b.homing = !!homing;
  b.isRemote = false;
  b.team = 'red';
  b.pos.copy(bossShip.position).addScaledVector(fwd, (homing ? 0.2 : 1.1) * ctx.sk());
  b.vel.copy(fwd).multiplyScalar(spd);
  b.range = (homing ? BOSS_SEEKER_REACH : BULLET_REACH) * Rs;
  b.mesh.position.copy(b.pos); b.mesh.quaternion.setFromUnitVectors(_v1.set(0, 0, 1), fwd);
  const szf = ctx.speedF(ctx.state.R);        // acompanha a velocidade orbital real do buraco negro
  b.turn = homing ? ctx.SPD_MAX * szf * BOSS_SEEKER_TURN_RATIO : 0;
  b.dmg = homing ? BOSS_SEEKER_DMG : BOSS_BULLET_DMG;
  b.mesh.material = homing ? bossSeekerMat : bossBulletMat;
  if (b.mesh.children[0]) b.mesh.children[0].material.color.setHex(homing ? 0xffb347 : 0xff5a48);
  b.mesh.scale.setScalar((homing ? 1.55 : 1) * ctx.wscale());
  b.alive = true; b.mesh.visible = true;
  _v1.copy(b.pos);
  if (homing) {
    emitParticle(_v1.x, _v1.y, _v1.z, fwd.x * ctx.rnd(4, 8), fwd.y * ctx.rnd(4, 8), fwd.z * ctx.rnd(4, 8), ctx.rnd(0.16, 0.3), ctx.rnd(1.0, 1.8), 1.0, 0.62, 0.22, 0, 1.6);
    Sound.missile(fillSpatialOpt(_v1, 1.0, 10, { isEnemy: true }));
  } else {
    emitParticle(_v1.x, _v1.y, _v1.z, fwd.x * ctx.rnd(3, 7), fwd.y * ctx.rnd(3, 7), fwd.z * ctx.rnd(3, 7), ctx.rnd(0.1, 0.22), ctx.rnd(0.8, 1.6), 1.0, 0.25, 0.25, 0, 2);
    Sound.shoot(true, fillSpatialOpt(_v1, 1.0, 10, { isEnemy: true }));
  }
}

// tiro teleguiado do chefe (recurso limitado): persegue a nave com curva limitada e combustível curto
function fireBossSeeker() {
  if (!ctx.bossState.active) return;
  fireBossBullet(true);
}

function updateBoss(dt) {
  const B = ctx.bossState;
  if (!B.active) return;
  B.invuln = Math.max(0, B.invuln - dt);
  const Rs = ctx.shellR();
  const sizeF = ctx.speedF(ctx.state.R);
  B.radius = 1.05 * ctx.sk() * ctx.objSizeF(bossShip.position);                              // o tamanho do chefe acompanha o buraco negro

  // relógios da IA
  B.modeT += dt;
  B.dashCD = Math.max(0, B.dashCD - dt);
  B.evadeCD = Math.max(0, B.evadeCD - dt);
  B.repairCD = Math.max(0, B.repairCD - dt);
  B.seekerCD = Math.max(0, B.seekerCD - dt);
  B.attackCD = Math.max(0, B.attackCD - dt);
  B.hurtT = Math.max(0, B.hurtT - dt);
  B.sideT -= dt;

  // ---------- o que a IA enxerga do campo de batalha ----------
  const dotPS = ctx.clamp(B.dir.dot(ctx.shipState.dir), -1, 1);
  const angPS = Math.acos(dotPS);
  // tangente no chefe apontando para a nave do jogador
  const toP = ctx._bA.copy(ctx.shipState.dir).addScaledVector(B.dir, -dotPS);
  if (toP.lengthSq() > 1e-6) toP.normalize(); else toP.copy(B.head);
  // perpendicular a toP no plano tangente: é por aí que ele orbita você
  const perp = ctx._bB.crossVectors(B.dir, toP);
  if (perp.lengthSq() < 1e-8) perp.copy(B.head); else perp.normalize();
  // mira de avanço: onde você vai estar quando o tiro chegar (o tiro voa a 2,2× a sua velocidade máxima)
  const tFly = angPS / Math.max(0.05, boltW());
  const aLead = ctx.clamp(ctx.shipState.vel * tFly, -0.8, 0.8);
  ctx._bH.copy(ctx.shipState.dir).multiplyScalar(Math.cos(aLead)).addScaledVector(ctx.shipState.head, Math.sin(aLead));
  const toAim = ctx._bI.copy(ctx._bH).addScaledVector(B.dir, -ctx._bH.dot(B.dir));
  if (toAim.lengthSq() > 1e-6) toAim.normalize(); else toAim.copy(toP);

  // o jogador está com o nariz apontado para o chefe e atirando?
  let aimErr = Math.PI, firing = false, aimedAt = false;
  if (ctx.state.mode === 'playing') {
    ctx._bC.copy(B.dir).addScaledVector(ctx.shipState.dir, -dotPS);
    if (ctx._bC.lengthSq() > 1e-6) { ctx._bC.normalize(); aimErr = Math.acos(ctx.clamp(ctx._bC.dot(ctx.shipState.face), -1, 1)); }
    firing = !!(ctx.input.fire || ctx.input.burst || ctx.input.pointerFire || ctx.pad.fire);
    aimedAt = firing && angPS < 1.95 && aimErr < 0.16;
  }

  // ---------- asteroides: antecipa o que vai cruzar o rumo (agora tudo voa rápido: passo curto de previsão) ----------
  const avoid = ctx._bD.set(0, 0, 0);
  let astDanger = 0;
  const astSpd = ctx.astRate() * ctx.state.slow;
  for (let i = 0; i < asteroids.length; i++) {
    const a = asteroids[i];
    if (a.grow < 0.35) continue;
    const om = a.w * astSpd;
    const dz = (a.shell - 1) * Rs;
    const danger = ctx.astRadius(a) * 0.92 + 0.6 * ctx.sk() + 0.95 * ctx.wscale();   // com folga: começa a desviar antes
    for (let k = 1; k <= 12; k++) {
      const t = k * 0.10;
      const x = om * t, cx = Math.cos(x), sx = Math.sin(x);
      ctx._bE.copy(a.dir).multiplyScalar(cx).addScaledVector(a.velT, sx);
      // onde o chefe estará se seguir o rumo atual
      const bv = B.vel * t, cb = Math.cos(bv), sb = Math.sin(bv);
      ctx._bF.copy(B.dir).multiplyScalar(cb).addScaledVector(B.head, sb).normalize();
      const dot = ctx.clamp(ctx._bE.dot(ctx._bF), -1, 1);
      const arc = Math.acos(dot) * Rs;
      const d3 = Math.sqrt(arc * arc + dz * dz);
      if (d3 < danger) {
        const urg = (1 - d3 / danger) / t;
        // direção, no plano tangente de agora, que afasta do asteroide
        ctx._bE.addScaledVector(B.dir, -ctx._bE.dot(B.dir));
        if (ctx._bE.lengthSq() > 1e-8) { ctx._bE.normalize(); avoid.addScaledVector(ctx._bE, -urg); }
        astDanger = Math.max(astDanger, urg);
      }
    }
  }

  // ---------- decide o que fazer (máquina de estados própria) ----------
  const hullFrac = B.hp / Math.max(1, B.maxHp);
  const desire = ctx._bG;
  let speedFrac = 0.55;
  let nitroWant = false;
  let allowFire = false;     // o canhão só atira quando o nariz está de fato apontado

  if (B.mode === 'retreat') {
    // FUGA / reparo: casco baixo — escapa pelo flanco, nitro se o jogador cola, e vai se consertando
    desire.copy(toP).multiplyScalar(-1).addScaledVector(perp, B.strafeSide * 0.6).normalize();
    speedFrac = 1.0;
    nitroWant = B.nitro > 0.2 && !B.nitroLock && (angPS < 0.45 || B.hurtT > 0.5);
    if (B.hp < BOSS_REPAIR_TO) {
      B.hp = Math.min(BOSS_REPAIR_TO, B.hp + BOSS_REPAIR_RATE * dt);
      if (Math.random() < dt * 9) {
        const p = bossShip.position;
        emitParticle(p.x + ctx.rnd(-0.6, 0.6), p.y + ctx.rnd(-0.4, 0.6), p.z + ctx.rnd(-0.6, 0.6), ctx.rnd(-1, 1), ctx.rnd(0.4, 1.5), ctx.rnd(-1, 1),
          ctx.rnd(0.3, 0.6), ctx.rnd(0.5, 1.1), 0.45, 0.95, 1.0, 0, 1.2);
      }
    }
    if (B.hp >= BOSS_REPAIR_TO || B.modeT > 20) {
      B.mode = 'orbit'; B.modeT = 0; B.sideT = ctx.rnd(4, 8);
      B.orbitR = ctx.rnd(1.55, 1.9); B.attackCD = ctx.rnd(1.5, 3);
    }
  } else if (B.mode === 'dash') {
    // INVESTIDA COM NITRO: corre reto para cima de você com o nitro, atira quando a linha confere e rompe o contato
    desire.copy(toAim);
    speedFrac = 1.0;
    nitroWant = true;
    allowFire = true;
    B.dashT += dt;
    if (angPS < 0.15 || B.dashT > 3.2) {
      B.mode = 'evade'; B.modeT = 0; B.evadeT = 0.9; B.evadeCD = 6;
      B.evadeVec.copy(perp).multiplyScalar(B.strafeSide);
      B.dashCD = ctx.rnd(BOSS_DASH_CD_MIN, BOSS_DASH_CD_MAX);
    }
  } else if (B.mode === 'evade') {
    // ESQUIVA: sai de lado da linha de tiro (um piparote de nitro no começo)
    desire.copy(B.evadeVec);
    if (angPS > 1.9) desire.addScaledVector(toP, 0.5);
    else if (angPS < 0.28) desire.addScaledVector(toP, -0.4);
    if (desire.lengthSq() > 1e-8) desire.normalize();
    speedFrac = 0.85;
    nitroWant = B.nitro > 0.12 && !B.nitroLock && B.modeT < 0.5;
    if (B.modeT > B.evadeT) { B.mode = 'orbit'; B.modeT = 0; }
  } else if (B.mode === 'attack') {
    // PASSADA DE ATAQUE: vira o nariz para você (com a mira de avanço), voa em cima e atira em rajada enquanto a linha confere
    desire.copy(toAim);
    speedFrac = 1.0;
    allowFire = true;
    if (angPS < BOSS_MIN_FIRE_RANGE || B.modeT > 4.5) {
      B.mode = 'evade'; B.modeT = 0; B.evadeT = ctx.rnd(0.7, 0.95); B.evadeCD = ctx.rnd(3, 5);
      B.evadeVec.copy(perp).multiplyScalar(B.strafeSide);
      B.attackCD = ctx.rnd(4.5, 8);
    }
  } else {
    // CAÇA (longe) e ÓRBITA (perto): escolhe o próprio rumo
    if (B.mode === 'hunt' && angPS < 1.7) { B.mode = 'orbit'; B.modeT = 0; B.orbitR = ctx.rnd(1.55, 1.9); B.attackCD = Math.min(B.attackCD, ctx.rnd(0.8, 2.2)); }
    if (B.mode === 'orbit' && angPS > 2.3) { B.mode = 'hunt'; B.modeT = 0; }
    if (B.sideT <= 0) { B.sideT = ctx.rnd(12, 22); if (Math.random() < 0.35) B.strafeSide = -B.strafeSide; }

    if (B.mode === 'hunt') {
      const lead = Math.min(4, angPS / Math.max(0.002, ctx.SPD_MAX * sizeF * BOSS_SPEED * 0.6));
      const x = ctx.clamp(ctx.shipState.vel * lead, -0.6, 0.6);
      ctx._bE.copy(ctx.shipState.dir).multiplyScalar(Math.cos(x)).addScaledVector(ctx.shipState.head, Math.sin(x));
      ctx._bF.copy(ctx._bE).addScaledVector(B.dir, -ctx._bE.dot(B.dir));
      if (ctx._bF.lengthSq() > 1e-6) desire.copy(ctx._bF).normalize(); else desire.copy(toP);
      desire.addScaledVector(perp, B.strafeSide * 0.35).normalize();   // chega pelo flanco
      speedFrac = 1.0;
    } else {
      // órbita: dá voltas em volta de você em círculo, de lado — com o nariz no rumo do voo
      if (angPS < B.orbitR * 0.78) {
        // colou demais: primeiro abre distância, depois volta a orbitar
        desire.copy(toP).multiplyScalar(-1).addScaledVector(perp, B.strafeSide * 0.8);
      } else {
        const radial = ctx.clamp((angPS - B.orbitR) * 10.0, -1, 1);
        desire.copy(toP).multiplyScalar(radial).addScaledVector(perp, B.strafeSide * 0.8);
      }
      if (desire.lengthSq() > 1e-8) desire.normalize();
      speedFrac = 0.62;
    }

    // reações: desgaste, esquiva, passada de ataque, investida
    if (B.hp <= BOSS_RETREAT_HULL && B.repairCD <= 0) {
      B.mode = 'retreat'; B.modeT = 0; B.repairCD = BOSS_REPAIR_CD;
      B.burst = 0; B.burstCD = 0.6;
    } else if (B.evadeCD <= 0 && (aimedAt || B.hurtT > 0.85)) {
      ctx._bE.crossVectors(ctx.shipState.dir, ctx.shipState.face);
      const off = B.dir.dot(ctx._bE);
      ctx._bF.copy(ctx._bE).addScaledVector(B.dir, -off);
      if (ctx._bF.lengthSq() > 1e-5) {
        ctx._bF.normalize();
        const sg = Math.abs(off) > 0.02 ? (off > 0 ? 1 : -1) : (Math.random() < 0.5 ? 1 : -1);
        B.evadeVec.copy(ctx._bF).multiplyScalar(sg);
      } else {
        B.evadeVec.copy(perp).multiplyScalar(Math.random() < 0.5 ? 1 : -1);
      }
      B.mode = 'evade'; B.modeT = 0; B.evadeT = ctx.rnd(0.7, 0.95); B.evadeCD = ctx.rnd(2.8, 4.8);
      B.burst = 0;
    } else if (B.mode === 'orbit' && B.attackCD <= 0 && angPS > 0.54) {
      B.mode = 'attack'; B.modeT = 0;
    } else if (B.mode === 'orbit' && B.dashCD <= 0 && B.nitro > 0.85 && !B.nitroLock &&
               angPS > BOSS_MIN_FIRE_RANGE && angPS < 1.7 && astDanger < 0.4) {
      B.mode = 'dash'; B.modeT = 0; B.dashT = 0;
    }
  }

  // o desvio dos asteroides entra por cima de qualquer plano — mais leve na passada de ataque e na investida,
  // senão a linha do nariz nunca fecha e o canhão não atira
  if (avoid.lengthSq() > 1e-8) {
    desire.addScaledVector(avoid, (B.mode === 'attack' || B.mode === 'dash') ? 0.12 : 1.35);
    if (desire.lengthSq() > 1e-8) desire.normalize();
  }
  if (desire.lengthSq() < 1e-8) desire.copy(B.head);

  // ---------- nitro próprio do chefe: carga, calor e travamento ----------
  const nitroOK = nitroWant && !B.nitroLock && B.nitro > 0.001 && ctx.state.mode === 'playing';
  if (B.nitroLock) {
    B.nitroHeat = Math.max(0, B.nitroHeat - BOSS_NITRO_LOCK_COOL * dt);
    if (B.nitroHeat <= BOSS_NITRO_RESUME) B.nitroLock = false;
  }
  if (nitroOK) {
    B.nitro = Math.max(0, B.nitro - dt / BOSS_NITRO_TIME);
    B.nitroHeat = Math.min(1, B.nitroHeat + BOSS_NITRO_HEAT * dt);
    if (B.nitro <= 0.001) { B.nitro = 0; B.nitroHeat = 1; B.nitroLock = true; }
  } else {
    B.nitro = Math.min(1, B.nitro + dt / BOSS_NITRO_RECHARGE);
    if (!B.nitroLock) B.nitroHeat = Math.max(0, B.nitroHeat - BOSS_NITRO_COOL * dt);
  }
  B.nitroOn = nitroOK;

  // ---------- canhão do chefe: calor e superaquecimento ----------
  B.gunHeat = Math.max(0, B.gunHeat - (B.gunLock ? BOSS_GUN_LOCK_COOL : BOSS_GUN_COOL) * dt);
  if (B.gunLock && B.gunHeat <= BOSS_GUN_RESUME) B.gunLock = false;
  B.burstCD = Math.max(0, B.burstCD - dt);

  // ---------- rumo, velocidade e avanço pela geodésica ----------
  const leftT = ctx._bC.crossVectors(B.dir, B.head);
  if (leftT.lengthSq() < 1e-8) leftT.copy(perp); else leftT.normalize();
  const sideErr = desire.dot(leftT);
  const fwdAlign = desire.dot(B.head);
  let steer = ctx.clamp(-sideErr * 2.6, -1, 1);
  if (fwdAlign < 0) steer = Math.abs(sideErr) > 0.05 ? (sideErr > 0 ? -1 : 1) : (B.strafeSide > 0 ? 1 : -1);
  const turnRate = BOSS_TURN * Math.pow(sizeF / ctx.SPD_REF3, 0.5);   // a mesma curva da sua nave
  const dA = steer * turnRate * dt;
  ctx._bE.copy(B.head).multiplyScalar(Math.cos(dA)).addScaledVector(leftT, -Math.sin(dA));
  B.head.copy(ctx._bE);
  B.head.addScaledVector(B.dir, -B.head.dot(B.dir)).normalize();

  // desgaste: casco avariado tira um pouco da velocidade máxima (e o nitro passa por cima)
  // trânsito: enquanto está longe (CAÇA, mais de ~57°), o chefe atravessa a casca 1,5× mais rápido para
  // logo entrar na luta; de perto vale a velocidade de combate — as duas naves são iguais
  const transit = B.mode === 'hunt' && angPS > BOSS_TRANSIT_R;
  const bossMaxV = ctx.SPD_MAX * sizeF * BOSS_SPEED * (transit ? BOSS_TRANSIT_MUL : 1) * (1 - BOSS_HULL_DESGASTE * (1 - hullFrac));
  const capV = bossMaxV * (B.nitroOn ? BOSS_NITRO_MUL : 1);
  const targetV = Math.min(capV, bossMaxV * speedFrac);
  B.vel = ctx.accelExp(B.vel, bossMaxV, targetV, dt, Math.max(0.5, sizeF / ctx.SPD_REF3));   // a mesma curva de aceleração da sua nave

  const av = Math.abs(B.vel) * ctx.slowF(bossShip.position) * dt;
  if (av > 1e-6) {
    const cs = Math.cos(av), sn = Math.sin(av);
    const nd = ctx._bE.copy(B.dir).multiplyScalar(cs).addScaledVector(B.head, sn);
    const nh = ctx._bF.copy(B.dir).multiplyScalar(-sn).addScaledVector(B.head, cs);
    B.dir.copy(nd).normalize();
    B.head.copy(nh).addScaledVector(B.dir, -nh.dot(B.dir)).normalize();
  }

  // o nariz segue o rumo do voo, como o da sua nave (não vira o nariz para mirar)
  ctx._bE.copy(B.head);
  B.face.lerp(ctx._bE, 1 - Math.exp(-11 * dt));
  B.face.addScaledVector(B.dir, -B.face.dot(B.dir));
  if (B.face.lengthSq() < 1e-6) B.face.copy(B.head);
  B.face.normalize();
  B.bank = ctx.damp(B.bank, ctx.clamp(steer * 0.42, -0.45, 0.45), 6, dt);

  // posição e orientação 3D na casca
  B.alt = ctx.damp(B.alt || 1, ctx.shipState.alt, 1.2, dt);
  bossShip.position.copy(B.dir).multiplyScalar(Rs * B.alt);
  _v1.copy(B.dir);
  _v2.crossVectors(_v1, B.face).normalize();
  ctx._v3a.copy(B.face);
  ctx._mat.makeBasis(_v2, _v1, ctx._v3a);
  bossShip.quaternion.setFromRotationMatrix(ctx._mat);
  bossShip.rotateZ(B.bank);
  bossShip.visible = true;

  // flash de dano no casco vermelho
  if (B.flash > 0) {
    B.flash = Math.max(0, B.flash - dt * 5);
    if (bossHullMat) {
      if (B.flash > 0) {
        bossHullMat.emissiveIntensity = 0.45 + B.flash * 2.8;
        bossHullMat.emissive.setRGB(0.165 + B.flash * 0.835, 0.02 + B.flash * 0.45, 0.03 + B.flash * 0.45);
      } else {
        bossHullMat.emissiveIntensity = 0.45;
        bossHullMat.emissive.setHex(0x2a0508);
      }
    }
  }

  // brilho, plasma exhaust e rastro vermelho dos motores (mais forte com o nitro)
  const bossThr = ctx.clamp(Math.abs(B.vel) / Math.max(1e-4, bossMaxV), 0, 1.6);
  bossEngineGlows.forEach((gl, i) => {
    gl.scale.setScalar((0.78 + Math.sin(ctx.state.time * 32 + i * 2) * 0.09 + (B.nitroOn ? 0.32 : 0)) * (gl.userData.k || 1));
    gl.material.opacity = 0.40;
  });
  updatePlasmaExhaust(bossShip, ctx.state.time, bossThr, B.nitroOn ? 1 : 0, dt);
  if (ctx.state.mode === 'playing') {
    const fwd = _v2.set(0, 0, 1).applyQuaternion(bossShip.quaternion);
    const rightV = ctx._v3a.set(1, 0, 0).applyQuaternion(bossShip.quaternion);
    const shS = bossShip.scale.x;
    for (let kk = 0; kk < 2; kk++) {
      const side = kk === 0 ? -1 : 1;
      const ex = bossShip.position.x - fwd.x * SHIP_TAIL * shS + rightV.x * side * SHIP_TAIL_X * shS;
      const ey = bossShip.position.y - fwd.y * SHIP_TAIL * shS + rightV.y * side * SHIP_TAIL_X * shS;
      const ez = bossShip.position.z - fwd.z * SHIP_TAIL * shS + rightV.z * side * SHIP_TAIL_X * shS;
      const thr = B.nitroOn ? 1.9 : 1;
      emitParticle(ex + ctx.rnd(-0.1, 0.1), ey + ctx.rnd(-0.1, 0.1), ez + ctx.rnd(-0.1, 0.1),
        -fwd.x * ctx.rnd(2, 5) * thr + ctx.rnd(-0.7, 0.7), -fwd.y * ctx.rnd(2, 5) * thr + ctx.rnd(-0.5, 0.5), -fwd.z * ctx.rnd(2, 5) * thr + ctx.rnd(-0.7, 0.7),
        ctx.rnd(0.25, 0.5), ctx.rnd(0.9, 1.5), 1.0, 0.22, B.nitroOn ? 0.45 : 0.22, 0, 2.2);
    }
    // casco muito avariado solta fumaça
    if (hullFrac < 0.55 && Math.random() < dt * 10) {
      const p = bossShip.position;
      emitParticle(p.x + ctx.rnd(-0.5, 0.5), p.y + ctx.rnd(-0.3, 0.5), p.z + ctx.rnd(-0.5, 0.5), ctx.rnd(-0.8, 0.8), ctx.rnd(0.3, 1.2), ctx.rnd(-0.8, 0.8),
        ctx.rnd(0.35, 0.7), ctx.rnd(0.6, 1.3), 0.28, 0.26, 0.26, 0, 1.0);
    }

    // ---------- disparo: o tiro sai pelo nariz, então só atira quando a linha do nariz confere ----------
    const angNow = Math.acos(ctx.clamp(B.dir.dot(ctx.shipState.dir), -1, 1));
    const faceErr = Math.acos(ctx.clamp(B.face.dot(toAim), -1, 1));   // erro contra a mira de avanço, não a sua posição de agora
    // desvio lateral (em unidades da casca) do caminho do tiro até a mira
    const missArc = Math.sin(angNow) * Math.sin(faceErr) * Rs;
    const aligned = missArc < 0.95 * ctx.wscale() && angNow > BOSS_MIN_FIRE_RANGE && angNow < 1.85;
    if (B.mode === 'evade' || B.mode === 'retreat') B.burst = 0;
    if (!B.gunLock) {
      if (B.burst > 0) {
        if (B.burstCD <= 0 && aligned) {
          fireBossBullet(false);
          B.burst--;
          B.burstCD = BOSS_BURST_GAP;
          B.gunHeat = Math.min(1, B.gunHeat + BOSS_GUN_HEAT);
          if (B.burst === 0) B.burstCD = ctx.rnd(1.3, 2.1);
          if (B.gunHeat >= 1) { B.gunLock = true; B.burst = 0; }
        }
      } else if (allowFire && aligned && B.burstCD <= 0) {
        B.burst = Math.round(ctx.rnd(BOSS_BURST_MIN, BOSS_BURST_MAX));
        B.burstCD = 0;
      }
      // tiro teleguiado: laranja, sai pelo nariz e curva até você; curtinho e com munição limitada
      if (B.seekerAmmo > 0 && B.seekerCD <= 0 && B.mode !== 'evade' && B.mode !== 'retreat' && angNow > BOSS_MIN_FIRE_RANGE && angNow < 1.5) {
        fireBossSeeker();
        B.seekerAmmo--;
        B.seekerCD = BOSS_SEEKER_CD;
      }
    } else if (B.burst > 0) {
      B.burst = 0;
    }

    // colisão direta casco a casco (o encostão da investida)
    B.bumpCD = Math.max(0, B.bumpCD - dt);
    const d3 = ship.position.distanceTo(bossShip.position);
    if (d3 < (B.radius + ctx.shipHalf()) * 0.85 && B.bumpCD <= 0) {
      B.bumpCD = 0.9;
      damageShip(22, bossShip.position);
    }
  }
}

const _ea = new T.Vector3(), _eb = new T.Vector3(), _eq = new T.Quaternion(), _eqTmp = new T.Quaternion(), _origin = new T.Vector3(), _rmPos = new T.Vector3(), _rmVel = new T.Vector3();
function spawnRemoteExplosion(pos, isBig, team) {
  const isBlue = team === 'blue';
  const cnt = isBig ? 42 : 24;
  const rad = (isBig ? 2.8 : 1.7) * ctx.wscale();
  spawnThermalFlash(pos, rad, isBig ? 1.0 : 0.85, isBlue ? 0x56d8ff : 0xff4a38);
  spawnShockwave(pos, (isBig ? 5.6 : 2.8) * ctx.wscale(), isBig ? 0.85 : 0.55, 0, isBig ? 0.9 : 0.6);
  for (let k = 0; k < cnt; k++) {
    const sp = isBig ? 12 : 8;
    const pr = isBlue ? ctx.rnd(0.18, 0.35) : 1.0;
    const pg = isBlue ? ctx.rnd(0.75, 0.95) : ctx.rnd(0.22, 0.55);
    const pb = isBlue ? 1.0 : ctx.rnd(0.08, 0.22);
    emitParticle(pos.x, pos.y, pos.z, ctx.rnd(-sp, sp), ctx.rnd(-sp * 0.8, sp), ctx.rnd(-sp, sp),
      ctx.rnd(0.25, isBig ? 0.95 : 0.55), ctx.rnd(0.7, isBig ? 2.2 : 1.5),
      pr, pg, pb, 0.1, 1.8);
  }
  Sound.boom(true, fillSpatialOpt(pos, isBig ? 3.5 : 2.0, 14, { isMissile: !isBig, isBoss: isBig }));
}

function spawnRemoteShot(ev, d) {
  if (!d) return;
  const rTeam = (d.team === 'blue' || d.team === 'red')
    ? d.team
    : (remoteShip.userData.team === 'blue' ? 'blue' : 'red');
  const isBlue = rTeam === 'blue';
  if (ev === 'fire' && Array.isArray(d.shots)) {
    const mat = isBlue ? remoteBlueBulletMat : bossBulletMat;
    const glowHex = isBlue ? 0x66e8ff : 0xff5a48;
    const flashHex = isBlue ? 0x56d8ff : 0xff4a38;
    for (let i = 0; i < d.shots.length; i++) {
      const sh = d.shots[i];
      if (!sh || !Array.isArray(sh.p) || !Array.isArray(sh.v)) continue;
      const b = bossBullets[bossBulletCursor];
      bossBulletCursor = (bossBulletCursor + 1) % BOSS_BULLET_MAX;
      b.pos.set(sh.p[0], sh.p[1], sh.p[2]);
      b.vel.set(sh.v[0], sh.v[1], sh.v[2]);
      b.range = Number.isFinite(sh.r) ? sh.r : (BULLET_REACH * ctx.shellR());
      b.alive = true;
      b.homing = false;
      b.isRemote = true;
      b.team = rTeam;
      b.turn = 0;
      b.dmg = 10;
      b.mesh.material = mat;
      b.mesh.visible = true;
      b.mesh.position.copy(b.pos);
      if (b.vel.lengthSq() > 1e-6) {
        b.mesh.quaternion.setFromUnitVectors(_eb.set(0, 0, 1), _v1.copy(b.vel).normalize());
      }
      if (b.mesh.children[0] && b.mesh.children[0].material) {
        b.mesh.children[0].material.color.setHex(glowHex);
      }
      if (i === 0) spawnThermalFlash(b.pos, 0.65 * ctx.wscale(), 0.55, flashHex);
    }
    Sound.shoot(ctx.panFromWorld ? ctx.panFromWorld(remoteShip.position) : 0);
    return;
  }
  if (ev === 'missile' && Array.isArray(d.p) && Array.isArray(d.v)) {
    const b = bossBullets[bossBulletCursor];
    bossBulletCursor = (bossBulletCursor + 1) % BOSS_BULLET_MAX;
    b.pos.set(d.p[0], d.p[1], d.p[2]);
    b.vel.set(d.v[0], d.v[1], d.v[2]);
    b.range = Math.max(ctx.shellR() * 4.5, 40);
    b.alive = true;
    b.homing = true;
    b.isRemote = true;
    b.team = rTeam;
    b.turn = 1.6;
    b.dmg = 26;
    b.mesh.material = isBlue ? remoteBlueSeekerMat : bossSeekerMat;
    b.mesh.visible = true;
    b.mesh.position.copy(b.pos);
    if (b.mesh.children[0] && b.mesh.children[0].material) {
      b.mesh.children[0].material.color.setHex(isBlue ? 0x38d8ff : 0xff9b38);
    }
    spawnThermalFlash(b.pos, 0.95 * ctx.wscale(), 0.72, isBlue ? 0x56d8ff : 0xff8c42);
    Sound.missile();
    return;
  }
  if (ev === 'bomb' && Array.isArray(d.p)) {
    _rmPos.set(d.p[0], d.p[1], d.p[2]);
    const rng = Number.isFinite(d.r) ? d.r : aimRange();
    spawnThermalFlash(_rmPos, 2.8 * ctx.wscale(), 0.9, isBlue ? 0x56d8ff : 0xff4a38);
    spawnShockwave(_rmPos, rng * 0.95, 0.78, 0, 0.9);
    for (let k = 0; k < 24; k++) {
      const pr = isBlue ? 0.25 : 1.0;
      const pg = isBlue ? ctx.rnd(0.75, 0.95) : ctx.rnd(0.22, 0.45);
      const pb = isBlue ? 1.0 : 0.16;
      emitParticle(_rmPos.x, _rmPos.y, _rmPos.z, ctx.rnd(-10, 10), ctx.rnd(-8, 10), ctx.rnd(-10, 10),
        ctx.rnd(0.22, 0.62), ctx.rnd(0.7, 1.8), pr, pg, pb, 0.08, 1.5);
    }
    Sound.bomb();
    if (ctx.state.mode === 'playing') {
      const dist = ship.position.distanceTo(_rmPos);
      if (dist <= rng) {
        const falloff = 1 - (dist / Math.max(rng, 0.01)) * 0.55;
        const dmg = Math.max(16, Math.round(34 * falloff));
        damageShip(dmg, _rmPos, { invuln: 0.35 });
      }
    }
    return;
  }
  if (ev === 'fx' && d && Array.isArray(d.p)) {
    _rmPos.set(d.p[0], d.p[1], d.p[2]);
    if (d.kind === 'explosion') {
      spawnRemoteExplosion(_rmPos, false, rTeam);
    } else {
      spawnThermalFlash(_rmPos, 1.05 * ctx.wscale(), 0.75, isBlue ? 0x56d8ff : 0xff4a38);
      for (let k = 0; k < 10; k++) {
        const pr = isBlue ? 0.3 : 1.0;
        const pg = isBlue ? 0.85 : 0.35;
        const pb = isBlue ? 1.0 : 0.22;
        emitParticle(_rmPos.x, _rmPos.y, _rmPos.z, ctx.rnd(-6, 6), ctx.rnd(-5, 6), ctx.rnd(-6, 6),
          ctx.rnd(0.16, 0.42), ctx.rnd(0.6, 1.3), pr, pg, pb, 0.1, 1.6);
      }
    }
  }
}

function updateBossBullets(dt) {
  const hole = ctx.state.R * ctx.view.ns;
  for (let i = 0; i < BOSS_BULLET_MAX; i++) {
    const b = bossBullets[i];
    if (!b.alive) continue;
    // teleguiado: curva em 3D na direção do jogador
    if (b.homing && ctx.state.mode === 'playing') {
      _ea.copy(ship.position).sub(b.pos).normalize();
      _eb.copy(b.vel).normalize();
      const ang = _eb.angleTo(_ea);
      if (ang > 1e-4) {
        _eq.identity().slerp(_eqTmp.setFromUnitVectors(_eb, _ea), Math.min(1, b.turn * dt / ang));
        b.vel.applyQuaternion(_eq);
      }
    }
    const d = _ea.copy(b.vel).multiplyScalar(dt * ctx.slowF(b.pos));
    if (ctx.state.mode === 'playing') {
      // trajeto do tiro visto a partir da nave (os dois se movem)
      const rel = _eb.copy(b.pos).sub(ship.position).addScaledVector(ctx.shipState.velocity, dt);
      _sr.copy(d).addScaledVector(ctx.shipState.velocity, -dt);
      const reach = (b.homing ? 0.55 * ctx.sk() + 0.16 * ctx.wscale() : 0.40 * ctx.sk() + 0.10 * ctx.wscale());
      if (segHit(rel, _sr, _origin, reach) >= 0) {
        b.alive = false; b.mesh.visible = false;
        const p = ship.position;
        const isBlue = b.team === 'blue';
        const hitCount = b.homing ? 18 : 8;
        for (let k = 0; k < hitCount; k++) {
          emitParticle(p.x, p.y, p.z, ctx.rnd(-5, 5), ctx.rnd(-3, 6), ctx.rnd(-5, 5),
            ctx.rnd(0.18, 0.45), ctx.rnd(0.7, 1.5),
            isBlue ? 0.25 : 1.0, isBlue ? 0.85 : 0.25, isBlue ? 1.0 : 0.25, 0.1, 2);
        }
        if (b.homing) spawnThermalFlash(p, 1.6 * ctx.wscale(), 0.85, isBlue ? 0x56d8ff : 0xff5a48);
        const inv = b.isRemote ? (b.homing ? 0.28 : 0.16) : undefined;
        damageShip(b.dmg || BOSS_BULLET_DMG, b.mesh.position, inv !== undefined ? { invuln: inv } : undefined);
        continue;
      }
    }
    b.pos.add(d); b.mesh.position.copy(b.pos);
    b.mesh.scale.setScalar((b.homing ? 1.55 : 1) * ctx.wscale() * ctx.objSizeF(b.mesh.position));
    b.mesh.quaternion.setFromUnitVectors(_eb.set(0, 0, 1), _v1.copy(b.vel).normalize());
    b.range -= d.length();
    if (b.range <= 0 || b.pos.length() < hole) { if (b.pos.length() < hole) ripple(b.pos, 0.45); b.alive = false; b.mesh.visible = false; }
  }
}

// campo inicial da partida: 6 à frente da largada (dois de cada tamanho) + 12 espalhados.
// born no passado = já entram no tamanho final (sem efeito de aumento de tamanho)

const _aimP = new T.Vector3(), _aimD = new T.Vector3();
function fireBullet() {
  const Rs = ctx.shellR(), s = ctx.shipState, k = ship.userData.drawS || SHIP_SCALE * ctx.view.obj * ctx.wscale();
  const speed = boltW() * Rs + Math.max(0, s.velocity.dot(s.fwd));
  _aimP.copy(ship.position).addScaledVector(s.fwd, BULLET_REACH * Rs);   // os tiros só se encontram no fim do alcance
  if (s.lockT && s.lockFiring) _aimP.copy(ctx._lkAim);                              // no ataque automático, convergem no alvo
  const mpShots = ctx.onLocalMpEvent && ctx.isMpMatch && ctx.isMpMatch() ? [] : null;
  const localTeam = ship.userData.team === 'red' ? 'red' : 'blue';
  const localRed = localTeam === 'red';
  for (const side of [-1, 1]) {                                                // um tiro de cada asa
    const b = bullets[bulletCursor];
    bulletCursor = (bulletCursor + 1) % BULLET_MAX;
    b.pos.set(2.85 * side, -0.28, 0.85).multiplyScalar(k).applyQuaternion(ship.quaternion).add(ship.position);   // boca do canhão (v27)
    _aimD.copy(_aimP).sub(b.pos);
    const reach = _aimD.length();                                              // somem exatamente no ponto de encontro
    _aimD.divideScalar(reach);
    b.vel.copy(_aimD).multiplyScalar(speed);
    b.range = reach; b.alive = true; b.mesh.visible = true;
    b.diffSide = 0; b.diffCrossed = false; b.diffFx = 0;
    b.mesh.position.copy(b.pos); b.mesh.quaternion.copy(s.q);
    emitParticle(b.pos.x, b.pos.y, b.pos.z, s.fwd.x * ctx.rnd(3, 7), s.fwd.y * ctx.rnd(3, 7), s.fwd.z * ctx.rnd(3, 7), ctx.rnd(0.1, 0.22), ctx.rnd(0.8, 1.6), localRed ? 1.0 : 0.55, localRed ? 0.35 : 0.95, localRed ? 0.22 : 1.0, 0, 2);
    if (mpShots) {
      mpShots.push({
        p: [Math.round(b.pos.x * 100) / 100, Math.round(b.pos.y * 100) / 100, Math.round(b.pos.z * 100) / 100],
        v: [Math.round(b.vel.x * 100) / 100, Math.round(b.vel.y * 100) / 100, Math.round(b.vel.z * 100) / 100],
        r: Math.round(b.range * 10) / 10,
      });
    }
  }
  Sound.shoot();
  if (mpShots) ctx.onLocalMpEvent('fire', { team: localTeam, shots: mpShots });
}

/* ---------- míssil teleguiado ---------- */
function fireMissile() {
  if (ctx.state.mode !== 'playing' || ctx.state.missileCD > 0) return;
  ctx.state.missileCD = MISSILE_CD;
  const lk = ctx.shipState.lockT || ctx.aimObj;
  const tgt = lk ? { a: lk } : null;   // sem mira ativa, vai reto
  const m = missiles[missileCursor];
  missileCursor = (missileCursor + 1) % MISSILE_MAX;
  m.alive = true; m.life = 9; m.target = tgt ? tgt.a : null;   // míssil lento: mais tempo de voo
  m.diffSide = 0; m.diffCrossed = false; m.diffFx = 0;
  m.obj.position.copy(ship.position).addScaledVector(ctx.shipState.fwd, 1.2 * ctx.sk()).addScaledVector(ctx.shipState.up, -0.35 * ctx.sk());
  m.vel.copy(ctx.shipState.fwd).multiplyScalar(missileSpeed());
  m.obj.visible = true;
  m.obj.scale.setScalar(ship.scale.x * (SHIP_MODEL_LEN / 300) * (MISSILE_REAL_M / MISSILE_MODEL_LEN));
  m.obj.lookAt(_v1.copy(m.obj.position).add(m.vel));
  Sound.missile();
  ctx.toast('MÍSSIL', tgt ? 'ALVO TRAVADO' : 'SEM ALVO — RETO');
  if (ctx.onLocalMpEvent && ctx.isMpMatch && ctx.isMpMatch()) {
    const mp = m.obj.position;
    ctx.onLocalMpEvent('missile', {
      team: ship.userData.team === 'red' ? 'red' : 'blue',
      p: [Math.round(mp.x * 100) / 100, Math.round(mp.y * 100) / 100, Math.round(mp.z * 100) / 100],
      v: [Math.round(m.vel.x * 100) / 100, Math.round(m.vel.y * 100) / 100, Math.round(m.vel.z * 100) / 100],
    });
  }
}

function updateMissiles(dt) {
  const Rs = ctx.shellR();
  for (let i = 0; i < MISSILE_MAX; i++) {
    const m = missiles[i];
    if (!m.alive) continue;
    m.life -= dt;
    if (m.life <= 0) { m.alive = false; m.target = null; m.obj.visible = false; continue; }
    const pos = m.obj.position;
    const mDiffFx = checkDiffCrossing(m, pos.length() / Rs, dt);
    const mSzMul = 1 + (DIFF_SHELL_CFG.shrinkFactor - 1) * mDiffFx;
    const mSpdMul = 1 + (DIFF_SHELL_CFG.speedBoost - 1) * mDiffFx;
    m.obj.scale.setScalar(SHIP_SCALE * ctx.view.obj * ctx.wscale() * ctx.objSizeF(pos) * mSzMul * (SHIP_MODEL_LEN / 300) * (MISSILE_REAL_M / MISSILE_MODEL_LEN));
    if (pos.length() < ctx.state.R * ctx.view.ns) { ripple(pos, 0.9); m.alive = false; m.target = null; m.obj.visible = false; continue; }
    // perde o alvo se ele explodiu/saiu
    if (m.target) {
      if (m.target.isRemote) { if (!ctx.isMpMatch || !ctx.isMpMatch() || !remoteShip.visible) m.target = null; }
      else if (m.target.isBoss) { if (!ctx.bossState.active || ctx.bossState.hp <= 0) m.target = null; }
      else if (m.target.grow < 0.3 || m.target.hp <= 0 || asteroids.indexOf(m.target) < 0) m.target = null;
    }
    if (m.target) {
      _v1.copy(m.target.mesh.position).sub(pos).normalize();
      _v2.copy(m.vel).normalize();
      _v2.lerp(_v1, 1 - Math.exp(-MISSILE_TURN * dt)).normalize();
      m.vel.copy(_v2).multiplyScalar(missileSpeed() * mSpdMul);
    }
    _v1.copy(m.vel).multiplyScalar(dt * ctx.slowF(m.obj.position) * mSpdMul);
    const seg = _v1.lengthSq();
    // colisão visual do míssil local com o adversário no modo Arena PvP (dano é aplicado na vítima pelo míssil remoto)
    if (ctx.isMpMatch && ctx.isMpMatch() && remoteShip.visible) {
      _v2.copy(remoteShip.position).sub(pos);
      const tR = seg > 1e-9 ? ctx.clamp(_v2.dot(_v1) / seg, 0, 1) : 0;
      ctx._v3a.copy(_v1).multiplyScalar(tR);
      const dxR = _v2.x - ctx._v3a.x, dyR = _v2.y - ctx._v3a.y, dzR = _v2.z - ctx._v3a.z;
      const rrR = 0.72 * ctx.wscale() + 0.55 * ctx.wscale();
      if (dxR * dxR + dyR * dyR + dzR * dzR < rrR * rrR) {
        const p = remoteShip.position;
        m.alive = false; m.target = null; m.obj.visible = false;
        const localTeam = ship.userData.team === 'red' ? 'red' : 'blue';
        spawnRemoteExplosion(p, false, localTeam);
        ctx.addShake(0.45, p);
        if (ctx.onLocalMpEvent) ctx.onLocalMpEvent('fx', { kind: 'explosion', team: localTeam, p: [Math.round(p.x * 100) / 100, Math.round(p.y * 100) / 100, Math.round(p.z * 100) / 100] });
        continue;
      }
    }
    // colisão do míssil com o chefe do nível 5
    if (ctx.bossState.active) {
      _v2.copy(bossShip.position).sub(pos);
      const t = seg > 1e-9 ? ctx.clamp(_v2.dot(_v1) / seg, 0, 1) : 0;
      ctx._v3a.copy(_v1).multiplyScalar(t);
      const dx = _v2.x - ctx._v3a.x, dy = _v2.y - ctx._v3a.y, dz = _v2.z - ctx._v3a.z;
      const rr = ctx.bossState.radius + 0.55 * ctx.wscale();
      if (dx * dx + dy * dy + dz * dz < rr * rr) {
        const p = bossShip.position;
        m.alive = false; m.target = null; m.obj.visible = false;
        for (let k = 0; k < 28; k++) emitParticle(p.x, p.y, p.z, ctx.rnd(-8, 8), ctx.rnd(-6, 9), ctx.rnd(-8, 8), ctx.rnd(0.25, 0.7), ctx.rnd(0.8, 2.0), 1.0, ctx.rnd(0.25, 0.55), 0.25, 0.1, 2);
        hitBoss(25, p.x, p.y, p.z);
        Sound.boom(true, fillSpatialOpt(p, 3.0, 14, { isMissile: true, isBoss: true }));
        ctx.addShake(0.60, p);
        ctx.triggerHitstop(VFX_CFG.hitstop.bossMissile);
        continue;
      }
    }
    // colisão no trecho percorrido neste quadro
    let hit = -1, hitT = 2;
    for (let j = asteroids.length - 1; j >= 0; j--) {
      const a = asteroids[j];
      const gs = a.grow;
      if (gs < 0.35) continue;
      _v2.copy(a.mesh.position).sub(pos);
      const t = seg > 1e-9 ? ctx.clamp(_v2.dot(_v1) / seg, 0, 1) : 0;
      ctx._v3a.copy(_v1).multiplyScalar(t);
      const dx = _v2.x - ctx._v3a.x, dy = _v2.y - ctx._v3a.y, dz = _v2.z - ctx._v3a.z;
      const rr = a.radius * gs * ctx.limitSizeF(a.shell, a.radius) * 0.95 + 0.42 * ctx.wscale();
      if (dx * dx + dy * dy + dz * dz < rr * rr && t < hitT) { hit = j; hitT = t; }
    }
    if (hit >= 0) {
      const a = asteroids[hit];
      const aR = Math.max(0.05, a.radius * a.grow * ctx.limitSizeF(a.shell, a.radius) * 0.95);
      computeSurfaceHit(pos, _v1, hitT, a.mesh.position, aR, _hitSurface);
      const p = _hitSurface;
      m.alive = false; m.target = null; m.obj.visible = false;
      const low = ctx.qScale <= VFX_CFG.impact.qScaleLow;
      const mCnt = low ? 12 : 22;
      spawnThermalFlash(p, 1.85 * ctx.wscale(), 0.92, 0x6fd3ff);
      for (let k = 0; k < mCnt; k++) {
        const plasma = Math.random() < 0.68;
        emitParticle(p.x, p.y, p.z, ctx.rnd(-9, 9), ctx.rnd(-8, 9), ctx.rnd(-9, 9),
          ctx.rnd(0.14, 0.42), ctx.rnd(0.65, 1.6),
          plasma ? 0.52 : 0.72, plasma ? 0.88 : 0.82, plasma ? 1.0 : 0.92, 0.0, 0.35);
      }
      a.hp = Math.min(a.hp, 1);
      hitAsteroid(hit, p.x, p.y, p.z, m.vel.x, m.vel.y, m.vel.z, PHYSICS_CFG.missileImpulse / PHYSICS_CFG.laserImpulse, 0x6fd3ff);
      ctx.addShake(0.45, a.mesh.position);
      continue;
    }
    pos.add(_v1);
    m.obj.lookAt(_v1.copy(pos).add(m.vel));
    emitParticle(pos.x, pos.y, pos.z, ctx.rnd(-0.6, 0.6), ctx.rnd(-0.6, 0.6), ctx.rnd(-0.6, 0.6), ctx.rnd(0.18, 0.38), ctx.rnd(0.45, 0.85), 0.55, 0.88, 1.0, 0.1, 2);
  }
}

/* ---------- bomba ---------- */
const aimRange = () => BULLET_REACH * ctx.shellR() * 0.6;   // alcance da mira (e da bomba)
let bombing = false;
let bombFila = [], bombInicio = 0, bombSom = -9;
function bombWave() {
  if (!bombFila.length) return;
  const raio = aimRange() * Math.min(1, (ctx.state.time - bombInicio) / BOMB_ONDA);
  bombing = true;
  for (let k = 0; k < BOMB_POR_QUADRO && bombFila.length && bombFila[0].d <= raio; ) {
    const a = bombFila.shift().a, i = asteroids.indexOf(a);
    if (i < 0) continue;                          // já foi destruído por outra coisa
    a.hp = 1;
    _hitSurface.copy(a.mesh.position).sub(ship.position);
    hitAsteroid(i, a.mesh.position.x, a.mesh.position.y, a.mesh.position.z, _hitSurface.x, _hitSurface.y, _hitSurface.z, 0.7, 0x56d8ff);
    k++;
  }
  bombing = false;
}
function useBomb() {
  if (ctx.state.mode !== 'playing' || ctx.state.bombCD > 0) return;
  ctx.state.bombCD = BOMB_CD;
  // fila da onda: só quem está no alcance agora, do mais perto ao mais longe (os cacos novos não entram)
  const rng = aimRange();
  bombFila = asteroids.map((a) => ({ a, d: a.mesh.position.distanceTo(ship.position) }))
    .filter((x) => x.d <= rng).sort((p, q) => p.d - q.d);
  // Pressão da bomba dispersa partículas da casca expansiva (que serão repostas automaticamente)
  const ds = ctx.state.diffShell !== undefined ? ctx.state.diffShell : DIFF_SHELL_CFG.startShell;
  for (let i = 0; i < dust.length; i++) {
    const d = dust[i];
    if (d.isDiffDust && !d.dispersed && d.mesh.position.distanceTo(ship.position) <= rng) {
      d.dispersed = true;
      d.vr = (d.shell >= ds ? 1 : -1) * ctx.rnd(0.35, 0.65);
    }
  }
  bombInicio = ctx.state.time;
  const n = bombFila.length;
  ctx.state.flash = Math.max(ctx.state.flash, 0.16);      // clarão leve, para a casca aparecer
  const localTeam = ship.userData.team === 'red' ? 'red' : 'blue';
  spawnThermalFlash(ship.position, 2.8 * ctx.wscale(), 0.82, localTeam === 'red' ? 0xff4a38 : 0x56d8ff);
  spawnShockwave(ship.position, rng * 0.95, 0.72, AUDIO_CFG.seismic.empSilence, 0.85);
  bombT0 = ctx.state.time;                           // solta a casca elétrica
  Sound.bomb();
  if (ctx.onLocalMpEvent && ctx.isMpMatch && ctx.isMpMatch()) {
    const bp = ship.position;
    ctx.onLocalMpEvent('bomb', {
      team: localTeam,
      p: [Math.round(bp.x * 100) / 100, Math.round(bp.y * 100) / 100, Math.round(bp.z * 100) / 100],
      r: Math.round(rng * 100) / 100,
    });
  }
  ctx.toast('BOMBA', n > 0 ? n + (n > 1 ? ' ASTEROIDES NA ÁREA' : ' ASTEROIDE NA ÁREA') : 'NENHUM ALVO PERTO');
}

/* ---------- dano ---------- */
function damageShip(dmg, fromPos, opts) {
  if (ctx.state.invuln > 0 || ctx.state.mode !== 'playing' || ctx.state.god) return;
  const isMp = !!(ctx.isMpMatch && ctx.isMpMatch());
  ctx.state.hull = Math.max(0, ctx.state.hull - dmg);
  const inv = (opts && Number.isFinite(opts.invuln)) ? opts.invuln : 1.8;
  ctx.state.invuln = inv;
  ctx.state.shieldHit = true;
  ctx.state.shieldPulse = 1;
  if (fromPos && fromPos.isVector3) shieldImpactDir.copy(fromPos).sub(ship.position).normalize();
  ctx.state.hurt = 1;
  ctx.addShake(1.0, fromPos);
  ctx.triggerHitstop(VFX_CFG.hitstop.shipHurt);
  ctx.state.combo = 0; ctx.state.comboT = 0;
  Sound.hit(fillSpatialOpt(fromPos || ship.position, 2.0, 14, { isHull: true }));
  if (ctx.haptic) ctx.haptic('hit');
  if (ctx.onLocalMpEvent && isMp) {
    ctx.onLocalMpEvent('damage', { dmg: Math.round(dmg), hull: Math.max(0, Math.round(ctx.state.hull)) });
  }
  // faíscas no casco
  for (let k = 0; k < 16; k++) {
    emitParticle(ship.position.x, ship.position.y, ship.position.z, ctx.rnd(-9, 9), ctx.rnd(-5, 9), ctx.rnd(-9, 9), ctx.rnd(0.25, 0.7), ctx.rnd(0.8, 2.0), 1.0, ctx.rnd(0.4, 0.8), 0.3, 0.2, 1.6);
  }
  if (ctx.state.hull <= 0) {
    ctx.state.hull = 0;
    ctx.gameOver(isMp ? 'mp_lose' : undefined);
  }
}

/* ---------- colisões e atualização dos asteroides (sobre a casca) ---------- */
const _ocCam = new T.Vector3();
const _ocToA = new T.Vector3();
const _ocClosest = new T.Vector3();
function updateAsteroids(dt) {
  const spd = ctx.astRate() * ctx.state.slow;
  const Rs = ctx.shellR();
  const hasCam = !!ctx.camera;
  if (hasCam) _ocCam.copy(ctx.camera.position);
  const rHoleOcc = ctx.state.R * ctx.view.ns * 0.94;
  const rHoleOccSq = rHoleOcc * rHoleOcc;
  for (let i = asteroids.length - 1; i >= 0; i--) {
    const a = asteroids[i];
    const diffFx = checkDiffCrossing(a, a.shell, dt);
    const diffSpdMul = 1 + (DIFF_SHELL_CFG.speedBoost - 1) * diffFx;
    const diffSzMul = 1 + (DIFF_SHELL_CFG.shrinkFactor - 1) * diffFx;
    a.diffSizeMul = diffSzMul;
    const sl = ctx.slowF(a.mesh.position), th = a.w * spd * sl * diffSpdMul * dt;
    const cs = Math.cos(th), sn = Math.sin(th);
    const nd = _v1.copy(a.dir).multiplyScalar(cs).addScaledVector(a.velT, sn);
    const nt = _pv.copy(a.dir).multiplyScalar(-sn).addScaledVector(a.velT, cs);
    a.dir.copy(nd).normalize(); a.velT.copy(nt); a.velT.addScaledVector(a.dir, -a.velT.dot(a.dir)).normalize();
    if (a.bound) { a.shell = a.home; a.vr = 0; }
    else if (a.vr) a.shell += a.vr * sl * diffSpdMul * dt;      // radial: acelerado após atravessar a casca expansiva
    const grow = ctx.clamp((ctx.state.time - a.born) / 0.8, 0, 1);
    const gs = grow * grow * (3 - 2 * grow);
    a.grow = gs;
    const aR = a.radius * gs * diffSzMul * ctx.limitSizeF(a.shell, a.radius);
    a.mesh.position.copy(a.dir).multiplyScalar(Rs * a.shell);
    a.mesh.scale.setScalar(aR);
    // Tumbling 3D livre de torque (Euler ponto médio / RK2) preservando |omega| sem atrito rotacional
    const rotDt = (0.4 + spd * 0.6) * dt;
    const ox = a.omega.x, oy = a.omega.y, oz = a.omega.z;
    const wMag0 = Math.sqrt(ox * ox + oy * oy + oz * oz);
    if (wMag0 > 1e-5 && rotDt > 0) {
      const Ix = a.inertia[0], Iy = a.inertia[1], Iz = a.inertia[2];
      const kX = (Iy - Iz) / Ix, kY = (Iz - Ix) / Iy, kZ = (Ix - Iy) / Iz;
      const mx = ox + 0.5 * rotDt * kX * oy * oz;
      const my = oy + 0.5 * rotDt * kY * oz * ox;
      const mz = oz + 0.5 * rotDt * kZ * ox * oy;
      let nx = ox + rotDt * kX * my * mz;
      let ny = oy + rotDt * kY * mz * mx;
      let nz = oz + rotDt * kZ * mx * my;
      const wMag1 = Math.sqrt(nx * nx + ny * ny + nz * nz);
      if (wMag1 > 1e-6 && Number.isFinite(wMag1)) {
        const corr = wMag0 / wMag1;
        nx *= corr; ny *= corr; nz *= corr;
        a.omega.set(nx, ny, nz);
        a.axis.set(nx / wMag0, ny / wMag0, nz / wMag0);
        a.spin = wMag0;
      }
      a.mesh.rotateOnAxis(a.axis, wMag0 * rotDt);
    }
    // Culling visual: sub-pixel ou ocluído atrás do horizonte de eventos (física e colisão preservadas)
    if (hasCam) {
      _ocToA.copy(a.mesh.position).sub(_ocCam);
      const lenSq = _ocToA.lengthSq();
      const camDist = Math.sqrt(lenSq);
      let vis = (aR / Math.max(0.1, camDist)) >= 0.0014;
      if (vis && lenSq > 1e-4) {
        const t = -_ocCam.dot(_ocToA) / lenSq;
        if (t > 0 && t < 1) {
          _ocClosest.copy(_ocCam).addScaledVector(_ocToA, t);
          if (_ocClosest.lengthSq() < rHoleOccSq && aR < rHoleOcc * 0.85) vis = false;
        }
      }
      a.mesh.visible = vis;
    }
    // tocar o horizonte do buraco negro ou a casca-limite externa destrói o asteroide
    const rWorld = a.shell * Rs;
    if (gs > 0.05 && (rWorld - aR <= ctx.state.R * ctx.view.ns || rWorld + aR >= LIMIT_OUT * Rs)) { consumeAsteroid(i, rWorld - aR <= ctx.state.R * ctx.view.ns); continue; }
    if (a.flash > 0) a.flash = 0;
    // colisão com a nave (com a imunidade ligada, as duas naves atravessam as pedras sem dano)
    if (ctx.state.mode === 'playing' && gs > 0.65 && !ctx.state.god) {
      const d3 = ship.position.distanceTo(a.mesh.position);
      if (d3 < aR * 0.92 + ctx.shipHalf()) {
        if (ctx.state.invuln <= 0) {
          damageShip(26, a.mesh.position);
          scoreRock(a);
          removeAsteroid(i, true);
          continue;
        }
      }
      // colisão com o chefe do nível 5 (mesma regra de dano da nave do jogador)
      if (ctx.bossState.active && ctx.bossState.invuln <= 0) {
        const db = bossShip.position.distanceTo(a.mesh.position);
        if (db < aR * 0.92 + ctx.shipHalf()) {
          ctx.bossState.invuln = 0.6;
          const p = a.mesh.position;
          hitBoss(26, p.x, p.y, p.z);
          scoreRock(a);
          removeAsteroid(i, true);
          continue;
        }
      }
    }
  }
  if (ctx.state.mode !== 'intro') { collideAsteroids(); refillShells(dt); }
  syncAsteroidInstances();
}

// os asteroides batem uns nos outros: se empurram, quicam, soltam faísca e perdem vida em impactos fortes (sem pontuar)
const _ha = new T.Vector3(), _hb = new T.Vector3(), _hn = new T.Vector3();
const _twQ = new T.Quaternion(), _twD = new T.Vector3(), _twW = new T.Vector3();
function collideAsteroids() {              // quicam em 3D (massa pelo volume m ∝ r³); zero alocações por frame
  const Rs = ctx.shellR(), spd = Math.max(0.05, ctx.astRate() * ctx.state.slow);
  const move = (a, n, d) => {
    a.mesh.position.addScaledVector(n, d);
    a.shell = a.mesh.position.length() / Rs;
    a.dir.copy(a.mesh.position).normalize();
    a.velT.addScaledVector(a.dir, -a.velT.dot(a.dir));
    if (a.velT.lengthSq() > 1e-8) a.velT.normalize();
  };
  for (let i = 0; i < asteroids.length; i++) {
    const a = asteroids[i];
    if (a.grow < 0.55) continue;
    for (let j = i + 1; j < asteroids.length; j++) {
      const b = asteroids[j];
      if (b.grow < 0.55) continue;
      // Janela de graça entre fragmentos irmãos recém-fraturados para evitar colisões fantasma
      if (a.fragGroup && a.fragGroup === b.fragGroup && ctx.state.time < a.fragGraceUntil && ctx.state.time < b.fragGraceUntil) continue;
      const ra = Math.max(0.06, ctx.astRadius(a)), rb = Math.max(0.06, ctx.astRadius(b));
      const sum = (ra + rb) * 0.94;
      _hn.copy(b.mesh.position).sub(a.mesh.position);
      const d2 = _hn.lengthSq();
      if (d2 >= sum * sum || d2 < 1e-8) continue;
      const d = Math.sqrt(d2); _hn.divideScalar(d);
      const ma = ra * ra * ra, mb = rb * rb * rb, wa = mb / (ma + mb), wb = ma / (ma + mb);
      getAsteroidVel(a, _ha, spd, Rs);
      getAsteroidVel(b, _hb, spd, Rs);
      const closing = _ha.dot(_hn) - _hb.dot(_hn);
      move(a, _hn, -(sum - d) * wa); move(b, _hn, (sum - d) * wb);
      if (closing <= 0) { a.bound = false; b.bound = false; continue; }
      _hvt.copy(_ha).sub(_hb).addScaledVector(_hn, -closing);   // componente tangencial de raspão
      _htq.crossVectors(_hn, _hvt).negate();
      // Rocha menor recebe proporcionalmente muito mais impulso angular (wa maior quando a < b)
      addAsteroidTorque(a, _htq, (wa * 0.8) / ra);
      addAsteroidTorque(b, _htq, (wb * 0.8) / rb);
      // Impulso linear e tangencial de contato (sem atrito artificial no vácuo após o choque)
      _ha.addScaledVector(_hvt, -0.2 * wa).addScaledVector(_hn, -(1 + AST_BOUNCE) * closing * wa);
      _hb.addScaledVector(_hvt, 0.2 * wb).addScaledVector(_hn, (1 + AST_BOUNCE) * closing * wb);
      setAsteroidVel(a, _ha, spd, Rs);
      setAsteroidVel(b, _hb, spd, Rs);
      a.bound = false; b.bound = false;
      if (ctx.state.mode === 'playing') {
        bumpDamage(a, closing * 2 * wa, _hn, -1);   // wa = peso relativo do outro corpo
        bumpDamage(b, closing * 2 * wb, _hn, 1);
      }
      if (closing > 1 && ctx.state.time - (a.bumpT || -9) > 0.3 && ctx.state.time - (b.bumpT || -9) > 0.3) {
        a.bumpT = b.bumpT = ctx.state.time;
        // Ponto real de contato entre as superfícies das duas rochas
        _ha.copy(a.mesh.position).addScaledVector(_hn, ra * 0.92);
        getAsteroidVel(a, _hgv, spd, Rs);
        getAsteroidVel(b, _hvb, spd, Rs);
        _hgv.add(_hvb).multiplyScalar(0.5);
        const rRef = Math.max(0.06, AST_TIERS.med.r * ctx.view.obj * ctx.wscale());
        const rRef3 = rRef * rRef * rRef;
        const minMassNorm = Math.min(ma, mb) / rRef3;
        // Efeito mineral seco próprio (poeira mineral + lascas, sem flash nem cor de laser)
        spawnRockCollisionVfx(_ha, _hn, _hgv, closing, Math.min(ra, rb), minMassNorm);
        if (ctx.state.mode === 'playing') {
          const sp = ctx.spatialFromWorld ? ctx.spatialFromWorld(_ha, _sndSpatial) : _sndSpatial;
          if (!ctx.spatialFromWorld || sp.dist < AUDIO_CFG.vacuum.maxAudibleDist) {
            Sound.impact(fillSpatialOpt(_ha, minMassNorm, closing * 2.5, { rockCollide: true }));
          }
        }
      }
    }
  }
  breakBumped();
}
// Compatibilidade: encaminha torque para addAsteroidTorque (zero alocações)
function twist(a, tq, gain) {
  addAsteroidTorque(a, tq, gain * 0.8);
}
// dano de batida conforme a força sentida (velocidade × peso do outro); 0,3 s de proteção (sem flash branco global)
function bumpDamage(a, force, n, sg) {
  if (force <= 1.1 || a.hp <= 0 || ctx.state.time - (a.dmgT === undefined ? -9 : a.dmgT) < 0.3) return;
  a.dmgT = ctx.state.time; a.hp -= force > 4 ? 2 : 1; a.flash = 0;
  a.hitDir.copy(n).multiplyScalar(sg);
  a.hasHitDir = true;
}
// quebra os que ficaram sem vida (depois do laço, sem alocar array temporário nem perder inércia)
function breakBumped() {
  _brokenList.length = 0;
  for (let i = 0; i < asteroids.length; i++) {
    if (asteroids[i].hp <= 0) _brokenList.push(asteroids[i]);
  }
  if (!_brokenList.length) return;
  const Rs = ctx.shellR(), spd = Math.max(0.05, ctx.astRate() * ctx.state.slow);
  for (let k = 0; k < _brokenList.length; k++) {
    const a = _brokenList[k];
    const idx = asteroids.indexOf(a);
    if (idx < 0) continue;
    const T0 = AST_TIERS[a.tier] || AST_TIERS.med;
    const rad0 = a.radius, shell0 = a.shell, vr0 = a.vr, w0 = a.w;
    _splitParent.pos.copy(a.mesh.position);
    _splitParent.dir.copy(a.dir);
    _splitParent.velT.copy(a.velT);
    _splitParent.rad = Math.max(0.06, ctx.astRadius(a));
    getAsteroidVel(a, _splitParent.velWorld, spd, Rs);
    _splitParent.omega.copy(a.omega);
    _splitParent.quat.copy(a.mesh.quaternion);
    const hasHit = !!a.hasHitDir && a.hitDir.lengthSq() > 1e-6;
    if (hasHit) _hitDirBuf.copy(a.hitDir);
    scoreRock(a);
    removeAsteroid(idx, true, hasHit ? _hitDirBuf : null);
    if (!T0.next) continue;
    splitAsteroid(_splitParent.dir, _splitParent.velT, rad0, T0.next, shell0, vr0, w0, hasHit ? _hitDirBuf : null, _splitParent);
  }
  _brokenList.length = 0;
}

function hitAsteroid(j, hx, hy, hz, ivx, ivy, ivz, impulseMul, laserColor) {
  const a = asteroids[j];
  if (!a) return;
  const Rs = ctx.shellR(), spd = Math.max(0.05, ctx.astRate() * ctx.state.slow);
  // Direção unitária do impacto (usa velocidade do projétil se fornecida, ou fallback center - hit)
  let hasImp = false;
  if (ivx !== undefined && ivy !== undefined && ivz !== undefined) {
    const il2 = ivx * ivx + ivy * ivy + ivz * ivz;
    if (il2 > 1e-8) { _impUnit.set(ivx, ivy, ivz).divideScalar(Math.sqrt(il2)); hasImp = true; }
  }
  if (!hasImp) {
    _impUnit.set(a.mesh.position.x - hx, a.mesh.position.y - hy, a.mesh.position.z - hz);
    if (_impUnit.lengthSq() > 1e-8) { _impUnit.normalize(); hasImp = true; }
  }
  // Massa proporcional ao cubo do raio (m ∝ r³) e recuo extra por ejeção (DART: Δp = (1 + β)·p)
  const ra = Math.max(0.06, ctx.astRadius(a));
  const rRef = Math.max(0.06, AST_TIERS.med.r * ctx.view.obj * ctx.wscale());
  const mNorm = Math.max(0.08, Math.pow(ra / rRef, 3));
  const impScale = impulseMul !== undefined ? impulseMul : 1.0;
  const dv = hasImp
    ? Math.min(PHYSICS_CFG.maxImpactDv, (PHYSICS_CFG.laserImpulse * impScale * (1 + PHYSICS_CFG.ejectaBeta)) / mNorm)
    : 0;
  // Braço de alavanca e torque fora do centro de massa (r × F)
  _impLever.set(hx - a.mesh.position.x, hy - a.mesh.position.y, hz - a.mesh.position.z);
  let tGain = 0;
  if (hasImp && _impLever.lengthSq() > 1e-8) {
    _impTorque.crossVectors(_impLever, _impUnit);
    tGain = (PHYSICS_CFG.torqueGain * impScale) / (ra * Math.max(0.22, mNorm * 0.85));
  } else {
    _impTorque.set(0, 0, 0);
  }
  // Clarão localizado exatamente no ponto de impacto (ligeiramente deslocado na normal da superfície) na cor real do laser
  _hitDirBuf.set(hx, hy, hz);
  if (_impLever.lengthSq() > 1e-8) {
    _impBack.copy(_impLever).normalize();
    _hitDirBuf.addScaledVector(_impBack, 0.08 * ra);
  }
  const hitCol = laserColor !== undefined ? laserColor : bulletMat.color.getHex();
  a.hp -= 1; a.flash = 0; a.hitCount = (a.hitCount || 0) + 1;
  if (a.hp <= 0) {
    spawnThermalFlash(_hitDirBuf, Math.max(0.42, ra * 0.78), 0.78, hitCol);
    const T0 = AST_TIERS[a.tier] || AST_TIERS.med;
    const rad0 = a.radius, shell0 = a.shell, vr0 = a.vr, w0 = a.w;
    // Transfere fração do impulso/torque fatal ao corpo pai antes de removê-lo
    _splitParent.pos.copy(a.mesh.position);
    _splitParent.dir.copy(a.dir);
    _splitParent.velT.copy(a.velT);
    _splitParent.rad = ra;
    getAsteroidVel(a, _splitParent.velWorld, spd, Rs);
    if (hasImp && dv > 0) _splitParent.velWorld.addScaledVector(_impUnit, dv * PHYSICS_CFG.killTransfer);
    if (tGain > 0) addAsteroidTorque(a, _impTorque, tGain * PHYSICS_CFG.killTransfer);
    _splitParent.omega.copy(a.omega);
    _splitParent.quat.copy(a.mesh.quaternion);
    ctx.state.combo = Math.min(20, ctx.state.combo + 1);
    ctx.state.comboT = 3.2;
    const gain = Math.round(T0.score * (1 + ctx.state.combo * 0.12));
    ctx.state.kills++;
    ctx.addScore(gain);
    if (!bombing || ctx.state.time - bombSom > 0.12) {
      Sound.boom(
        T0 === AST_TIERS.big || impScale > 1.5,
        fillSpatialOpt(a.mesh.position, mNorm, Math.max(6, dv * 6), { isMissile: impScale > 1.5, fromBomb: bombing })
      );
      if (bombing) bombSom = ctx.state.time;
    }
    if (!bombing) {
      ctx.addShake((T0 === AST_TIERS.big ? 0.35 : 0.25) + a.radius * 0.12, a.mesh.position);   // a bomba não vibra a tela
      if (T0 === AST_TIERS.big) ctx.triggerHitstop(VFX_CFG.hitstop.bigAst);
    }
    _hitDirBuf.copy(_impUnit);
    removeAsteroid(j, true, hasImp ? _hitDirBuf : null);
    if (T0.next) splitAsteroid(_splitParent.dir, _splitParent.velT, rad0, T0.next, shell0, vr0, w0, hasHitSafe(hasImp, _hitDirBuf), _splitParent);
  } else {
    // Desprende da casca sem salto radial aleatório (conservação de momento)
    a.bound = false;
    getAsteroidVel(a, _astVelA, spd, Rs);
    if (hasImp && dv > 0) {
      _astVelA.addScaledVector(_impUnit, dv);
      setAsteroidVel(a, _astVelA, spd, Rs);
    }
    if (tGain > 0) addAsteroidTorque(a, _impTorque, tGain);
    Sound.impact(fillSpatialOpt(a.mesh.position, mNorm, Math.max(4, dv * 6), { rubble: a.tier === 'big' || a.maxHp >= 3 }));
    spawnThermalFlash(_hitDirBuf, Math.max(0.36, ra * 0.62), 0.82, hitCol);
    _impBack.copy(hasImp ? _impUnit : a.dir).negate();
    // Ejeção reversa (DART) e desprendimento "rubble pile" em asteroides grandes
    emitEjectaPlume(_hitDirBuf, _impBack, _astVelA, ra, a.tier === 'big' || a.maxHp >= 3, a.hitCount);
  }
}
function hasHitSafe(flag, v) { return flag ? v : null; }

// fração (0..1) do trajeto p → p+d em que ele entra na esfera (c, r); -1 se não toca
const _sc = new T.Vector3(), _st = new T.Vector3(), _sr = new T.Vector3();
function segHit(p, d, c, r) {
  _sc.copy(c).sub(p);
  const L = d.lengthSq(), t = L > 1e-9 ? ctx.clamp(_sc.dot(d) / L, 0, 1) : 0;
  return _sc.addScaledVector(d, -t).lengthSq() < r * r ? t : -1;
}
function updateBullets(dt) {
  const hole = ctx.state.R * ctx.view.ns;
  const Rs = ctx.shellR();
  const bColorHex = bulletMat.color.getHex();
  for (let i = 0; i < BULLET_MAX; i++) {
    const b = bullets[i];
    if (!b.alive) continue;
    const bDiffFx = checkDiffCrossing(b, b.pos.length() / Rs, dt);
    const bSzMul = 1 + (DIFF_SHELL_CFG.shrinkFactor - 1) * bDiffFx;
    const bSpdMul = 1 + (DIFF_SHELL_CFG.speedBoost - 1) * bDiffFx;
    b.mesh.scale.setScalar(ctx.wscale() * ctx.objSizeF(b.mesh.position) * bSzMul);
    const d = _st.copy(b.vel).multiplyScalar(dt * ctx.slowF(b.pos) * bSpdMul);
    const kill = () => { b.alive = false; b.mesh.visible = false; };
    // o seu tiro intercepta o míssil teleguiado inimigo
    for (let j = 0; j < BOSS_BULLET_MAX && b.alive; j++) {
      const bb = bossBullets[j];
      if (!bb.alive || !bb.homing) continue;
      _sr.copy(b.vel).sub(bb.vel).multiplyScalar(dt);
      if (segHit(b.pos, _sr, bb.pos, 0.22 * ctx.wscale() + BULLET_HIT * ctx.wscale()) < 0) continue;
      kill(); bb.alive = false; bb.mesh.visible = false;
      const p = bb.pos;
      for (let k = 0; k < 14; k++) emitParticle(p.x, p.y, p.z, ctx.rnd(-5, 5), ctx.rnd(-3, 6), ctx.rnd(-5, 5), ctx.rnd(0.2, 0.5), ctx.rnd(0.7, 1.5), 1.0, 0.6, 0.25, 0.1, 1.6);
      Sound.pickup(ctx.panFromWorld(p));
    }
    if (!b.alive) continue;
    // o alvo mais próximo ao longo do trajeto
    let hit = -1, best = 2;
    if (ctx.isMpMatch && ctx.isMpMatch() && remoteShip.visible) {
      const tr = segHit(b.pos, d, remoteShip.position, 0.72 * ctx.wscale() + BULLET_HIT * ctx.wscale());
      if (tr >= 0) { best = tr; hit = -3; }
    }
    if (ctx.bossState.active) {
      const t = segHit(b.pos, d, bossShip.position, ctx.bossState.radius + BULLET_HIT * ctx.wscale());
      if (t >= 0 && t < best) { best = t; hit = -2; }
    }
    for (let j = asteroids.length - 1; j >= 0; j--) {
      const a = asteroids[j];
      if (a.grow < 0.35) continue;
      const aRadEff = ctx.astRadius(a) * 0.95;
      const t = segHit(b.pos, d, a.mesh.position, aRadEff + BULLET_HIT * ctx.wscale());
      if (t >= 0 && t < best) { best = t; hit = j; }
    }
    if (hit === -3) {
      kill();
      const rp = _hitSurface.copy(b.pos).addScaledVector(d, best);
      const localTeam = ship.userData.team === 'red' ? 'red' : 'blue';
      const localBlue = localTeam === 'blue';
      spawnThermalFlash(rp, 0.95 * ctx.wscale(), 0.78, bColorHex);
      for (let k = 0; k < 10; k++) {
        emitParticle(rp.x, rp.y, rp.z, ctx.rnd(-6, 6), ctx.rnd(-5, 6), ctx.rnd(-6, 6),
          ctx.rnd(0.14, 0.36), ctx.rnd(0.5, 1.2),
          localBlue ? 0.3 : 1.0, localBlue ? 0.85 : 0.35, localBlue ? 1.0 : 0.22, 0.1, 1.6);
      }
      Sound.hit(fillSpatialOpt(rp, 0.85, 16, { isHull: false }));
      if (ctx.onLocalMpEvent) {
        ctx.onLocalMpEvent('fx', {
          kind: 'hit',
          team: localTeam,
          p: [Math.round(rp.x * 100) / 100, Math.round(rp.y * 100) / 100, Math.round(rp.z * 100) / 100],
        });
      }
      continue;
    }
    if (hit === -2) {
      kill();
      const p = bossShip.position;
      hitBoss(2, p.x, p.y, p.z);   // par de tiros: o dano total por disparo continua 4
      continue;
    }
    if (hit >= 0) {
      kill();
      const a = asteroids[hit];
      const aR = Math.max(0.05, ctx.astRadius(a) * 0.95);
      computeSurfaceHit(b.pos, d, best, a.mesh.position, aR, _hitSurface);
      hitAsteroid(hit, _hitSurface.x, _hitSurface.y, _hitSurface.z, b.vel.x, b.vel.y, b.vel.z, 1.0, bColorHex);
      continue;
    }
    b.pos.add(d); b.mesh.position.copy(b.pos);
    b.range -= d.length();
    if (b.pos.length() < hole) ripple(b.pos, 0.4);
    if (b.range <= 0 || b.pos.length() < hole) kill();
  }
}


// anel de fótons fino e nítido, sempre de frente para a câmera (v18: alcance radial estendido e maior densidade no mesmo shader)
const photonRing = new T.Mesh(new T.RingGeometry(1.0, 2.55, 160, 1), new T.ShaderMaterial({
  uniforms: { uN: { value: new T.Vector3(0, 1, 0) }, uTime: diskMat.uniforms.uTime },
  vertexShader: 'varying vec2 vP; void main(){ vP = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `
    uniform vec3 uN; uniform float uTime; varying vec2 vP;
    float line(float x, float w){ return exp(-x*x/(w*w)); }
    void main(){
      float r = length(vP);
      float tip = length(uN.xy);   // 0 = disco visto de cima, 1 = visto de lado
      float along = abs(dot(vP / r, uN.xy / max(tip, 1e-4)));
      float g = mix(1.0, along * along, tip);
      float out2 = 2.28;   // aro externo estendido (mesma geometria única, sem overdraw extra)
      vec3 col = vec3(0.7, 1.0, 1.0) * line(r - 1.06, 0.022) * 1.2
        + vec3(0.05, 0.8, 0.9) * line(r - 1.13, 0.07) * 0.8
        + vec3(0.10, 0.75, 0.92) * line(r - 1.66, 0.035) * (0.25 + 0.75 * g)
        + vec3(1.0, 0.66, 0.34) * line(r - out2 + 0.11, 0.025) * (0.25 + 0.75 * g)
        + vec3(0.05, 0.65, 0.8) * line(r - out2, 0.06) * (0.2 + 0.8 * g);
      // camadas entre o centro negro e o aro externo (v18: raios mais densos em todo o raio ampliado)
      float a = atan(vP.y, vP.x);
      float u = (r - 1.08) / (out2 - 1.08);
      float band = smoothstep(0.0, 0.06, u) * (1.0 - smoothstep(0.92, 1.08, u));
      float wob = 1.4 * sin(a * 2.0 - uTime * 0.7) + 0.8 * sin(a * 5.0 + uTime * 0.4);
      float fine = pow(0.5 + 0.5 * sin(u * 340.0 + wob * 1.8), 3.0);
      float ultra = pow(0.5 + 0.5 * sin(u * 520.0 - wob * 1.2), 4.0);
      float wide = 0.5 + 0.5 * sin(u * 130.0 - wob * 0.7 + 1.3);
      vec3 lay = mix(vec3(0.02, 0.55, 0.72), vec3(1.0, 0.64, 0.32), smoothstep(0.70, 0.95, 0.5 + 0.5 * sin(u * 86.0 + 2.0)));
      lay = mix(lay, vec3(0.7, 1.0, 1.0), (fine * 0.55 + ultra * 0.45) * (1.0 - u * 0.75) * 0.62);
      col += lay * band * (0.14 + 0.62 * fine + 0.42 * ultra + 0.32 * wide) * (0.45 + 0.55 * g) * (1.0 - 0.25 * u);
      float v = max(u, 0.0);   // esmaecimento suave estendido até o raio externo
      col *= min(1.0, 0.32 + 0.9 * exp(-v * 1.55)) * (1.0 - 0.78 * smoothstep(0.68, 1.12, v));
      gl_FragColor = vec4(col, 1.0);
    }`,
  transparent: true, blending: T.AdditiveBlending, depthWrite: false, side: T.DoubleSide,
}));
photonRing.renderOrder = 7;
bh.add(photonRing);
const ringQ = new T.Quaternion();

/* ---------- bomba: casca elétrica que cresce a partir da nave e se dissipa ---------- */
let bombT0 = -99;
const bombMat = new T.ShaderMaterial({
  uniforms: { uU: { value: 0 }, uSeed: { value: 0 } },
  vertexShader: 'varying vec2 vP; void main(){ vP = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `
    uniform float uU; uniform float uSeed; varying vec2 vP;
    float h(vec3 p){ p = fract(p * 0.3183099 + vec3(0.1, 0.2, 0.3)); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
    float n(vec3 x){ vec3 i = floor(x), f = fract(x); f = f*f*(3.0-2.0*f);
      return mix(mix(mix(h(i), h(i+vec3(1,0,0)), f.x), mix(h(i+vec3(0,1,0)), h(i+vec3(1,1,0)), f.x), f.y),
                 mix(mix(h(i+vec3(0,0,1)), h(i+vec3(1,0,1)), f.x), mix(h(i+vec3(0,1,1)), h(i+vec3(1,1,1)), f.x), f.y), f.z); }
    float line(float x, float w){ return exp(-x*x/(w*w)); }
    // raios: filamentos finos onde o ruído cruza o meio; alongados no sentido radial e tortos por outro ruído
    float bolts(vec2 d, float r, float freq, float seed){
      vec3 q = vec3(d * freq, r * freq * 0.55 + seed);
      q += 0.9 * (vec3(n(q * 2.1), n(q * 2.1 + 7.3), n(q * 2.1 + 13.1)) - 0.5) + 0.35 * (vec3(n(q * 5.3), n(q * 5.3 + 3.1), n(q * 5.3 + 9.7)) - 0.5);
      return pow(1.0 - abs(n(q) * 2.0 - 1.0), 38.0);
    }
    void main(){
      float r = length(vP);                 // 1.0 = borda da casca
      if (r > 1.5 || r < 0.6) discard;
      vec2 d = vP / r;
      float x = r - 1.0;
      float reach = x > 0.0 ? exp(-x * 7.0) : exp(x * 8.0);
      float b = 0.0;                        // o cálculo pesado (raios) só onde eles aparecem, perto da borda
      if (reach > 0.07) b = bolts(d, r, 6.0, uSeed) + 0.7 * bolts(d, r, 12.0, uSeed * 1.7 + 4.0);
      float ring = line(x, 0.014) * 1.6 + line(x, 0.05) * 0.5;
      float glow = line(x, 0.16) * 0.22;
      float waves = line(x - 0.14, 0.014) * 0.3 + line(x - 0.25, 0.018) * 0.2 + line(x - 0.37, 0.022) * 0.12;
      vec3 blue = vec3(0.08, 0.6, 0.95), pale = vec3(0.8, 1.0, 1.0);
      vec3 col = pale * ring + blue * (glow + waves) + mix(blue, pale, reach) * b * reach * 3.0;
      float fade = pow(1.0 - uU, 1.3) * smoothstep(0.0, 0.06, uU);
      gl_FragColor = vec4(col * fade, 1.0);
    }`,
  transparent: true, blending: T.AdditiveBlending, depthWrite: false, depthTest: false, side: T.DoubleSide,
});
const bombShell = new T.Mesh(new T.PlaneGeometry(3.0, 3.0), bombMat);
bombShell.renderOrder = 20; bombShell.visible = false; bombShell.frustumCulled = false;
ctx.scene.add(bombShell);
let bombWarm = 3;                            // primeiros quadros do jogo: prepara o efeito (invisível) para a 1ª bomba não engasgar
function updateBombShell() {
  if (bombWarm > 0) {
    bombWarm--; bombShell.visible = true; bombMat.uniforms.uU.value = 0;   // força 0: não desenha nada
    bombShell.position.copy(ctx.camera.position).add(_rp.set(0, 0, -5).applyQuaternion(ctx.camera.quaternion));
    bombShell.quaternion.copy(ctx.camera.quaternion);
    return;
  }
  const u = (ctx.state.time - bombT0) / BOMB_FX_T;
  bombShell.visible = u >= 0 && u < 1 && (ctx.state.mode === 'playing' || ctx.state.mode === 'paused');
  if (!bombShell.visible) return;
  bombShell.position.copy(ship.position);                  // a casca acompanha a nave
  bombShell.quaternion.copy(ctx.camera.quaternion);            // a borda de uma esfera é sempre um círculo de frente
  // tamanho medido pela tela: o círculo aparece inteiro na primeira metade e depois passa das laterais
  const meia = ctx.camera.position.distanceTo(ship.position) * Math.tan(ctx.camera.fov * Math.PI / 360) * ctx.camera.aspect;   // meia largura visível
  const grow = 1 - Math.pow(1 - u, 1.6);
  bombShell.scale.setScalar(meia * (0.15 + 1.45 * grow));
  bombMat.uniforms.uU.value = u;
  bombMat.uniforms.uSeed.value = Math.floor(ctx.state.time * 16) * 0.37;   // os raios crepitam
}

/* ---------- ondinhas: o que cai no buraco negro faz o horizonte ondular, como uma gota na água ---------- */
const ripDir = Array.from({ length: RIP_N }, () => new T.Vector4(0, 0, 1, 99));   // direção do ponto de queda + idade
const ripAmp = new Float32Array(RIP_N), ripT0 = new Float32Array(RIP_N).fill(-99);
const ripMesh = new T.Mesh(new T.SphereGeometry(1.012, 48, 32), new T.ShaderMaterial({
  uniforms: { uHit: { value: ripDir }, uAmp: { value: ripAmp } },
  vertexShader: 'varying vec3 vP; varying vec3 vN; varying vec3 vV; void main(){ vP = position; vec4 mv = modelViewMatrix * vec4(position, 1.0); vN = normalMatrix * normal; vV = -mv.xyz; gl_Position = projectionMatrix * mv; }',
  fragmentShader: `
    uniform vec4 uHit[${RIP_N}]; uniform float uAmp[${RIP_N}];
    varying vec3 vP; varying vec3 vN; varying vec3 vV;
    void main(){
      vec3 P = normalize(vP), col = vec3(0.0);
      for (int i = 0; i < ${RIP_N}; i++) {
        float amp = uAmp[i]; if (amp <= 0.0) continue;
        float age = uHit[i].w;
        float d = acos(clamp(dot(P, uHit[i].xyz), -1.0, 1.0));
        float x = d - age * (0.32 + 0.12 * amp);                     // distância até a frente da onda (rad)
        float env = x > 0.0 ? exp(-x * x * 900.0) : exp(-x * x * 18.0);   // frente nítida, ondinhas atrás
        float wave = pow(max(0.0, cos(x * 26.0)), 3.0) * env;
        vec3 tint = mix(vec3(0.35, 0.95, 1.0), vec3(1.0, 0.62, 0.3), smoothstep(0.08, 0.3, -x));
        col += tint * wave * amp;
        col += vec3(0.7, 1.0, 1.0) * exp(-d * d * 500.0) * exp(-age * 7.0) * amp;   // o "ploc" no ponto de queda
      }
      float face = abs(dot(normalize(vN), normalize(vV)));
      gl_FragColor = vec4(col * 1.9 * (0.6 + 0.4 * face), 1.0);
    }`,
  transparent: true, blending: T.AdditiveBlending, depthWrite: false,
}));
ripMesh.renderOrder = 7.5;
ripMesh.visible = false;
bh.add(ripMesh);
const _rp = new T.Vector3();
const ripLife = (amp) => 1.2 + 0.8 * amp;
function ripple(pos, amp) {
  // ocupa o lugar da onda mais fraca no momento: poeira não apaga a onda de uma pedra grande
  let k = 0, low = Infinity;
  for (let i = 0; i < RIP_N; i++) {
    const v = ripAmp[i];
    if (v < low) { low = v; k = i; }
  }
  if (low > amp) return;
  bh.updateMatrixWorld();
  bh.worldToLocal(_rp.copy(pos)).normalize();
  ripDir[k].set(_rp.x, _rp.y, _rp.z, 0);
  ripT0[k] = ctx.state.time; ripAmp[k] = amp; ripMesh.userData['a' + k] = amp;
  ripMesh.visible = true;
}
function updateRipples() {
  let anyActive = false;
  for (let i = 0; i < RIP_N; i++) {
    const age = ctx.state.time - ripT0[i], a = ripMesh.userData['a' + i] || 0, u = a ? age / ripLife(a) : 1;
    ripDir[i].w = age;
    const val = u < 1 ? a * Math.pow(1 - u, 1.4) : 0;
    ripAmp[i] = val;
    if (val > 0.001) anyActive = true;
  }
  ripMesh.visible = anyActive;
}



  Object.assign(ctx, {
    SHELL_DEV,
    _v1,
    _v2,
    aimRange,
    applyShellDevHighlight,
    applyShellVisibility,
    applyShipTeamPalette,
    astInstMeshes,
    astShellWires,
    asteroids,
    bh,
    boltW,
    bombWave,
    bossBullets,
    bossShip,
    boundQuota,
    bullets,
    clearAsteroids,
    clearBoss,
    clearDust,
    clearParticles,
    clearPuffs,
    cockpitGroup: ship.userData.cockpitGroup,
    cockpitRig: ship.userData.cockpitRig,
    pilotExternalGroup: ship.userData.pilotExternalGroup,
    setPilotGender,
    updateCockpitRig,
    collideAsteroids,
    collideDust,
    consumeAsteroid,
    checkDiffCrossing,
    damageShip,
    decor,
    diffShellMat,
    diffShellMesh,
    dirAheadShip,
    disk,
    diskMat,
    dust,
    dustBurst,
    emitParticle,
    emitVacuumDust,
    fireBossBullet,
    fireBossSeeker,
    fireBullet,
    fireMissile,
    getAsteroidVel,
    getDiffDustCount,
    getGrainCount,
    getParticleCount,
    getVfxCounts,
    grains,
    halo,
    haloMat,
    hitAsteroid,
    hitBoss,
    holeShellWire,
    infallGeo,
    infallMat,
    limitMesh,
    limitWire,
    missiles,
    pMat,
    photon,
    photonRing,
    pilotAnchor: ship.userData.pilotAnchor,
    plist,
    populateDiffShellDust,
    remoteEngineGlows,
    remoteShip,
    removeAsteroid,
    reticle,
    reticleMat,
    rimMat,
    ripple,
    shellMesh,
    shellWire,
    shield,
    shieldGlow,
    shieldGlowMat,
    shieldImpactDir,
    shieldMat,
    ship,
    shipPxEl,
    spawnAsteroid,
    spawnBoss,
    spawnBound,
    spawnDiffShellDust,
    spawnDust,
    spawnGrains,
    spawnRadialAsteroid,
    spawnRemoteExplosion,
    spawnRemoteShot,
    spawnRockCollisionVfx,
    spawnShockwave,
    spawnThermalFlash,
    splitAsteroid,
    toggleHitShells,
    unbind,
    updateAsteroids,
    updateBombShell,
    updateBoss,
    updateBossBullets,
    updateBullets,
    updateDecor,
    updateDust,
    updateHitShells,
    updateMissiles,
    updateParticles,
    updatePlasmaExhaust,
    updateRipples,
    useBomb,
  });
  Object.defineProperty(ctx, 'bombFila', { enumerable: true, configurable: true, get: () => bombFila, set: (v) => { bombFila = v; } });
  Object.defineProperty(ctx, 'bombSom', { enumerable: true, configurable: true, get: () => bombSom, set: (v) => { bombSom = v; } });
  Object.defineProperty(ctx, 'engineGlows', { enumerable: true, configurable: true, get: () => engineGlows, set: (v) => { engineGlows = v; } });
  return ctx;
}
