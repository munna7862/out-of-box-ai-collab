// Which rules fit the labelled examples.
import { labelsByRow } from './world.js';

/**
 * Evaluates a rule tree on one input. Used by tests and to explain predictions.
 * @param {import('./grammar.js').Tree} tree @param {Record<string,string>} input
 * @returns {boolean}
 */
export function evaluate(tree, input) {
  switch (tree.op) {
    case 'const':
      return tree.value;
    case 'eq':
      return input[tree.var] === tree.value;
    case 'ne':
      return input[tree.var] !== tree.value;
    case 'and':
      return tree.args.every((t) => evaluate(t, input));
    case 'or':
      return tree.args.some((t) => evaluate(t, input));
    default:
      throw new TypeError(`unknown op ${tree.op}`);
  }
}

/** Number of literal occurrences in a tree. */
export function treeCost(tree) {
  return tree.op === 'and' || tree.op === 'or' ? tree.args.reduce((n, t) => n + treeCost(t), 0) : tree.op === 'const' ? 0 : 1;
}

/**
 * Bitsets of the labelled rows. A row labelled with both outcomes is a conflict and
 * goes into neither mask.
 * @param {object} world
 * @returns {{positive: bigint, negative: bigint, conflicts: {row: number, outcomes: string[]}[], labelled: number}}
 */
export function labelMasks(world) {
  const [yes, no] = world.outcome.values;
  let positive = 0n;
  let negative = 0n;
  const conflicts = [];
  const byRow = [...labelsByRow(world)].sort((a, b) => a[0] - b[0]);
  for (const [row, labels] of byRow) {
    const bit = 1n << BigInt(row);
    if (labels.size > 1) conflicts.push({ row, outcomes: [yes, no] });
    else if (labels.has(yes)) positive |= bit;
    else negative |= bit;
  }
  return { positive, negative, conflicts, labelled: byRow.length };
}

/**
 * Rules whose behaviour agrees with every labelled row.
 * @template {{mask: bigint}} R
 * @param {R[]} rules @param {bigint} positive @param {bigint} negative
 * @returns {R[]}
 */
export function survivors(rules, positive, negative) {
  return rules.filter((r) => (r.mask & positive) === positive && (r.mask & negative) === 0n);
}
