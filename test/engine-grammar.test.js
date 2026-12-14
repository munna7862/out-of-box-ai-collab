import { test } from 'node:test';
import assert from 'node:assert/strict';
import { enumerateRules, literals, treeText, valueText } from '../src/engine/grammar.js';
import { evaluate, labelMasks, survivors, treeCost } from '../src/engine/fit.js';
import { rowInput, rows, validateWorld } from '../src/engine/world.js';

const world = (sizes, K, examples = []) =>
  validateWorld({
    variables: sizes.map((s, i) => ({ id: `v${i}`, values: Array.from({ length: s }, (_, j) => `x${j}`) })),
    outcome: { label: 'o', values: ['T', 'F'] },
    examples,
    settings: { maxLiterals: K },
  });

const maskOf = (w, tree) => rows(w).reduce((m, { row, input }) => (evaluate(tree, input) ? m | (1n << BigInt(row)) : m), 0n);

/**
 * Brute-force oracle: builds EVERY formula (not just representatives) up to cost K
 * and returns the minimum cost of each behaviour.
 */
function oracle(w, K) {
  const lits = [];
  for (const v of w.variables) for (const value of v.values) for (const op of ['eq', 'ne']) lits.push({ op, var: v.id, value });
  const byCost = [[{ op: 'const', value: false }, { op: 'const', value: true }], lits];
  for (let c = 2; c <= K; c++) {
    const level = [];
    for (let a = 1; a < c; a++) for (const x of byCost[a]) for (const y of byCost[c - a]) for (const op of ['and', 'or']) level.push({ op, args: [x, y] });
    byCost.push(level);
  }
  const minCost = new Map();
  byCost.forEach((level, c) => {
    for (const t of level) {
      const m = maskOf(w, t);
      if (!minCost.has(m)) minCost.set(m, c);
    }
  });
  return minCost;
}

for (const [sizes, K] of [
  [[2, 2], 4],
  [[2, 3], 3],
  [[3, 2], 4],
  [[2, 2, 2], 3],
]) {
  test(`grammar is complete with exact minimum costs: ${sizes.join('x')}, K=${K}`, () => {
    const w = world(sizes, K);
    const expected = oracle(w, K);
    const got = enumerateRules(w);
    assert.equal(got.complete, true);
    assert.equal(got.rules.length, expected.size, 'same number of distinct behaviours');
    for (const r of got.rules) {
      assert.equal(expected.get(r.mask), r.cost, `min cost of ${r.text}`);
    }
  });
}

test('each rule is self-consistent: mask, cost, text and tree agree', () => {
  const w = world([2, 3, 2], 3);
  const { rules } = enumerateRules(w);
  const masks = new Set();
  for (const r of rules) {
    assert.equal(maskOf(w, r.tree), r.mask, r.text);
    assert.equal(treeCost(r.tree), r.cost, r.text);
    assert.equal(treeText(r.tree), r.text);
    assert.ok(!masks.has(r.mask), `behaviour listed twice: ${r.text}`);
    masks.add(r.mask);
  }
});

test('rules are ordered by cost then text, and enumeration is deterministic', () => {
  const w = world([2, 3, 2], 3);
  const a = enumerateRules(w).rules;
  const b = enumerateRules(w).rules;
  assert.deepEqual(a.map((r) => r.text), b.map((r) => r.text));
  for (let i = 1; i < a.length; i++) {
    assert.ok(a[i - 1].cost < a[i].cost || (a[i - 1].cost === a[i].cost && a[i - 1].text < a[i].text), `${a[i - 1].text} before ${a[i].text}`);
  }
  assert.equal(a[0].text, 'always');
  assert.equal(a[1].text, 'never');
});

test('constants are cost 0, so unanimity is representable even at K=1', () => {
  const w = world([2, 2], 1);
  const { rules } = enumerateRules(w);
  assert.deepEqual(rules.filter((r) => r.cost === 0).map((r) => r.text), ['always', 'never']);
  assert.ok(rules.every((r) => r.cost <= 1));
});

test('two-valued variables: a ≠ x and a = y collapse into one literal', () => {
  const w = world([2, 3], 1);
  const lits = literals(w);
  // v0: 2 distinct literal behaviours (v0 = x0, v0 = x1); v1: 3 eq + 3 ne = 6.
  assert.equal(lits.length, 8);
  assert.ok(lits.some((r) => r.text === 'v0 = x0'));
  assert.ok(!lits.some((r) => r.text === 'v0 ≠ x1'), 'the = form is the representative');
});

test('nested AND/OR get parentheses and arguments are sorted', () => {
  const w = world([2, 2, 2], 3);
  const texts = enumerateRules(w).rules.map((r) => r.text);
  assert.ok(texts.some((t) => /^\(v\d = x\d OR v\d = x\d\) AND v\d = x\d$/.test(t) || /AND \(.* OR .*\)/.test(t)), 'mixed nesting shows parentheses');
  for (const t of texts.filter((x) => !x.includes('(') && x.includes(' AND '))) {
    const parts = t.split(' AND ');
    assert.deepEqual([...parts].sort(), parts, t);
  }
});

test('work cap truncates deterministically and says so', () => {
  const w = world([3, 3, 3], 4);
  const a = enumerateRules(w, { maxWork: 5000 });
  const b = enumerateRules(w, { maxWork: 5000 });
  assert.equal(a.complete, false);
  assert.deepEqual(a.truncation, { reason: 'work', limit: 5000 });
  assert.deepEqual(a.rules.map((r) => r.text), b.rules.map((r) => r.text));
  const full = enumerateRules(w);
  assert.equal(full.complete, true);
  assert.ok(a.rules.length < full.rules.length);
  // Every retained behaviour is real and has its true minimum cost.
  const fullCost = new Map(full.rules.map((r) => [r.mask, r.cost]));
  for (const r of a.rules) assert.equal(fullCost.get(r.mask), r.cost, r.text);
});

