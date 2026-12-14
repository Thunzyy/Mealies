export type AnalysisApiProvider = 'openai' | 'anthropic' | 'gemini';
export function analyseWithApi(options: {
  provider: AnalysisApiProvider;
  model: string;
  apiKey: string;
  job: { name: string; language: string; kind: string; catalogue?: unknown; catalogueJson?: string };
  signal?: AbortSignal;
  fetchImpl?: typeof fetch;
}): Promise<import('zod').core.JSONType>;
