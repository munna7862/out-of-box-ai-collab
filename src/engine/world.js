// World model for Unasked: validation, row enumeration and immutable answering.
// See docs/FORMAT.md for the contract. Everything here is plain JSON in, plain JSON out.

export const LIMITS = Object.freeze({
  minVariables: 2,
  maxVariables: 6,
  minValues: 2,
  maxValues: 4,
  maxRows: 256,
  maxExamples: 256,
  idPattern: /^[A-Za-z][A-Za-z0-9_-]{0,39}$/,
  maxLabel: 80,
  maxValue: 40,
  maxTitle: 80,
  maxDescription: 500,
  minLiterals: 1,
  maxLiterals: 5,
  defaultMaxLiterals: 4,
});

export class WorldError extends Error {
  /** @param {string} path @param {string} message */
  constructor(path, message) {
    super(`${path}: ${message}`);
    this.name = 'WorldError';
    this.path = path;
  }
}

/** A plain record: an object whose prototype is Object.prototype or null (as JSON.parse makes). */
const isPlainObject = (v) => {
  if (v === null || typeof v !== 'object' || Array.isArray(v)) return false;
  const proto = Object.getPrototypeOf(v);
  return proto === Object.prototype || proto === null;
};
const has = (obj, key) => Object.prototype.hasOwnProperty.call(obj, key);

function checkKeys(obj, path, allowed) {
  for (const k of Object.keys(obj)) {
    if (!allowed.includes(k)) throw new WorldError(path, `unknown field "${k}"`);
  }
}

function checkText(v, path, max, { required = true } = {}) {
  if (v === undefined && !required) return undefined;
  if (typeof v !== 'string') throw new WorldError(path, 'must be a string');
  if (v.trim() === '') throw new WorldError(path, 'must not be empty');
  if (v.length > max) throw new WorldError(path, `must be at most ${max} characters`);
  return v;
}

/**
 * Validates a world and returns a normalized deep copy.
 * Accepts a parsed object or a JSON string. Throws WorldError with a path on failure.
 * @param {unknown} input
 */
