import { z } from 'zod';

export const catalogKinds = ['foods', 'units', 'labels', 'categories', 'tags', 'tools', 'actions'] as const;
export type CatalogKind = (typeof catalogKinds)[number];
export type OrganizerKind = 'categories' | 'tags' | 'tools';

export const catalogPath = {
  foods: '/api/foods', units: '/api/units', labels: '/api/groups/labels', categories: '/api/organizers/categories',
  tags: '/api/organizers/tags', tools: '/api/organizers/tools', actions: '/api/households/recipe-actions',
} satisfies Record<CatalogKind, string>;

const text = z.string().nullish();
export const catalogItem = z.looseObject({
  id: z.string().min(1), name: text, title: text, slug: text, pluralName: text, description: text, labelId: text,
  label: z.looseObject({ name: z.string() }).nullish(), createdAt: text, color: text, url: text, actionType: text,
  abbreviation: text, pluralAbbreviation: text, standardQuantity: z.number().nullish(), standardUnit: text,
  useAbbreviation: z.boolean().nullish(), fraction: z.boolean().nullish(),
  householdsWithTool: z.array(z.string()).nullish(), householdsWithIngredientFood: z.array(z.string()).nullish(),
  aliases: z.array(z.looseObject({ name: z.string() })).nullish(),
});
export type CatalogItem = z.infer<typeof catalogItem>;
export const itemName = (item: CatalogItem) => item.name || item.title || item.id;
export const standardUnits = ['fluid_ounce', 'cup', 'ounce', 'pound', 'milliliter', 'liter', 'gram', 'kilogram'] as const;
export const seedLocales = ['af-ZA','ar-SA','bg-BG','ca-ES','cs-CZ','da-DK','de-DE','el-GR','en-GB','en-US','es-ES','et-EE','fi-FI','fr-BE','fr-CA','fr-FR','gl-ES','he-IL','hr-HR','hu-HU','is-IS','it-IT','ja-JP','ko-KR','lt-LT','lv-LV','nl-NL','no-NO','pl-PL','pt-BR','pt-PT','ro-RO','ru-RU','sk-SK','sl-SI','sr-SP','sv-SE','tr-TR','uk-UA','vi-VN','zh-CN','zh-TW'];
export const catalogFields = {
  foods: ['pluralName','description','label','onHand','createdAt','id'],
  units: ['pluralName','abbreviation','pluralAbbreviation','useAbbreviation','fraction','description','standardQuantity','standardUnit','createdAt','id'],
  tools: ['id'], categories: ['id'], tags: ['id'], labels: ['color','id'], actions: ['url','actionType','id'],
} as const;
export type CatalogColumn = (typeof catalogFields)[CatalogKind][number];

export function catalogDraft(row?: CatalogItem, householdSlug?: string) {
  const onHand = row?.householdsWithIngredientFood ?? [];
  return {
    name: row?.name ?? row?.title ?? '', pluralName: row?.pluralName ?? '', description: row?.description ?? '',
    labelId: row?.labelId ?? '', abbreviation: row?.abbreviation ?? '', pluralAbbreviation: row?.pluralAbbreviation ?? '',
    standardUnit: row?.standardUnit ?? '', standardQuantity: row?.standardQuantity?.toString() ?? '',
    fraction: row?.fraction ?? true, useAbbreviation: row?.useAbbreviation ?? false,
    aliases: (row?.aliases ?? []).map(a => a.name).join('\n'), onHand: !!householdSlug && onHand.includes(householdSlug),
    url: row?.url ?? '', actionType: row?.actionType ?? 'link', color: row?.color ?? '#7417BE',
  };
}
export type CatalogDraft = ReturnType<typeof catalogDraft>;
export const hexColor = (value: string) => /^#(?:[a-f\d]{3,4}|[a-f\d]{6}|[a-f\d]{8})$/i.test(value);
export function validCatalogDraft(kind: CatalogKind, draft: CatalogDraft) {
  if (!draft.name.trim()) return false;
  if (kind === 'actions') {
    try { return ['http:', 'https:'].includes(new URL(draft.url.trim()).protocol) && ['link', 'post'].includes(draft.actionType); }
    catch { return false; }
  }
  if (kind === 'labels') return !draft.color || hexColor(draft.color);
  if (kind === 'units' && (draft.standardQuantity.trim() || draft.standardUnit)) {
    const quantity = Number(draft.standardQuantity.trim().replace(',', '.'));
    return !!draft.standardUnit && Number.isFinite(quantity) && quantity > 0;
  }
  return true;
}

// Build only the fields edited since opening, then overlay them on a fresh
// record before PUT. In particular another household's on-hand flag survives.
export function catalogEdits(kind: CatalogKind, draft: CatalogDraft, previous: CatalogDraft | undefined, householdSlug: string | undefined, current?: CatalogItem) {
  if (!validCatalogDraft(kind, draft)) throw new Error('Invalid catalog entry');
  const changed = (key: keyof CatalogDraft) => !previous || draft[key] !== previous[key];
  const result: Record<string, string | number | boolean | null | string[] | {name: string}[]> = {};
  if (changed('name')) result[kind === 'actions' ? 'title' : 'name'] = draft.name.trim();
  if (kind === 'foods' || kind === 'units') {
    if (changed('pluralName')) result.pluralName = draft.pluralName.trim() || null;
    if (changed('description')) result.description = draft.description.trim();
    if (changed('aliases')) {
      const reserved = [draft.name, draft.pluralName, draft.abbreviation, draft.pluralAbbreviation].map(v => v.trim());
      const aliases = new Set(draft.aliases.split('\n').map(v => v.trim()).filter(v => v && !reserved.includes(v)));
      result.aliases = [...aliases].map(name => ({ name }));
    }
  }
  if (kind === 'foods' && changed('onHand') && householdSlug) {
    const households = new Set(current?.householdsWithIngredientFood ?? []);
    if (draft.onHand) households.add(householdSlug); else households.delete(householdSlug);
    result.householdsWithIngredientFood = [...households];
  }
  if (kind === 'foods' && changed('labelId')) result.labelId = draft.labelId || null;
  if (kind === 'units') {
    for (const key of ['abbreviation','pluralAbbreviation','useAbbreviation','fraction'] as const) {
      if (changed(key)) result[key] = draft[key];
    }
    if (changed('standardUnit')) result.standardUnit = draft.standardUnit || null;
    if (changed('standardQuantity')) result.standardQuantity = draft.standardQuantity.trim() ? Number(draft.standardQuantity.replace(',', '.')) : null;
  }
  if (kind === 'actions') {
    if (changed('actionType')) result.actionType = draft.actionType;
    if (changed('url')) result.url = draft.url.trim();
  }
  if (kind === 'labels' && changed('color')) result.color = draft.color;
  return result;
}
