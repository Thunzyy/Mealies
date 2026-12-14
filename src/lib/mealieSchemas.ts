import { z } from 'zod';
import { isServerUrl } from './browserTransportCore';
import { MEAL_PLAN_ENTRY_TYPES } from '../types';

// API boundaries follow the Mealie 3.17 OpenAPI snapshot. Nullable optional
// fields become undefined for the existing UI; unknown server fields survive
// round trips so editing a recipe cannot silently erase newer metadata.
const optionalText = z.string().nullish().transform(value => value ?? undefined);
const optionalNumber = z.number().nullish().transform(value => value ?? undefined);
const optional = <T>(schema: z.ZodType<T>) => schema.nullish().transform(value => value ?? undefined);
const list = <T>(schema: z.ZodType<T>) => z.array(schema).nullish().transform(value => value ?? []);
const named = { id: optionalText, name: z.string() };
export const proxyHeaderSchema = z.object({ name: z.string(), value: z.string() });
export const savedAccountSchema = z.object({ serverUrl: z.string(), username: z.string(), password: z.string() });
export const savedHeadersSchema = z.record(z.string(), z.array(proxyHeaderSchema));
export const tokenSchema = z.object({ access_token: z.string().min(1) });
export const authErrorSchema = z.object({ detail: z.string() });
export const importEventSchema = z.object({ slug: z.string().optional(), message: z.string().optional() });
export const appInfoSchema = z.object({ version: z.string(), enableOidc: z.boolean(), oidcProviderName: z.string(), allowPasswordLogin: z.boolean() });
export const userSchema = z.looseObject({
  authMethod: z.string().optional(), advanced: z.boolean().optional(), showAnnouncements: z.boolean().optional(),
  lastReadAnnouncement: z.string().nullish(), canInvite: z.boolean().optional(), canManage: z.boolean().optional(),
  canManageHousehold: z.boolean().optional(), canOrganize: z.boolean().optional(), cacheKey: optionalText,
  tokens: z.array(z.object({ id: z.number().int(), name: z.string(), createdAt: z.string().nullish() })).nullish(),
  id: z.string().min(1), username: z.string().nullish().transform(value => value ?? ''),
  fullName: optionalText, email: optionalText, group: z.string(), groupSlug: z.string(),
  household: z.string(), admin: z.boolean().default(false),
  groupId: optionalText, householdId: optionalText, householdSlug: optionalText,
});
export const createdHouseholdMemberSchema = z.object({
  id: z.string().min(1), username: z.string(), fullName: z.string(), email: z.string(),
  group: z.string().min(1), groupSlug: z.string(), household: z.string().min(1),
  groupId: z.uuid(), householdId: z.uuid(),
  admin: z.literal(false), canInvite: z.literal(false), canManage: z.literal(false),
  canManageHousehold: z.literal(false), canOrganize: z.literal(false),
});
export const tagSchema = z.looseObject({ ...named, slug: z.string() });
export const toolSchema = tagSchema.extend({ onHand: z.boolean().optional() });
const aliasSchema = z.looseObject({ name: z.string() });
export const foodSchema = z.looseObject({ ...named, aliases: optional(z.array(aliasSchema)) });
export const unitSchema = foodSchema.extend({ abbreviation: optionalText });
export const ingredientSchema = z.looseObject({
  title: optionalText, note: optionalText, unit: optional(unitSchema), food: optional(foodSchema),
  disableAmount: z.boolean().optional(), quantity: optionalNumber, originalText: optionalText,
  referenceId: optionalText, display: optionalText,
});
export const recipeSummarySchema = z.looseObject({
  id: z.string().min(1), userId: z.string(), groupId: z.string(), name: z.string().nullish().transform(value => value ?? ''), slug: z.string(),
  image: z.union([z.string(), z.number()]).nullish().transform(value => value == null ? undefined : String(value)),
  description: optionalText, recipeYield: optionalText, recipeServings: optionalNumber,
  recipeYieldQuantity: optionalNumber, totalTime: optionalText, prepTime: optionalText,
  performTime: optionalText, cookTime: optionalText, rating: optionalNumber,
  dateAdded: optionalText, lastMade: optionalText, updatedAt: optionalText, tags: list(tagSchema), recipeCategory: list(tagSchema), tools: list(toolSchema),
});
export const assetSchema = z.looseObject({ name: z.string(), icon: z.string(), fileName: z.string().nullish().transform(value => value ?? '') });
export const recipeSchema = recipeSummarySchema.extend({
  recipeIngredient: list(ingredientSchema),
  recipeInstructions: list(z.looseObject({ id: optionalText, title: optionalText, text: z.string() })),
  notes: list(z.looseObject({ title: z.string(), text: z.string() })), assets: list(assetSchema),
  nutrition: optional(z.looseObject({ calories: optionalText, fatContent: optionalText, proteinContent: optionalText,
    carbohydrateContent: optionalText, fiberContent: optionalText, sodiumContent: optionalText, sugarContent: optionalText })),
  settings: optional(z.looseObject({ public: z.boolean(), showNutrition: z.boolean(), disableComments: z.boolean(), locked: z.boolean() })),
});
export const ratingSchema = z.looseObject({ recipeId: z.string(), rating: optionalNumber, isFavorite: z.boolean() });
export const shareSchema = z.looseObject({ id: z.string(), recipeId: z.string(), groupId: z.string(),
  expiresAt: z.string(), createdAt: z.string(), recipe: optional(recipeSchema) });