export function validateWorld(input) {
  let w = input;
  if (typeof w === 'string') {
    try {
      w = JSON.parse(w);
    } catch {
      throw new WorldError('$', 'is not valid JSON');
    }
  }
  if (!isPlainObject(w)) throw new WorldError('$', 'must be an object');
  checkKeys(w, '$', ['title', 'description', 'variables', 'outcome', 'examples', 'settings']);

  const title = checkText(w.title, '$.title', LIMITS.maxTitle, { required: false });
  const description = checkText(w.description, '$.description', LIMITS.maxDescription, { required: false });

  if (!Array.isArray(w.variables)) throw new WorldError('$.variables', 'must be an array');
  if (w.variables.length < LIMITS.minVariables || w.variables.length > LIMITS.maxVariables) {
    throw new WorldError('$.variables', `must have ${LIMITS.minVariables} to ${LIMITS.maxVariables} variables`);
  }
  const ids = new Set();
  const variables = w.variables.map((v, i) => {
    const p = `$.variables[${i}]`;
    if (!isPlainObject(v)) throw new WorldError(p, 'must be an object');
    checkKeys(v, p, ['id', 'label', 'values']);
    if (typeof v.id !== 'string' || !LIMITS.idPattern.test(v.id)) {
      throw new WorldError(`${p}.id`, 'must start with a letter and use only letters, digits, _ or - (max 40)');
    }
    if (ids.has(v.id)) throw new WorldError(`${p}.id`, `duplicate id "${v.id}"`);
    ids.add(v.id);
    const label = checkText(v.label === undefined ? v.id : v.label, `${p}.label`, LIMITS.maxLabel);
    if (!Array.isArray(v.values)) throw new WorldError(`${p}.values`, 'must be an array');
    if (v.values.length < LIMITS.minValues || v.values.length > LIMITS.maxValues) {
      throw new WorldError(`${p}.values`, `must have ${LIMITS.minValues} to ${LIMITS.maxValues} values`);
    }
    const values = v.values.map((x, j) => checkText(x, `${p}.values[${j}]`, LIMITS.maxValue));
    if (new Set(values).size !== values.length) throw new WorldError(`${p}.values`, 'values must be unique');
    return { id: v.id, label, values };
  });

  const rowCount = variables.reduce((n, v) => n * v.values.length, 1);
  if (rowCount > LIMITS.maxRows) {
    throw new WorldError('$.variables', `describe ${rowCount} combinations; the limit is ${LIMITS.maxRows}`);
  }

  if (!isPlainObject(w.outcome)) throw new WorldError('$.outcome', 'must be an object');
  checkKeys(w.outcome, '$.outcome', ['label', 'values']);
  const outcomeLabel = checkText(w.outcome.label, '$.outcome.label', LIMITS.maxLabel);
  if (!Array.isArray(w.outcome.values) || w.outcome.values.length !== 2) {
    throw new WorldError('$.outcome.values', 'must have exactly two values');
  }
  const outcomeValues = w.outcome.values.map((x, j) => checkText(x, `$.outcome.values[${j}]`, LIMITS.maxValue));
  if (outcomeValues[0] === outcomeValues[1]) throw new WorldError('$.outcome.values', 'values must differ');

  const rawExamples = w.examples === undefined ? [] : w.examples;
  if (!Array.isArray(rawExamples)) throw new WorldError('$.examples', 'must be an array');
  if (rawExamples.length > LIMITS.maxExamples) throw new WorldError('$.examples', `at most ${LIMITS.maxExamples} examples`);
  const examples = rawExamples.map((e, i) => {
    const p = `$.examples[${i}]`;
    if (!isPlainObject(e)) throw new WorldError(p, 'must be an object');
    checkKeys(e, p, ['input', 'outcome']);
    if (!isPlainObject(e.input)) throw new WorldError(`${p}.input`, 'must be an object');
    const input = {};
    for (const k of Object.keys(e.input)) if (!ids.has(k)) throw new WorldError(`${p}.input`, `unknown variable "${k}"`);
    for (const v of variables) {
      if (!has(e.input, v.id)) throw new WorldError(`${p}.input`, `missing variable "${v.id}"`);
      const val = e.input[v.id];
      if (!v.values.includes(val)) throw new WorldError(`${p}.input.${v.id}`, `"${val}" is not one of ${v.values.join(', ')}`);
      input[v.id] = val;
    }
    if (!outcomeValues.includes(e.outcome)) {
      throw new WorldError(`${p}.outcome`, `must be "${outcomeValues[0]}" or "${outcomeValues[1]}"`);
    }
    return { input, outcome: e.outcome };
  });

  let maxLiterals = LIMITS.defaultMaxLiterals;
  if (w.settings !== undefined) {
    if (!isPlainObject(w.settings)) throw new WorldError('$.settings', 'must be an object');
    checkKeys(w.settings, '$.settings', ['maxLiterals']);
    if (w.settings.maxLiterals !== undefined) {
      const k = w.settings.maxLiterals;
      if (!Number.isInteger(k) || k < LIMITS.minLiterals || k > LIMITS.maxLiterals) {
        throw new WorldError('$.settings.maxLiterals', `must be an integer from ${LIMITS.minLiterals} to ${LIMITS.maxLiterals}`);
      }
      maxLiterals = k;
    }
  }

  const world = {};
  if (title !== undefined) world.title = title;
  if (description !== undefined) world.description = description;
  world.variables = variables;
  world.outcome = { label: outcomeLabel, values: outcomeValues };
  world.examples = examples;
  world.settings = { maxLiterals };
  return world;
}

// The helpers below expect a world returned by validateWorld().

/** Number of input rows. @param {object} world */
export function rowCount(world) {
  return world.variables.reduce((n, v) => n * v.values.length, 1);
}

/**
 * Row index of a complete input. Rows run like an odometer: the first declared
 * variable changes slowest, values in declared order.
 * @param {object} world @param {Record<string,string>} input
 */
