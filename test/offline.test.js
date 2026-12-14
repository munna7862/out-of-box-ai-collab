// Offline regression heuristic: fails if any shipped source file looks like it uses
// the network. A regex can't prove offline behaviour; it catches honest mistakes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { scanText } from '../scripts/offline-scan.mjs';

const shippedFiles = () => {
  const out = [];
  const walk = (dir) => {
    for (const name of readdirSync(dir)) {
      const p = join(dir, name);
      if (statSync(p).isDirectory()) walk(p);
      else if (/\.(m?js|html|css)$/.test(name)) out.push(p);
    }
  };
  for (const d of ['src', 'bin', 'web']) if (existsSync(d)) walk(d);
  return out;
};

test('no shipped source file looks like it uses the network', () => {
  for (const file of shippedFiles()) {
    assert.deepEqual(scanText(readFileSync(file, 'utf8')), [], file);
  }
});

test('the scanner catches planted network code', () => {
  const planted = [
    "import http from 'node:http';",
    "import { request } from 'https';",
    "const net = require('net');",
    "const m = await import('node:https');",
    "fetch('/api')",
    'const x = new XMLHttpRequest();',
    "new WebSocket('ws://x')",
    "new EventSource('/s')",
    "navigator.sendBeacon('/b', data)",
    'new RTCPeerConnection()',
    "importScripts('https://cdn.example/x.js')",
    "import x from 'https://cdn.example/mod.js';",
    '<script src="https://cdn.example/app.js"></script>',
    "<img src='//tracker.example/p.gif'>",
    '<link rel="stylesheet" href="http://cdn.example/a.css">',
    "body { background: url('https://img.example/a.png') }",
    "@import url('https://fonts.example/css');",
  ];
  for (const code of planted) assert.ok(scanText(code).length > 0, `missed: ${code}`);
});

test('the scanner leaves ordinary offline code alone', () => {
  const benign = [
    "import { readFileSync } from 'node:fs';",
    "import { analyze } from './engine/index.js';",
    "const m = await import('./local.js');",
    '<script type="module" src="./app.js"></script>',
    '<link rel="stylesheet" href="styles.css">',
    '<a href="https://github.com/munna7862/out-of-box-ai-collab">source</a>',
    'const prefetchCount = 3;',
    "body { background: url('img/a.png') }",
    '// we never call the network here',
  ];
  for (const code of benign) assert.deepEqual(scanText(code), [], `false alarm: ${code}`);
});
