// Decision-table export of the labelled rows: CSV and Markdown.
import { labelsByRow, rowInput, validateWorld } from './world.js';

// Characters that can start a spreadsheet formula, in ASCII and fullwidth forms.
const FORMULA_STARTERS = /^[=+\-@\uFF1D\uFF0B\uFF0D\uFF20]/;
// Leading whitespace a spreadsheet may skip before reading a formula.
const LEADING_SPACE = /^[\s\u00A0\u2000-\u200B\u3000\uFEFF]+/;

/**
 * Neutralizes cells a spreadsheet might run as a formula (CSV injection): cells that
 * start with = + - @ (ASCII or fullwidth), possibly after whitespace, or with a tab,
 * CR or LF. They get a leading single quote. This is a conservative mitigation, not a
 * universal guarantee: spreadsheet apps differ, so treat exported files from
 * untrusted worlds with care.
 * @param {string} s
 */
export function neutralizeFormula(s) {
  if (/^[\t\r\n]/.test(s) || FORMULA_STARTERS.test(s) || FORMULA_STARTERS.test(s.replace(LEADING_SPACE, ''))) return `'${s}`;
  return s;
}

/** RFC 4180 quoting. @param {string} s */
function csvCell(s) {
  const safe = neutralizeFormula(String(s));
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

/**
 * Escapes text for a Markdown table cell so custom labels stay literal text:
 * backslash-escapes table, link, image, emphasis, strikethrough and code syntax, escapes
 * HTML-sensitive characters and flattens line breaks. Some renderers still turn bare
 * URLs into links; this is not a universal sanitizer.
 * @param {string} s
 */
export function mdCell(s) {
  return String(s)
    .replace(/[\\`*_[\]()!|~]/g, (c) => `\\${c}`)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/\r\n|\r|\n/g, ' ');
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
