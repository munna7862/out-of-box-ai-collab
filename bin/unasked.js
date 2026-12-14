#!/usr/bin/env node
// unasked: find the question your examples haven't answered yet. Fully offline.
import { closeSync, existsSync, openSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { parseArgs } from 'node:util';
import { analyze, answer, toCSV, toMarkdown, unanswer, validateWorld, rowIndex } from '../src/engine/index.js';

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

World files are read up to 1 MiB. Nothing is sent anywhere.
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

const say = (s = '') => process.stdout.write(s + '\n');
function fail(message, code = 1) {
  process.stderr.write(`unasked: ${message}\n`);
  process.exit(code);
}

function load(path) {
  if (!path) fail('give a world .json file');
  if (!existsSync(path)) fail(`no such file: ${path}`);
  const st = statSync(path);
  if (!st.isFile()) fail(`${path} is not a file`);
  if (st.size > MAX_BYTES) fail(`${path} is ${st.size} bytes; the limit is ${MAX_BYTES}`);
  try {
    return validateWorld(readFileSync(path, 'utf8'));
  } catch (e) {
    fail(`${path}: ${e.message}`);
  }
}

/** Creates a new file, failing if it exists (exclusive create). */
function create(path, text) {
  let fd;
  try {
    fd = openSync(path, 'wx');
  } catch (e) {
    fail(e.code === 'EEXIST' ? `${path} already exists; choose a new file` : `${path}: ${e.message}`);
  }
  writeFileSync(fd, text);
  closeSync(fd);
}

/** Replaces a file this run created, atomically. */
function save(path, world) {
  const tmp = `${path}.tmp-${process.pid}`;
  writeFileSync(tmp, JSON.stringify(world, null, 2) + '\n');
  renameSync(tmp, path);
}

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
  let world = load(path);
  if (!output) fail('ask needs --output <new.json>; your source file is never changed');
  create(output, JSON.stringify(world, null, 2) + '\n');
  say(`Saving answers to ${output}.`);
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
    process.stdout.write(`Answer 1) ${first}  2) ${second}  u) undo  q) quit: `);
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
        save(output, world);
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
    save(output, world);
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
  if (v.help || !cmd) return say(HELP);
  switch (cmd) {
    case 'report': {
      const world = load(file);
      const r = analyze(world);
      if (v.json) say(JSON.stringify(r, null, 2));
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
      create(file, JSON.stringify(validateWorld(SAMPLE), null, 2) + '\n');
      say(`Wrote ${file}. Next: node bin/unasked.js report ${file}`);
      return;
    }
    default:
      fail(`unknown command "${cmd}". Try unasked --help`);
  }
}

main().catch((e) => fail(e.stack || String(e)));
