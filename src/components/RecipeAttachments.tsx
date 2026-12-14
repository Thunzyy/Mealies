import { useState } from 'react';
import { Image, Linking, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../context/AuthContext';
import { useAuthenticatedImage } from '../hooks/useAuthenticatedImage';
import { AppAlert } from '../lib/appAlert';
import { openMealieBrowser, usesBrowserTransport } from '../lib/browserTransport';
import { isImageFileName, recipeAssetUrl } from '../lib/mealieApi';
import { corners, spacing, typography, type ThemeColors, useThemedStyles } from '../theme';
import type { RecipeAsset } from '../types';
import AppIcon from './AppIcon';
import AppSheet from './AppSheet';
import ImageViewerModal from './ImageViewerModal';

interface Props {
  recipeId: string;
  assets: RecipeAsset[];
}

function AttachmentRow({ recipeId, asset, count, onOpen }: {
  recipeId: string;
  asset: RecipeAsset;
  count?: number;
  onOpen?: () => void;
}) {
  const { t } = useTranslation();
  const { serverUrl, token } = useAuth();
  const styles = useThemedStyles(createStyles);
  const [failed, setFailed] = useState(false);
  const [viewing, setViewing] = useState(false);
  const url = recipeAssetUrl(serverUrl, recipeId, asset.fileName);
  const image = isImageFileName(asset.fileName);
  const source = useAuthenticatedImage(image ? url : undefined, token);
  const title = onOpen ? t('recipeDetail.attachmentsTitle') : asset.name || asset.fileName;

  const open = async () => {
    if (image) {
      if (source) setViewing(true);
      else AppAlert.alert(t('common.error'), t('recipeDetail.mediaUnavailable'));
      return;
    }
    try {
      if (usesBrowserTransport(url)) openMealieBrowser(url);
      else await Linking.openURL(url);
    } catch {
      AppAlert.alert(t('recipeDetail.cannotOpenTitle'), t('recipeDetail.cannotOpenMsg'));
    }
  };

  return <>
    <TouchableOpacity style={styles.row} accessibilityRole="button" disabled={!onOpen && !asset.fileName}
      onPress={onOpen ?? open}>
      <View style={styles.thumb}>
        {source && !failed ? <Image source={source} resizeMode="cover" style={styles.photo}
          fadeDuration={0} accessible={false} onError={() => setFailed(true)} />
          : <AppIcon name={image ? 'file-image' : 'paperclip'} />}
      </View>
      <View style={styles.copy}>
        <Text style={[styles.name, onOpen && styles.title]}>{title}</Text>
        {!onOpen && asset.name && asset.name !== asset.fileName
          ? <Text style={styles.filename} numberOfLines={1} ellipsizeMode="middle">{asset.fileName}</Text> : null}
      </View>
      {count !== undefined && <Text style={styles.count}>{count}</Text>}
      <AppIcon name={onOpen || image ? 'chevron-right' : 'external-link'} size={18} />
    </TouchableOpacity>
    {viewing && source && <ImageViewerModal visible image={{ uri: source.uri, headers: source.headers, fileName: asset.fileName }}
      onClose={() => setViewing(false)} />}
  </>;
}

export default function RecipeAttachments({ recipeId, assets }: Props) {
  const { t } = useTranslation();
  const styles = useThemedStyles(createStyles);
  const [visible, setVisible] = useState(false);
  const cover = assets.find(asset => isImageFileName(asset.fileName)) ?? assets[0];
  if (!cover) return null;
  return <>
    <AttachmentRow key={cover.fileName} recipeId={recipeId} asset={cover} count={assets.length} onOpen={() => setVisible(true)} />
    <AppSheet visible={visible} title={t('recipeDetail.attachmentsTitle')} onClose={() => setVisible(false)}>
      <View style={styles.list}>
        {assets.map((asset, index) => <View key={`${index}:${asset.fileName}`} style={index > 0 && styles.divider}>
          <AttachmentRow recipeId={recipeId} asset={asset} />
        </View>)}
      </View>
    </AppSheet>
  </>;
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 52 },
  thumb: { width: 52, height: 52, borderRadius: 12, overflow: 'hidden', backgroundColor: colors.surfaceElevated,
    alignItems: 'center', justifyContent: 'center' },
  photo: { width: '100%', height: '100%' },
  copy: { flex: 1, minWidth: 0, gap: spacing.xs },
  title: { fontSize: typography.size.lg, fontWeight: typography.weight.semibold },
  name: { color: colors.textPrimary, fontSize: 16 },
  filename: { color: colors.textSecondary, fontSize: typography.size.sm },
  count: { color: colors.textSecondary, fontSize: typography.size.md },
  list: { backgroundColor: colors.sand, borderRadius: corners.card, padding: 12, gap: 12 },
  divider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border, paddingTop: 12 },
});
