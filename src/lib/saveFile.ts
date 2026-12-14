import { Platform } from 'react-native';
import { AppAlert as Alert } from './appAlert';
import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import i18n from '../i18n';

export type SaveOutcome = 'saved' | 'shared' | 'cancelled';

let shareFileSequence = 0;

// Only use this for a destination created by this module, never an existing file.
async function writeNewFile(uri: string, contents: string): Promise<void> {
  try {
    await FileSystem.writeAsStringAsync(uri, contents, {
      encoding: FileSystem.EncodingType.Base64,
    });
  } catch (error) {
    try {
      await FileSystem.deleteAsync(uri, { idempotent: true });
    } catch {
      // Keep the original write failure if the storage provider also refuses cleanup.
    }
    throw error;
  }
}

/**
 * Write a file the app has produced (a PDF export, a downloaded recipe image)
 * somewhere the user can actually find it again.
 *
 * Android uses the Storage Access Framework: the system directory picker, then a
 * real file written into whatever folder was chosen (Downloads, Drive, an SD
 * card). That's a genuine download — the share sheet is not, which is the whole
 * point of this helper. It also needs no storage permission, since the user
 * granting access to a folder IS the permission.
 *
 * iOS has no user-visible filesystem to write into, so the share sheet — whose
 * "Save to Files" action is the platform's equivalent — stays the right answer
 * there. Returns which of the two actually happened so callers can word their
 * confirmation honestly instead of claiming "saved" on a share.
 */
export async function saveFileToDevice(
  localUri: string,
  fileName: string,
  mimeType: string,
  base64Contents?: string,
): Promise<SaveOutcome> {
  if (Platform.OS !== 'android') {
    await shareFile(localUri, mimeType);
    return 'shared';
  }

  const permission = await FileSystem.StorageAccessFramework.requestDirectoryPermissionsAsync();
  // The user dismissed the folder picker — not an error, just a no.
  if (!permission.granted) return 'cancelled';

  // expo-print can return bytes directly: its Android Print cache is outside the
  // scoped Expo Go filesystem. Other callers keep reading their existing URI.
  // Resolve the source before creating a destination so read errors leave no file.
  const contents = base64Contents ?? await FileSystem.readAsStringAsync(localUri, {
    encoding: FileSystem.EncodingType.Base64,
  });
  if (!contents) throw new Error(i18n.t('common.saveFailedMsg'));

  // SAF appends the extension itself, derived from the mime type, so passing
  // "recipe.pdf" here would produce "recipe.pdf.pdf".
  const baseName = fileName.replace(/\.[^.]+$/, '') || 'file';
  const destUri = await FileSystem.StorageAccessFramework.createFileAsync(
    permission.directoryUri, baseName, mimeType,
  );
  await writeNewFile(destUri, contents);
  return 'saved';
}

export async function shareFile(localUri: string, mimeType: string, base64Contents?: string): Promise<void> {
  if (await Sharing.isAvailableAsync()) {
    let sharedUri = localUri;
    if (Platform.OS === 'android' && base64Contents !== undefined) {
      if (!base64Contents || !FileSystem.cacheDirectory) throw new Error(i18n.t('common.saveFailedMsg'));
      const fileName = encodeURIComponent(localUri.split('/').pop() || 'file');
      sharedUri = `${FileSystem.cacheDirectory}mealie-share-${Date.now()}-${++shareFileSequence}-${fileName}`;
      await writeNewFile(sharedUri, base64Contents);
      // Keep this cache copy: recipients can read it after the chooser closes.
    }
    await Sharing.shareAsync(sharedUri, { mimeType });
    return;
  }
  Alert.alert(i18n.t('common.saveFailedTitle'), i18n.t('common.sharingUnavailable'));
}

/**
 * Ask whether to save or share, then do it. Android only gets the choice —
 * on iOS "save" and "share" are the same share sheet, so offering both would be
 * two buttons that do the identical thing.
 *
 * Not a React component, so it reads the raw i18n instance directly (the same
 * pattern lib/timeEstimate.ts uses) — and reads it per call, never at module
 * load, so the strings follow the app's current language.
 */
export function promptSaveOrShare(localUri: string, fileName: string, mimeType: string, base64Contents?: string): void {
  const run = async (action: () => Promise<SaveOutcome | void>) => {
    try {
      const outcome = await action();
      if (outcome === 'saved') {
        Alert.alert(i18n.t('common.savedTitle'), i18n.t('common.savedMsg'));
      }
    } catch (e) {
      Alert.alert(
        i18n.t('common.saveFailedTitle'),
        e instanceof Error ? e.message : i18n.t('common.saveFailedMsg'),
      );
    }
  };

  if (Platform.OS !== 'android') {
    run(() => shareFile(localUri, mimeType));
    return;
  }

  Alert.alert(i18n.t('common.saveOrShareTitle'), undefined, [
    { text: i18n.t('common.saveToDevice'), onPress: () => run(() => saveFileToDevice(localUri, fileName, mimeType, base64Contents)) },
    { text: i18n.t('common.share'), onPress: () => run(() => shareFile(localUri, mimeType, base64Contents)) },
    { text: i18n.t('common.cancel'), style: 'cancel' },
  ]);
}
