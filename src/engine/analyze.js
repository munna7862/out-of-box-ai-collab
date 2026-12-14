// analyze(): the question nobody asked yet. See docs/FORMAT.md section 6.
import { enumerateRules, intOption, optionsObject } from './grammar.js';
import { labelMasks, survivors as fitting } from './fit.js';
import { LIMITS, rowCount, rowInput, validateWorld } from './world.js';

const DEFAULTS = { maxListed: 20, maxDiffRows: 12 };
/** Upper bound for maxListed. */
export const MAX_LISTED = 1000;

/** Public JSON shape of a rule (no bitset). */
const publicRule = (r) => ({ text: r.text, cost: r.cost, tree: r.tree });

/** Bits of a mask as a '0'/'1' string, index i = row i. */
function bitsOf(mask, n) {
  return mask.toString(2).padStart(n, '0').split('').reverse().join('');
}

/** Number of set bits. */
function popcount(mask) {
  let c = 0;
  for (const ch of mask.toString(2)) if (ch === '1') c++;
  return c;
}

/** Hamming distance in variables between two rows. */
function rowDistance(world, a, b) {
  const x = rowInput(world, a);
  const y = rowInput(world, b);
  return world.variables.reduce((d, v) => d + (x[v.id] === y[v.id] ? 0 : 1), 0);
}

/**
 * Deletion-minimal set of examples that no rule fits: drop examples one at a time
 * whenever the rest still has no fitting rule. Indexes refer to world.examples.
 */
function deletionMinimalConflict(world, rules) {
  const [yes] = world.outcome.values;
  const bits = world.examples.map((e, i) => ({ i, bit: 1n << BigInt(rowOf(world, e.input)), yes: e.outcome === yes }));
  const fitsSome = (set) => {
    let pos = 0n;
    let neg = 0n;
    for (const b of set) if (b.yes) pos |= b.bit;
    else neg |= b.bit;
    return rules.some((r) => (r.mask & pos) === pos && (r.mask & neg) === 0n);
  };
  let keep = bits;
  for (const b of bits) {
    const without = keep.filter((x) => x !== b);
    if (!fitsSome(without)) keep = without;
  }
  return keep.map((b) => b.i);
}

function rowOf(world, input) {
  let index = 0;
  for (const v of world.variables) index = index * v.values.length + v.values.indexOf(input[v.id]);
  return index;
}

/**
 * Analyzes a world. Pure, deterministic, JSON-serialisable result.
 * @param {object} input world (validated here)
 * @param {{maxWork?: number, maxBehaviours?: number, maxListed?: number, maxDiffRows?: number}} [options]
 */
export function analyze(input, options) {
  const opts = optionsObject(options);
  const maxListed = intOption(opts, 'maxListed', DEFAULTS.maxListed, 0, MAX_LISTED);
  const maxDiffRows = intOption(opts, 'maxDiffRows', DEFAULTS.maxDiffRows, 0, LIMITS.maxRows);
  const world = validateWorld(input);
  const [yes, no] = world.outcome.values;
  const n = rowCount(world);

  const search = enumerateRules(world, { maxWork: opts.maxWork, maxBehaviours: opts.maxBehaviours });
  const labels = labelMasks(world);
  const labelledRows = labels.labelled;
  const base = {
    complete: search.complete,
    truncation: search.truncation,
    grammar: { maxLiterals: world.settings.maxLiterals, behaviours: search.rules.length },
    rows: { total: n, labelled: labelledRows },
  };
  const empty = { survivors: { count: 0, listed: [] }, question: null, worlds: null, differingRows: null };

  if (labels.conflicts.length) {
    return {
      status: 'conflicting-observations',
      ...base,
      ...empty,
      conflict: {
        kind: 'conflicting-observations',
        rows: labels.conflicts.map((c) => ({ row: c.row, input: rowInput(world, c.row), outcomes: c.outcomes })),
      },
    };
  }

  const alive = fitting(search.rules, labels.positive, labels.negative);
  if (alive.length === 0) {
    if (!search.complete) return { status: 'unresolved-search', ...base, ...empty, conflict: null };
    return {
      status: 'no-rule-fits',
      ...base,
      ...empty,
      conflict: { kind: 'no-rule-fits', examples: deletionMinimalConflict(world, search.rules), minimality: 'deletion-minimal' },
    };
  }

  const survivorsOut = { count: alive.length, listed: alive.slice(0, maxListed).map(publicRule) };

  // Count, for every row, how many survivors predict `yes`.
  const yesCount = new Array(n).fill(0);
  for (const r of alive) {
    const b = bitsOf(r.mask, n);
    for (let i = 0; i < n; i++) if (b.charCodeAt(i) === 49) yesCount[i]++;
  }

  const labelledMask = labels.positive | labels.negative;
  const labelledList = [];
  for (let i = 0; i < n; i++) if ((labelledMask >> BigInt(i)) & 1n) labelledList.push(i);

  let best = null;
  for (let row = 0; row < n; row++) {
    if ((labelledMask >> BigInt(row)) & 1n) continue;
    const y = yesCount[row];
    const nn = alive.length - y;
    if (y === 0 || nn === 0) continue;
    const worst = Math.max(y, nn);
    const distance = labelledList.length ? Math.min(...labelledList.map((l) => rowDistance(world, row, l))) : 0;
    if (!best || worst < best.worst || (worst === best.worst && distance < best.distance)) {
      best = { row, worst, distance, y, nn };
    }
  }

  if (!best) {
    return {
      status: search.complete ? 'resolved' : 'unresolved-search',
      ...base,
      survivors: survivorsOut,
      question: null,
      worlds: null,
      differingRows: null,
      conflict: null,
    };
  }

  const bit = 1n << BigInt(best.row);
  // `alive` keeps the enumeration order (cost, then canonical text), so the first
  // match on each side is the simplest.
  const yesWorld = alive.find((r) => (r.mask & bit) !== 0n);
  const noWorld = alive.find((r) => (r.mask & bit) === 0n);
  const diff = yesWorld.mask ^ noWorld.mask;
  const diffRows = [];
  for (let i = 0; i < n && diffRows.length < maxDiffRows; i++) if ((diff >> BigInt(i)) & 1n) diffRows.push(i);

  return {
    status: 'ambiguous',
    ...base,
    survivors: survivorsOut,
    question: {
      row: best.row,
      input: rowInput(world, best.row),
      split: [
        { outcome: yes, count: best.y },
        { outcome: no, count: best.nn },
      ],
      distance: best.distance,
      optimal: search.complete,
    },
    worlds: [
      { rule: publicRule(yesWorld), prediction: yes },
      { rule: publicRule(noWorld), prediction: no },
    ],
    differingRows: { count: popcount(diff), rows: diffRows },
    conflict: null,
  };
}

