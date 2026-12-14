import * as FileSystem from 'expo-file-system/legacy';
import { createCatalogueImageCache } from './imageCacheCore';

/** Dedicated bounded cache; only this directory is managed by the cache. */
export const cachedCatalogueImage = createCatalogueImageCache({
  root: FileSystem.documentDirectory ?? '',
  ensureDirectory: path => FileSystem.makeDirectoryAsync(path, { intermediates: true }),
  async info(path) {
    const info = await FileSystem.getInfoAsync(path);
    return info.exists ? { exists: true, directory: info.isDirectory, size: info.size, modified: info.modificationTime }
      : { exists: false, directory: false, size: 0, modified: 0 };
  },
  files: path => FileSystem.readDirectoryAsync(path),
  remove: path => FileSystem.deleteAsync(path, { idempotent: true }),
  async download(url, path) {
    const download = FileSystem.createDownloadResumable(url, path);
    const timeout = setTimeout(() => { void download.pauseAsync().catch(() => {}); }, 30_000);
    try { return (await download.downloadAsync())?.status ?? 408; }
    finally { clearTimeout(timeout); }
  },
  signature: path => FileSystem.readAsStringAsync(path, { encoding: FileSystem.EncodingType.Base64, position: 0, length: 8 }),
  move: (from, to) => FileSystem.moveAsync({ from, to }),
});
