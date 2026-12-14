import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyze, answer, evaluate, rowInput, rows, validateWorld } from '../src/engine/index.js';
import { enumerateRules } from '../src/engine/grammar.js';

const grid = (sizes, K, labels = {}) => {
  const base = validateWorld({
    variables: sizes.map((s, i) => ({ id: `v${i}`, values: Array.from({ length: s }, (_, j) => `x${j}`) })),
    outcome: { label: 'o', values: ['T', 'F'] },
    settings: { maxLiterals: K },
  });
  return { ...base, examples: Object.entries(labels).map(([row, outcome]) => ({ input: rowInput(base, Number(row)), outcome })) };
};

const library = () => ({
  title: 'Library loans',
  variables: [
    { id: 'member', label: 'Has a library card', values: ['yes', 'no'] },
    { id: 'overdue', label: 'Has overdue books', values: ['yes', 'no'] },
    { id: 'kind', label: 'Item type', values: ['book', 'dvd', 'reference'] },
  ],
  outcome: { label: 'Loan allowed', values: ['yes', 'no'] },
  examples: [
    { input: { member: 'yes', overdue: 'no', kind: 'book' }, outcome: 'yes' },
    { input: { member: 'no', overdue: 'no', kind: 'book' }, outcome: 'no' },
    { input: { member: 'yes', overdue: 'yes', kind: 'dvd' }, outcome: 'no' },
  ],
});

/** Independent oracle: survivors by direct evaluation, then the best question by brute force. */
function oracleQuestion(world) {
  const w = validateWorld(world);
  const all = rows(w);
  const yes = w.outcome.values[0];
  const alive = enumerateRules(w).rules.filter((r) => w.examples.every((e) => evaluate(r.tree, e.input) === (e.outcome === yes)));
  const labelled = new Set(w.examples.map((e) => all.find((x) => JSON.stringify(x.input) === JSON.stringify(e.input)).row));
  const dist = (a, b) => w.variables.filter((v) => a[v.id] !== b[v.id]).length;
  let best = null;
  for (const { row, input } of all) {
    if (labelled.has(row)) continue;
    const y = alive.filter((r) => evaluate(r.tree, input)).length;
    const n = alive.length - y;
    if (!y || !n) continue;
    const d = labelled.size ? Math.min(...[...labelled].map((l) => dist(input, all[l].input))) : 0;
    const key = [Math.max(y, n), d, row];
    if (!best || key[0] < best.key[0] || (key[0] === best.key[0] && (key[1] < best.key[1] || (key[1] === best.key[1] && key[2] < best.key[2])))) {
      best = { key, row, y, n };
    }
  }
  return { alive, best };
}

test('library world: ambiguous, with an optimal question and two witnessed worlds', () => {
  const r = analyze(library());
  assert.equal(r.status, 'ambiguous');
  assert.equal(r.complete, true);
  assert.equal(r.truncation, null);
  const { alive, best } = oracleQuestion(library());
  assert.equal(r.survivors.count, alive.length);
  assert.equal(r.question.row, best.row);
  assert.deepEqual(r.question.split, [{ outcome: 'yes', count: best.y }, { outcome: 'no', count: best.n }]);
  assert.equal(r.question.optimal, true);
  // The two worlds really disagree on the question row, as labelled.
  const q = r.question.input;
  assert.equal(evaluate(r.worlds[0].rule.tree, q), true);
  assert.equal(evaluate(r.worlds[1].rule.tree, q), false);
  assert.equal(r.worlds[0].prediction, 'yes');
  assert.equal(r.worlds[1].prediction, 'no');
  // Both worlds fit every example.
  for (const wld of r.worlds) for (const e of library().examples) assert.equal(evaluate(wld.rule.tree, e.input), e.outcome === 'yes');
  // differingRows is exact.
  const diff = rows(validateWorld(library())).filter(({ input }) => evaluate(r.worlds[0].rule.tree, input) !== evaluate(r.worlds[1].rule.tree, input));
  assert.equal(r.differingRows.count, diff.length);
  assert.deepEqual(r.differingRows.rows, diff.map((d) => d.row).slice(0, 12));
});

