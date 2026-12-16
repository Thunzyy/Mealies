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

// Skia produces non-interlaced, 8-bit RGBA cutouts. Bound dimensions before
// handing the bytes to a native decoder, and refuse text, EXIF and animation.
export function validCutout(base64: string) {
  const bytes = atob(base64);
  if (!bytes.startsWith('\x89PNG\r\n\x1a\n')) return false;
  const word = (offset: number) => bytes.charCodeAt(offset)*16777216 + bytes.charCodeAt(offset+1)*65536
    + bytes.charCodeAt(offset+2)*256 + bytes.charCodeAt(offset+3);
  let pixels = false;
  for (let i=8; i+12<=bytes.length;) {
    const length = word(i), type = bytes.slice(i+4,i+8);
    const end = i+12+length;
    if (end>bytes.length) return false;
    if (i===8) {
      if (type!=='IHDR' || length!==13 || ![64,96,128].includes(word(i+8)) || word(i+8)!==word(i+12)
        || bytes.slice(i+16,i+21)!=='\x08\x06\0\0\0') return false;
    } else if (type==='IDAT') pixels ||= length>0;
    else if (type==='IEND') return pixels && !length && end===bytes.length;
    else if (!['sRGB','sBIT','gAMA','cHRM'].includes(type)) return false;
    i=end;
  }
  return false;
}

export function photoResponse(jpeg: string) {
  const bytes = Uint8Array.from(atob(jpeg), character => character.charCodeAt(0));
  return new Response(bytes, { headers: {
    'Content-Type': jpeg.startsWith('iVBOR') ? 'image/png' : 'image/jpeg', 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer', 'Content-Security-Policy': "default-src 'none'",
  } });
}
