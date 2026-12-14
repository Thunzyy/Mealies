import { useEffect, useState } from 'react';
import { Check, Inbox, X } from 'lucide-react';
import { z } from 'zod';
import { catalogueKind } from '../../shared/catalogue-contract/contract';
import { kindLabels } from './entryDraft';
import { Button } from './ui/button';
import { Badge } from './ui/badge';
import { BatchPanel } from './BatchPanel';
import { ContributionPhotoReview } from './ContributionPhotoReview';
import { useLang, useT } from './i18n';
import type { MessageKey } from './locales/fr';

export const contributionCountsSchema = z.object({total:z.number(),pending:z.number(),resolved:z.number(),rejected:z.number()});
const itemSchema = z.object({id:z.number(),name:z.string(),language:z.string(),kind:catalogueKind.default('food'),status:z.enum(['pending','resolved','rejected']),created_at:z.string(),entry_id:z.string().nullable(),resolved_at:z.string().nullable(),
  photo_status:z.enum(['uploading','pending','adopted','rejected']).nullish(),photo_hash:z.string().regex(/^[a-f0-9]{64}$/).nullish()});
const listSchema = z.object({items:z.array(itemSchema),nextCursor:z.number().nullable()});
export type Contribution = z.infer<typeof itemSchema>;
export type ContributionCounts = z.infer<typeof contributionCountsSchema>;
type Filter = 'pending'|'resolved'|'rejected'|'all';
const labels = {pending:'contributions.filter.pending',resolved:'contributions.filter.resolved',rejected:'contributions.filter.rejected',all:'contributions.filter.all'} satisfies Record<Filter,MessageKey>;
const rowLabels = {pending:'contributions.filter.pending',resolved:'contributions.row.resolved',rejected:'contributions.row.rejected'} satisfies Record<Contribution['status'],MessageKey>;
const photoLabels = {uploading:'contributions.photo.uploading',pending:'contributions.photo.pending',adopted:'contributions.photo.adopted',rejected:'contributions.photo.rejected'} satisfies Record<NonNullable<Contribution['photo_status']>,MessageKey>;
type Props = {
  api:(path:string,options?:RequestInit)=>Promise<Response>;
  counts:ContributionCounts|null; refresh:string; onRefresh:()=>void;
  onCreate:(item:Contribution,generate:boolean)=>void;
  onStatus:(item:Contribution,status:Contribution['status'])=>void;
  onOpen:(id:string)=>void;
  busy:boolean;
  onAcceptPhoto:(item:Contribution,target:{id:string;revision:number}|null)=>void;
};
export function ContributionsPanel({api,counts,refresh,onRefresh,onCreate,onStatus,onOpen,onAcceptPhoto,busy}:Props) {
  const [filter,setFilter]=useState<Filter>('pending');
  const [cursors,setCursors]=useState<number[]>([]);
  const [data,setData]=useState<z.infer<typeof listSchema>|null>(null);
  const [error,setError]=useState('');
  const [reviewId,setReviewId]=useState<number|null>(null);
  const t=useT();
  const {lang}=useLang();
  const before=cursors.at(-1);
  useEffect(()=>{
    const controller=new AbortController(); setData(null);setError('');
    void api(`/api/admin/contributions?status=${filter}${before ? `&before=${before}`:''}`,{signal:controller.signal})
      .then(response=>response.json()).then(value=>{if(!controller.signal.aborted)setData(listSchema.parse(value));})
      .catch(()=>{if(!controller.signal.aborted)setError(t('contributions.loadFailed'));});
    return ()=>controller.abort();
  },[filter,before,refresh]);
  return <section className="panel contributions-panel">
    <BatchPanel api={api} pending={counts?.pending??0} onChange={onRefresh} onOpen={onOpen}/>
    <div className="contribution-toolbar"><div className="contribution-filters" role="group" aria-label={t('contributions.filterLabel')}>{(['pending','resolved','rejected','all'] as const).map(status=><Button key={status} variant="outline" aria-pressed={filter===status} onClick={()=>{setFilter(status);setCursors([]);}}>{t(labels[status])}<Badge>{counts?.[status==='all'?'total':status]??'—'}</Badge></Button>)}</div><Button variant="outline" onClick={onRefresh}>{t('common.refresh')}</Button></div>
    {error && <p role="alert" className="error">{error}</p>}
    {!data && !error && <p role="status">{t('contributions.loading')}</p>}
    {data?.items.length===0 && <div className="contribution-empty"><Inbox size={24}/><p>{filter==='pending'?t('contributions.emptyPending'):t('contributions.emptyFilter')}</p>{before && <Button variant="outline" onClick={()=>setCursors([])}>{t('contributions.backToStart')}</Button>}</div>}
    {!!data?.items.length && <div className={`contribution-table ${filter==='all'||data.items.some(item=>item.photo_status)?'':'hide-state'}`} role="list"><div className="contribution-head" aria-hidden="true"><span>{t('contributions.col.name')}</span><span>{t('contributions.col.type')}</span><span>{t('contributions.col.language')}</span><span>{t('contributions.col.date')}</span><span>{t('contributions.col.state')}</span><span/></div>{data.items.map(item=><article role="listitem" className="request-row contribution-row" key={item.id} aria-label={item.name}><div className="contribution-details"><strong>{item.name}</strong><div className="contribution-meta"><span>{t(kindLabels[item.kind])}</span><span>{item.language.toUpperCase()}</span><time dateTime={item.created_at}>{new Date(item.created_at).toLocaleDateString(lang)}</time><span className="contribution-state">{(filter==='all'||item.photo_status)&&<Badge variant={item.status==='pending'?'warning':item.status==='resolved'?'success':'default'}>{t(item.photo_status?photoLabels[item.photo_status]:rowLabels[item.status])}</Badge>}</span></div></div><div className="actions">
      {item.entry_id && <Button variant="outline" onClick={()=>onOpen(item.entry_id!)}>{t('common.openEntry')}</Button>}
      {item.photo_status ? item.photo_status==='pending' && reviewId!==item.id &&
        <Button variant="outline" onClick={()=>setReviewId(item.id)}>{t('contributions.reviewPhoto')}</Button>
        : item.status==='pending' ? <><Button variant="ghost" size="sm" className="row-secondary" onClick={()=>onCreate(item,true)}>{t('contributions.createAndGenerate')}</Button><Button variant="ghost" size="sm" className="row-secondary" onClick={()=>onCreate(item,false)}>{t('contributions.createEntry')}</Button><Button variant="ghost" size="sm" className="icon-action" aria-label={t('contributions.markResolvedLabel',{name:item.name})} title={t('contributions.markResolved')} onClick={()=>onStatus(item,'resolved')}><Check size={15}/></Button><Button variant="ghost" size="sm" className="icon-action" aria-label={t('contributions.rejectLabel',{name:item.name})} title={t('contributions.reject')} onClick={()=>onStatus(item,'rejected')}><X size={15}/></Button></> : <Button variant="ghost" onClick={()=>onStatus(item,'pending')}>{t('contributions.reopen')}</Button>}
    </div>{item.photo_status==='pending' && reviewId===item.id && <ContributionPhotoReview item={item} api={api} busy={busy}
      onAccept={onAcceptPhoto} onClose={()=>setReviewId(null)} onReject={()=>{if(window.confirm(t('contributions.rejectPhotoConfirm',{name:item.name})))onStatus(item,'rejected');}}/>}</article>)}</div>}
    {(before || data?.nextCursor) && <div className="contribution-pagination"><Button variant="outline" disabled={!before} onClick={()=>setCursors(value=>value.slice(0,-1))}>{t('contributions.previous')}</Button><span>{t('contributions.page',{page:cursors.length+1})}</span><Button variant="outline" disabled={!data?.nextCursor} onClick={()=>{if(data?.nextCursor)setCursors(value=>[...value,data.nextCursor!]);}}>{t('contributions.next')}</Button></div>}
  </section>;
}
