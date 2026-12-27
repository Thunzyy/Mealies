import { useEffect, useRef, useState } from 'react';
import { z } from 'zod';
import { catalogueKind } from '../../shared/catalogue-contract/contract';
import { kindLabels } from './entryDraft';
import { Button } from './ui/button';
import { Badge } from './ui/badge';
import { useT } from './i18n';
import type { MessageKey } from './locales/fr';

const responseSchema=z.object({batch:z.object({id:z.string(),status:z.enum(['running','completed','cancelled']),model:z.string()}).nullable(),counts:z.record(z.string(),z.number()),images:z.record(z.string(),z.number()).default({}),items:z.array(z.object({contribution_id:z.number(),status:z.enum(['pending','analyzing','applied','rejected','review','failed','skipped']),decision:z.string().nullable(),reason:z.string().nullable(),entry_id:z.string().nullable(),image_status:z.enum(['none','waiting','queued','ready','published','review','failed','cancelled']),name:z.string(),language:z.string(),kind:catalogueKind.default('food')})),nextCursor:z.number().nullable(),usage:z.object({analyses:z.number(),images:z.number(),connected:z.boolean(),enabled:z.boolean()})});
type Item=z.infer<typeof responseSchema>['items'][number];
const imageLabels={none:null,waiting:'batch.image.waiting',queued:'batch.image.queued',ready:'batch.image.ready',published:'batch.image.published',review:'batch.image.review',failed:'batch.image.failed',cancelled:'batch.image.cancelled'} satisfies Record<Item['image_status'],MessageKey|null>;
const statusLabels={pending:'batch.status.pending',analyzing:'batch.status.analyzing',applied:'batch.status.applied',rejected:'batch.status.rejected',review:'batch.status.review',failed:'batch.status.failed',skipped:'batch.status.skipped'} satisfies Record<Item['status'],MessageKey>;
type Props={api:(path:string,options?:RequestInit)=>Promise<Response>;pending:number;onChange:()=>void;onOpen:(id:string)=>void};
export function BatchPanel({api,pending,onChange,onOpen}:Props) {
  const [data,setData]=useState<z.infer<typeof responseSchema>|null>(null),[error,setError]=useState(''),[busy,setBusy]=useState(false),[page,setPage]=useState<number[]>([]),[pulse,setPulse]=useState(0);
  const t=useT();
  const locked=useRef(false),lastProgress=useRef(''),change=useRef(onChange);change.current=onChange;
  const after=page.at(-1)??0;
  useEffect(()=>{
    const controller=new AbortController();
    let timer:ReturnType<typeof setTimeout>, loading=false;
    const load=async()=>{
      clearTimeout(timer);
      if(document.visibilityState!=='visible'||loading||controller.signal.aborted)return;
      loading=true;
      try {
        const result=responseSchema.parse(await(await api(`/api/admin/contribution-batches?after=${after}`,{signal:controller.signal})).json());
        if(controller.signal.aborted)return;
        setData(result);setError('');
        const progress=JSON.stringify([result.batch?.id,result.batch?.status,result.counts,result.images]);
        if(lastProgress.current&&progress!==lastProgress.current)change.current();lastProgress.current=progress;
        timer=setTimeout(load,result.batch?.status==='running'?5000:30000);
      }catch {if(!controller.signal.aborted){setError(t('batch.trackingUnavailable'));timer=setTimeout(load,15000);}}
      finally {loading=false;}
    };
    document.addEventListener('visibilitychange',load);
    void load();
    return()=>{document.removeEventListener('visibilitychange',load);controller.abort();clearTimeout(timer);};
  },[after,pulse]);
  async function act(action:'start'|'cancel'|'retry') {
    if(locked.current)return;locked.current=true;setBusy(true);setError('');
    try{const response=await api(action==='start'?'/api/admin/contribution-batches':`/api/admin/contribution-batches/${data!.batch!.id}`,{method:action==='start'?'POST':'PATCH',body:JSON.stringify(action==='start'?{}:{action})});if(!response.ok)throw new Error(t('batch.actionFailed'));setPage([]);setPulse(value=>value+1);change.current();}
    catch(failure){setError(failure instanceof Error&&failure.message?failure.message:t('batch.actionFailed'));}finally{locked.current=false;setBusy(false);}
  }
  const active=data?.batch?.status==='running',total=Object.values(data?.counts??{}).reduce((a,b)=>a+b,0),remaining=(data?.counts.pending??0)+(data?.counts.analyzing??0);
  const toReview=(data?.counts.review??0)+(data?.images.review??0);
  const failures=(data?.counts.failed??0)+(data?.images.failed??0);
  const imageStatus=(item:Item)=>{const key=imageLabels[item.image_status];return key?` · ${t(key)}`:'';};
  return <div className="batch-panel">
    <div className="section-heading"><h3>{t('batch.title')}</h3><Button disabled={busy||active||!pending||!data} onClick={()=>void act('start')}>{pending>0?t('batch.startCount',{count:pending}):t('batch.start')}</Button></div>
    {!active&&pending>0&&<p className="muted">{t('batch.policy')}</p>}
    {error&&<p role="alert" className="error">{error}</p>}
    {data?.batch&&<>
      <div className="batch-summary" role="status"><strong>{active?t('batch.running'):data.batch.status==='cancelled'?t('batch.cancelled'):t('batch.completed')}</strong><span>{t('batch.progress',{done:total-remaining,total})}</span>
        <Badge>{t('batch.published',{count:data.images.published??0})}</Badge>
        <Badge>{t('batch.rejected',{count:data.counts.rejected??0})}</Badge>
        <Badge variant={toReview>0?'warning':'default'}>{t('batch.review',{count:toReview})}</Badge>
        {(data.images.ready??0)>0&&<Badge>{t('batch.illustrated',{count:data.images.ready})}</Badge>}
        {failures>0&&<Badge variant="warning">{t('batch.errors',{count:failures})}</Badge>}</div>
      {active&&<progress aria-label={t('batch.progressLabel')} value={total-remaining} max={Math.max(1,total)}/>}
      <div className="actions">{active&&<Button variant="outline" disabled={busy} onClick={()=>void act('cancel')}>{t('batch.stop')}</Button>}{failures>0&&data.batch.status!=='cancelled'&&<Button variant="outline" disabled={busy} onClick={()=>void act('retry')}>{t('batch.retryFailures')}</Button>}</div>
      <details className="batch-results"><summary>{t('batch.results',{model:data.batch.model||t('batch.defaultModel')})}</summary>{data.items.map(item=><div className="batch-result" key={item.contribution_id}><div><strong>{item.name}</strong><span className="muted"> · {t(kindLabels[item.kind])} · {item.language.toUpperCase()}</span><p>{item.decision==='create'?t('batch.decisionCreate'):item.decision==='link'?t('batch.decisionLink'):t(statusLabels[item.status])}{imageStatus(item)}</p>{item.reason&&<p className="muted">{item.reason}</p>}</div>{item.entry_id&&<Button variant="outline" onClick={()=>onOpen(item.entry_id!)}>{t('common.openEntry')}</Button>}</div>)}{(after>0||data.nextCursor)&&<div className="contribution-pagination"><Button variant="outline" disabled={!after} onClick={()=>setPage(value=>value.slice(0,-1))}>{t('batch.previousResults')}</Button><Button variant="outline" disabled={!data.nextCursor} onClick={()=>{if(data.nextCursor)setPage(value=>[...value,data.nextCursor!]);}}>{t('batch.nextResults')}</Button></div>}</details>
    </>}
  </div>;
}
