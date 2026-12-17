import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { git } from './git.js';
import { DAYS } from './history.js';

/** Understands a pasted GitHub link, or "owner/name". Returns null for anything else. */
export function parseLink(text) {
  const s = String(text).trim().replace(/^<|>$/g, '');
  const m = s.match(/^(?:(?:https?:\/\/)?(?:www\.)?github\.com\/|(?:ssh:\/\/)?git@github\.com[:/])([^/\s?#]+)\/([^/\s?#]+)(?:\/(?:tree|blob|commits)\/([^/\s?#]+))?(?:[/?#]\S*)?$/i) ?? s.match(/^([^/\s:@]+)\/([^/\s:@]+)$/);
  if (!m) return null;
  const owner = m[1], repo = m[2].replace(/\.git$/i, ''), ref = m[3] ? safeDecode(m[3]) : undefined;
  if (!/^[a-z\d](?:[a-z\d-]{0,38})$/i.test(owner) || !/^[\w.-]{1,100}$/.test(repo) || /^\.+$/.test(repo)) return null;
  if (ref !== undefined && (!/^[\w.+@-]{1,200}$/.test(ref) || ref.startsWith('-') || ref.includes('..'))) return null;
  return { owner, repo, ref, name: `${owner}/${repo}`, url: `https://github.com/${owner}/${repo}` };
}
const safeDecode = s => { try { return decodeURIComponent(s); } catch { return '-'; } };

const cacheRoot = () => path.join(process.env.EMR_CACHE || (process.env.XDG_CACHE_HOME ? path.join(process.env.XDG_CACHE_HOME, 'elaborate-my-repo') : path.join(os.homedir(), '.cache', 'elaborate-my-repo')));

// Nothing in a downloaded repository is run: no hooks, submodules, links or large-file downloads, and only https.
const CONFIG = ['-c', 'core.hooksPath=/dev/null', '-c', 'core.symlinks=false', '-c', 'core.askPass=', '-c', 'protocol.allow=never', '-c', 'protocol.https.allow=always'];
function download(args, { cwd, signal, onPercent } = {}) {
  return new Promise((resolve, reject) => {
    const env = { ...process.env, GIT_TERMINAL_PROMPT: '0', GIT_LFS_SKIP_SMUDGE: '1', GCM_INTERACTIVE: 'never', LC_ALL: 'C' };
    delete env.GIT_ASKPASS; delete env.SSH_ASKPASS;
    const child = spawn('git', [...CONFIG, ...args], { cwd, env, signal, stdio: ['ignore', 'ignore', 'pipe'] });
    let log = '';
    child.stderr.on('data', d => { log = (log + d).slice(-4000); const p = [...String(d).matchAll(/Receiving objects:\s+(\d+)%/g)].at(-1); if (p) onPercent?.(+p[1]); });
    child.on('error', reject);
    child.on('close', code => (code === 0 ? resolve() : reject(Object.assign(new Error(log), { log }))));
  });
}
export function explain(error, link) {
  const log = error.log ?? '';
  if (error.code === 'ENOENT') return 'Git is not installed. EMR needs it to download repositories.';
  if (/Remote branch .* not found/i.test(log)) return `${link.name} has no branch or tag called "${link.ref}".`;
  if (/not found|could not read Username|Authentication failed|terminal prompts disabled|returned error: 40[134]/i.test(log)) return `GitHub has no public repository at ${link.name}. Check the link, or sign Git in to GitHub if it is private.`;
  if (/Could not resolve host|unable to access|timed out|Connection/i.test(log)) return 'GitHub could not be reached. Check your internet connection.';
  if (/No space left/i.test(log)) return 'There is not enough disk space to download this repository.';
  return `${link.name} could not be downloaded.`;
}

/** Downloads the latest files plus the recent history EMR needs. Returns the folder. */
export async function fetchRepo(link, { signal, onStep = () => {} } = {}) {
  const root = cacheRoot(), home = path.join(root, link.owner.toLowerCase()), dir = path.join(home, link.repo.toLowerCase() + (link.ref ? `@${link.ref}` : ''));
  await fs.mkdir(home, { recursive: true });
  const fresh = await fs.mkdtemp(path.join(root, 'download-'));
  try {
    const onPercent = percent => onStep('Downloading the files', percent);
    onStep('Downloading the files', 0);
    await download(['clone', '--progress', '--depth', '1', '--single-branch', '--no-tags', '--template=', ...(link.ref ? ['--branch', link.ref] : []), '--', `${link.url}.git`, fresh], { signal, onPercent });
    onStep('Downloading recent history');
    const last = +(await git(fresh, ['log', '-1', '--format=%ct'])).trim();
    const ref = link.ref ?? 'HEAD', more = flag => download(['fetch', '--progress', '--no-tags', flag, 'origin', ref], { cwd: fresh, signal, onPercent: p => onStep('Downloading recent history', p) });
    // One extra step back, so the oldest commit in the window can be compared with the one before it.
    try { await more(`--shallow-since=${last - DAYS * 86400}`); await more('--deepen=1'); } catch (e) { if (signal?.aborted) throw e; /* still useful without history */ }
    await fs.rm(dir, { recursive: true, force: true });
    await fs.rename(fresh, dir);
    return dir;
  } catch (error) {
    await fs.rm(fresh, { recursive: true, force: true });
    if (signal?.aborted) throw error;
    throw Object.assign(new Error(explain(error, link)), { friendly: true });
  }
}
