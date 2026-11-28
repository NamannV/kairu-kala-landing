'use strict';

const http = require('http');
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const crypto = require('crypto');

const PORT = Number(process.env.PORT) || 3050;
const HOST = process.env.HOST || '0.0.0.0';
const ROOT_DIR = __dirname;
const PRIVATE_DIR = path.join(ROOT_DIR, 'private');
const SUBMISSIONS_FILE = path.join(PRIVATE_DIR, 'submissions.jsonl');
const SECRET_FILE = path.join(PRIVATE_DIR, '.token_secret');
const PDF_FILE = path.join(PRIVATE_DIR, 'Kairu-Kala-Work-Profile-2026.pdf');

const MAX_BODY_BYTES = 16 * 1024;
const TOKEN_TTL_MS = 24 * 60 * 60 * 1000;
const RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000;
const RATE_LIMIT_MAX = 20;

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.pdf': 'application/pdf',
};

const PUBLIC_PREFIXES = ['/css/', '/js/', '/assets/'];
const rateBuckets = new Map();

function ensureTokenSecret() {
  if (process.env.PROFILE_TOKEN_SECRET) {
    return process.env.PROFILE_TOKEN_SECRET;
  }
  fs.mkdirSync(PRIVATE_DIR, { recursive: true });
  try {
    const existing = fs.readFileSync(SECRET_FILE, 'utf8').trim();
    if (existing.length >= 32) return existing;
  } catch (_) {
    // Generate a new persistent secret below.
  }
  const secret = crypto.randomBytes(32).toString('hex');
  fs.writeFileSync(SECRET_FILE, secret, { mode: 0o600 });
  return secret;
}

const TOKEN_SECRET = ensureTokenSecret();

function getClientIp(req) {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.trim()) {
    return fwd.split(',')[0].trim();
  }
  return req.socket.remoteAddress || 'unknown';
}

function isRateLimited(ip) {
  const now = Date.now();
  const entry = rateBuckets.get(ip);
  if (!entry || now > entry.resetAt) {
    rateBuckets.set(ip, { count: 1, resetAt: now + RATE_LIMIT_WINDOW_MS });
    return false;
  }
  entry.count += 1;
  return entry.count > RATE_LIMIT_MAX;
}

function sendJson(res, statusCode, payload, extraHeaders = {}) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    ...extraHeaders,
  });
  res.end(body);
}

function cleanText(value) {
  if (typeof value !== 'string') return '';
  return value.replace(/[\u0000-\u001F\u007F]/g, '').trim();
}

function validateSubmission(raw) {
  const fields = {};
  const fullName = cleanText(raw.fullName);
  const email = cleanText(raw.email).toLowerCase();
  const organisation = cleanText(raw.organisation);

  if (!fullName) {
    fields.fullName = 'Please enter your full name.';
  } else if (fullName.length < 2 || fullName.length > 120) {
    fields.fullName = 'Full name must be between 2 and 120 characters.';
  }

  const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
  if (!email) {
    fields.email = 'Please enter your email address.';
  } else if (email.length > 254 || !emailPattern.test(email)) {
    fields.email = 'Please enter a valid email address.';
  }

  if (organisation.length > 150) {
    fields.organisation = 'Organisation must be 150 characters or fewer.';
  }

  if (Object.keys(fields).length > 0) {
    return { valid: false, fields };
  }

  return {
    valid: true,
    data: { fullName, email, organisation },
  };
}

function signDownloadToken(submissionId) {
  const payload = Buffer.from(
    JSON.stringify({
      id: submissionId,
      exp: Date.now() + TOKEN_TTL_MS,
    })
  ).toString('base64url');
  const sig = crypto
    .createHmac('sha256', TOKEN_SECRET)
    .update(payload)
    .digest('base64url');
  return `${payload}.${sig}`;
}

function verifyDownloadToken(token) {
  if (typeof token !== 'string' || !token.includes('.')) return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payloadB64, sigB64] = parts;
  if (!payloadB64 || !sigB64) return null;

  const expectedSig = crypto
    .createHmac('sha256', TOKEN_SECRET)
    .update(payloadB64)
    .digest('base64url');

  const sigBuf = Buffer.from(sigB64);
  const expectedBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expectedBuf.length) return null;
  if (!crypto.timingSafeEqual(sigBuf, expectedBuf)) return null;

  try {
    const parsed = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'));
    if (!parsed || typeof parsed.exp !== 'number' || Date.now() > parsed.exp) {
      return null;
    }
    return parsed;
  } catch (_) {
    return null;
  }
}

