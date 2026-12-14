import { useEffect, useRef, useState } from 'react';
import { Image, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../../context/AuthContext';
import { useCatalogue } from '../../context/CatalogueContext';
import { usePhotoPicker } from '../../hooks/usePhotoPicker';
import type { ToolCoverage } from '../../lib/catalogue/toolPhotoCoverage';
import { foodPhotoOwner, MAX_TOOL_PHOTO_BYTES, useLocalToolPhoto, type ToolPhotoChange } from '../../lib/catalogue/localToolPhoto';
import type { PhotoKind } from '../../../shared/catalogue-contract/photoCatalogue';
import { corners, spacing, useThemedStyles, type ThemeColors } from '../../theme';
import ActionButton from '../ActionButton';
import AppCard from '../AppCard';
import CataloguePhoto from '../CataloguePhoto';

interface Props {
  /** Tools by default; foods keep their personal photo under the food ID. */
  kind?: PhotoKind;
  name: string; toolId?: string; disabled: boolean; change: ToolPhotoChange | undefined; coverage: ToolCoverage;
  onChange: (change: ToolPhotoChange | undefined) => void;
}

export default function ToolPhotoField({ kind = 'tool', name, toolId, disabled, change, coverage, onChange }: Props) {
  const { t } = useTranslation();
  const { origin, refresh } = useCatalogue();
  const { serverUrl, user } = useAuth();
  const styles = useThemedStyles(createStyles);
  const existing = useLocalToolPhoto(serverUrl, user?.id, kind === 'food' && toolId ? foodPhotoOwner(toolId) : toolId);
  const title = t(kind === 'food' ? 'nativeAdmin.foodPhoto' : 'nativeAdmin.toolPhoto');
  const pickPhoto = usePhotoPicker(0.85);
  const pending = useRef(false);
  const mounted = useRef(false);
  const [picking, setPicking] = useState(false);
  const [error, setError] = useState(false);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const preview = change === undefined ? existing : change?.uri;
  async function pick() {
    if (disabled || pending.current || coverage !== 'missing') return;
    pending.current = true; setPicking(true); setError(false);
    try {
      const asset = await pickPhoto();
      if (!asset || !mounted.current) return;
      const extension = asset.uri.match(/\.([a-z0-9]+)$/i)?.[1] ?? asset.mimeType?.split('/')[1] ?? '';
      if (!/^(jpe?g|png|webp|gif|heic|heif)$/i.test(extension) || (asset.size ?? 0) > MAX_TOOL_PHOTO_BYTES) {
        setError(true); return;
      }
      onChange({ uri: asset.uri, extension: extension.toLowerCase() });
    } catch { if (mounted.current) setError(true); }
    finally { pending.current = false; if (mounted.current) setPicking(false); }
  }
  if (coverage === 'unnamed') return null;
  return <AppCard style={styles.card}>
    <Text style={styles.title}>{title}</Text>
    <View style={styles.preview}>{preview
      ? <Image source={{ uri: preview }} style={styles.image} resizeMode="contain" accessibilityLabel={title} />
      : <CataloguePhoto kind={kind} name={name} size={88} />}</View>
    {coverage === 'loading' && <Text style={styles.note}>{t('toolIndex.checking')}</Text>}
    {coverage === 'unavailable' && <><Text style={styles.note}>{t('toolIndex.unavailable')}</Text>
      {origin && <ActionButton label={t('common.retry')} onPress={() => { void refresh().catch(() => {}); }} />}</>}
    {coverage === 'missing' && <ActionButton icon="images" label={t(preview ? 'nativeAdmin.replaceToolPhoto' : 'nativeAdmin.addToolPhoto')}
      disabled={disabled} loading={picking} onPress={() => void pick()} />}
    {preview && <ActionButton appearance="plain" label={t('nativeAdmin.removeToolPhoto')} disabled={disabled || picking}
      onPress={() => { setError(false); onChange(existing ? null : undefined); }} />}
    {error && <Text accessibilityRole="alert" style={styles.error}>{t('nativeAdmin.toolPhotoPickFailed')}</Text>}
  </AppCard>;
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  card: { gap: spacing.sm }, title: { color: colors.textPrimary, fontWeight: '600' },
  preview: { alignItems: 'center', justifyContent: 'center', minHeight: 94, borderRadius: corners.field, backgroundColor: colors.surfaceElevated },
  image: { width: '100%', height: 88 }, note: { color: colors.textSecondary },
  error: { color: colors.error },
});
