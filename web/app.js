import { buildTree, plan, arrange } from './layout.js';
import { createScene } from './scene.js';
import { render, esc, about } from './panel.js';

const $ = id => document.getElementById(id), side = $('side'), tags = $('tags'), q = $('q'), hits = $('hits');
const st = { sel: null, lens: 'map', view: 2, hover: null, focus: { path: '' }, open: new Set() };
const P = {}; let tree, ids = [], scene = null, shown, pin = -1, W = 0, H = 0;

const prepare = data => { for (const k in P) delete P[k]; Object.assign(P, data); ids = P.files.map(f => f.id); P.used = P.files.map(() => []); P.files.forEach((f, i) => f.imports.forEach(l => P.used[l.to].push(i))); tree = buildTree(ids); };
const top = () => (W < 500 ? 72 : 84);
const layout = () => {
  const slim = W < 600, budget = slim ? 60 : Math.max(22, Math.min(50, 2 * Math.floor((H - 190) / 21)));
  shown = plan(tree, ids, st.focus, { budget, pin, weight: i => P.used[i].length * 2 + P.files[i].edits });
  const files = st.focus.subset ?? shown.node.files;
  shown = { ...shown, files, ...arrange(shown, slim) };
  if (scene) { scene.show(shown, slim); scene.cam.yaw = shown.yaw; }
};
const panel = keep => {
  const at = keep ? side.scrollTop : 0;
  side.innerHTML = render(P, st, shown) + `<button class="more foot" data-rescan>${P.url ? 'Get the latest version' : 'Read the project again'}</button>`; side.scrollTop = at;
  document.querySelectorAll('[data-l]').forEach(b => { b.setAttribute('aria-pressed', b.dataset.l === st.lens); if (b.dataset.l === 'history') { b.disabled = !P.history; b.title = P.history ? '' : 'This folder has no Git history'; } });
  document.querySelectorAll('[data-v]').forEach(b => b.setAttribute('aria-pressed', +b.dataset.v === st.view));
  if (scene) $('hint').textContent = st.view === 3 ? 'Drag to turn, scroll to zoom' : 'Drag to move, scroll to zoom';
  const parts = shown.node.path ? shown.node.path.split('/') : [], crumbs = [[P.name, ''], ...parts.map((n, i) => [n, parts.slice(0, i + 1).join('/')])], whole = st.focus.path === '' && !st.focus.subset;
  $('trail').innerHTML = whole ? `<span>${esc(P.name)}</span><button data-another>Open another</button>` : crumbs.map(([n, p], i) => i === crumbs.length - 1 && !st.focus.subset ? `<span>${esc(n)}</span>` : `<button data-d="${esc(p)}">${esc(n)}</button><span>/</span>`).join('') + (st.focus.subset ? `<span>${esc(st.focus.label)}</span>` : '');
  document.title = `${st.sel === null ? shown.node.path || P.name : ids[st.sel].split('/').pop()} · Elaborate My Repo`;
};
const focus = to => { st.focus = to; st.open.clear(); st.hover = null; if (st.sel !== null && pin !== st.sel) pin = st.sel; layout(); panel(); scene?.fly(scene.home()); };
const pick = i => {
  st.sel = i; st.open.clear(); st.hover = null;
  if (i !== null) {
    if (st.lens === 'history') st.lens = 'map';
    const drawn = shown.tips.some(t => t.kind === 'file' && t.files[0] === i);
    if (!drawn) { pin = i; if (!shown.files.includes(i)) st.focus = { path: '' }; layout(); scene?.fly(scene.home()); }
  }
  panel(); if (i !== null && scene) { const t = scene.tip(i); if (t?.q) scene.reveal(t); } scene?.go();
};
const enter = t => { // a folder, the "more" tip, or a branch
  if (t.kind === 'file') return pick(t.files[0]);
  if (t.subset) return focus({ path: st.focus.path, subset: t.subset, label: t.label?.endsWith('more') ? 'files' : t.label });
  if (t.path != null && t.path !== shown.node.path) return focus({ path: t.path });
  if (t.path != null) return focus({ path: t.path, subset: t.files, label: 'remaining files' });
  scene?.fly(scene.zoom(1.5, t.q[0], t.q[1]));
};
const act = e => {
  const b = e.target.closest('button'); if (!b) return; const d = b.dataset;
  if ('f' in d) pick(+d.f); else if ('d' in d) focus({ path: d.d }); else if ('g' in d) enter(shown.groups[+d.g]); else if ('clear' in d) pick(null);
  else if ('more' in d) { st.open.add(d.more); panel(true); } else if ('rescan' in d) send('/api/rescan').then(watch, problem); else if ('another' in d) ask(true); else if ('try' in d) send('/api/open', d.try).then(watch, problem);
};
side.onclick = act; $('trail').onclick = act;
side.onpointerover = e => { const b = e.target.closest('[data-f]'), i = b ? +b.dataset.f : null; if (i !== st.hover) { st.hover = i; scene?.go(); } };
side.onpointerleave = () => { st.hover = null; scene?.go(); };
$('view').onclick = e => { const v = +e.target.dataset.v; if (!v || !scene) return; st.view = v; panel(true); scene.fly({ t: v === 3 ? 1 : 0, ...scene.home() }); };
$('mode').onclick = e => { const l = e.target.dataset.l; if (!l || !shown) return; st.lens = l; st.sel = null; panel(); scene?.go(); };
$('in').onclick = () => scene?.fly(scene.zoom(1.35)); $('out').onclick = () => scene?.fly(scene.zoom(1 / 1.35)); $('fit').onclick = () => scene?.fly({ ...scene.home(), yaw: shown.yaw, pitch: .3 });

