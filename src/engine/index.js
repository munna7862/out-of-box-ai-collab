// Public engine API. All functions take and return plain JSON-serialisable values.
export { LIMITS, WorldError, validateWorld, rows, rowCount, rowIndex, rowInput, answer, unanswer } from './world.js';
export { toCSV, toMarkdown, decisionRows } from './export.js';
export { analyze } from './analyze.js';
export { evaluate } from './fit.js';
