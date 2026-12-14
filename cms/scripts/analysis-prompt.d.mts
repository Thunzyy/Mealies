export const analysisSchema: import('zod').core.JSONSchema.JSONSchema;
export function analysisPrompt(job: { name: string; language: string; kind: string; catalogue?: unknown; catalogueJson?: string }): string;
