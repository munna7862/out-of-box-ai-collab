// Rule grammar and behaviour enumeration for Unasked.
//
// A behaviour is a bitset over all rows (bit r = 1 when the rule is true on row r),
// stored as a BigInt. Enumeration goes bottom-up by cost (number of literal
// occurrences). Level c holds behaviours whose MINIMUM cost is exactly c.
//
// Completeness: if a behaviour M = op(G, H) with cost(G) + cost(H) = c, then G and H
// have minimal-cost representatives G', H' with cost(G') + cost(H') <= c, and
// op(G', H') has behaviour M. So composing one representative per behaviour, over
// all pairs of levels (a, b) with a + b = c, finds every behaviour reachable at cost c.

import { rowCount, rowInput } from './world.js';

export const DEFAULT_MAX_WORK = 2_000_000;
export const DEFAULT_MAX_BEHAVIOURS = 200_000;

/**
 * Reads one integer option. Omitted (undefined) gives the default; anything else
 * must be a safe integer in [min, max]. null, NaN, Infinity, fractions, strings
 * and out-of-range values throw a RangeError naming the option.
 * @param {object} options
 * @param {string} name
 * @param {number} def
 * @param {number} min
 * @param {number} max
 * @returns {number}
 */
export function intOption(options, name, def, min, max) {
  const v = options[name];
  if (v === undefined) return def;
  if (typeof v !== 'number' || !Number.isSafeInteger(v) || v < min || v > max) {
    throw new RangeError(`options.${name} must be an integer from ${min} to ${max}`);
  }
  return v;
}

/**
 * Checks that options is omitted or a plain object.
 * @param {unknown} options
 * @returns {object}
 */
export function optionsObject(options) {
  if (options === undefined) return {};
  const proto = options !== null && typeof options === 'object' ? Object.getPrototypeOf(options) : undefined;
  if (proto !== Object.prototype && proto !== null) throw new TypeError('options must be a plain object');
  return options;
}

/**
 * @typedef {{op: 'const', value: boolean} | {op: 'eq'|'ne', var: string, value: string} | {op: 'and'|'or', args: Tree[]}} Tree
 * @typedef {{mask: bigint, cost: number, text: string, tree: Tree}} Rule
 */

const OP_WORD = { and: 'AND', or: 'OR' };

const RESERVED = /^(and|or|always|never)$/i;

/**
 * A value as it appears in rule text: plain tokens stay bare, anything else (spaces,
 * operators, quotes, reserved words) is written as a JSON string, so the text can't be
 * misread. The tree stays the precise form.
 * @param {string} v
 */
export function valueText(v) {
  return /^[A-Za-z0-9_.-]+$/.test(v) && !RESERVED.test(v) ? v : JSON.stringify(v);
}

/** Canonical text of a tree. Nested AND/OR always get parentheses. @param {Tree} t */
export function treeText(t) {
  switch (t.op) {
    case 'const':
      return t.value ? 'always' : 'never';
    case 'eq':
      return `${t.var} = ${valueText(t.value)}`;
    case 'ne':
      return `${t.var} ≠ ${valueText(t.value)}`;
    default:
      return t.args.map((a) => (a.op === 'and' || a.op === 'or' ? `(${treeText(a)})` : treeText(a))).join(` ${OP_WORD[t.op]} `);
  }
}

/** Plain code-unit string comparison, identical on every machine and locale. */
const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

/** Rule order: lower cost first, then canonical text. */
export const ruleOrder = (a, b) => a.cost - b.cost || cmp(a.text, b.text);

/** Builds tree and text for a lazily stored candidate. */
function materialize(r) {
  if (r.tree === null) {
    r.tree = combine(r.op, r.x.tree, r.y.tree);
    r.text = treeText(r.tree);
  }
}

/** Combines two trees with AND/OR, flattening and sorting arguments canonically. */
function combine(op, a, b) {
  const args = [];
  for (const t of [a, b]) {
    if (t.op === op) args.push(...t.args);
    else args.push(t);
  }
  const withText = args.map((t) => [treeText(t), t]).sort((x, y) => cmp(x[0], y[0]));
  return { op, args: withText.map((x) => x[1]) };
}

/**
 * Literal behaviours (cost 1), deduplicated, in deterministic order.
 * @param {object} world
 * @returns {Rule[]}
 */