function readRequestBody(req) {
  return new Promise((resolve, reject) => {
    let total = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > MAX_BODY_BYTES) {
        reject(new Error('PAYLOAD_TOO_LARGE'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

async function handleProfileAccess(req, res) {
  const ip = getClientIp(req);
  if (isRateLimited(ip)) {
    return sendJson(res, 429, {
      ok: false,
      error: 'Too many requests. Please wait a few minutes and try again.',
    });
  }

  let rawText;
  try {
    rawText = await readRequestBody(req);
  } catch (err) {
    if (err.message === 'PAYLOAD_TOO_LARGE') {
      return sendJson(res, 413, { ok: false, error: 'Request payload is too large.' });
    }
    return sendJson(res, 400, { ok: false, error: 'Could not read request body.' });
  }

  let body = {};
  const contentType = (req.headers['content-type'] || '').toLowerCase();
  try {
    if (contentType.includes('application/json')) {
      body = JSON.parse(rawText || '{}');
    } else if (contentType.includes('application/x-www-form-urlencoded')) {
      body = Object.fromEntries(new URLSearchParams(rawText));
    } else {
      body = JSON.parse(rawText || '{}');
    }
  } catch (_) {
    return sendJson(res, 400, { ok: false, error: 'Invalid request format.' });
  }

  const check = validateSubmission(body);
  if (!check.valid) {
    return sendJson(res, 400, {
      ok: false,
      error: 'Please review the highlighted fields and try again.',
      fields: check.fields,
    });
  }

  const submissionId = crypto.randomUUID();
  const ipHash = crypto
    .createHmac('sha256', TOKEN_SECRET)
    .update(ip)
    .digest('hex')
    .slice(0, 16);

  const record = {
    id: submissionId,
    submittedAt: new Date().toISOString(),
    fullName: check.data.fullName,
    email: check.data.email,
    organisation: check.data.organisation || null,
    ipHash,
    userAgent: cleanText(req.headers['user-agent'] || '').slice(0, 200),
  };

  try {
    await fsp.mkdir(PRIVATE_DIR, { recursive: true });
    await fsp.appendFile(SUBMISSIONS_FILE, JSON.stringify(record) + '\n', {
      encoding: 'utf8',
      mode: 0o600,
    });
  } catch (err) {
    console.error('Failed to store submission:', err);
    return sendJson(res, 500, {
      ok: false,
      error: 'Unable to save your request right now. Please try again.',
    });
  }

  const token = signDownloadToken(submissionId);
  return sendJson(res, 200, {
    ok: true,
    message: `Thank you, ${check.data.fullName}. Your details have been received and the 2026 Work Profile PDF is now ready to download.`,
    downloadUrl: `/api/profile-pdf?token=${encodeURIComponent(token)}`,
  });
}

async function handleProfilePdf(req, res, urlObj) {
  const token = urlObj.searchParams.get('token');
  const verified = verifyDownloadToken(token);
  if (!verified) {
    return sendJson(res, 403, {
      ok: false,
      error: 'Access denied. Please submit the contact form to unlock the PDF.',
    });
  }

  let stat;
  try {
    stat = await fsp.stat(PDF_FILE);
  } catch (_) {
    return sendJson(res, 404, {
      ok: false,
      error: 'Profile PDF is currently unavailable.',
    });
  }

  res.writeHead(200, {
    'Content-Type': 'application/pdf',
    'Content-Disposition': 'attachment; filename="Kairu-Kala-Work-Profile-2026.pdf"',
    'Content-Length': stat.size,
    'Cache-Control': 'no-store',
    'X-Robots-Tag': 'noindex, nofollow',
    'X-Content-Type-Options': 'nosniff',
  });

  const stream = fs.createReadStream(PDF_FILE);
  stream.on('error', (err) => {
    console.error('PDF stream error:', err);
    if (!res.headersSent) {
      res.writeHead(500);
    }
    res.end();
  });
  stream.pipe(res);
}

async function serveFile(res, filePath, extraHeaders = {}) {
  try {
    const stat = await fsp.stat(filePath);
    if (!stat.isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('Not Found');
    }
    const ext = path.extname(filePath).toLowerCase();
    const contentType = MIME_TYPES[ext] || 'application/octet-stream';
    res.writeHead(200, {
      'Content-Type': contentType,
      'Content-Length': stat.size,
      'X-Content-Type-Options': 'nosniff',
      ...extraHeaders,
    });
    fs.createReadStream(filePath).pipe(res);
  } catch (_) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not Found');
  }
}

const server = http.createServer(async (req, res) => {
  const urlObj = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const pathname = decodeURIComponent(urlObj.pathname);

  if (req.method === 'POST' && pathname === '/api/profile-access') {
    return handleProfileAccess(req, res);
  }

  if (req.method === 'GET' && pathname === '/api/profile-pdf') {
    return handleProfilePdf(req, res, urlObj);
  }

  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end('Method Not Allowed');
  }

  if (pathname === '/' || pathname === '/index.html') {
    return serveFile(res, path.join(ROOT_DIR, 'index.html'));
  }

  if (pathname === '/profile' || pathname === '/profile/' || pathname === '/profile/index.html') {
    return serveFile(res, path.join(ROOT_DIR, 'profile', 'index.html'), {
      'X-Robots-Tag': 'noindex, nofollow',
    });
  }

  if (pathname === '/links' || pathname === '/links/' || pathname === '/links/index.html') {
    return serveFile(res, path.join(ROOT_DIR, 'links', 'index.html'), {
      'X-Robots-Tag': 'noindex, nofollow',
    });
  }

  const isPublicAsset = PUBLIC_PREFIXES.some((prefix) => pathname.startsWith(prefix));
  if (!isPublicAsset) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end('Not Found');
  }

  const resolved = path.resolve(ROOT_DIR, '.' + pathname);
  if (!resolved.startsWith(ROOT_DIR + path.sep)) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end('Forbidden');
  }

  return serveFile(res, resolved);
});

server.listen(PORT, HOST, () => {
  console.log(`Kairu Kala server listening on http://localhost:${PORT}`);
});
