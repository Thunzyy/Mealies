// Adapted from Norish (https://github.com/norish-recipes/norish), apps/mobile/src/lib/highlight-segments.ts with
// packages/shared/src/lib/search-terms.ts and fold-name.ts, licensed under the GNU AGPL-3.0. Changes: the three
// gathered in one file, only the parts the highlight uses.

export type MatchSegment = { text: string; highlighted: boolean };

/** The most words a search looks for; the rest of a longer text is ignored. */
const SEARCH_WORDS_MAX = 16;

/** The text without its diacritics, in composed form. */
function stripDiacritics(text: string): string {
  return text.normalize('NFD').replace(/\p{Diacritic}/gu, '').normalize('NFC');
}

/** The words of a search: whitespace-split, query characters and wordless terms dropped. */
export function searchTerms(search: string): string[] {
  return search.split(/\s+/)
    .map(term => term.replace(/[&|!():<>*\\'"]/g, '').trim())
    .filter(term => /[\p{L}\p{M}\p{N}]/u.test(term))
    .slice(0, SEARCH_WORDS_MAX);
}

/** Each term split at punctuation ("chicken,rice" → chicken, rice). */
export function searchWords(search: string): string[] {
  return searchTerms(search)
    .flatMap(term => term.split(/[^\p{L}\p{M}\p{N}]+/u).filter(word => word.length > 0))
    .slice(0, SEARCH_WORDS_MAX);
}

const foldChar = (text: string) => stripDiacritics(text).toLowerCase();

/** `text` split around the places a search term starts a word, ignoring case and accents.
 * A term nowhere as written leaves the text whole; "a,b" also marks "a" and "b" on their own. */
export function highlightSegments(text: string, search: string): MatchSegment[] {
  let folded = '';
  // For each folded code unit, where its original character starts and ends in `text`.
  const starts: number[] = [];
  const ends: number[] = [];
  let at = 0;
  for (const char of text) {
    const piece = foldChar(char);
    for (let i = 0; i < piece.length; i++) { starts.push(at); ends.push(at + char.length); }
    folded += piece;
    at += char.length;
  }
  const marked: [number, number][] = [];
  const terms = [...searchTerms(search), ...searchWords(search)].map(foldChar).filter(term => term.length > 0);
  for (const term of new Set(terms)) {
    for (let from = folded.indexOf(term); from !== -1 && from < folded.length; from = folded.indexOf(term, from + 1)) {
      const startsWord = from === 0 || !/[\p{L}\p{N}]/u.test(folded[from - 1]!);
      if (startsWord) marked.push([starts[from]!, ends[from + term.length - 1]!]);
    }
  }
  marked.sort((a, b) => a[0] - b[0]);
  const segments: MatchSegment[] = [];
  let cursor = 0;
  for (const [start, end] of marked) {
    if (end <= cursor) continue;
    if (start > cursor) segments.push({ text: text.slice(cursor, start), highlighted: false });
    const previous = segments.at(-1);
    const piece = text.slice(Math.max(start, cursor), end);
    if (previous?.highlighted) previous.text += piece;
    else segments.push({ text: piece, highlighted: true });
    cursor = end;
  }
  if (cursor < text.length) segments.push({ text: text.slice(cursor), highlighted: false });
  return segments.length > 0 ? segments : [{ text, highlighted: false }];
}
