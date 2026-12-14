import {test} from 'node:test';
import assert from 'node:assert/strict';
import {SAMPLES} from '../examples/worlds.js';
import {Session,Latest,Reveal,parseWorldText,MAX_IMPORT_BYTES,MAX_HISTORY} from '../web/session.js';
import {rows,validateWorld} from '../src/engine/world.js';

test('each fictional sample validates and has an unlabeled row',()=>{for(const {world} of SAMPLES){const w=validateWorld(world);assert.ok(rows(w).length>w.examples.length);assert.ok(w.description);}});
test('history is bounded, undo restores immutable observations and label edits are explicit',()=>{
 const session=new Session(SAMPLES[0].world),original=JSON.stringify(session.world);const row=rows(session.world).find(r=>!session.world.examples.some(e=>JSON.stringify(e.input)===JSON.stringify(r.input))).row;
 assert.ok(session.label(row,session.world.outcome.values[0]));assert.throws(()=>session.label(row,session.world.outcome.values[1]));assert.ok(session.label(row,session.world.outcome.values[1],true));assert.ok(session.undo());assert.ok(session.undo());assert.equal(JSON.stringify(session.world),original);assert.equal(session.undo(),false);
 for(let i=0;i<MAX_HISTORY+5;i++)session.replace({...session.world,title:`Title ${i}`});let n=0;while(session.undo())n++;assert.equal(n,MAX_HISTORY);
});
test('reveal keeps answers hidden until both choose and never edits the world',()=>{
 const session=new Session(SAMPLES[0].world),original=JSON.stringify(session.world);const r=new Reveal(),labels=session.world.outcome.values;
 assert.equal(r.result,null);assert.equal(r.choose('not a label',labels),false);assert.equal(r.choose(labels[0],labels),true);assert.equal(r.step,2);assert.equal(r.result,null);assert.equal(r.choose(labels[1],labels),true);assert.deepEqual(r.result,{first:labels[0],second:labels[1],agree:false});assert.equal(r.choose(labels[0],labels),false);assert.equal(JSON.stringify(session.world),original);r.reset();assert.equal(r.step,1);assert.equal(r.result,null);
});
test('stale generation identity and bounded UTF-8 JSON parsing',()=>{
 const latest=new Latest();const a=latest.next(),b=latest.next();assert.equal(latest.isCurrent(a),false);assert.equal(latest.isCurrent(b),true);
 assert.throws(()=>parseWorldText('x'.repeat(MAX_IMPORT_BYTES+1)),/256 KiB/);assert.throws(()=>parseWorldText('é'.repeat(MAX_IMPORT_BYTES)),/256 KiB/);assert.throws(()=>parseWorldText('{broken'));assert.deepEqual(parseWorldText(JSON.stringify(SAMPLES[0].world)),validateWorld(SAMPLES[0].world));
});
