import { spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import { analysisPrompt, analysisSchema } from './analysis-prompt.mjs';

// Claude only classifies contributions; it has no image generation, so pictures still need Codex.
const MODELS=[
  {id:'claude-sonnet-5-5',label:'Claude Sonnet 5.5'},
  {id:'claude-opus-5-5',label:'Claude Opus 5.5'},
  {id:'claude-haiku-5-5',label:'Claude Haiku 5.5'},
];

export async function claudeModels(claudePath) {
  return claudePath?MODELS:[];
}

/** The CLI signs in with the local Claude subscription; API keys and CMS tokens never reach it. */
export function claudeEnvironment(env=process.env) {
  const keep=['PATH','PATHEXT','SystemRoot','WINDIR','COMSPEC','TEMP','TMP','USERPROFILE','HOME','APPDATA','LOCALAPPDATA','CLAUDE_CONFIG_DIR'];
  return Object.fromEntries(Object.entries(env).filter(([key])=>keep.some(name=>name.toLowerCase()===key.toLowerCase())));
}

export function claudeAnalysisArgs(job) {
  // An empty tool list keeps the run to a single structured answer: no shell, files, web or agents.
  const args=['-p','--output-format','json','--json-schema',JSON.stringify(analysisSchema),'--tools','',
    '--strict-mcp-config','--no-session-persistence','--setting-sources','project','--effort',job.effort];
  if(job.model)args.push('--model',job.model);
  return args;
}

export async function analyseWithClaude({job,claudePath,workspace,signal,spawnImpl=spawn}) {
  await mkdir(workspace,{recursive:true});
  const child=spawnImpl(claudePath,claudeAnalysisArgs(job),{cwd:workspace,windowsHide:true,env:claudeEnvironment(),stdio:['pipe','pipe','pipe']});
  const abort=()=>{if(child.exitCode===null)child.kill?.();};
  signal?.addEventListener('abort',abort,{once:true});if(signal?.aborted)abort();
  let output='';
  child.stdout.on('data',chunk=>{if(output.length<64000)output+=chunk;});
  child.stderr.resume();child.stdin.on('error',()=>{});
  child.stdin.end(analysisPrompt(job));
  try {
    const code=await new Promise((resolve,reject)=>{child.once('error',reject);child.once('close',resolve);});
    if(signal?.aborted)throw new Error('timeout');
    if(code!==0)throw new Error('analysis_failed');
    const result=JSON.parse(output);
    if(result.is_error||!result.structured_output)throw new Error('analysis_failed');
    return result.structured_output;
  }catch(error){
    throw new Error(error.message==='timeout'?'timeout':'analysis_failed');
  }finally{signal?.removeEventListener('abort',abort);}
}
