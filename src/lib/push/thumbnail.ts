import { ClipOp, FilterMode, ImageFormat, MipmapMode, Skia, type SkImage } from '@shopify/react-native-skia';
import { maxPhotoCharacters, photoSide } from './contract';

// Flatten onto a warm opaque surface. Cutouts keep their margins, photographs fill the square.
export function thumbnail(subject?: SkImage, avatar?: SkImage, cutout = false) {
  const primary = subject ?? avatar;
  if (!primary) return;
  const surface = Skia.Surface.MakeOffscreen(photoSide, photoSide);
  if (!surface) return;
  const canvas = surface.getCanvas();
  const paint = Skia.Paint();
  paint.setAntiAlias(true);
  function draw(image: SkImage, x: number, y: number, size: number, contain: boolean) {
    const w = image.width();
    const h = image.height();
    const side = Math.min(w, h);
    const scale = size / Math.max(w, h);
    const source = contain ? Skia.XYWHRect(0, 0, w, h) : Skia.XYWHRect((w - side) / 2, (h - side) / 2, side, side);
    const dest = contain ? Skia.XYWHRect(x + (size - w * scale) / 2, y + (size - h * scale) / 2, w * scale, h * scale)
      : Skia.XYWHRect(x, y, size, size);
    canvas.drawImageRectOptions(image, source, dest, FilterMode.Linear, MipmapMode.None, paint);
  }
  try {
    canvas.clear(Skia.Color('#FFF8ED'));
    if (subject && cutout) draw(subject, 12, 12, avatar ? 205 : 232, true);
    else draw(primary, 0, 0, photoSide, false);
    if (subject && avatar) {
      paint.setColor(Skia.Color('#FFF8ED'));
      canvas.drawCircle(193, 193, 58, paint);
      canvas.clipRRect(Skia.RRectXY(Skia.XYWHRect(142, 142, 102, 102), 51, 51), ClipOp.Intersect, true);
      draw(avatar, 142, 142, 102, false);
    }
    const snapshot = surface.makeImageSnapshot();
    try {
      for (const quality of [82, 62, 42]) {
        const jpeg = snapshot.encodeToBase64(ImageFormat.JPEG, quality);
        if (jpeg && jpeg.length <= maxPhotoCharacters) return jpeg;
      }
    } finally { snapshot.dispose(); }
  } finally { paint.dispose(); surface.dispose(); }
}
