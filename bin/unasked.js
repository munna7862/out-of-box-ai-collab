#!/usr/bin/env node
// unasked: find the question your examples haven't answered yet. Fully offline.
import { closeSync, constants, fstatSync, ftruncateSync, openSync, readSync, writeSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { parseArgs } from 'node:util';
import { analyze, answer, toCSV, toMarkdown, unanswer, validateWorld } from '../src/engine/index.js';

const HELP = `unasked: shows the rules your examples still allow, and the one question that
splits them most evenly. No AI model, no network.

Usage (run as: node bin/unasked.js <command>):
  unasked report <world.json> [--json]      status, surviving rules, next question
  unasked ask <world.json> --output <new.json>
                                            answer questions one by one; each answer is
                                            saved to the new file, never to the source
  unasked export <world.json> --csv | --md  decision table of answered rows
  unasked init <world.json>                 write a small example world to start from

Options:
  --output <file>  ask: new file for the answered world (must not exist yet)
  --out <file>     export: write to a new file instead of the screen
  --json         machine-readable analyze() result
  -h, --help     show this help

World files must be regular files of at most 1 MiB of valid UTF-8 (a leading
BOM is ignored). Files are never overwritten: every output is a new file.
Labels from the world are shown with control characters escaped; --json and
export output keep them as they are. Nothing is sent anywhere.
World format: docs/FORMAT.md`;

const MAX_BYTES = 1024 * 1024;

const SAMPLE = {
  title: 'Library loans',
  description: 'A fictional library. When may someone borrow an item?',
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
  settings: { maxLiterals: 4 },
};

const STATUS_TEXT = {
  ambiguous: 'Ambiguous: your examples still allow rules that disagree.',
  resolved: 'Resolved: every rule that fits agrees on every remaining case.',
  'conflicting-observations': 'Conflict: the same case has both outcomes in your examples.',
  'no-rule-fits': 'No rule fits: no rule with up to K conditions matches all examples.',
  'unresolved-search': 'Unresolved: the search hit its limit before finding a disagreement.',
};

// C0/C1 controls, line/paragraph separators and bidi controls, which could
// rewrite or hide terminal output when they come from an untrusted world file.
const UNSAFE = /[\u0000-\u001f\u007f-\u009f\u2028\u2029\u202a-\u202e\u2066-\u2069\u200e\u200f\u061c]/gu;
/** Escapes characters that could change how a terminal shows the text. */
const safe = (s) => String(s).replace(UNSAFE, (c) => `\\u${c.codePointAt(0).toString(16).padStart(4, '0')}`);
const say = (s = '') => process.stdout.write(safe(s) + '\n');
function fail(message, code = 1) {
  process.stderr.write(`unasked: ${safe(message)}\n`);
  process.exit(code);
}

const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: false });

/**
 * Reads a world through one handle: opened non-blocking (a FIFO can't hang it),
 * checked as a regular file with fstat on that same handle, and read in a loop
 * up to MAX_BYTES + 1 so a file that grows can't get past the cap.
 */
