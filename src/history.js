import fs from 'node:fs/promises';
import path from 'node:path';
import { git } from './git.js';

export const DAYS = 90;

/** Reads `git log --numstat -z` output, newest first, and follows renames back to today's names. */
export function readLog(out, cut = new Set()) {
  const now = new Map(), files = new Map(), people = new Map();
  let commits = 0, who = '', skip = false, missed = 0;
  const name = p => now.get(p) ?? p;
  const parts = out.split('\0');
  for (let i = 0; i < parts.length; i++) {
    let part = parts[i].replace(/^\n+/, '');
    if (part.startsWith('\x01')) { const [hash, ...name] = part.slice(1).split(' '); skip = cut.has(hash); if (skip) { missed++; continue; } who = name.join(' ').trim(); commits++; people.set(who, (people.get(who) || 0) + 1); continue; }
    const m = part.match(/^(\d+|-)\t(\d+|-)\t([\s\S]*)$/);
    if (!m) continue;
    let file = m[3];
    if (file === '') { const before = parts[++i], after = parts[++i]; file = name(after); now.set(before, file); } else file = name(file);
    if (skip) continue;
    const f = files.get(file) ?? { edits: 0, churn: 0, people: new Map() };
    f.edits++; f.churn += (+m[1] || 0) + (+m[2] || 0); f.people.set(who, (f.people.get(who) || 0) + 1);
    files.set(file, f);
  }
  return { files, people, commits, missed };
}

/** Edits in the 90 days up to the latest commit, so quiet projects still show something meaningful. */
export async function history(root) {
  try {
    const last = +(await git(root, ['log', '-1', '--format=%ct'])).trim();
    if (!last) return null;
    const edge = path.resolve(root, (await git(root, ['rev-parse', '--git-path', 'shallow'])).trim());
    const cut = new Set((await fs.readFile(edge, 'utf8').catch(() => '')).split('\n').filter(Boolean));
    const out = await git(root, ['log', '-z', '--no-merges', '--numstat', '-M', '--relative', '--no-ext-diff', '--no-textconv', `--since=${last - DAYS * 86400}`, '--format=%x01%H %aN']);
    const log = readLog(out, cut);
    return { ...log, last: last * 1000, shallow: log.missed > 0 };
  } catch { return null; }
}
