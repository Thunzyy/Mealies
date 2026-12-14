import { buildImageRequest, listModelsRequest, OPTIONAL_PARAMETERS, parseImageResponse, parseModels,
  type DrawnImage, type ImageProviderConfig, type Json, type JsonObject, type OptionalParameter } from './providers';
import { failureFor, ImageGenerationError } from './errors';

export { ImageGenerationError } from './errors';

interface FetchInit { method: string; headers: Record<string, string>; body?: string; signal?: AbortSignal }
interface FetchAnswer { ok: boolean; status: number; text: () => Promise<string> }
export type FetchLike = (url: string, init: FetchInit) => Promise<FetchAnswer>;

/** A picture takes a while; past three minutes the provider is not coming back. */
export const DRAW_TIMEOUT_MS = 180_000;
const LIST_TIMEOUT_MS = 20_000;

// Parameters a model refused once stay out of its later requests while the app runs (as in Norish).
const refused = new Map<string, Set<OptionalParameter>>();
const refusedFor = (config: ImageProviderConfig) => {
  const key = `${config.provider}:${config.endpoint}:${config.model}`;
  let set = refused.get(key);
  if (!set) { set = new Set(); refused.set(key, set); }
  return set;
};

const SIZE_WORDS = /\bsize\b|width|height|aspect_?ratio|aspectratio/i;
/** The optional parameter a 400/422 names, among those the request carried. */
function refusedParameter(status: number, text: string, body: JsonObject): OptionalParameter | null {
  if (status !== 400 && status !== 422) return null;
  const flat = JSON.stringify(body);
  for (const name of OPTIONAL_PARAMETERS) {
    if (name === 'size') { if (SIZE_WORDS.test(text) && /size|width|aspectRatio/.test(flat)) return 'size'; continue; }
    if (name in body && text.includes(name)) return name;
  }
  return null;
}

function parseJson(text: string): Json {
  try {
    // SAFETY: JSON.parse yields JSON values only; each caller parses the shape with zod.
    return JSON.parse(text) as Json;
  } catch {
    throw new ImageGenerationError('invalid');
  }
}

/** Runs one request under a timeout and the caller's signal, telling a cancel from a timeout. */
async function send(fetchImpl: FetchLike, url: string, init: Omit<FetchInit, 'signal'>, timeoutMs: number, signal?: AbortSignal) {
  if (signal?.aborted) throw new ImageGenerationError('cancelled');
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => { timedOut = true; controller.abort(); }, timeoutMs);
  const cancel = () => controller.abort();
  signal?.addEventListener('abort', cancel);
  try {
    const answer = await fetchImpl(url, { ...init, signal: controller.signal });
    return { status: answer.status, ok: answer.ok, text: await answer.text() };
  } catch {
    if (signal?.aborted) throw new ImageGenerationError('cancelled');
    throw new ImageGenerationError(timedOut ? 'timeout' : 'network');
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', cancel);
  }
}

export interface DrawRequest {
  config: ImageProviderConfig; apiKey: string; prompt: string; signal?: AbortSignal; fetchImpl: FetchLike;
}

/** Draws one picture. A parameter the model refuses is dropped and the request sent again, once per parameter. */
export async function drawImage({ config, apiKey, prompt, signal, fetchImpl }: DrawRequest): Promise<DrawnImage> {
  const omit = refusedFor(config);
  for (let attempt = 0; attempt <= OPTIONAL_PARAMETERS.length; attempt += 1) {
    const request = buildImageRequest(config, apiKey, prompt, omit);
    const answer = await send(fetchImpl, request.url, { method: 'POST', headers: request.headers, body: JSON.stringify(request.body) }, DRAW_TIMEOUT_MS, signal);
    if (answer.ok) return parseImageResponse(config.provider, parseJson(answer.text));
    const parameter = refusedParameter(answer.status, answer.text, request.body);
    if (!parameter || omit.has(parameter)) throw new ImageGenerationError(failureFor(answer.status, answer.text));
    omit.add(parameter);
  }
  throw new ImageGenerationError('model');
}

/** The image models the key can use; listing them is also how Settings checks the key. */
export async function listImageModels(config: ImageProviderConfig, apiKey: string, fetchImpl: FetchLike, signal?: AbortSignal): Promise<string[]> {
  const request = listModelsRequest(config, apiKey);
  const answer = await send(fetchImpl, request.url, { method: 'GET', headers: request.headers }, LIST_TIMEOUT_MS, signal);
  if (!answer.ok) throw new ImageGenerationError(failureFor(answer.status, answer.text));
  return parseModels(config.provider, parseJson(answer.text));
}
