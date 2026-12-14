import { ActivityIndicator, Image, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import type { GeneratedPhoto } from '../lib/imageGeneration/generatedPhotos';
import { corners, layout, spacing, typography, useTheme, useThemedStyles, type ThemeColors } from '../theme';
import AppSheet from './AppSheet';
import ActionButton from './ActionButton';

/**
 * A picture drawn for the dish or a step, shown before anything reaches Mealie: Use uploads it,
 * Regenerate draws another, Discard drops it. While drawing, Cancel stops the request.
 */
export default function GeneratedPhotoPreview({ photo, label, uploading, onUse, onRegenerate, onDiscard }: {
  photo: GeneratedPhoto;
  /** What the picture shows, spoken by screen readers. */
  label: string;
  uploading: boolean;
  onUse: () => void;
  onRegenerate: () => void;
  onDiscard: () => void;
}) {
  const { t } = useTranslation();
  const styles = useThemedStyles(createStyles);
  const { colors } = useTheme();
  return <AppSheet visible title={t('settings.imageGeneration.title')} subtitle={label}
    onClose={onDiscard} busy={uploading}>
    <View style={styles.block}>
      <View style={styles.frame}>
        {photo.status === 'ready' ? (
          <Image source={{ uri: photo.uri }} style={styles.image} resizeMode="contain" accessible accessibilityLabel={label} />
        ) : photo.status === 'drawing' ? (
          <ActivityIndicator size="large" color={colors.primary} />
        ) : (
          <Text accessibilityRole="alert" style={styles.error}>{t(`imageGeneration.errors.${photo.reason}`)}</Text>
        )}
      </View>
      {photo.status === 'drawing' ? <>
        <View style={styles.center}><Text accessibilityLiveRegion="polite" style={styles.note}>{t('imageGeneration.drawing')}</Text></View>
        <ActionButton label={t('common.cancel')} onPress={onDiscard} />
      </> : <>
        {photo.status === 'ready' && <ActionButton primary icon="image-plus" label={t('imageGeneration.use')}
          loading={uploading} onPress={onUse} />}
        <View style={styles.actions}>
          <ActionButton style={styles.action} icon="refresh" label={t(photo.status === 'failed' ? 'common.retry' : 'imageGeneration.regenerate')}
            disabled={uploading} onPress={onRegenerate} />
          <ActionButton style={styles.action} icon="trash" tone="danger" label={t('imageGeneration.discard')}
            disabled={uploading} onPress={onDiscard} />
        </View>
      </>}
    </View>
  </AppSheet>;
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  block: { gap: spacing.sm },
  frame: { width: '100%', aspectRatio: 1, maxHeight: 360, alignItems: 'center', justifyContent: 'center',
    backgroundColor: colors.sand, borderRadius: corners.card, overflow: 'hidden', marginBottom: spacing.sm },
  center: { minHeight: layout.touchTarget, justifyContent: 'center' },
  image: { width: '100%', height: '100%' },
  note: { color: colors.textSecondary, fontSize: typography.size.md, textAlign: 'center' },
  error: { padding: spacing.md, color: colors.error, fontSize: typography.size.md, textAlign: 'center' },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  action: { flexGrow: 1 },
});
