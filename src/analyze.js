import fs from 'node:fs/promises';
import path from 'node:path';
import { scan } from './scan.js';
import { parse } from './parse.js';
import { createResolver } from './resolve.js';
import { history, DAYS } from './history.js';
import { reach, loops } from './graph.js';

/** Analyses a folder and returns plain data for the interface. */
export async function analyze(folder) {
  const root = await fs.realpath(folder), started = Date.now();
  const [found, past] = await Promise.all([scan(root), history(root)]);
  const at = new Map(found.files.map((f, i) => [f.id, i]));
  const resolve = createResolver(root, found.files.map(f => f.id), found.all);
  const used = found.files.map(() => []), missing = [];

  const files = found.files.map(({ id, text }, i) => {
    const p = parse(id, text), links = new Map();
    for (const { spec, kind } of p.imports) {
      const hit = resolve(spec, id);
      if (hit.missing) { missing.push({ from: id, spec }); continue; }
      if (hit.id === undefined) continue;
      const to = at.get(hit.id), was = links.get(to);
      if (to !== i && (!was || was.kind === 'type')) links.set(to, { to, kind, ...(hit.inferred && { inferred: true }) });
    }
    for (const to of links.keys()) used[to].push(i);
    const h = past?.files.get(id);
    return { id, lines: p.lines, complexity: p.complexity, about: p.about, exports: p.exports.slice(0, 12), exportCount: p.exports.length, passesOn: p.passesOn, unknown: p.unknown, imports: [...links.values()],
      edits: h?.edits ?? 0, churn: h?.churn ?? 0, people: h ? [...h.people].sort((a, b) => b[1] - a[1]).map(([name, edits]) => ({ name, edits })).slice(0, 5) : [], peopleCount: h?.people.size ?? 0 };
  });
  reach(used).forEach((n, i) => { files[i].reach = n; });
  // Type-only imports disappear when the code runs, so they cannot cause a real loop.
  const circles = loops(files.map(f => f.imports.filter(l => l.kind !== 'type').map(l => l.to)));
  circles.forEach((group, n) => group.forEach(i => { files[i].loop = n; }));

  let name = path.basename(root), about = '';
  try { const json = JSON.parse(await fs.readFile(path.join(root, 'package.json'), 'utf8')); if (typeof json.description === 'string') about = json.description.slice(0, 200); } catch { /* no package.json */ }
  return { name, about, files, loops: circles, missing: missing.slice(0, 200), missingCount: missing.length, skipped: found.skipped, other: found.other,
    history: past && { days: DAYS, until: past.last, commits: past.commits, people: past.people.size, shallow: past.shallow }, took: Date.now() - started };
}
