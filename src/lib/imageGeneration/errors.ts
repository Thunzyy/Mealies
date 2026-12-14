/** Why a picture could not be drawn; the screen says it in the user's language, never the server's text. */
export type ImageGenerationFailure = 'key' | 'quota' | 'model' | 'refused' | 'server' | 'timeout' | 'network' | 'invalid' | 'cancelled' | 'setup';

export class ImageGenerationError extends Error {
  constructor(readonly code: ImageGenerationFailure) {
    super(`Image generation failed: ${code}`);
    this.name = 'ImageGenerationError';
  }
}

const SAFETY = /safety|moderation|content[ _-]?policy|policy[ _-]?violation|blocked/i;

/** A failed answer, by status and (for 400s) whether it is a content refusal. The text is only inspected. */
export function failureFor(status: number, text: string): ImageGenerationFailure {
  if (status === 401 || status === 403) return 'key';
  if (status === 429) return 'quota';
  if (status === 404) return 'model';
  if (status >= 500) return 'server';
  return SAFETY.test(text) ? 'refused' : 'model';
}
