import test from 'node:test';
import assert from 'node:assert/strict';
import { normalize, edges, cycles, check, layout, toMermaid, toJson, fromJson, toHash, fromHash, names, NODE } from '../core.js';

const flow = (steps, given = []) => normalize({ title: 'T', given, steps });
const chain = () => flow([{ id: 'a', name: 'A', owner: 'agent', inputs: ['Topic'], outputs: ['notes'] }, { id: 'b', name: 'B', owner: 'human', inputs: ['Notes'], outputs: ['draft'], approval: true }, { id: 'c', name: 'C', owner: 'script', inputs: ['draft', 'notes'] }], ['topic']);

test('names split, trim and drop duplicates', () => assert.deepEqual(names(' a, B\nb,, c '), ['a', 'B', 'c']));
test('links follow matching data, ignoring case', () => {
  assert.deepEqual(edges(chain()), [{ from: 'a', to: 'b', labels: ['Notes'] }, { from: 'b', to: 'c', labels: ['draft'] }, { from: 'a', to: 'c', labels: ['notes'] }]);
  assert.deepEqual(check(chain()), []);
});
test('missing inputs are errors', () => {
  const r = check(flow([{ name: 'A', inputs: 'budget' }]));
  assert.equal(r.length, 1); assert.equal(r[0].level, 'error'); assert.match(r[0].message, /"budget"/);
});
test('finds cycles, self loops and separate groups', () => {
  assert.deepEqual(cycles(['a', 'b', 'c', 'd'], [{ from: 'a', to: 'b' }, { from: 'b', to: 'a' }, { from: 'b', to: 'c' }, { from: 'd', to: 'd' }]), [['a', 'b'], ['d']]);
  const r = check(flow([{ id: 'a', name: 'A', after: ['b'] }, { id: 'b', name: 'B', after: ['a'] }]));
  assert.match(r[0].message, /wait for each other.*A, B/);
  assert.match(check(flow([{ name: 'S', inputs: 'x', outputs: 'x' }]))[0].message, /waits for itself/);
});
test('warns on double producers and unused starting inputs', () => {
  const r = check(flow([{ name: 'A', outputs: 'x' }, { name: 'B', outputs: 'X' }], ['z']));
  assert.deepEqual(r.map((i) => i.level), ['warning', 'warning']);
});
test('layout puts steps below what they need, with no overlaps', () => {
  const steps = Array.from({ length: 20 }, (_, i) => ({ id: 's' + i, name: 'S' + i, after: i ? ['s' + Math.floor((i - 1) / 2), 's0'] : [] }));
  const g = layout(flow(steps)), at = Object.fromEntries(g.nodes.map((n) => [n.id, n]));
  for (const e of g.links) assert.ok(at[e.from].y < at[e.to].y);
  for (const a of g.nodes) for (const b of g.nodes) if (a !== b && a.y === b.y) assert.ok(Math.abs(a.x - b.x) >= NODE.w);
  for (const n of g.nodes) assert.ok(n.x >= 0 && n.x + NODE.w <= g.width && n.y + NODE.h <= g.height);
});
test('layout handles cycles and empty flows', () => {
  const g = layout(flow([{ id: 'a', after: ['b'] }, { id: 'b', after: ['a'] }]));
  assert.equal(g.links.filter((e) => e.back).length, 1);
  assert.ok(g.links.every((e) => !/NaN|undefined/.test(e.path)));
  assert.equal(layout(flow([])).width, 0);
});
test('mermaid has shapes, gates and escaped text', () => {
  const t = toMermaid(chain());
  assert.match(t, /n1\["A<br\/>agent"\]/); assert.match(t, /n2\(\["B<br\/>human"\]\)/); assert.match(t, /n3\[\["C<br\/>script"\]\]/);
  assert.match(t, /n2g\{"Approve\?"\} -->\|yes\| n2\n/); assert.match(t, /n1 -->\|"Notes"\| n2g/);
  const x = toMermaid(flow([{ name: 'say "hi" <b>' }]));
  assert.match(x, /say #34;hi#34; #60;b#62;/);
});
test('JSON and share links round trip, including other scripts', () => {
  const f = chain(); f.steps[0].name = 'Café 日本 🚀';
  assert.deepEqual(fromJson(toJson(f)), f); assert.deepEqual(fromHash('#' + toHash(f)), f);
  assert.match(toHash(f), /^w=[\w-]+$/);
});
test('bad input gives plain errors', () => {
  for (const t of ['', '{', '[]', 'null', '{"steps":[1]}', JSON.stringify({ steps: Array(61).fill({}) })]) assert.throws(() => fromJson(t), Error);
  for (const h of ['#w=', '#w=%%', '#w=abcd', '#x']) assert.throws(() => fromHash(h), /damaged/);
  const f = normalize({ steps: [{ id: 'a', owner: 'robot', after: ['zz', 'a', 'a'] }, { id: 'a' }] });
  assert.deepEqual(f.steps.map((s) => s.id), ['a', 's2']); assert.equal(f.steps[0].owner, 'agent'); assert.deepEqual(f.steps[0].after, ['a']);
});
