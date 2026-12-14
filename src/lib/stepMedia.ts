/**
 * Mealie steps have no image field: Mealie web inserts a recipe asset as an
 * <img> tag in the step text. These helpers keep that format so photos added
 * here show on the web and photos added on the web show here.
 */
export type StepImage = { raw: string; src: string };
export type StepMedia = { text: string; images: StepImage[] };

const IMAGE_PATTERN = /<img\b[^>]*?\bsrc\s*=\s*["']([^"']+)["'][^>]*>|!\[[^\]]*\]\(\s*<?([^)\s>]+)>?(?:\s+"[^"]*")?\s*\)/gi;

export function splitStepMedia(text: string): StepMedia {
  const images: StepImage[] = [];
  const rest = text.replace(IMAGE_PATTERN, (raw: string, htmlSrc: string | undefined, markdownSrc: string | undefined) => {
    images.push({ raw, src: htmlSrc ?? markdownSrc ?? '' });
    return '';
  });
  if (images.length === 0) return { text, images };
  return { text: rest.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim(), images };
}

export function joinStepMedia(text: string, images: readonly string[]): string {
  return [text, ...images].filter(part => part.trim().length > 0).join('\n\n');
}

export function stepImageTag(recipeId: string, fileName: string): string {
  return `<img src="/api/media/recipes/${recipeId}/assets/${encodeURIComponent(fileName)}" height="100%" width="100%"/>`;
}

const ABSOLUTE = /^(https?):\/\/([^/?#]+)/i;

/** The server token is only attached to images served by the server itself. */
export function resolveStepImage(serverUrl: string, src: string): { url: string; authenticated: boolean } | null {
  const server = ABSOLUTE.exec(serverUrl);
  if (src.startsWith('/') && !src.startsWith('//')) {
    return server ? { url: `${serverUrl.replace(/\/+$/, '')}${src}`, authenticated: true } : null;
  }
  const image = ABSOLUTE.exec(src);
  if (!image) return null;
  const sameOrigin = server !== null
    && server[1].toLowerCase() === image[1].toLowerCase()
    && server[2].toLowerCase() === image[2].toLowerCase();
  return { url: src, authenticated: sameOrigin };
}
