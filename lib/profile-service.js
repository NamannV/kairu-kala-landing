'use strict';

const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const crypto = require('crypto');

const ROOT_DIR = path.resolve(__dirname, '..');
const PRIVATE_DIR = path.join(ROOT_DIR, 'private');
const SUBMISSIONS_FILE = path.join(PRIVATE_DIR, 'submissions.jsonl');
const SECRET_FILE = path.join(PRIVATE_DIR, '.token_secret');
const LOCAL_PDF_FILE = path.join(PRIVATE_DIR, 'Kairu-Kala-Work-Profile-2026.pdf');

const MAX_BODY_BYTES = 16 * 1024;
const TOKEN_TTL_MS = 24 * 60 * 60 * 1000;
const RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000;
const RATE_LIMIT_MAX = 20;

const rateBuckets = new Map();
let cachedLocalSecret = null;

function isServerlessRuntime() {
  return Boolean(
    process.env.VERCEL ||
      process.env.VERCEL_ENV ||
      process.env.AWS_LAMBDA_FUNCTION_NAME ||
      process.env.NODE_ENV === 'production'
  );
}

function getTokenSecret() {
  const envSecret = (process.env.PROFILE_TOKEN_SECRET || '').trim();
  if (envSecret) {
    if (envSecret.length < 32) {
      throw new Error(
        'PROFILE_TOKEN_SECRET must be at least 32 characters long.'
      );
    }
    return envSecret;
  }

  if (isServerlessRuntime()) {
    throw new Error(
      'Missing PROFILE_TOKEN_SECRET environment variable in serverless/production environment.'
    );
  }

  if (cachedLocalSecret) {
    return cachedLocalSecret;
  }

  fs.mkdirSync(PRIVATE_DIR, { recursive: true });
  try {
    const existing = fs.readFileSync(SECRET_FILE, 'utf8').trim();
    if (existing.length >= 32) {
      cachedLocalSecret = existing;
      return cachedLocalSecret;
    }
  } catch (_) {
    // Generate a persistent local development secret below.
  }

  const secret = crypto.randomBytes(32).toString('hex');
  fs.writeFileSync(SECRET_FILE, secret, { mode: 0o600 });
  cachedLocalSecret = secret;
  return cachedLocalSecret;
}

function getClientIp(req) {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.trim()) {
    return fwd.split(',')[0].trim();
  }
  return (req.socket && req.socket.remoteAddress) || 'unknown';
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

function signDownloadToken(submissionId, secret) {
  const payload = Buffer.from(
    JSON.stringify({
      id: submissionId,
      exp: Date.now() + TOKEN_TTL_MS,
    })
  ).toString('base64url');
  const sig = crypto
    .createHmac('sha256', secret)
    .update(payload)
    .digest('base64url');
  return `${payload}.${sig}`;
}

function verifyDownloadToken(token, secret) {
  if (typeof token !== 'string' || !token.includes('.')) return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payloadB64, sigB64] = parts;
  if (!payloadB64 || !sigB64) return null;

  const expectedSig = crypto
    .createHmac('sha256', secret)
    .update(payloadB64)
    .digest('base64url');

  const sigBuf = Buffer.from(sigB64);
  const expectedBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expectedBuf.length) return null;
  if (!crypto.timingSafeEqual(sigBuf, expectedBuf)) return null;

  try {
    const parsed = JSON.parse(
      Buffer.from(payloadB64, 'base64url').toString('utf8')
    );
    if (!parsed || typeof parsed.exp !== 'number' || Date.now() > parsed.exp) {
      return null;
    }
    return parsed;
  } catch (_) {
    return null;
  }
}

