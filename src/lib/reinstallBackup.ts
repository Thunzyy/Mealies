import { z } from 'zod';

/**
 * A second copy of the user's own data (nutrition goals, weigh-ins) that outlives a reinstall:
 * the iOS Keychain, or a folder covered by Android Auto Backup (see reinstallBackupStore).
 * The device copy in AsyncStorage stays the one the app reads; this copy only refills it.
 */
export interface BackupStore {
  get(name: string): Promise<string | null>;
  set(name: string, value: string): Promise<void>;
  remove(name: string): Promise<void>;
}

export interface ReinstallBackup {
  read(key: string): Promise<string | null>;
  write(key: string, value: string): Promise<void>;
}

// Some iOS releases refuse Keychain values above about 2048 bytes; 600 characters stay below even in UTF-8.
const PART_LENGTH = 600;

const fnv = (text: string, seed: number) => {
  let hash = seed;
  for (let index = 0; index < text.length; index++) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
};

/** Keychain names allow letters, digits, ".", "-" and "_": the storage key is hashed into one. */
export function backupSlot(key: string): string {
  return `mealie_backup.${fnv(key, 0x811c9dc5)}${fnv(key, 0x050c5d1f)}`;
}

const metaSchema = z.object({ key: z.string(), parts: z.number().int().min(0), length: z.number().int().min(0) });

export function createReinstallBackup(store: BackupStore, partLength = PART_LENGTH): ReinstallBackup {
  const meta = (slot: string) => `${slot}.n`;
  const readMeta = async (slot: string) => {
    try {
      const parsed = metaSchema.safeParse(JSON.parse(await store.get(meta(slot)) ?? 'null'));
      return parsed.success ? parsed.data : null;
    } catch {
      return null;
    }
  };
  // Each value carries its own key and length: another key's copy or a missing part reads as nothing.
  return {
    async read(key) {
      const slot = backupSlot(key);
      const info = await readMeta(slot);
      if (!info || info.key !== key) return null;
      const parts = await Promise.all(Array.from({ length: info.parts }, (_, index) => store.get(`${slot}.${index}`)));
      if (parts.some(part => part == null)) return null;
      const value = parts.join('');
      return value.length === info.length ? value : null;
    },
    async write(key, value) {
      const slot = backupSlot(key);
      const previous = await readMeta(slot);
      const parts: string[] = [];
      for (let start = 0; start < value.length; start += partLength) parts.push(value.slice(start, start + partLength));
      for (const [index, part] of parts.entries()) await store.set(`${slot}.${index}`, part);
      await store.set(meta(slot), JSON.stringify({ key, parts: parts.length, length: value.length }));
      for (let index = parts.length; index < (previous?.parts ?? 0); index++) await store.remove(`${slot}.${index}`);
    },
  };
}

interface DeviceStorage {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
}

const mirrored = new Set<string>();

/**
 * Reads the device copy; when it is missing (a fresh install), refills it from the backup.
 * Data saved before the backup existed is copied into it once per launch. A backup error never hides the device copy.
 */
export async function readWithRestore(storage: DeviceStorage, backup: ReinstallBackup, key: string): Promise<string | null> {
  const raw = await storage.getItem(key);
  if (raw != null) {
    if (!mirrored.has(key)) {
      mirrored.add(key);
      try { if (await backup.read(key) !== raw) await backup.write(key, raw); } catch { mirrored.delete(key); }
    }
    return raw;
  }
  try {
    const restored = await backup.read(key);
    if (restored == null) return null;
    await storage.setItem(key, restored);
    mirrored.add(key);
    return restored;
  } catch {
    return null;
  }
}
