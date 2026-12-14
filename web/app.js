/* global __WORKER_SOURCE__ */
import { SAMPLES } from '../examples/worlds.js';
import { rows, rowInput, rowIndex } from '../src/engine/world.js';
import { decisionRows, toCSV, toMarkdown } from '../src/engine/export.js';
import { Session, Latest, Reveal, parseWorldText, MAX_IMPORT_BYTES } from './session.js';

const $ = (id) => document.getElementById(id);
const node = (tag, content, cls) => {
  const element = document.createElement(tag);
  if (content !== undefined) element.textContent = String(content);
  if (cls) element.className = cls;
  return element;
};
const option = (label, value) => { const o = node('option', label); o.value = String(value); return o; };
const button = (label, onClick, cls, description) => {
  const b = node('button', label, cls); b.type = 'button';
  if (description) b.setAttribute('aria-label', description);
  b.addEventListener('click', onClick); return b;
};
const session = new Session(SAMPLES[0].world);
const analysisGate = new Latest(), importGate = new Latest(), reveal = new Reveal();
let selectedSample = SAMPLES[0].id, activeWorker, result, editorDirty = false;
let rowChoice = 0;
const fmt = (n) => Number(n).toLocaleString('en-US');
const describeInput = (input) => session.world.variables.map(v => `${v.label}: ${input[v.id]}`).join(' · ');
const worldTitle = () => session.world.title || 'An unnamed world';

