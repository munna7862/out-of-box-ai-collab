// Build one self-contained HTML file with an inline worker, script and CSS.
// esbuild is a development-only, pinned dependency; the output has no runtime dependencies.
import { build } from 'esbuild';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { scanText } from './offline-scan.mjs';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const bundler={bundle:true,write:false,platform:'browser',format:'iife',target:'es2022',logLevel:'silent',legalComments:'inline'};
const worker=await build({...bundler,entryPoints:[resolve(root,'web/worker.js')]});
const app=await build({...bundler,entryPoints:[resolve(root,'web/app.js')],define:{__WORKER_SOURCE__:JSON.stringify(worker.outputFiles[0].text)}});
const template=await readFile(resolve(root,'web/index.html'),'utf8');
const css=await readFile(resolve(root,'web/style.css'),'utf8');
const script=app.outputFiles[0].text.replace(/<\/script/gi,'<\\/script');
const style=css.replace(/<\/style/gi,'<\\/style');
for(const marker of ['<!-- UNASKED_STYLE -->','<!-- UNASKED_SCRIPT -->'])if(template.split(marker).length!==2)throw new Error(`Expected exactly one ${marker}`);
const html=template.replace('<!-- UNASKED_STYLE -->',()=>`<style>\n${style}\n</style>`).replace('<!-- UNASKED_SCRIPT -->',()=>`<script>\n${script}\n</script>`);
const findings=scanText(html);
if(findings.length)throw new Error(`Offline artifact regression scan: ${JSON.stringify(findings)}`);
await mkdir(resolve(root,'dist'),{recursive:true});await writeFile(resolve(root,'dist/unasked.html'),html);console.log(`Wrote dist/unasked.html (${Buffer.byteLength(html)} bytes)`);