export function rowIndex(world, input) {
  if (!isPlainObject(input)) throw new WorldError('input', 'must be an object');
  let index = 0;
  for (const v of world.variables) {
    if (!has(input, v.id)) throw new WorldError(`input.${v.id}`, 'is missing');
    const j = v.values.indexOf(input[v.id]);
    if (j < 0) throw new WorldError(`input.${v.id}`, `"${input[v.id]}" is not one of ${v.values.join(', ')}`);
    index = index * v.values.length + j;
  }
  for (const k of Object.keys(input)) {
    if (!world.variables.some((v) => v.id === k)) throw new WorldError('input', `unknown variable "${k}"`);
  }
  return index;
}

/** Input object for a row index. @param {object} world @param {number} index */
export function rowInput(world, index) {
  const total = rowCount(world);
  if (!Number.isInteger(index) || index < 0 || index >= total) throw new WorldError('row', `must be 0 to ${total - 1}`);
  const input = {};
  let rest = index;
  for (let i = world.variables.length - 1; i >= 0; i--) {
    const v = world.variables[i];
    input[v.id] = v.values[rest % v.values.length];
    rest = Math.floor(rest / v.values.length);
  }
  // Keep declared key order.
  return Object.fromEntries(world.variables.map((v) => [v.id, input[v.id]]));
}

/** All rows in order: [{ row, input }]. @param {object} world */
export function rows(world) {
  return Array.from({ length: rowCount(world) }, (_, row) => ({ row, input: rowInput(world, row) }));
}

/**
 * Labels per row, from the examples. Same-label duplicates collapse; different
 * labels on one row are kept as a conflict.
 * @param {object} world
 * @returns {Map<number, Set<string>>}
 */
export function labelsByRow(world) {
  const map = new Map();
  for (const e of world.examples) {
    const r = rowIndex(world, e.input);
    if (!map.has(r)) map.set(r, new Set());
    map.get(r).add(e.outcome);
  }
  return map;
}

/**
 * Returns a NEW world with one more labelled example. The input world is not changed.
 * Answering a row that already has the same label returns an equal copy (idempotent).
 * Answering a row that has a different label throws, unless { replace: true }, which
 * removes that row's earlier examples first (use it for edits).
 * @param {object} world
 * @param {number | Record<string,string>} rowOrInput
 * @param {string} outcome
 * @param {{replace?: boolean}} [options]
 */
export function answer(world, rowOrInput, outcome, { replace = false } = {}) {
  const w = validateWorld(world);
  const row = typeof rowOrInput === 'number' ? rowOrInput : rowIndex(w, rowOrInput);
  const input = rowInput(w, row);
  if (!w.outcome.values.includes(outcome)) {
    throw new WorldError('outcome', `must be "${w.outcome.values[0]}" or "${w.outcome.values[1]}"`);
  }
  const existing = w.examples.filter((e) => rowIndex(w, e.input) === row);
  if (existing.length && existing.every((e) => e.outcome === outcome)) return w;
  if (existing.length && !replace) {
    throw new WorldError('outcome', `row ${row} is already labelled "${existing[0].outcome}"; pass { replace: true } to change it`);
  }
  const examples = w.examples.filter((e) => rowIndex(w, e.input) !== row);
  examples.push({ input, outcome });
  if (examples.length > LIMITS.maxExamples) throw new WorldError('$.examples', `at most ${LIMITS.maxExamples} examples`);
  return { ...w, examples };
}

/**
 * Returns a NEW world without any example for the given row (undo helper).
 * @param {object} world @param {number | Record<string,string>} rowOrInput
 */
export function unanswer(world, rowOrInput) {
  const w = validateWorld(world);
  const row = typeof rowOrInput === 'number' ? rowOrInput : rowIndex(w, rowOrInput);
  rowInput(w, row);
  return { ...w, examples: w.examples.filter((e) => rowIndex(w, e.input) !== row) };
}
