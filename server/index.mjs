import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { AGENT_WORKSPACE } from './agentActions.mjs';
import { warmDesktopHelpers } from './desktopDriver.mjs';
import { dispatchApi } from './sarvamApi.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const distDir = path.join(rootDir, 'dist');

// Tiny .env loader so users don't need dotenv
const envPath = path.join(rootDir, '.env');
if (fs.existsSync(envPath)) {
  const lines = fs.readFileSync(envPath, 'utf-8').split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eqIdx = trimmed.indexOf('=');
    if (eqIdx === -1) continue;
    const key = trimmed.slice(0, eqIdx).trim();
    const value = trimmed.slice(eqIdx + 1).trim().replace(/^['"]|['"]$/g, '');
    if (key && !(key in process.env)) {
      process.env[key] = value;
    }
  }
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.wasm': 'application/wasm',
  '.task': 'application/octet-stream',
  '.ico': 'image/x-icon',
};

const PORT = Number(process.env.PORT || 4173);

const server = http.createServer(async (req, res) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
  try {
    const handled = await dispatchApi(req, res);
    if (handled) return;

    const url = new URL(req.url || '/', 'http://localhost');
    let reqPath = decodeURIComponent(url.pathname);
    if (reqPath === '/') reqPath = '/index.html';

    // Serve agent-generated HTML/SVG previews from agent_workspace/
    if (reqPath.startsWith('/workspace/')) {
      const name = path.basename(reqPath.slice('/workspace/'.length));
      const full = path.resolve(AGENT_WORKSPACE, name);
      if (full.startsWith(AGENT_WORKSPACE + path.sep) && fs.existsSync(full)) {
        const ext = path.extname(full).toLowerCase();
        res.setHeader('Content-Type', MIME[ext] || 'text/plain; charset=utf-8');
        fs.createReadStream(full).pipe(res);
        return;
      }
      res.statusCode = 404;
      res.end('Workspace file not found');
      return;
    }

    const resolved = path.normalize(path.join(distDir, reqPath));
    if (!resolved.startsWith(distDir)) {
      res.statusCode = 403;
      res.end('Forbidden');
      return;
    }

    let filePath = resolved;
    if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
      filePath = path.join(distDir, 'index.html');
    }

    if (!fs.existsSync(filePath)) {
      res.statusCode = 404;
      res.end('Build not found. Run npm run build first.');
      return;
    }

    const ext = path.extname(filePath).toLowerCase();
    res.setHeader('Content-Type', MIME[ext] || 'application/octet-stream');
    if (ext === '.wasm' || ext === '.task') {
      res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    } else if (reqPath === '/sw.js' || reqPath === '/index.html') {
      res.setHeader('Cache-Control', 'no-cache');
    } else {
      res.setHeader('Cache-Control', 'public, max-age=86400');
    }

    fs.createReadStream(filePath).pipe(res);
  } catch (err) {
    res.statusCode = 500;
    res.end(err instanceof Error ? err.message : 'Internal server error');
  }
});

let currentPort = PORT;
server.on('error', (err) => {
  if (err && err.code === 'EADDRINUSE' && currentPort < PORT + 10) {
    console.log(`Port ${currentPort} already in use — trying ${currentPort + 1}...`);
    currentPort += 1;
    server.listen(currentPort, '0.0.0.0');
    return;
  }
  console.error(err);
  process.exit(1);
});

server.listen(currentPort, '0.0.0.0', () => {
  process.env.KILI_ACTUAL_PORT = String(currentPort);
  console.log(`kili server listening on http://localhost:${currentPort}`);
  console.log(`Sarvam API configured: ${Boolean(process.env.SARVAM_API_KEY)}`);
  warmDesktopHelpers();
});
