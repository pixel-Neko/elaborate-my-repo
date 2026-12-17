import http from 'node:http';
import fs from 'node:fs/promises';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const require = createRequire(import.meta.url);
const web = f => fileURLToPath(new URL(`../web/${f}`, import.meta.url));
const font = path.join(path.dirname(require.resolve('@fontsource-variable/hanken-grotesk/package.json')), 'files/hanken-grotesk-latin-wght-normal.woff2');
const three = path.join(path.dirname(require.resolve('three')), 'three.module.min.js');
// Only these files can ever be served.
const ROUTES = { '/': [web('index.html'), 'text/html'], '/style.css': [web('style.css'), 'text/css'], '/font.woff2': [font, 'font/woff2'], '/three.js': [three, 'text/javascript'],
  ...Object.fromEntries(['app', 'scene', 'layout', 'panel'].map(n => [`/${n}.js`, [web(`${n}.js`), 'text/javascript']])) };
const HEADERS = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer',
  'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self'; connect-src 'self'; img-src 'self' data: blob:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'" };

const body = req => new Promise((resolve, reject) => { let s = ''; req.on('data', d => { s += d; if (s.length > 4000) { reject(new Error('Too long')); req.destroy(); } }); req.on('end', () => resolve(s)); req.on('error', reject); });

/** Serves the interface on this computer only. */
export function createServer(session) {
  return http.createServer(async (req, res) => {
    const send = (code, data) => { res.writeHead(code, { ...HEADERS, 'Content-Type': 'application/json; charset=utf-8' }); res.end(JSON.stringify(data)); };
    // Another website must not be able to read your code, or start downloads, through this server.
    const host = (req.headers.host ?? '').replace(/:\d+$/, '');
    if (host !== '127.0.0.1' && host !== 'localhost') return send(403, { error: 'Forbidden' });
    try {
      const url = new URL(req.url, 'http://localhost').pathname;
      if (req.method === 'POST') {
        if (req.headers['x-emr'] !== '1') return send(403, { error: 'Forbidden' });
        if (url === '/api/open') return session.openLink(await body(req)) ? send(202, session.state) : send(400, { error: 'That does not look like a GitHub link. It should look like github.com/owner/name.' });
        if (url === '/api/rescan') return session.again() ? send(202, session.state) : send(409, { error: 'Nothing is open yet.' });
        if (url === '/api/cancel') { session.cancel(); return send(200, session.state); }
        return send(404, { error: 'Not found' });
      }
      if (url === '/api/state') return send(200, session.state);
      if (url === '/api/project') return session.project ? send(200, session.project) : send(404, { error: 'Nothing is open yet.' });
      const route = req.method === 'GET' && Object.hasOwn(ROUTES, url) && ROUTES[url];
      if (!route) return send(404, { error: 'Not found' });
      const file = await fs.readFile(route[0]);
      res.writeHead(200, { ...HEADERS, 'Content-Type': route[1].startsWith('text') ? `${route[1]}; charset=utf-8` : route[1] }); res.end(file);
    } catch (error) { console.error(error); if (!res.headersSent) send(500, { error: 'Something went wrong. The terminal has the details.' }); }
  });
}
