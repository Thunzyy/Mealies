import type { Translate } from './i18n';

/** Re-encode on the administrator's PC; the Worker independently validates the result. */
export async function prepareImage(file: File, t: Translate, requireTransparent = false): Promise<File> {
  if (file.size > (requireTransparent ? 16 : 4) * 1024 * 1024) throw new Error(t('image.tooLarge'));
  const header = new Uint8Array(await file.slice(0, 33).arrayBuffer());
  if (header.length < 33 || [137,80,78,71,13,10,26,10].some((value, index) => header[index] !== value)) throw new Error(t('image.pngRequired'));
  const view = new DataView(header.buffer);
  const width = view.getUint32(16); const height = view.getUint32(20);
  if (width < 32 || height < 32 || width > 2048 || height > 2048) throw new Error(t('image.dimensions'));
  const bitmap = await createImageBitmap(file);
  try {
    const ratio = Math.min(1, 512 / Math.max(width, height));
    const targetWidth = Math.round(width * ratio); const targetHeight = Math.round(height * ratio);
    const canvas = document.createElement('canvas'); canvas.width = Math.max(32, targetWidth); canvas.height = Math.max(32, targetHeight);
    const context = canvas.getContext('2d');
    if (!context) throw new Error(t('image.processingUnavailable'));
    context.drawImage(bitmap, (canvas.width - targetWidth) / 2, (canvas.height - targetHeight) / 2, targetWidth, targetHeight);
    if (requireTransparent) {
      const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
      let clear = 0; let opaque = 0; let borderOpaque = false;
      for (let y = 0; y < canvas.height; y++) for (let x = 0; x < canvas.width; x++) {
        const alpha = pixels[(y * canvas.width + x) * 4 + 3];
        if (alpha < 10) clear++; if (alpha > 240) opaque++;
        if ((x === 0 || y === 0 || x === canvas.width - 1 || y === canvas.height - 1) && alpha > 10) borderOpaque = true;
      }
      if (clear < canvas.width * canvas.height * .1 || opaque < canvas.width * canvas.height * .01 || borderOpaque) throw new Error(t('image.transparentRequired'));
    }
    const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob(value => value ? resolve(value) : reject(new Error(t('image.invalid'))), 'image/png'));
    if (blob.size > 4 * 1024 * 1024) throw new Error(t('image.tooLargeAfterProcessing'));
    return new File([blob], 'illustration.png', { type: 'image/png' });
  } finally { bitmap.close(); }
}
