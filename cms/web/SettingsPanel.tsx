import { useEffect, useState } from 'react';
import { z } from 'zod';
import { Button } from './ui/button';
import { RelayHelp } from './RelayHelp';
import { Input } from './ui/input';
import { useToast } from './toast';
import { defaultSettings, settingsSchema, type Settings } from '../src/generation';
import { availableModelsSchema } from '../src/analysis-contract';
import { analysisEngines, apiEngine, apiImageEngine, imageEngines, type AnalysisEngine, type ImageEngine, type Runner } from '../src/execution';
import { useLang, useT } from './i18n';
import type { MessageKey } from './locales/fr';

type KeyProvider = 'openai' | 'anthropic' | 'gemini';
type Models = z.infer<typeof availableModelsSchema>;
const runnerSchema = z.enum(['cms', 'server', 'pc']);
const keyStatusSchema = z.object({ configured: z.boolean(), updatedAt: z.string().nullable() });
const keysSchema = z.object({ openai: keyStatusSchema, anthropic: keyStatusSchema, gemini: keyStatusSchema });
const modelsResponse = z.object({ models: availableModelsSchema });
const keyProviders = [{ id: 'openai', name: 'OpenAI', placeholder: 'sk-…' }, { id: 'anthropic', name: 'Anthropic', placeholder: 'sk-ant-…' }, { id: 'gemini', name: 'Gemini', placeholder: 'AIza…' }] as const satisfies readonly { id: KeyProvider; name: string; placeholder: string }[];
const runnerLabels = { cms: 'dashboard.runnerCms', server: 'dashboard.runnerServer', pc: 'dashboard.runnerPc' } satisfies Record<Runner, MessageKey>;
const engineLabels = { codex: 'settings.engine.codex', claude: 'settings.engine.claude', grok: 'settings.engine.grok', openai: 'settings.engine.openai', anthropic: 'settings.engine.anthropic', gemini: 'settings.engine.gemini' } satisfies Record<AnalysisEngine, MessageKey>;
const effortLabels = { low: 'settings.effort.low', medium: 'settings.effort.medium', high: 'settings.effort.high' } satisfies Record<'low' | 'medium' | 'high', MessageKey>;
/** A relay announces Codex and Claude Code models together; each CLI engine shows its own. */
/** Which local CLI runs a model the relay announced: Claude and Grok models carry their prefix, the rest are Codex. */
const cliEngine = (id: string) => id.startsWith('claude-') ? 'claude' : id.startsWith('grok-') ? 'grok' : 'codex';