function ruleText(rule) {
  const label = (id) => session.world.variables.find(v => v.id === id)?.label ?? id;
  function walk(t) {
    if (!t || typeof t !== 'object') return '?';
    if (t.op === 'const') return t.value ? 'ALWAYS' : 'NEVER';
    if (t.op === 'eq' || t.op === 'ne') return `${label(t.var)} ${t.op === 'eq' ? '=' : '≠'} ${JSON.stringify(t.value)}`;
    if ((t.op === 'and' || t.op === 'or') && Array.isArray(t.args)) return `(${t.args.map(walk).join(` ${t.op.toUpperCase()} `)})`;
    return '?';
  }
  return rule?.tree ? walk(rule.tree) : rule?.text ?? 'Unknown rule';
}
function setStatus(message) { $('status').textContent = message; }
function errorMessage(e) { return e instanceof Error ? e.message : 'The operation could not be completed.'; }
function resetReveal() {
  reveal.reset(); $('reveal-box').hidden = true; $('reveal-toggle').setAttribute('aria-expanded','false');
  $('reveal-choices').replaceChildren(); $('reveal-text').textContent = '';
}
function resetResults() {
  result = undefined;
  $('question-panel').hidden = true; $('worlds-panel').hidden = true; $('terminal-panel').hidden = true;
  $('survivor-list').replaceChildren(); resetReveal();
  $('grammar-description').textContent = 'Analyzing all reachable behaviors in the selected bounded grammar…';
}
function getKnown() {
  const map = new Map();
  for (const { row, outcome } of decisionRows(session.world)) {
    if (!map.has(row)) map.set(row, []);
    map.get(row).push(outcome);
  }
  return map;
}
function editRow(row) {
  $('row-select').value = String(row); rowChoice = row; updateAddButton(); $('outcome-select').focus();
}
function updateAddButton() {
  const known = getKnown().get(Number($('row-select').value));
  $('add-answer').textContent = known ? 'Replace label(s)' : 'Record';
  $('add-answer').setAttribute('aria-label', known ? 'Explicitly replace existing labels for selected row' : 'Record outcome for selected row');
  $('add-form').querySelector('.helper').textContent = known ? 'This row is already labelled. Replace explicitly to keep only the selected outcome.' : 'Add the selected outcome as a new observation.';
}
function renderEvidence() {
  const world = session.world, known = getKnown();
  const header = node('tr');
  for (const v of world.variables) header.append(node('th',v.label));
  header.append(node('th',world.outcome.label),node('th','Edit'));
  for (const th of header.children) th.scope = 'col';
  $('evidence-table').tHead.replaceChildren(header);
  const body = $('evidence-table').tBodies[0]; body.replaceChildren();
  for (const {row,input,outcome} of decisionRows(world)) {
    const tr = node('tr');
    for (const v of world.variables) tr.append(node('td',input[v.id]));
    const label = node('td',outcome); if (known.get(row)?.length > 1) label.append(node('small',' (conflict)'));
    tr.append(label);
    const controls = node('td'); const actions = node('div',undefined,'row-actions');
    actions.append(button('Edit',()=>editRow(row),'quiet',`Edit example ${row+1}`),button('Remove',()=>mutate(()=>session.clear(row)),'quiet',`Remove labels from example ${row+1}`)); controls.append(actions);tr.append(controls);body.append(tr);
  }
  if (known.size === 0) { const tr=node('tr');const td=node('td','No observations yet. Add an outcome to begin.');td.colSpan=world.variables.length+2;tr.append(td);body.append(tr); }
  $('evidence-count').textContent = `${fmt(known.size)} of ${fmt(rows(world).length)} input rows labelled. ${fmt(world.examples.length)} observations stored.`;
  const all = rows(world); $('row-select').replaceChildren();
  for (const {row,input} of all) $('row-select').append(option(`${row+1}. ${describeInput(input)}${known.has(row)?' — labelled':''}`,row));
  if (!all.some(r=>r.row===rowChoice)) rowChoice=all.find(r=>!known.has(r.row))?.row??0;
  $('row-select').value = String(rowChoice);
  $('outcome-select').replaceChildren(...world.outcome.values.map(v=>option(v,v)));updateAddButton();
}
function renderWorld() {
  $('world-title').textContent = worldTitle();
  $('world-description').textContent = session.world.description || 'Explore which rules fit the labelled examples in this finite world.';
  $('undo').disabled=!session.undoable;
  $('sample').value=selectedSample;
  $('literal-limit').value=String(session.world.settings.maxLiterals);
  $('literal-value').textContent=`(${session.world.settings.maxLiterals})`;
  if (!$('editor').hidden && !editorDirty) $('world-json').value=JSON.stringify(session.world,null,2);
  renderEvidence();
}
function revealChoices(questionId) {
  const choices = $('reveal-choices');choices.replaceChildren();
  if (reveal.step === 3) {
    const verdict = reveal.result;
    $('reveal-text').textContent=`Person 1: ${verdict.first}. Person 2: ${verdict.second}. ${verdict.agree?'You agreed.':'You chose different worlds!'} Neither answer has been recorded automatically.`;
    return;
  }
  $('reveal-text').textContent=reveal.step===1?'Person 1: choose your answer without showing Person 2.':'Pass the screen. Person 2: choose independently.';
  for (const value of session.world.outcome.values) choices.append(button(value,()=>{
    if(result?.question?.row!==questionId)return;
    reveal.choose(value,session.world.outcome.values);revealChoices(questionId);
  }));
}
function formatDiff(data) {
  const list=$('diff-rows');list.replaceChildren();
  const ids=data.differingRows?.rows??[];
  const count=data.differingRows?.count??0;
  $('diff-summary').textContent=`${fmt(count)} ${count===1?'row':'rows'} where the two rules disagree${count>ids.length?` (showing ${ids.length})`:''}`;
  for (const id of ids) list.append(node('li',`Row ${id+1}: ${describeInput(rowInput(session.world,id))}`));
}
function renderQuestion(data) {
  const q=data.question;
  $('question-panel').hidden=false;$('worlds-panel').hidden=false;
  $('question-heading').textContent=session.world.outcome.label;
  const facts=$('question-facts');facts.replaceChildren();
  for (const v of session.world.variables) {
    const dl=node('dl',undefined,'fact');dl.append(node('dt',v.label),node('dd',q.input[v.id]));facts.append(dl);
  }
  const split=q.split;
  const total=split.reduce((a,b)=>a+b.count,0);
  $('question-explanation').textContent=q.optimal?`This unanswered row minimises the larger of the two surviving behavior groups (within the declared grammar).`:`The best split found among retained behaviors so far; the search was incomplete, so this is not proved optimal.`;
  $('split-yes').style.flexGrow=String(split[0].count);$('split-no').style.flexGrow=String(split[1].count);
  $('split-counts').replaceChildren(...split.map(({outcome,count})=>node('span',`${outcome}: ${fmt(count)} of ${fmt(total)}`)));
  const buttons=$('answer-buttons');buttons.replaceChildren(...session.world.outcome.values.map(label=>button(label,()=>mutate(()=>session.label(q.row,label),true),undefined,`Record ${label} for the question`)));
  const cards=$('world-cards');cards.replaceChildren();
  for (const [i,w] of data.worlds.entries()) {
    const card=node('article',undefined,'parallel');
    card.append(node('span',`WORLD ${i===0?'A':'B'}`,'tag'),node('h3',w.prediction),node('code',ruleText(w.rule)),node('p',`${w.rule.cost} literal ${w.rule.cost===1?'occurrence':'occurrences'} · fits every labelled row`));cards.append(card);
  }
  formatDiff(data);
}
const statuses = {
  resolved:['One rule-world remains','Every surviving behavior agrees on all the unlabelled rows within the complete declared grammar. This is not proof about rules outside that grammar.'],
  'conflicting-observations':['Two observations collide','The same input has different labelled outcomes. No single deterministic rule can fit both. Edit or remove a conflicting row.'],
  'no-rule-fits':['The grammar cannot explain these examples','The complete search found no fitting rule within this literal limit. Review the conflict set or increase the rule budget. The examples were not silently dropped.'],
  'unresolved-search':['Search stopped before a conclusion','The bounded search was incomplete and found no useful disagreement witness. This does not prove there is no fitting rule or that the answer is unique.'],
  'agreement-unproven':['Agreement is not yet proved','The retained surviving rules agree, but search was truncated. Other undiscovered rules may disagree. Reduce the variable/value count or literal limit and try again.'],
};
function renderTerminal(data) {
  $('terminal-panel').hidden=false;
  const [title,body]=statuses[data.status]??['Analysis unavailable','The engine returned no usable question.'];
  $('terminal-heading').textContent=title;$('terminal-description').textContent=body;
  const list=$('conflicts');list.replaceChildren();
  if(data.conflict?.kind==='conflicting-observations'){
    for(const r of data.conflict.rows??[])list.append(node('li',`Row ${r.row+1}: ${describeInput(r.input)} — ${r.outcomes.join(' and ')}`));
  } else if(data.conflict?.kind==='no-rule-fits') {
    list.append(node('li','A deletion-minimal conflict set (not claimed minimum-cardinality):'));
    for(const index of data.conflict.examples??[]){const e=session.world.examples[index];if(e)list.append(node('li',`Observation ${index+1}: ${describeInput(e.input)} → ${e.outcome}`));}
  }
}
function renderResult(data,focus) {
  resetResults();result=data;
  const complete=data.complete===true;
  const count=fmt(data.survivors?.count??0), behaviors=fmt(data.grammar?.behaviours??0);
  setStatus(`${count} ${complete?'surviving rule-worlds':'retained surviving rule-worlds'} · ${behaviors} ${complete?'distinct behaviors searched':'behaviors retained'} · ${complete?'complete search':'bounded search; conclusions limited'}`);
  $('grammar-description').textContent=`Rules use equality or inequality, AND and OR over at most ${session.world.settings.maxLiterals} literal occurrences, plus ALWAYS and NEVER. ${complete?`All ${behaviors} reachable distinct behaviors were enumerated.`:`Only ${behaviors} behaviors were retained before the ${data.truncation?.reason??'search'} limit${data.truncation?.limit===undefined?'':` (${fmt(data.truncation.limit)})`}. This is an incomplete search.`} ${count} ${complete?'survive':'retained survivors fit'} the labelled examples.`;
  const list=$('survivor-list');list.replaceChildren();
  for(const rule of data.survivors?.listed??[]) list.append(node('li',`${ruleText(rule)} [${rule.cost}]`));
  if(list.children.length===0)list.append(node('li','No listed survivors.'));
  if (data.question && Array.isArray(data.worlds) && data.worlds.length===2) renderQuestion(data);else renderTerminal(data);
  if(focus)($('question-panel').hidden?$('terminal-heading'):$('question-heading')).focus();
}
function beginAnalysis(focus=false) {
  const id=analysisGate.next();
  activeWorker?.terminate();activeWorker=undefined; resetResults();
  setStatus('Exploring the bounded rule worlds…');
  let url;
  try {
    url=URL.createObjectURL(new Blob([__WORKER_SOURCE__],{type:'text/javascript'}));
    const w=new Worker(url);activeWorker=w;
    w.onmessage=({data})=>{
      if(!analysisGate.isCurrent(id)||data.id!==id||activeWorker!==w)return;
      w.terminate();activeWorker=undefined;
      if(data.error){setStatus(`Analysis failed: ${data.error}`);return;}
      renderResult(data.result,focus);
    };
    w.onerror=()=>{if(analysisGate.isCurrent(id)&&activeWorker===w){w.terminate();activeWorker=undefined;setStatus('Analysis could not start in this browser. Use a current browser that supports local workers.');}};
    w.postMessage({id,world:session.world});
  }catch(error){setStatus(`Cannot start offline worker: ${errorMessage(error)}`);}
  finally{if(url)URL.revokeObjectURL(url);}
}
function mutate(fn, focus=false) {
  try {const changed=fn();if(!changed)return;importGate.next();if(editorDirty)$('edit-error').textContent='The world changed while this draft was open. Your unsubmitted JSON is kept; Apply will replace the current world.';renderWorld();beginAnalysis(focus);}
  catch(error){setStatus(`Could not change world: ${errorMessage(error)}`);}
}
function download(filename,text,mime) {
  const href=URL.createObjectURL(new Blob([text],{type:mime}));const a=node('a');a.href=href;a.download=filename;a.hidden=true;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(href),1000);
}
$('sample').replaceChildren(...SAMPLES.map(s=>option(`${s.icon} ${s.world.title}`,s.id)),option('Custom world','custom'));
$('sample').addEventListener('change',()=>{
  const id=$('sample').value;const sample=SAMPLES.find(s=>s.id===id);
  if(!sample){$('sample').value=selectedSample;openEditor();return;}
  selectedSample=id;rowChoice=0;mutate(()=>session.replace(sample.world));renderWorld();
});
$('undo').addEventListener('click',()=>mutate(()=>{selectedSample='custom';return session.undo();},true));
$('row-select').addEventListener('change',()=>{rowChoice=Number($('row-select').value);updateAddButton();});
$('add-form').addEventListener('submit',event=>{event.preventDefault();const row=Number($('row-select').value),label=$('outcome-select').value;mutate(()=>session.label(row,label,getKnown().has(row)),true);});
$('literal-limit').addEventListener('change',()=>mutate(()=>session.replace({...session.world,settings:{maxLiterals:Number($('literal-limit').value)}}),true));
$('reveal-toggle').addEventListener('click',()=>{
  if(!result?.question)return;
  const opening=$('reveal-box').hidden;$('reveal-box').hidden=!opening;$('reveal-toggle').setAttribute('aria-expanded',String(opening));
  if(opening)revealChoices(result.question.row);
});
$('reveal-reset').addEventListener('click',()=>{reveal.reset();if(result?.question)revealChoices(result.question.row);});
function openEditor() {
  $('editor').hidden=false;$('edit-toggle').setAttribute('aria-expanded','true');
  if(!editorDirty)$('world-json').value=JSON.stringify(session.world,null,2);
  $('world-json').focus();
}
$('edit-toggle').addEventListener('click',()=>{
  if($('editor').hidden)openEditor();else{$('editor').hidden=true;$('edit-toggle').setAttribute('aria-expanded','false');}
});
$('world-json').addEventListener('input',()=>{editorDirty=true;importGate.next();$('edit-error').textContent='';});
$('apply-world').addEventListener('click',()=>{
  importGate.next();
  try{const w=parseWorldText($('world-json').value);selectedSample='custom';editorDirty=false;rowChoice=0;$('edit-error').textContent='Valid world applied.';mutate(()=>session.replace(w));renderWorld();}
  catch(error){$('edit-error').textContent=errorMessage(error);}
});
$('world-file').addEventListener('change',async()=>{
  const id=importGate.next(),file=$('world-file').files?.[0];if(!file)return;
  $('world-file').value='';
  try {
    if(file.size>MAX_IMPORT_BYTES)throw new Error('World JSON must be at most 256 KiB.');
    const bytes=await file.arrayBuffer();
    if(!importGate.isCurrent(id))return;
    let text;
    try{text=new TextDecoder('utf-8',{fatal:true}).decode(bytes);}catch{throw new Error('World file is not valid UTF-8.');}
    parseWorldText(text);editorDirty=true;$('world-json').value=text;$('edit-error').textContent='File loaded. Review it, then Apply world.';
  } catch(error){if(importGate.isCurrent(id))$('edit-error').textContent=errorMessage(error);}
});
$('export-json').addEventListener('click',()=>download('unasked-world.json',JSON.stringify(session.world,null,2)+'\n','application/json'));
$('export-csv').addEventListener('click',()=>download('unasked-decisions.csv',toCSV(session.world),'text/csv;charset=utf-8'));
$('export-md').addEventListener('click',()=>download('unasked-decisions.md',toMarkdown(session.world),'text/markdown;charset=utf-8'));
renderWorld();beginAnalysis();
