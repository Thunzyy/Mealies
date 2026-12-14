import { execFile, spawn } from 'node:child_process';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { analysisPrompt, analysisSchema } from './analysis-prompt.mjs';

// Grok Build classifies contributions with the local Grok subscription. Images still need Codex or an API.
const SYSTEM='You classify one ingredient or utensil name for a recipe illustration catalogue. Answer only with the JSON the schema asks for.';

/** Model ids from `grok models` (« * grok-4.7 (default) »), so the CMS offers what this PC can run. */
export function parseGrokModels(output) {
  const ids=[...String(output).matchAll(/^\s*\*?\s*(grok-[a-z0-9._-]+)/gim)].map(match=>match[1]);
  return [...new Set(ids)].map(id=>({id,label:`Grok Build · ${id}`}));
}

export async function grokModels(grokPath,run=promisify(execFile)) {
  if(!grokPath)return [];
  try {return parseGrokModels((await run(grokPath,['models'],{windowsHide:true,timeout:30000,env:grokEnvironment()})).stdout);}
  catch {return [];}
}

/** The CLI signs in with the local Grok account; API keys and CMS tokens never reach it. */
export function grokEnvironment(env=process.env) {
  const keep=['PATH','PATHEXT','SystemRoot','WINDIR','COMSPEC','TEMP','TMP','USERPROFILE','HOME','APPDATA','LOCALAPPDATA','GROK_HOME'];
  return Object.fromEntries(Object.entries(env).filter(([key])=>keep.some(name=>name.toLowerCase()===key.toLowerCase())));
}

export function grokAnalysisArgs(job,promptFile) {
  // No tools, memory, subagents or web: a single structured answer.
  const args=['--prompt-file',promptFile,'--output-format','json','--json-schema',JSON.stringify(analysisSchema),'--system-prompt-override',SYSTEM,
    '--tools','','--disable-web-search','--no-memory','--no-subagents','--no-plan','--max-turns','1','--reasoning-effort',job.effort];
  if(job.model)args.push('--model',job.model);
  return args;
}

export async function analyseWithGrok({job,grokPath,workspace,signal,spawnImpl=spawn}) {
  await mkdir(workspace,{recursive:true});
  // Headless Grok takes its prompt from a file; one per job so parallel relays never mix them.
  const promptFile=join(workspace,`grok-prompt-${job.contribution_id}.txt`);
  await writeFile(promptFile,analysisPrompt(job),'utf8');
  const child=spawnImpl(grokPath,grokAnalysisArgs(job,promptFile),{cwd:workspace,windowsHide:true,env:grokEnvironment(),stdio:['ignore','pipe','pipe']});
  const abort=()=>{if(child.exitCode===null)child.kill?.();};
  signal?.addEventListener('abort',abort,{once:true});if(signal?.aborted)abort();
  let output='';
  child.stdout.on('data',chunk=>{if(output.length<64000)output+=chunk;});
  child.stderr.resume();
  try {
    const code=await new Promise((resolve,reject)=>{child.once('error',reject);child.once('close',resolve);});
    if(signal?.aborted)throw new Error('timeout');
    if(code!==0)throw new Error('analysis_failed');
    const result=JSON.parse(output);
    if(result.is_error||!result.structured_output)throw new Error('analysis_failed');
    return result.structured_output;
  }catch(error){
    throw new Error(error.message==='timeout'?'timeout':'analysis_failed');
  }finally{signal?.removeEventListener('abort',abort);await rm(promptFile,{force:true});}
}
