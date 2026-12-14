import { z } from 'zod';
import { availableModelsSchema, modelSchema } from './analysis-contract';

export const imageProviderSchema = z.enum(['codex','grok','openai','gemini']);
export type ApiProvider = 'openai' | 'gemini' | 'anthropic';
export type ApiImageProvider = 'openai' | 'gemini';
const apiProviderSchema = z.enum(['openai','gemini','anthropic']);
const imageApiProviderSchema = z.enum(['openai','gemini']);
// Printable ASCII without spaces: a pasted key with a stray space or line break is refused, not truncated.
const apiKeySchema = z.string().min(20).max(400).regex(/^[\x21-\x7e]+$/);
const json = (value: Parameters<typeof JSON.stringify>[0], status = 200) => Response.json(value, { status });

export async function providerKey(db: D1Database, provider: ApiProvider) {
  return (await db.prepare('SELECT api_key FROM provider_keys WHERE provider=?').bind(provider).first<{ api_key: string }>())?.api_key ?? null;
}

async function listModels(provider: ApiImageProvider, key: string, fetchImpl: typeof fetch) {
  if (provider === 'openai') {
    const response = await fetchImpl('https://api.openai.com/v1/models', { headers: { Authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(15000) });
    if (!response.ok) throw new Error(String(response.status));
    const { data } = z.object({ data: z.array(z.object({ id: z.string() })) }).parse(await response.json());
    return data.map(model => model.id).filter(id => /^(gpt-image|chatgpt-image)/.test(id)).sort().map(id => ({ id, label: id }));
  }
  const response = await fetchImpl('https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000', { headers: { 'x-goog-api-key': key }, signal: AbortSignal.timeout(15000) });
  if (!response.ok) throw new Error(String(response.status));
  const { models } = z.object({ models: z.array(z.object({ name: z.string(), displayName: z.string().optional(), supportedGenerationMethods: z.array(z.string()).default([]) })) }).parse(await response.json());
  // Gemini image models answer generateContent; Imagen uses another endpoint and is left out.
  return models.filter(model => model.name.includes('image') && model.supportedGenerationMethods.includes('generateContent'))
    .map(model => ({ id: model.name.replace(/^models\//, ''), label: model.displayName ?? model.name.replace(/^models\//, '') }));
}

const ANTHROPIC_HEADERS = (key: string) => ({ 'x-api-key': key, 'anthropic-version': '2023-06-01' });

/** Text models usable for catalogue analysis, from the provider's own list endpoint. */
export async function listAnalysisModels(provider: ApiProvider, key: string, fetchImpl: typeof fetch): Promise<{ id: string; label: string }[]> {
  const get = async (url: string, headers: Record<string, string>) => {
    const response = await fetchImpl(url, { headers, signal: AbortSignal.timeout(15000) });
    if (!response.ok) throw new Error(String(response.status));
    return response.json();
  };
  let models: { id: string; label: string }[];
  if (provider === 'openai') {
    const { data } = z.object({ data: z.array(z.object({ id: z.string() })) }).parse(await get('https://api.openai.com/v1/models', { Authorization: `Bearer ${key}` }));
    models = data.map(model => model.id).filter(id => /^(gpt-|o\d)/.test(id) && !/image|audio|realtime|transcribe|tts|search/.test(id)).sort().map(id => ({ id, label: id }));
  } else if (provider === 'anthropic') {
    const { data } = z.object({ data: z.array(z.object({ id: z.string(), display_name: z.string().optional() })) }).parse(await get('https://api.anthropic.com/v1/models?limit=100', ANTHROPIC_HEADERS(key)));
    models = data.map(model => ({ id: model.id, label: model.display_name ?? model.id }));
  } else {
    const { models: list } = z.object({ models: z.array(z.object({ name: z.string(), displayName: z.string().optional(), supportedGenerationMethods: z.array(z.string()).default([]) })) }).parse(await get('https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000', { 'x-goog-api-key': key }));
    models = list.filter(model => !model.name.includes('image') && model.supportedGenerationMethods.includes('generateContent'))
      .map(model => ({ id: model.name.replace(/^models\//, ''), label: model.displayName ?? model.name.replace(/^models\//, '') }));
  }
  return models.filter(model => modelSchema.safeParse(model.id).success).slice(0, 50);
}

export async function providerRoutes(request: Request, db: D1Database, actor: 'admin' | 'automation', fetchImpl: typeof fetch = fetch): Promise<Response | null> {
  const url = new URL(request.url);
  if (url.pathname !== '/api/admin/provider-keys' && url.pathname !== '/api/admin/image-models') return null;
  if (actor !== 'admin') return json({ error: 'Administration requise.' }, 403);
  if (url.pathname === '/api/admin/provider-keys' && request.method === 'GET') {
    const rows = (await db.prepare('SELECT provider,updated_at FROM provider_keys').all<{ provider: ApiProvider; updated_at: string }>()).results;
    const status = (provider: ApiProvider) => { const row = rows.find(item => item.provider === provider); return { configured: !!row, updatedAt: row?.updated_at ?? null }; };
    return json({ openai: status('openai'), gemini: status('gemini'), anthropic: status('anthropic') });
  }
  if (url.pathname === '/api/admin/provider-keys' && request.method === 'PUT') {
    const text = await request.text();
    if (text.length > 2000) return json({ error: 'Corps trop volumineux.' }, 413);
    const input = z.object({ provider: apiProviderSchema, apiKey: apiKeySchema.nullable() }).strict().safeParse(JSON.parse(text));
    if (!input.success) return json({ error: 'Clé invalide : collez la clé complète, sans espace.' }, 400);
    if (input.data.apiKey === null) await db.prepare('DELETE FROM provider_keys WHERE provider=?').bind(input.data.provider).run();
    else await db.prepare('INSERT INTO provider_keys VALUES(?,?,?) ON CONFLICT(provider) DO UPDATE SET api_key=excluded.api_key,updated_at=excluded.updated_at').bind(input.data.provider, input.data.apiKey, new Date().toISOString()).run();
    await db.prepare("INSERT INTO audit(actor,action,entity_id,created_at) VALUES('admin',?,?,?)").bind(input.data.apiKey === null ? 'provider_key_delete' : 'provider_key_set', input.data.provider, new Date().toISOString()).run();
    return json({ saved: true });
  }
  if (url.pathname === '/api/admin/image-models' && request.method === 'GET') {
    const provider = imageApiProviderSchema.safeParse(url.searchParams.get('provider'));
    if (!provider.success) return json({ error: 'Fournisseur inconnu.' }, 400);
    const key = await providerKey(db, provider.data);
    if (!key) return json({ error: 'Enregistrez d’abord la clé API.' }, 409);
    try { return json({ models: availableModelsSchema.parse((await listModels(provider.data, key, fetchImpl)).filter(model => modelSchema.safeParse(model.id).success).slice(0, 50)) }); }
    catch { return json({ error: 'Le fournisseur a refusé la clé ou ne répond pas.' }, 502); }
  }
  return json({ error: 'Méthode indisponible.' }, 405);
}
