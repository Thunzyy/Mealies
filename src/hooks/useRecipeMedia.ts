import { useState } from 'react';
import { AppAlert as Alert } from '../lib/appAlert';
import { useTranslation } from 'react-i18next';
import * as DocumentPicker from 'expo-document-picker';
import { api } from '../lib/mealieApi';
import { usePhotoSources } from './usePhotoPicker';
import type { RecipeAsset } from '../types';

// Shared by RecipeDetailScreen and RecipeEditScreen so photo/attachment
// upload works identically in both places -- previously this only existed
// on the detail screen, so a recipe just created manually had no way to
// get a photo without leaving the editor first.
export function useRecipeMedia(
  slug: string,
  onImageUpdated: (image: string) => void,
  onAssetAdded: (asset: RecipeAsset) => void,
) {
  const { t } = useTranslation();
  const [imageUploading, setImageUploading] = useState(false);
  const [attachmentUploading, setAttachmentUploading] = useState(false);
  const [imgError, setImgError] = useState(false);

  const [stepPhotoUploading, setStepPhotoUploading] = useState<string | null>(null);

  const { askSource, pickFrom } = usePhotoSources();

  /** Sends a local picture (picked, or generated and accepted with Use) as the recipe photo. */
  const uploadImage = async (uri: string) => {
    setImageUploading(true);
    try {
      const { image } = await api.updateRecipeImage(slug, uri);
      onImageUpdated(image);
      setImgError(false);
      return true;
    } catch (e) {
      Alert.alert(t('recipeMedia.uploadFailed'), e instanceof Error ? e.message : t('recipeMedia.photoFailed'));
      return false;
    } finally {
      setImageUploading(false);
    }
  };

  /** `onGenerate` adds Generate image to the menu; choosing it hands over to the caller, which draws and previews. */
  const handlePickImage = async (onGenerate?: () => void) => {
    const source = await askSource(Boolean(onGenerate));
    if (source === 'generate') { onGenerate?.(); return; }
    const photo = source ? await pickFrom(source) : null;
    if (photo) await uploadImage(photo.uri);
  };

  const handleAddAttachment = async () => {
    const result = await DocumentPicker.getDocumentAsync({ copyToCacheDirectory: true });
    if (result.canceled || !result.assets?.[0]) return;

    const picked = result.assets[0];
    const baseName = picked.name.replace(/\.[^./\\]+$/, '') || 'attachment';

    setAttachmentUploading(true);
    try {
      const asset = await api.uploadRecipeAsset(slug, picked.uri, baseName);
      onAssetAdded(asset);
    } catch (e) {
      Alert.alert(t('recipeMedia.uploadFailed'), e instanceof Error ? e.message : t('recipeMedia.attachmentFailed'));
    } finally {
      setAttachmentUploading(false);
    }
  };

  // A step photo is a recipe asset, written into the step the way Mealie web does it.
  const uploadStepPhoto = async (stepKey: string, uri: string, onUploaded: (fileName: string) => void) => {
    setStepPhotoUploading(stepKey);
    try {
      const name = `step-${Date.now().toString(36)}`;
      const asset = await api.uploadRecipeAsset(slug, uri, name);
      onAssetAdded(asset);
      onUploaded(asset.fileName || `${name}.${uri.split('.').pop() ?? 'jpg'}`);
      return true;
    } catch (e) {
      Alert.alert(t('recipeMedia.uploadFailed'), e instanceof Error ? e.message : t('recipeMedia.photoFailed'));
      return false;
    } finally {
      setStepPhotoUploading(null);
    }
  };

  const handleAddStepPhoto = async (stepKey: string, onUploaded: (fileName: string) => void, onGenerate?: () => void) => {
    const source = await askSource(Boolean(onGenerate));
    if (source === 'generate') { onGenerate?.(); return; }
    const photo = source ? await pickFrom(source) : null;
    if (photo) await uploadStepPhoto(stepKey, photo.uri, onUploaded);
  };

  return {
    imageUploading, attachmentUploading, stepPhotoUploading, imgError, setImgError,
    handlePickImage, handleAddAttachment, handleAddStepPhoto, uploadImage, uploadStepPhoto,
  };
}