export function literals(world) {
  const n = rowCount(world);
  const full = (1n << BigInt(n)) - 1n;
  const inputs = Array.from({ length: n }, (_, r) => rowInput(world, r));
  const best = new Map();
  for (const v of world.variables) {
    for (const value of v.values) {
      let eq = 0n;
      inputs.forEach((input, r) => {
        if (input[v.id] === value) eq |= 1n << BigInt(r);
      });
      for (const [op, mask] of [['eq', eq], ['ne', full ^ eq]]) {
        const tree = { op, var: v.id, value };
        const rule = { mask, cost: 1, text: treeText(tree), tree };
        const prev = best.get(mask);
        if (!prev || ruleOrder(rule, prev) < 0) best.set(mask, rule);
      }
    }
  }
  return [...best.values()].sort(ruleOrder);
}

/**
 * Enumerates every distinct behaviour of rules up to cost maxLiterals, within caps.
 * @param {object} world validated world
 * @param {{maxWork?: number, maxBehaviours?: number}} [options]
 * @returns {{rules: Rule[], complete: boolean, truncation: null | {reason: 'work'|'behaviours', limit: number}, rowCount: number, full: bigint}}
 */
export function enumerateRules(world, options) {
  const opts = optionsObject(options);
  const maxWork = intOption(opts, 'maxWork', DEFAULT_MAX_WORK, 0, DEFAULT_MAX_WORK);
  const maxBehaviours = intOption(opts, 'maxBehaviours', DEFAULT_MAX_BEHAVIOURS, 2, DEFAULT_MAX_BEHAVIOURS);
  const K = world.settings.maxLiterals;
  const n = rowCount(world);
  const full = (1n << BigInt(n)) - 1n;

  /** @type {Map<string, Rule>} */
  const seen = new Map();
  /** @type {Rule[][]} */
  const levels = [];
  let work = 0;
  let truncation = null;

  const level0 = [
    { mask: full, cost: 0, text: 'always', tree: { op: 'const', value: true } },
    { mask: 0n, cost: 0, text: 'never', tree: { op: 'const', value: false } },
  ];
  levels.push(level0);
  for (const r of level0) seen.set(r.mask.toString(32), r);

  const level1 = [];
  for (const r of literals(world)) {
    if (seen.has(r.mask.toString(32))) continue;
    if (seen.size >= maxBehaviours) {
      truncation = { reason: 'behaviours', limit: maxBehaviours };
      break;
    }
    seen.set(r.mask.toString(32), r);
    level1.push(r);
  }
  levels.push(level1);

  for (let c = 2; c <= K && !truncation; c++) {
    /** @type {Map<string, Rule>} */
    const fresh = new Map();
    outer: for (let a = 1; a <= c - a; a++) {
      const A = levels[a];
      const B = levels[c - a];
      for (let i = 0; i < A.length; i++) {
        const x = A[i];
        for (let j = a === c - a ? i + 1 : 0; j < B.length; j++) {
          const y = B[j];
          for (const op of ['and', 'or']) {
            if (++work > maxWork) {
              truncation = { reason: 'work', limit: maxWork };
              break outer;
            }
            const mask = op === 'and' ? x.mask & y.mask : x.mask | y.mask;
            // String keys: V8 hashes BigInt Map keys poorly for structured bit patterns.
            const key = mask.toString(32);
            if (seen.has(key)) continue;
            if (!fresh.has(key)) {
              if (seen.size + fresh.size >= maxBehaviours) {
                truncation = { reason: 'behaviours', limit: maxBehaviours };
                break outer;
              }
              // Trees and texts are built lazily: most candidates never need them.
              fresh.set(key, { mask, cost: c, op, x, y, tree: null, text: null });
            }
            // Ties within a level keep the first composition found. Levels are sorted
            // and iterated in a fixed order, so the choice is deterministic.
          }
        }
      }
    }
    for (const r of fresh.values()) {
      materialize(r);
      delete r.op;
      delete r.x;
      delete r.y;
    }
    const level = [...fresh.values()].sort(ruleOrder);
    for (const r of level) seen.set(r.mask.toString(32), r);
    levels.push(level);
  }

  const rules = levels.flat();
  return { rules, complete: truncation === null, truncation, rowCount: n, full };
}
