import { Platform } from 'react-native';
import { CryptoDigestAlgorithm, digestStringAsync, randomUUID } from 'expo-crypto';
import * as files from 'expo-file-system/legacy';
import { z } from 'zod';
import { recipeImageUrl } from '../mealieApi';
import { recipeThumbnail } from '../push/photos';
import type { MealReminder } from './mealReminders';

const root = files.cacheDirectory && files.cacheDirectory + 'meal-reminders/';
export type PhotoSession = { serverUrl: string; token: string; userId: string };

export async function pruneMealPhotos(keep: ReadonlySet<string>) {
  if (!root) return;
  const names = await files.readDirectoryAsync(root).catch(() => []);
  await Promise.all(names.filter(name => /^[a-f0-9-]+\.jpg$/.test(name) && !keep.has(name))
    .map(name => files.deleteAsync(root + name, { idempotent: true }).catch(() => {})));
}

// Reuse the same cached thumbnail across repeated meals. iOS takes ownership of each attachment.
export async function mealPhotos(reminders: MealReminder[], session: PhotoSession, active: () => boolean) {
  const images = new Map<string, string>();
  if (!root) return images;
  await files.makeDirectoryAsync(root, { intermediates: true });
  const pending = new Map<string, Promise<string | undefined>>();
  async function load(id: string, version: string) {
    const url = recipeImageUrl(session.serverUrl, id, version, 'tiny');
    const key = await digestStringAsync(CryptoDigestAlgorithm.SHA256, JSON.stringify([session.userId, url]));
    const name = key + '.jpg';
    const cached = await files.getInfoAsync(root + name);
    if (!cached.exists || cached.isDirectory || !cached.size) {
      if (!active()) return;
      const photo = await recipeThumbnail(url, session.token);
      if (!active() || !photo) return;
      await files.writeAsStringAsync(root + name, photo, { encoding: files.EncodingType.Base64 });
    }
    return name;
  }
  const queue = [...reminders];
  async function next() {
    while (active() && queue.length) {
      const reminder = queue.shift();
      const photo = reminder?.photo;
      if (!reminder || !photo || !z.uuid().safeParse(photo.id).success) continue;
      const key = JSON.stringify(photo);
      if (!pending.has(key)) pending.set(key, load(photo.id, photo.version).catch(() => undefined));
      const name = await pending.get(key);
      if (name) images.set(reminder.id, name);
    }
  }
  await Promise.all([next(), next(), next()]);
  return images;
}

export async function attachment(name: string) {
  if (!root || Platform.OS !== 'ios') return;
  const url = root + randomUUID() + '.jpg';
  await files.copyAsync({ from: root + name, to: url });
  return [{ identifier: 'meal', url, type: 'public.jpeg' }];
}
