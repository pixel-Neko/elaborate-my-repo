// Draws the tree as a lit 3D model, with crisp text on a second canvas above it.
import * as THREE from '/three.js';
import { impact } from './layout.js';

const C = h => new THREE.Color(h), FOV = 24, TAN = Math.tan(FOV * Math.PI / 360), FONT = '"Hanken Grotesk",Helvetica,Arial,sans-serif';
const WHITE = C('#f6f6f4'), GREY = C('#b4b9bb'), SIG = C('#ff5500'), PALE = C('#ffb27e'), BLACK = C('#17181a'), STEM = C('#4a4f52'), FOLDER = C('#34383b'), MIST = C('#a4a9ab');
const N = 26, M = 10, CABLES = 48;
const ease = x => x < 0 ? 0 : x > 1 ? 1 : 1 - (1 - x) ** 3, lerp = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
const bez = (c, t, o) => { const u = 1 - t, a = u * u * u, b = 3 * u * u * t, d = 3 * u * t * t, e = t * t * t; for (let i = 0; i < 3; i++) o[i] = a * c[0][i] + b * c[1][i] + d * c[2][i] + e * c[3][i]; return o; };

/** st: { sel, lens, view, hover }. Call show() with a new arrangement, then go() to redraw. */
export function createScene(gl, tags, P, st) {
  const R = new THREE.WebGLRenderer({ canvas: gl, antialias: true, alpha: true }), g = tags.getContext('2d'), calm = matchMedia('(prefers-reduced-motion:reduce)');
  R.shadowMap.enabled = true; R.shadowMap.type = THREE.VSMShadowMap;
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(FOV, 1, 50, 9000), V = new THREE.Vector3();
  {
    const env = new THREE.Scene(); env.background = C('#8f9496');
    const lamp = (x, y, z, w, h, i) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(i, i, i), side: THREE.DoubleSide })); m.position.set(x, y, z); m.lookAt(0, 0, 0); env.add(m); };
    lamp(-4, 9, -3, 9, 6, 3.2); lamp(9, 4, 3, 3, 8, 1.8); lamp(-9, 2, 5, 2, 8, 1.2);
    scene.environment = new THREE.PMREMGenerator(R).fromScene(env, .03).texture;
  }
  scene.fog = new THREE.Fog('#cdd0d1', 1, 9000);
  const sun = new THREE.DirectionalLight('#fff', 1.5); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.radius = 7; sun.shadow.blurSamples = 16; sun.shadow.bias = -.0004;
  const fill = new THREE.DirectionalLight('#fff', 1.5); scene.add(sun, sun.target, fill, fill.target);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(9000, 9000), new THREE.ShadowMaterial({ color: '#1d2326', opacity: .34, fog: false })); floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; scene.add(floor);
  const mat = (c, o = {}) => new THREE.MeshPhysicalMaterial({ color: c, roughness: .42, clearcoat: .5, clearcoatRoughness: .25, envMapIntensity: .62, ...o });
  const jet = { roughness: .28, clearcoat: 1, clearcoatRoughness: .12, envMapIntensity: .9 }, stem = { roughness: .5 };
  const round = new THREE.SphereGeometry(1, 40, 28), box = new THREE.CylinderGeometry(1, 1, .9, 40), model = new THREE.Group(); scene.add(model);
  const solid = (shape, m, to = model) => { const o = new THREE.Mesh(shape, m); o.castShadow = true; to.add(o); return o; };
  const tube = (m, to = model) => {
    const geo = new THREE.BufferGeometry(), idx = [];
    for (const k of ['position', 'normal']) geo.setAttribute(k, new THREE.BufferAttribute(new Float32Array((N + 1) * M * 3), 3));
    for (let i = 0; i < N; i++) for (let j = 0; j < M; j++) { const a = i * M + j, b = i * M + (j + 1) % M; idx.push(a, b, a + M, b, b + M, a + M); }
    geo.setIndex(idx); const o = new THREE.Mesh(geo, m); o.castShadow = true; o.frustumCulled = false; to.add(o); return o;
  };
  const A = [0, 0, 0], B = [0, 0, 0], T = new THREE.Vector3(), U = new THREE.Vector3(), X = new THREE.Vector3();
  const bend = (o, c, r0, r1) => {
    const p = o.geometry.attributes.position, n = o.geometry.attributes.normal; U.set(.01, 1, .02);
    for (let i = 0; i <= N; i++) {
      const t = i / N; bez(c, Math.max(0, t - .01), A); bez(c, Math.min(1, t + .01), B); T.set(B[0] - A[0], B[1] - A[1], B[2] - A[2]).normalize();
      U.addScaledVector(T, -U.dot(T)); if (U.lengthSq() < .001) U.set(1, 0, 0).addScaledVector(T, -T.x); U.normalize(); X.crossVectors(T, U); bez(c, t, A); const r = r0 + (r1 - r0) * t;
      for (let j = 0; j < M; j++) { const a = j / M * Math.PI * 2, k = i * M + j, x = Math.cos(a), y = Math.sin(a), nx = U.x * x + X.x * y, ny = U.y * x + X.y * y, nz = U.z * x + X.z * y; n.setXYZ(k, nx, ny, nz); p.setXYZ(k, A[0] + nx * r, A[1] + ny * r, A[2] + nz * r); }
    }
    p.needsUpdate = n.needsUpdate = true;
  };
  const hub = solid(round, mat('#17181a', jet), scene);
  const cables = Array.from({ length: CABLES }, () => { const o = tube(mat('#ff5500', { roughness: .5, clearcoat: .2, emissive: '#ff5500', emissiveIntensity: .35 }), scene); o.visible = false; return o; });

  const cam = { s: 1, ox: 0, oy: 0, t: st.view === 3 ? 1 : 0, yaw: 0, pitch: .3 };
  let L = null, W = 1, H = 1, top = 80, goal = null, raf = 0, shape = -1, since = -1e6, tipOf = new Map(), seenSel = null, im = null;
  const mid = () => (top - 84) / 2;

  const show = (layout, slim) => {
    model.traverse(o => { if (o.isMesh) { o.material.dispose(); if (o.geometry !== round && o.geometry !== box) o.geometry.dispose(); } }); model.clear();
    L = { ...layout, slim }; tipOf = new Map(); shape = -1; seenSel = undefined;
    for (const d of L.groups) {
      d.m = solid(round, mat('#17181a', jet)); d.tube = tube(mat('#4a4f52', stem)); d.v = 1;
      for (const t of d.tips) {
        t.m = solid(t.kind === 'file' ? round : box, mat('#f6f6f4', { emissive: '#f6f6f4', emissiveIntensity: .16 })); t.tube = tube(mat('#4a4f52', stem)); t.v = 1; t.size = calm.matches ? 1 : 0;
        t.r = t.kind === 'file' ? 4.2 + Math.min(24, Math.sqrt(P.files[t.files[0]].lines)) * .27 : Math.min(11, 7 + Math.sqrt(t.files.length) * .4);
        t.edits = t.files.reduce((n, i) => n + P.files[i].edits, 0);
        for (const i of t.files) if (!tipOf.has(i) || t.kind === 'file') tipOf.set(i, t);
      }
    }
    L.most = Math.max(1, ...L.tips.map(t => t.edits));
  };
  const cable = (o, a, b, pale, u) => {
    const p = a.a, q = b.a, dz = Math.abs(p[2] - q[2]), pull = f => -f.side * (a.side === b.side ? (L.slim ? 24 : 44) + dz * (L.slim ? .06 : .16) : 150), h = 34 + Math.min(60, Math.hypot(p[0] - q[0], dz) * .1);
    const l = [p, [p[0] + pull(a), h, p[2]], [q[0] + pull(b), h, q[2]], q], m = [0, 1, 2].map(i => (a.b[i] + b.b[i]) / 2 * (i === 1 ? 1 : 1.35) + (i === 1 ? 70 : 0));
    bend(o, l.map((v, i) => lerp(v, [a.b, m, m, b.b][i], cam.t)), 2.1, 2.1); o.material.color.copy(pale ? PALE : SIG); o.material.emissive.copy(o.material.color); o.geometry.setDrawRange(0, Math.floor(N * u) * M * 6); o.visible = u > 0;
  };
  const aim = () => {
    const e = Math.PI / 2 + (cam.pitch - Math.PI / 2) * cam.t, y = cam.yaw * cam.t, d = H / (2 * TAN * cam.s), ty = 300 * cam.t;
    camera.up.set(-Math.sin(e) * Math.sin(y), Math.cos(e), -Math.sin(e) * Math.cos(y)); camera.position.set(d * Math.cos(e) * Math.sin(y), ty + d * Math.sin(e), d * Math.cos(e) * Math.cos(y)); camera.lookAt(0, ty, 0);
    camera.aspect = W / H; camera.near = Math.max(10, d * .2); camera.far = d + 4500; camera.setViewOffset(W, H, -cam.ox, -cam.oy - mid(), W, H); camera.updateMatrixWorld();
    fill.position.copy(camera.position).setY(camera.position.y + d * .25); fill.target.position.set(0, ty, 0); fill.intensity = .5 + 1.1 * cam.t;
    scene.fog.near = d + (1 - cam.t) * 6000 - 60; scene.fog.far = d + (1 - cam.t) * 9000 + 900; cam.d = d;
  };
  const pr = p => { V.set(...p).applyMatrix4(camera.matrixWorldInverse); const z = -V.z; V.applyMatrix4(camera.projectionMatrix); return [(V.x + 1) * W / 2, (1 - V.y) * H / 2, cam.d - z, H / (2 * TAN * z)]; };
  const far = q => cam.t * Math.max(0, Math.min(1, .35 - q[2] / 420));
  const text = (t, x, y, size, al, w, o) => { g.globalAlpha = o; g.font = `${w} ${size}px ${FONT}`; g.textAlign = al; g.textBaseline = 'middle'; if (cam.t > .3) { g.lineJoin = 'round'; g.lineWidth = 4; g.strokeStyle = '#d3d6d7cc'; g.strokeText(t, x, y + 1); } g.fillStyle = '#17181a'; g.fillText(t, x, y + 1); g.globalAlpha = 1; };

  const draw = now => {
    raf = 0; if (!L || W < 2) return; let busy = false;
    if (goal) { const u = calm.matches ? 1 : Math.max(0, Math.min(1, (now - goal.t) / 1000)), e = u < .5 ? 4 * u ** 3 : 1 - (2 - 2 * u) ** 3 / 2; for (const k in goal.to) cam[k] = goal.from[k] + (goal.to[k] - goal.from[k]) * e; if (u >= 1) goal = null; else busy = true; }
    if (st.sel !== seenSel) { seenSel = st.sel; im = st.sel === null ? null : impact(P.used, st.sel); since = now; }
    aim();
    const age = calm.matches ? 1e6 : now - since, hist = st.lens === 'history' && !im, near = (a, b, k = .18) => { const d = b - a; if (calm.matches || Math.abs(d) < .008) return b; busy = true; return a + d * k; };
    const home = im && tipOf.get(st.sel), me = home?.kind === 'file' ? home : null, hover = st.hover === null ? null : typeof st.hover === 'number' ? tipOf.get(st.hover) ?? null : st.hover;
    if (im && age < 1500) busy = true;
    if (shape !== cam.t) {
      shape = cam.t; const at = (o, r0, r1) => { bend(o.tube, o.flat.map((v, i) => lerp(v, o.tall[i], cam.t)), r0, r1); o.p = lerp(o.a, o.b, cam.t); o.m.position.set(...o.p); };
      for (const d of L.groups) { at(d, 5.4, 3.6); d.m.scale.setScalar(11); for (const t of d.tips) at(t, 2.3, 1.3); }
      hub.position.set(...lerp(L.root.a, L.root.b, cam.t)); hub.scale.setScalar(19);
    }
    for (const t of L.tips) {
      let depth = -1, hit = 0; if (im) for (const i of t.files) { const r = im.get(i); if (r && r.d) { hit++; if (depth < 0 || r.d < depth) depth = r.d; } }
      if (t === me) depth = 0; t.hit = hit; const lit = !im || (depth >= 0 && age > Math.min(depth, 5) * 280); t.v = near(t.v, lit || t === home ? 1 : 0); t.q = pr(t.p); t.hot = im && lit ? depth : -1;
      const k = (t.edits / L.most) ** .9, want = hist ? (k < .5 ? WHITE.clone().lerp(PALE, k * 2) : PALE.clone().lerp(SIG, k * 2 - 1)) : t === me ? BLACK : t.hot === 1 ? SIG : t.hot > 1 ? PALE : im ? GREY : t.kind === 'file' ? WHITE : FOLDER, c = t.m.material.color;
      if (calm.matches) c.copy(want); else { c.lerp(want, .2); if (Math.abs(c.r - want.r) + Math.abs(c.g - want.g) + Math.abs(c.b - want.b) > .01) busy = true; }
      t.size = near(t.size, hist ? .65 + k * 1.05 : t === me ? 1.55 : t === hover ? 1.35 : 1); t.m.material.emissive.copy(c); t.m.material.emissiveIntensity = near(t.m.material.emissiveIntensity, t.hot === 1 ? .55 : t.hot > 1 || hist ? .35 : im ? 0 : .16);
      t.m.scale.setScalar(Math.max(.01, t.r * t.size)); t.tube.material.color.copy(MIST).lerp(STEM, t.v);
    }
    for (const d of L.groups) { d.v = near(d.v, !im || d.tips.some(t => t.hit || t === home) ? 1 : 0); d.q = pr(d.p); d.m.material.color.copy(GREY).lerp(BLACK, d.v); d.tube.material.color.copy(MIST).lerp(STEM, d.v); }
    // Cables: from the selected file to everything that uses it, or the chain to whatever is pointed at.
    const ties = new Map(), chain = new Set(), tie = (a, b, pale, u) => { if (a && b && a !== b && !ties.has(b)) ties.set(b, [a, b, pale, u]); };
    if (im && hover && home) {
      const goalFile = hover.files.filter(i => im.get(i)?.d).sort((a, b) => im.get(a).d - im.get(b).d)[0], end = typeof st.hover === 'number' ? st.hover : goalFile;
      for (let i = end; i !== undefined && i !== -1 && im.has(i); i = im.get(i).via) { const a = im.get(i).via; chain.add(tipOf.get(i)); if (a !== -1) tie(tipOf.get(a), tipOf.get(i), im.get(i).d > 1, 1); }
    }
    if (im && home && !ties.size) for (const [i, r] of im) if (r.d === 1) tie(home, tipOf.get(i), false, ease((age - 60) / 650));
    const list = [...ties.values()]; cables.forEach((o, i) => { if (list[i]) cable(o, ...list[i]); else o.visible = false; });
    const e = L.ext, z = (e.y0 + e.y1) / 2 * (1 - cam.t), half = Math.max(560, (Math.max(e.x1, -e.x0, (e.y1 - e.y0) / 2) + 60) * (1 - cam.t)) + 160, sc = sun.shadow.camera;
    sun.position.set(-520, 1500, -560 + z); sun.target.position.set(0, 0, z); if (sc.right !== half) { sc.left = sc.bottom = -half; sc.right = sc.top = half; sc.near = 100; sc.far = 4000; sc.updateProjectionMatrix(); }
    R.render(scene, camera);

    const dpr = Math.min(2, devicePixelRatio || 1); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H);
    const size = Math.max(13, Math.min(20, 15.5 * cam.s)), room = 28 * cam.s > 14.5, used = [], ds = Math.max(15, Math.min(26, 20 * cam.s)), rq = pr(lerp(L.root.a, L.root.b, cam.t));
    for (const d of L.groups) { const r = 11 * d.q[3]; g.font = `600 ${ds}px ${FONT}`; d.text = d.label.length > 24 ? `…${d.label.slice(-23)}` : d.label; const w = g.measureText(d.text).width, y = d.q[1] - r - ds * .72; d.box = [d.q[0] - Math.max(w / 2, r), y - ds * .6, d.q[0] + Math.max(w / 2, r), d.q[1] + r]; used.push(d.box); }
    const name = t => {
      t.box = null; const keen = t === me || t === hover || t.hot === 1 || chain.has(t), side = cam.t < .5 ? t.side : t.q[0] > rq[0] ? 1 : -1, x = t.q[0] + side * (t.r * t.size * t.q[3] + 8), y = t.q[1], o = far(t.q);
      if (cam.t < .5 ? !room && !keen : !keen && (o > .5 || (im && t.hot < 0))) return;
      const count = hist ? (t.edits && t.kind === 'more' ? `(${t.edits})` : t.edits || '') : t.kind !== 'dir' ? '' : im && t.hit ? `${t.hit} of ${t.files.length}` : t.files.length, s = t.label + (count === '' ? '' : `  ${count}`);
      const w = keen ? 600 : t.kind === 'file' ? 500 : 600, z = t === me ? size + 1 : size; g.font = `${w} ${z}px ${FONT}`; const n = g.measureText(s).width, b = [side > 0 ? x : x - n, y - size * .62, side > 0 ? x + n : x, y + size * .62];
      if (cam.t >= .5) { if (t !== me && t !== hover && used.some(q => b[0] < q[2] && b[2] > q[0] && b[1] < q[3] && b[3] > q[1])) return; used.push(b); } t.box = b;
      if (t === me) { g.fillStyle = '#17181a'; g.beginPath(); g.roundRect(b[0] - (side > 0 ? 1 : 8), b[1] - 4, n + 9, size * 1.24 + 8, 5); g.fill(); g.textAlign = side > 0 ? 'left' : 'right'; g.textBaseline = 'middle'; g.fillStyle = '#fff'; g.fillText(s, x + (side > 0 ? 3 : -4), y + 1); }
      else text(s, x, y, z, side > 0 ? 'left' : 'right', w, keen ? 1 : (.42 + .58 * t.v) * (1 - o * .6));
    };
    const rank = t => t === me || t === hover ? 1e6 : (t.hot > 0 ? 1e4 / t.hot : 0) + t.q[2];
    (cam.t < .5 ? L.tips : [...L.tips].sort((a, b) => rank(b) - rank(a))).forEach(name);
    for (const d of L.groups) text(d.text, d.q[0], d.q[1] - 11 * d.q[3] - ds * .72, ds, 'center', 600, (.42 + .58 * d.v) * (1 - far(d.q) * .35));
    if (busy) go();
  };
  const go = () => { if (!raf) raf = requestAnimationFrame(draw); };
  const fly = to => { const all = { ...(goal ? goal.to : {}), ...to }, from = {}; for (const k in all) from[k] = cam[k]; goal = { from, to: all, t: performance.now() }; go(); };
  const home = () => {
    const h = H - top - 84, e = L.ext; if (st.view === 3) return { s: Math.min(W / 740, h / 735), ox: 0, oy: 0 };
    if (L.slim) { const s = Math.min(1.2, (W - 20) / (e.x1 - e.x0)); return { s, ox: -(e.x0 + e.x1) / 2 * s, oy: -h / 2 - e.y0 * s + 8 }; }
    const s = Math.min(1.25, (W - 24) / (e.x1 - e.x0), h / (e.y1 - e.y0)); return { s, ox: -(e.x0 + e.x1) / 2 * s, oy: -(e.y0 + e.y1) / 2 * s };
  };
  const settle = () => { if (goal) { if ('t' in goal.to) cam.t = goal.to.t; goal = null; } };
  const inb = (b, x, y) => b && x > b[0] - 4 && x < b[2] + 4 && y > b[1] - 3 && y < b[3] + 3;
  return {
    show, go, fly, home, cam, settle,
    get layout() { return L; }, tip: i => tipOf.get(i),
    resize(w, h, t) { W = w; H = h; top = t; const r = Math.min(2, devicePixelRatio || 1); tags.width = W * r; tags.height = H * r; R.setPixelRatio(r); R.setSize(W, H, false); },
    jump(to) { goal = null; Object.assign(cam, to); cancelAnimationFrame(raf); draw(performance.now()); },
    reveal(t) { if (t?.q && (t.q[0] < 50 || t.q[0] > W - 50 || t.q[1] < top || t.q[1] > H - 90)) fly({ ox: cam.ox - (t.q[0] - W / 2), oy: cam.oy - (t.q[1] - H / 2 - mid()) }); },
    zoom(k, x = W / 2, y = H / 2 + mid()) { const s = Math.max(.25, Math.min(4, cam.s * k)), u = s / cam.s; x -= W / 2; y -= H / 2 + mid(); return { s, ox: x - (x - cam.ox) * u, oy: y - (y - cam.oy) * u }; },
    group: (x, y) => L?.groups.find(d => inb(d.box, x, y)),
    under: (x, y) => { if (!L?.tips[0]?.q) return null; const far2 = t => Math.hypot(x - t.q[0], y - t.q[1]); return L.tips.filter(t => far2(t) < Math.max(11, t.r * t.q[3] * 1.4)).sort((a, b) => far2(a) - far2(b))[0] ?? L.tips.find(t => inb(t.box, x, y)) ?? null; },
  };
}
