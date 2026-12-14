import { analysisPrompt, analysisSchema } from './analysis-prompt.mjs';

// Shared by the Worker and the Node relay: only fetch, AbortSignal and JSON.
// Keys travel in headers only; thrown errors carry a bare code, never a key or a response body.
const TIMEOUT_MS = 120000;

function endpoint(provider, model, apiKey, prompt) {
  if (provider === 'openai') return { url: 'https://api.openai.com/v1/responses', headers: { Authorization: `Bearer ${apiKey}` },
    body: { model, input: prompt, text: { format: { type: 'json_schema', name: 'decision', strict: true, schema: analysisSchema } } },
    read: data => data.output.find(item => item.type === 'message').content.find(part => part.type === 'output_text').text };
  if (provider === 'anthropic') return { url: 'https://api.anthropic.com/v1/messages', headers: { 'x-api-key': apiKey, 'anthropic-version': '2023-06-01' },
    body: { model, max_tokens: 2048, messages: [{ role: 'user', content: prompt }], output_config: { format: { type: 'json_schema', schema: analysisSchema } } },
    read: data => data.content.find(part => part.type === 'text').text };
  if (provider === 'gemini') return { url: `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, headers: { 'x-goog-api-key': apiKey },
    body: { contents: [{ parts: [{ text: prompt }] }], generationConfig: { responseMimeType: 'application/json', responseJsonSchema: analysisSchema } },
    read: data => data.candidates[0].content.parts[0].text };
  throw new Error('analysis_failed');
}

export async function analyseWithApi({ provider, model, apiKey, job, signal, fetchImpl = fetch }) {
  const timeout = AbortSignal.timeout(TIMEOUT_MS);
  const combined = signal ? AbortSignal.any([signal, timeout]) : timeout;
  try {
    const target = endpoint(provider, model, apiKey, analysisPrompt(job));
    const response = await fetchImpl(target.url, { method: 'POST', signal: combined, headers: { 'Content-Type': 'application/json', ...target.headers }, body: JSON.stringify(target.body) });
    if (response.status === 404) throw new Error('model_unavailable');
    if (!response.ok) throw new Error('analysis_failed');
    return JSON.parse(target.read(await response.json()));
  } catch (error) {
    if (combined.aborted) throw new Error('timeout');
    if (error instanceof Error && error.message === 'model_unavailable') throw error;
    throw new Error('analysis_failed');
  }
}