export const mealPlanSchema = z.looseObject({
  id: z.number().int(), groupId: z.string(), householdId: z.string(), userId: z.string(), date: z.string(),
  entryType: z.enum(MEAL_PLAN_ENTRY_TYPES), title: optionalText, text: optionalText,
  recipeId: optionalText, recipe: optional(recipeSummarySchema),
});
export const shoppingListSchema = z.looseObject({
  id: z.string(), groupId: z.string(), householdId: z.string(), name: z.string().nullish().transform(value => value ?? ''),
  createdAt: optionalText, updatedAt: optionalText,
});
export const householdMemberSchema = z.looseObject({
  id: z.string(), username: z.string().nullish().transform(value => value ?? ''), fullName: optionalText,
  email: optionalText, groupId: optionalText, householdId: optionalText,
  admin: z.boolean().optional(), cacheKey: optionalText,
});
const shoppingItemSchema = z.looseObject({
  id: z.string(), shoppingListId: z.string(), checked: z.boolean(), position: z.number(), isFood: z.boolean().optional(),
  createdAt: optionalText, updatedAt: optionalText,
  note: optionalText, unit: optional(unitSchema), food: optional(foodSchema), quantity: optionalNumber, display: optionalText,
  labelId: optionalText, label: optional(z.looseObject({ id: z.string(), name: z.string(), color: optionalText })),
  foodId: z.string().nullable().optional(), unitId: z.string().nullable().optional(),
  extras: z.record(z.string(), z.json()).nullable().optional(), referencedRecipe: recipeSchema.nullable().optional(),
  recipeReferences: optional(z.array(z.looseObject({ id: z.string(), shoppingListItemId: z.string(), recipeId: z.string(),
    recipeQuantity: z.number(), recipeScale: optionalNumber, recipeNote: optionalText }))),
});
export const shoppingDetailSchema = shoppingListSchema.extend({
  listItems: z.array(shoppingItemSchema),
  recipeReferences: optional(z.array(z.looseObject({ id: z.string(), shoppingListId: z.string(), recipeId: z.string(),
    recipeQuantity: z.number(), recipe: recipeSummarySchema }))),
});
export const shoppingCollectionSchema = z.object({
  createdItems: z.array(shoppingItemSchema), updatedItems: z.array(shoppingItemSchema), deletedItems: z.array(shoppingItemSchema),
});
export const cookbookSchema = z.looseObject({
  household: z.object({ id: z.string(), name: z.string() }).nullish(),
  id: z.string(), groupId: z.string(), householdId: z.string(), name: z.string(), description: optionalText,
  slug: z.string().nullish().transform(value => value ?? ''), position: z.number(), public: z.boolean(), queryFilterString: optionalText,
});
export const parsedIngredientSchema = z.object({
  input: z.string().nullish().transform(value => value ?? ''), confidence: z.object({ average: optionalNumber, comment: optionalNumber, name: optionalNumber,
    unit: optionalNumber, quantity: optionalNumber, food: optionalNumber }), ingredient: ingredientSchema,
});
export const commentSchema = z.looseObject({
  id: z.string(), recipeId: z.string(), userId: z.string(), text: z.string(), createdAt: z.string(), updatedAt: optionalText,
  user: optional(z.looseObject({ id: z.string(), fullName: optionalText, username: z.string().nullish().transform(value => value ?? '') })),
});
export const labelSchema = z.looseObject({ id: z.string(), groupId: z.string(), householdId: optionalText, name: z.string(), color: optionalText });
export const suggestionSchema = z.object({ recipe: recipeSummarySchema, missingFoods: z.array(foodSchema), missingTools: z.array(toolSchema) });
export const pageSchema = <T>(item: z.ZodType<T>) => z.object({
  page: z.number().int(), per_page: z.number().int(), total: z.number().int().nonnegative(), total_pages: z.number().int().nonnegative(), items: z.array(item),
});

