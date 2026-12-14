import test from 'node:test';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { mkdtemp } from 'node:fs/promises';
import { existsSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { PNG } from 'pngjs';
import jpeg from 'jpeg-js';
import { prepareGeneratedPng,codexEnvironment } from '../scripts/codex-image.mjs';
import { writeFile } from 'node:fs/promises';
import { processJob, cmsHeaders, runRelay, analyserFor } from '../scripts/codex-relay.mjs';

test('automatic PNG preparation rejects opaque/empty/cropped files and preserves alpha at 512px',()=>{
  const source=new PNG({width:1024,height:1024});source.data.fill(0);
  assert.throws(()=>prepareGeneratedPng(PNG.sync.write(source)),/invalid_image/);
  source.data.fill(255);assert.throws(()=>prepareGeneratedPng(PNG.sync.write(source)),/invalid_image/);
  source.data.fill(0);
  for(let y=250;y<750;y++)for(let x=250;x<750;x++)source.data.fill(255,(y*1024+x)*4,(y*1024+x)*4+4);
  const result=PNG.sync.read(prepareGeneratedPng(PNG.sync.write(source)));
  assert.equal(result.width,512);assert.equal(result.data[3],0);assert.equal(result.data[(256*512+256)*4+3],255);
  source.data[3]=255;assert.throws(()=>prepareGeneratedPng(PNG.sync.write(source)),/invalid_image/);
});
test('relay child never receives API credentials and completion uploads automatically without publication',async()=>{
  assert.deepEqual(codexEnvironment({PATH:'bin',OPENAI_API_KEY:'secret',CODEX_API_KEY:'secret',AUTOMATION_TOKEN:'secret'}),{PATH:'bin'});
  const calls=[];
  const api=async(path,body)=>{calls.push({path,body});return {hash:'a'.repeat(64)};};
  const job={id:crypto.randomUUID(),lease_token:crypto.randomUUID()};
  assert.deepEqual(await processJob({job,api,workspace:'unused',generate:async()=>Buffer.from('synthetic')}),{status:'completed'});
  assert.equal(calls.length,2);assert.equal(calls[0].path,'/api/admin/images');assert.equal(calls[1].body.action,'complete');assert.equal(calls[1].body.leaseToken,job.lease_token);
  calls.length=0;
  const result=await processJob({job,api,workspace:'unused',generate:async()=>{throw new Error('invalid_image');}});
  assert.equal(result.status,'failed');assert.equal(calls.length,1);assert.equal(calls[0].body.action,'fail');assert.equal(calls[0].body.errorCode,'invalid_image');
});

test('relay adds the Cloudflare Access service token only when configured', ()=>{
  const base={automationToken:'b'.repeat(64)};
  assert.deepEqual(Object.keys(cmsHeaders(base,false)).sort(),['Authorization','Content-Type']);
  const headers=cmsHeaders({...base,accessClientId:'id.access',accessClientSecret:'secret'},true);
  assert.equal(headers['CF-Access-Client-Id'],'id.access');
  assert.equal(headers['CF-Access-Client-Secret'],'secret');
  assert.equal(headers['Content-Type'],'image/png');
});

test('Claude analysis runs without tools or credentials and never inherits credentials',async()=>{
  const {claudeAnalysisArgs,claudeEnvironment,analyseWithClaude,claudeModels}=await import('../scripts/claude-analysis.mjs');
  const job={name:'oignon nouveau',language:'fr',kind:'food',model:'claude-sonnet-5-5',effort:'medium',catalogue:[{id:'onion',kind:'food',translations:{fr:{label:'Oignon',aliases:[]}}}]};
  const workspace=await mkdtemp(join(tmpdir(),'claude-analysis-'));
  const args=claudeAnalysisArgs(job);
  for(const flag of ['-p','--json-schema','--no-session-persistence','--strict-mcp-config'])assert.ok(args.includes(flag),flag);
  assert.equal(args[args.indexOf('--tools')+1],'');
  assert.equal(args[args.indexOf('--model')+1],'claude-sonnet-5-5');
  assert.equal(args[args.indexOf('--effort')+1],'medium');
  assert.ok(!args.some(arg=>/dangerously|bypass/i.test(arg)));
  assert.deepEqual(claudeEnvironment({PATH:'bin',ANTHROPIC_API_KEY:'secret',AUTOMATION_TOKEN:'secret',USERPROFILE:'u'}),{PATH:'bin',USERPROFILE:'u'});
  const decision={action:'link',entryId:'onion',kind:'food',confidence:0.95,reason:'Variété.',names:{fr:'',en:'',de:''}};
  const fake=(output)=>(command,argv,options)=>{
    const child=new EventEmitter();child.stdout=new PassThrough();child.stderr=new PassThrough();child.exitCode=null;
    let prompt='';child.stdin=new PassThrough();child.stdin.on('data',chunk=>{prompt+=chunk;});
    child.stdin.on('finish',()=>{fake.prompt=prompt;fake.env=options.env;child.stdout.end(JSON.stringify(output));setImmediate(()=>{child.exitCode=0;child.emit('close',0);});});
    return child;
  };
  assert.deepEqual(await analyseWithClaude({job,claudePath:'claude',workspace,spawnImpl:fake({type:'result',is_error:false,structured_output:decision})}),decision);
  assert.match(fake.prompt,/"name":"oignon nouveau"/);assert.equal(fake.env.ANTHROPIC_API_KEY,undefined);
  await assert.rejects(analyseWithClaude({job,claudePath:'claude',workspace,spawnImpl:fake({type:'result',is_error:true})}),/analysis_failed/);
  assert.ok((await claudeModels('claude')).every(model=>model.id.startsWith('claude-')));
  assert.deepEqual(await claudeModels(undefined),[]);
});

test('Grok Build analysis runs one structured turn without tools, from a prompt file, never inheriting credentials',async()=>{
  const {grokAnalysisArgs,grokEnvironment,analyseWithGrok,parseGrokModels,grokModels}=await import('../scripts/grok-analysis.mjs');
  const job={contribution_id:7,name:'oignon nouveau',language:'fr',kind:'food',model:'grok-4.7',effort:'low',catalogue:[{id:'onion',kind:'food',translations:{fr:{label:'Oignon',aliases:[]}}}]};
  const workspace=await mkdtemp(join(tmpdir(),'grok-analysis-'));
  const args=grokAnalysisArgs(job,'p.txt');
  for(const flag of ['--json-schema','--no-memory','--no-subagents','--disable-web-search','--system-prompt-override'])assert.ok(args.includes(flag),flag);
  assert.equal(args[args.indexOf('--tools')+1],'');
  assert.equal(args[args.indexOf('--prompt-file')+1],'p.txt');
  assert.equal(args[args.indexOf('--max-turns')+1],'1');
  assert.equal(args[args.indexOf('--model')+1],'grok-4.7');
  assert.equal(args[args.indexOf('--reasoning-effort')+1],'low');
  assert.ok(!args.some(arg=>/always-approve|bypass/i.test(arg)));
  assert.deepEqual(grokEnvironment({PATH:'bin',XAI_API_KEY:'secret',AUTOMATION_TOKEN:'secret',USERPROFILE:'u'}),{PATH:'bin',USERPROFILE:'u'});
  const decision={action:'link',entryId:'onion',kind:'food',confidence:0.95,reason:'Variété.',names:{fr:'',en:'',de:''}};
  const fake=(output,code=0)=>(command,argv,options)=>{
    fake.prompt=readFileSync(argv[argv.indexOf('--prompt-file')+1],'utf8');fake.env=options.env;
    const child=new EventEmitter();child.stdout=new PassThrough();child.stderr=new PassThrough();child.exitCode=null;
    setImmediate(()=>{child.stdout.end(JSON.stringify(output));setImmediate(()=>{child.exitCode=code;child.emit('close',code);});});
    return child;
  };
  assert.deepEqual(await analyseWithGrok({job,grokPath:'grok',workspace,spawnImpl:fake({type:'result',is_error:false,structured_output:decision})}),decision);
  assert.match(fake.prompt,/"name":"oignon nouveau"/);assert.equal(fake.env.XAI_API_KEY,undefined);
  assert.equal(existsSync(join(workspace,'grok-prompt-7.txt')),false,'the prompt file is removed');
  await assert.rejects(analyseWithGrok({job,grokPath:'grok',workspace,spawnImpl:fake({type:'result',is_error:true})}),/analysis_failed/);
  await assert.rejects(analyseWithGrok({job,grokPath:'grok',workspace,spawnImpl:fake({},1)}),/analysis_failed/);
  assert.deepEqual(parseGrokModels(['Default model: grok-4.7','','Available models:','  * grok-4.7 (default)','  grok-4.7-fast',''].join('\n')).map(model=>model.id),['grok-4.7','grok-4.7-fast']);
  assert.deepEqual(await grokModels(undefined),[]);
  assert.deepEqual(await grokModels('grok',async()=>{throw new Error('missing');}),[]);
});

const syntheticImage=(background,format='png')=>{
  const size=256,png=new PNG({width:size,height:size});
  for(let y=0;y<size;y++)for(let x=0;x<size;x++){
    const at=(y*size+x)*4,subject=x>80&&x<176&&y>80&&y<176;
    const [r,g,b,a]=subject?[210,170,90,255]:background;
    png.data[at]=r;png.data[at+1]=g;png.data[at+2]=b;png.data[at+3]=a;
  }
  return format==='jpeg'?Buffer.from(jpeg.encode({data:png.data,width:size,height:size},95).data):PNG.sync.write(png);
};
const alphaAt=(bytes,x,y)=>{const png=PNG.sync.read(bytes);return png.data[(y*png.width+x)*4+3];};

test('OpenAI images are requested as transparent PNG with the key in a header only',async()=>{
  const {generateWithOpenAI}=await import('../scripts/api-image.mjs');
  const key='sk-test-'+'k'.repeat(40);let seen;
  const fetchImpl=async(url,init)=>{seen={url,init,body:JSON.parse(init.body)};return Response.json({data:[{b64_json:syntheticImage([0,0,0,0]).toString('base64')}]});};
  const png=await generateWithOpenAI({job:{prompt:'Tofu',model:'gpt-image-2.5-flare',apiKey:key},fetchImpl});
  assert.equal(seen.url,'https://api.openai.com/v1/images/generations');
  assert.equal(seen.init.headers.Authorization,`Bearer ${key}`);
  assert.equal(seen.body.model,'gpt-image-2.5-flare');assert.equal(seen.body.background,'transparent');assert.equal(seen.body.output_format,'png');
  assert.ok(!seen.url.includes(key));
  assert.equal(alphaAt(png,0,0),0);assert.equal(alphaAt(png,128,128),255);
  const refused=async()=>Response.json({error:{message:`bad key ${key}`}},{status:401});
  await assert.rejects(generateWithOpenAI({job:{prompt:'Tofu',model:'gpt-image-2.5-flare',apiKey:key},fetchImpl:refused}),error=>error.message==='provider_failed');
});

test('Grok Build draws one image with image_gen on flat green, keyed out, without tools or inherited credentials',async()=>{
  const {generateWithGrok,grokImageArgs}=await import('../scripts/grok-image.mjs');
  const args=grokImageArgs('p.txt');
  assert.equal(args[args.indexOf('--tools')+1],'image_gen');
  for(const flag of ['--disable-web-search','--no-memory','--no-subagents','--no-plan'])assert.ok(args.includes(flag),flag);
  assert.equal(args[args.indexOf('--output-format')+1],'json');
  const fake=(files,output={type:'result',is_error:false},code=0)=>(command,argv,options)=>{
    fake.prompt=readFileSync(join(options.cwd,argv[argv.indexOf('--prompt-file')+1]),'utf8');fake.env=options.env;fake.command=command;
    const child=new EventEmitter();child.stdout=new PassThrough();child.stderr=new PassThrough();child.exitCode=null;
    setImmediate(async()=>{for(const [name,bytes] of files)await writeFile(join(options.cwd,name),bytes);child.stdout.end(JSON.stringify(output));setImmediate(()=>{child.exitCode=code;child.emit('close',code);});});
    return child;
  };
  const job={prompt:'A raw carrot'};
  for(const [name,format] of [['image.png','png'],['carrot-green.jpg','jpeg']]){
    const workspace=await mkdtemp(join(tmpdir(),'grok-image-'));
    const png=await generateWithGrok({job,grokPath:'grok',workspace,spawnImpl:fake([[name,syntheticImage([0,255,0,255],format)]])});
    assert.equal(fake.command,'grok');assert.match(fake.prompt,/A raw carrot/);assert.match(fake.prompt,/#00FF00/);
    assert.equal(fake.env.XAI_API_KEY,undefined);
    assert.equal(alphaAt(png,0,0),0,`${format}: background removed`);assert.equal(alphaAt(png,128,128),255,`${format}: subject kept`);
  }
  const failing=async(spawnImpl)=>assert.rejects(generateWithGrok({job,grokPath:'grok',workspace:await mkdtemp(join(tmpdir(),'grok-image-')),spawnImpl}),error=>error.message==='provider_failed');
  await failing(fake([],{type:'result',is_error:false,text:'Image generation failed: the account is out of credits'}));
  await failing(fake([['image.png',syntheticImage([0,255,0,255],'png')]],{type:'result',is_error:true}));
  await failing(fake([['image.png',syntheticImage([0,255,0,255],'png')]],{},1));
  await failing(fake([['a.png',syntheticImage([0,255,0,255],'png')],['b.png',syntheticImage([0,255,0,255],'png')]]));
});

test('Gemini images on a flat green background become transparent cutouts, from PNG or JPEG',async()=>{
  const {generateWithGemini}=await import('../scripts/api-image.mjs');
  const key='AIza'+'g'.repeat(35);
  for(const format of ['png','jpeg']){
    let seen;
    const fetchImpl=async(url,init)=>{seen={url,init,body:JSON.parse(init.body)};return Response.json({candidates:[{content:{parts:[{text:'ok'},{inlineData:{mimeType:`image/${format}`,data:syntheticImage([0,255,0,255],format).toString('base64')}}]}}]});};
    const png=await generateWithGemini({job:{prompt:'Tofu',model:'gemini-3-pro-image',apiKey:key},fetchImpl});
    assert.equal(seen.url,'https://generativelanguage.googleapis.com/v1beta/models/gemini-3-pro-image:generateContent');
    assert.equal(seen.init.headers['x-goog-api-key'],key);assert.ok(!seen.url.includes(key));
    assert.deepEqual(seen.body.generationConfig.responseModalities,['IMAGE']);
    assert.match(seen.body.contents[0].parts[0].text,/#00FF00/);
    assert.equal(alphaAt(png,0,0),0,`${format}: background removed`);assert.equal(alphaAt(png,128,128),255,`${format}: subject kept`);
  }
  const empty=async()=>Response.json({candidates:[{content:{parts:[{text:'no image'}]}}]});
  await assert.rejects(generateWithGemini({job:{prompt:'Tofu',model:'gemini-3-pro-image',apiKey:key},fetchImpl:empty}),error=>error.message==='provider_failed');
});

test('relay names the image provider in the provenance and routes each job to it',async()=>{
  const {imageSource}=await import('../scripts/codex-relay.mjs');
  assert.equal(imageSource({provider:'openai',model:'gpt-image-2.5-flare'}),'OpenAI API · gpt-image-2.5-flare');
  assert.equal(imageSource({provider:'gemini',model:'gemini-3-pro-image'}),'Gemini API · gemini-3-pro-image · fond détouré');
  assert.equal(imageSource({provider:'openai',model:''}),'OpenAI API');
  assert.equal(imageSource({provider:'codex',model:''}),'Codex · génération intégrée automatique');
  assert.equal(imageSource({provider:'grok',model:''}),'Grok Build · Imagine · fond détouré');
  const calls=[];const api=async(path,body)=>{calls.push({path,body});return {hash:'a'.repeat(64)};};
  const job={id:crypto.randomUUID(),lease_token:crypto.randomUUID(),provider:'openai',model:'gpt-image-2.5-flare'};
  await processJob({job,api,workspace:'unused',generate:async()=>Buffer.from('synthetic')});
  assert.equal(calls[1].body.image.source,'OpenAI API · gpt-image-2.5-flare');
  calls.length=0;
  await processJob({job,api,workspace:'unused',generate:async()=>{throw new Error('provider_failed');}});
  assert.equal(calls[0].body.errorCode,'provider_failed');
});

const relayConfig=async(extra={})=>{
  const dir=await mkdtemp(join(tmpdir(),'relay-config-'));
  const path=join(dir,'relay.json');
  await writeFile(path,JSON.stringify({origin:'http://localhost:8787',automationToken:'t'.repeat(40),cliPath:'codex',codexHome:join(dir,'nohome'),...extra}));
  return path;
};
const claimsOf=async(extra)=>{
  const real=globalThis.fetch,seen=[];
  globalThis.fetch=async(url,init)=>{seen.push({path:new URL(url).pathname,body:JSON.parse(init.body)});return new Response(JSON.stringify({job:null}),{status:200});};
  try{await runRelay(await relayConfig(extra),{once:true});}finally{globalThis.fetch=real;}
  return seen;
};
test('claims send role and protocol 2',async()=>{
  for(const [extra,role] of [[{},'pc'],[{role:'server'},'server'],[{role:'pc'},'pc']]){
    const seen=await claimsOf(extra);
    assert.deepEqual(seen.map(c=>c.path),['/api/admin/contribution-batches/claim','/api/admin/generations/claim']);
    for(const claim of seen){assert.equal(claim.body.role,role);assert.equal(claim.body.protocol,2);}
    assert.deepEqual(seen[0].body.models,[]);
  }
});
test('the image claim lists Grok only when the relay has the Grok CLI',async()=>{
  const image=seen=>seen.find(c=>c.path==='/api/admin/generations/claim').body;
  assert.deepEqual(image(await claimsOf({})).imageEngines,['codex','openai','gemini']);
  assert.deepEqual(image(await claimsOf({grokPath:'grok-missing.exe'})).imageEngines,['codex','grok','openai','gemini']);
});
test('a config without role still parses and behaves as pc',async()=>{
  const seen=await claimsOf({});
  assert.equal(seen[0].body.role,'pc');
});
test('image generation dispatches on job.provider',async()=>{
  const {imageGeneratorFor}=await import('../scripts/codex-relay.mjs');
  const calls=[];
  const deps=Object.fromEntries(['generateWithCodex','generateWithGrok','generateWithOpenAI','generateWithGemini'].map(name=>[name,async args=>{calls.push([name,args]);return name;}]));
  const config={cliPath:'codex',codexHome:'h',grokPath:'grok'};
  for(const [provider,name] of [['codex','generateWithCodex'],['grok','generateWithGrok'],['openai','generateWithOpenAI'],['gemini','generateWithGemini']])
    assert.equal(await imageGeneratorFor({provider},config,deps)({job:{provider},workspace:'w'}),name);
  assert.equal(calls[1][1].grokPath,'grok');assert.equal(calls[0][1].cliPath,'codex');
  await assert.rejects(imageGeneratorFor({provider:'grok'},{cliPath:'codex',codexHome:'h'},deps)({job:{},workspace:'w'}),/provider_failed/);
});
test('analysis dispatches on job.provider',async()=>{
  const calls=[];
  const deps={
    analyseWithApi:async args=>{calls.push(['api',args]);return {ok:'api'};},
    analyseWithClaude:async args=>{calls.push(['claude',args]);return {ok:'claude'};},
    analyseWithCodex:async args=>{calls.push(['codex',args]);return {ok:'codex'};},
    analyseWithGrok:async args=>{calls.push(['grok',args]);return {ok:'grok'};},
  };
  const config={cliPath:'codex',codexHome:'h',claudePath:'claude',grokPath:'grok'};
  const key='k'.repeat(30);
  const run=(job)=>analyserFor(job,config,deps)({job,workspace:'w',signal:undefined});
  assert.deepEqual(await run({provider:'anthropic',model:'claude-sonnet-5-5',apiKey:key}),{ok:'api'});
  assert.equal(calls[0][1].provider,'anthropic');assert.equal(calls[0][1].apiKey,key);assert.equal(calls[0][1].model,'claude-sonnet-5-5');
  assert.deepEqual(await run({provider:'claude',model:'claude-sonnet-5-5'}),{ok:'claude'});
  assert.equal(calls[1][0],'claude');assert.equal(calls[1][1].claudePath,'claude');
  assert.deepEqual(await run({provider:'codex',model:'gpt-5'}),{ok:'codex'});
  assert.equal(calls[2][0],'codex');
  // Older CMS: no provider, derived from the model prefix.
  assert.deepEqual(await run({model:'claude-haiku-5-5'}),{ok:'claude'});
  assert.deepEqual(await run({model:'gpt-6'}),{ok:'codex'});
  assert.deepEqual(await run({provider:'grok',model:'grok-4.7'}),{ok:'grok'});
  assert.equal(calls.at(-1)[1].grokPath,'grok');
  await assert.rejects(analyserFor({provider:'grok',model:'grok-4.7'},{cliPath:'codex',codexHome:'h'},deps)({job:{},workspace:'w'}),/model_unavailable/);
  await assert.rejects(run({provider:'openai',model:'gpt-5'}),/analysis_failed/);
});
