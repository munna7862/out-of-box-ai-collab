// Decision-table export of the labelled rows: CSV and Markdown.
import { labelsByRow, rowInput, validateWorld } from './world.js';

/**
 * Cells starting with = + - @, a tab or a carriage return can be run as formulas by
 * spreadsheet apps (CSV injection). We prefix them with a single quote.
 * @param {string} s
 */
function neutralizeFormula(s) {
  return /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
}

/** RFC 4180 quoting. @param {string} s */
function csvCell(s) {
  const safe = neutralizeFormula(String(s));
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

/** @param {string} s */
function mdCell(s) {
  return String(s)
    .replace(/\\/g, '\\\\')
    .replace(/\|/g, '\\|')
    .replace(/\r?\n|\r/g, ' ')
    .replace(/[<>]/g, (c) => (c === '<' ? '&lt;' : '&gt;'));
}

/**
 * Labelled rows in row order. A row with two different labels appears once per label.
 * @param {object} world
 */
export function decisionRows(world) {
  const w = validateWorld(world);
  const out = [];
  for (const [row, labels] of [...labelsByRow(w)].sort((a, b) => a[0] - b[0])) {
    const input = rowInput(w, row);
    for (const outcome of w.outcome.values.filter((v) => labels.has(v))) out.push({ row, input, outcome });
  }
  return out;
}

/** @param {object} world */
export function toCSV(world) {
  const w = validateWorld(world);
  const header = [...w.variables.map((v) => v.label), w.outcome.label].map(csvCell).join(',');
  const lines = decisionRows(w).map((r) => [...w.variables.map((v) => r.input[v.id]), r.outcome].map(csvCell).join(','));
  return [header, ...lines].join('\r\n') + '\r\n';
}

/** @param {object} world */
export function toMarkdown(world) {
  const w = validateWorld(world);
  const cols = [...w.variables.map((v) => v.label), w.outcome.label].map(mdCell);
  const lines = [`| ${cols.join(' | ')} |`, `|${cols.map(() => ' --- ').join('|')}|`];
  for (const r of decisionRows(w)) {
    lines.push(`| ${[...w.variables.map((v) => r.input[v.id]), r.outcome].map(mdCell).join(' | ')} |`);
  }
  return lines.join('\n') + '\n';
}
