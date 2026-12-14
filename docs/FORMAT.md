# Unasked: world format and engine contract

Unasked takes a small decision world and a few labelled examples, finds every simple
rule that still fits them, and picks the one question that splits those rules most
evenly. This document is the contract between the engine (`src/engine/`) and the
browser app (`web/`). Everything crossing it is plain JSON.

Every part below is implemented and covered by tests in `test/engine-*.test.js`.

## 1. World (implemented)

```json
{
  "title": "Library loans",
  "description": "Optional, up to 500 characters.",
  "variables": [
    { "id": "member", "label": "Has a library card", "values": ["yes", "no"] },
    { "id": "overdue", "label": "Has overdue books", "values": ["yes", "no"] },
    { "id": "kind", "label": "Item type", "values": ["book", "dvd", "reference"] }
  ],
  "outcome": { "label": "Loan allowed", "values": ["yes", "no"] },
  "examples": [
    { "input": { "member": "yes", "overdue": "no", "kind": "book" }, "outcome": "yes" }
  ],
  "settings": { "maxLiterals": 4 }
}
```

| Field | Rule |
|---|---|
| `title` | optional, 1–80 characters |
| `description` | optional, 1–500 characters |
| `variables` | 2–6 entries, in display order |
| `variables[].id` | `^[A-Za-z][A-Za-z0-9_-]{0,39}$`, unique |
| `variables[].label` | 1–80 characters; defaults to the id |
| `variables[].values` | 2–4 unique strings, 1–40 characters each, in display order |
| combinations | the product of value counts must be at most **256** |
| `outcome.label` | 1–80 characters |
| `outcome.values` | exactly 2 different strings. A rule that is **true** predicts `values[0]`; false predicts `values[1]` |
| `examples` | optional, at most 256. Each `input` names every variable exactly once with a declared value; `outcome` is one of `outcome.values` |
| `settings.maxLiterals` | optional integer *K*, 1–5, default 4 |

Unknown fields are rejected, so a typo never silently changes meaning. Strings are
never evaluated. Only **omitted** optional fields get defaults: an explicit `null` is
an error. Every object must be a plain record (prototype `Object.prototype` or
`null`, as `JSON.parse` makes) and only its **own** properties count, so an inherited
property can never fill in a missing variable. `validateWorld` accepts a parsed object or a JSON string and returns a
normalized deep copy (labels filled in, `examples: []` and `settings` present).

Duplicate examples with the same outcome are harmless. Two examples for the same row
with different outcomes are kept as data and reported by `analyze` as
`conflicting-observations`.

## 2. Rows (implemented)

Every combination of values is a **row**, numbered like an odometer: the first declared
variable changes slowest, values in declared order. With variables `a: [x, y]` and
`b: [p, q, r]`, row 0 is `{a: x, b: p}`, row 1 `{a: x, b: q}`, row 3 `{a: y, b: p}`.

- `rows(world)` → `[{ row, input }]` for all rows
- `rowCount(world)` → number
- `rowIndex(world, input)` → number (throws on an incomplete or unknown input)
- `rowInput(world, row)` → input object

These helpers expect a world returned by `validateWorld`.

## 3. Answering (implemented)

All of these return a **new** world and never change their argument.

- `answer(world, rowOrInput, outcome, { replace? })`
  - same row, same label already there → returns an equal copy (idempotent)
  - same row, different label → throws `WorldError`, unless `replace: true`, which
    drops that row's earlier examples first (use it for "edit")
- `unanswer(world, rowOrInput)` → drops every example for that row (undo)

UI history and undo can simply keep the list of returned worlds.

## 4. Export (implemented)

- `toCSV(world)` → RFC 4180 CSV with CRLF line ends. Header = variable labels then the
  outcome label; one line per labelled row, in row order.
