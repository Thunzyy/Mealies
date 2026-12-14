import { z } from 'zod';
import { ImageGenerationError } from './errors';

/**
 * The image providers Norish offers for pictures (Settings → AI & processing → Image generation).
 * Anthropic, Mistral, DeepSeek, Perplexity and Groq answer in text only, so they are not here.
 */
export const IMAGE_PROVIDERS = ['openai', 'azure', 'google', 'ollama', 'lm-studio', 'generic-openai'] as const;
export type ImageProvider = typeof IMAGE_PROVIDERS[number];

export interface ProviderNeeds { endpoint: boolean; key: 'required' | 'optional' }
export const providerNeeds = {
  openai: { endpoint: false, key: 'required' },
  azure: { endpoint: true, key: 'required' },
  google: { endpoint: false, key: 'required' },
  ollama: { endpoint: true, key: 'optional' },
  'lm-studio': { endpoint: true, key: 'optional' },
  'generic-openai': { endpoint: true, key: 'optional' },
} satisfies Record<ImageProvider, ProviderNeeds>;

export interface ImageProviderConfig { provider: ImageProvider; endpoint: string; model: string }

export type Json = string | number | boolean | null | Json[] | { [key: string]: Json };
export type JsonObject = { [key: string]: Json };
/** HTTP headers of one provider call; the key only ever travels here. */
export type ProviderHeaders = Record<string, string>;
export interface ProviderRequest { url: string; headers: ProviderHeaders; body: JsonObject }
export interface DrawnImage { base64: string; mimeType: 'image/jpeg' | 'image/png' | 'image/webp' }

/** Parameters a model may refuse; the size stands for width/height and Gemini's aspect ratio. */
export const OPTIONAL_PARAMETERS = ['quality', 'output_format', 'response_format', 'background', 'size'] as const;
export type OptionalParameter = typeof OPTIONAL_PARAMETERS[number];

const GOOGLE = 'https://generativelanguage.googleapis.com/v1beta';
const trimEnd = (value: string) => value.trim().replace(/\/+$/, '');
const azureBase = (endpoint: string) => {
  const base = trimEnd(endpoint);
  return base.endsWith('/openai') ? base : `${base}/openai`;
};
/** `/v1` is added unless the path already names a version (`…/v2`, `…/v1beta/openai`). */
const compatibleBase = (endpoint: string) => {
  const base = trimEnd(endpoint);
  return /\/v\d+(?:[a-z]+\d*)?(?=\/|$)/.test(base) ? base : `${base}/v1`;
};
const ollamaBase = (endpoint: string) => trimEnd(endpoint).replace(/\/api$/, '');

/** A Bearer header only when there is a key: self-hosted servers often take none. */
function bearer(apiKey: string): ProviderHeaders {
  return apiKey ? { Authorization: `Bearer ${apiKey}` } : {};
}

const without = (body: JsonObject, omit: ReadonlySet<string>): JsonObject =>
  Object.fromEntries(Object.entries(body).filter(([key]) => !omit.has(key)));

/** OpenAI's own image models: gpt-image and chatgpt-image draw JPEG at medium quality, dall-e wants b64_json. */
function openAIBody(model: string, prompt: string, omit: ReadonlySet<string>): JsonObject {
  const dalle = model.startsWith('dall-e');
  const size = omit.has('size') ? '1024x1024' : dalle ? '1792x1024' : '1536x1024';
  const body: JsonObject = dalle
    ? { model, prompt, n: 1, size, response_format: 'b64_json' }
    : { model, prompt, n: 1, size, quality: 'medium', output_format: 'jpeg' };
  return without(body, new Set([...omit].filter(key => key !== 'size')));
}

/** Self-hosted servers draw a 3:2 picture of a size they handle well, as base64. */
const SELF_HOSTED = { width: 1344, height: 896 };

export function buildImageRequest(config: ImageProviderConfig, apiKey: string, prompt: string, omit: ReadonlySet<string>): ProviderRequest {
  const { provider, model } = config;
  const json = { 'Content-Type': 'application/json' };
  switch (provider) {
    case 'openai':
      return { url: 'https://api.openai.com/v1/images/generations', headers: { ...json, Authorization: `Bearer ${apiKey}` }, body: openAIBody(model, prompt, omit) };
    case 'azure':
      return { url: `${azureBase(config.endpoint)}/v1/images/generations?api-version=v1`, headers: { ...json, 'api-key': apiKey }, body: openAIBody(model, prompt, omit) };
    case 'google': {
      const generationConfig: JsonObject = omit.has('size')
        ? { responseModalities: ['IMAGE'] }
        : { responseModalities: ['IMAGE'], imageConfig: { aspectRatio: '3:2' } };
      return {
        url: `${GOOGLE}/models/${encodeURIComponent(model)}:generateContent`,
        headers: { ...json, 'x-goog-api-key': apiKey },
        body: { contents: [{ parts: [{ text: prompt }] }], generationConfig },
      };
    }
    case 'ollama': {
      const frame = omit.has('size') ? { width: 1024, height: 1024 } : SELF_HOSTED;
      return { url: `${ollamaBase(config.endpoint)}/api/generate`, headers: { ...json, ...bearer(apiKey) }, body: { model, prompt, stream: false, ...frame } };
    }
    case 'lm-studio':
    case 'generic-openai': {
      const size = omit.has('size') ? '1024x1024' : `${SELF_HOSTED.width}x${SELF_HOSTED.height}`;
      return {
        url: `${compatibleBase(config.endpoint)}/images/generations`,
        headers: { ...json, ...bearer(apiKey) },
        body: without({ model, prompt, n: 1, size, response_format: 'b64_json' }, omit),
      };
    }
  }
}

