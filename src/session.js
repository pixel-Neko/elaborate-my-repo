import path from 'node:path';
import { analyze } from './analyze.js';
import { fetchRepo, parseLink } from './github.js';

/** Holds the one project being explored, and how far along it is. */
export function createSession({ read = analyze, fetch = fetchRepo, log = () => {} } = {}) {
  let state = { status: 'idle' }, project = null, source = null, stop = null, run = 0;
  const open = async next => {
    stop?.abort(); const mine = ++run, control = stop = new AbortController(), name = next.link?.name ?? path.basename(next.folder);
    const step = (text, percent) => { if (mine === run) state = { status: 'busy', name, step: text, percent }; };
    step(next.link ? 'Contacting GitHub' : 'Reading the code');
    try {
      const folder = next.link ? await fetch(next.link, { signal: control.signal, onStep: step }) : next.folder;
      step('Reading the code');
      const data = await read(folder);
      if (mine !== run) return;
      if (next.link) { data.name = next.link.name; data.url = next.link.url; data.ref = next.link.ref ?? 'HEAD'; }
      project = data; source = next; state = { status: 'ready', name };
      log(`Read ${data.files.length} files from ${name} in ${(data.took / 1000).toFixed(1)} s`);
    } catch (error) {
      if (mine !== run) return;
      if (!error.friendly) console.error(error);
      state = { status: 'failed', name, error: error.friendly ? error.message : 'The analysis failed. The terminal has the details.' };
    }
  };
  return {
    open, get state() { return { ...state, has: !!project }; }, get project() { return project; },
    openLink(text) { const link = parseLink(text); if (!link) return false; open({ link }); return true; },
    again() { if (source) open(source); return !!source; },
    cancel() { stop?.abort(); run++; state = { status: project ? 'ready' : 'idle' }; },
  };
}
