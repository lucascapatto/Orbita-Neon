// Servidor estático de produção (PWA / módulos ES) para Órbita Neon no Google Cloud Run.
// Serve apenas os arquivos permitidos da build de produção, sem dependências externas.

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';

const __filename = fileURLToPath(import.meta.url);
const ROOT_DIR = path.resolve(path.dirname(__filename));

const PORT = Number(process.env.PORT) || 8080;
const HOST = process.env.K_SERVICE ? '0.0.0.0' : '127.0.0.1';

// PINs permitidos via variável de ambiente (separados por vírgula), com fallback padrão
const RAW_PIN_LIST = (process.env.ORBITA_PIN_CODES || '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);
const VALID_PINS = RAW_PIN_LIST.length > 0 ? RAW_PIN_LIST : ['2027', '2026'];
const VALID_PIN_HASHES = VALID_PINS.map((pin) =>
  crypto.createHash('sha256').update(pin, 'utf8').digest()
);

/**
 * Compara o PIN recebido contra os hashes configurados em tempo constante (sem short-circuit).
 */
function verifyPinConstantTime(candidate) {
  if (typeof candidate !== 'string') return false;
  const trimmed = candidate.trim();
  if (trimmed.length === 0 || trimmed.length > 32) return false;
  const candBuf = crypto.createHash('sha256').update(trimmed, 'utf8').digest();
  let matched = 0;
  for (let i = 0; i < VALID_PIN_HASHES.length; i++) {
    matched |= crypto.timingSafeEqual(candBuf, VALID_PIN_HASHES[i]) ? 1 : 0;
  }
  return matched === 1;
}

// Arquivos exatos liberados na raiz
const ALLOWED_EXACT = new Map([
  ['/', 'index.html'],
  ['/index.html', 'index.html'],
  ['/manifest.json', 'manifest.json'],
  ['/service-worker.js', 'service-worker.js'],
  ['/favicon.ico', 'assets/icons/icon-192.png'],
  ['/.well-known/assetlinks.json', '.well-known/assetlinks.json'],
]);

// Diretórios estáticos liberados na produção
const ALLOWED_PREFIXES = ['/styles/', '/src/', '/vendor/', '/assets/'];

// Tipos MIME explícitos exigidos por módulos ES, áudio e PWA
const MIME_TYPES = new Map([
  ['.html', 'text/html; charset=utf-8'],
  ['.js', 'application/javascript; charset=utf-8'],
  ['.mjs', 'application/javascript; charset=utf-8'],
  ['.css', 'text/css; charset=utf-8'],
  ['.json', 'application/json; charset=utf-8'],
  ['.webmanifest', 'application/manifest+json; charset=utf-8'],
  ['.wav', 'audio/wav'],
  ['.mp3', 'audio/mpeg'],
  ['.png', 'image/png'],
  ['.svg', 'image/svg+xml'],
  ['.ico', 'image/x-icon'],
  ['.webp', 'image/webp'],
]);

/**
 * Define cabeçalhos padrão de segurança e suporte a Range.
 */
function baseHeaders() {
  return {
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Accept-Ranges': 'bytes',
  };
}

/**
 * Retorna o Content-Type correto para o arquivo resolvido.
 */
function getMimeType(relPath) {
  const baseName = path.basename(relPath).toLowerCase();
  if (baseName === 'manifest.json') {
    return 'application/manifest+json; charset=utf-8';
  }
  const ext = path.extname(baseName);
  return MIME_TYPES.get(ext) || 'application/octet-stream';
}

/**
 * Resolve o caminho da requisição contra a allowlist estrita de produção.
 * Retorna o caminho absoluto seguro ou null caso não seja permitido.
 */
function resolveAllowedFile(rawPathname) {
  let pathname;
  try {
    pathname = decodeURIComponent(rawPathname);
  } catch {
    return null;
  }

  // Rejeita caracteres nulos, barras invertidas ou tentativas de path traversal
  if (pathname.includes('\0') || pathname.includes('\\') || pathname.includes('..')) {
    return null;
  }

  if (ALLOWED_EXACT.has(pathname)) {
    const rel = ALLOWED_EXACT.get(pathname);
    return { absPath: path.resolve(ROOT_DIR, rel), relPath: rel, requestPath: pathname };
  }

  const matchedPrefix = ALLOWED_PREFIXES.find((prefix) => pathname.startsWith(prefix));
  if (!matchedPrefix) {
    return null;
  }

  const rel = pathname.slice(1);
  const allowedDir = path.resolve(ROOT_DIR, matchedPrefix.slice(1));
  const candidate = path.resolve(ROOT_DIR, rel);
  const relFromAllowed = path.relative(allowedDir, candidate);

  if (!relFromAllowed || relFromAllowed.startsWith('..') || path.isAbsolute(relFromAllowed)) {
    return null;
  }

  return { absPath: candidate, relPath: rel, requestPath: pathname };
}

/**
 * Define Cache-Control e cabeçalhos PWA conforme o recurso solicitado.
 */
function getCacheHeaders(requestPath) {
  if (requestPath === '/service-worker.js') {
    return {
      'Cache-Control': 'no-cache',
      'Service-Worker-Allowed': '/',
    };
  }
  if (
    requestPath === '/' ||
    requestPath === '/index.html' ||
    requestPath === '/manifest.json' ||
    requestPath === '/.well-known/assetlinks.json' ||
    requestPath.startsWith('/styles/') ||
    requestPath.startsWith('/src/')
  ) {
    return {
      'Cache-Control': 'no-cache',
    };
  }
  return {
    'Cache-Control': 'public, max-age=3600',
  };
}

/**
 * Responde com texto simples de forma padronizada.
 */
function sendText(res, statusCode, body, extraHeaders = {}, isHead = false) {
  const payload = Buffer.from(body, 'utf8');
  res.writeHead(statusCode, {
    ...baseHeaders(),
    'Content-Type': 'text/plain; charset=utf-8',
    'Content-Length': String(payload.length),
    ...extraHeaders,
  });
  if (isHead) {
    res.end();
    return;
  }
  res.end(payload);
}

/**
 * Interpreta um único intervalo HTTP Range (ex.: bytes=0-1023) para streaming de áudio/assets.
 */
function parseSingleRange(rangeHeader, fileSize) {
  if (!rangeHeader || !rangeHeader.startsWith('bytes=')) {
    return null;
  }
  const spec = rangeHeader.slice(6).trim();
  // Ignora múltiplos intervalos simultâneos e trata apenas byte-range simples
  if (spec.includes(',')) {
    return null;
  }
  const match = /^(\d*)-(\d*)$/.exec(spec);
  if (!match) {
    return { invalid: true };
  }
  const [, startStr, endStr] = match;
  if (startStr === '' && endStr === '') {
    return { invalid: true };
  }

  let start;
  let end;
  if (startStr === '') {
    const suffixLength = Number(endStr);
    if (!Number.isSafeInteger(suffixLength) || suffixLength <= 0 || fileSize === 0) {
      return { invalid: true };
    }
    start = Math.max(0, fileSize - suffixLength);
    end = fileSize - 1;
  } else {
    start = Number(startStr);
    end = endStr === '' ? fileSize - 1 : Number(endStr);
    if (
      !Number.isSafeInteger(start) ||
      !Number.isSafeInteger(end) ||
      start < 0 ||
      end < start ||
      start >= fileSize
    ) {
      return { invalid: true };
    }
    end = Math.min(end, fileSize - 1);
  }

  return { start, end };
}

/**
 * Responde com JSON sem cache (ex.: rotas de autenticação por PIN).
 */
function sendJson(res, statusCode, data, extraHeaders = {}, isHead = false) {
  const payload = Buffer.from(JSON.stringify(data), 'utf8');
  res.writeHead(statusCode, {
    ...baseHeaders(),
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Content-Length': String(payload.length),
    ...extraHeaders,
  });
  if (isHead) {
    res.end();
    return;
  }
  res.end(payload);
}

const MAX_PIN_BODY_BYTES = 512;

const server = http.createServer((req, res) => {
  const method = req.method || 'GET';
  const isHead = method === 'HEAD';

  let url;
  try {
    url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  } catch {
    sendText(res, 400, 'Bad Request', {}, isHead);
    return;
  }

  // Validação sigilosa de PIN no servidor (nunca exposta no cliente)
  if (method === 'POST' && url.pathname === '/api/pin-login') {
    let totalBytes = 0;
    const chunks = [];
    let aborted = false;

    req.on('data', (chunk) => {
      if (aborted) return;
      totalBytes += chunk.length;
      if (totalBytes > MAX_PIN_BODY_BYTES) {
        aborted = true;
        sendJson(res, 413, { ok: false });
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });

    req.on('error', () => {
      if (!aborted && !res.headersSent) {
        aborted = true;
        sendJson(res, 400, { ok: false });
      }
    });

    req.on('end', () => {
      if (aborted || res.headersSent) return;
      let parsed = null;
      try {
        parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      } catch {
        sendJson(res, 401, { ok: false });
        return;
      }
      const pin = parsed && typeof parsed.pin === 'string' ? parsed.pin.trim() : '';
      if (verifyPinConstantTime(pin)) {
        const suffix = crypto.randomBytes(1).toString('hex').toUpperCase();
        sendJson(res, 200, { ok: true, label: 'PILOTO CONVIDADO', sessionTag: `PILOTO #${suffix}` });
      } else {
        sendJson(res, 401, { ok: false });
      }
    });
    return;
  }

  if (method !== 'GET' && method !== 'HEAD') {
    sendText(res, 405, 'Method Not Allowed', { Allow: 'GET, HEAD, POST' }, false);
    return;
  }

  // Endpoint leve de health check
  if (url.pathname === '/healthz') {
    sendText(res, 200, 'ok', { 'Cache-Control': 'no-store' }, isHead);
    return;
  }

  // Detecta presença de avatares opcionais (pilot_m.webp / pilot_f.webp) sem 404 no cliente
  if (url.pathname === '/api/avatars') {
    const avatarsDir = path.join(ROOT_DIR, 'assets', 'avatars');
    const payload = Buffer.from(
      JSON.stringify({
        M: fs.existsSync(path.join(avatarsDir, 'pilot_m.webp')),
        F: fs.existsSync(path.join(avatarsDir, 'pilot_f.webp')),
      }),
      'utf8'
    );
    res.writeHead(200, {
      ...baseHeaders(),
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-cache',
      'Content-Length': String(payload.length),
    });
    if (isHead) {
      res.end();
      return;
    }
    res.end(payload);
    return;
  }

  const resolved = resolveAllowedFile(url.pathname);
  if (!resolved) {
    sendText(res, 404, 'Not Found', { 'Cache-Control': 'no-store' }, isHead);
    return;
  }

  fs.stat(resolved.absPath, (err, stat) => {
    if (err || !stat.isFile()) {
      sendText(res, 404, 'Not Found', { 'Cache-Control': 'no-store' }, isHead);
      return;
    }

    const headers = {
      ...baseHeaders(),
      ...getCacheHeaders(resolved.requestPath),
      'Content-Type': getMimeType(resolved.relPath),
    };

    const parsedRange = parseSingleRange(req.headers.range, stat.size);
    if (parsedRange && parsedRange.invalid) {
      res.writeHead(416, {
        ...headers,
        'Content-Range': `bytes */${stat.size}`,
      });
      res.end();
      return;
    }

    if (parsedRange) {
      const chunkSize = parsedRange.end - parsedRange.start + 1;
      res.writeHead(206, {
        ...headers,
        'Content-Range': `bytes ${parsedRange.start}-${parsedRange.end}/${stat.size}`,
        'Content-Length': String(chunkSize),
      });
      if (isHead) {
        res.end();
        return;
      }
      const stream = fs.createReadStream(resolved.absPath, {
        start: parsedRange.start,
        end: parsedRange.end,
      });
      stream.on('error', () => {
        if (!res.headersSent) {
          sendText(res, 500, 'Internal Server Error', {}, false);
        } else {
          res.destroy();
        }
      });
      stream.pipe(res);
      return;
    }

    res.writeHead(200, {
      ...headers,
      'Content-Length': String(stat.size),
    });
    if (isHead) {
      res.end();
      return;
    }

    const stream = fs.createReadStream(resolved.absPath);
    stream.on('error', () => {
      if (!res.headersSent) {
        sendText(res, 500, 'Internal Server Error', {}, false);
      } else {
        res.destroy();
      }
    });
    stream.pipe(res);
  });
});

/* ---------- Servidor WebSocket de salas Multiplayer (limite estrito: 2 jogadores) ---------- */
const MAX_PLAYERS = 2;
const ROOM_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const ALLOWED_MP_EVENTS = new Set(['fire', 'missile', 'bomb', 'hit', 'fx', 'damage', 'gameover']);
const rooms = new Map();
const wsMeta = new WeakMap();

function makeRoomCode() {
  for (let tries = 0; tries < 64; tries++) {
    let code = '';
    const bytes = crypto.randomBytes(4);
    for (let i = 0; i < 4; i++) {
      code += ROOM_ALPHABET[bytes[i] % ROOM_ALPHABET.length];
    }
    if (!rooms.has(code) && !VALID_PINS.includes(code)) return code;
  }
  return crypto.randomBytes(2).toString('hex').toUpperCase();
}

function makeShortSessionTag() {
  return `PILOTO #${crypto.randomBytes(1).toString('hex').toUpperCase()}`;
}

function sanitizePilotName(rawName, existingNames) {
  let clean = typeof rawName === 'string'
    ? rawName.replace(/[\r\n\t]/g, ' ').trim().slice(0, 24)
    : '';
  // Evita expor valores de PIN no nome exibido
  for (const p of VALID_PINS) {
    if (clean.includes(p)) clean = '';
  }
  if (!clean || clean === 'PILOTO CONVIDADO' || clean === 'PILOTO') {
    for (let i = 0; i < 16; i++) {
      const candidate = makeShortSessionTag();
      if (!existingNames || !existingNames.has(candidate)) return candidate;
    }
    return makeShortSessionTag();
  }
  if (existingNames && existingNames.has(clean)) {
    return `${clean.slice(0, 19)} #${crypto.randomBytes(1).toString('hex').toUpperCase()}`;
  }
  return clean;
}

function wsSend(ws, obj) {
  if (!ws || ws.readyState !== 1) return;
  try {
    ws.send(JSON.stringify(obj));
  } catch {}
}

function serializePlayers(room) {
  const out = [];
  for (const p of room.players.values()) {
    out.push({ slot: p.slot, name: p.name, gender: p.gender });
  }
  out.sort((a, b) => (a.slot < b.slot ? -1 : 1));
  return out;
}

function removeFromRoom(ws) {
  const meta = wsMeta.get(ws);
  if (!meta || !meta.roomCode) return;
  const room = rooms.get(meta.roomCode);
  const leftSlot = meta.slot;
  meta.roomCode = '';
  meta.slot = '';
  if (!room) return;

  const leftPlayer = room.players.get(leftSlot);
  if (!leftPlayer || leftPlayer.ws !== ws) return;
  room.players.delete(leftSlot);

  if (room.players.size === 0) {
    rooms.delete(room.code);
    return;
  }

  // Promove o jogador restante a host e notifica saída
  const [remaining] = room.players.values();
  room.hostSlot = remaining.slot;
  room.started = false;
  const players = serializePlayers(room);
  wsSend(remaining.ws, {
    t: 'peer_left',
    code: room.code,
    leftSlot,
    leftName: leftPlayer.name,
    hostSlot: room.hostSlot,
    players,
  });
  wsSend(remaining.ws, {
    t: 'room_update',
    code: room.code,
    hostSlot: room.hostSlot,
    started: false,
    max: MAX_PLAYERS,
    players,
  });
}

function isNumArr(arr, len) {
  if (!Array.isArray(arr) || arr.length !== len) return false;
  for (let i = 0; i < len; i++) {
    if (typeof arr[i] !== 'number' || !Number.isFinite(arr[i])) return false;
  }
  return true;
}

const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 4096 });