test('behaviour cap truncates and never exceeds the cap', () => {
  const w = world([3, 3, 3], 4);
  const r = enumerateRules(w, { maxBehaviours: 300 });
  assert.equal(r.complete, false);
  assert.deepEqual(r.truncation, { reason: 'behaviours', limit: 300 });
  assert.ok(r.rules.length <= 300);
});

test('the biggest world stays fast thanks to the caps', () => {
  const w = world([4, 4, 4, 4], 5);
  const t = Date.now();
  const r = enumerateRules(w);
  assert.ok(Date.now() - t < 15000, `took ${Date.now() - t} ms`);
  assert.equal(r.complete, false);
  assert.ok(r.rules.length <= 200_000);
});

test('survivors are exactly the rules that fit every label', () => {
  const ex = [
    { input: { v0: 'x0', v1: 'x0' }, outcome: 'T' },
    { input: { v0: 'x1', v1: 'x2' }, outcome: 'F' },
  ];
  const w = world([2, 3], 3, ex);
  const { rules } = enumerateRules(w);
  const m = labelMasks(w);
  assert.equal(m.labelled, 2);
  assert.deepEqual(m.conflicts, []);
  const fit = survivors(rules, m.positive, m.negative);
  const byHand = rules.filter((r) => ex.every((e) => evaluate(r.tree, e.input) === (e.outcome === 'T')));
  assert.deepEqual(fit.map((r) => r.text), byHand.map((r) => r.text));
  assert.ok(fit.length > 1 && fit.length < rules.length);
});

test('conflicting labels on one row are reported, duplicates are not', () => {
  const same = { input: { v0: 'x0', v1: 'x1' }, outcome: 'T' };
  const w = world([2, 3], 2, [same, same, { input: { v0: 'x1', v1: 'x1' }, outcome: 'T' }, { input: { v0: 'x1', v1: 'x1' }, outcome: 'F' }]);
  const m = labelMasks(w);
  assert.equal(m.labelled, 2);
  assert.deepEqual(m.conflicts, [{ row: 4, outcomes: ['T', 'F'] }]);
  assert.deepEqual(rowInput(w, 4), { v0: 'x1', v1: 'x1' });
  assert.equal(m.positive, 1n << 1n);
  assert.equal(m.negative, 0n);
});

test('unusual values are quoted in rule text so it cannot be misread', () => {
  assert.equal(valueText('dvd'), 'dvd');
  assert.equal(valueText('x-1.5_b'), 'x-1.5_b');
  assert.equal(valueText('dvd box'), '"dvd box"');
  assert.equal(valueText('a = b'), '"a = b"');
  assert.equal(valueText('AND'), '"AND"');
  assert.equal(valueText('never'), '"never"');
  assert.equal(valueText('say "hi"'), '"say \\"hi\\""');
  const w = validateWorld({
    variables: [{ id: 'kind', values: ['dvd box', 'OR'] }, { id: 'b', values: ['p', 'q'] }],
    outcome: { label: 'o', values: ['T', 'F'] },
    settings: { maxLiterals: 2 },
  });
  const texts = enumerateRules(w).rules.map((r) => r.text);
  assert.ok(texts.includes('kind = "dvd box"'), texts.join('\n'));
  assert.ok(texts.some((t) => t.includes('kind = "dvd box" AND b = p') || t.includes('b = p AND kind = "dvd box"')));
  assert.ok(!texts.some((t) => / = OR\b/.test(t)), 'reserved word values are quoted');
});

test('search options: defaults only when omitted, bounded integers otherwise', async () => {
  const { enumerateRules, DEFAULT_MAX_WORK, DEFAULT_MAX_BEHAVIOURS } = await import('../src/engine/grammar.js');
  const { validateWorld } = await import('../src/engine/world.js');
  const w = validateWorld({
    variables: [
      { id: 'a', values: ['x', 'y'] },
      { id: 'b', values: ['x', 'y'] },
    ],
    outcome: { label: 'out', values: ['t', 'f'] },
  });
  const full = enumerateRules(w);
  assert.equal(full.complete, true);
  assert.deepEqual(enumerateRules(w, {}).rules.length, full.rules.length);
  assert.deepEqual(enumerateRules(w, { maxWork: undefined }).rules.length, full.rules.length);

  const two = enumerateRules(w, { maxBehaviours: 2 });
  assert.equal(two.complete, false);
  assert.ok(two.rules.length <= 2);
  assert.deepEqual(two.truncation, { reason: 'behaviours', limit: 2 });

  const zeroWork = enumerateRules(w, { maxWork: 0 });
  assert.equal(zeroWork.complete, false);
  assert.equal(zeroWork.truncation.reason, 'work');

  const bad = [
    { maxBehaviours: 1 },
    { maxBehaviours: 0 },
    { maxBehaviours: -1 },
    { maxBehaviours: DEFAULT_MAX_BEHAVIOURS + 1 },
    { maxBehaviours: NaN },
    { maxBehaviours: Infinity },
    { maxBehaviours: 2.5 },
    { maxBehaviours: '10' },
    { maxBehaviours: null },
    { maxWork: -1 },
    { maxWork: DEFAULT_MAX_WORK + 1 },
    { maxWork: NaN },
    { maxWork: -Infinity },
    { maxWork: null },
  ];
  for (const o of bad) assert.throws(() => enumerateRules(w, o), RangeError, JSON.stringify(o));
  for (const o of [null, 5, 'x', [], new Date()]) assert.throws(() => enumerateRules(w, o), TypeError);
});
