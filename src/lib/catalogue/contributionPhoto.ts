import { ImageManipulator, SaveFormat, type ImageRef } from 'expo-image-manipulator';
import { File } from 'expo-file-system';
import { fetch as expoFetch } from 'expo/fetch';
import { NativeMultipart, normalizeNativeMultipart } from '../nativeMultipart';
import { MAX_TOOL_PHOTO_BYTES } from './localToolPhoto';

const maxBytes = 1_200_000;
const signature = [137, 80, 78, 71, 13, 10, 26, 10];

function checkActive(signal: AbortSignal) {
  if (signal.aborted) throw new Error('aborted');
}

/** Keep the whole subject at its oriented aspect ratio within the CMS limits. */
export function contributionDimensions(width: number, height: number) {
  if (![width, height].every(n => Number.isSafeInteger(n) && n > 0)) throw new Error('invalid-photo');
  const scale = Math.max(32 / Math.min(width, height), Math.min(1, 512 / Math.max(width, height)));
  const size = { width: Math.round(width * scale), height: Math.round(height * scale) };
  if (Math.max(size.width, size.height) > 512) throw new Error('invalid-photo');
  return size;
}

// Native encoders can add optional EXIF/text/profile chunks. Send only the
// raster, retaining the encoder's original CRCs. The Worker also validates it.
export function contributionPixels(bytes: Uint8Array) {
  if (bytes.length < 45 || bytes.length > maxBytes || signature.some((b, i) => bytes[i] !== b)) throw new Error('invalid-photo');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if ([view.getUint32(16), view.getUint32(20)].some(n => n < 32 || n > 512) ||
      bytes[24] !== 8 || (bytes[25] !== 2 && bytes[25] !== 6) || bytes[28] !== 0) throw new Error('invalid-photo');
  const chunks = [bytes.subarray(0, 8)];
  let size = 8, offset = 8, hasData = false, complete = false;
  while (offset + 12 <= bytes.length) {
    const length = view.getUint32(offset);
    const end = offset + length + 12;
    if (end > bytes.length) throw new Error('invalid-photo');
    const type = String.fromCharCode(...bytes.subarray(offset + 4, offset + 8));
    if (offset === 8 && (type !== 'IHDR' || length !== 13)) throw new Error('invalid-photo');
    if (type === 'IDAT') hasData = true;
    if (type === 'IEND') complete = end === bytes.length && length === 0;
    if (type === 'IHDR' || type === 'IDAT' || type === 'IEND') {
      chunks.push(bytes.subarray(offset, end)); size += end - offset;
    }
    offset = end;
  }
  if (!hasData || !complete) throw new Error('invalid-photo');
  const result = new Uint8Array(size);
  let at = 0;
  for (const chunk of chunks) { result.set(chunk, at); at += chunk.length; }
  return result;
}

async function prepareImage(uri: string, signal: AbortSignal) {
  checkActive(signal);
  if (!/^(file|content):\/\//i.test(uri)) throw new Error('invalid-photo');
  const source = new File(uri);
  if (!source.exists || source.size <= 0 || source.size > MAX_TOOL_PHOTO_BYTES) throw new Error('invalid-photo');
  const context = ImageManipulator.manipulate(uri);
  let original: ImageRef | undefined, resized: ImageRef | undefined;
  try {
    // The native loader applies orientation before exposing these dimensions.
    original = await context.renderAsync();
    checkActive(signal);
    context.resize(contributionDimensions(original.width, original.height));
    resized = await context.renderAsync();
    checkActive(signal);
    const result = await resized.saveAsync({ format: SaveFormat.PNG });
    if (result.uri === uri) throw new Error('invalid-photo');
    return new File(result.uri);
  } finally {
    resized?.release(); original?.release(); context.release();
  }
}

export async function uploadContributionPhoto(origin: string, name: string, language: string, uri: string, signal: AbortSignal) {
  const temp = await prepareImage(uri, signal);
  try {
    checkActive(signal);
    if (!temp.exists || temp.size <= 0 || temp.size > maxBytes) throw new Error('invalid-photo');
    const form = new NativeMultipart();
    form.append('kind', 'tool'); form.append('name', name); form.append('language', language); form.append('consent', 'true');
    form.appendFile('image', { uri: temp.uri, name: 'utensil.png', type: 'image/png' });
    const body = normalizeNativeMultipart(form, () => ({
      name: 'utensil.png', type: 'image/png', bytes: async () => {
        const data = await temp.bytes(); checkActive(signal); return contributionPixels(data);
      },
    }));
    // expo/fetch supplies the multipart boundary and honours redirect/credentials on both platforms.
    return await expoFetch(origin + '/api/contributions/photo', { method: 'POST', body, signal, redirect: 'error', credentials: 'omit' });
  } finally {
    if (temp.exists) temp.delete();
  }
}
