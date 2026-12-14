/**
 * Where a photo comes from: the photo library, the camera or a file, in the order iOS lists them,
 * then a picture drawn by the image generation provider when one is set up in Settings.
 */
export type PhotoSource = 'library' | 'camera' | 'file' | 'generate';
export const PHOTO_SOURCES: readonly PhotoSource[] = ['library', 'camera', 'file'];
const WITH_GENERATE: readonly PhotoSource[] = [...PHOTO_SOURCES, 'generate'];

export type PhotoSourceLabels = Record<PhotoSource | 'cancel', string>;

const sourcesFor = (generate: boolean) => (generate ? WITH_GENERATE : PHOTO_SOURCES);

/** Options of the iOS action sheet: the sources, then Cancel last as iOS expects. */
export function photoSourceSheet(labels: PhotoSourceLabels, generate = false) {
  const sources = sourcesFor(generate);
  return { options: [...sources.map(source => labels[source]), labels.cancel], cancelButtonIndex: sources.length };
}

/** The source behind a tapped sheet button; Cancel or a dismissed sheet is null. */
export function photoSourceAt(index: number | undefined, generate = false): PhotoSource | null {
  return index === undefined ? null : sourcesFor(generate)[index] ?? null;
}

/** A file is accepted as a photo only when it says it is an image. */
export function isImageFile(name: string | undefined, mimeType: string | undefined): boolean {
  if (mimeType) return mimeType.toLowerCase().startsWith('image/');
  return /\.(jpe?g|png|webp|gif|heic|heif|avif)$/i.test(name ?? '');
}
