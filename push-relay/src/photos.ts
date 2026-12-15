import { photoSide } from '../../src/lib/push/contract.ts';

// Accept only the small baseline JPEG produced by the mobile canvas. No EXIF or other app metadata.
export function validPhoto(base64: string) {
  const bytes = atob(base64);
  const word = (offset: number) => bytes.charCodeAt(offset) * 256 + bytes.charCodeAt(offset + 1);
  if (word(0) !== 0xffd8 || word(bytes.length - 2) !== 0xffd9) return false;
  let frame = false;
  for (let i = 2; i + 4 < bytes.length;) {
    const marker = word(i);
    const length = word(i + 2);
    if (length < 2 || i + 2 + length >= bytes.length) return false;
    if (marker === 0xffc0) {
      if (frame || length !== 17 || word(i + 5) !== photoSide || word(i + 7) !== photoSide) return false;
      frame = true;
    } else if (marker === 0xffda) {
      return frame && i + 4 + length < bytes.length;
    } else if (![0xffe0, 0xffdb, 0xffc4, 0xffdd].includes(marker)) return false;
    i += 2 + length;
  }
  return false;
}

export function photoResponse(jpeg: string) {
  const bytes = Uint8Array.from(atob(jpeg), character => character.charCodeAt(0));
  return new Response(bytes, { headers: {
    'Content-Type': 'image/jpeg', 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer', 'Content-Security-Policy': "default-src 'none'",
  } });
}
