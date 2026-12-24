import {test,expect} from '@playwright/test';
import {readFileSync} from 'node:fs';
import {login} from './auth-helper';
import {processAnalysis} from '../scripts/codex-analysis.mjs';
import {processJob} from '../scripts/codex-relay.mjs';

test('batch polling sleeps in a hidden tab and refreshes once on return', async ({page}) => {
  await login(page);
  await page.clock.install();
  const endpoint = '/api/admin/contribution-batches?';
  let requests = 0;
  page.on('request', request => { if (request.url().includes(endpoint)) requests++; });
  const first = page.waitForResponse(response => response.url().includes(endpoint));
  await page.getByRole('button',{name:'Contributions',exact:true}).click();
  await (await first).finished();
  const visibility = (state: DocumentVisibilityState) => page.evaluate(value => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, value });
    document.dispatchEvent(new Event('visibilitychange'));
  }, state);
  await visibility('hidden');
  const baseline = requests;
  await page.clock.runFor(95000);
  expect(requests).toBe(baseline);
  await visibility('visible');
  await expect.poll(() => requests).toBe(baseline + 1);
});

test('bulk button persists its queue, model selection, AI decisions and images across refresh',async({page})=>{
  test.setTimeout(90000);
  const secrets=Object.fromEntries(readFileSync('.dev.vars','utf8').trim().split(/\r?\n/).map(line=>line.split('=')));
  const admin={Authorization:`Bearer ${secrets.ADMIN_TOKEN}`};
  const api=async(path:string,body:Buffer|Parameters<typeof JSON.stringify>[0])=>{
    const response=await page.request.fetch(path,{method:path.endsWith('/claim')||Buffer.isBuffer(body)?'POST':'PATCH',headers:{Authorization:`Bearer ${secrets.AUTOMATION_TOKEN}`,'Content-Type':Buffer.isBuffer(body)?'image/png':'application/json'},data:body});expect(response.ok()).toBe(true);return response.json();
  };
  const previous=await(await page.request.get('/api/admin/contribution-batches',{headers:admin})).json();
  if(previous.batch?.status==='running')await page.request.patch(`/api/admin/contribution-batches/${previous.batch.id}`,{headers:admin,data:{action:'cancel'}});
  // Local fixture provider announces its supported model; no production settings change.
  const claim=()=>api('/api/admin/contribution-batches/claim',{models:[{id:'gpt-6-luna',label:'GPT-6-Luna'}]});
  await claim();
  await login(page);
  const current=await(await page.request.get('/api/admin/settings')).json();
  const updated=await page.request.put('/api/admin/settings',{headers:{Origin:new URL(page.url()).origin},
    data:{revision:current.revision,settings:{...current.settings,analysisRunner:'pc',imageRunner:'pc',analysisProvider:'codex',analysisModel:'gpt-6-luna'}}});
  expect(updated.ok()).toBe(true);
  const stamp=Date.now(),first=`Tempeh lot ${stamp}`,second=`Tempeh alias ${stamp}`,spam=`Annonce publicitaire ${stamp}`;
  for(const name of [first,second,spam])expect((await page.request.post('/api/contributions',{data:{name,language:'fr',consent:true}})).status()).toBe(202);
  await page.getByRole('button',{name:'Contributions',exact:true}).click();await page.getByRole('button',{name:'Actualiser',exact:true}).click();
  const bulk=page.getByRole('button',{name:/Tout traiter avec l’IA/});await expect(bulk).toBeEnabled();await bulk.click();await expect(page.getByText('Traitement en cours',{exact:true})).toBeVisible();
  await page.reload();await page.getByRole('button',{name:'Contributions',exact:true}).click();await expect(page.getByText('Traitement en cours',{exact:true})).toBeVisible();
  await expect(page.getByRole('button',{name:/Tout traiter avec l’IA/})).toBeDisabled();
  let entryId='';
  for(let count=0;count<150;count++) {
    const {job}=await claim();if(!job)break;expect(job.model).toBe('gpt-6-luna');
    await processAnalysis({job,api,workspace:'unused',analyse:async()=>job.name===spam?{action:'reject',entryId:null,kind:'food',confidence:0.99,reason:'Publicité sans rapport avec la cuisine.',names:{fr:'',en:'',de:''}}:job.name===first?{action:'create',entryId:null,kind:'food',confidence:0.99,reason:'Nouvel ingrédient de test.',names:{fr:first,en:`Tempeh batch ${stamp}`,de:`Tempeh Charge ${stamp}`}}:job.name===second?{action:'link',entryId,kind:'food',confidence:0.99,reason:'Même ingrédient, autre nom.',names:{fr:'',en:'',de:''}}:{action:'review',entryId:null,kind:'food',confidence:0.1,reason:'Ancienne fixture conservée pour examen manuel.',names:{fr:'',en:'',de:''}}});
    if(job.name===first){const records=await(await page.request.get('/api/admin/entries',{headers:admin})).json();entryId=records.entries.find((row:{entry:{id:string;translations:{fr?:{label:string}}}})=>row.entry.translations.fr?.label===first).entry.id;}
  }
  expect(entryId).not.toBe('');
  const {job}=await api('/api/admin/generations/claim',{});expect(job.entry_id).toBe(entryId);
  await processJob({job,api,workspace:'unused',generate:async()=>readFileSync('../assets/catalogue/flour.png')});
  await claim();await claim();
  await expect(page.getByText('Traitement terminé',{exact:true})).toBeVisible({timeout:12000});
  await page.locator('.batch-results summary').click();await expect(page.locator('.batch-results')).toContainText('Fiche créée');await expect(page.locator('.batch-results')).toContainText('Ajoutée en alias');
  await expect(page.locator('.batch-results')).toContainText('Rejetée par l’IA');
  await expect(page.locator('.batch-summary')).toContainText('2 demandes publiées');
  await expect(page.locator('.batch-summary')).toContainText('1 rejetée');
  const catalogue=await(await page.request.get('/api/catalogue')).json();
  expect(catalogue.entries.find((row:{id:string})=>row.id===entryId).translations.fr.aliases).toContain(second);
  const saved=await(await page.request.get('/api/admin/entries',{headers:admin})).json();const record=saved.entries.find((row:{entry:{id:string}})=>row.entry.id===entryId);expect(record.entry.status).toBe('ready');expect(record.entry.image).toBeTruthy();expect(record.entry.translations.fr.aliases).toContain(second);
  await page.screenshot({path:'../.local-data/cms-batch-desktop.png',fullPage:true});await page.setViewportSize({width:390,height:844});expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);await page.screenshot({path:'../.local-data/cms-batch-mobile.png',fullPage:true});
});