/** The kind of picture, read from its first bytes rather than trusted from the answer. */
function sniff(base64: string): DrawnImage['mimeType'] | null {
  if (base64.startsWith('/9j/')) return 'image/jpeg';
  if (base64.startsWith('iVBORw0KGgo')) return 'image/png';
  if (base64.startsWith('UklGR')) return 'image/webp';
  return null;
}

// About 24 MB of picture at most: anything larger is not a recipe photo.
const MAX_BASE64 = 32 * 1024 * 1024;
const openAIImages = z.object({ data: z.array(z.object({ b64_json: z.string() })).min(1) });
const inline = z.object({ data: z.string() });
const geminiImages = z.object({ candidates: z.array(z.object({ content: z.object({
  parts: z.array(z.object({ inlineData: inline.optional(), inline_data: inline.optional() })),
}) })).min(1) });
const ollamaImages = z.object({ images: z.array(z.string()).optional(), image: z.string().optional() });

function base64Of(provider: ImageProvider, answer: Json): string | undefined {
  if (provider === 'google') {
    const parsed = geminiImages.safeParse(answer);
    return parsed.success ? parsed.data.candidates[0].content.parts.map(part => part.inlineData ?? part.inline_data).find(Boolean)?.data : undefined;
  }
  if (provider === 'ollama') {
    const parsed = ollamaImages.safeParse(answer);
    return parsed.success ? parsed.data.images?.[0] ?? parsed.data.image : undefined;
  }
  const parsed = openAIImages.safeParse(answer);
  return parsed.success ? parsed.data.data[0].b64_json : undefined;
}

export function parseImageResponse(provider: ImageProvider, answer: Json): DrawnImage {
  const base64 = base64Of(provider, answer)?.trim().replace(/\s+/g, '');
  const mimeType = base64 && base64.length <= MAX_BASE64 ? sniff(base64) : null;
  if (!base64 || !mimeType) throw new ImageGenerationError('invalid');
  return { base64, mimeType };
}

export function listModelsRequest(config: ImageProviderConfig, apiKey: string): ProviderRequest {
  const url = {
    openai: 'https://api.openai.com/v1/models',
    azure: `${azureBase(config.endpoint)}/v1/models?api-version=v1`,
    google: `${GOOGLE}/models?pageSize=1000`,
    ollama: `${ollamaBase(config.endpoint)}/api/tags`,
    'lm-studio': `${compatibleBase(config.endpoint)}/models`,
    'generic-openai': `${compatibleBase(config.endpoint)}/models`,
  }[config.provider];
  return { url, headers: modelListHeaders(config.provider, apiKey), body: {} };
}

function modelListHeaders(provider: ImageProvider, apiKey: string): ProviderHeaders {
  const keyHeader = provider === 'google' ? 'x-goog-api-key' : provider === 'azure' ? 'api-key' : null;
  return keyHeader ? Object.fromEntries([[keyHeader, apiKey]]) : bearer(apiKey);
}

const openAIModels = z.object({ data: z.array(z.object({ id: z.string() })) });
const googleModels = z.object({ models: z.array(z.object({ name: z.string(), supportedGenerationMethods: z.array(z.string()).optional() })) });
const ollamaModels = z.object({ models: z.array(z.object({ name: z.string() })) });
const OPENAI_IMAGE = /^(gpt-image|chatgpt-image|dall-e)/;

/** Image models where the provider tells them apart; every model where it cannot. Sorted, never throws. */
export function parseModels(provider: ImageProvider, answer: Json): string[] {
  const names = (() => {
    if (provider === 'google') {
      const parsed = googleModels.safeParse(answer);
      return parsed.success ? parsed.data.models
        .filter(model => model.name.includes('image') && model.supportedGenerationMethods?.includes('generateContent'))
        .map(model => model.name.replace(/^models\//, '')) : [];
    }
    if (provider === 'ollama') {
      const parsed = ollamaModels.safeParse(answer);
      return parsed.success ? parsed.data.models.map(model => model.name) : [];
    }
    const parsed = openAIModels.safeParse(answer);
    const ids = parsed.success ? parsed.data.data.map(model => model.id) : [];
    return provider === 'openai' || provider === 'azure' ? ids.filter(id => OPENAI_IMAGE.test(id)) : ids;
  })();
  return [...new Set(names)].sort((a, b) => a.localeCompare(b));
}