function readRequestBody(req) {
  if (req.body !== undefined) {
    if (typeof req.body === 'string') return Promise.resolve(req.body);
    return Promise.resolve(JSON.stringify(req.body));
  }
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

async function storeSubmission(record) {
  // 1. Supabase REST API (recommended for Vercel)
  const supabaseUrl = (process.env.SUPABASE_URL || '').trim().replace(/\/+$/, '');
  const supabaseKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  if (supabaseUrl && supabaseKey) {
    const table = (process.env.SUPABASE_SUBMISSIONS_TABLE || 'profile_submissions').trim();
    const res = await fetch(`${supabaseUrl}/rest/v1/${encodeURIComponent(table)}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: supabaseKey,
        Authorization: `Bearer ${supabaseKey}`,
        Prefer: 'return=minimal',
      },
      body: JSON.stringify({
        id: record.id,
        submitted_at: record.submittedAt,
        full_name: record.fullName,
        email: record.email,
        organisation: record.organisation,
        ip_hash: record.ipHash,
        user_agent: record.userAgent,
      }),
    });
    if (!res.ok) {
      const detail = await res.text().catch(() => '');
      throw new Error(`Supabase storage failed (${res.status}): ${detail}`);
    }
    return;
  }

  // 2. Generic Webhook (e.g. Google Apps Script, Make, Zapier, custom API)
  const webhookUrl = (process.env.SUBMISSIONS_WEBHOOK_URL || '').trim();
  if (webhookUrl) {
    const headers = { 'Content-Type': 'application/json' };
    const webhookToken = (process.env.SUBMISSIONS_WEBHOOK_TOKEN || '').trim();
    if (webhookToken) {
      headers.Authorization = `Bearer ${webhookToken}`;
    }
    const res = await fetch(webhookUrl, {
      method: 'POST',
      headers,
      body: JSON.stringify(record),
    });
    if (!res.ok) {
      throw new Error(`Webhook storage failed (${res.status})`);
    }
    return;
  }

  // 3. Upstash Redis REST API
  const upstashUrl = (process.env.UPSTASH_REDIS_REST_URL || '').trim().replace(/\/+$/, '');
  const upstashToken = (process.env.UPSTASH_REDIS_REST_TOKEN || '').trim();
  if (upstashUrl && upstashToken) {
    const res = await fetch(`${upstashUrl}/rpush/profile_submissions`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${upstashToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify([JSON.stringify(record)]),
    });
    if (!res.ok) {
      throw new Error(`Upstash storage failed (${res.status})`);
    }
    return;
  }

  // 4. Local development filesystem fallback (never used on Vercel/production)
  if (!isServerlessRuntime()) {
    await fsp.mkdir(PRIVATE_DIR, { recursive: true });
    await fsp.appendFile(SUBMISSIONS_FILE, JSON.stringify(record) + '\n', {
      encoding: 'utf8',
      mode: 0o600,
    });
    return;
  }

  // 5. Optional explicit preview-only log fallback
  if (process.env.ALLOW_LOG_ONLY_SUBMISSIONS === 'true') {
    console.log('[profile-submission]', JSON.stringify(record));
    return;
  }

  throw new Error(
    'No persistent submission storage configured. Set SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY, SUBMISSIONS_WEBHOOK_URL, or UPSTASH_REDIS_REST_URL.'
  );
}

async function handleProfileAccess(req, res) {
  if (req.method !== 'POST') {
    return sendJson(res, 405, { ok: false, error: 'Method Not Allowed' });
  }

  let secret;
  try {
    secret = getTokenSecret();
  } catch (err) {
    console.error('Token secret configuration error:', err.message);
    return sendJson(res, 500, {
      ok: false,
      error: 'Server configuration error. Please contact the site administrator.',
    });
  }

  const ip = getClientIp(req);
  if (isRateLimited(ip)) {
    return sendJson(res, 429, {
      ok: false,
      error: 'Too many requests. Please wait a few minutes and try again.',
    });
  }

  let body = {};
  try {
    if (req.body && typeof req.body === 'object' && !Buffer.isBuffer(req.body)) {
      body = req.body;
    } else {
      const rawText = await readRequestBody(req);
      const contentType = (req.headers['content-type'] || '').toLowerCase();
      if (contentType.includes('application/x-www-form-urlencoded')) {
        body = Object.fromEntries(new URLSearchParams(rawText));
      } else {
        body = JSON.parse(rawText || '{}');
      }
    }
  } catch (err) {
    if (err.message === 'PAYLOAD_TOO_LARGE') {
      return sendJson(res, 413, { ok: false, error: 'Request payload is too large.' });
    }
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
    .createHmac('sha256', secret)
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
    await storeSubmission(record);
  } catch (err) {
    console.error('Failed to store submission:', err.message);
    return sendJson(res, 500, {
      ok: false,
      error: 'Unable to save your request right now. Please try again.',
    });
  }

  const token = signDownloadToken(submissionId, secret);
  return sendJson(res, 200, {
    ok: true,
    message: `Thank you, ${check.data.fullName}. Your details have been received and the 2026 Work Profile PDF is now ready to download.`,
    downloadUrl: `/api/profile-pdf?token=${encodeURIComponent(token)}`,
  });
}

async function handleProfilePdf(req, res, urlObj) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    return sendJson(res, 405, { ok: false, error: 'Method Not Allowed' });
  }

  let secret;
  try {
    secret = getTokenSecret();
  } catch (err) {
    console.error('Token secret configuration error:', err.message);
    return sendJson(res, 500, {
      ok: false,
      error: 'Server configuration error. Please contact the site administrator.',
    });
  }

  const parsedUrl =
    urlObj || new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const token = parsedUrl.searchParams.get('token');
  const verified = verifyDownloadToken(token, secret);
  if (!verified) {
    return sendJson(res, 403, {
      ok: false,
      error: 'Access denied. Please submit the contact form to unlock the PDF.',
    });
  }

  const remotePdfUrl = (process.env.PROFILE_PDF_URL || '').trim();
  if (remotePdfUrl) {
    try {
      const headers = {};
      const authToken = (process.env.PROFILE_PDF_AUTH_TOKEN || '').trim();
      if (authToken) {
        headers.Authorization = `Bearer ${authToken}`;
      }
      const upstream = await fetch(remotePdfUrl, { headers });
      if (!upstream.ok) {
        throw new Error(`Upstream PDF fetch failed with status ${upstream.status}`);
      }
      const arrayBuf = await upstream.arrayBuffer();
      const buf = Buffer.from(arrayBuf);
      res.writeHead(200, {
        'Content-Type': 'application/pdf',
        'Content-Disposition':
          'attachment; filename="Kairu-Kala-Work-Profile-2026.pdf"',
        'Content-Length': buf.length,
        'Cache-Control': 'no-store',
        'X-Robots-Tag': 'noindex, nofollow',
        'X-Content-Type-Options': 'nosniff',
      });
      return res.end(req.method === 'HEAD' ? undefined : buf);
    } catch (err) {
      console.error('Remote PDF retrieval error:', err.message);
      return sendJson(res, 502, {
        ok: false,
        error: 'Profile PDF is temporarily unavailable.',
      });
    }
  }

  if (!isServerlessRuntime()) {
    let stat;
    try {
      stat = await fsp.stat(LOCAL_PDF_FILE);
    } catch (_) {
      return sendJson(res, 404, {
        ok: false,
        error: 'Profile PDF is currently unavailable.',
      });
    }

    res.writeHead(200, {
      'Content-Type': 'application/pdf',
      'Content-Disposition':
        'attachment; filename="Kairu-Kala-Work-Profile-2026.pdf"',
      'Content-Length': stat.size,
      'Cache-Control': 'no-store',
      'X-Robots-Tag': 'noindex, nofollow',
      'X-Content-Type-Options': 'nosniff',
    });

    if (req.method === 'HEAD') {
      return res.end();
    }

    const stream = fs.createReadStream(LOCAL_PDF_FILE);
    stream.on('error', (err) => {
      console.error('PDF stream error:', err);
      if (!res.headersSent) {
        res.writeHead(500);
      }
      res.end();
    });
    return stream.pipe(res);
  }

  console.error(
    'Missing PROFILE_PDF_URL environment variable in serverless/production environment.'
  );
  return sendJson(res, 500, {
    ok: false,
    error: 'Profile PDF storage is not configured.',
  });
}

module.exports = {
  getTokenSecret,
  handleProfileAccess,
  handleProfilePdf,
  isServerlessRuntime,
};
