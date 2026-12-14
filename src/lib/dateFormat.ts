const formatters = new Map<string, Intl.DateTimeFormat>();

/**
 * Same text as `date.toLocaleDateString(locale, options)`, with the formatter built once.
 * Hermes builds a new Intl formatter on every toLocaleDateString call: 40 calls took 93 ms
 * on a test device against 2 ms with a reused formatter, and the planning makes that many per render.
 */
export function formatLocalDate(date: Date, locale: string, options: Intl.DateTimeFormatOptions): string {
  const key = `${locale}\u0000${JSON.stringify(options)}`;
  let formatter = formatters.get(key);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat(locale, options);
    formatters.set(key, formatter);
  }
  return formatter.format(date);
}
