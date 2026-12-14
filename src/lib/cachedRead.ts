/**
 * Keeps the result of one storage read in memory until `forget` is called.
 * Reading SecureStore decrypts with the Android Keystore and took 160–590 ms per request
 * on a test device; every write to the stored value must call `forget`.
 */
export function cachedRead<T>(read: () => Promise<T>) {
  let value: T | undefined;
  let pending: Promise<T> | null = null;
  return {
    get(): Promise<T> {
      if (pending) return pending;
      const current = read();
      pending = current;
      // A failed read is retried on the next request instead of being remembered.
      current.then(answer => { if (pending === current) value = answer; },
        () => { if (pending === current) pending = null; });
      return current;
    },
    peek() { return value; },
    forget() { pending = null; value = undefined; },
  };
}
