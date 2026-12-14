import AsyncStorage from '@react-native-async-storage/async-storage';
import * as FileSystem from 'expo-file-system/legacy';
import { uuid } from 'expo-modules-core';
import { useEffect, useMemo, useSyncExternalStore } from 'react';

export type ToolPhotoChange = { uri: string; extension: string } | null;
/** Foods share the store under a prefixed owner, so existing tool photo keys stay unchanged. */
export const foodPhotoOwner = (foodId: string) => 'food:' + foodId;
export const MAX_TOOL_PHOTO_BYTES = 10 * 1024 * 1024;
const extensions = new Set(['jpg', 'jpeg', 'png', 'webp', 'gif', 'heic', 'heif']);
const managedFile = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.(jpg|jpeg|png|webp|gif|heic|heif)$/;
const keyPrefix = 'tool-photo:v1:';
const photos = new Map<string, string | undefined>();
const listeners = new Set<() => void>();
const operations = new Map<string, Promise<void>>();

function photoKey(server: string, user?: string, tool?: string) {
  const instance = server.trim().replace(/\/+$/, '');
  return instance && user && tool ? keyPrefix + uuid.v5(JSON.stringify([instance, user, tool]), uuid.namespace.url) : undefined;
}
function directory(key: string) {
  if (!FileSystem.documentDirectory) throw new Error('Local photos unavailable');
  return FileSystem.documentDirectory + 'tool-photos/' + key.slice(keyPrefix.length) + '/';
}
function publish(key: string, uri?: string) {
  photos.set(key, uri);
  for (const listener of listeners) listener();
}
function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
function serialized(key: string, run: () => Promise<void>) {
  const next = (operations.get(key) ?? Promise.resolve()).catch(() => {}).then(run);
  operations.set(key, next);
  return next.finally(() => { if (operations.get(key) === next) operations.delete(key); });
}

// Reconcile copies left by a process exit before or after the pointer commit.
// A directory belongs to exactly one server, account and Mealie tool ID.
async function cleanCopies(folder: string, current: string | null) {
  const info = await FileSystem.getInfoAsync(folder);
  if (!info.exists || !info.isDirectory) return;
  const files = await FileSystem.readDirectoryAsync(folder);
  await Promise.all(files.filter(name => name !== current && managedFile.test(name))
    .map(name => FileSystem.deleteAsync(folder + name, { idempotent: true })));
}

async function restore(key: string) {
  if (photos.has(key)) return;
  const folder = directory(key);
  const filename = await AsyncStorage.getItem(key);
  const uri = filename && managedFile.test(filename) ? folder + filename : undefined;
  const info = uri ? await FileSystem.getInfoAsync(uri) : undefined;
  publish(key, info?.exists && !info.isDirectory && info.size > 0 && info.size <= MAX_TOOL_PHOTO_BYTES ? uri : undefined);
  await cleanCopies(folder, filename).catch(() => {});
}

export function useLocalToolPhoto(serverUrl: string, userId: string | undefined, toolId: string | undefined) {
  const key = useMemo(() => photoKey(serverUrl, userId, toolId), [serverUrl, userId, toolId]);
  const uri = useSyncExternalStore(subscribe, () => key ? photos.get(key) : undefined);
  useEffect(() => {
    if (key && !photos.has(key)) void serialized(key, () => restore(key)).catch(() => {});
  }, [key]);
  return uri;
}

async function commitPhoto(key: string, folder: string, filename: string | null) {
  try {
    if (filename) await AsyncStorage.setItem(key, filename);
    else await AsyncStorage.removeItem(key);
  } catch (error) {
    // If a commit acknowledgement was lost, discover which copy won before deleting anything.
    photos.delete(key);
    await restore(key).catch(() => {});
    throw error;
  }
  publish(key, filename ? folder + filename : undefined);
  await cleanCopies(folder, filename).catch(() => {});
}

export async function saveLocalToolPhoto(serverUrl: string, userId: string, toolId: string, change: ToolPhotoChange) {
  const key = photoKey(serverUrl, userId, toolId);
  if (!key) throw new Error('Missing local photo owner');
  return serialized(key, async () => {
    const folder = directory(key);
    if (!change) return commitPhoto(key, folder, null);
    const extension = change.extension.toLowerCase().replace(/^\./, '');
    if (!extensions.has(extension) || !/^(?:file|content):\/\//i.test(change.uri)) throw new Error('Invalid local photo');
    const source = await FileSystem.getInfoAsync(change.uri);
    if (!source.exists || source.isDirectory || !Number.isSafeInteger(source.size) || source.size <= 0 || source.size > MAX_TOOL_PHOTO_BYTES) throw new Error('Invalid photo size');
    await FileSystem.makeDirectoryAsync(folder, { intermediates: true });
    const filename = uuid.v4() + '.' + extension;
    const target = folder + filename;
    try {
      await FileSystem.copyAsync({ from: change.uri, to: target });
      const copied = await FileSystem.getInfoAsync(target);
      if (!copied.exists || copied.isDirectory || copied.size !== source.size) throw new Error('Incomplete photo');
    } catch (error) {
      await FileSystem.deleteAsync(target, { idempotent: true }).catch(() => {});
      throw error;
    }
    await commitPhoto(key, folder, filename);
  });
}
