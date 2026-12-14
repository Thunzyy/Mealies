import * as SecureStore from 'expo-secure-store';
import { z } from 'zod';
import { parseJson, proxyHeaderSchema } from './mealieSchemas';
import { cachedRead } from './cachedRead';

export const PROXY_HEADERS_KEY = 'mealie_go.proxy_headers';

const record = cachedRead(readProxyHeaderRecord);

/** The same session headers must protect images, exports and API requests. Read once, until they change. */
export const peekProxyHeaderRecord = record.peek;

export function getProxyHeaderRecord(): Promise<Record<string, string>> {
  return record.get();
}

/** Called by every write of the session headers. */
export function forgetProxyHeaderRecord() { record.forget(); }

async function readProxyHeaderRecord(): Promise<Record<string, string>> {
  const raw = await SecureStore.getItemAsync(PROXY_HEADERS_KEY);
  const headers = raw ? parseJson(raw, z.array(proxyHeaderSchema), 'En-têtes enregistrés') : [];
  const result: Record<string, string> = {};
  for (const item of headers) if (item.name.trim()) result[item.name.trim()] = item.value.trim();
  return result;
}
