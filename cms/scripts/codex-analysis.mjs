import { spawn } from 'node:child_process';
import { mkdir, readFile, writeFile, unlink } from 'node:fs/promises';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { codexEnvironment, requireChatGptLogin } from './codex-image.mjs';
import { analysisPrompt, analysisSchema } from './analysis-prompt.mjs';

export async function codexModels(codexHome) {
  try {
    const data=JSON.parse(await readFile(join(codexHome,'models_cache.json'),'utf8'));
    return data.models.filter(model=>model.visibility==='list'&&/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,99}$/.test(model.slug)).slice(0,50).map(model=>({id:model.slug,label:String(model.display_name??model.slug).slice(0,120)}));
  }catch{return [];}
}
export async function analyseWithCodex({job,cliPath,workspace,codexHome,signal}) {
  await requireChatGptLogin(cliPath);
  if(job.model&&!(await codexModels(codexHome)).some(model=>model.id===job.model))throw new Error('model_unavailable');
  await mkdir(workspace,{recursive:true});
  const schemaPath=join(workspace,'decision-schema.json'),outputPath=join(workspace,'decision.json');
  await writeFile(schemaPath,JSON.stringify(analysisSchema));
  await unlink(outputPath).catch(error=>{if(error.code!=='ENOENT')throw error;});
  const args=[cliPath,'exec','--ignore-user-config','--ephemeral','--sandbox','read-only','--skip-git-repo-check','--json','-C',workspace,'--output-schema',schemaPath,'--output-last-message',outputPath];
  if(job.model)args.push('--model',job.model);
  for(const name of ['shell_tool','apps','plugins','browser_use','computer_use','multi_agent','memories','hooks','view_image','image_generation','web_search_request'])args.push('-c',`features.${name}=false`);
  args.push('-c','web_search="disabled"','-c','project_doc_max_bytes=0','-c',`model_reasoning_effort="${job.effort}"`,'-');
  const child=spawn(process.execPath,args,{windowsHide:true,env:codexEnvironment(),stdio:['pipe','pipe','pipe']});
  let failed=false;
  const abort=()=>{if(child.exitCode!==null)return;if(process.platform==='win32'&&child.pid)spawn(join(process.env.SystemRoot,'System32','taskkill.exe'),['/PID',String(child.pid),'/T','/F'],{windowsHide:true,stdio:'ignore'});else child.kill();};
  signal?.addEventListener('abort',abort,{once:true});if(signal?.aborted)abort();
  const lines=createInterface({input:child.stdout});
  lines.on('line',line=>{try{const event=JSON.parse(line);if(event.type==='turn.failed'||event.type==='error')failed=true;}catch{/* Diagnostics are not decisions. */}});
  child.stderr.resume();child.stdin.on('error',()=>{});
  child.stdin.end(analysisPrompt(job));
  try {
    const code=await new Promise((resolve,reject)=>{child.once('error',reject);child.once('close',resolve);});
    if(code!==0||failed||signal?.aborted)throw new Error(signal?.aborted?'timeout':'analysis_failed');
    const output=await readFile(outputPath,'utf8');if(output.length>16000)throw new Error('analysis_failed');
    return JSON.parse(output);
  }finally{signal?.removeEventListener('abort',abort);lines.close();}
}

export async function processAnalysis({job,api,analyse,workspace}) {
  const controller=new AbortController(),path=`/api/admin/contribution-batches/${job.batch_id}/${job.contribution_id}`;
  const timeout=setTimeout(()=>controller.abort(),5*60*1000);
  let heartbeatBusy=false;
  const heartbeat=setInterval(async()=>{if(heartbeatBusy)return;heartbeatBusy=true;try{await api(path,{action:'heartbeat',leaseToken:job.lease_token});}catch{controller.abort();}finally{heartbeatBusy=false;}},30000);
  try {
    const decision=await analyse({job,workspace,signal:controller.signal});
    if(controller.signal.aborted)throw new Error('timeout');
    await api(path,{action:'complete',leaseToken:job.lease_token,decision});
    return {status:'analysed'};
  }catch(error){
    const errorCode=['model_unavailable','timeout'].includes(error.message)?error.message:'analysis_failed';
    await api(path,{action:'fail',leaseToken:job.lease_token,errorCode}).catch(()=>{});
    return {status:'failed',errorCode};
  }finally{clearInterval(heartbeat);clearTimeout(timeout);controller.abort();}
}