/** Never include the rejected value in errors: payloads can contain secrets. */
export function parseJson<T>(text: string, schema: z.ZodType<T>, label = 'Réponse Mealie'): T {
  let value;
  try { value = JSON.parse(text); }
  catch { throw new Error(`${label} : JSON invalide.`); }
  const parsed = schema.safeParse(value);
  if (!parsed.success) throw new Error(`${label} : format inattendu.`);
  return parsed.data;
}

export const bridgeMessageSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('ready'), channel: z.string() }),
  z.object({ type: z.literal('token'), channel: z.string(), token: z.string().min(1) }),
  z.object({ type: z.literal('probe-failed'), channel: z.string() }),
  z.object({ type: z.literal('access-required'), channel: z.string() }),
  z.object({ type: z.literal('server-unavailable'), channel: z.string() }),
  z.object({ type: z.literal('progress'), channel: z.string(), id: z.string(), block: z.string() }),
  z.object({ type: z.literal('response'), channel: z.string(), id: z.string(), status: z.number().int().min(200).max(599), body: z.string(), contentType: z.string() }),
  z.object({ type: z.literal('error'), channel: z.string(), id: z.string(), message: z.string() }),
]);
export const oidcMessageSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('token'), token: z.string().min(1) }),
  z.object({ type: z.literal('not-found'), reason: z.string().default('unknown') }),
]);

/** Parse only messages from the selected deployment and current WebView. */
export function readBridgeMessage(text: string, sourceUrl: string, server: string, channel: string) {
  if (!isServerUrl(sourceUrl, server)) return null;
  try {
    const message = parseJson(text, bridgeMessageSchema, 'Message de connexion');
    return message.channel === channel ? message : null;
  } catch { return null; }
}

export function readOidcMessage(text: string, sourceUrl: string, server: string) {
  if (!isServerUrl(sourceUrl, server)) return null;
  try { return parseJson(text, oidcMessageSchema, 'Message OIDC'); }
  catch { return null; }
}

export const timelineEventSchema = z.object({
  id: z.string(), recipeId: z.string(), subject: z.string(), eventType: z.string(),
  timestamp: z.string(), eventMessage: z.string().nullish(), userId: z.string().nullish(),
});
/** Mealie's full account record, read and written back whole by the administrator route. */
export const adminUserSchema = z.looseObject({
  id: z.string().min(1), username: z.string().nullish(), fullName: z.string().nullish(), email: z.string(),
  admin: z.boolean(), authMethod: z.string().optional(), groupId: z.string().nullish(), householdId: z.string().nullish(),
  cacheKey: z.string().nullish(),
});