for (const [name, sizes, K, labels] of [
  ['no examples', [2, 3], 2, {}],
  ['one example', [2, 2, 2], 3, { 5: 'T' }],
  ['mixed', [3, 3], 3, { 0: 'T', 4: 'F', 8: 'T' }],
  ['many', [2, 2, 3], 4, { 0: 'T', 3: 'F', 7: 'F', 10: 'T' }],
]) {
  test(`question matches the brute-force oracle: ${name}`, () => {
    const w = grid(sizes, K, labels);
    const r = analyze(w);
    const { alive, best } = oracleQuestion(w);
    assert.equal(r.survivors.count, alive.length);
    if (!best) {
      assert.equal(r.question, null);
      return;
    }
    assert.equal(r.question.row, best.row);
    assert.equal(r.question.split[0].count, best.y);
    assert.equal(r.question.split[1].count, best.n);
    assert.equal(r.question.split[0].count + r.question.split[1].count, r.survivors.count);
  });
}

test('tie-break prefers rows close to existing examples, then the lowest row', () => {
  // With no examples, every row has distance 0, so the lowest best-split row wins.
  const r = analyze(grid([2, 2], 1));
  const { best } = oracleQuestion(grid([2, 2], 1));
  assert.equal(r.question.row, best.row);
  assert.equal(r.question.distance, 0);
});

test('resolved: complete search, survivors agree on every open row', () => {
  // K=1 on 2x2 with three labels: only "v0 = x0" fits, so row 3 is decided.
  const r = analyze(grid([2, 2], 1, { 0: 'T', 1: 'T', 2: 'F' }));
  assert.equal(r.status, 'resolved');
  assert.equal(r.complete, true);
  assert.equal(r.question, null);
  assert.equal(r.worlds, null);
  assert.deepEqual(r.survivors.listed.map((x) => x.text), ['v0 = x0']);
});

test('resolved also when every row is labelled', () => {
  const r = analyze(grid([2, 2], 2, { 0: 'T', 1: 'F', 2: 'F', 3: 'F' }));
  assert.equal(r.status, 'resolved');
  assert.equal(r.rows.labelled, 4);
});

test('no-rule-fits: XOR needs 4 literals, so K=1 fails with a deletion-minimal conflict', () => {
  const w = grid([2, 2], 1, { 0: 'T', 1: 'F', 2: 'F', 3: 'T' });
  const r = analyze(w);
  assert.equal(r.status, 'no-rule-fits');
  assert.equal(r.conflict.kind, 'no-rule-fits');
  assert.equal(r.conflict.minimality, 'deletion-minimal');
  const rules = enumerateRules(validateWorld(w)).rules;
  const fits = (idx) => rules.some((rule) => idx.every((i) => evaluate(rule.tree, w.examples[i].input) === (w.examples[i].outcome === 'T')));
  assert.equal(fits(r.conflict.examples), false, 'the reported set has no fitting rule');
  for (const i of r.conflict.examples) assert.equal(fits(r.conflict.examples.filter((x) => x !== i)), true, `dropping ${i} lets a rule fit`);
  // With K=4 the same labels fit (XOR is expressible), so this is "grammar too small".
  assert.equal(analyze({ ...w, settings: { maxLiterals: 4 } }).status, 'resolved');
});

test('conflicting-observations wins even when truncated', () => {
  const base = grid([2, 2], 2, { 1: 'T' });
  const w = { ...base, examples: [...base.examples, { input: rowInput(base, 1), outcome: 'F' }, { input: rowInput(base, 1), outcome: 'T' }] };
  for (const opts of [{}, { maxWork: 1 }]) {
    const r = analyze(w, opts);
    assert.equal(r.status, 'conflicting-observations');
    assert.deepEqual(r.conflict, { kind: 'conflicting-observations', rows: [{ row: 1, input: { v0: 'x0', v1: 'x1' }, outcomes: ['T', 'F'] }] });
    assert.equal(r.question, null);
  }
});

