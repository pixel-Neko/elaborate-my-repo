#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { parseArgs } from 'node:util';
import { analyze } from '../src/analyze.js';
import { createServer } from '../src/server.js';
import { createSession } from '../src/session.js';
import { fetchRepo, parseLink } from '../src/github.js';

const HELP = `Elaborate My Repo

  emr                 Open EMR, then paste a GitHub link
  emr <github link>   Download and explore a repository
  emr <folder>        Explore a project on this computer (use . for this folder)

    --port <number>   Use this port (default: 4140, or the next free one)
    --no-open         Do not open the browser
    --json            Print the analysis and exit
    --help            Show this help`;
let args;
try { args = parseArgs({ allowPositionals: true, options: { port: { type: 'string' }, 'no-open': { type: 'boolean' }, json: { type: 'boolean' }, help: { type: 'boolean', short: 'h' } } }); }
catch (e) { console.error(`${e.message}\n\n${HELP}`); process.exit(2); }
const { values, positionals } = args;
if (values.help) { console.log(HELP); process.exit(0); }
const target = positionals[0], folder = target === undefined ? null : path.resolve(target);
let source = null;
if (target !== undefined) {
  if (fs.statSync(folder, { throwIfNoEntry: false })?.isDirectory()) source = { folder };
  else { const link = parseLink(target); if (!link) { console.error(`"${target}" is not a folder here or a GitHub link`); process.exit(1); } source = { link }; }
}
let port = values.port === undefined ? 4140 : Number(values.port);
if (!Number.isInteger(port) || port < 0 || port > 65535) { console.error('--port needs a number from 0 to 65535'); process.exit(2); }

if (values.json) {
  if (!source) { console.error('--json needs a folder or a GitHub link'); process.exit(2); }
  try { process.stdout.write(JSON.stringify(await analyze(source.folder ?? await fetchRepo(source.link)), null, 2) + '\n'); } catch (e) { console.error(e.friendly ? e.message : e); process.exitCode = 1; }
}
else {
  const session = createSession({ log: console.log });
  if (source) session.open(source);
  const server = createServer(session);
  let tries = 0;
  server.on('error', e => { if (e.code === 'EADDRINUSE' && values.port === undefined && tries++ < 20) server.listen(++port, '127.0.0.1'); else { console.error(e.code === 'EADDRINUSE' ? `Port ${port} is already in use` : e.message); process.exit(1); } });
  server.on('listening', () => {
    const url = `http://localhost:${server.address().port}`;
    console.log(`Elaborate My Repo is running${source ? `, opening ${source.link?.name ?? folder}` : ''}\nOpen ${url}  (Ctrl+C to stop)`);
    if (!values['no-open']) { const [cmd, ...rest] = process.platform === 'darwin' ? ['open'] : process.platform === 'win32' ? ['cmd', '/c', 'start', ''] : ['xdg-open']; spawn(cmd, [...rest, url], { stdio: 'ignore', detached: true }).on('error', () => {}).unref(); }
  });
  server.listen(port, '127.0.0.1');
}
