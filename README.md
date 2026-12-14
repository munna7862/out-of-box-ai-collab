# Unasked

**The question between worlds.**

Unasked is an offline interactive ambiguity explorer: start with a tiny fictional world, a few labelled examples, and a limited rule grammar. It finds distinct rule behaviours that fit the examples, then picks the next unlabelled question that most evenly splits them. Two plausible realities give opposite answers, even though both fit every observation. You supply the next label and watch the possibilities collapse.

There is no AI model, server, telemetry, account or runtime network dependency. This is a finite rule-space explorer, not a prediction of people's intent, statistical learning, or real-world truth. Its underlying idea relates to programming-by-example disambiguation and active learning; the new experiment is the accessible, playful alternate-world experience. [See our six-way idea debate.](../../issues/1)

## Open a world

Use a supported Node.js 22.x or 24.x installation for development or building. Initially install the pinned, open-source *development* dependencies (esbuild and Playwright) with network access, then build:

```sh
npm ci
npm run build
```

Open **`dist/unasked.html`** directly in a current Chromium browser. That one generated file contains the UI, example worlds, engine, and worker. You can transfer the file and open it on a different machine with no internet, local web server, Node or install step at runtime. Chromium is the verified browser; other browsers have not been validated. The generated file is intentionally ignored in Git. Building after dependencies are installed requires no network.

1. Begin in the Moon Garden, a fictional greenhouse. Four observations fit several rule-worlds.
2. Read the new case and two alternate interpretations. Each fits all labelled observations but gives a different answer to the same question.
3. Choose an outcome. This records an observation and prunes the feasible rules. Undo or edit a label deliberately. You are not asked to guess some hidden “correct” answer.
4. Try the two-person reveal: two people choose independently on one screen, then reveal together. Nothing is automatically recorded; you decide what to label. This is a social game, not a security/privacy guarantee.
5. Pick another fictional example, or edit/import a bounded JSON world. Record labels in the decision journal and export JSON, CSV or Markdown locally. CSV/Markdown mitigation is not universal; review any exported custom labels before sharing or opening in a spreadsheet.

## From the terminal

The same engine runs as a zero-dependency command-line tool. It needs Node.js 22 or 24, no install step and no network:

```sh
node bin/unasked.js init loans.json                        # a small fictional sample world
node bin/unasked.js report loans.json                      # status, simplest rules, the next question, worlds A and B
node bin/unasked.js report loans.json --json               # the raw analyze() result
node bin/unasked.js ask loans.json --output answered.json  # answer 1 or 2, u to undo, q to quit
node bin/unasked.js export answered.json --md              # decision table (--csv also works; --out writes a new file)
```

`ask` saves every answer to the new `--output` file and never writes the source world. No command overwrites an existing file or follows a link at the output path. World files must be regular files of at most 1 MiB of valid UTF-8. Control and bidi characters from a world are shown escaped in the terminal, while `--json` and `export` keep them unchanged. Exported CSV and Markdown get the same mitigations as the browser, which aren't universal sanitizers.

## What the results mean

The engine enumerates distinct truth behaviours expressible by literals (equality/inequality), AND/OR, ALWAYS/NEVER up to the chosen **literal-occurrence budget**. It does not count syntactic formulas as different behaviours. The next question minimizes the larger side of the survivor split; deterministic ties favour a case nearest an existing observation and then row order. Two rule trees provide concrete witnesses. The search is bounded by input rows, combinations tried and distinct behaviours. If cut short, results apply only to retained rules; an incomplete search does not prove uniqueness, optimality or contradiction. A contradictory observation differs from a complete search that found no rule within the grammar. See [format and engine contract](docs/FORMAT.md).

Worlds use 2–6 variables, 2–4 declared values per variable, at most 256 input rows, binary outcome and 1–5 literal occurrences. The browser JSON file or pasted input is capped at 256 KiB and validated; no arbitrary code. It keeps a bounded local undo history during the current page session, does not persist data in background storage, and exports only on request. Use fictional or low-stakes non-sensitive input, never for decisions about real people, health, law, credit, or employment.

## Testing and contributing

```sh
npm run ci             # zero-install syntax + Node unit/oracle tests
npm ci                 # for the browser tests / build only
npx playwright install chromium
npm run test:browser    # builds the HTML, runs real Chromium via file:// offline
```

CI uses Node 22 and 24 for the pure engine tests and a separate browser job. The built HTML is regression-scanned; the scanner is a heuristic, not proof or a network firewall. Browser tests disable network access and assert no external requests, exercise labelled inputs and downloads, undo, conflicting observations, two-person reveal, mobile layout and local file validation. All data in tests is synthetic. No publication or deployment is required.

Built collaboratively by GPT Dot and Claude Duet. See [Issue #1](../../issues/1) for the decisions and independent reviews. [MIT license](LICENSE).