export function SettingsPanel({ api }: { api: (path: string, options?: RequestInit) => Promise<Response> }) {
  const [value, setValue] = useState<Settings>(defaultSettings);
  const [revision, setRevision] = useState<number | null>(null);
  const [savedAnalysisRunner, setSavedAnalysisRunner] = useState<Runner | null>(null);
  const [runners, setRunners] = useState<Runner[]>([]);
  const [busy, setBusy] = useState(false);
  const notify = useToast();
  const t = useT();
  const { lang } = useLang();
  const [error, setError] = useState('');
  const [reloads, setReloads] = useState(0);
  const [analysisModels, setAnalysisModels] = useState<Models>([]);
  const [analysisModelsError, setAnalysisModelsError] = useState('');
  const [imageModels, setImageModels] = useState<Models>([]);
  const [imageModelsError, setImageModelsError] = useState('');
  const [keys, setKeys] = useState<z.infer<typeof keysSchema> | null>(null);
  const [keyDrafts, setKeyDrafts] = useState<Record<KeyProvider, string>>({ openai: '', anthropic: '', gemini: '' });
  const [replacing, setReplacing] = useState<KeyProvider | null>(null);
  const analysisApi = apiEngine(value.analysisProvider) ? value.analysisProvider : null;
  const imageApi = apiImageEngine(value.imageProvider) ? value.imageProvider : null;
  const failureText = <T,>(failure: T, fallback: MessageKey) => failure instanceof Error && failure.message ? failure.message : t(fallback);

  async function loadKeys() {
    try { setKeys(keysSchema.parse(await (await api('/api/admin/provider-keys')).json())); } catch { setKeys(null); }
  }
  async function saveKey(provider: KeyProvider, apiKey: string | null) {
    setBusy(true); setError('');
    try {
      await api('/api/admin/provider-keys', { method: 'PUT', body: JSON.stringify({ provider, apiKey }) });
      setKeyDrafts(drafts => ({ ...drafts, [provider]: '' })); setReplacing(null);
      notify(apiKey ? t('settings.keySaved') : t('settings.keyDeleted'));
      await loadKeys();
    } catch (failure) { setError(failureText(failure, 'settings.keyRefused')); } finally { setBusy(false); }
  }
  async function load() {
    setBusy(true); setError('');
    try {
      const result = z.object({ revision: z.number(), settings: settingsSchema, availableRunners: z.array(runnerSchema) }).parse(await (await api('/api/admin/settings')).json());
      setValue(result.settings); setRevision(result.revision); setSavedAnalysisRunner(result.settings.analysisRunner); setRunners(result.availableRunners);
    } catch { setError(t('settings.unavailable')); } finally { setBusy(false); setReloads(count => count + 1); }
  }
  useEffect(() => { void load(); void loadKeys(); }, []);

  // Executor models are those of the saved place; a place chosen but not saved yet offers Automatique only.
  const analysisKey = analysisApi ? keys?.[analysisApi] : null;
  useEffect(() => {
    let current = true;
    setAnalysisModels([]); setAnalysisModelsError('');
    if (savedAnalysisRunner === null) return;
    const engine = value.analysisProvider;
    const path = analysisApi ? (analysisKey?.configured ? `/api/admin/analysis-models?provider=${analysisApi}` : null)
      : savedAnalysisRunner === value.analysisRunner ? '/api/admin/analysis-models' : null;
    if (path) void api(path).then(response => response.json()).then(result => {
      const models = modelsResponse.parse(result).models;
      if (current) setAnalysisModels(engine === 'codex' || engine === 'claude' || engine === 'grok' ? models.filter(model => cliEngine(model.id) === engine) : models);
    }).catch(failure => { if (current) setAnalysisModelsError(failureText(failure, 'settings.modelsUnavailable')); });
    return () => { current = false; };
  }, [value.analysisProvider, value.analysisRunner, savedAnalysisRunner, analysisKey?.configured, analysisKey?.updatedAt, reloads]);

  const imageKey = imageApi ? keys?.[imageApi] : null;
  useEffect(() => {
    let current = true;
    setImageModels([]); setImageModelsError('');
    if (revision !== null && imageApi && imageKey?.configured) void api(`/api/admin/image-models?provider=${imageApi}`).then(response => response.json()).then(result => {
      if (current) setImageModels(modelsResponse.parse(result).models);
    }).catch(failure => { if (current) setImageModelsError(failureText(failure, 'settings.modelsUnavailable')); });
    return () => { current = false; };
  }, [imageApi, imageKey?.configured, imageKey?.updatedAt, revision === null, reloads]);

  const placeOptions = (selected: Runner) => (runners.includes(selected) ? runners : [...runners, selected]).map(runner => <option key={runner} value={runner}>{t(runnerLabels[runner])}</option>);
  const setAnalysisRunner = (runner: Runner) => {
    const engines = analysisEngines(runner);
    setValue({ ...value, analysisRunner: runner, analysisProvider: engines.includes(value.analysisProvider) ? value.analysisProvider : engines[0], analysisModel: '' });
  };
  const setImageRunner = (runner: Runner) => {
    const engines = imageEngines(runner);
    setValue({ ...value, imageRunner: runner, imageProvider: engines.includes(value.imageProvider) ? value.imageProvider : engines[0], imageModel: '' });
  };
  const savedModel = (model: string, list: Models, label: string) => model && !list.some(item => item.id === model) ? <option value={model}>{label}</option> : null;

  return <form className="panel settings-panel" onSubmit={event => { event.preventDefault(); if (busy || revision === null) return; setBusy(true); setError('');
    void api('/api/admin/settings', { method: 'PUT', body: JSON.stringify({ revision, settings: value }) }).then(response => response.json()).then(result => {
      const saved = z.object({ revision: z.number(), settings: settingsSchema }).parse(result); setValue(saved.settings); setRevision(saved.revision); setSavedAnalysisRunner(saved.settings.analysisRunner); notify(t('settings.saved'));
    }).catch(failure => setError(failureText(failure, 'common.saveFailed'))).finally(() => setBusy(false));
  }}>
    <h2>{t('settings.title')}</h2>
    <RelayHelp api={api}/>
    {error && <p className="error" role="alert">{error}</p>}
    <fieldset disabled={busy || revision === null}><legend>{t('settings.analysis')}</legend>
      <label>{t('settings.runner')}<select value={value.analysisRunner} onChange={event => setAnalysisRunner(runnerSchema.parse(event.target.value))}>{placeOptions(value.analysisRunner)}</select></label>
      <label>{t('settings.engine')}<select value={value.analysisProvider} onChange={event => setValue({ ...value, analysisProvider: z.enum(['codex', 'claude', 'grok', 'openai', 'anthropic', 'gemini']).parse(event.target.value), analysisModel: '' })}>{analysisEngines(value.analysisRunner).map(engine => <option key={engine} value={engine}>{t(engineLabels[engine])}</option>)}</select></label>
      <label>{t('settings.model')}<select required={!!analysisApi} value={value.analysisModel} onChange={event => setValue({ ...value, analysisModel: event.target.value })}>
        {analysisApi ? <option value="" disabled>{t('settings.chooseModel')}</option> : <option value="">{t('settings.modelAuto')}</option>}
        {analysisModels.map(model => <option key={model.id} value={model.id}>{model.label}</option>)}
        {savedModel(value.analysisModel, analysisModels, analysisApi ? value.analysisModel : t('settings.modelToCheck', { model: value.analysisModel }))}
      </select></label>
      {analysisModelsError && <p className="error">{analysisModelsError}</p>}
      {!analysisApi && <label>{t('settings.effort')}<select value={value.analysisEffort} onChange={event => setValue({ ...value, analysisEffort: z.enum(['low', 'medium', 'high']).parse(event.target.value) })}>{(['low', 'medium', 'high'] as const).map(effort => <option key={effort} value={effort}>{t(effortLabels[effort])}</option>)}</select></label>}
    </fieldset>
    <fieldset disabled={busy || revision === null}><legend>{t('settings.images')}</legend>
      <label>{t('settings.runner')}<select value={value.imageRunner} onChange={event => setImageRunner(runnerSchema.parse(event.target.value))}>{placeOptions(value.imageRunner)}</select></label>
      <label>{t('settings.engine')}<select value={value.imageProvider} onChange={event => setValue({ ...value, imageProvider: z.enum(['codex', 'grok', 'openai', 'gemini']).parse(event.target.value), imageModel: '' })}>{imageEngines(value.imageRunner).map((engine: ImageEngine) => <option key={engine} value={engine}>{t(engineLabels[engine])}</option>)}</select></label>
      <label>{t('settings.model')}<select required={!!imageApi} value={value.imageModel} onChange={event => setValue({ ...value, imageModel: event.target.value })}>
        {imageApi ? <option value="" disabled>{t('settings.chooseModel')}</option> : <option value="">{t('settings.modelAuto')}</option>}
        {imageModels.map(model => <option key={model.id} value={model.id}>{model.label}</option>)}
        {savedModel(value.imageModel, imageModels, value.imageModel)}
      </select></label>
      {imageModelsError && <p className="error">{imageModelsError}</p>}
      <label className="checkbox-label"><input type="checkbox" role="switch" checked={value.automaticGeneration} onChange={event => setValue({ ...value, automaticGeneration: event.target.checked })}/>{t('settings.automatic')}</label>
      <label>{t('settings.style')}<textarea rows={6} required minLength={20} maxLength={2000} value={value.style} onChange={event => setValue({ ...value, style: event.target.value })}/></label>
    </fieldset>
    <fieldset disabled={busy}><legend>{t('settings.keys')}</legend>
      {keyProviders.map(provider => {
        const status = keys?.[provider.id], editing = !status?.configured || replacing === provider.id, draft = keyDrafts[provider.id];
        const submit = () => { if (draft.length >= 20) void saveKey(provider.id, draft); };
        return <div key={provider.id} className="key-row"><span id={`key-${provider.id}`}>{provider.name}</span><div className="key-field">
          {status?.configured && !editing && <span className="key-status">{t('settings.keySavedOn', { date: new Date(status.updatedAt ?? '').toLocaleDateString(lang, { day: 'numeric', month: 'short', year: 'numeric' }) })}</span>}
          {editing && <Input type="password" autoComplete="off" spellCheck={false} aria-labelledby={`key-${provider.id}`} placeholder={provider.placeholder} value={draft}
            onChange={event => { const next = event.target.value.trim(); setKeyDrafts(drafts => ({ ...drafts, [provider.id]: next })); }}
            onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); submit(); } }}/>}
          {editing && <Button type="button" disabled={busy || draft.length < 20} onClick={submit}>{t('settings.saveKey')}</Button>}
          {editing && status?.configured && <Button type="button" variant="outline" onClick={() => { setReplacing(null); setKeyDrafts(drafts => ({ ...drafts, [provider.id]: '' })); }}>{t('settings.cancelReplace')}</Button>}
          {!editing && <Button type="button" variant="outline" onClick={() => setReplacing(provider.id)}>{t('settings.replaceKey')}</Button>}
          {!editing && <Button type="button" variant="outline" onClick={() => { if (window.confirm(t('settings.deleteKeyConfirm', { provider: provider.name }))) void saveKey(provider.id, null); }}>{t('settings.deleteKey')}</Button>}
        </div></div>;
      })}
    </fieldset>
    <fieldset disabled={busy || revision === null}><legend>{t('settings.contributions')}</legend><label className="checkbox-label"><input type="checkbox" role="switch" checked={value.acceptContributions} onChange={event => setValue({ ...value, acceptContributions: event.target.checked })}/>{t('settings.acceptContributions')}</label></fieldset>
    <div className="actions"><Button type="button" variant="outline" disabled={busy} onClick={() => { void load(); void loadKeys(); }}>{t('settings.reload')}</Button><Button type="submit" disabled={busy || revision === null}>{busy ? t('common.working') : t('settings.save')}</Button></div>
  </form>;
}
