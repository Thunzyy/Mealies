import DelayedSpinner from './DelayedSpinner';
import CloseButton, { HeaderIconButton } from './CloseButton';
import ScreenHeading from './ScreenHeading';
import React, { useState } from 'react';
import { Image, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { AppAlert as Alert } from '../lib/appAlert';
import Modal from './AppModal';
import { useTranslation } from 'react-i18next';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
// The legacy entry point is the supported one for this API in SDK 57 — its
// downloadAsync takes request headers, which the new File API does not expose
// as directly, and Mealie's media endpoints are all Bearer-authenticated.
import * as FileSystem from 'expo-file-system/legacy';
import { promptSaveOrShare } from '../lib/saveFile';
import { type ThemeColors, useThemedStyles, useTheme, modalSurface, layout, spacing, typography } from '../theme';

export interface ViewableImage {
  // Same { uri, headers } shape the rest of the app uses for Mealie media —
  // these endpoints 401 without the Authorization header, which is exactly why
  // handing a bare URL to the browser (what attachments used to do) was unreliable.
  uri: string;
  headers?: Record<string, string>;
  // Filename used when saving. Falls back to something sane if absent.
  fileName?: string;
}

interface Props {
  visible: boolean;
  image: ViewableImage | null;
  onClose: () => void;
}

export default function ImageViewerModal({ visible, image, onClose }: Props) {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const { t } = useTranslation();
  const [saving, setSaving] = useState(false);
  // Tracked as "which URI finished" rather than a boolean reset on open.
  // A boolean reset in onShow deadlocked the spinner for the recipe hero image:
  // it's already in RN's image cache (it's rendered on the screen behind this
  // modal), so it loaded and fired onLoadEnd BEFORE onShow ran, and onShow then
  // re-armed a spinner that nothing would ever clear. Attachments hid the bug
  // because they've never been rendered before, so they always load after
  // onShow. Deriving from the URI has no ordering assumption at all, and resets
  // by itself whenever a different image is opened.
  const [loadedUri, setLoadedUri] = useState<string | null>(null);
  const [failedUri, setFailedUri] = useState<string | null>(null);

  const failed = !!image && failedUri === image.uri;
  const loading = !!image && !failed && loadedUri !== image.uri;

  const handleSave = async () => {
    if (!image || saving) return;
    setSaving(true);
    try {
      const name = safeFileName(image.fileName);
      const target = `${FileSystem.cacheDirectory}${name}`;
      // Downloads with auth headers into the app's own cache, then hands the
      // local file to the share sheet — that's where "Save to Files"/Downloads
      // lives. Same approach the recipe PDF export already uses.
      let uri = target;
      if (image.uri.startsWith('data:')) {
        const match = /^data:[^;,]+;base64,([A-Za-z0-9+/=\r\n]+)$/.exec(image.uri);
        if (!match) throw new Error('Format de média non pris en charge.');
        await FileSystem.writeAsStringAsync(target, match[1], {encoding: FileSystem.EncodingType.Base64});
      } else {
        ({uri} = await FileSystem.downloadAsync(image.uri, target, {headers: image.headers}));
      }
      // Same save-or-share choice as the PDF export: this button reads as a
      // download, so it needs to be able to actually download.
      promptSaveOrShare(uri, name, mimeTypeForName(name));
    } catch (e) {
      Alert.alert(
        t('recipeDetail.imageSaveFailedTitle'),
        e instanceof Error ? e.message : t('recipeDetail.imageSaveFailedMsg'),
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      visible={visible}
      page
      onRequestClose={onClose}
      statusBarTranslucent
      transparent
    >
      <ImageViewport>
        <View style={styles.container}>
          <ScreenHeading variant="modal" title={image?.fileName || t('recipeMedia.photoTitle')}
            actions={<><HeaderIconButton icon="download" label={t('common.saveToDevice')} loading={saving} disabled={failed} onPress={handleSave} />
              <CloseButton onPress={onClose} /></>} />
          {/* The image dismisses independently of the window's save/close actions. */}
          <TouchableOpacity style={styles.imageBody} activeOpacity={1} onPress={onClose} accessibilityRole="button" accessibilityLabel={t('common.close')}>
            <View style={styles.imageWrap}>
              {image && !failed && (
                <Image
                  source={{ uri: image.uri, headers: image.headers }}
                  style={styles.image}
                  // contain, not cover: the point of this screen is seeing the
                  // WHOLE image, which the cropped hero thumbnail never shows.
                  resizeMode="contain"
                  onLoadEnd={() => setLoadedUri(image.uri)}
                  onError={() => setFailedUri(image.uri)}
                />
              )}
              {loading && !failed && (
                <DelayedSpinner color={colors.primary} size="large" style={styles.spinner} />
              )}
              {failed && <Text style={styles.failedText}>{t('recipeDetail.imageLoadFailed')}</Text>}
            </View>
          </TouchableOpacity>

        </View>
      </ImageViewport>
    </Modal>
  );
}

/** The translucent native window measures its own safe area after presentation. */
function ImageViewport({ children }: { children: React.ReactNode }) {
  const insets = useSafeAreaInsets();
  const styles = useThemedStyles(createStyles);
  return <View style={[styles.overlay, { paddingTop: insets.top + 12, paddingBottom: insets.bottom + 12,
    paddingLeft: Math.max(layout.screenInset, insets.left + 12), paddingRight: Math.max(layout.screenInset, insets.right + 12) }]}>{children}</View>;
}

// The Storage Access Framework derives the saved file's extension from the mime
// type, so a wrong type here produces a file the gallery won't open.
function mimeTypeForName(name: string): string {
  const ext = (/\.([a-zA-Z0-9]+)$/.exec(name)?.[1] ?? '').toLowerCase();
  const known = new Map(Object.entries({
    jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif',
    webp: 'image/webp', bmp: 'image/bmp', avif: 'image/avif',
  }));
  return known.get(ext) ?? 'image/jpeg';
}

// Mealie asset names come from user-supplied uploads, and this string becomes a
// real path segment in the cache directory — strip anything that could escape it.
function safeFileName(name?: string): string {
  const cleaned = (name ?? '').replace(/[^a-zA-Z0-9._-]/g, '_').replace(/^\.+/, '');
  return cleaned || `image-${Date.now()}.jpg`;
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  overlay: { flex: 1, paddingHorizontal: layout.screenInset, backgroundColor: 'rgba(0,0,0,0.4)' },
  container: { ...modalSurface(colors), flex: 1, width: '100%', maxWidth: 900, alignSelf: 'center', padding: layout.cardPadding },
  imageBody: { flex: 1 },
  imageWrap: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  image: { width: '100%', height: '100%' },
  spinner: { position: 'absolute' },
  failedText: { color: colors.error, fontSize: typography.size.md, padding: spacing.xl, textAlign: 'center' },
});
