import { readFile, mkdir, open, unlink, writeFile } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { generateWithCodex } from './codex-image.mjs';
import { analyseWithCodex, codexModels, processAnalysis } from './codex-analysis.mjs';
import { analyseWithClaude, claudeModels } from './claude-analysis.mjs';
import { analyseWithGrok, grokModels } from './grok-analysis.mjs';
import { generateWithGemini, generateWithOpenAI } from './api-image.mjs';
import { generateWithGrok } from './grok-image.mjs';
import { analyseWithApi } from './analysis-api.mjs';
import { z } from 'zod';

// The Access service token pair lets the relay through Cloudflare Access when the CMS is self-hosted behind it.
const configSchema=z.object({origin:z.string().url(),automationToken:z.string().min(32),cliPath:z.string().min(1),codexHome:z.string().min(1),claudePath:z.string().min(1).optional(),grokPath:z.string().min(1).optional(),role:z.enum(['server','pc']).default('pc'),accessClientId:z.string().min(1).optional(),accessClientSecret:z.string().min(1).optional()}).strict()
  .refine(config=>!config.accessClientId===!config.accessClientSecret,'Access client id and secret go together');
/** The engine named by the CMS; an older CMS sends none, so it comes from the model prefix. */
const engineOf=job=>job.provider??(String(job.model??'').startsWith('claude-')?'claude':String(job.model??'').startsWith('grok-')?'grok':'codex');
/** The image engines this relay can run; the CMS gives Grok jobs only to relays that list it. */
export function imageEnginesOf(config){
  return ['codex',...(config.grokPath?['grok']:[]),'openai','gemini'];
}
export function imageGeneratorFor(job,config,deps={}){
  const run={generateWithCodex,generateWithGrok,generateWithOpenAI,generateWithGemini,...deps};
  return args=>{
    if(job.provider==='openai')return run.generateWithOpenAI(args);
    if(job.provider==='gemini')return run.generateWithGemini(args);
    if(job.provider==='grok')return config.grokPath?run.generateWithGrok({...args,grokPath:config.grokPath}):Promise.reject(new Error('provider_failed'));
    return run.generateWithCodex({...args,cliPath:config.cliPath,codexHome:config.codexHome});
  };
}
/** Builds the analysis function for a job: CLI engines run locally, API engines use the key sent with the job. */
export function analyserFor(job,config,deps={}){
  const run={analyseWithApi,analyseWithClaude,analyseWithCodex,analyseWithGrok,...deps};
  const provider=engineOf(job);
  return args=>{
    if(provider==='claude'){
      if(!config.claudePath)return Promise.reject(new Error('model_unavailable'));
      return run.analyseWithClaude({...args,claudePath:config.claudePath});
    }
    if(provider==='grok'){
      if(!config.grokPath)return Promise.reject(new Error('model_unavailable'));
      return run.analyseWithGrok({...args,grokPath:config.grokPath});
    }
    if(provider==='codex')return run.analyseWithCodex({...args,cliPath:config.cliPath,codexHome:config.codexHome});
    if(['openai','anthropic','gemini'].includes(provider)&&job.apiKey)return run.analyseWithApi({provider,model:job.model,apiKey:job.apiKey,job:args.job,signal:args.signal});
    return Promise.reject(new Error('analysis_failed'));
  };
}
export function cmsHeaders(config,image){
  const headers={Authorization:`Bearer ${config.automationToken}`,'Content-Type':image?'image/png':'application/json'};
  if(config.accessClientId)Object.assign(headers,{'CF-Access-Client-Id':config.accessClientId,'CF-Access-Client-Secret':config.accessClientSecret});
  return headers;
}
const jobSchema=z.object({id:z.string().uuid(),entry_id:z.string(),entry_revision:z.number().int().positive(),prompt:z.string().max(4000),lease_token:z.string().uuid(),
  provider:z.enum(['codex','grok','openai','gemini']).default('codex'),model:z.string().regex(/^[a-zA-Z0-9._-]*$/).default(''),apiKey:z.string().min(20).max(400).optional()});
/** Provenance shown in the CMS for an AI image. */
export function imageSource(job){
  if(job.provider==='openai')return ['OpenAI API',job.model].filter(Boolean).join(' · ');
  if(job.provider==='gemini')return ['Gemini API',job.model,'fond détouré'].filter(Boolean).join(' · ');
  if(job.provider==='grok')return 'Grok Build · Imagine · fond détouré';
  return 'Codex · génération intégrée automatique';
}
const analysisJobSchema=z.object({provider:z.enum(['codex','claude','grok','openai','anthropic','gemini']).optional(),apiKey:z.string().min(20).max(400).optional(),batch_id:z.string().uuid(),contribution_id:z.number().int().positive(),lease_token:z.string().uuid(),model:z.string().regex(/^[a-zA-Z0-9._-]*$/),effort:z.enum(['low','medium','high']),kind:z.enum(['food','tool']).default('food'),name:z.string().max(120),language:z.string().max(20),catalogue:z.array(z.object({id:z.string(),kind:z.enum(['food','tool']),translations:z.record(z.string(),z.object({label:z.string(),aliases:z.array(z.string())}))})).max(2000)});

