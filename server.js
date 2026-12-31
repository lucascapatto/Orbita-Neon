// Servidor estático de produção (PWA / módulos ES) para Órbita Neon no Google Cloud Run.
// Serve apenas os arquivos permitidos da build de produção, sem dependências externas.

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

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
        sendJson(res, 200, { ok: true, label: 'PILOTO CONVIDADO' });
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

server.listen(PORT, HOST, () => {
  console.log(`Servidor Órbita Neon ouvindo em http://localhost:${PORT}`);
});

function shutdown(signal) {
  console.log(`Encerrando servidor Órbita Neon (${signal})...`);
  server.close(() => {
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 5000).unref();
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