function load(path) {
  if (!path) fail('give a world .json file');
  let fd;
  let text;
  try {
    fd = openSync(path, constants.O_RDONLY | (constants.O_NONBLOCK ?? 0));
    if (!fstatSync(fd).isFile()) throw new Error('not a regular file');
    const buf = Buffer.alloc(MAX_BYTES + 1);
    let used = 0;
    for (;;) {
      const n = readSync(fd, buf, used, buf.length - used, null);
      if (n === 0) break;
      used += n;
      if (used > MAX_BYTES) throw new Error(`larger than the ${MAX_BYTES}-byte limit`);
    }
    try {
      text = decoder.decode(buf.subarray(0, used)); // fatal: malformed UTF-8 throws; a leading BOM is dropped
    } catch {
      throw new Error('not valid UTF-8');
    }
  } catch (e) {
    fail(`${path}: ${e.code === 'ENOENT' ? 'no such file' : e.message}`);
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
  try {
    return validateWorld(text);
  } catch (e) {
    fail(`${path}: ${e.message}`);
  }
}

/** Opens a brand-new file (exclusive create, no following an existing name). */
function createFd(path) {
  try {
    return openSync(path, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | (constants.O_NOFOLLOW ?? 0), 0o644);
  } catch (e) {
    fail(e.code === 'EEXIST' ? `${path} already exists; choose a new file` : `${path}: ${e.message}`);
  }
}

/** Replaces the whole content of a file through the handle this run created. Not atomic. */
function rewrite(fd, text) {
  const buf = Buffer.from(text, 'utf8');
  ftruncateSync(fd, 0);
  let off = 0;
  while (off < buf.length) off += writeSync(fd, buf, off, buf.length - off, off);
}

/** Creates a new file with the given text. */
function create(path, text) {
  const fd = createFd(path);
  try {
    rewrite(fd, text);
  } finally {
    closeSync(fd);
  }
}

const json = (world) => JSON.stringify(world, null, 2) + '\n';

const describe = (world, input) => world.variables.map((v) => `${v.label}: ${input[v.id]}`).join(', ');

function printReport(world, r) {
  say(world.title ? `${world.title}` : 'World');
  say(STATUS_TEXT[r.status]);
  say(`Rules with up to ${r.grammar.maxLiterals} conditions: ${r.grammar.behaviours} distinct behaviours checked${r.complete ? '' : ` (search cut at its ${r.truncation.reason} limit)`}.`);
  say(`Answered cases: ${r.rows.labelled} of ${r.rows.total}. Rules still fitting: ${r.survivors.count}.`);
  if (r.survivors.listed.length) {
    say('Simplest fitting rules:');
    for (const rule of r.survivors.listed.slice(0, 5)) say(`  - ${rule.text}`);
  }
  if (r.conflict?.kind === 'conflicting-observations') {
    for (const c of r.conflict.rows) say(`  Row ${c.row} (${describe(world, c.input)}) is labelled both ${c.outcomes.join(' and ')}.`);
  }
  if (r.conflict?.kind === 'no-rule-fits') {
    say('These examples together rule out every rule (drop any one and a rule fits):');
    for (const i of r.conflict.examples) say(`  - ${describe(world, world.examples[i].input)} → ${world.examples[i].outcome}`);
    say('Try a higher settings.maxLiterals, or check those examples.');
  }
  if (r.question) {
    say();
    say(`The question nobody asked${r.question.optimal ? '' : ' (best among the rules checked)'}:`);
    say(`  ${world.outcome.label}? when ${describe(world, r.question.input)}`);
    say(`  ${r.question.split.map((s) => `${s.count} rules say ${s.outcome}`).join(', ')}.`);
    say(`  World A: ${r.worlds[0].rule.text}  → ${r.worlds[0].prediction}`);
    say(`  World B: ${r.worlds[1].rule.text}  → ${r.worlds[1].prediction}`);
    say(`  A and B disagree on ${r.differingRows.count} case${r.differingRows.count === 1 ? '' : 's'}.`);
  }
}

async function ask(path, output) {
  if (!output) fail('ask needs --output <new.json>; your source file is never changed');
  let world = load(path);
  const fd = createFd(output);
  try {
    rewrite(fd, json(world));
    say(`Saving answers to ${output}.`);
    await askLoop(world, (w) => rewrite(fd, json(w)));
  } finally {
    closeSync(fd);
  }
}

async function askLoop(world, save) {
  const rl = createInterface({ input: process.stdin, terminal: false });
  const lines = rl[Symbol.asyncIterator]();
  const history = [];
  const [first, second] = world.outcome.values;
  for (;;) {
    const r = analyze(world);
    if (!r.question) {
      printReport(world, r);
      break;
    }
    say();
    say(`${r.survivors.count} rules still fit. ${world.outcome.label}? when ${describe(world, r.question.input)}`);
    say(`  World A: ${r.worlds[0].rule.text} → ${r.worlds[0].prediction}`);
    say(`  World B: ${r.worlds[1].rule.text} → ${r.worlds[1].prediction}`);
    process.stdout.write(safe(`Answer 1) ${first}  2) ${second}  u) undo  q) quit: `));
    const next = await lines.next();
    if (next.done) {
      say();
      break;
    }
    const a = next.value.trim().toLowerCase();
    if (a === 'q') break;
    if (a === 'u') {
      if (!history.length) say('Nothing to undo.');
      else {
        world = unanswer(world, history.pop());
        save(world);
        say('Undone.');
      }
      continue;
    }
    const outcome = a === '1' || a === first.toLowerCase() ? first : a === '2' || a === second.toLowerCase() ? second : null;
    if (!outcome) {
      say('Please type 1, 2, u or q.');
      continue;
    }
    world = answer(world, r.question.row, outcome);
    history.push(r.question.row);
    save(world);
  }
  rl.close();
}

async function main() {
  let parsed;
  try {
    parsed = parseArgs({
      allowPositionals: true,
      options: {
        csv: { type: 'boolean' },
        md: { type: 'boolean' },
        json: { type: 'boolean' },
        out: { type: 'string' },
        output: { type: 'string' },
        help: { type: 'boolean', short: 'h' },
      },
    });
  } catch (e) {
    fail(e.message);
  }
  const { values: v, positionals } = parsed;
  const [cmd, file] = positionals;
  if (v.help || !cmd) return process.stdout.write(HELP + '\n');
  const allowed = { report: ['json'], ask: ['output'], export: ['csv', 'md', 'out'], init: [] }[cmd];
  if (!allowed) fail(`unknown command "${cmd}". Try unasked --help`);
  const extra = Object.keys(v).filter((k) => v[k] !== undefined && !allowed.includes(k));
  if (extra.length) fail(`${cmd} does not take --${extra.join(', --')}`);
  if (positionals.length > 2) fail(`${cmd} takes one file; unexpected "${positionals[2]}"`);
  switch (cmd) {
    case 'report': {
      const world = load(file);
      const r = analyze(world);
      if (v.json) process.stdout.write(JSON.stringify(r, null, 2) + '\n');
      else printReport(world, r);
      return;
    }
    case 'ask':
      return ask(file, v.output);
    case 'export': {
      if (v.csv === v.md) fail('choose one of --csv or --md');
      const text = v.csv ? toCSV(load(file)) : toMarkdown(load(file));
      if (v.out) create(v.out, text);
      else process.stdout.write(text);
      return;
    }
    case 'init': {
      if (!file) fail('give a file name, e.g. unasked init loans.json');
      create(file, json(validateWorld(SAMPLE)));
      say(`Wrote ${file}. Next: node bin/unasked.js report ${file}`);
      return;
    }
    default:
      fail(`unknown command "${cmd}". Try unasked --help`);
  }
}

process.stdout.on('error', (error) => {
  if (error.code === 'EPIPE') process.exit(0);
  throw error;
});

main().catch((e) => fail(e.stack || String(e)));
