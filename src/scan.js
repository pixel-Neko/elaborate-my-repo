import fs from 'node:fs/promises';
import path from 'node:path';
import { git } from './git.js';

const SOURCE = /\.(?:[cm]?[jt]s|[jt]sx)$/i;
const SKIP_DIRS = new Set(['node_modules', '.git', '.hg', '.svn', 'bower_components', '.next', '.nuxt', '.turbo', '.cache', 'coverage']);
// Only skipped when git is not there to say what is ignored.
const BUILD_DIRS = new Set(['dist', 'build', 'out', 'target', 'vendor']);
const MAX_BYTES = 1_000_000;

async function walk(root) {
  const found = [], queue = [''];
  while (queue.length) {
    const dir = queue.pop();
    for (const entry of await fs.readdir(path.join(root, dir), { withFileTypes: true }).catch(() => [])) {
      const rel = dir ? `${dir}/${entry.name}` : entry.name;
      if (entry.isDirectory()) { if (!SKIP_DIRS.has(entry.name) && !BUILD_DIRS.has(entry.name)) queue.push(rel); }
      else if (entry.isFile()) found.push(rel);
    }
  }
  return found;
}

/** Lists source files, and says what was left out and why. */
export async function scan(root) {
  let all, usesGit = true;
  try {
    all = (await git(root, ['ls-files', '-z', '--cached', '--others', '--exclude-standard'])).split('\0').filter(Boolean);
  } catch { usesGit = false; all = await walk(root); }
  all = [...new Set(all)].filter(f => !f.split('/').some(part => SKIP_DIRS.has(part))).sort();

  const files = [], skipped = [], other = {};
  for (const id of all) {
    if (!SOURCE.test(id)) { const ext = path.extname(id).toLowerCase(); if (ext) other[ext] = (other[ext] || 0) + 1; continue; }
    if (/[.-]min\.[cm]?js$/i.test(id)) { skipped.push({ id, why: 'minified' }); continue; }
    const full = path.join(root, id);
    const info = await fs.lstat(full).catch(() => null);
    if (!info || !info.isFile()) continue; // deleted but still tracked, or a link
    if (info.size > MAX_BYTES) { skipped.push({ id, why: 'larger than 1 MB' }); continue; }
    files.push({ id, text: await fs.readFile(full, 'utf8') });
  }
  return { files, skipped, other, usesGit, all };
}
