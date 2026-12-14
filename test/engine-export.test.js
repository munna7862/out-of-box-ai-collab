import { test } from 'node:test';
import assert from 'node:assert/strict';
import { answer, decisionRows, toCSV, toMarkdown, validateWorld } from '../src/engine/index.js';

const world = () =>
  validateWorld({
    variables: [
      { id: 'a', label: 'Plan', values: ['=SUM(A1)', 'basic, "pro"'] },
      { id: 'b', label: 'Note|pipe', values: ['-5', 'line\nbreak'] },
    ],
    outcome: { label: '@result', values: ['ok', 'blocked'] },
    examples: [
      { input: { a: 'basic, "pro"', b: 'line\nbreak' }, outcome: 'blocked' },
      { input: { a: '=SUM(A1)', b: '-5' }, outcome: 'ok' },
      { input: { a: '=SUM(A1)', b: '-5' }, outcome: 'ok' },
    ],
  });

test('decision rows are in row order with duplicates collapsed', () => {
  const r = decisionRows(world());
  assert.deepEqual(r.map((x) => x.row), [0, 3]);
  assert.equal(r[0].outcome, 'ok');
});

test('conflicting labels appear once per label', () => {
  const w = world();
  const conflicted = { ...w, examples: [...w.examples, { input: { a: '=SUM(A1)', b: '-5' }, outcome: 'blocked' }] };
  assert.deepEqual(decisionRows(conflicted).map((x) => [x.row, x.outcome]), [[0, 'ok'], [0, 'blocked'], [3, 'blocked']]);
});

test('CSV quotes per RFC 4180 and neutralizes formulas', () => {
  const csv = toCSV(world());
  const lines = csv.split('\r\n');
  assert.equal(lines.at(-1), '', 'ends with CRLF');
  assert.equal(lines[0], "Plan,Note|pipe,'@result");
  assert.equal(lines[1], "'=SUM(A1),'-5,ok");
  assert.equal(lines[2], '"basic, ""pro""","line\nbreak",blocked');
});

test('CSV with no examples is just the header', () => {
  const w = validateWorld({ variables: [{ id: 'a', values: ['x', 'y'] }, { id: 'b', values: ['p', 'q'] }], outcome: { label: 'out', values: ['T', 'F'] } });
  assert.equal(toCSV(w), 'a,b,out\r\n');
  assert.equal(toCSV(answer(w, 2, 'F')), 'a,b,out\r\ny,p,F\r\n');
});

test('Markdown escapes pipes, backslashes, HTML and line breaks', () => {
  const md = toMarkdown(world()).split('\n');
  assert.equal(md[0], '| Plan | Note\\|pipe | @result |');
  assert.equal(md[1], '| --- | --- | --- |');
  assert.equal(md[2], '| =SUM\\(A1\\) | -5 | ok |');
  assert.equal(md[3], '| basic, "pro" | line break | blocked |');
  const w = validateWorld({ variables: [{ id: 'a', values: ['<b>x</b>', 'c\\d'] }, { id: 'b', values: ['p', 'q'] }], outcome: { label: 'o', values: ['T', 'F'] }, examples: [{ input: { a: 'c\\d', b: 'p' }, outcome: 'T' }, { input: { a: '<b>x</b>', b: 'q' }, outcome: 'F' }] });
  const lines = toMarkdown(w).split('\n');
  assert.equal(lines[2], '| &lt;b&gt;x&lt;/b&gt; | q | F |');
  assert.equal(lines[3], '| c\\\\d | p | T |');
});

test('CSV neutralizes formula starters after spaces, line breaks and in fullwidth', () => {
  const values = ['  =risk', '\n=HYPERLINK("x")', '\uFF1Dfoo', '\uFF0B1', '\u3000@cmd', '\tx', 'safe = text', 'a-b'];
  const w = validateWorld({
    variables: [{ id: 'a', values: values.slice(0, 4) }, { id: 'b', values: values.slice(4) }],
    outcome: { label: 'o', values: ['T', 'F'] },
    examples: values.slice(0, 4).map((a, i) => ({ input: { a, b: values[4 + i] }, outcome: 'T' })),
  });
  const csv = toCSV(w);
  assert.ok(csv.includes("'  =risk,'\u3000@cmd"), csv);
  assert.ok(csv.includes('"\'\n=HYPERLINK(""x"")",\'\tx,'), csv);
  assert.ok(csv.includes("'\uFF1Dfoo,safe = text"), csv);
  assert.ok(csv.includes("'\uFF0B1,a-b"), csv);
});

test('Markdown keeps links, images, code and emphasis literal', () => {
  const w = validateWorld({
    variables: [{ id: 'a', values: ['[link](https://example.invalid)', '![img](x.png)'] }, { id: 'b', values: ['`code`', '*em* _u_ ~~s~~'] }],
    outcome: { label: 'o', values: ['T', 'F'] },
    examples: [
      { input: { a: '[link](https://example.invalid)', b: '`code`' }, outcome: 'T' },
      { input: { a: '![img](x.png)', b: '*em* _u_ ~~s~~' }, outcome: 'F' },
    ],
  });
  const lines = toMarkdown(w).split('\n');
  assert.equal(lines[2], '| \\[link\\]\\(https://example.invalid\\) | \\`code\\` | T |');
  assert.equal(lines[3], '| \\!\\[img\\]\\(x.png\\) | \\*em\\* \\_u\\_ \\~\\~s\\~\\~ | F |');
});
