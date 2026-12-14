// Syntax-checks every .js/.mjs file in src/, scripts/, bin/, test/ and web/ with `node --check`.
// No dependencies on purpose: this repo must build and run fully offline.
import { readdirSync, statSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';

const roots = ['src', 'scripts', 'bin', 'test', 'web'].filter((d) => existsSync(d));
const files = [];
const walk = (dir) => {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p);
    else if (/\.(m?js)$/.test(name)) files.push(p);
  }
};
roots.forEach(walk);

let failed = 0;
for (const f of files) {
  try {
    execFileSync(process.execPath, ['--check', f], { stdio: 'pipe' });
  } catch (err) {
    failed++;
    console.error(`Syntax error in ${f}\n${err.stderr}`);
  }
}
console.log(`Checked ${files.length} file(s), ${failed} failed.`);
process.exit(failed ? 1 : 0);
