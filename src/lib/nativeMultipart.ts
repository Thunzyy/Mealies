export interface NativeFile { name: string; type: string; bytes: () => Promise<Uint8Array> }
export interface NativeFilePart { uri: string; name?: string; type?: string }
export type NativePart = { name: string; value: string } | { name: string; file: NativeFilePart };

/** A request description, not a Blob or a pretend browser FormData instance. */
export class NativeMultipart {
  readonly parts: NativePart[] = [];
  append(name: string, value: string): void { this.parts.push({name, value}); }
  appendFile(name: string, file: NativeFilePart): void { this.parts.push({name, file}); }
}

// Expo 57's installed FormData patch accepts objects with bytes(), and its
// convertFormDataAsync serializer consumes that method (covered by the test
// against the installed Expo implementation). DOM declarations omit this API.
interface ExpoMultipart extends FormData {
  append(name: string, value: string | Blob | NativeFile): void;
}

export function normalizeNativeMultipart(form: NativeMultipart, openFile: (uri: string) => NativeFile): FormData {
  // SAFETY: Expo patches global FormData during app startup. The interface
  // models the actual Expo serializer contract, never claims a file is a Blob.
  const normalized = new FormData() as ExpoMultipart;
  for (const part of form.parts) {
    if ('file' in part) {
      const file = openFile(part.file.uri);
      normalized.append(part.name, {
        name: part.file.name ?? file.name,
        type: part.file.type ?? file.type,
        bytes: () => file.bytes(),
      });
    } else normalized.append(part.name, part.value);
  }
  return normalized;
}
