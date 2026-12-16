import { useEffect, useRef, useState } from 'react';
import { Text } from 'react-native';
import { useTranslation } from 'react-i18next';
import { AppAlert } from '../../lib/appAlert';
import { discoverModels, type ModelResult } from '../../lib/imageGeneration/modelCatalog';
import { IMAGE_PROVIDERS, providerNeeds, type ImageProvider } from '../../lib/imageGeneration/providers';
import { imageGeneration, listModelsFor, savedModelCatalog, useImageGeneration } from '../../lib/imageGeneration/runtime';
import { validEndpoint, type ImageGenerationSettings as Settings } from '../../lib/imageGeneration/settingsStore';
import { useThemedStyles } from '../../theme';
import ActionButton from '../ActionButton';
import { ApiCredentialRow, ApiCredentialSheet } from './ApiCredential';
import SettingsRow from './SettingsRow';
import { Card } from '../controls/Card';
import DelayedSpinner from '../DelayedSpinner';
import FormDialog from '../FormDialog';
import FormField from '../FormField';
import { HouseholdChoice, SettingsToggle, householdStyles } from './HouseholdControls';

type ProviderChoice = ImageProvider | 'off';
const PROVIDER_NAMES = {
  openai: 'OpenAI', azure: 'Azure OpenAI', google: 'Google AI', ollama: 'Ollama', 'lm-studio': 'LM Studio',
} satisfies Record<Exclude<ImageProvider, 'generic-openai'>, string>;
const ENDPOINT_EXAMPLES = {
  openai: '', google: '', azure: 'https://…openai.azure.com', ollama: 'http://192.168.1.10:11434',
  'lm-studio': 'http://192.168.1.10:1234', 'generic-openai': 'https://…/v1',
} satisfies Record<ImageProvider, string>;
type ModelList = { status: 'idle' | 'loading' } | ModelResult;

