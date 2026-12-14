import { PNG } from 'pngjs';
import jpeg from 'jpeg-js';
import { z } from 'zod';
import { prepareGeneratedPng } from './codex-image.mjs';

// Keys come from the CMS claim and only ever travel in request headers, never in URLs or errors.
function failure(error,signal) {
  if(signal?.aborted)return new Error('timeout');
  return new Error(error?.message==='invalid_image'?'invalid_image':'provider_failed');
}
const openaiResponse=z.object({data:z.array(z.object({b64_json:z.string()})).min(1)});
const inlineImage=z.object({data:z.string(),mimeType:z.string().optional(),mime_type:z.string().optional()});
const geminiResponse=z.object({candidates:z.array(z.object({content:z.object({parts:z.array(z.object({inlineData:inlineImage.optional(),inline_data:inlineImage.optional()}).passthrough())})})).min(1)});
const requestSignal=signal=>signal?AbortSignal.any([signal,AbortSignal.timeout(180000)]):AbortSignal.timeout(180000);

export async function generateWithOpenAI({job,signal,fetchImpl=fetch}) {
  try {
    const response=await fetchImpl('https://api.openai.com/v1/images/generations',{method:'POST',signal:requestSignal(signal),
      headers:{Authorization:`Bearer ${job.apiKey}`,'Content-Type':'application/json'},
      body:JSON.stringify({model:job.model,prompt:job.prompt,n:1,size:'1024x1024',quality:'medium',background:'transparent',output_format:'png'})});
    if(!response.ok)throw new Error('provider_failed');
    const parsed=openaiResponse.safeParse(await response.json());
    if(!parsed.success)throw new Error('provider_failed');
    return prepareGeneratedPng(Buffer.from(parsed.data.data[0].b64_json,'base64'));
  }catch(error){throw failure(error,signal);}
}

// Gemini cannot draw transparency (official docs), so it paints a chroma green the relay removes.
export const CHROMA='\nIMPORTANT : ce modèle ne produit pas de transparence. Place le sujet sur un fond vert chroma uni #00FF00, parfaitement plat, sans ombre, reflet ni dégradé, et n’utilise pas ce vert sur le sujet. Le fond sera retiré automatiquement.';

/** Clears the flat background connected to the edges, with a soft ramp and green spill removal at the rim. */
export function removeFlatBackground(data,width,height) {
  const border=[];
  for(let x=0;x<width;x++)border.push(x,(height-1)*width+x);
  for(let y=1;y<height-1;y++)border.push(y*width,y*width+width-1);
  const mean=[0,1,2].map(channel=>border.reduce((sum,pixel)=>sum+data[pixel*4+channel],0)/border.length);
  const distance=pixel=>Math.hypot(data[pixel*4]-mean[0],data[pixel*4+1]-mean[1],data[pixel*4+2]-mean[2]);
  const inner=60,outer=120,visited=new Uint8Array(width*height),queue=[];
  for(const pixel of border)if(!visited[pixel]&&distance(pixel)<outer){visited[pixel]=1;queue.push(pixel);}
  for(let index=0;index<queue.length;index++){
    const pixel=queue[index],x=pixel%width,y=(pixel-x)/width;
    const at=pixel*4,away=distance(pixel);
    data[at+3]=Math.min(data[at+3],away<inner?0:Math.round(255*(away-inner)/(outer-inner)));
    data[at+1]=Math.min(data[at+1],Math.max(data[at],data[at+2]));
    for(const next of [x>0?pixel-1:-1,x<width-1?pixel+1:-1,y>0?pixel-width:-1,y<height-1?pixel+width:-1])
      if(next>=0&&!visited[next]&&distance(next)<outer){visited[next]=1;queue.push(next);}
  }
  // Enclosed gaps (inside a ring, between handles) are not connected to the edges but are still pure background.
  for(let pixel=0;pixel<width*height;pixel++)if(!visited[pixel]&&distance(pixel)<inner/2)data[pixel*4+3]=0;
  return data;
}

export function decode(mimeType,bytes) {
  if(mimeType==='image/png'){const png=PNG.sync.read(bytes);return {data:png.data,width:png.width,height:png.height};}
  if(mimeType==='image/jpeg'){const image=jpeg.decode(bytes,{useTArray:true,formatAsRGBA:true,maxMemoryUsageInMB:256});return {data:image.data,width:image.width,height:image.height};}
  throw new Error('provider_failed');
}

export async function generateWithGemini({job,signal,fetchImpl=fetch}) {
  try {
    const response=await fetchImpl(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(job.model)}:generateContent`,{method:'POST',signal:requestSignal(signal),
      headers:{'x-goog-api-key':job.apiKey,'Content-Type':'application/json'},
      body:JSON.stringify({contents:[{parts:[{text:job.prompt+CHROMA}]}],generationConfig:{responseModalities:['IMAGE'],imageConfig:{aspectRatio:'1:1'}}})});
    if(!response.ok)throw new Error('provider_failed');
    const parsed=geminiResponse.safeParse(await response.json());
    if(!parsed.success)throw new Error('provider_failed');
    const inline=parsed.data.candidates[0].content.parts.map(part=>part.inlineData??part.inline_data).find(Boolean);
    if(!inline)throw new Error('provider_failed');
    const bytes=Buffer.from(inline.data,'base64');
    if(bytes.length>16*1024*1024)throw new Error('invalid_image');
    const image=decode(inline.mimeType??inline.mime_type,bytes);
    const png=new PNG({width:image.width,height:image.height});
    png.data=Buffer.from(removeFlatBackground(image.data,image.width,image.height));
    return prepareGeneratedPng(PNG.sync.write(png,{colorType:6}));
  }catch(error){throw failure(error,signal);}
}
