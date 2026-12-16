import { FilterMode, ImageFormat, MipmapMode, Skia, type SkImage } from '@shopify/react-native-skia';
import { maxAvatarCharacters, maxPhotoCharacters, photoSide } from './contract';

// Keep the original alpha channel for catalogue cutouts. Shrink them instead
// of flattening to JPEG when detailed artwork exceeds the relay budget.
export function thumbnail(image?: SkImage, kind: 'photo' | 'avatar' | 'cutout' = 'photo') {
  if (!image) return;
  const cutout = kind === 'cutout';
  const limit = kind === 'avatar' ? maxAvatarCharacters : maxPhotoCharacters;
  const w = image.width(), h = image.height(), side = Math.min(w, h);
  const source = cutout ? Skia.XYWHRect(0, 0, w, h) : Skia.XYWHRect((w-side)/2, (h-side)/2, side, side);
  for (const size of cutout ? [128, 96, 64] : [photoSide]) {
    const surface = Skia.Surface.MakeOffscreen(size, size);
    if (!surface) return;
    const paint = Skia.Paint();
    try {
      const canvas = surface.getCanvas();
      canvas.clear(Skia.Color('transparent'));
      const scale = size / Math.max(w, h);
      const dest = cutout ? Skia.XYWHRect((size-w*scale)/2, (size-h*scale)/2, w*scale, h*scale)
        : Skia.XYWHRect(0, 0, size, size);
      canvas.drawImageRectOptions(image, source, dest, FilterMode.Linear, MipmapMode.None, paint);
      const snapshot = surface.makeImageSnapshot();
      try {
        for (const quality of cutout ? [100] : [82, 62, 42, 28]) {
          const encoded = snapshot.encodeToBase64(cutout ? ImageFormat.PNG : ImageFormat.JPEG, quality);
          if (encoded && encoded.length <= limit) return encoded;
        }
      } finally { snapshot.dispose(); }
    } finally { paint.dispose(); surface.dispose(); }
  }
}
