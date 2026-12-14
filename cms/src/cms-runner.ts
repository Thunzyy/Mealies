import { z } from 'zod';
import { analyseWithApi } from '../scripts/analysis-api.mjs';
import { analysisDecisionSchema } from './analysis-contract';
import { claimAnalysisItem, completeAnalysis, failAnalysis, type AnalysisErrorCode } from './batches';
import { apiEngine } from './execution';
import { claimImageJob, completeImageJob, failImageJob, getSettings, touchExecutor, type ImageErrorCode } from './generation';
import { DAILY_R2_WRITES, MAX_STORAGE_BYTES, MAX_STORED_IMAGES } from './limits';
import { MAX_IMAGE_BYTES } from './upload';
import { storeCleanPng } from './media-store';

/**
 * One Cron Trigger per step: on the free plan each invocation has 10 ms of CPU, which notifications,
 * analysis and image cannot share. The three expressions all fire every minute but stay distinct,
 * so `scheduled` receives each one as its own invocation.
 */
export const NOTIFICATION_CRON = '* * * * *';
export const ANALYSIS_CRON = '*/1 * * * *';
export const IMAGE_CRON = '0-59 * * * *';
// Documented fallbacks for an account that rejects the three every-minute expressions.
export const ANALYSIS_CRONS: readonly string[] = [ANALYSIS_CRON, '*/2 * * * *'];
export const IMAGE_CRONS: readonly string[] = [IMAGE_CRON, '1-59/2 * * * *'];

export type CmsEnv = { DB: D1Database; IMAGES: R2Bucket; IMAGE_TRANSFORM: ImagesBinding };
export type CmsStep = 'idle' | 'done' | 'failed';
type Deps = { fetchImpl?: typeof fetch };

const CMS = { role: 'cms', protocol: 2 } as const;
const LEASE_MS = 300000;
const IMAGE_TIMEOUT_MS = 180000;
const LICENSE = 'Image générée par IA, utilisation soumise aux conditions du fournisseur';
// Fits the 512 px catalogue square with a 26 px transparent margin (Task 1 measurements). A single
// transform call: chained calls are merged by the binding. The `trim` object form is accepted at
// runtime but is not in the published types.
const TRANSFORM = { trim: { mode: 'color', keep: 3 }, width: 460, height: 460, fit: 'pad', background: 'rgba(0,0,0,0)', border: { color: 'rgba(0,0,0,0)', width: 26 } } as const;
const SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10];

/** Header-only check of the Images output: PNG signature, IHDR first, 512 x 512, 8-bit RGBA. No decoding. */
export function isRgba512Png(bytes: Uint8Array): boolean {
  if (bytes.length < 33 || SIGNATURE.some((byte, index) => bytes[index] !== byte)) return false;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return view.getUint32(8) === 13 && String.fromCharCode(bytes[12], bytes[13], bytes[14], bytes[15]) === 'IHDR'
    && view.getUint32(16) === 512 && view.getUint32(20) === 512 && bytes[24] === 8 && bytes[25] === 6;
}

function fromBase64(text: string): Uint8Array<ArrayBuffer> {
  const typed: typeof Uint8Array & { fromBase64?: (value: string) => Uint8Array<ArrayBuffer> } = Uint8Array;
  // Native decoding (workerd, Node 25) costs a fraction of the CPU of the atob loop below.
  if (typed.fromBase64) return typed.fromBase64(text);
  const binary = atob(text);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index++) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

class StepError extends Error {
  constructor(public code: ImageErrorCode) { super(code); }
}

/** The same limits `storeCleanPng` enforces (daily R2 writes, image count, total size with the largest accepted PNG). */
async function canStoreImage(db: D1Database): Promise<boolean> {
  const row = await db.prepare("SELECT (SELECT COUNT(*) FROM media) AS images,(SELECT COALESCE(SUM(size),0) FROM media) AS bytes,(SELECT COALESCE(SUM(used),0) FROM usage_limits WHERE day=? AND operation='write') AS writes")
    .bind(new Date().toISOString().slice(0, 10)).first<{ images: number; bytes: number; writes: number }>();
  return !!row && row.writes < DAILY_R2_WRITES && row.images < MAX_STORED_IMAGES && row.bytes + MAX_IMAGE_BYTES <= MAX_STORAGE_BYTES;
}

