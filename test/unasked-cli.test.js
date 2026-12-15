import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync, existsSync, symlinkSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const BIN = fileURLToPath(new URL('../bin/unasked.js', import.meta.url));
const run = (args, input = '') => spawnSync(process.execPath, [BIN, ...args], { input, encoding: 'utf8' });
const fresh = () => {
  const file = join(mkdtempSync(join(tmpdir(), 'unasked-')), 'w.json');
  assert.equal(run(['init', file]).status, 0);
  return file;
};

test('help and unknown command', () => {
  const h = run(['--help']);
  assert.equal(h.status, 0);
  assert.match(h.stdout, /unasked report/);
  const u = run(['frobnicate']);
  assert.equal(u.status, 1);
  assert.match(u.stderr, /unknown command/);
});

test('init never overwrites', () => {
  const file = fresh();
  const before = readFileSync(file, 'utf8');
  const r = run(['init', file]);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /already exists/);
  assert.equal(readFileSync(file, 'utf8'), before);
});

test('report exits quietly only for a broken stdout pipe', () => {
  const file = fresh();
  // Simulate an asynchronous write failure without racing a real pipe reader.
  function reportWithError(code) {
    const preload = `process.stdout.write = () => {
      const error = Object.assign(new Error('write failed'), { code: '${code}' });
      process.nextTick(() => process.stdout.emit('error', error));
      return false;
    };`;
    return spawnSync(process.execPath, [
      '--import', 'data:text/javascript,' + encodeURIComponent(preload), BIN, 'report', file,
    ], { encoding: 'utf8' });
  }

  const broken = reportWithError('EPIPE');
  assert.equal(broken.status, 0, broken.stderr);
  assert.equal(broken.stderr, '');
  const other = reportWithError('EIO');
  assert.equal(other.status, 1);
  assert.match(other.stderr, /write failed/);
});

test('report prints the question and two worlds; --json matches analyze shape', () => {
  const file = fresh();
  const r = run(['report', file]);
  assert.equal(r.status, 0);
  assert.match(r.stdout, /^Ambiguous/m);
  assert.match(r.stdout, /World A: .* → (yes|no)/);
  assert.match(r.stdout, /World B: .* → (yes|no)/);
  const j = JSON.parse(run(['report', file, '--json']).stdout);
  assert.equal(j.status, 'ambiguous');
  assert.equal(j.question.split.length, 2);
  assert.notEqual(j.worlds[0].prediction, j.worlds[1].prediction);
});

test('ask writes answers to a new --output file and never touches the source', () => {
  const file = fresh();
  const source = readFileSync(file, 'utf8');
  const before = JSON.parse(source).examples.length;
  const noOut = run(['ask', file], '1\n');
  assert.equal(noOut.status, 1);
  assert.match(noOut.stderr, /--output/);
  const out = file.replace(/w\.json$/, 'answered.json');
  const a = run(['ask', file, '--output', out], '1\n2\nu\n');
  assert.equal(a.status, 0, a.stderr);
  assert.match(a.stdout, /Undone\./);
  assert.equal(readFileSync(file, 'utf8'), source);
  assert.equal(JSON.parse(readFileSync(out, 'utf8')).examples.length, before + 1);
  const again = run(['ask', file, '--output', out], 'q\n');
  assert.equal(again.status, 1);
  assert.match(again.stderr, /already exists/);
  const out2 = file.replace(/w\.json$/, 'second.json');
  const bad = run(['ask', out, '--output', out2], 'maybe\nq\n');
  assert.match(bad.stdout, /Please type 1, 2, u or q/);
  assert.equal(JSON.parse(readFileSync(out2, 'utf8')).examples.length, before + 1);
});

test('ask answering until resolved ends on a resolved report', () => {
  const file = fresh();
  const out = file.replace(/w\.json$/, 'done.json');
  const r = run(['ask', file, '--output', out], '1\n'.repeat(20));
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /^Resolved/m);
});

test('report explains conflicting and impossible examples', () => {
  const file = fresh();
  const w = JSON.parse(readFileSync(file, 'utf8'));
  const dup = { ...w, examples: [...w.examples, { ...w.examples[0], outcome: 'no' }] };
  writeFileSync(file, JSON.stringify(dup));
  const c = run(['report', file]);
  assert.match(c.stdout, /^Conflict/m);
  assert.match(c.stdout, /labelled both/);
  const xor = {
    variables: [
      { id: 'a', values: ['0', '1'] },
      { id: 'b', values: ['0', '1'] },
    ],
    outcome: { label: 'out', values: ['t', 'f'] },
    examples: [
      { input: { a: '0', b: '0' }, outcome: 'f' },
      { input: { a: '1', b: '1' }, outcome: 'f' },
      { input: { a: '0', b: '1' }, outcome: 't' },
      { input: { a: '1', b: '0' }, outcome: 't' },
    ],
    settings: { maxLiterals: 1 },
  };
  writeFileSync(file, JSON.stringify(xor));
  const n = run(['report', file]);
  assert.match(n.stdout, /^No rule fits/m);
  assert.match(n.stdout, /drop any one/);
});

