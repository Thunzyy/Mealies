/** Shorten the display copy only. Keep ranges, notes and non-time units intact. */
export function compactDuration(text: string): string {
  return text
    .replace(/(\d)\s*h\s*(?=\d)/gi, '$1h')
    .replace(/(\d)\s*h\b/gi, '$1h')
    .replace(/(\d)\s*(?:min(?:ute)?s?|m)\b/gi, '$1m');
}