let at = 0, found = [];
const search = () => {
  const words = q.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const url = q.value.trim(); if (/github\.com[/:]\S+\/\S+/i.test(url)) { found = []; hits.innerHTML = `<button class="row on" data-try="${esc(url)}"><span>Explore this repository<small>${esc(url)}</small></span></button>`; return; }
  if (!words.length || !shown) { found = []; hits.innerHTML = ''; return; }
  const score = i => { const id = ids[i].toLowerCase(), n = id.slice(id.lastIndexOf('/') + 1), w = words[0]; return (n.startsWith(w) ? 0 : n.includes(w) ? 1 : id.includes(w) ? 2 : 3) * 1000 + id.length; };
  found = ids.map((_, i) => i).filter(i => { const s = `${ids[i]} ${P.files[i].about} ${P.files[i].exports.join(' ')}`.toLowerCase(); return words.every(w => s.includes(w)); }).sort((a, b) => score(a) - score(b)).slice(0, 7); at = Math.max(0, Math.min(at, found.length - 1));
  hits.innerHTML = found.map((i, k) => `<button class="row${k === at ? ' on' : ''}" data-f="${i}"><span>${esc(ids[i])}<small>${esc(about(P.files[i]))}</small></span></button>`).join('') || '<p style="padding:14px 0">No file matches. Try part of a path or an exported name.</p>';
};
const take = i => { q.value = ''; search(); q.blur(); pick(i); };
q.oninput = () => { at = 0; search(); };
q.onkeydown = e => { if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); at = Math.max(0, at + (e.key === 'ArrowDown' ? 1 : -1)); search(); } if (e.key === 'Enter') { const t = hits.querySelector('[data-try]'); if (t) t.click(); else if (found.length) take(found[at]); } if (e.key === 'Escape') { q.value = ''; search(); } };
hits.onclick = e => { const b = e.target.closest('button'); if (!b) return; if (b.dataset.try) { q.value = ''; hits.innerHTML = ''; send('/api/open', b.dataset.try).then(watch, problem); } else take(+b.dataset.f); };
addEventListener('keydown', e => { if (document.body.classList.contains('away')) return; if ((e.key === '/' && document.activeElement !== q) || (e.key === 'k' && (e.metaKey || e.ctrlKey))) { e.preventDefault(); q.focus(); } else if (e.key === 'Escape' && document.activeElement !== q && shown && st.sel !== null) pick(null); });

const pts = new Map(), xy = e => { const r = tags.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; }; let moved = false;
tags.onpointerdown = e => { tags.setPointerCapture(e.pointerId); if (!pts.size) moved = false; pts.set(e.pointerId, xy(e)); };
tags.onpointermove = e => {
  if (!scene) return; const p = xy(e), o = pts.get(e.pointerId), cam = scene.cam;
  if (!o) { const d = scene.group(...p), t = d ? null : scene.under(...p); tags.classList.toggle('over', !!(t || d)); tags.title = t && t.label !== t.name ? t.name : ''; if (t !== st.hover) { st.hover = t; scene.go(); } return; }
  const dx = p[0] - o[0], dy = p[1] - o[1]; if (!moved && Math.hypot(dx, dy) < 5) return; moved = true; scene.settle();
  if (pts.size === 2) { const r = [...pts].find(x => x[0] !== e.pointerId)[1]; Object.assign(cam, scene.zoom(Math.hypot(p[0] - r[0], p[1] - r[1]) / (Math.hypot(o[0] - r[0], o[1] - r[1]) || 1), (p[0] + r[0]) / 2, (p[1] + r[1]) / 2)); cam.ox += dx / 2; cam.oy += dy / 2; }
  else if (st.view === 3 && !e.shiftKey) { cam.yaw -= dx * .007; cam.pitch = Math.max(.05, Math.min(1.35, cam.pitch + dy * .005)); } else { cam.ox += dx; cam.oy += dy; }
  pts.set(e.pointerId, p); scene.go();
};
tags.onpointerup = e => { if (!pts.delete(e.pointerId) || moved || pts.size || !scene) return; const p = xy(e), t = scene.group(...p) ?? scene.under(...p); if (t) enter(t); else if (st.sel !== null) pick(null); };
tags.onpointercancel = e => pts.delete(e.pointerId);
tags.onpointerleave = () => { if (st.hover) { st.hover = null; scene?.go(); } };
tags.addEventListener('wheel', e => { e.preventDefault(); if (!scene) return; scene.settle(); Object.assign(scene.cam, scene.zoom(Math.exp(-e.deltaY * (e.ctrlKey ? .01 : .0014)), ...xy(e))); scene.go(); }, { passive: false });

