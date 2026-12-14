import { decode, encode, convertIndexedToRgb } from 'fast-png';
import { Unzlib } from 'fflate';

export const MAX_IMAGE_BYTES = 4 * 1024 * 1024;
export function cleanCataloguePng(bytes: Uint8Array): Buffer {
  const buffer = Buffer.from(bytes);
  if (buffer.length < 33 || buffer.length > MAX_IMAGE_BYTES || buffer.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a') {
    throw new Error('Une image PNG de moins de 4 Mo est requise.');
  }
  const width = buffer.readUInt32BE(16);
  const height = buffer.readUInt32BE(20);
  if (width < 32 || height < 32 || width > 2048 || height > 2048) throw new Error('Dimensions attendues : 32 à 2048 pixels.');
  let offset = 8;
  const chunks: Buffer[] = [buffer.subarray(0, 8)];
  let inflated = 0;
  const inflater = new Unzlib(chunk => {
    inflated += chunk.length;
    if (inflated > width * height * 8 + height * 16 + 4096) throw new Error('Données PNG décompressées trop volumineuses.');
  });
  while (offset < buffer.length) {
    if (buffer.length - offset < 12) throw new Error('PNG incomplet.');
    const start = offset;
    const length = buffer.readUInt32BE(offset);
    const type = buffer.toString('ascii', offset + 4, offset + 8);
    offset += length + 12;
    if (offset > buffer.length) throw new Error('PNG incomplet.');
    if (type === 'IDAT') {
      for (let at = start + 8; at < offset - 4; at += 512) inflater.push(buffer.subarray(at, Math.min(at + 512, offset - 4)), false);
    }
    if (['IHDR', 'PLTE', 'IDAT', 'IEND', 'tRNS'].includes(type)) chunks.push(buffer.subarray(start, offset));
    if (type === 'IEND') break;
  }
  if (offset !== buffer.length || buffer.toString('ascii', offset - 8, offset - 4) !== 'IEND') throw new Error('Fin PNG invalide.');
  inflater.push(new Uint8Array(), true);
  // Exclude compressed metadata before decoding, so profiles/text cannot expand unboundedly.
  const decoded = decode(Buffer.concat(chunks), { checkCrc: true });
  const data = decoded.palette ? convertIndexedToRgb(decoded) : decoded.data;
  const channels = decoded.palette ? decoded.palette[0].length : decoded.channels;
  if (!decoded.palette && decoded.depth < 8) throw new Error('Exportez ce PNG en RGB ou RGBA 8 bits.');
  const rgba = new Uint8Array(width * height * 4);
  const scale = decoded.depth === 16 && !decoded.palette ? 257 : 1;
  for (let pixel = 0; pixel < width * height; pixel++) {
    const start = pixel * channels;
    const gray = channels < 3;
    rgba[pixel * 4] = Math.round(data[start] / scale);
    rgba[pixel * 4 + 1] = Math.round(data[start + (gray ? 0 : 1)] / scale);
    rgba[pixel * 4 + 2] = Math.round(data[start + (gray ? 0 : 2)] / scale);
    const transparent = decoded.transparency && Array.from(decoded.transparency).every((value, index) => data[start + index] === value);
    rgba[pixel * 4 + 3] = transparent ? 0 : channels === 2 || channels === 4 ? Math.round(data[start + channels - 1] / scale) : 255;
  }
  // Re-encoding drops text, EXIF and ancillary chunks and standardizes RGBA.
  const clean = Buffer.from(encode({ width, height, data: rgba, channels: 4, depth: 8 }));
  if (clean.length > MAX_IMAGE_BYTES) throw new Error('Image trop volumineuse après traitement.');
  return clean;
}

export async function sha256(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new Uint8Array(bytes));
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
}
