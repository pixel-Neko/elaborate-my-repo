// The side panel. File names, comments and people come from the project, so everything is escaped.
import { impact } from './layout.js';

export const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const s1 = (n, word) => `${n.toLocaleString('en')} ${word}${n === 1 ? '' : 's'}`;
const split = id => { const i = id.lastIndexOf('/') + 1; return [id.slice(0, i), id.slice(i)]; };
const named = id => { const [dir, name] = split(id); return `<em>${esc(dir)}</em>${esc(name)}`; };
const base = id => esc(split(id)[1]);
export const about = f => f.about || (f.exportCount ? `Exports ${f.exports.slice(0, 3).join(', ')}${f.exportCount > 3 ? ` and ${f.exportCount - 3} more` : ''}` : f.passesOn ? 'Passes on exports from other files' : 'No named exports found');
const date = t => new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
const LIMIT = 30;
const big = (n, text, hot = true) => `<div class="num${hot ? ' hot' : ''}"><b${String(n).length > 3 ? ' class="long"' : ''}>${n}</b><span>${text}</span></div>`;

export function render(P, st, scene) {
  const { files, history: H } = P, f = files[st.sel];
  const row = (i, sub) => `<li><button class="row" data-f="${i}"><span>${named(files[i].id)}<small>${sub}</small></span></button></li>`;
  const list = (key, title, ids, sub) => ids.length ? `<div><h3>${title}</h3><ul>${ids.slice(0, st.open.has(key) ? Infinity : LIMIT).map(i => row(i, sub(i))).join('')}</ul>${ids.length > LIMIT && !st.open.has(key) ? `<button class="more" data-more="${key}">Show all ${ids.length}</button>` : ''}</div>` : '';
  if (f) {
    const all = [...impact(P.used, st.sel)].filter(x => x[1].d), by = new Map(all), direct = all.filter(x => x[1].d === 1).map(x => x[0]), rest = all.filter(x => x[1].d > 1).map(x => x[0]);
    const shown = new Set(scene.files), away = all.filter(x => !shown.has(x[0])).length;
    const link = (from, to) => files[from].imports.find(l => l.to === to), note = l => l.kind === 'type' ? 'uses its types only. ' : l.kind === 'lazy' ? 'loads it on demand. ' : l.inferred ? 'linked by package name. ' : '';
    const cap = s => s && s[0].toUpperCase() + s.slice(1);
    let h = `<button class="back" data-clear><svg viewBox="0 0 24 24"><path d="M11 5l-7 7 7 7M4 12h16"/></svg>Clear selection</button><div><p class="dim">${esc(split(f.id)[0])}</p><h2>${base(f.id)}</h2><p class="dim" style="margin-top:8px">${esc(about(f).replace(/[.…]?$/, m => m || '.'))} ${s1(f.lines, 'line')}${H ? `, ${f.edits ? `edited ${s1(f.edits, 'time')}` : 'not edited'} in ${H.days} days` : ''}.</p></div>`;
    h += all.length ? big(all.length, `other file${all.length === 1 ? '' : 's'} could be affected if you change this`) : big(0, 'files in this project import this one. It may still be a starting point, or be loaded by a tool.', false);
    if (away) h += `<p>${away === all.length ? 'All of them are' : away === 1 ? 'One of them is' : `${away} of them are`} outside this folder. <button class="more" data-d="">Show the whole project</button></p>`;
    if (f.loop !== undefined) { const g = P.loops[f.loop].filter(i => i !== st.sel); h += `<p class="warn">This file is in a loop: it and ${g.slice(0, 3).map(i => base(files[i].id)).join(', ')}${g.length > 3 ? ` and ${g.length - 3} more` : ''} all depend on each other, so a change to one can come back around.</p>`; }
    if (f.unknown) h += `<p class="warn">${s1(f.unknown, 'import')} here ${f.unknown === 1 ? 'is' : 'are'} chosen while the program runs, so EMR cannot follow ${f.unknown === 1 ? 'it' : 'them'}.</p>`;
    h += list('a', `${direct.length} use${direct.length === 1 ? 's' : ''} it directly`, direct, i => esc(cap(note(link(i, st.sel))) + about(files[i])));
    h += list('b', `${rest.length} affected through another file`, rest, i => `through ${base(files[by.get(i).via].id)}`);
    h += list('c', 'What it needs to work', f.imports.map(l => l.to), i => esc(about(files[i])));
    if (P.url) h += `<a class="more" target="_blank" rel="noopener noreferrer" href="${esc(`${P.url}/blob/${encodeURIComponent(P.ref)}/${f.id.split('/').map(encodeURIComponent).join('/')}`)}">Read this file on GitHub</a>`;
    if (f.people.length) h += `<p class="dim">Recently edited by ${esc(f.people.slice(0, 3).map(p => p.name).join(', '))}${f.peopleCount > 3 ? ` and ${f.peopleCount - 3} more` : ''}.</p>`;
    return h;
  }
  if (st.lens === 'history') {
    const mine = scene.files.map(i => [i, files[i]]).sort((a, b) => b[1].edits - a[1].edits), top = mine.filter(x => x[1].edits).slice(0, 10), risk = [...mine].sort((a, b) => b[1].edits * b[1].reach - a[1].edits * a[1].reach)[0];
    let h = '<h2>Most edited</h2>';
    if (!top.length) return `${h}<p class="lead">Nothing in this folder was edited in the ${H.days} days up to ${date(H.until)}.</p>`;
    h += big(top[0][1].edits, `edits to ${base(top[0][1].id)}, the most in this folder`) + `<p class="dim">Counted over the ${H.days} days up to the latest commit, ${date(H.until)}: ${s1(H.commits, 'commit')} by ${H.people === 1 ? 'one person' : `${H.people} people`}. Bigger, more orange tips have been edited more.${H.shallow ? ' This copy has only part of its history, so counts may be low.' : ''}</p>`;
    h += `<ul>${top.map(([i, x]) => `<li><button class="row" data-f="${i}"><span>${named(x.id)}<i class="bar" style="width:${x.edits / top[0][1].edits * 100}%"></i></span><b>${x.edits}</b></button></li>`).join('')}</ul>`;
    if (risk[1].edits > 1 && risk[1].reach > 1) h += `<p>Take most care with ${base(risk[1].id)}. It was edited ${risk[1].edits} times and ${s1(risk[1].reach, 'file')} could be affected by a change to it.</p>`;
    return h;
  }
  const inside = scene.node.path !== '' && st.focus.path !== '', key = scene.files.filter(i => P.used[i].length).sort((a, b) => P.used[b].length - P.used[a].length).slice(0, 3);
  let h = `<div><h2>${esc(inside ? scene.node.path : P.name)}</h2>${!inside && P.about ? `<p class="dim" style="margin-top:8px">${esc(P.about)}</p>` : ''}</div><p class="lead">${s1(scene.files.length, 'file')}${inside ? ' in this folder' : ''}. Each branch is a folder and each white tip is a file. Click a file to see what a change to it would affect.${scene.tips.some(t => t.kind !== 'file') ? ' Dark tips with a number are folders you can open.' : ''}</p>`;
  if (key.length) h += `<p class="try"><span class="dim">Used by the most files</span><br>${key.map(i => `<button data-f="${i}">${base(files[i].id)}</button>`).join('')}</p>`;
  h += `<ul>${scene.groups.map((g, i) => `<li><button class="row" data-g="${i}"><span>${esc(g.label)}</span><b>${g.files.length}</b></button></li>`).join('')}</ul>`;
  if (!inside) {
    if (P.loops.length) h += `<div><h3>${s1(P.loops.length, 'import loop')}</h3><p class="dim" style="margin-bottom:8px">Files that all depend on each other, which makes them harder to change separately.</p><ul>${P.loops.slice(0, 8).map(g => row(g[0], `with ${g.slice(1, 3).map(i => base(files[i].id)).join(', ')}${g.length > 3 ? ` and ${g.length - 3} more` : ''}`)).join('')}</ul></div>`;
    const gaps = [], odd = files.filter(x => x.unknown).length;
    if (odd) gaps.push(`${s1(odd, 'file')} choose${odd === 1 ? 's' : ''} some imports while running, which EMR cannot follow`);
    if (P.missingCount) gaps.push(`${s1(P.missingCount, 'import')} point${P.missingCount === 1 ? 's' : ''} to a file that is not there, such as ${P.missing[0].spec}`);
    if (P.skipped.length) gaps.push(`${s1(P.skipped.length, 'minified or very large file')} skipped`);
    const unread = Object.entries(P.other).filter(([e]) => ['.vue', '.svelte', '.astro', '.py', '.go', '.rs', '.java', '.rb', '.php'].includes(e));
    if (unread.length) gaps.push(`not read yet: ${unread.map(([e, n]) => `${n} ${e}`).join(', ')}`);
    if (gaps.length) h += `<div><h3>What EMR could not see</h3><p class="dim">${esc(gaps.map(g => g[0].toUpperCase() + g.slice(1)).join('. '))}.</p></div>`;
  }
  return h;
}