/** Runs at most one analysis item of a batch placed in the CMS. */
export async function runCmsAnalysis(env: CmsEnv, deps: Deps = {}): Promise<CmsStep> {
  const fetchImpl = deps.fetchImpl ?? fetch;
  const current = await getSettings(env.DB);
  // A running batch keeps the place it was created for, even after the settings change.
  const running = await env.DB.prepare("SELECT runner FROM contribution_batches WHERE status='running'").first<{ runner: string }>();
  if (current.settings.analysisRunner !== 'cms' && running?.runner !== 'cms') return 'idle';
  await touchExecutor(env.DB, 'cms');
  const claimed = await claimAnalysisItem(env.DB, CMS, LEASE_MS, current);
  if (!claimed) return 'idle';
  const { job, catalogueJson } = claimed;
  const provider = job.provider;
  if (!apiEngine(provider) || !job.apiKey) { await failAnalysis(env.DB, job, 'analysis_failed'); return 'failed'; }
  let code: AnalysisErrorCode = 'analysis_failed';
  try {
    const raw = await analyseWithApi({ provider, model: job.model, apiKey: job.apiKey, job: { name: job.name, language: job.language, kind: job.kind, catalogueJson }, fetchImpl });
    const decision = analysisDecisionSchema.safeParse(raw);
    if (decision.success && (await completeAnalysis(env.DB, job, decision.data)).ok) return 'done';
  } catch (error) {
    if (error instanceof Error && (error.message === 'timeout' || error.message === 'model_unavailable')) code = error.message;
  }
  await failAnalysis(env.DB, job, code);
  return 'failed';
}

/** Runs at most one image job when images are placed in the CMS. */
export async function runCmsImage(env: CmsEnv, deps: Deps = {}): Promise<CmsStep> {
  const fetchImpl = deps.fetchImpl ?? fetch;
  const current = await getSettings(env.DB);
  if (current.settings.imageRunner !== 'cms') return 'idle';
  // Without the Images binding the result could not be cleaned: leave the job queued rather than pay for it.
  if (!env.IMAGE_TRANSFORM) return 'idle';
  await touchExecutor(env.DB, 'cms');
  // An image that could not be stored would still be paid for: leave the queue untouched instead.
  if (!await canStoreImage(env.DB)) return 'idle';
  const job = await claimImageJob(env.DB, CMS, LEASE_MS, current);
  if (!job) return 'idle';
  // The stage reached decides the error code; a timeout only counts while the provider answers.
  let code: ImageErrorCode = 'provider_failed';
  const signal = AbortSignal.timeout(IMAGE_TIMEOUT_MS);
  try {
    if (job.provider !== 'openai' || !job.apiKey) throw new StepError('provider_failed');
    const response = await fetchImpl('https://api.openai.com/v1/images/generations', { method: 'POST', signal,
      headers: { Authorization: `Bearer ${job.apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: job.model, prompt: job.prompt, n: 1, size: '1024x1024', quality: 'medium', background: 'transparent', output_format: 'png' }) });
    if (!response.ok) throw new StepError('provider_failed');
    const result = z.object({ data: z.array(z.object({ b64_json: z.string().min(1) })) }).safeParse(await response.json().catch(() => null));
    const encoded = result.success && result.data.data[0]?.b64_json;
    if (!encoded) throw new StepError('provider_failed');
    code = 'invalid_image';
    const bytes = fromBase64(encoded);
    // SAFETY: the binding supports the color trim mode described above but its declarations omit it.
    const output = await env.IMAGE_TRANSFORM.input(new Response(bytes).body!).transform(TRANSFORM as ImageTransform).output({ format: 'image/png' });
    const png = new Uint8Array(await output.response().arrayBuffer());
    if (png.length > MAX_IMAGE_BYTES || !isRgba512Png(png)) throw new StepError('invalid_image');
    code = 'upload_failed';
    // A job whose lease is gone is not ours to label: the lease rules fail it as relay_disconnected.
    const held = await env.DB.prepare("SELECT 1 AS held FROM generation_jobs WHERE id=? AND status='pending' AND run_state='running' AND lease_token=? AND lease_expires_at>?").bind(job.id, job.lease_token, new Date().toISOString()).first();
    if (!held) return 'failed';
    const { hash } = await storeCleanPng(env, png);
    const image = { hash, provenance: 'ai' as const, source: job.model ? `OpenAI API · ${job.model}` : 'OpenAI API', license: LICENSE };
    if (await completeImageJob(env.DB, job, job.lease_token, image, 'cms')) return 'done';
    // Stored, but the entry moved on or the lease ran out. No fail code describes that: end the lease now,
    // so the lease rules mark it relay_disconnected at the next run instead of holding the queue for 5 minutes.
    await env.DB.prepare("UPDATE generation_jobs SET lease_expires_at=? WHERE id=? AND status='pending' AND run_state='running' AND lease_token=?").bind(new Date(0).toISOString(), job.id, job.lease_token).run();
    return 'failed';
  } catch (error) {
    if (error instanceof StepError) code = error.code;
    else if (code === 'provider_failed' && (signal.aborted || z.object({ name: z.literal('TimeoutError') }).safeParse(error).success)) code = 'timeout';
  }
  await failImageJob(env.DB, job.id, job.lease_token, code);
  return 'failed';
}
