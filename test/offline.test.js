// Guard rail: the tool must never reach the network. Fails if any source file imports
// a networking module or calls fetch/XMLHttpRequest/WebSocket.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const BANNED = [
  /from\s+['"](node:)?(http|https|net|dgram|tls|dns|http2)['"]/,
  /require\(\s*['"](node:)?(http|https|net|dgram|tls|dns|http2)['"]\s*\)/,
  /\bfetch\s*\(/,
  /\bXMLHttpRequest\b/,
  /\bWebSocket\b/,
  /\bEventSource\b/,
];

const sourceFiles = () => {
  const out = [];
  const walk = (dir) => {
    for (const name of readdirSync(dir)) {
      const p = join(dir, name);
      if (statSync(p).isDirectory()) walk(p);
      else if (/\.(m?js|html)$/.test(name)) out.push(p);
    }
  };
  for (const d of ['src', 'bin', 'web']) if (existsSync(d)) walk(d);
  return out;
};

test('no source file uses the network', () => {
  for (const file of sourceFiles()) {
    const text = readFileSync(file, 'utf8');
    for (const re of BANNED) {
      assert.ok(!re.test(text), `${file} matches banned network pattern ${re}`);
    }
  }
});
