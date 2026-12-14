/**
 * Durations written in a recipe step ("7 minutes", "1 h 30", "5-8 min"), found so step by step can
 * offer them as timers. Only explicit time units count: quantities, temperatures and sizes never match.
 * A range starts at its lower bound, so the cook checks early rather than late.
 */
export interface StepDuration { start: number; end: number; seconds: number }
export interface StepTextPart { text: string; seconds?: number }

const NUMBER = String.raw`(\d+(?:[.,]\d+)?)`;
const HOURS = String.raw`heures?|hours?|hrs?|stunden?|std|horas?|h`;
const MINUTES = String.raw`minutes?|minuten?|minutos?|mins?|mn`;
const SECONDS = String.raw`secondes?|seconds?|sekunden?|segundos?|secs?|s`;
const RANGE = String.raw`\s*(?:-|–|—|à|a|to|bis)\s*`;

const PATTERN = new RegExp(String.raw`(?<![\p{L}\d.,])${NUMBER}(?:${RANGE}${NUMBER})?\s*(${HOURS}|${MINUTES}|${SECONDS})(?!\p{L})`, 'giu');
// "1 h 30", "1h30", "1 hour 15 minutes": the minutes right after an hour.
const HOUR_MINUTES = new RegExp(String.raw`\s*(?:(?:et|and|und|e|y)\s+)?(\d{1,2})(?:\s*(?:${MINUTES}))?(?![\p{L}\d])`, 'iuy');
const HOUR_UNIT = new RegExp(`^(?:${HOURS})$`, 'iu');
const MINUTE_UNIT = new RegExp(`^(?:${MINUTES})$`, 'iu');
const MAX_SECONDS = 24 * 3600;

export function stepDurations(text: string): StepDuration[] {
  const durations: StepDuration[] = [];
  let consumed = 0;
  for (const match of text.matchAll(PATTERN)) {
    const [whole, first, , unit] = match;
    const start = match.index;
    // The minutes of "1 hour 15 minutes" already belong to the hour before them.
    if (start < consumed) continue;
    let end = start + whole.length;
    let seconds = Number(first.replace(',', '.')) * (HOUR_UNIT.test(unit) ? 3600 : MINUTE_UNIT.test(unit) ? 60 : 1);
    if (HOUR_UNIT.test(unit)) {
      HOUR_MINUTES.lastIndex = end;
      const minutes = HOUR_MINUTES.exec(text);
      if (minutes && Number(minutes[1]) < 60) { seconds += Number(minutes[1]) * 60; end = HOUR_MINUTES.lastIndex; }
    }
    seconds = Math.round(seconds);
    if (seconds <= 0 || seconds > MAX_SECONDS) continue;
    consumed = end;
    durations.push({ start, end, seconds });
  }
  return durations;
}

/** The step text cut around its durations; joining the parts gives the text back unchanged. */
export function stepTextParts(text: string): StepTextPart[] {
  const parts: StepTextPart[] = [];
  let cursor = 0;
  for (const duration of stepDurations(text)) {
    if (duration.start > cursor) parts.push({ text: text.slice(cursor, duration.start) });
    parts.push({ text: text.slice(duration.start, duration.end), seconds: duration.seconds });
    cursor = duration.end;
  }
  if (cursor < text.length) parts.push({ text: text.slice(cursor) });
  return parts;
}
