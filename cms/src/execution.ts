export type Runner = 'cms' | 'server' | 'pc';
// The CMS reports from a minute cron. PC and server relays report more often.
export function executorOnline(runner: Runner, lastSeen: string | null, now: number) {
  return !!lastSeen && now - Date.parse(lastSeen) < (runner === 'cms' ? 180_000 : 75_000);
}
export type AnalysisEngine = 'codex' | 'claude' | 'grok' | 'openai' | 'anthropic' | 'gemini';
export type ImageEngine = 'codex' | 'grok' | 'openai' | 'gemini';

/** `cms` runs on the Worker (Cloudflare only); `server` needs a local-executor host. */
export function availableRunners(localExecutor: boolean): Runner[] {
  return localExecutor ? ['server', 'pc'] : ['cms', 'pc'];
}
export function analysisEngines(runner: Runner): AnalysisEngine[] {
  return runner === 'cms' ? ['openai', 'anthropic', 'gemini'] : ['codex', 'claude', 'grok', 'openai', 'anthropic', 'gemini'];
}
export function imageEngines(runner: Runner): ImageEngine[] {
  return runner === 'cms' ? ['openai'] : ['codex', 'grok', 'openai', 'gemini'];
}
/** Image engines that use an API key saved in the CMS; the others run a CLI signed in on the executor. */
export function apiImageEngine(engine: string): engine is 'openai' | 'gemini' {
  return engine === 'openai' || engine === 'gemini';
}
export function apiEngine(engine: string): engine is 'openai' | 'anthropic' | 'gemini' {
  return engine === 'openai' || engine === 'anthropic' || engine === 'gemini';
}
/** Who asks for work: the place it runs and, for HTTP executors, the claim protocol (1 = relay from before execution modes). */
export type Claimant = { role: Runner; protocol: 1 | 2; imageEngines?: readonly string[] };
