/** This transport is deliberately independent of Mealie authentication. */
export function catalogueOrigin(value: string | undefined, development = false): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    if (url.username || url.password || url.search || url.hash || url.pathname !== '/') return null;
    if (url.protocol !== 'https:' && !(development && url.protocol === 'http:' && ['localhost', '127.0.0.1', '10.0.2.2'].includes(url.hostname))) return null;
    return url.origin;
  } catch { return null; }
}
