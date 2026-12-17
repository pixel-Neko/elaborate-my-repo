import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { execFileSync } from 'node:child_process';
import { parse } from '../src/parse.js';
import { reach, loops } from '../src/graph.js';
import { analyze } from '../src/analyze.js';
import { createServer } from '../src/server.js';
import { createSession } from '../src/session.js';
import { parseLink } from '../src/github.js';
import { history } from '../src/history.js';

async function project(t, files) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'emr-')); t.after(() => fs.rm(dir, { recursive: true, force: true }));
  for (const [name, text] of Object.entries(files)) { await fs.mkdir(path.dirname(path.join(dir, name)), { recursive: true }); await fs.writeFile(path.join(dir, name), text); }
  return dir;
}
const links = p => p.files.flatMap(f => f.imports.map(l => `${f.id} > ${p.files[l.to].id}${l.kind === 'use' ? '' : ` (${l.kind})`}`)).sort();
const file = (p, id) => p.files.find(f => f.id === id);

test('finds every way of importing, and ignores lookalikes', () => {
  const p = parse('a.ts', `import a from './a'; import type { B } from './b'; import { type C } from './c'; import './d'; export * from './e'; export { f } from './f';
    const g = require('./g'); const h = () => import('./h'); import i = require('./i'); type J = import('./j').J; import(name); // import './no'
    const s = "import './no2'";`);
  assert.deepEqual(p.imports.map(i => `${i.spec} ${i.kind}`), ['./a use', './b type', './c type', './d use', './e use', './f use', './g use', './h lazy', './i use', './j type']);
  assert.equal(p.unknown, 1); assert.ok(p.passesOn);
});
test('a real import wins over a type-only one', () => assert.deepEqual(parse('a.ts', `import type { A } from './x'; import { b } from './x'`).imports, [{ spec: './x', kind: 'use' }]));
test('describes files from opening comments, not licences', () => {
  assert.equal(parse('a.js', '/**\n * @module\n * Router for the shop. More text.\n */\nimport x from "x"').about, 'Router for the shop.');
  assert.equal(parse('a.js', '/* Copyright 2024 Someone Else */\nimport x from "x"').about, '');
  assert.equal(parse('a.js', '/** Adds two numbers together. */\nexport function add() {}').about, '');
});
test('counts decisions', () => assert.equal(parse('a.js', 'if (a && b) {} else if (c) {} for (;;) {} x ? y : z').complexity, 6));
test('reach counts indirect users once, even in a loop', () => assert.deepEqual(reach([[1, 2], [3], [3], [0]]), [3, 3, 3, 3]));
test('finds loops', () => { assert.deepEqual(loops([[1], [2], [0], [0], []]), [[0, 1, 2]]); const n = 50_000; assert.equal(loops(Array.from({ length: n }, (_, i) => [(i + 1) % n]))[0].length, n); });

test('resolves aliases, .js endings, index files, assets and workspace packages', async t => {
  const dir = await project(t, {
    'tsconfig.json': '{ "files": [], "references": [{ "path": "./tsconfig.app.json" }] }',
    'tsconfig.app.json': '{ /* comment */ "compilerOptions": { "paths": { "@/*": ["./src/*"] } } }',
    'src/main.ts': `import '@/lib/one'; import './two.js'; import './three'; import './style.css'; import 'react'; import 'fs'; import '@x/kit'; import '@x/kit/button'; import './gone'`,
    'src/lib/one.ts': '', 'src/two.ts': '', 'src/three/index.tsx': '', 'src/style.css': '',
    'packages/kit/package.json': '{ "name": "@x/kit", "exports": { ".": { "import": "./dist/index.js" }, "./*": "./dist/*.js" } }', 'packages/kit/src/index.ts': '', 'packages/kit/src/button.tsx': '',
    'node_modules/react/index.js': '', 'big.min.js': '' });
  const p = await analyze(dir);
  assert.deepEqual(links(p), ['packages/kit/src/button.tsx', 'packages/kit/src/index.ts', 'src/lib/one.ts', 'src/three/index.tsx', 'src/two.ts'].map(f => `src/main.ts > ${f}`));
  assert.deepEqual(p.missing, [{ from: 'src/main.ts', spec: './gone' }]);
  assert.equal(p.skipped.length, 1); assert.equal(p.history, null);
});
test('type-only imports count as affected but do not make a loop', async t => {
  const p = await analyze(await project(t, { 'a.ts': `import type { B } from './b'`, 'b.ts': `import './a'` }));
  assert.equal(p.loops.length, 0); assert.equal(file(p, 'b.ts').reach, 1);
});
test('counts edits through renames, for a subfolder too, and never runs repository config', async t => {
  const dir = await project(t, { 'app/old name.js': 'export const a = 1\nexport const b = 2\nexport const c = 3\n', 'other.js': '', '.gitignore': 'dist\n', 'app/dist/x.js': '' });
  const git = (...a) => execFileSync('git', ['-c', 'user.name=Ann', '-c', 'user.email=a@example.com', '-c', 'commit.gpgsign=false', ...a], { cwd: dir, stdio: 'pipe' });
  git('init', '-q'); git('add', '.'); git('commit', '-qm', '1');
  await fs.appendFile(path.join(dir, 'app/old name.js'), '//\n'); git('commit', '-qam', '2'); git('mv', 'app/old name.js', 'app/new.js'); git('commit', '-qm', '3');
  await fs.writeFile(path.join(dir, 'bad.sh'), `#!/bin/sh\ntouch "${dir}/ran"\n`, { mode: 0o755 }); git('config', 'core.fsmonitor', path.join(dir, 'bad.sh'));
  const p = await analyze(dir); assert.equal(file(p, 'app/new.js').edits, 3); assert.equal(p.history.people, 1); assert.ok(!file(p, 'app/dist/x.js'));
  assert.equal(file(await analyze(path.join(dir, 'app')), 'new.js').edits, 3);
  await assert.rejects(fs.stat(path.join(dir, 'ran')));
});
test('the server answers only this computer and only known files', async t => {
  const s = createServer(createSession({ read: async () => ({ files: [], took: 0 }) })); await new Promise(r => s.listen(0, '127.0.0.1', r)); t.after(() => s.close());
  const get = (p, host = 'localhost', method = 'GET') => new Promise(r => http.request({ port: s.address().port, host: '127.0.0.1', path: p, method, headers: { host } }, x => { x.resume(); r(x.statusCode); }).end());
  assert.deepEqual(await Promise.all([get('/'), get('/three.js'), get('/font.woff2'), get('/api/state'), get('/api/project', 'evil.example'), get('/../package.json'), get('/constructor'), get('/api/rescan', 'localhost', 'POST')]), [200, 200, 200, 200, 403, 404, 404, 403]);
});

