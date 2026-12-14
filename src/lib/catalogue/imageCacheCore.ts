export interface CatalogueCacheFile { exists: boolean; directory: boolean; size: number; modified: number }
export interface CatalogueCacheStorage {
  root: string;
  ensureDirectory(path: string): Promise<void>;
  info(path: string): Promise<CatalogueCacheFile>;
  files(path: string): Promise<string[]>;
  remove(path: string): Promise<void>;
  download(url: string, path: string): Promise<number>;
  signature(path: string): Promise<string>;
  move(from: string, to: string): Promise<void>;
}
const MAX_IMAGE_BYTES = 4 * 1024 * 1024;
const MAX_CACHE_BYTES = 64 * 1024 * 1024;

export function createCatalogueImageCache(storage: CatalogueCacheStorage) {
  const pending = new Map<string, Promise<string>>();
  let tail: Promise<void> = Promise.resolve();
  return function cachedImage(url: string): Promise<string> {
    const hash = /^\/media\/([a-f0-9]{64})\.png$/.exec(new URL(url).pathname)?.[1];
    if (!hash || !storage.root) return Promise.reject(new Error('Image cache unavailable'));
    const active = pending.get(hash);
    if (active) return active;
    const directory = `${storage.root}catalogue-v1/`;
    const target = `${directory}${hash}.png`;
    const task = tail.then(async () => {
      await storage.ensureDirectory(directory);
      const existing = await storage.info(target);
      if (existing.exists && !existing.directory && existing.size > 0 && existing.size <= MAX_IMAGE_BYTES) return target;
      const cached = [];
      let used = 0;
      for (const file of await storage.files(directory)) {
        if (!/^[a-f0-9]{64}\.png(?:\.part)?$/.test(file)) continue;
        const uri = directory + file;
        const info = await storage.info(uri);
        if (!info.exists || info.directory) continue;
        if (file.endsWith('.part')) { await storage.remove(uri); continue; }
        used += info.size;
        cached.push({ uri, size: info.size, time: info.modified });
      }
      for (const file of cached.sort((a, b) => a.time - b.time)) {
        if (used + MAX_IMAGE_BYTES <= MAX_CACHE_BYTES) break;
        await storage.remove(file.uri); used -= file.size;
      }
      const temporary = `${target}.part`;
      try {
        const status = await storage.download(url, temporary);
        const info = await storage.info(temporary);
        if (status !== 200 || !info.exists || info.directory || info.size === 0 || info.size > MAX_IMAGE_BYTES) throw new Error('Invalid catalogue image');
        if (await storage.signature(temporary) !== 'iVBORw0KGgo=') throw new Error('Invalid PNG');
        await storage.move(temporary, target);
        return target;
      } finally { await storage.remove(temporary); }
    });
    tail = task.then(() => {}, () => {});
    pending.set(hash, task);
    void task.then(() => pending.delete(hash), () => pending.delete(hash));
    return task;
  };
}
