import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildTree, plan, arrange, impact, shorten } from '../web/layout.js';

const many = (dir, n) => Array.from({ length: n }, (_, i) => `${dir}/f${String(i).padStart(4, '0')}.ts`);
const check = (ids, focus = { path: '' }, o = {}) => {
  const tree = buildTree(ids), p = plan(tree, ids, focus, o), seen = p.tips.flatMap(t => t.files).sort((a, b) => a - b), want = [...(focus.subset ?? p.node.files)].sort((a, b) => a - b);
  assert.deepEqual(seen, want, 'every file is under exactly one tip');
  const { yaw } = arrange(p, false); assert.ok(Number.isFinite(yaw)); for (const t of p.tips) assert.ok([...t.a, ...t.b].every(Number.isFinite)); arrange(p, true); return p;
};
test('small projects show every file', () => { const p = check(['src/a.ts', 'src/b/c.ts', 'x.js']); assert.deepEqual(p.tips.map(t => t.name), ['a.ts', 'b/c.ts', 'x.js']); });
test('one file works', () => check(['a.ts']));
test('large projects stay within the budget', () => { const ids = [...many('a', 900), ...many('b/c', 300), ...many('b/d', 10), ...many('e', 2)]; const p = check(ids, { path: '' }, { budget: 50 }); assert.ok(p.tips.length <= 50); assert.equal(p.groups.find(g => g.label === 'e').tips.length, 2); });
test('many folders are grouped', () => { const p = check(Array.from({ length: 40 }, (_, i) => `d${i}/a.ts`)); assert.equal(p.groups.length, 12); assert.equal(p.groups.at(-1).label, 'other folders'); });
test('a chosen file is always shown', () => { const ids = [...many('a', 400), ...many('b/c', 80)]; for (const pin of [0, 399, 450]) assert.ok(check(ids, { path: '' }, { pin, budget: 30 }).tips.some(t => t.kind === 'file' && t.files[0] === pin)); });
test('a huge folder can be opened part by part until files appear', () => {
  const ids = many('a', 2000); let focus = { path: 'a' }, steps = 0, p;
  for (; steps < 6; steps++) { p = check(ids, focus); const more = p.tips.find(t => t.kind === 'more'); if (!more) break; focus = { path: 'a', subset: more.subset ?? more.files }; }
  assert.ok(steps < 6);
});
test('impact records the shortest path', () => { const m = impact([[1, 2], [2], [3], []], 0); assert.deepEqual([...m].map(([i, r]) => [i, r.d, r.via]), [[0, 0, -1], [1, 1, 0], [2, 1, 0], [3, 2, 2]]); });
test('long names keep their ending', () => { const s = shorten('some/really/long/path/to/component.test.tsx'); assert.ok(s.length <= 26 && s.endsWith('.test.tsx')); });
