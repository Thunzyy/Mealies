import { useCallback } from 'react';
import { ActionSheetIOS, Platform } from 'react-native';
import { useTranslation } from 'react-i18next';
import * as DocumentPicker from 'expo-document-picker';
import * as ImagePicker from 'expo-image-picker';
import { AppAlert } from '../lib/appAlert';
import { isImageFile, photoSourceAt, photoSourceSheet, type PhotoSource } from '../lib/photoSource';

export interface PickedPhoto {
  uri: string;
  name?: string;
  mimeType?: string;
  size?: number;
}

/** The photo source menu and the pickers behind it, for screens that also offer a generated picture. */
export function usePhotoSources(quality = 0.8) {
  const { t } = useTranslation();

  /** `generate` adds Generate image (Settings → Image generation set up) after the three sources. */
  const askSource = useCallback((generate = false) => new Promise<PhotoSource | null>(resolve => {
    const labels = {
      library: t('photoSource.library'), camera: t('photoSource.camera'), file: t('photoSource.file'),
      generate: t('photoSource.generate'), cancel: t('common.cancel'),
    };
    if (Platform.OS === 'ios') {
      ActionSheetIOS.showActionSheetWithOptions(photoSourceSheet(labels, generate), index => resolve(photoSourceAt(index, generate)));
      return;
    }
    let settled = false;
    const settle = (source: PhotoSource | null) => { if (!settled) { settled = true; resolve(source); } };
    AppAlert.alert('', undefined, [
      { text: labels.library, icon: 'images', onPress: () => settle('library') },
      { text: labels.camera, icon: 'camera', onPress: () => settle('camera') },
      { text: labels.file, icon: 'file-image', onPress: () => settle('file') },
      ...(generate ? [{ text: labels.generate, icon: 'wand' as const, onPress: () => settle('generate') }] : []),
      { text: labels.cancel, style: 'cancel', onPress: () => settle(null) },
    ], { presentation: 'menu', onDismiss: () => settle(null) });
  }), [t]);

  const pickFrom = useCallback(async (source: Exclude<PhotoSource, 'generate'>): Promise<PickedPhoto | null> => {
    if (source === 'file') {
      const result = await DocumentPicker.getDocumentAsync({ type: 'image/*', copyToCacheDirectory: true });
      const file = result.canceled ? undefined : result.assets?.[0];
      if (!file) return null;
      if (!isImageFile(file.name, file.mimeType)) {
        AppAlert.alert(t('photoSource.notImageTitle'), t('photoSource.notImage'));
        return null;
      }
      return { uri: file.uri, name: file.name, mimeType: file.mimeType, size: file.size };
    }
    const permission = source === 'camera'
      ? await ImagePicker.requestCameraPermissionsAsync()
      : await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) {
      AppAlert.alert(t('addRecipe.cameraPermissionTitle'), t(source === 'camera' ? 'recipeMedia.cameraPermission' : 'recipeMedia.photosPermission'));
      return null;
    }
    // mediaTypes must be explicit: the camera's default photo+video mode needs RECORD_AUDIO,
    // stripped from this app's manifest, and its activity would die instead of opening.
    const result = source === 'camera'
      ? await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality })
      : await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality });
    const asset = result.canceled ? undefined : result.assets?.[0];
    return asset ? { uri: asset.uri, name: asset.fileName ?? undefined, mimeType: asset.mimeType, size: asset.fileSize } : null;
  }, [quality, t]);

  return { askSource, pickFrom };
}

/**
 * One way to add a photo everywhere: iOS shows its own action sheet (photo library,
 * take photo, choose file), Android the app's menu with the same three choices.
 */
export function usePhotoPicker(quality = 0.8) {
  const { askSource, pickFrom } = usePhotoSources(quality);
  /** Asks where the photo comes from, then lets the user pick it; null when cancelled. */
  return useCallback(async (): Promise<PickedPhoto | null> => {
    const source = await askSource();
    return source && source !== 'generate' ? pickFrom(source) : null;
  }, [askSource, pickFrom]);
}
