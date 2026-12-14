import { test } from 'node:test';
import assert from 'node:assert/strict';
import { answer, LIMITS, rowCount, rowIndex, rowInput, rows, unanswer, validateWorld, WorldError } from '../src/engine/index.js';

export const library = () => ({
  title: 'Library loans',
  variables: [
    { id: 'member', label: 'Has a library card', values: ['yes', 'no'] },
    { id: 'overdue', label: 'Has overdue books', values: ['yes', 'no'] },
    { id: 'kind', label: 'Item type', values: ['book', 'dvd', 'reference'] },
  ],
  outcome: { label: 'Loan allowed', values: ['yes', 'no'] },
  examples: [{ input: { member: 'yes', overdue: 'no', kind: 'book' }, outcome: 'yes' }],
});

const throwsAt = (fn, path) =>
  assert.throws(fn, (e) => e instanceof WorldError && e.path === path, `expected WorldError at ${path}`);

test('a valid world is normalized into a deep copy', () => {
  const input = library();
  const w = validateWorld(input);
  assert.deepEqual(w.settings, { maxLiterals: LIMITS.defaultMaxLiterals });
  assert.equal(w.examples.length, 1);
  w.variables[0].values.push('maybe');
  assert.equal(input.variables[0].values.length, 2, 'input not mutated through the copy');
  assert.deepEqual(validateWorld(JSON.stringify(input)), validateWorld(input), 'JSON string accepted');
});

test('labels default to ids and examples default to empty', () => {
  const w = validateWorld({ variables: [{ id: 'a', values: ['x', 'y'] }, { id: 'b', values: ['p', 'q'] }], outcome: { label: 'ok', values: ['T', 'F'] } });
  assert.equal(w.variables[0].label, 'a');
  assert.deepEqual(w.examples, []);
});

test('structure errors name the exact path', () => {
  throwsAt(() => validateWorld('{nope'), '$');
  throwsAt(() => validateWorld([]), '$');
  throwsAt(() => validateWorld({ ...library(), extra: 1 }), '$');
  throwsAt(() => validateWorld({ ...library(), title: '' }), '$.title');
  throwsAt(() => validateWorld({ ...library(), title: 'x'.repeat(81) }), '$.title');
  throwsAt(() => validateWorld({ ...library(), variables: library().variables.slice(0, 1) }), '$.variables');
  const seven = Array.from({ length: 7 }, (_, i) => ({ id: `v${i}`, values: ['a', 'b'] }));
  throwsAt(() => validateWorld({ ...library(), variables: seven, examples: [] }), '$.variables');
});

test('variable rules: ids, labels, values, row cap', () => {
  const withVar = (v) => ({ ...library(), examples: [], variables: [library().variables[0], v] });
  throwsAt(() => validateWorld(withVar({ id: '9lives', values: ['a', 'b'] })), '$.variables[1].id');
  throwsAt(() => validateWorld(withVar({ id: 'a b', values: ['a', 'b'] })), '$.variables[1].id');
  throwsAt(() => validateWorld(withVar({ id: 'x'.repeat(41), values: ['a', 'b'] })), '$.variables[1].id');
  throwsAt(() => validateWorld(withVar({ id: 'member', values: ['a', 'b'] })), '$.variables[1].id');
  throwsAt(() => validateWorld(withVar({ id: 'k', values: ['a'] })), '$.variables[1].values');
  throwsAt(() => validateWorld(withVar({ id: 'k', values: ['a', 'b', 'c', 'd', 'e'] })), '$.variables[1].values');
  throwsAt(() => validateWorld(withVar({ id: 'k', values: ['a', 'a'] })), '$.variables[1].values');
  throwsAt(() => validateWorld(withVar({ id: 'k', values: ['a', ' '] })), '$.variables[1].values[1]');
  throwsAt(() => validateWorld(withVar({ id: 'k', values: ['a', 2] })), '$.variables[1].values[1]');
  throwsAt(() => validateWorld(withVar({ id: 'k', label: 'x'.repeat(81), values: ['a', 'b'] })), '$.variables[1].label');
  throwsAt(() => validateWorld(withVar({ id: 'k', values: ['a', 'b'], color: 'red' })), '$.variables[1]');
  // 4^4 = 256 is allowed, 4^4 * 2 = 512 is not.
  const four = (n) => Array.from({ length: n }, (_, i) => ({ id: `v${i}`, values: ['a', 'b', 'c', 'd'] }));
  assert.equal(rowCount(validateWorld({ ...library(), examples: [], variables: four(4) })), 256);
  throwsAt(() => validateWorld({ ...library(), examples: [], variables: [...four(4), { id: 'z', values: ['a', 'b'] }] }), '$.variables');
});

