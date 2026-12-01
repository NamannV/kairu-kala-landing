'use strict';

const http = require('http');
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');

const { handleProfileAccess, handleProfilePdf } = require('./lib/profile-service');

const PORT = Number(process.env.PORT) || 3050;
const HOST = process.env.HOST || '0.0.0.0';
const ROOT_DIR = __dirname;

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

  if (pathname === '/api/profile-access') {
    return handleProfileAccess(req, res);
  }

  if (pathname === '/api/profile-pdf') {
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

  if (pathname === '/workprofile' || pathname === '/workprofile/' || pathname === '/workprofile/index.html') {
    return serveFile(res, path.join(ROOT_DIR, 'workprofile', 'index.html'), {
      'X-Robots-Tag': 'noindex, nofollow',
    });
  }

  if (pathname === '/workprofile/style.css' || pathname === '/workprofile/script.js' || pathname === '/workprofile/config.js') {
    return serveFile(res, path.join(ROOT_DIR, '.' + pathname), {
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