wss.on('connection', (ws) => {
  wsMeta.set(ws, { roomCode: '', slot: '', isAlive: true });

  ws.on('pong', () => {
    const m = wsMeta.get(ws);
    if (m) m.isAlive = true;
  });

  ws.on('message', (raw) => {
    let msg;
    try {
      msg = JSON.parse(raw.toString('utf8'));
    } catch {
      wsSend(ws, { t: 'error', code: 'BAD_JSON', msg: 'Mensagem inválida.' });
      return;
    }
    if (!msg || typeof msg !== 'object') return;
    const meta = wsMeta.get(ws);
    if (!meta) return;

    switch (msg.t) {
      case 'create': {
        removeFromRoom(ws);
        const code = makeRoomCode();
        const name = sanitizePilotName(msg.name, null);
        const gender = msg.gender === 'F' ? 'F' : 'M';
        const room = {
          code,
          hostSlot: 'P1',
          started: false,
          seed: 0,
          createdAt: Date.now(),
          players: new Map(),
        };
        room.players.set('P1', { ws, slot: 'P1', name, gender });
        rooms.set(code, room);
        meta.roomCode = code;
        meta.slot = 'P1';
        wsSend(ws, {
          t: 'room_created',
          code,
          slot: 'P1',
          hostSlot: 'P1',
          started: false,
          max: MAX_PLAYERS,
          players: serializePlayers(room),
        });
        break;
      }

      case 'join': {
        const code = typeof msg.code === 'string' ? msg.code.trim().toUpperCase().slice(0, 4) : '';
        const room = rooms.get(code);
        if (!room) {
          wsSend(ws, { t: 'error', code: 'NOT_FOUND', msg: 'Sala não encontrada' });
          return;
        }
        // Permite reentrar se já for o mesmo socket
        if (meta.roomCode === code) {
          wsSend(ws, {
            t: 'room_joined',
            code: room.code,
            slot: meta.slot,
            hostSlot: room.hostSlot,
            started: room.started,
            max: MAX_PLAYERS,
            players: serializePlayers(room),
          });
          return;
        }
        if (room.players.size >= MAX_PLAYERS) {
          wsSend(ws, { t: 'error', code: 'ROOM_FULL', msg: 'Sala cheia (2/2)' });
          return;
        }
        removeFromRoom(ws);
        const slot = room.players.has('P1') ? 'P2' : 'P1';
        const existingNames = new Set(Array.from(room.players.values(), (p) => p.name));
        const name = sanitizePilotName(msg.name, existingNames);
        const gender = msg.gender === 'F' ? 'F' : 'M';
        room.players.set(slot, { ws, slot, name, gender });
        meta.roomCode = room.code;
        meta.slot = slot;

        const players = serializePlayers(room);
        wsSend(ws, {
          t: 'room_joined',
          code: room.code,
          slot,
          hostSlot: room.hostSlot,
          started: room.started,
          max: MAX_PLAYERS,
          players,
        });
        for (const p of room.players.values()) {
          if (p.ws !== ws) {
            wsSend(p.ws, {
              t: 'room_update',
              code: room.code,
              hostSlot: room.hostSlot,
              started: room.started,
              max: MAX_PLAYERS,
              players,
            });
          }
        }
        break;
      }

      case 'start': {
        const room = meta.roomCode ? rooms.get(meta.roomCode) : null;
        if (!room || meta.slot !== room.hostSlot) return;
        if (room.players.size < MAX_PLAYERS) {
          wsSend(ws, { t: 'error', code: 'NEED_PLAYER', msg: 'Aguardando 2º jogador (1/2)' });
          return;
        }
        room.started = true;
        room.ended = false;
        room.rematchVotes = new Set();
        room.seed = Date.now() & 0xffff;
        const players = serializePlayers(room);
        for (const p of room.players.values()) {
          wsSend(p.ws, { t: 'match_start', code: room.code, seed: room.seed, players });
        }
        break;
      }

      case 'rematch': {
        const room = meta.roomCode ? rooms.get(meta.roomCode) : null;
        if (!room) return;
        if (room.players.size < MAX_PLAYERS) {
          wsSend(ws, { t: 'error', code: 'NEED_PLAYER', msg: 'Aguardando 2º jogador (1/2)' });
          return;
        }
        if (!room.rematchVotes) room.rematchVotes = new Set();
        room.rematchVotes.add(meta.slot);
        if (room.rematchVotes.size >= MAX_PLAYERS) {
          room.rematchVotes.clear();
          room.started = true;
          room.ended = false;
          room.seed = Date.now() & 0xffff;
          const players = serializePlayers(room);
          for (const p of room.players.values()) {
            wsSend(p.ws, { t: 'match_start', code: room.code, seed: room.seed, rematch: true, players });
          }
        } else {
          for (const p of room.players.values()) {
            wsSend(p.ws, { t: 'rematch_status', code: room.code, ready: Array.from(room.rematchVotes) });
          }
        }
        break;
      }

      case 'state': {
        const room = meta.roomCode ? rooms.get(meta.roomCode) : null;
        if (!room || !room.started || room.ended) return;
        if (!isNumArr(msg.p, 3) || !isNumArr(msg.q, 4)) return;
        const v = typeof msg.v === 'number' && Number.isFinite(msg.v) ? msg.v : 0;
        const h = typeof msg.h === 'number' && Number.isFinite(msg.h) ? Math.max(0, Math.min(100, msg.h)) : 100;
        const n = typeof msg.n === 'number' && Number.isFinite(msg.n) ? Math.max(0, Math.min(100, msg.n)) : 100;
        const s = typeof msg.s === 'number' && Number.isFinite(msg.s) ? Math.max(0, Math.min(999999, msg.s)) : 0;
        const f = msg.f ? 1 : 0;
        const out = { t: 'peer_state', from: meta.slot, p: msg.p, q: msg.q, v, h, n, s, f };
        for (const p of room.players.values()) {
          if (p.ws !== ws) wsSend(p.ws, out);
        }
        break;
      }

      case 'event': {
        const room = meta.roomCode ? rooms.get(meta.roomCode) : null;
        if (!room || !room.started) return;
        if (typeof msg.ev !== 'string' || !ALLOWED_MP_EVENTS.has(msg.ev)) return;
        if (msg.ev === 'gameover') {
          if (room.ended) return;
          room.ended = true;
          room.rematchVotes = new Set();
        }
        const out = { t: 'peer_event', from: meta.slot, ev: msg.ev, d: msg.d === undefined ? null : msg.d };
        for (const p of room.players.values()) {
          if (p.ws !== ws) wsSend(p.ws, out);
        }
        break;
      }

      case 'leave': {
        removeFromRoom(ws);
        break;
      }

      default:
        break;
    }
  });

  ws.on('close', () => removeFromRoom(ws));
  ws.on('error', () => removeFromRoom(ws));
});

const heartbeat = setInterval(() => {
  for (const ws of wss.clients) {
    const m = wsMeta.get(ws);
    if (!m) continue;
    if (!m.isAlive) {
      removeFromRoom(ws);
      ws.terminate();
      continue;
    }
    m.isAlive = false;
    try { ws.ping(); } catch {}
  }
}, 25000);
heartbeat.unref();

server.listen(PORT, HOST, () => {
  console.log(`Servidor Órbita Neon ouvindo em http://localhost:${PORT}`);
});

function shutdown(signal) {
  console.log(`Encerrando servidor Órbita Neon (${signal})...`);
  clearInterval(heartbeat);
  try { wss.close(); } catch {}
  server.close(() => {
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 5000).unref();
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
