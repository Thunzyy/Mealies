import React, { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Carrot, ChevronLeft, ChevronRight, CircleUser, Globe, ImagePlus, Plus, Search, LayoutDashboard, Inbox, Database, Settings, Utensils } from 'lucide-react';
import { z } from 'zod';
import { entrySchema, normalizeToolName, type CatalogueEntry } from '../../shared/catalogue-contract/contract';
import './style.css';
import { Button } from './ui/button';
import { Input } from './ui/input';
import { Badge } from './ui/badge';
import { DashboardPanel } from './DashboardPanel';
import { SettingsPanel } from './SettingsPanel';
import { UpstreamImportPanel } from './UpstreamImportPanel';
import { NotificationsPanel } from './NotificationsPanel';
import { GenerationStatus, useGeneration } from './GenerationStatus';
import { prepareImage } from './prepareImage';
import { AdminLogin, authRequest } from './AdminLogin';
import { ToastProvider, useToast } from './toast';
import { ContributionsPanel, contributionCountsSchema, type Contribution, type ContributionCounts } from './ContributionsPanel';
import { cleanEntry, defaultLicenses, entryIdFromName, kindLabels, matchesContribution } from './entryDraft';
import { I18nProvider, LanguageSwitch, useLang, useT } from './i18n';
import type { MessageKey } from './locales/fr';

const listSchema = z.object({
  state: z.object({ draft_revision: z.number(), publication_revision: z.number() }),
  entries: z.array(z.object({ revision: z.number(), entry: entrySchema })),
});
type EntryList = z.infer<typeof listSchema>;
const emptyEntry = (): CatalogueEntry => ({ id: '', kind: 'food', translations: { fr: { label: '', aliases: [] }, en: { label: '', aliases: [] }, de: { label: '', aliases: [] } }, status: 'draft', image: null });

type Tab = 'catalogue' | 'contributions' | 'usage' | 'settings' | 'account';
const views = {
  catalogue: 'nav.catalogue',
  contributions: 'nav.contributions',
  usage: 'nav.usage',
  settings: 'nav.settings',
  account: 'account.title',
} satisfies Record<Tab, MessageKey>;
const kindIcons = { food: Carrot, tool: Utensils } satisfies Record<CatalogueEntry['kind'], typeof Carrot>;
const provenanceKeys = { photo: 'provenance.photo', ai: 'provenance.ai', illustration: 'provenance.illustration' } satisfies Record<NonNullable<CatalogueEntry['image']>['provenance'], MessageKey>;

function readTab(): Tab {
  const tab = new URLSearchParams(location.search).get('tab');
  return tab === 'contributions' || tab === 'usage' || tab === 'settings' || tab === 'account' ? tab : 'catalogue';
}
function writeLocation(tab: Tab, id: string) {
  const url = new URL(location.href);
  if (tab === 'catalogue') url.searchParams.delete('tab');
  else url.searchParams.set('tab', tab);
  if (tab === 'catalogue' && id) url.searchParams.set('entry', id);
  else url.searchParams.delete('entry');
  if (url.href !== location.href) history.pushState(null, '', url);
}

