// Decides what the tree shows, and where. Nothing here touches the page, so it can be tested on its own.

export function buildTree(ids) {
  const root = { name: '', path: '', dirs: new Map(), own: [], files: [] };
  ids.forEach((id, i) => {
    const parts = id.split('/'); let at = root; at.files.push(i);
    for (const part of parts.slice(0, -1)) {
      if (!at.dirs.has(part)) at.dirs.set(part, { name: part, path: at.path ? `${at.path}/${part}` : part, dirs: new Map(), own: [], files: [] });
      at = at.dirs.get(part); at.files.push(i);
    }
    at.own.push(i);
  });
  return root;
}
/** Skips folders that hold nothing but one other folder. */
export const settle = node => { while (!node.own.length && node.dirs.size === 1) node = [...node.dirs.values()][0]; return node; };
export const find = (tree, path) => { let at = tree; for (const part of path ? path.split('/') : []) { at = at.dirs.get(part); if (!at) return null; } return at; };

const MAX_GROUPS = 12;
/**
 * Picks branches and tips for one folder, keeping the total near `budget` so names stay readable.
 * focus: { path, subset? } where subset lists files when a very long folder is split into parts.
 */
export function plan(tree, ids, focus, { budget = 50, pin = -1, weight = () => 0 } = {}) {
  const node = settle(find(tree, focus.path) ?? tree), base = node.path ? node.path.length + 1 : 0;
  const groups = [], loose = focus.subset ?? node.own, name = i => ids[i].slice(ids[i].lastIndexOf('/') + 1);
  if (!focus.subset) for (const d of node.dirs.values()) { const inner = settle(d); groups.push({ label: inner.path.slice(base), path: inner.path, node: inner, files: inner.files }); }
  if (groups.length > MAX_GROUPS) {
    groups.sort((a, b) => (b.files.includes(pin) - a.files.includes(pin)) || b.files.length - a.files.length);
    const rest = groups.splice(MAX_GROUPS - 1).sort((a, b) => a.label.localeCompare(b.label));
    groups.push({ label: 'other folders', path: null, folders: rest, files: rest.flatMap(g => g.files) });
  }
  groups.sort((a, b) => (a.path === null) - (b.path === null) || a.label.localeCompare(b.label));
  if (loose.length) {
    const parts = groups.length > 2 || loose.length <= 12 ? 1 : Math.min(8, Math.ceil(loose.length / 12)), size = Math.ceil(loose.length / parts);
    for (let p = 0; p < parts; p++) {
      const files = loose.slice(p * size, (p + 1) * size), a = name(files[0])[0].toLowerCase(), b = name(files.at(-1))[0].toLowerCase();
      groups.push({ label: parts === 1 ? (groups.length ? 'files here' : node.name || 'files') : a === b ? a : `${a} to ${b}`, path: null, subset: files, files });
    }
  }
  // Share rows fairly: small branches show everything, large ones split what is left.
  let cap = 3; while (cap < budget && groups.reduce((n, g) => n + Math.min(g.files.length, cap + 1), 0) <= budget) cap++;
  for (const g of groups) {
    const file = i => ({ kind: 'file', name: name(i), files: [i] });
    const folder = (n, label) => ({ kind: 'dir', name: label, path: n.path, files: n.files });
    const start = g.path === null ? 0 : g.path.length + 1;
    let tips;
    if (g.folders) tips = g.folders.map(f => folder(f.node, f.label));
    else if (g.files.length <= cap) tips = g.files.map(i => ({ ...file(i), name: g.subset ? name(i) : ids[i].slice(start) }));
    else if (g.subset) tips = g.files.map(file);
    else tips = [...[...g.node.dirs.values()].map(d => { const n = settle(d); return n.files.length === 1 ? { ...file(n.files[0]), name: ids[n.files[0]].slice(start) } : folder(n, n.path.slice(start)); }), ...g.node.own.map(file)];
    const pinned = g.files.includes(pin) && !tips.some(t => t.kind === 'file' && t.files[0] === pin) ? { ...file(pin), name: g.subset ? name(pin) : ids[pin].slice(start) } : null;
    if (pinned) for (const t of tips) if (t.files.includes(pin)) t.files = t.files.filter(i => i !== pin);
    if (tips.length + !!pinned > cap) {
      const score = t => (t.files[0] === pin && t.kind === 'file' ? 1e12 : 0) + (t.kind === 'dir' ? 1e6 + t.files.length : weight(t.files[0]));
      const keep = new Set([...tips].sort((a, b) => score(b) - score(a)).slice(0, cap - 1 - !!pinned)), rest = tips.filter(t => !keep.has(t));
      tips = tips.filter(t => keep.has(t));
      if (pinned) tips.push(pinned);
      if (rest.length) tips.push({ kind: 'more', name: `${rest.length} more`, path: g.path, subset: g.subset ?? (g.path === null ? null : undefined), rest, files: rest.flatMap(t => t.files) });
    } else if (pinned) tips.push(pinned);
    g.tips = tips;
  }
  return { node, groups, tips: groups.flatMap(g => g.tips) };
}