- `toMarkdown(world)` → a Markdown table with the same columns. Table, link, image,
  emphasis, strikethrough and code syntax (`| [ ] ( ) ! * _ ~ \` and backtick) is
  backslash-escaped, `& < >` become entities and line breaks become spaces, so custom
  labels stay literal text. Some renderers still autolink bare URLs; this is not a
  universal sanitizer.
- `decisionRows(world)` → `[{ row, input, outcome }]`, the data both exports use.

**Spreadsheet formula risk.** A CSV cell that starts with `=`, `+`, `-`, `@` (ASCII or
fullwidth `＝ ＋ － ＠`), also after leading whitespace, or with a tab, CR or LF, can be
run as a formula when the file is opened in a spreadsheet. The CSV export prefixes
such cells with `'` before quoting. That changes the visible text of a label like `-5`
to `'-5`; it's the usual trade-off. It is a conservative mitigation, not a guarantee:
spreadsheet apps differ, so be careful with exports of worlds you didn't write.

## 5. Rule grammar (implemented)

- **Literal:** `var = value` or `var ≠ value`. For a two-valued variable, `a ≠ x` and
  `a = y` behave the same and are deduplicated.
- **Rule:** literals combined with AND / OR, any nesting. No separate NOT: every
  AND/OR/NOT formula has a negation-normal form with the same number of literals, so
  nothing is lost.
- **Constants:** `always` / `never` (true / false), cost 0.
- **Cost:** the total number of literal occurrences. Rules up to cost *K*
  (`settings.maxLiterals`) are in the grammar.
- **Behaviour:** the vector of true/false over all rows. Two rules with the same
  behaviour are the same for Unasked. Counts are always **distinct behaviours**,
  never numbers of formulas.
- **Representative:** for each behaviour, one rule with the **lowest possible cost**
  (proved against a brute-force oracle in tests). Among rules of that same cost, the
  engine keeps the first composition it meets in a fixed enumeration order (levels
  sorted by cost, then canonical text). That is deterministic across runs and
  machines, but it is not claimed to be the alphabetically smallest formula.
- **Canonical text:** AND/OR arguments are flattened and sorted by plain code-unit
  order; a nested AND/OR always gets parentheses, e.g. `(a = x OR b = y) AND c ≠ z`.
- **Caps:** enumeration stops at `maxWork` combinations tried or `maxBehaviours`
  distinct behaviours, whichever comes first, and reports which. Behaviours kept
  before a cut are real and carry their true minimum cost. Options are bounded
  integers: `maxWork` 0–2,000,000 and `maxBehaviours` 2–200,000 (the two constants
  always count). Only an omitted option takes its default; `null`, `NaN`,
  `Infinity`, fractions, strings or out-of-range values throw a `RangeError`, and
  options that are not a plain object throw a `TypeError`.

**Rule text** is for display only; the `tree` is the precise form, so UIs should render
from the tree when values may be unusual. In text, a value that is not a plain token
(`^[A-Za-z0-9_.-]+$`) or is one of the words `AND`, `OR`, `always`, `never` (any
case) is written as a JSON string, e.g. `kind = "dvd box"`.

Rule JSON:

```json
{
  "text": "member = yes AND overdue ≠ yes",
  "cost": 2,
  "tree": { "op": "and", "args": [
    { "op": "eq", "var": "member", "value": "yes" },
    { "op": "ne", "var": "overdue", "value": "yes" }
  ]}
}
```

`tree.op` is one of `const` (with `value: true|false`), `eq`, `ne`, `and`, `or`.

## 6. `analyze(world, options?)` (implemented)

Options (all optional): `maxWork` (combinations tried, default 2,000,000),
`maxBehaviours` (default 200,000), `maxListed` (rules listed, default 20),
`maxDiffRows` (rows listed in the two-worlds diff, default 12). All are bounded
integers checked before any work: `maxWork` 0–2,000,000, `maxBehaviours` 2–200,000,
`maxListed` 0–1,000 and `maxDiffRows` 0–256. Zero lists nothing but keeps the counts.
Only omitted options take defaults; anything else out of range throws `RangeError`.

```json
{
  "status": "ambiguous",
  "complete": true,
  "truncation": null,
  "grammar": { "maxLiterals": 4, "behaviours": 1830 },
  "rows": { "total": 12, "labelled": 3 },
  "survivors": {
    "count": 41,
    "listed": [ { "text": "...", "cost": 1, "tree": {} } ]
  },
  "question": {
    "row": 7,
    "input": { "member": "no", "overdue": "yes", "kind": "dvd" },
    "split": [ { "outcome": "yes", "count": 20 }, { "outcome": "no", "count": 21 } ],
    "distance": 1,
    "optimal": true
  },
  "worlds": [
    { "rule": { "text": "...", "cost": 1, "tree": {} }, "prediction": "yes" },
    { "rule": { "text": "...", "cost": 2, "tree": {} }, "prediction": "no" }
  ],
  "differingRows": { "count": 3, "rows": [7, 9, 11] },
  "conflict": null
}
```

### Statuses

| `status` | Meaning | `question` / `worlds` |
|---|---|---|
| `ambiguous` | at least two surviving behaviours disagree on some unlabelled row | present |
| `resolved` | search **complete**, at least one survivor, and all survivors agree on every unlabelled row | `null` |
| `conflicting-observations` | one row has examples with both outcomes. Reported even when the search was cut short | `null` |
| `no-rule-fits` | search **complete**, no rule up to cost *K* fits the examples | `null` |
| `unresolved-search` | search was cut short and there is no usable disagreement: either no retained behaviour fits, or the retained survivors agree on every unlabelled row. Survivors may or may not be listed | `null` |

When `complete` is `false`, `status` is `ambiguous`, `unresolved-search` or
`conflicting-observations`, never `resolved` or `no-rule-fits`, and
`question.optimal` is `false`: the question is the best among retained behaviours,
not a proven best.

`truncation` is `null` or `{ "reason": "work" | "behaviours", "limit": n }`.

`survivors.listed` holds up to `maxListed` surviving rules, simplest first;
`survivors.count` is exact for the retained behaviours (and for the whole grammar
when `complete` is `true`). When the status has no question, `question`, `worlds`
and `differingRows` are `null`; `survivors` is still filled for `resolved` and for
`unresolved-search` with agreeing survivors, and empty (`count: 0`) otherwise.

### Question choice

`split[0]` counts survivors predicting `outcome.values[0]` on that row, `split[1]` the
other value; the two always add up to `survivors.count`. Among unlabelled rows where
survivors disagree, pick the row that minimises the larger of the two counts. Ties: smallest `distance` (fewest variables that differ
from the nearest labelled row; 0 for every row when there are no examples), then
lowest row index.

### Two worlds

`worlds[0]` is the simplest survivor that predicts `outcome.values[0]` on the question
row and `worlds[1]` the simplest that predicts `outcome.values[1]` ("simplest" = the
representative order above). `differingRows` lists every row where those two rules
disagree (exact `count`, up to `maxDiffRows` row numbers).

### Conflicts

```json
{ "kind": "conflicting-observations", "rows": [ { "row": 4, "input": {}, "outcomes": ["yes", "no"] } ] }
{ "kind": "no-rule-fits", "examples": [0, 3, 5], "minimality": "deletion-minimal" }
```

For `no-rule-fits`, `examples` are indexes into `world.examples` forming a set that no
rule fits, where removing any one of them lets some rule fit. It is **not** claimed to
be the smallest such set.

## 7. Guarantees and non-goals

- Deterministic: the same world and options give byte-identical JSON.
- Pure and offline: no I/O, no network, no clock, no randomness.
- No AI model and no probabilities. Unasked never guesses what you meant; it shows
  what your examples have not decided yet.
- Not for real decisions about people (credit, jobs, health, law). Sample worlds are
  fictional.
