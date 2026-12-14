import { test, expect } from '@playwright/test';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { readFile } from 'node:fs/promises';
import { SAMPLES } from '../examples/worlds.js';
import { analyze, answer, validateWorld } from '../src/engine/index.js';
const source=pathToFileURL(resolve('dist/unasked.html')).href;
const expectedStatus=(d)=>`${d.survivors.count.toLocaleString('en-US')} ${d.complete?'surviving':'retained surviving'} rule-worlds`;
async function prepare({page,context}) {
 const requests=[],errors=[];page.on('request',request=>requests.push(request.url()));page.on('pageerror',error=>errors.push(error.message));
 await context.setOffline(true);await page.goto(source);
 await expect(page.getByRole('heading',{name:'The Moon Garden'})).toBeVisible();
 await expect(page.locator('#question-panel')).toBeVisible();
 return {finish(){expect(requests.filter(url=>!url.startsWith('file:')&&!url.startsWith('blob:')&&!url.startsWith('data:'))).toEqual([]);expect(errors).toEqual([]);}};
}
async function exported(page,id) {
 const waiting=page.waitForEvent('download');await page.locator(id).click();const download=await waiting;return readFile(await download.path(),'utf8');
}

test('offline playable mystery, key answer strictly shrinks candidates and undo restores',async({page,context})=>{
 const check=await prepare({page,context});
 const w=validateWorld(SAMPLES[0].world),initial=analyze(w);await expect(page.locator('#status')).toContainText(expectedStatus(initial));
 expect(initial.question.optimal).toBe(true);
 await expect(page.locator('#world-cards article')).toHaveCount(2);
 for(const prediction of w.outcome.values)await expect(page.locator('#world-cards').getByRole('heading',{name:prediction,exact:true})).toBeVisible();
 const first=page.getByRole('button',{name:`Record ${w.outcome.values[0]} for the question`});await first.focus();await page.keyboard.press('Enter');
 const next=analyze(answer(w,initial.question.row,w.outcome.values[0]));expect(next.survivors.count).toBeLessThan(initial.survivors.count);
 await expect(page.locator('#status')).toContainText(expectedStatus(next));await expect(page.locator('#evidence-count')).toContainText('5 observations stored');
 await page.getByRole('button',{name:'Undo'}).click();await expect(page.locator('#status')).toContainText(expectedStatus(initial));await expect(page.locator('#evidence-count')).toContainText('4 observations stored');
 check.finish();
});

test('two-person reveal stays independent; local exports and validated edits',async({page,context})=>{
 const check=await prepare({page,context});
 await page.getByRole('button',{name:'Play the two-person reveal'}).click();
 await page.locator('#reveal-choices').getByRole('button',{name:'Blooms'}).click();
 await expect(page.locator('#reveal-text')).toContainText('Person 2: choose independently');await expect(page.locator('#reveal-text')).not.toContainText('Blooms');
 await page.locator('#reveal-choices').getByRole('button',{name:'Sleeps'}).click();
 await expect(page.locator('#reveal-text')).toContainText('You chose different worlds');await expect(page.locator('#evidence-count')).toContainText('4 observations stored');
 const world=JSON.parse(await exported(page,'#export-json'));expect(world.title).toBe('The Moon Garden');expect(world.examples).toHaveLength(4);
 expect(await exported(page,'#export-csv')).toContain('Moon,Soil,Seed,What happens?');expect(await exported(page,'#export-md')).toContain('| Moon | Soil | Seed | What happens? |');
 await page.getByRole('button',{name:'Edit / import world'}).click();await page.getByLabel('World JSON').fill('{broken');await page.getByRole('button',{name:'Apply world'}).click();await expect(page.getByRole('alert')).toContainText('not valid JSON');await expect(page.getByRole('heading',{name:'The Moon Garden'})).toBeVisible();
 const edited={...world,title:'<img src="https://example.invalid/x">'};await page.getByLabel('World JSON').fill(JSON.stringify(edited));await page.getByRole('button',{name:'Apply world'}).click();await expect(page.locator('#world-title')).toHaveText(edited.title);expect(await page.locator('#world-title img').count()).toBe(0);
 await page.locator('#world-file').setInputFiles({name:'bad.json',mimeType:'application/json',buffer:Buffer.from([0xff,0xfe])});await expect(page.getByRole('alert')).toContainText('World file is not valid UTF-8.');
 await page.locator('#world-file').setInputFiles({name:'huge.json',mimeType:'application/json',buffer:Buffer.alloc(262145,65)});await expect(page.getByRole('alert')).toContainText('256 KiB');
 check.finish();
});

test('latest world wins, mobile layout fits and explicit contradictory input is surfaced',async({page,context})=>{
 await page.setViewportSize({width:390,height:844});const check=await prepare({page,context});
 await page.locator('#sample').selectOption('workshop');await page.locator('#sample').selectOption('museum');
 const outcome=analyze(SAMPLES[1].world);await expect(page.locator('#world-title')).toHaveText('The Midnight Museum');await expect(page.locator('#status')).toContainText(expectedStatus(outcome));
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);
 await page.getByRole('button',{name:'Edit / import world'}).click();const w=structuredClone(SAMPLES[1].world);w.examples.push({...w.examples[0],outcome:w.outcome.values[1]});
 await page.getByLabel('World JSON').fill(JSON.stringify(w));await page.getByRole('button',{name:'Apply world'}).click();await expect(page.getByRole('heading',{name:'Two observations collide'})).toBeVisible();await expect(page.locator('#question-panel')).toBeHidden();await expect(page.locator('#conflicts')).toContainText('Opens and Stays shut');
 check.finish();
});