const ROW = 28;
export const shorten = (s, n = 26) => (s.length <= n ? s : `${s.slice(0, Math.ceil(n * .42))}…${s.slice(-(n - Math.ceil(n * .42) - 1))}`);

/** Gives every branch and tip a flat position (a) and a standing position (b), as [x, height, z]. */
export function arrange(p, slim) {
  const { groups } = p, root = { a: [0, 18, 0], b: [0, 14, 0] }, gap = slim ? 30 : 20;
  for (const t of p.tips) t.label = shorten(t.name);
  let sides = [[], groups];
  if (!slim && groups.length > 1) { // whichever split leaves the two sides closest in height
    let best = Infinity, cut = 1; const size = g => g.tips.length * ROW + gap, all = groups.reduce((n, g) => n + size(g), 0); let left = 0;
    groups.slice(0, -1).forEach((g, i) => { left += size(g); const d = Math.abs(all - 2 * left); if (d < best) { best = d; cut = i + 1; } });
    sides = [groups.slice(0, cut), groups.slice(cut)];
  }
  const height = gs => gs.reduce((n, g) => n + g.tips.length * ROW, 0) + (gs.length - 1) * gap - ROW, ext = { x0: slim ? -18 : -40, x1: 40, y0: 0, y1: 0 };
  sides.forEach((gs, s) => {
    if (!gs.length) return;
    const side = s ? 1 : -1; let y = slim ? 0 : -height(gs) / 2; ext.y0 = Math.min(ext.y0, y - 24);
    for (const g of gs) {
      const top = y; g.side = side;
      for (const t of g.tips) { t.side = side; t.a = [side * (slim ? 168 : 372), 8, y]; y += ROW; const x = side * ((slim ? 190 : 396) + t.label.length * 7.8); if (side > 0) ext.x1 = Math.max(ext.x1, x); else ext.x0 = Math.min(ext.x0, x); }
      g.a = [side * (slim ? 82 : 196), 13, (top + y - ROW) / 2]; y += gap;
    }
    ext.y1 = Math.max(ext.y1, y - gap - ROW + 24);
  });
  if (slim) root.a = [0, 18, groups[0].a[2]];
  const n = groups.length, order = groups.map((_, i) => (i * 5) % n).every((v, i, a) => a.indexOf(v) === i) ? i => (i * 5) % n : i => i;
  groups.forEach((g, k) => {
    const i = order(k), a = i * 2.4 + .5, R = 200 - i * 45 / n, o = [Math.cos(a), .28, Math.sin(a)], m = g.tips.length, spread = Math.min(25, 92 / Math.sqrt(Math.max(1, m)));
    g.o = o; g.b = [R * o[0], n === 1 ? 330 : 150 + i * 420 / (n - 1), R * o[2]];
    g.tips.forEach((t, j) => { const c = j * 2.4 + i, q = j ? 38 + spread * Math.sqrt(j) : 0, e = 84 + (j % 3) * 28; t.b = [g.b[0] + o[0] * e - o[2] * q * Math.cos(c), g.b[1] + o[1] * e - q * Math.sin(c) * .8, g.b[2] + o[2] * e + o[0] * q * Math.cos(c)]; });
  });
  for (const g of groups) {
    const A = root.a, B = g.a, x = B[0] - A[0], add = k => [0, 1, 2].map(i => g.b[i] + g.o[i] * k);
    g.flat = [A, [A[0] + x * .6, 34, A[2]], [A[0] + x * .35, 34, B[2]], B];
    g.tall = [root.b, [g.b[0] * .1, 90, g.b[2] * .1], [g.b[0] * .12, g.b[1] - 70, g.b[2] * .12], g.b];
    for (const t of g.tips) { const w = t.a[0] - B[0]; t.flat = [B, [B[0] + w * .62, 16, B[2]], [B[0] + w * .42, 12, t.a[2]], t.a]; t.tall = [g.b, add(44), [0, 1, 2].map(i => t.b[i] - g.o[i] * 34), t.b]; }
  }
  // Start the 3D view at the angle that keeps folder names furthest apart.
  let yaw = 0, top = -1;
  for (let y = -3.1; y < 3.1; y += .05) {
    const c = Math.cos(y), s = Math.sin(y), pos = groups.map(({ b }) => [(b[0] * c - b[2] * s) * .55, .2 * (b[2] * c + b[0] * s) - b[1]]); let m = 1e9;
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) m = Math.min(m, Math.hypot(pos[i][0] - pos[j][0], pos[i][1] - pos[j][1]));
    if (m > top) { top = m; yaw = y; }
  }
  return { root, ext, yaw };
}

/** Everything that could be affected by changing `start`: file -> { d: distance, via }. */
export function impact(used, start) {
  const seen = new Map([[start, { d: 0, via: -1 }]]), queue = [start];
  for (let h = 0; h < queue.length; h++) for (const n of used[queue[h]]) if (!seen.has(n)) { seen.set(n, { d: seen.get(queue[h]).d + 1, via: queue[h] }); queue.push(n); }
  return seen;
}
