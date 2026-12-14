import { useEffect, useRef, useState } from 'react';
import { StyleSheet, Text } from 'react-native';
import { useTranslation } from 'react-i18next';
import ActionButton from '../ActionButton';
import FormDialog from '../FormDialog';
import FormField from '../FormField';
import { AppAlert } from '../../lib/appAlert';
import { useCatalogue } from '../../context/CatalogueContext';
import { normalizeCustomOrigin, probeCatalogue, type CatalogueSource } from '../../lib/catalogue/source';
import { type ThemeColors, spacing, typography, useThemedStyles } from '../../theme';

const PROBE_TIMEOUT_MS = 15_000;

/** Settings → Image source: the public bank or the user's own CMS. Closing discards the draft. */
export default function CatalogueSourceSettings({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation();
  const styles = useThemedStyles(createStyles);
  const { source, setSource } = useCatalogue();
  const [kind, setKind] = useState<CatalogueSource['kind']>(source.kind);
  const [address, setAddress] = useState(source.kind === 'custom' ? source.origin : '');
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const working = useRef(false);
  const mounted = useRef(true);
  const controller = useRef<AbortController | null>(null);
  useEffect(() => () => { mounted.current = false; controller.current?.abort(); }, []);

  const finish = async (next: CatalogueSource) => {
    try {
      await setSource(next);
      if (mounted.current) onClose();
    } catch {
      if (mounted.current) setError(t('settings.catalogueSource.saveFailed'));
    }
  };

  const confirmEmpty = (next: CatalogueSource) => new Promise<boolean>(resolve => {
    AppAlert.alert(t('settings.catalogueSource.emptyTitle'), t('settings.catalogueSource.emptyMessage'), [
      { text: t('common.cancel'), style: 'cancel', onPress: () => resolve(false) },
      { text: t('settings.catalogueSource.useAnyway'), onPress: () => resolve(true) },
    ], { onDismiss: () => resolve(false) });
  }).then(accepted => accepted ? finish(next) : undefined);

  const save = async () => {
    if (working.current) return;
    working.current = true;
    setBusy(true);
    setError(undefined);
    try {
      if (kind === 'public') { await finish({ kind: 'public' }); return; }
      const origin = normalizeCustomOrigin(address, __DEV__);
      if (!origin) { setError(t('settings.catalogueSource.invalid')); return; }
      const abort = new AbortController();
      controller.current = abort;
      const timer = setTimeout(() => abort.abort(), PROBE_TIMEOUT_MS);
      let entries: number;
      try {
        entries = (await probeCatalogue(origin, abort.signal)).entries;
      } catch {
        if (mounted.current) setError(t('settings.catalogueSource.unreachable'));
        return;
      } finally {
        clearTimeout(timer);
      }
      if (!mounted.current) return;
      const next: CatalogueSource = { kind: 'custom', origin };
      if (entries === 0) await confirmEmpty(next);
      else await finish(next);
    } finally {
      working.current = false;
      if (mounted.current) setBusy(false);
    }
  };

  return <FormDialog visible page title={t('settings.catalogueSource.title')} busy={busy} onClose={onClose}
    footer={<ActionButton label={t('settings.catalogueSource.save')} primary loading={busy} disabled={busy} onPress={() => { void save(); }} />}>
    <ActionButton label={t('settings.catalogueSource.public')} icon="images" selected={kind === 'public'} disabled={busy}
      onPress={() => { setKind('public'); setError(undefined); }} />
    <ActionButton label={t('settings.catalogueSource.custom')} icon="server" selected={kind === 'custom'} disabled={busy}
      onPress={() => { setKind('custom'); setError(undefined); }} />
    {kind === 'custom' && <FormField label={t('settings.catalogueSource.address')} value={address} isInvalid={Boolean(error)} isDisabled={busy}
      onChangeText={value => { setAddress(value); setError(undefined); }} placeholder="https://" keyboardType="url" textContentType="URL"
      autoCapitalize="none" autoCorrect={false} returnKeyType="done" onSubmitEditing={() => { void save(); }} />}
    {error ? <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={styles.error}>{error}</Text> : null}
  </FormDialog>;
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  error: { color: colors.error, fontSize: typography.size.sm, paddingHorizontal: spacing.xs },
});
