/**
 * BoardsBuddy - Zero-Dependency Local Development Server
 * Runs with pure Node.js (no npm install required).
 * 
 * Usage:
 *   node serve.js
 *   or
 *   npm start
 */

const http = require('http');
const fs = require('fs');
const path = require('path');
const url = require('url');

// Load .env.local / .env for local serverless testing without overriding explicit shell env
(function loadLocalEnv() {
  for (const envName of ['.env.local', '.env']) {
    const envPath = path.join(__dirname, envName);
    if (!fs.existsSync(envPath)) continue;
    try {
      const lines = fs.readFileSync(envPath, 'utf8').split(/\r?\n/);
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith('#')) continue;
        const eqIdx = trimmed.indexOf('=');
        if (eqIdx <= 0) continue;
        const key = trimmed.slice(0, eqIdx).trim();
        let val = trimmed.slice(eqIdx + 1).trim();
        if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
          val = val.slice(1, -1);
        }
        if (key && !(key in process.env)) {
          process.env[key] = val;
        }
      }
    } catch (_) {}
  }
})();

const PORT = process.env.PORT || 3000;
const PUBLIC_DIR = __dirname;

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.pdf': 'application/pdf',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.m3u8': 'application/vnd.apple.mpegurl',
  '.vtt': 'text/vtt; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8'
};

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function getSafeDevCorsOrigin(req) {
  const origin = String(req?.headers?.origin || '').trim();
  if (!origin) return '';
  try {
    const parsed = new URL(origin);
    if (parsed.protocol === 'http:' && (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1')) {
      return parsed.origin;
    }
  } catch {}
  return '';
}

const server = http.createServer(async (req, res) => {
  const parsedUrl = url.parse(req.url);
  let pathname = '/';
  try {
    pathname = decodeURIComponent(parsedUrl.pathname || '/');
  } catch {
    res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('400 - Malformed Request Path');
    return;
  }

  // Route local /api/* requests to serverless handlers during local dev
  if (pathname === '/api/ai-assistant' || pathname === '/api/ai-video-prep') {
    try {
      const handler = require(pathname === '/api/ai-video-prep' ? './api/ai-video-prep' : './api/ai-assistant');
      await handler(req, res);
    } catch (apiErr) {
      res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ ok: false, error: apiErr.message || 'Local API handler error' }));
    }
    return;
  }

  // Normalize root path
  if (pathname === '/' || pathname === '') {
    pathname = '/index.html';
  }

  // Prevent directory traversal attacks
  const safePath = path.normalize(pathname).replace(/^(\.\.[\/\\])+/, '');
  let filePath = path.join(PUBLIC_DIR, safePath);

  // If pointing to a folder, append index.html
  if (fs.existsSync(filePath) && fs.statSync(filePath).isDirectory()) {
    filePath = path.join(filePath, 'index.html');
  }

  // Fallback for clean URLs (e.g. /about-us -> /pages/about-us.html or /about-us.html)
  if (!fs.existsSync(filePath)) {
    if (fs.existsSync(filePath + '.html')) {
      filePath = filePath + '.html';
    } else {
      const pageFallback = path.join(PUBLIC_DIR, 'pages', safePath + '.html');
      const pageDirect = path.join(PUBLIC_DIR, 'pages', safePath);
      if (fs.existsSync(pageFallback)) {
        filePath = pageFallback;
      } else if (fs.existsSync(pageDirect)) {
        filePath = pageDirect;
      }
    }
  }

  fs.readFile(filePath, (err, data) => {
    if (err) {
      if (err.code === 'ENOENT') {
        res.writeHead(404, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(`
          <!DOCTYPE html>
          <html>
          <head><title>404 Not Found - BoardsBuddy</title></head>
          <body style="font-family: sans-serif; text-align: center; padding: 4rem;">
            <h1>404 - Page Not Found</h1>
            <p>The requested file <code>${escapeHtml(pathname)}</code> does not exist.</p>
            <p><a href="/index.html">&larr; Return to BoardsBuddy Home</a></p>
          </body>
          </html>
        `);
      } else {
        res.writeHead(500, { 'Content-Type': 'text/plain' });
        res.end(`Server Error: ${err.code}`);
      }
      return;
    }

    const ext = path.extname(filePath).toLowerCase();
    const contentType = MIME_TYPES[ext] || 'application/octet-stream';

    const corsOrigin = getSafeDevCorsOrigin(req);
    const headers = {
      'Content-Type': contentType,
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'no-cache'
    };
    if (corsOrigin) {
      headers['Access-Control-Allow-Origin'] = corsOrigin;
      headers['Vary'] = 'Origin';
    }
    res.writeHead(200, headers);
    res.end(data);
  });
});

server.listen(PORT, () => {
  console.log(`\n======================================================`);
  console.log(`🚀 BoardsBuddy Learning Platform is running locally!`);
  console.log(`📍 URL: http://localhost:${PORT}`);
  console.log(`📚 Student Home:  http://localhost:${PORT}/index.html`);
  console.log(`🛡️  Admin Portal:  http://localhost:${PORT}/admin/login.html`);
  console.log(`======================================================\n`);
});