/** Settings → Image generation: the provider, its key and model, and drawing new recipes' photos on their own. */
export default function ImageGenerationSettings({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation();
  const styles = useThemedStyles(householdStyles);
  const { loaded, settings, hasKey } = useImageGeneration();
  const [draft, setDraft] = useState<Settings>(settings);
  const [keyDraft, setKeyDraft] = useState('');
  const [keyDetails, setKeyDetails] = useState(false);
  const [replacingKey, setReplacingKey] = useState(false);
  const [models, setModels] = useState<ModelList>(() => savedModelCatalog.peek(imageGeneration.getState()) ?? { status: 'idle' });
  const [saving, setSaving] = useState(false);
  const seeded = useRef(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (loaded && !seeded.current) { seeded.current = true; setDraft(settings); }
  }, [loaded, settings]);

  const { provider, endpoint } = draft;
  const needs = provider ? providerNeeds[provider] : null;
  const savedKeyApplies = hasKey && provider === settings.provider && endpoint.trim() === settings.endpoint.trim();
  const useSavedKey = savedKeyApplies && !replacingKey;
  const key = useSavedKey ? null : keyDraft.trim();
  const reasonText = (reason: string) => t(`imageGeneration.errors.${reason}`);
  const providerLabel = (choice: ProviderChoice) => choice === 'off' ? t('settings.imageGeneration.off')
    : choice === 'generic-openai' ? t('settings.imageGeneration.generic') : PROVIDER_NAMES[choice];
  const options = (['off', ...IMAGE_PROVIDERS] as const).map(key => ({ key, label: providerLabel(key) }));

  const endpointOk = !needs?.endpoint || validEndpoint(draft.endpoint);
  const keyOptional = needs?.key === 'optional' && !(savedKeyApplies && replacingKey);
  const canList = loaded && provider !== null && endpointOk && (keyOptional || key !== '');
  const savedConfiguration = provider === settings.provider && endpoint.trim() === settings.endpoint.trim() &&
    !replacingKey && !keyDraft.trim() && Boolean(settings.model);
  // A slow first request must not push the auto option down after the transition.
  // Show the stored choice immediately, but do not save until discovery validates it.
  const preview = savedConfiguration && (models.status === 'idle' || models.status === 'loading');
  const choices = models.status === 'ready' ? models.models : preview ? [settings.model] : [];
  const selected = choices.includes(draft.model) ? draft.model : '';
  const manual = needs?.endpoint && (models.status === 'ready' && !choices.length ||
    models.status === 'failed' && models.reason === 'model');
  const hasModel = Boolean(canList && (manual ? draft.model.trim() : selected));
  const canSave = loaded && !saving && (!provider || (hasModel && !preview));

  useEffect(() => {
    if (!canList || !provider) return;
    const controller = new AbortController();
    const { signal } = controller;
    const accept = (result: ModelResult) => { if (!signal.aborted) setModels(result); };
    if (savedConfiguration) {
      const current = imageGeneration.getState();
      const request = savedModelCatalog.preload(current, attempt > 0);
      if (request) {
        setModels(savedModelCatalog.peek(current) ?? { status: 'loading' });
        void request.then(accept);
        return () => controller.abort();
      }
    }
    setModels({ status: 'loading' });
    // Debounce only while typing. A draft never enters the shared cache.
    const timer = setTimeout(() => {
      void discoverModels(listModelsFor({ provider, endpoint: endpoint.trim(), model: '' }, key, signal)).then(accept);
    }, 600);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [canList, provider, endpoint, key, attempt, savedConfiguration]);

  const change = (patch: Partial<Settings>) => setDraft(previous => ({ ...previous, ...patch }));
  const resetModels = () => {
    setModels({ status: 'idle' });
    change({ model: '' });
  };
  const chooseProvider = (choice: ProviderChoice) => {
    const next = choice === 'off' ? null : choice;
    if (next === provider) return;
    resetModels();
    change({ provider: next, endpoint: next === settings.provider ? settings.endpoint : '' });
    setKeyDraft(''); setReplacingKey(false);
  };

  const keyStatus = models.status === 'ready' ? t('settings.imageGeneration.active')
    : models.status === 'failed' && models.reason === 'key' ? t('settings.imageGeneration.rejected')
    : t('settings.imageGeneration.saved');

  const removeKey = () => {
    AppAlert.alert(t('settings.imageGeneration.removeKeyTitle'), t('settings.imageGeneration.removeKeyMessage'), [
      { text: t('common.cancel'), style: 'cancel' },
      { text: t('common.remove'), style: 'destructive', onPress: () => {
        setSaving(true);
        imageGeneration.removeKey().then(() => { setKeyDetails(false); resetModels(); })
          .catch(() => AppAlert.alert(t('common.error'), t('settings.preferencesSaveError')))
          .finally(() => setSaving(false));
      } },
    ]);
  };

  const save = async () => {
    if (!canSave) return;
    setSaving(true);
    try {
      await imageGeneration.saveSettings({ ...draft, endpoint: draft.endpoint.trim(), model: draft.model.trim() });
      if (provider && keyDraft.trim()) await imageGeneration.saveKey(keyDraft);
      onClose();
    } catch {
      AppAlert.alert(t('common.error'), t('settings.preferencesSaveError'));
    } finally {
      setSaving(false);
    }
  };

  return <FormDialog nativePickers belowSheet visible page title={t('settings.imageGeneration.title')} busy={saving} onClose={onClose}
    footer={<ActionButton primary label={t('common.save')} loading={saving} disabled={!canSave} onPress={() => { void save(); }} />}>
    {!loaded ? <DelayedSpinner /> : <>
      <HouseholdChoice label={t('settings.imageGeneration.provider')} grouped options={options} value={provider ?? 'off'}
        onChange={chooseProvider} disabled={saving} />
      {provider && needs ? <>
        {needs.endpoint ? <FormField label={t('settings.imageGeneration.endpoint')} value={draft.endpoint}
          placeholder={ENDPOINT_EXAMPLES[provider] || undefined} autoCapitalize="none" autoCorrect={false} keyboardType="url" textContentType="URL"
          isInvalid={draft.endpoint.trim().length > 0 && !endpointOk} isDisabled={saving}
          onChangeText={value => { resetModels(); setKeyDraft(''); change({ endpoint: value }); }} /> : null}
        {!useSavedKey ? <FormField label={t(keyOptional ? 'settings.imageGeneration.keyOptional' : 'settings.imageGeneration.key')}
          value={keyDraft} secureTextEntry autoCapitalize="none" autoCorrect={false} autoComplete="off" textContentType="password"
          isDisabled={saving} onChangeText={value => { if (value.trim() !== key) resetModels(); setKeyDraft(value); }} />
          : <Card>
            <ApiCredentialRow first title={t('settings.imageGeneration.key')} hint={providerLabel(provider) + ' · ••••••••'}
              status={keyStatus} busy={saving} onPress={() => setKeyDetails(true)} />
          </Card>}
        {useSavedKey && keyDetails && <ApiCredentialSheet title={t('settings.imageGeneration.key')} status={keyStatus}
          busy={saving} onClose={() => setKeyDetails(false)} removeLabel={t('common.remove')} onRemove={removeKey}
          confirm={{ label: t('settings.imageGeneration.replaceKey'), onPress: () => {
            setKeyDetails(false); resetModels(); setReplacingKey(true); setKeyDraft('');
          } }}>
          <SettingsRow label={t('settings.imageGeneration.provider')} value={providerLabel(provider)} />
          {settings.model ? <SettingsRow label={t('settings.imageGeneration.model')} value={settings.model} /> : null}
        </ApiCredentialSheet>}
        {canList && !preview && models.status === 'loading' ? <DelayedSpinner /> : null}
        {canList && (models.status === 'failed' || (models.status === 'ready' && !choices.length)) ? <>
          <Text accessibilityRole="alert" style={styles.error}>
            {models.status === 'failed' && !manual ? reasonText(models.reason) : t('settings.imageGeneration.noModels')}
          </Text>
          <ActionButton label={t('common.retry')} disabled={saving} onPress={() => setAttempt(n => n + 1)} />
        </> : null}
        {canList && choices.length ? <HouseholdChoice label={t('settings.imageGeneration.model')}
          grouped options={choices.map(id => ({ key: id, label: id }))} value={selected || t('settings.imageGeneration.chooseModel')}
          disabled={saving || preview} onChange={model => change({ model })} /> : null}
        {canList && manual ? <FormField label={t(provider === 'azure' ? 'settings.imageGeneration.deployment' : 'settings.imageGeneration.model')}
          value={draft.model} autoCapitalize="none" autoCorrect={false} isDisabled={saving} onChangeText={model => change({ model })} /> : null}
        {hasModel ? <Card>
          <SettingsToggle first label={t('settings.imageGeneration.auto')} checked={draft.auto} disabled={saving || preview}
            onChange={() => change({ auto: !draft.auto })} />
        </Card> : null}
      </> : null}
    </>}
  </FormDialog>;
}
