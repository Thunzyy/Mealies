import { spawn } from 'node:child_process';
import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { PNG } from 'pngjs';
import { prepareGeneratedPng } from './codex-image.mjs';
import { CHROMA, decode, removeFlatBackground } from './api-image.mjs';
import { grokEnvironment } from './grok-analysis.mjs';

// Grok Build draws with its Imagine tool on the local Grok account. It has no transparency, so it paints the chroma green the relay removes.
const SYSTEM='You make exactly one catalogue illustration. Call image_gen once with the user prompt as written, aspect_ratio "1:1" and filename "image.png", then stop. Never call any other tool.';
const PROMPT_FILE='grok-image-prompt.txt';

export function grokImageArgs(promptFile) {
  return ['--prompt-file',promptFile,'--output-format','json','--system-prompt-override',SYSTEM,
    '--tools','image_gen','--disable-web-search','--no-memory','--no-subagents','--no-plan','--max-turns','3'];
}

/** The image type from its first bytes: Grok picks its own file name and extension. */
function imageType(bytes) {
  if(bytes.subarray(0,8).toString('hex')==='89504e470d0a1a0a')return 'image/png';
  if(bytes.subarray(0,3).toString('hex')==='ffd8ff')return 'image/jpeg';
  return null;
}

async function savedImages(workspace) {
  const images=[];
  for(const entry of await readdir(workspace,{withFileTypes:true,recursive:true})){
    if(!entry.isFile()||entry.name===PROMPT_FILE)continue;
    const path=join(entry.parentPath??entry.path,entry.name),bytes=await readFile(path);
    if(bytes.length>16*1024*1024)throw new Error('invalid_image');
    const type=imageType(bytes);
    if(type)images.push({type,bytes});
  }
  return images;
}

export async function generateWithGrok({job,grokPath,workspace,signal,spawnImpl=spawn}) {
  await mkdir(workspace,{recursive:true});
  await writeFile(join(workspace,PROMPT_FILE),job.prompt+CHROMA,'utf8');
  const child=spawnImpl(grokPath,grokImageArgs(PROMPT_FILE),{cwd:workspace,windowsHide:true,env:grokEnvironment(),stdio:['ignore','pipe','pipe']});
  const abort=()=>{
    if(child.exitCode!==null)return;
    if(process.platform==='win32'&&child.pid)spawn(join(process.env.SystemRoot,'System32','taskkill.exe'),['/PID',String(child.pid),'/T','/F'],{windowsHide:true,stdio:'ignore'});
    else child.kill?.();
  };
  signal?.addEventListener('abort',abort,{once:true});if(signal?.aborted)abort();
  let output='';
  child.stdout.on('data',chunk=>{if(output.length<64000)output+=chunk;});
  child.stderr.resume(); // Never copy account diagnostics into the CMS.
  try {
    const code=await new Promise((resolve,reject)=>{child.once('error',reject);child.once('close',resolve);});
    if(signal?.aborted)throw new Error('timeout');
    if(code!==0)throw new Error('provider_failed');
    const result=JSON.parse(output);
    // A refused generation (no credits, moderation) ends the turn normally but saves no file.
    if(result.is_error)throw new Error('provider_failed');
    const images=await savedImages(workspace);
    if(images.length!==1)throw new Error('provider_failed');
    const image=decode(images[0].type,images[0].bytes);
    const png=new PNG({width:image.width,height:image.height});
    png.data=Buffer.from(removeFlatBackground(image.data,image.width,image.height));
    return prepareGeneratedPng(PNG.sync.write(png,{colorType:6}));
  }catch(error){
    throw new Error(signal?.aborted?'timeout':error?.message==='invalid_image'?'invalid_image':'provider_failed');
  }finally{signal?.removeEventListener('abort',abort);await rm(join(workspace,PROMPT_FILE),{force:true});}
}