test('unresolved-search: truncated with no retained fit is never called no-rule-fits', () => {
  const r = analyze(grid([2, 2], 4, { 0: 'T', 1: 'F', 2: 'F', 3: 'T' }), { maxWork: 1 });
  assert.equal(r.complete, false);
  assert.equal(r.status, 'unresolved-search');
  assert.equal(r.conflict, null);
  assert.deepEqual(r.truncation, { reason: 'work', limit: 1 });
});

test('unresolved-search also covers truncated survivors that agree: never called resolved', () => {
  const w = grid([2, 2], 4, { 0: 'T', 1: 'T', 2: 'F' });
  const cut = analyze(w, { maxWork: 1 });
  assert.equal(cut.status, 'unresolved-search');
  assert.equal(cut.complete, false);
  assert.equal(cut.question, null);
  assert.ok(cut.survivors.count >= 1);
  const full = analyze(w);
  assert.equal(full.status, 'ambiguous', 'past the cut, rules disagree after all');
});

test('a truncated ambiguous result never claims an optimal question', () => {
  const r = analyze(grid([3, 3, 3], 4, { 0: 'T', 13: 'F' }), { maxWork: 3000 });
  assert.equal(r.complete, false);
  assert.equal(r.status, 'ambiguous');
  assert.equal(r.question.optimal, false);
});

test('answering the question shrinks the survivors', () => {
  let w = validateWorld(library());
  let prev = analyze(w);
  for (let i = 0; i < 4 && prev.question; i++) {
    w = answer(w, prev.question.row, 'no');
    const next = analyze(w);
    assert.ok(next.survivors.count < prev.survivors.count, 'strictly fewer survivors');
    assert.ok(next.survivors.count <= Math.max(...prev.question.split.map((s) => s.count)));
    prev = next;
  }
});

test('analyze is pure, deterministic and JSON-serialisable', () => {
  const input = library();
  const before = JSON.stringify(input);
  const a = analyze(input);
  const b = analyze(input);
  assert.equal(JSON.stringify(input), before, 'input untouched');
  assert.equal(JSON.stringify(a), JSON.stringify(b));
  assert.deepEqual(JSON.parse(JSON.stringify(a)), a, 'no BigInt or undefined in the result');
});

test('maxListed and maxDiffRows bound the lists but not the counts', () => {
  const r = analyze(grid([2, 2, 3], 4), { maxListed: 3, maxDiffRows: 1 });
  assert.equal(r.survivors.listed.length, 3);
  assert.ok(r.survivors.count > 3);
  assert.ok(r.differingRows.rows.length <= 1);
  assert.ok(r.differingRows.count >= r.differingRows.rows.length);
});

test('analyze options: list bounds allow zero, reject malformed values', async () => {
  const { analyze } = await import('../src/engine/analyze.js');
  const world = {
    variables: [
      { id: 'a', values: ['x', 'y'] },
      { id: 'b', values: ['x', 'y', 'z'] },
    ],
    outcome: { label: 'out', values: ['t', 'f'] },
    examples: [{ input: { a: 'x', b: 'x' }, outcome: 't' }],
  };
  const def = analyze(world);
  const zero = analyze(world, { maxListed: 0, maxDiffRows: 0 });
  assert.equal(zero.survivors.listed.length, 0);
  assert.equal(zero.survivors.count, def.survivors.count);
  assert.equal(zero.differingRows.rows.length, 0);
  assert.equal(zero.differingRows.count, def.differingRows.count);
  assert.equal(analyze(world, { maxListed: 3 }).survivors.listed.length, 3);
  for (const o of [
    { maxListed: -1 },
    { maxListed: 1001 },
    { maxListed: NaN },
    { maxListed: Infinity },
    { maxListed: null },
    { maxListed: 1.5 },
    { maxDiffRows: -1 },
    { maxDiffRows: 257 },
    { maxDiffRows: '3' },
    { maxBehaviours: 1 },
    { maxWork: NaN },
  ]) assert.throws(() => analyze(world, o), RangeError, JSON.stringify(o));
  assert.throws(() => analyze(world, null), TypeError);
  const capped = analyze(world, { maxBehaviours: 2 });
  assert.equal(capped.complete, false);
  assert.ok(capped.grammar.behaviours <= 2);
});