function App({ email, loggedOut }: { email: string; loggedOut: () => void }) {
  const [data, setData] = useState<EntryList | null>(null);
  const [entry, setEntry] = useState<CatalogueEntry>(emptyEntry);
  const [revision, setRevision] = useState(0);
  const [language, setLanguage] = useState('fr');
  const [languageDraft, setLanguageDraft] = useState('');
  const [query, setQuery] = useState('');
  const [tab, setTab] = useState<Tab>(readTab);
  const [sending, setSending] = useState(false);
  const selectedId = revision ? entry.id : '';
  const [contributionCounts, setContributionCounts] = useState<ContributionCounts|null>(null);
  const [contributionCountError, setContributionCountError] = useState(false);
  const [contributionPulse, setContributionPulse] = useState(0);
  const [error, setError] = useState('');
  const notify = useToast();
  const t = useT();
  const { lang } = useLang();
  const [busy, setBusy] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [preview, setPreview] = useState('');
  const lock = useRef(false);
  // Expanded by default; the choice is remembered per browser.
  const [collapsed, setCollapsed] = useState(() => { try { return localStorage.getItem('cms:sidebar-collapsed') === 'true'; } catch { return false; } });
  useEffect(() => { try { localStorage.setItem('cms:sidebar-collapsed', String(collapsed)); } catch {} }, [collapsed]);
  // On narrow screens the rail is a horizontal strip: keep the current section in view.
  useEffect(() => { document.querySelector('.sidebar [aria-current="page"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }, [tab]);

  async function api(path: string, options: RequestInit = {}) {
    const headers = new Headers(options.headers);
    if (options.body && !(options.body instanceof Blob) && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
    const result = await fetch(path, { ...options, headers, cache: 'no-store', credentials: 'same-origin' });
    if (result.status === 401 && !options.signal?.aborted) loggedOut();
    if (!result.ok) {
      const failure = z.object({ error: z.string() }).safeParse(await result.json());
      throw new Error(failure.success ? failure.data.error : t('common.errorStatus', { status: result.status }));
    }
    return result;
  }
  async function run(action: () => Promise<void>) {
    if (lock.current) return;
    lock.current = true; setBusy(true); setError('');
    try { await action(); } catch (failure) { setError(failure instanceof Error && failure.message ? failure.message : t('common.error')); }
    finally { lock.current = false; setBusy(false); }
  }
  async function refresh() {
    const result = listSchema.parse(await (await api('/api/admin/entries')).json());
    setData(result);
    return result;
  }
  function restoreLocation(list: EntryList) {
    const next = readTab();
    const id = new URLSearchParams(location.search).get('entry') ?? '';
    if (next === 'catalogue' && id !== selectedId) {
      const row = list.entries.find(item => item.entry.id === id);
      if (!select(row?.entry ?? emptyEntry(), row?.revision ?? 0)) {
        writeLocation(tab, selectedId);
        return;
      }
      if (id && !row) setError(t('catalogue.entryUnavailable'));
    }
    setTab(next);
  }
  useEffect(() => {
    void refresh().then(restoreLocation).catch(() => setError(t('catalogue.unavailable')));
  }, []);
  useEffect(() => {
    if (!data) return;
    writeLocation(tab, selectedId);
    const back = () => lock.current ? writeLocation(tab, selectedId) : restoreLocation(data);
    window.addEventListener('popstate', back);
    return () => window.removeEventListener('popstate', back);
  }, [data, tab, selectedId, dirty, t]);

  const tracking = useGeneration(api, tab === 'catalogue' && !busy ? selectedId : '', revision);
  const incoming = tracking.current;
  const changed = !!incoming && incoming.revision > revision;
  useEffect(() => {
    if (!incoming || !changed || lock.current) return;
    // A generation changes only the image and status. Rebase local text edits only across
    // that single revision, never across another editor's changes or a local photo upload.
    const base = data?.entries.find(row => row.entry.id === entry.id && row.revision === revision);
    if (dirty && (!base || incoming.job?.phase !== 'completed' || incoming.revision !== revision + 1 ||
        JSON.stringify(base.entry.image) !== JSON.stringify(entry.image))) return;
    setEntry(dirty ? { ...entry, image: incoming.entry.image, status: 'draft' } : incoming.entry);
    setRevision(incoming.revision);
    if (!dirty && !incoming.entry.translations[language]) setLanguage(Object.keys(incoming.entry.translations)[0]);
    setData(previous => previous && ({ ...previous, entries: previous.entries.map(row =>
      row.entry.id === entry.id ? { entry: incoming.entry, revision: incoming.revision } : row) }));
  }, [incoming, changed, dirty, entry, revision, data, language]);
  function refreshContributions() { setContributionPulse(value=>value+1); }
  useEffect(()=>{
    const controller=new AbortController();
    async function load() {
      if(document.visibilityState!=='visible')return;
      try {
        const result=contributionCountsSchema.parse(await (await api('/api/admin/contributions/summary',{signal:controller.signal})).json());
        if(!controller.signal.aborted){setContributionCounts(result);setContributionCountError(false);}
      } catch {if(!controller.signal.aborted)setContributionCountError(true);}
    }
    void load(); const interval=setInterval(()=>void load(),60000);
    const visible=()=>void load();document.addEventListener('visibilitychange',visible);
    return ()=>{controller.abort();clearInterval(interval);document.removeEventListener('visibilitychange',visible);};
  },[contributionPulse]);
  async function persistEntry(value:CatalogueEntry,version:number,contributionId?:number) {
    const cleaned=cleanEntry(value,t);
    const saved=z.object({revision:z.number(),resolvedContributions:z.number(),published:z.boolean(),publishError:z.string().optional()}).parse(await (await api(`/api/admin/entries/${cleaned.id}`,{method:'PUT',body:JSON.stringify({entry:cleaned,expectedRevision:version,contributionId})})).json());
    setEntry(cleaned);setRevision(saved.revision);setDirty(false);
    setData(previous=>previous ? {...previous,state:{...previous.state,draft_revision:previous.state.draft_revision+1},entries:[...previous.entries.filter(row=>row.entry.id!==cleaned.id),{entry:cleaned,revision:saved.revision}].sort((a,b)=>a.entry.id.localeCompare(b.entry.id))}:previous);
    refreshContributions();
    return {entry:cleaned,...saved};
  }
  async function generateImage(saved: {entry: CatalogueEntry; revision: number}, failedId?: string) {
    try {
      if (failedId) await api('/api/admin/generations/' + failedId, { method: 'PATCH', body: JSON.stringify({ action: 'cancel' }) });
      const response = await api('/api/admin/generations', {
        method: 'POST', body: JSON.stringify({ entryId: saved.entry.id, expectedRevision: saved.revision }),
      });
      if (response.status === 201) notify(t('editor.imageRequested'));
    } catch (failure) {
      throw new Error(t('editor.savedButGenerationFailed', { reason: failure instanceof Error && failure.message ? failure.message : t('editor.generationNotStarted') }));
    }
  }
  function requestImage() {
    if (tracking.blocked) return;
    void run(async () => {
      setSending(true);
      try {
        const saved = (!revision || dirty) ? await persistEntry({ ...entry, status: entry.image ? 'ready' : 'draft' }, revision) : { entry, revision };
        await generateImage(saved, tracking.job?.phase === 'failed' ? tracking.job.id : undefined);
        if ('publishError' in saved && saved.publishError) setError(t('editor.notPublished', { reason: saved.publishError }));
      } finally { setSending(false); }
    });
  }
  function createFromContribution(item:Contribution,generate:boolean) {
    if(dirty && !window.confirm(t('common.discardChanges')))return;
    void run(async()=>{
      const latest=await refresh();
      const matches=latest.entries.filter(row=>row.entry.kind===item.kind && row.entry.status!=='archived' && (row.entry.id===item.entry_id || matchesContribution(row.entry,item.name)));
      if(matches.length>1)throw new Error(t('contribution.multipleMatches'));
      const existing=matches[0];const base=entryIdFromName(item.name,item.kind);
      const id=latest.entries.some(row=>row.entry.id===base)?`${base.slice(0,60)}-${item.id}`:base;
      const value=existing?.entry??{...emptyEntry(),id,kind:item.kind,translations:{[item.language]:{label:item.name,aliases:[]}}};
      let saved:{entry:CatalogueEntry;revision:number};
      if(existing){
        await api(`/api/admin/contributions/${item.id}`,{method:'PATCH',body:JSON.stringify({status:'resolved',entryId:existing.entry.id})});
        saved=existing;setEntry(existing.entry);setRevision(existing.revision);setDirty(false);refreshContributions();
      }else saved=await persistEntry(value,0,item.id);
      setLanguage(Object.keys(saved.entry.translations)[0]);setTab('catalogue');
      if(generate && saved.entry.status==='draft' && !saved.entry.image)await generateImage(saved);
      else notify(existing ? t('contribution.linked') : t('contribution.created'));
    });
  }

  function acceptPhoto(item:Contribution,target:{id:string;revision:number}|null) {
    const hash = item.photo_hash;
    if (!hash || item.photo_status !== 'pending' || item.kind !== 'tool') return;
    if (dirty && !window.confirm(t('common.discardChanges'))) return;
    void run(async () => {
      const latest = await refresh();
      const existing = target ? latest.entries.find(row => row.entry.id === target.id) : undefined;
      if (target && (!existing || existing.revision !== target.revision || existing.entry.kind !== 'tool' || existing.entry.image || existing.entry.status !== 'draft')) {
        throw new Error(t('photo.entryChanged'));
      }
      if (!target && latest.entries.some(row => row.entry.kind === 'tool' && matchesContribution(row.entry, item.name))) {
        throw new Error(t('photo.entryExists'));
      }
      const base = entryIdFromName(item.name, item.kind);
      const id = latest.entries.some(row => row.entry.id === base) ? `${base.slice(0,60)}-${item.id}` : base;
      const draft:CatalogueEntry = existing ? structuredClone(existing.entry) : {...emptyEntry(), kind:'tool', id, translations:{}};
      const translation = draft.translations[item.language];
      if (!translation) draft.translations[item.language] = {label:item.name,aliases:[]};
      else if (![translation.label, ...translation.aliases].some(name => normalizeToolName(name) === normalizeToolName(item.name))) translation.aliases.push(item.name);
      draft.status = 'draft';
      draft.image = {hash,provenance:'photo',source:'Contribution mobile',license:'Autorisation de diffusion dans le catalogue'};
      await persistEntry(draft, existing?.revision ?? 0, item.id);
      setLanguage(item.language);
      setTab('catalogue');
      notify(t('photo.accepted'));
    });
  }

  function change(patch: Partial<CatalogueEntry>) { setEntry(previous => ({ ...previous, ...patch })); setDirty(true); }
  function select(next: CatalogueEntry, version: number) {
    if (lock.current) return false;
    if (dirty && !window.confirm(t('common.discardChanges'))) return false;
    setEntry(structuredClone(next)); setRevision(version); setDirty(false); setLanguage(Object.keys(next.translations)[0] ?? 'fr'); setError(''); return true;
  }
  useEffect(() => {
    if (!dirty) return;
    const listener = (event: BeforeUnloadEvent) => { event.preventDefault(); };
    window.addEventListener('beforeunload', listener);
    return () => window.removeEventListener('beforeunload', listener);
  }, [dirty]);
  useEffect(() => {
    let active = true; let objectUrl = '';
    setPreview('');
    if (entry.image) {
      fetch(`/media/${entry.image.hash}.png`, { credentials: 'same-origin' })
        .then(result => { if (!result.ok) throw new Error(); return result.blob(); })
        .then(blob => { if (active) { objectUrl = URL.createObjectURL(blob); setPreview(objectUrl); } })
        .catch(() => { if (active) setError(t('editor.previewUnavailable')); });
    }
    return () => { active = false; if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [entry.image?.hash]);

  const translation = entry.translations[language] ?? { label: '', aliases: [] };
  const updateTranslation = (patch: Partial<typeof translation>) => change({ translations: { ...entry.translations, [language]: { ...translation, ...patch } } });
  const filtered = data?.entries.filter(item => JSON.stringify(item.entry.translations).toLocaleLowerCase().includes(query.toLocaleLowerCase()) || item.entry.id.includes(query)) ?? [];
  const viewTitle = t(views[tab]);
  const languageLabel = (code: string) => code === 'und' ? t('editor.noLanguage') : code.toUpperCase();
  const entryName = (value: CatalogueEntry) => value.translations[lang]?.label ?? value.translations.fr?.label ?? Object.values(value.translations)[0]?.label;
  const navItem = (key: Tab, label: string, Icon: typeof Database, onClick: () => void, extra?: React.ReactNode) => <button type="button" className="nav-item" title={collapsed ? label : undefined} aria-label={label} aria-current={tab === key ? 'page' : undefined} onClick={onClick}><Icon size={17} aria-hidden="true"/><span className="nav-label">{label}</span>{extra}</button>;
  return <div className={`console ${collapsed ? 'is-collapsed' : ''}`} inert={busy} aria-busy={busy}><header className="topbar"><nav className="breadcrumb" aria-label={t('nav.breadcrumb')}><img className="brand-logo" src="/logo.png" alt="" width={22} height={22}/><span className="crumb">Mealie</span><span className="crumb-sep" aria-hidden="true">/</span><span className="crumb">{t('nav.catalogueCrumb')}</span><span className="crumb-sep" aria-hidden="true">/</span><span className="crumb crumb-current" aria-current="page">{viewTitle}</span></nav></header>
    <aside className="sidebar"><button type="button" className="sidebar-toggle" aria-label={collapsed ? t('nav.expand') : t('nav.collapse')} aria-expanded={!collapsed} title={collapsed ? t('nav.expand') : t('nav.collapse')} onClick={() => setCollapsed(value => !value)}>{collapsed ? <ChevronRight size={14} aria-hidden="true"/> : <ChevronLeft size={14} aria-hidden="true"/>}</button>
      <nav aria-label={t('nav.sections')}>
        {navItem('usage', t('nav.usage'), LayoutDashboard, () => setTab('usage'))}
        {navItem('catalogue', t('nav.catalogue'), Database, () => setTab('catalogue'))}
        {navItem('contributions', t('nav.contributions'), Inbox, () => { refreshContributions(); setTab('contributions'); }, (contributionCountError || !!contributionCounts?.pending) && <span className="contribution-count" aria-label={contributionCountError ? t('nav.countUnavailable') : t('nav.pendingCount', { count: contributionCounts!.pending })}>{contributionCountError ? '?' : contributionCounts!.pending > 99 ? '99+' : contributionCounts!.pending}</span>)}
      </nav>
      <div className="sidebar-footer">{navItem('settings', t('nav.settings'), Settings, () => setTab('settings'))}{navItem('account', email, CircleUser, () => setTab('account'))}</div>
    </aside><main className="main-content"><div className="page-heading"><div className="page-title"><h1>{viewTitle}</h1></div>
</div>

      {error && <p role="alert" className="error notice">{error}</p>}
      <div className="tab-view" key={tab}>
      {tab === 'settings' && <div className="settings-stack"><section className="panel language-panel"><h2>{t('language.switch')}</h2><LanguageSwitch/></section><SettingsPanel api={api}/><NotificationsPanel api={api}/><UpstreamImportPanel api={api} onChanged={() => { void refresh().catch(() => setError(t('catalogue.unavailable'))); }}/></div>}
      {tab === 'account' && <section className="panel account-panel"><p className="account-email">{email}</p><div className="account-actions"><Button variant="outline" onClick={() => { if (!dirty || window.confirm(t('common.discardChanges'))) void run(async () => { await authRequest('logout'); loggedOut(); }); }}>{t('account.logout')}</Button><Button variant="outline" onClick={() => { if (window.confirm(t('account.logoutAllConfirm'))) void run(async () => { await authRequest('logout-all'); loggedOut(); }); }}>{t('account.logoutAll')}</Button></div></section>}
      {tab === 'usage' && <DashboardPanel api={api} openTab={key => setTab(key)}/>}
      {tab === 'catalogue' && !data && !error && <p aria-live="polite">{t('dashboard.loading')}</p>}
      {tab === 'catalogue' && data && <div className="workspace"><aside className="catalogue-list"><div className="search"><Search size={18}/><Input aria-label={t('catalogue.searchLabel')} placeholder={t('catalogue.searchPlaceholder')} value={query} onChange={event => setQuery(event.target.value)}/></div>
        <Button variant="outline" className="wide" onClick={() => select(emptyEntry(), 0)}>{t('catalogue.newEntry')}</Button>
        <p className="muted">{t('catalogue.count', { count: filtered.length })}</p><div className="entry-list">{filtered.map(item => <Button variant="outline" key={item.entry.id} aria-pressed={item.entry.id === entry.id} onClick={() => select(item.entry, item.revision)}>
          {/* Lazy, browser-cached thumbnails: only the rows scrolled into view are fetched. */}
          <span className="entry-thumb" aria-hidden="true">{item.entry.image && <img src={`/media/${item.entry.image.hash}.png`} alt="" width={36} height={36} loading="lazy" decoding="async" onError={event => { event.currentTarget.hidden = true; }}/>}</span>
          <span className="entry-text"><span>{entryName(item.entry)}</span>{(item.entry.status === 'draft' || !item.entry.image) && <small className="entry-flag">{[item.entry.status === 'draft' ? t('status.draft') : '', !item.entry.image ? t('catalogue.imageMissing') : ''].filter(Boolean).join(' · ')}</small>}</span>
        </Button>)}</div></aside>
        <form className="editor" onSubmit={event => { event.preventDefault(); if (changed) return; void run(async () => {
          const saved=await persistEntry({...entry,status:entry.image?'ready':'draft'},revision);
          if (saved.publishError) setError(t('editor.notPublished',{reason:saved.publishError}));
          else notify(!saved.published ? t(saved.resolvedContributions ? 'editor.savedDraftResolved' : 'editor.savedDraft') : saved.resolvedContributions ? t('editor.savedResolved') : t('editor.saved'));
        }); }}><div className="editor-heading"><h2>{revision ? entryName(entry) ?? entry.id : t('catalogue.newEntry')}</h2>{(dirty || revision > 0) && <Badge variant={dirty ? 'warning' : 'default'}>{dirty ? t('editor.unsaved') : t('editor.revision', { revision })}</Badge>}</div>
          <section className="image-section"><div className="image-preview">{preview ? <img src={preview} alt={entry.kind==='tool'?t('editor.previewTool'):t('editor.previewFood')}/> : <ImagePlus size={42}/>}</div><div><h3>{t('editor.illustration')}</h3><p className="muted">{t('editor.imageHint')}</p>
            {selectedId && !busy && <GenerationStatus tracking={tracking} changed={changed} reload={() => {
              if (incoming && select(incoming.entry, incoming.revision)) setData(previous => previous && ({
                ...previous, entries: previous.entries.map(row => row.entry.id === selectedId ? incoming : row),
              }));
            }}/>}
            <label className="upload-button">{t('editor.choosePng')}<input type="file" className="visually-hidden" accept="image/png" disabled={busy} onChange={event => { const file = event.target.files?.[0]; if (!file) return; void run(async () => {
              const prepared = await prepareImage(file, t);
              const result = z.object({ hash: z.string() }).parse(await (await api('/api/admin/images', { method: 'POST', headers: { 'Content-Type': 'image/png' }, body: prepared })).json());
              const provenance = entry.image?.provenance ?? 'photo';
              change({ image: { hash: result.hash, provenance, source: entry.image?.source ?? '', license: defaultLicenses[provenance] } });
            }); event.target.value = ''; }}/></label><Button type="button" variant="outline" size="sm" disabled={busy || tracking.blocked} onClick={requestImage}>
              {sending ? t('generation.sending') : tracking.job?.phase === 'failed' ? t('generation.retry') : entry.image ? t('editor.regenerateImage') : t('editor.generateImage')}
            </Button></div></section>
          <div className="columns"><label>{t('editor.id')}<Input value={entry.id} disabled={revision > 0} placeholder={t('editor.idPlaceholder')} pattern="[a-z][a-z0-9-]{1,79}" onChange={event => change({ id: event.target.value })}/></label>
            <div className="kind-field" role="group" aria-labelledby="kind-label"><span id="kind-label">{t('editor.kind')}</span><div className="kind-toggle">{(['food', 'tool'] as const).map(kind => { const Icon = kindIcons[kind]; return <button type="button" key={kind} aria-pressed={entry.kind === kind} onClick={() => { if (entry.kind !== kind) change({ kind }); }}><Icon size={17} aria-hidden="true"/>{t(kindLabels[kind])}</button>; })}</div></div></div>
          <section><h3><Globe size={19}/> {t('editor.names')}</h3><div className="language-tabs">{Object.keys(entry.translations).map(code => <Button variant="outline" type="button" key={code} aria-pressed={language === code} onClick={() => setLanguage(code)}>{languageLabel(code)}</Button>)}
            <Input aria-label={t('editor.languageCodeLabel')} placeholder="es" maxLength={6} value={languageDraft} onChange={event => setLanguageDraft(event.target.value)}/><Button variant="outline" type="button" onClick={() => {
              if (!/^[a-z]{2,3}(?:-[A-Z]{2})?$/.test(languageDraft)) { setError(t('editor.languageCodeInvalid')); return; }
              change({ translations: { ...entry.translations, [languageDraft]: entry.translations[languageDraft] ?? { label: '', aliases: [] } } }); setLanguage(languageDraft); setLanguageDraft('');
            }} aria-label={t('editor.addLanguage')}><Plus size={18}/></Button></div>
            <label>{t('editor.displayName', { language: languageLabel(language) })}<Input value={translation.label} onChange={event => updateTranslation({ label: event.target.value })} maxLength={120}/></label>
            <label>{t('editor.aliases')}<textarea rows={4} value={translation.aliases.join('\n')} onChange={event => updateTranslation({ aliases: event.target.value.split('\n') })}/></label></section>

          {entry.image && <section><label>{t('editor.provenance')}<select value={entry.image.provenance} onChange={event => { const provenance = z.enum(['photo', 'ai', 'illustration']).parse(event.target.value); change({ image: { ...entry.image!, provenance, license: defaultLicenses[provenance] } }); }}>{(['photo', 'ai', 'illustration'] as const).map(value => <option key={value} value={value}>{t(provenanceKeys[value])}</option>)}</select></label>
            <label>{t('editor.source')}<Input required maxLength={500} value={entry.image.source} onChange={event => change({ image: { ...entry.image!, source: event.target.value } })}/></label>
</section>}
          <footer className="editor-footer">{revision > 0 ? <Button type="button" variant="outline" className="danger" disabled={busy} onClick={() => { if (window.confirm(t('editor.deleteConfirm', { name: entryName(entry) ?? entry.id }))) void run(async () => {
            const result = z.object({ publishError: z.string().optional() }).parse(await (await api(`/api/admin/entries/${entry.id}?revision=${revision}`, { method: 'DELETE' })).json());
            setData(previous => previous ? { ...previous, entries: previous.entries.filter(row => row.entry.id !== entry.id) } : previous);
            setEntry(emptyEntry()); setRevision(0); setDirty(false); setLanguage('fr');
            if (result.publishError) setError(t('editor.notPublished', { reason: result.publishError })); else notify(t('editor.deleted'));
          }); }}>{t('editor.delete')}</Button> : <span/>}<Button disabled={busy || changed} className="primary">{busy ? t('common.working') : t('common.save')}</Button></footer>
        </form></div>}
      {tab === 'contributions' && <ContributionsPanel api={api} busy={busy} onAcceptPhoto={acceptPhoto} counts={contributionCountError?null:contributionCounts} refresh={`${contributionPulse}:${JSON.stringify(contributionCounts)}`} onRefresh={refreshContributions} onCreate={createFromContribution} onStatus={(item,status)=>void run(async()=>{await api(`/api/admin/contributions/${item.id}`,{method:'PATCH',body:JSON.stringify({status})});refreshContributions();})} onOpen={id=>{void refresh().then(latest=>{const row=latest.entries.find(row=>row.entry.id===id);if(row && select(row.entry,row.revision))setTab('catalogue');}).catch(()=>setError(t('catalogue.entryUnavailable')));}}/>}
      </div>
    </main></div>;
}

createRoot(document.getElementById('root')!).render(<I18nProvider><ToastProvider><AdminLogin>{(email, loggedOut) => <App email={email} loggedOut={loggedOut}/>}</AdminLogin></ToastProvider></I18nProvider>);
