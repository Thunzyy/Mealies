import test from 'node:test';
import assert from 'node:assert/strict';
import { analyseWithApi } from '../scripts/analysis-api.mjs';
import { analysisPrompt, analysisSchema } from '../scripts/analysis-prompt.mjs';

const job = { name: 'oignon nouveau', language: 'fr', kind: 'food', catalogue: [{ id: 'onion', kind: 'food', labels: ['oignon'] }] };
const decision = { action: 'link', entryId: 'onion', kind: 'food', confidence: 0.95, reason: 'Variante.', names: { fr: '', en: '', de: '' } };
const key = 'sk-secret-' + 'k'.repeat(30);

function capture(responseBody, status = 200) {
  const calls = [];
  const fetchImpl = async (url, init) => { calls.push({ url: String(url), headers: new Headers(init.headers), body: JSON.parse(init.body), signal: init.signal }); return new Response(JSON.stringify(responseBody), { status }); };
  return { calls, fetchImpl };
}

test('analyseWithApi builds the openai request', async () => {
  const { calls, fetchImpl } = capture({ output: [{ type: 'reasoning' }, { type: 'message', content: [{ type: 'output_text', text: JSON.stringify(decision) }] }] });
  assert.deepEqual(await analyseWithApi({ provider: 'openai', model: 'gpt-5.5', apiKey: key, job, fetchImpl }), decision);
  const [call] = calls;
  assert.equal(call.url, 'https://api.openai.com/v1/responses');
  assert.ok(!call.url.includes(key));
  assert.equal(call.headers.get('Authorization'), `Bearer ${key}`);
  assert.equal(call.body.model, 'gpt-5.5');
  assert.deepEqual(call.body.text.format, { type: 'json_schema', name: 'decision', strict: true, schema: analysisSchema });
  assert.equal(call.body.input, analysisPrompt(job));
});

test('analyseWithApi builds the anthropic request', async () => {
  const { calls, fetchImpl } = capture({ content: [{ type: 'text', text: JSON.stringify(decision) }] });
  assert.deepEqual(await analyseWithApi({ provider: 'anthropic', model: 'claude-sonnet-5-5', apiKey: key, job, fetchImpl }), decision);
  const [call] = calls;
  assert.equal(call.url, 'https://api.anthropic.com/v1/messages');
  assert.ok(!call.url.includes(key));
  assert.equal(call.headers.get('x-api-key'), key);
  assert.equal(call.headers.get('anthropic-version'), '2023-06-01');
  assert.equal(call.body.max_tokens, 2048);
  assert.equal(call.body.messages[0].role, 'user');
  assert.deepEqual(call.body.output_config, { format: { type: 'json_schema', schema: analysisSchema } });
});

test('analyseWithApi builds the gemini request', async () => {
  const { calls, fetchImpl } = capture({ candidates: [{ content: { parts: [{ text: JSON.stringify(decision) }] } }] });
  assert.deepEqual(await analyseWithApi({ provider: 'gemini', model: 'gemini-3-pro', apiKey: key, job, fetchImpl }), decision);
  const [call] = calls;
  assert.equal(call.url, 'https://generativelanguage.googleapis.com/v1beta/models/gemini-3-pro:generateContent');
  assert.ok(!call.url.includes(key));
  assert.equal(call.headers.get('x-goog-api-key'), key);
  assert.equal(call.body.generationConfig.responseMimeType, 'application/json');
  assert.deepEqual(call.body.generationConfig.responseJsonSchema, analysisSchema);
  assert.equal(call.body.contents[0].parts[0].text, analysisPrompt(job));
});

test('analyseWithApi maps errors', async () => {
  const failing = async (status) => {
    const { fetchImpl } = capture({ error: { message: `bad ${key} body-secret` } }, status);
    try { await analyseWithApi({ provider: 'openai', model: 'gpt-5.5', apiKey: key, job, fetchImpl }); } catch (error) { return error; }
    assert.fail('should throw');
  };
  const missing = await failing(404);
  assert.equal(missing.message, 'model_unavailable');
  const denied = await failing(401);
  assert.equal(denied.message, 'analysis_failed');
  for (const error of [missing, denied]) assert.ok(!error.message.includes(key) && !error.message.includes('body-secret'));
  const garbage = capture({ content: [{ type: 'text', text: 'not json' }] });
  await assert.rejects(analyseWithApi({ provider: 'anthropic', model: 'm', apiKey: key, job, fetchImpl: garbage.fetchImpl }), { message: 'analysis_failed' });
  const controller = new AbortController();
  const hanging = (url, init) => new Promise((_, reject) => init.signal.addEventListener('abort', () => reject(new Error('aborted ' + key))));
  const pending = analyseWithApi({ provider: 'openai', model: 'gpt-5.5', apiKey: key, job, signal: controller.signal, fetchImpl: hanging });
  controller.abort();
  await assert.rejects(pending, { message: 'timeout' });
});