test('outcome and examples are checked exactly', () => {
  throwsAt(() => validateWorld({ ...library(), outcome: { label: 'x', values: ['a'] } }), '$.outcome.values');
  throwsAt(() => validateWorld({ ...library(), outcome: { label: 'x', values: ['a', 'a'] } }), '$.outcome.values');
  throwsAt(() => validateWorld({ ...library(), outcome: { values: ['yes', 'no'] } }), '$.outcome.label');
  const ex = (e) => ({ ...library(), examples: [e] });
  throwsAt(() => validateWorld(ex({ input: { member: 'yes', overdue: 'no' }, outcome: 'yes' })), '$.examples[0].input');
  throwsAt(() => validateWorld(ex({ input: { member: 'yes', overdue: 'no', kind: 'book', x: 'y' }, outcome: 'yes' })), '$.examples[0].input');
  throwsAt(() => validateWorld(ex({ input: { member: 'maybe', overdue: 'no', kind: 'book' }, outcome: 'yes' })), '$.examples[0].input.member');
  throwsAt(() => validateWorld(ex({ input: { member: 'yes', overdue: 'no', kind: 'book' }, outcome: 'perhaps' })), '$.examples[0].outcome');
  throwsAt(() => validateWorld(ex({ input: { member: 'yes', overdue: 'no', kind: 'book' }, outcome: 'yes', note: 1 })), '$.examples[0]');
  const many = Array.from({ length: 257 }, () => library().examples[0]);
  throwsAt(() => validateWorld({ ...library(), examples: many }), '$.examples');
});

test('explicit null is rejected, only omitted fields get defaults', () => {
  throwsAt(() => validateWorld({ ...library(), examples: null }), '$.examples');
  const v = library().variables;
  throwsAt(() => validateWorld({ ...library(), variables: [{ ...v[0], label: null }, v[1], v[2]] }), '$.variables[0].label');
  throwsAt(() => validateWorld({ ...library(), title: null }), '$.title');
  throwsAt(() => validateWorld({ ...library(), settings: null }), '$.settings');
  throwsAt(() => validateWorld({ ...library(), settings: { maxLiterals: null } }), '$.settings.maxLiterals');
});

test('inherited fields never count: inputs and records must be own, plain data', () => {
  const proto = { member: 'yes' };
  const input = Object.create(proto);
  input.overdue = 'no';
  input.kind = 'book';
  throwsAt(() => validateWorld({ ...library(), examples: [{ input, outcome: 'yes' }] }), '$.examples[0].input');
  class Box {
    constructor() {
      Object.assign(this, library());
    }
  }
  throwsAt(() => validateWorld(new Box()), '$');
  const w = validateWorld(library());
  assert.throws(() => rowIndex(w, Object.assign(Object.create({ member: 'yes' }), { overdue: 'no', kind: 'book' })), WorldError);
  // Null-prototype records (like some JSON parsers make) are fine.
  const bare = Object.assign(Object.create(null), library());
  assert.equal(validateWorld(bare).variables.length, 3);
});

test('settings.maxLiterals is bounded', () => {
  for (const k of [1, 5]) assert.equal(validateWorld({ ...library(), settings: { maxLiterals: k } }).settings.maxLiterals, k);
  for (const k of [0, 6, 2.5, '3']) throwsAt(() => validateWorld({ ...library(), settings: { maxLiterals: k } }), '$.settings.maxLiterals');
  throwsAt(() => validateWorld({ ...library(), settings: { speed: 1 } }), '$.settings');
});

test('rows run like an odometer and round-trip', () => {
  const w = validateWorld(library());
  const all = rows(w);
  assert.equal(all.length, 12);
  assert.deepEqual(all[0].input, { member: 'yes', overdue: 'yes', kind: 'book' });
  assert.deepEqual(all[1].input, { member: 'yes', overdue: 'yes', kind: 'dvd' });
  assert.deepEqual(all[3].input, { member: 'yes', overdue: 'no', kind: 'book' });
  assert.deepEqual(all[11].input, { member: 'no', overdue: 'no', kind: 'reference' });
  for (const { row, input } of all) assert.equal(rowIndex(w, input), row);
  assert.equal(new Set(all.map((r) => JSON.stringify(r.input))).size, 12, 'all rows distinct');
  assert.throws(() => rowInput(w, 12), WorldError);
  assert.throws(() => rowIndex(w, { member: 'yes' }), WorldError);
});

test('answer is immutable, idempotent and refuses silent relabels', () => {
  const w0 = validateWorld(library());
  const snapshot = JSON.stringify(w0);
  const w1 = answer(w0, 7, 'no');
  assert.equal(JSON.stringify(w0), snapshot, 'original untouched');
  assert.equal(w1.examples.length, 2);
  assert.deepEqual(w1.examples[1], { input: rowInput(w0, 7), outcome: 'no' });
  assert.deepEqual(answer(w1, 7, 'no'), w1, 'same answer again changes nothing');
  assert.deepEqual(answer(w1, rowInput(w0, 7), 'no'), w1, 'input form works too');
  assert.throws(() => answer(w1, 7, 'yes'), WorldError);
  const w2 = answer(w1, 7, 'yes', { replace: true });
  assert.deepEqual(w2.examples.filter((e) => rowIndex(w2, e.input) === 7), [{ input: rowInput(w0, 7), outcome: 'yes' }]);
  assert.throws(() => answer(w0, 7, 'maybe'), WorldError);
  assert.throws(() => answer(w0, 99, 'yes'), WorldError);
});

test('unanswer removes a row and leaves the rest', () => {
  const w = answer(answer(validateWorld(library()), 0, 'no'), 1, 'no');
  const back = unanswer(w, 0);
  assert.equal(back.examples.length, 2);
  assert.ok(back.examples.every((e) => rowIndex(back, e.input) !== 0));
  assert.equal(w.examples.length, 3, 'original untouched');
});

test('the world stays JSON-serialisable', () => {
  const w = answer(validateWorld(library()), 4, 'no');
  assert.deepEqual(JSON.parse(JSON.stringify(w)), w);
});
