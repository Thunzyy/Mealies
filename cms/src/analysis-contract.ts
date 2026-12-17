import { z } from 'zod';

export const modelSchema = z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,99}$/);
export const availableModelsSchema = z.array(z.object({id:modelSchema,label:z.string().min(1).max(120)}).strict()).max(50);
// A deliberately small response contract. No executable instructions, URLs or image paths.
export const analysisDecisionSchema = z.object({
  action:z.enum(['create','link','review','reject']),
  entryId:z.string().max(80).nullable(),
  kind:z.enum(['food','tool']),
  confidence:z.number().min(0).max(1),
  reason:z.string().trim().min(1).max(500),
  names:z.object({fr:z.string().trim().max(120),en:z.string().trim().max(120),de:z.string().trim().max(120)}).strict(),
}).strict();
export type AnalysisDecision = z.infer<typeof analysisDecisionSchema>;