test('export csv and md, --out creates a new file only', () => {
  const file = fresh();
  assert.match(run(['export', file, '--csv']).stdout, /\r\n/);
  assert.match(run(['export', file, '--md']).stdout, /^\| /);
  assert.equal(run(['export', file]).status, 1);
  const out = file.replace(/w\.json$/, 'out.csv');
  assert.equal(run(['export', file, '--csv', '--out', out]).status, 0);
  assert.ok(existsSync(out));
  assert.equal(run(['export', file, '--csv', '--out', out]).status, 1);
});

test('oversized or non-file inputs are refused before reading', () => {
  const file = fresh();
  writeFileSync(file, ' '.repeat(1024 * 1024 + 1));
  const big = run(['report', file]);
  assert.equal(big.status, 1);
  assert.match(big.stderr, /1048576-byte limit/);
  const dir = run(['report', tmpdir()]);
  assert.equal(dir.status, 1);
  assert.match(dir.stderr, /not a regular file/);
  if (process.platform !== 'win32') {
    const fifo = file.replace(/w\.json$/, 'pipe');
    if (spawnSync('mkfifo', [fifo]).status === 0) {
      const f = spawnSync(process.execPath, [BIN, 'report', fifo], { encoding: 'utf8', timeout: 5000 });
      assert.equal(f.status, 1, 'a FIFO must be refused, not block');
      assert.match(f.stderr, /not a regular file/);
    }
  }
});

test('malformed UTF-8 is refused; a leading BOM is accepted', () => {
  const file = fresh();
  const good = readFileSync(file);
  const bad = Buffer.from(good.toString('utf8').replace('Library loans', 'Library \u0000X'));
  bad[bad.indexOf(0)] = 0xff;
  writeFileSync(file, bad);
  const r = run(['report', file]);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /not valid UTF-8/);
  writeFileSync(file, Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), good]));
  assert.equal(run(['report', file]).status, 0);
});

test('outputs never follow or replace an existing name, and leave unrelated files alone', () => {
  const file = fresh();
  const dir = file.replace(/w\.json$/, '');
  const sentinel = join(dir, 'sentinel.txt');
  writeFileSync(sentinel, 'keep me');
  const link = join(dir, 'link.json');
  symlinkSync(sentinel, link);
  for (const args of [['ask', file, '--output', link], ['export', file, '--csv', '--out', link], ['init', link]]) {
    const r = run(args, '1\nq\n');
    assert.equal(r.status, 1, args.join(' '));
    assert.match(r.stderr, /already exists/);
  }
  const out = join(dir, 'answers.json');
  const source = readFileSync(file, 'utf8');
  assert.equal(run(['ask', file, '--output', out], '1\n2\nu\n1\nq\n').status, 0);
  assert.equal(readFileSync(sentinel, 'utf8'), 'keep me');
  assert.equal(readFileSync(file, 'utf8'), source);
  assert.deepEqual(readdirSync(dir).sort(), ['answers.json', 'link.json', 'sentinel.txt', 'w.json']);
  assert.ok(JSON.parse(readFileSync(out, 'utf8')).examples.length > JSON.parse(source).examples.length);
});

test('control and bidi characters from the world are escaped in human output only', () => {
  const file = fresh();
  const w = JSON.parse(readFileSync(file, 'utf8'));
  w.title = 'Evil\u001b[2J\u202etitle';
  w.outcome.label = 'Loan\rallowed';
  writeFileSync(file, JSON.stringify(w));
  const r = run(['report', file]);
  assert.equal(r.status, 0, r.stderr);
  assert.doesNotMatch(r.stdout, /[\u001b\u202e\r]/);
  assert.match(r.stdout, /Evil\\u001b\[2J\\u202etitle/);
  assert.match(r.stdout, /Loan\\u000dallowed/);
  const j = run(['report', file, '--json']);
  assert.equal(JSON.parse(j.stdout).status, 'ambiguous');
});

test('flags that do not belong to the command, and extra files, are refused', () => {
  const file = fresh();
  for (const args of [
    ['report', file, '--csv'],
    ['report', file, '--output', 'x.json'],
    ['export', file, '--csv', '--json'],
    ['ask', file, '--out', 'x.json'],
    ['init', file, '--json'],
    ['report', file, 'second.json'],
    ['report', file, '--nope'],
  ]) {
    const r = run(args, 'q\n');
    assert.equal(r.status, 1, args.join(' '));
    assert.match(r.stderr, /^unasked: /);
  }
});

test('invalid world reports the path and exits 1', () => {
  const file = fresh();
  writeFileSync(file, '{"variables": []}');
  const r = run(['report', file]);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /unasked: /);
});