// Opening a project: ask for a link, wait while it is fetched, then show it.
const send = async (url, text) => { const r = await fetch(url, { method: 'POST', headers: { 'X-EMR': '1' }, body: text }).catch(() => { throw new Error('EMR is not running any more. Start it again in the terminal.'); }), d = await r.json(); if (!r.ok) throw new Error(d.error); return d; };
const screen = name => { document.body.classList.toggle('away', name !== 'tree'); $('start').hidden = name !== 'start'; $('busy').hidden = name !== 'busy'; };
const EXAMPLES = [['pmndrs/zustand', 'Small: state management for React'], ['expressjs/express', 'Medium: the classic web server'], ['honojs/hono', 'Larger: a modern web framework']];
const ask = (back, error = '') => {
  screen('start'); $('return').hidden = !back; $('problem').textContent = error; document.title = 'Elaborate My Repo';
  side.innerHTML = `<h2>Understand every corner of a codebase</h2><p class="lead">EMR downloads the repository to this computer and shows how its JavaScript and TypeScript files fit together.</p><div><h3>Or try one of these</h3><ul>${EXAMPLES.map(([n, w]) => `<li><button class="row" data-try="${n}"><span>${n}<small>${w}</small></span></button></li>`).join('')}</ul></div>`;
  $('link').focus();
};
const problem = e => ask(!!shown, e.message);
let watching = 0;
const watch = async () => {
  const mine = ++watching; let before = '';
  for (;;) {
    const s = await (await fetch('/api/state').catch(() => { throw new Error('EMR is not running any more. Start it again in the terminal.'); })).json();
    if (mine !== watching) return;
    if (s.status === 'busy') {
      if (before !== s.name) { before = s.name; screen('busy'); $('busy-name').textContent = s.name; side.innerHTML = '<p class="lead">This usually takes a few seconds. Very large repositories can take several minutes.</p>'; }
      $('busy-step').textContent = s.step + (s.percent ? `, ${s.percent}%` : ''); $('busy-bar').style.width = `${s.step === 'Reading the code' ? 100 : s.percent ?? 4}%`;
      await new Promise(r => setTimeout(r, 300));
    } else if (s.status === 'ready') return display(await (await fetch('/api/project')).json());
    else return ask(s.has, s.status === 'failed' ? s.error : '');
  }
};
const display = data => {
  if (!data.files.length) { if (data.url) return ask(!!shown, `${data.name} has no JavaScript or TypeScript files, which is all EMR can read so far.`); return ask(!!shown, `The folder ${data.name} has no JavaScript or TypeScript files.`); }
  const same = data.name === P.name, kept = same && st.sel !== null ? ids[st.sel] : null;
  prepare(data); const i = kept === null ? -1 : ids.indexOf(kept);
  st.sel = i < 0 ? null : i; pin = i; st.hover = null; st.open.clear(); st.focus = { path: same ? st.focus.path : '' }; if (!P.history) st.lens = 'map';
  $('link').value = ''; screen('tree'); layout(); panel(); scene?.jump(scene.home());
};
$('open').onsubmit = e => { e.preventDefault(); const v = $('link').value.trim(); if (!v) return $('link').focus(); $('problem').textContent = ''; send('/api/open', v).then(watch).catch(problem); };
$('return').onclick = () => { screen('tree'); panel(); scene?.go(); };
$('cancel').onclick = () => send('/api/cancel').then(() => { watching++; ask(!!shown); }, problem);

await document.fonts.load('500 16px "Hanken Grotesk"').catch(() => {});
try { scene = createScene($('gl'), tags, P, st); } catch (e) { console.error(e); $('hint').textContent = 'The model needs WebGL, which is not available in this browser. The panel still works.'; }
new ResizeObserver(() => { W = tags.clientWidth; H = tags.clientHeight; if (W < 2) return; scene?.resize(W, H, top()); if (shown) { layout(); if (!document.body.classList.contains('away')) panel(true); scene?.jump(scene.home()); } }).observe(tags);
watch().catch(problem);