export async function processJob({job,api,generate,workspace}) {
  const controller=new AbortController();
  const timeout=setTimeout(()=>controller.abort(),15*60*1000);
  let heartbeatBusy=false;
  const heartbeat=setInterval(async()=>{
    if(heartbeatBusy)return;heartbeatBusy=true;
    try {await api(`/api/admin/generations/${job.id}`,{action:'heartbeat',leaseToken:job.lease_token});}
    catch {controller.abort();}finally {heartbeatBusy=false;}
  },30000);
  let errorCode=job.provider&&job.provider!=='codex'?'provider_failed':'codex_failed';
  try {
    const png=await generate({job,workspace,signal:controller.signal});
    if(controller.signal.aborted)throw new Error('timeout');
    errorCode='upload_failed';
    const media=await api('/api/admin/images',png);
    await api(`/api/admin/generations/${job.id}`,{action:'complete',leaseToken:job.lease_token,image:{hash:media.hash,provenance:'ai',source:imageSource(job),license:'Image générée par IA, utilisation soumise aux conditions du fournisseur'}});
    return {status:'completed'};
  }catch(error){
    if(['invalid_image','timeout','provider_failed'].includes(error.message))errorCode=error.message;
    await api(`/api/admin/generations/${job.id}`,{action:'fail',leaseToken:job.lease_token,errorCode}).catch(()=>{});
    return {status:'failed',errorCode};
  }finally {clearInterval(heartbeat);clearTimeout(timeout);controller.abort();}
}

export async function runRelay(configPath,{once=false,check=false}={}) {
  const config=configSchema.parse(JSON.parse(await readFile(configPath,'utf8')));
  const url=new URL(config.origin);
  if(url.pathname!=='/'||url.search||url.hash||url.username||url.password||!(url.protocol==='https:'||(url.protocol==='http:'&&['localhost','127.0.0.1'].includes(url.hostname))))throw new Error('Invalid CMS origin');
  if (check) {
    const response = await fetch(url.origin + '/api/admin/session', {
      headers: cmsHeaders(config, false), redirect: 'manual', signal: AbortSignal.timeout(15000),
    });
    if (!response.ok || (await response.json()).role !== 'automation') throw new Error('Relay access denied');
    return;
  }
  const workspace=join(dirname(configPath),'jobs');await mkdir(workspace,{recursive:true});
  const lockPath=join(dirname(configPath),'relay.lock');
  try {const lock=await open(lockPath,'wx');await lock.writeFile(String(process.pid));await lock.close();}
  catch(error){
    if(error.code!=='EEXIST')throw error;
    const pid=Number(await readFile(lockPath,'utf8'));
    if(!Number.isInteger(pid)||pid<1)throw new Error('Invalid relay lock');
    try {process.kill(pid,0);throw new Error('Relay already running');}catch(check){if(check.code!=='ESRCH')throw check;}
    await unlink(lockPath);return runRelay(configPath,{once});
  }
  const log=event=>console.log(JSON.stringify({at:new Date().toISOString(),...event}));
  const stop=new AbortController();
  // Finish a leased job before letting the Windows installer replace the relay.
  const stopRequested = async () => (await readFile(join(dirname(configPath), 'stop-after-job'), 'utf8').catch(() => '')) === String(process.pid);
  const shutdown=()=>stop.abort();process.once('SIGTERM',shutdown);process.once('SIGINT',shutdown);
  const api=async(path,body)=>{
    const image=Buffer.isBuffer(body);
    const response=await fetch(url.origin+path,{method:path.endsWith('/claim')||image?'POST':'PATCH',headers:cmsHeaders(config,image),body:image?body:JSON.stringify(body),redirect:'error',signal:AbortSignal.timeout(20000)});
    if(!response.ok)throw new Error(`cms_${response.status}`);
    return response.json();
  };
  try {
    do {
      try {
        const analysis=z.object({job:analysisJobSchema.nullable()}).parse(await api('/api/admin/contribution-batches/claim',{models:[...await codexModels(config.codexHome),...await claudeModels(config.claudePath),...await grokModels(config.grokPath)],role:config.role,protocol:2}));
        if(analysis.job){
          const job=analysis.job;
          log({batchId:job.batch_id,contributionId:job.contribution_id,status:'analysing'});
          const result=await processAnalysis({job,api,workspace:join(workspace,job.batch_id,String(job.contribution_id)),analyse:analyserFor(job,config)});
          log({batchId:job.batch_id,contributionId:job.contribution_id,...result});
        }
        if (await stopRequested()) break;
        const {job}=z.object({job:jobSchema.nullable()}).parse(await api('/api/admin/generations/claim',{role:config.role,protocol:2,imageEngines:imageEnginesOf(config)}));
        if(job){
          log({jobId:job.id,status:'generating'});
          const result=await processJob({job,api,workspace:join(workspace,job.id),generate:imageGeneratorFor(job,config)});
          log({jobId:job.id,...result});
          await writeFile(join(workspace,job.id,'receipt.json'),JSON.stringify({jobId:job.id,...result})).catch(()=>{});
        }
      }catch(error){
        // Only the HTTP status or error class: never a header, token or response body.
        log({status:'unavailable',reason:/^cms_\d{3}$/.test(error?.message)?error.message:error?.name??'Error'});
      }
      if(!once)await delay(15000,undefined,{signal:stop.signal}).catch(()=>{});
    }while(!once&&!stop.signal.aborted && !await stopRequested());
  }finally{await unlink(lockPath).catch(()=>{});process.removeListener('SIGTERM',shutdown);process.removeListener('SIGINT',shutdown);}
}
if(process.argv[1]===fileURLToPath(import.meta.url)){
  const configPath=process.argv[2];
  if(!configPath)throw new Error('Usage: node codex-relay.mjs <private-config.json> [--once]');
  try {
    await runRelay(configPath, { once: process.argv.includes('--once'), check: process.argv.includes('--check') });
  } catch (error) {
    console.error(error.message === 'Relay already running' ? error.message : 'Relay startup or connection failed');
    process.exitCode = 1;
  }
}
