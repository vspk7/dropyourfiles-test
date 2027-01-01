// The pretend GitHub behind a local HTTPS server. The test browser is told that
// api.github.com lives here, so the page under test is the published code, unchanged,
// with its real content policy and the browser's real cross-site checks.
import { createServer } from 'node:https';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// The lists on docs.github.com, "Using CORS", read 2026-12-25.
const ALLOW = 'Authorization, Content-Type, If-Match, If-Modified-Since, If-None-Match, If-Unmodified-Since, X-Requested-With';
const EXPOSE = 'ETag, Link, x-ratelimit-limit, x-ratelimit-remaining, x-ratelimit-reset, X-OAuth-Scopes, X-Accepted-OAuth-Scopes, X-Poll-Interval';

function certificate() {
  const dir = mkdtempSync(join(tmpdir(), 'dropnest-cert-'));
  try {
    execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '2', '-subj', '/CN=api.github.com',
      '-keyout', join(dir, 'k.pem'), '-out', join(dir, 'c.pem')], { stdio: 'ignore' });
    return { key: readFileSync(join(dir, 'k.pem')), cert: readFileSync(join(dir, 'c.pem')) };
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

// site: also serve the page itself on https://<name>.github.io, as GitHub Pages does.
export function apiServer(fake, site) {
  return createServer(certificate(), async (req, res) => {
    if (/\.github\.io$/.test((req.headers.host || '').replace(/:\d+$/, ''))) { site.emit('request', req, res); return; }
    const cors = { 'access-control-allow-origin': '*' };
    if (req.method === 'OPTIONS') {
      res.writeHead(204, { ...cors, 'access-control-allow-headers': ALLOW, 'access-control-allow-methods': 'GET, POST, PATCH, PUT, DELETE', 'access-control-max-age': '86400' });
      res.end();
      return;
    }
    if (req.url === '/repos/kvsp7/dropyourfiles/contents/SHA256SUMS') { // the project itself, asked without a token
      const text = fake.set.newer ? 'a newer list\n' : readFileSync(new URL('../SHA256SUMS', import.meta.url), 'utf8');
      res.writeHead(req.headers.authorization ? 400 : 200, cors);
      res.end(text);
      return;
    }
    const chunks = [];
    try { for await (const c of req) chunks.push(c); } catch { return; }
    const isBlob = req.method === 'POST' && req.url.endsWith('/git/blobs');
    if (isBlob) { fake.flying = (fake.flying || 0) + 1; fake.most = Math.max(fake.most || 0, fake.flying); }
    const r = await fake.handle(req.method, req.url, req.headers, Buffer.concat(chunks).toString());
    const delay = req.method === 'GET' ? fake.set.getDelay : fake.set.saveDelay;
    if (delay) await new Promise((ok) => { setTimeout(ok, delay); });
    if (isBlob) fake.flying--;
    if (fake.set.cut) { fake.set.cut--; res.destroy(); return; }
    res.writeHead(r.status, { ...cors, 'access-control-expose-headers': EXPOSE, 'content-type': r.type, 'cache-control': 'private, max-age=60', 'github-authentication-token-expiration': '2030-01-01 00:00:00 UTC' });
    res.end(r.body);
  });
}
