export const MAX_IMAGE_BYTES = 4 * 1024 * 1024;
const signature = [137, 80, 78, 71, 13, 10, 26, 10];
const crcTable = Uint32Array.from({ length: 256 }, (_, value) => {
  let crc = value;
  for (let bit = 0; bit < 8; bit++) crc = crc & 1 ? 0xedb88320 ^ (crc >>> 1) : crc >>> 1;
  return crc >>> 0;
});
function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of bytes) crc = crcTable[(crc ^ byte) & 255] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

/** Validate prepared RGBA PNGs using native decompression within the free Worker CPU limit. */
export async function validateUploadedPng(bytes: Uint8Array, options?: { maxDimension: number; allowRgb: boolean }): Promise<Uint8Array> {
  if (bytes.length < 45 || bytes.length > MAX_IMAGE_BYTES || signature.some((byte, index) => bytes[index] !== byte)) throw new Error('PNG requis, maximum 4 Mo.');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const width = view.getUint32(16); const height = view.getUint32(20);
  const dimension = options?.maxDimension ?? 2048;
  if (width < 32 || height < 32 || width > dimension || height > dimension) throw new Error(`Dimensions attendues : 32 à ${dimension} pixels.`);
  const rgb = options?.allowRgb && bytes[25] === 2;
  if (bytes[24] !== 8 || (!rgb && bytes[25] !== 6) || bytes[26] !== 0 || bytes[27] !== 0 || bytes[28] !== 0) throw new Error('Format de pixels PNG non pris en charge.');
  const chunks: Uint8Array[] = [bytes.subarray(0, 8)];
  const compressed: Uint8Array[] = [];
  let offset = 8; let ended = false; let dataEnded = false;
  while (offset < bytes.length) {
    if (bytes.length - offset < 12) throw new Error('PNG tronqué.');
    const length = view.getUint32(offset); const end = offset + length + 12;
    if (end > bytes.length) throw new Error('PNG tronqué.');
    const type = String.fromCharCode(...bytes.subarray(offset + 4, offset + 8));
    if (offset === 8 && (type !== 'IHDR' || length !== 13)) throw new Error('En-tête PNG invalide.');
    if (offset !== 8 && type === 'IHDR') throw new Error('En-tête PNG dupliqué.');
    if (crc32(bytes.subarray(offset + 4, end - 4)) !== view.getUint32(end - 4)) throw new Error('CRC PNG invalide.');
    if (type === 'IDAT') {
      if (dataEnded) throw new Error('Données PNG discontinues.');
      compressed.push(bytes.subarray(offset + 8, end - 4));
    } else if (compressed.length) dataEnded = true;
    if (['IHDR', 'IDAT', 'IEND'].includes(type)) chunks.push(bytes.subarray(offset, end));
    else if (type[0] === type[0].toUpperCase() && type !== 'PLTE') throw new Error('Bloc PNG non pris en charge.');
    offset = end;
    if (type === 'IEND') { if (length !== 0) throw new Error('Fin PNG invalide.'); ended = true; break; }
  }
  if (!ended || offset !== bytes.length || !compressed.length) throw new Error('Fin PNG invalide.');
  const stream = new ReadableStream<BufferSource>({ start(controller) { for (const chunk of compressed) controller.enqueue(new Uint8Array(chunk)); controller.close(); } });
  const reader = stream.pipeThrough(new DecompressionStream('deflate')).getReader();
  const stride = width * (rgb ? 3 : 4) + 1; const expected = stride * height;
  let total = 0;
  try {
    while (true) {
      const part = await reader.read(); if (part.done) break;
      if (total + part.value.length > expected) throw new Error('Données PNG trop volumineuses.');
      for (let index = (stride - total % stride) % stride; index < part.value.length; index += stride) {
        if (part.value[index] > 4) throw new Error('Filtre PNG invalide.');
      }
      total += part.value.length;
    }
  } finally { await reader.cancel(); }
  if (total !== expected) throw new Error('Données PNG incomplètes.');
  const clean = new Uint8Array(chunks.reduce((sum, chunk) => sum + chunk.length, 0));
  let at = 0; for (const chunk of chunks) { clean.set(chunk, at); at += chunk.length; }
  return clean;
}
