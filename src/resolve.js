import fs from 'node:fs';
import path from 'node:path';
import { builtinModules } from 'node:module';
import ts from 'typescript';

const BUILTIN = new Set(builtinModules);
const EXT = ['.ts', '.tsx', '.mts', '.cts', '.js', '.jsx', '.mjs', '.cjs', '.d.ts'];
const toPosix = p => p.split(path.sep).join('/');

/**
 * Turns an import as written into one of the project's own files.
 * Result: { id } for a project file, { id, inferred } for a best guess, { external }, { asset }, or { missing }.
 */
export function createResolver(root, ids, all) {
  const known = new Set(ids), listed = new Set(all);
  const host = { ...ts.sys, fileExists: memo(f => ts.sys.fileExists(f)), directoryExists: memo(d => ts.sys.directoryExists(d)), readFile: f => ts.sys.readFile(f) };
  const parseHost = { ...ts.sys, readDirectory: () => [], onUnRecoverableConfigFileDiagnostic() {} };
  const own = file => { const rel = toPosix(path.relative(root, file)); return rel.startsWith('../') || path.isAbsolute(rel) ? null : rel; };

  const readConfig = memo(file => {
    const parsed = ts.getParsedCommandLineOfConfigFile(file, {}, parseHost);
    if (!parsed) return {};
    if (!parsed.options.paths) for (const ref of parsed.projectReferences ?? []) { // a root config that only points at others
      const target = ts.resolveProjectReferencePath(ref);
      if (target === file || !fs.existsSync(target)) continue;
      const inner = ts.getParsedCommandLineOfConfigFile(target, {}, parseHost);
      if (inner?.options.paths) return inner.options;
    }
    return parsed.options;
  });
  const settings = memo(dir => {
    for (let d = dir; ; d = path.dirname(d)) {
      for (const name of ['tsconfig.json', 'jsconfig.json']) {
        const file = path.join(d, name);
        if (host.fileExists(file)) { const { paths, baseUrl, pathsBasePath, customConditions, rootDirs } = readConfig(file); return finish({ paths, baseUrl, pathsBasePath, customConditions, rootDirs }); }
      }
      if (d === root || d === path.dirname(d)) return finish({});
    }
  });
  const finish = o => { const options = { ...o, allowJs: true, resolveJsonModule: true, module: ts.ModuleKind.ESNext, moduleResolution: ts.ModuleResolutionKind.Bundler };
    return { options, cache: ts.createModuleResolutionCache(root, f => f, options) }; };

  // Packages that live inside this repository, so cross-package imports work without an install.
  const packages = new Map();
  for (const id of all) if (id === 'package.json' || id.endsWith('/package.json')) {
    try { const json = JSON.parse(fs.readFileSync(path.join(root, id), 'utf8')); if (typeof json.name === 'string') packages.set(json.name, { dir: path.posix.dirname(id), json }); } catch { /* not valid JSON */ }
  }
  const tryFile = base => {
    const clean = path.posix.normalize(base);
    if (known.has(clean)) return clean;
    const stem = clean.replace(/(?:\.d)?\.[cm]?[jt]sx?$/, '');
    for (const s of new Set([clean, stem, `${clean}/index`])) for (const e of EXT) if (known.has(s + e)) return s + e;
    return null;
  };
  const targets = value => typeof value === 'string' ? [value] : value && typeof value === 'object' ? Object.values(value).flatMap(targets) : [];
  const inWorkspace = spec => {
    const parts = spec.split('/'), name = spec.startsWith('@') ? parts.slice(0, 2).join('/') : parts[0], pkg = packages.get(name);
    if (!pkg) return null;
    const sub = spec.slice(name.length + 1), { dir, json } = pkg, tries = [];
    const exp = json.exports, key = sub ? `./${sub}` : '.';
    if (exp && typeof exp === 'object') {
      tries.push(...targets(exp[key]));
      for (const [pattern, value] of Object.entries(exp)) { const [a, b] = pattern.split('*'); if (b !== undefined && key.startsWith(a) && key.endsWith(b)) tries.push(...targets(value).map(v => v.replaceAll('*', key.slice(a.length, key.length - b.length)))); }
    }
    if (!sub) tries.push(...targets(exp && typeof exp === 'object' && !('.' in exp) ? exp : null), json.source, json.types, json.module, json.main, 'src/index', 'index', 'src/main');
    else tries.push(sub, `src/${sub}`);
    for (const t of tries) {
      if (typeof t !== 'string') continue;
      const hit = tryFile(`${dir}/${t}`) ?? tryFile(`${dir}/${t.replace(/^(?:\.\/)?(?:dist|build|lib|out|esm|cjs)\//, 'src/')}`) ?? tryFile(`${dir}/${t.replace(/^(?:\.\/)?(?:dist|build|lib|out)\/(?:esm|cjs|es|types)?\/?/, 'src/')}`);
      if (hit) return { id: hit, inferred: true };
    }
    return { missing: true };
  };

  return (spec, from) => {
    const bare = spec.replace(/[?#].*$/, '');
    if (!bare) return { external: spec };
    if (bare.startsWith('node:') || BUILTIN.has(bare)) return { external: bare };
    const full = path.join(root, from), { options, cache } = settings(path.dirname(full));
    const hit = ts.resolveModuleName(bare, full, options, host, cache).resolvedModule;
    if (hit) {
      const id = own(hit.resolvedFileName);
      if (id !== null && known.has(id)) return { id };
      if (id !== null && !id.includes('node_modules/') && /\.json$/.test(id)) return { asset: id };
      const local = inWorkspace(bare);
      if (local?.id) return local;
      if (id !== null && !id.includes('node_modules/')) return { asset: id }; // e.g. built output or a skipped file
      return { external: bare };
    }
    if (/^\.{0,2}\//.test(bare) || bare === '.' || bare === '..') {
      const rel = path.posix.normalize(bare.startsWith('/') ? bare.slice(1) : path.posix.join(path.posix.dirname(from), bare));
      return listed.has(rel) ? { asset: rel } : { missing: true };
    }
    return inWorkspace(bare) ?? { external: bare };
  };
}

function memo(fn) { const seen = new Map(); return k => { if (!seen.has(k)) seen.set(k, fn(k)); return seen.get(k); }; }