test('understands GitHub links and refuses everything else', () => {
  for (const s of ['https://github.com/honojs/hono', 'github.com/honojs/hono/', 'http://www.github.com/honojs/hono.git', 'git@github.com:honojs/hono.git', 'honojs/hono', ' https://github.com/honojs/hono?tab=readme#x ', 'https://github.com/honojs/hono/issues/12']) assert.equal(parseLink(s)?.url, 'https://github.com/honojs/hono', s);
  assert.equal(parseLink('https://github.com/a/b/tree/next/src').ref, 'next');
  for (const s of ['', 'hono', 'https://gitlab.com/a/b', 'https://github.com/a', 'https://evil.com/github.com/a/b', 'a/..', '-x/y', 'https://github.com/a/b/tree/--upload-pack=x', '../up', 'file:///etc', 'ext::sh -c x/y', 'https://github.com@evil.com/a/b']) assert.equal(parseLink(s), null, s);
});
test('a new link replaces the one still loading, and failures are explained', async () => {
  const s = createSession({ read: async f => ({ files: [f], took: 0 }), fetch: (l, { signal }) => l.repo === 'slow' ? new Promise((_, no) => signal.addEventListener('abort', () => no(new Error('stopped')))) : l.repo === 'bad' ? Promise.reject(Object.assign(new Error('No such repository'), { friendly: true })) : Promise.resolve(l.repo) });
  const until = async v => { for (let i = 0; i < 50 && s.state.status !== v; i++) await new Promise(r => setTimeout(r, 2)); assert.equal(s.state.status, v); };
  s.openLink('a/slow'); assert.equal(s.state.status, 'busy'); s.openLink('a/fast'); await until('ready'); assert.equal(s.project.name, 'a/fast');
  s.openLink('a/bad'); await until('failed'); assert.equal(s.state.error, 'No such repository'); assert.equal(s.project.name, 'a/fast');
  s.openLink('a/slow'); s.cancel(); assert.equal(s.state.status, 'ready');
});
test('a shallow copy does not count its oldest commit as an edit to everything', async t => {
  const dir = await project(t, { 'a.js': '1\n', 'b.js': '1\n' }), copy = `${dir}-copy`; t.after(() => fs.rm(copy, { recursive: true, force: true }));
  const git = (...a) => execFileSync('git', ['-c', 'user.name=Ann', '-c', 'user.email=a@example.com', '-c', 'commit.gpgsign=false', ...a], { cwd: dir, stdio: 'pipe' });
  git('init', '-q'); for (const n of ['1', '2', '3']) { await fs.appendFile(path.join(dir, 'a.js'), n + '\n'); git('add', '.'); git('commit', '-qm', n); }
  git('clone', '-q', '--depth', '2', `file://${dir}`, copy);
  const h = await history(copy); assert.equal(h.files.get('a.js').edits, 1); assert.equal(h.files.get('b.js'), undefined); assert.ok(h.shallow);
});
