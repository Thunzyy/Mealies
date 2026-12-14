import { z } from 'zod';
import type { Cookbook } from '../types';

const sharedFields = ['recipe_category.id', 'tags.id', 'recipe_ingredient.food.id', 'tools.id', 'household_id', 'user_id', 'created_at', 'updated_at'] as const;
export const cookbookFields = [...sharedFields, 'id'] as const;
export const mealRuleFields = [...sharedFields, 'last_made'] as const;
export type CookbookField = typeof mealRuleFields[number] | 'id';
export const fieldLabels = {
  id: 'recipes',
  'recipe_category.id': 'categories', 'tags.id': 'tags', 'recipe_ingredient.food.id': 'foods', 'tools.id': 'tools',
  household_id: 'households', user_id: 'users', created_at: 'created', updated_at: 'updated', last_made: 'lastMade',
} satisfies Record<CookbookField, string>;
export const operatorLabels = {
  IN: 'in', 'NOT IN': 'notIn', 'CONTAINS ALL': 'all', '=': 'on', '<>': 'except', '>': 'after', '>=': 'from', '<': 'before', '<=': 'until',
};
export const isDateField = (field: CookbookField) => field === 'created_at' || field === 'updated_at';
type Operator = keyof typeof operatorLabels;
export const operatorsFor = (field: CookbookField): Operator[] => {
  if (field === 'id') return ['IN', 'NOT IN'];
  if (field === 'last_made') return ['<=', '>='];
  return isDateField(field) ? ['=', '<>', '>', '>=', '<', '<='] : ['IN', 'NOT IN', 'CONTAINS ALL'];
};

export interface CookbookRule {
  key: number;
  field: CookbookField;
  operator: Operator;
  join: 'AND' | 'OR';
  left: string;
  right: string;
  values: string[];
}

export function blankRule(key: number, field: CookbookField = 'recipe_category.id'): CookbookRule {
  return { key, field, operator: operatorsFor(field)[0], join: 'AND', left: '', right: '', values: [] };
}

const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
function validDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value + 'T00:00:00Z');
  return Number.isFinite(date.getTime()) && date.toISOString().startsWith(value + 'T');
}

interface CompiledRules { query: string; error?: 'invalidDate' | 'invalidRelative' | 'chooseValues' | 'groupError' | 'operatorError' }
export function compileRules(rules: CookbookRule[]): CompiledRules {
  let depth = 0;
  const parts: string[] = [];
  for (const [index, rule] of rules.entries()) {
    if (!operatorsFor(rule.field).includes(rule.operator)) return { query: '', error: 'operatorError' };
    const date = isDateField(rule.field);
    const relative = rule.field === 'last_made';
    if (relative && (rule.values.length !== 1 || !/^\$NOW-\d+d$/.test(rule.values[0]))) return { query: '', error: 'invalidRelative' };
    if (date && (rule.values.length !== 1 || !validDate(rule.values[0]))) return { query: '', error: 'invalidDate' };
    if (!date && !relative && (!rule.values.length || !rule.values.every(id => uuid.test(id)))) return { query: '', error: 'chooseValues' };
    depth += rule.left.length - rule.right.length;
    if (depth < 0) return { query: '', error: 'groupError' };
    parts.push((index ? rule.join + ' ' : '') + rule.left + rule.field + ' ' + rule.operator + ' ' +
      (relative ? rule.values[0] : JSON.stringify(date ? rule.values[0] : rule.values)) + rule.right);
  }
  return depth ? { query: '', error: 'groupError' } : { query: parts.join(' ') };
}

const querySchema = z.object({ parts: z.array(z.object({
  attributeName: z.enum([...mealRuleFields, 'id']), relationalOperator: z.enum(['=', '<>', '>', '>=', '<', '<=', 'IN', 'NOT IN', 'CONTAINS ALL']), logicalOperator: z.enum(['AND', 'OR']).nullish(),
  leftParenthesis: z.string().regex(/^\(*$/).nullish(), rightParenthesis: z.string().regex(/^\)*$/).nullish(),
  value: z.union([z.string(), z.array(z.string())]),
})) });

// null keeps an unsupported server expression intact until the user explicitly replaces it.
export function readRules(book: Pick<Cookbook, 'queryFilterString' | 'queryFilter'>, includeLastMade = false): CookbookRule[] | null {
  if (!book.queryFilterString?.trim()) return [];
  const parsed = querySchema.safeParse(book.queryFilter);
  if (!parsed.success || !parsed.data.parts.length) return null;
  if (!includeLastMade && parsed.data.parts.some(part => part.attributeName === 'last_made')) return null;
  if (includeLastMade && parsed.data.parts.some(part => part.attributeName === 'id')) return null;
  const rules = parsed.data.parts.map((part, key) => ({
    key, field: part.attributeName, operator: part.relationalOperator, join: part.logicalOperator ?? 'AND' as const,
    left: part.leftParenthesis ?? '', right: part.rightParenthesis ?? '', values: Array.isArray(part.value) ? part.value : [part.value],
  }));
  return compileRules(rules).error ? null : rules;
}

// A Mealie book is a saved filter. An empty filter already includes every recipe.
export function includeRecipe(query: string, id: string) {
  if (!uuid.test(id)) throw new Error('Invalid recipe ID');
  if (!query.trim()) return query;
  const suffix = / OR id IN (\["[\da-f-]+"(?:,\s*"[\da-f-]+")*\])$/i.exec(query);
  if (!suffix) return query + ' OR id IN ' + JSON.stringify([id]);
  const ids: string[] = JSON.parse(suffix[1]);
  if (ids.includes(id)) return query;
  return query.slice(0, suffix.index) + ' OR id IN ' + JSON.stringify([...ids, id]);
}

export function householdBooks(books: Cookbook[], householdId?: string) {
  return books.filter(book => book.householdId === householdId).sort((a, b) => a.position - b.position || a.id.localeCompare(b.id));
}

// Compare against the visible order before using fresh metadata for the bulk PUT.
export function moveHouseholdBook(latest: Cookbook[], householdId: string, expected: string[], id: string, step: -1 | 1) {
  const own = householdBooks(latest, householdId);
  const index = own.findIndex(book => book.id === id);
  const to = index + step;
  if (own.length !== expected.length || own.some((book, i) => book.id !== expected[i]) || index < 0 || to < 0 || to >= own.length) return null;
  [own[index], own[to]] = [own[to], own[index]];
  return own.flatMap((book, position) => book.position === position ? [] : [{ ...book, position }]);
}
