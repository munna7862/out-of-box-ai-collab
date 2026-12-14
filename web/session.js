import { validateWorld, answer, unanswer } from '../src/engine/world.js';

export const MAX_IMPORT_BYTES = 262144;
export const MAX_HISTORY = 40;

/** Keep immutable validated snapshots; undo affects local state only. */
export class Session {
  #world;
  #history = [];
  constructor(world) { this.#world = validateWorld(world); }
  get world() { return this.#world; } // Consumers treat the normalized value as immutable.
  get undoable() { return this.#history.length > 0; }
  replace(world) {
    const normalized = validateWorld(world);
    if (JSON.stringify(normalized) === JSON.stringify(this.#world)) return false;
    this.#history.push(this.#world);
    if (this.#history.length > MAX_HISTORY) this.#history.shift();
    this.#world = normalized;
    return true;
  }
  label(row, outcome, replace = false) { return this.replace(answer(this.#world, row, outcome, { replace })); }
  clear(row) { return this.replace(unanswer(this.#world, row)); }
  undo() {
    if (!this.undoable) return false;
    this.#world = this.#history.pop();
    return true;
  }
}

/** Invalidate async imports/actions on any relevant edit. */
export class Latest {
  #generation = 0;
  next() { return ++this.#generation; }
  isCurrent(id) { return id === this.#generation; }
}

export function parseWorldText(text) {
  if (typeof text !== 'string' || text.length > MAX_IMPORT_BYTES || new TextEncoder().encode(text).length > MAX_IMPORT_BYTES) {
    throw new Error('World JSON must be at most 256 KiB.');
  }
  return validateWorld(text);
}

/** No inference: two independently chosen outcomes are only recorded locally. */
export class Reveal {
  #a = null;
  #b = null;
  get step() { return this.#a === null ? 1 : this.#b === null ? 2 : 3; }
  choose(label, allowed) {
    if (!allowed.includes(label) || this.step === 3) return false;
    if (this.step === 1) this.#a = label;
    else this.#b = label;
    return true;
  }
  get result() { return this.step === 3 ? { first: this.#a, second: this.#b, agree: this.#a === this.#b } : null; }
  reset() { this.#a = null; this.#b = null; }
}
