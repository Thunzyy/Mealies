const MEAL_CATEGORY_KEYS = new Map([
  ['breakfast', 'mealPlan.mealTypes.breakfast'],
  ['petitdejeuner', 'mealPlan.mealTypes.breakfast'],
  ['lunch', 'mealPlan.mealTypes.lunch'],
  ['dejeuner', 'mealPlan.mealTypes.lunch'],
  ['dinner', 'mealPlan.mealTypes.dinner'],
  ['diner', 'mealPlan.mealTypes.dinner'],
  ['side', 'mealPlan.mealTypes.side'],
  ['accompagnement', 'mealPlan.mealTypes.side'],
  ['snack', 'mealPlan.mealTypes.snack'],
  ['collation', 'mealPlan.mealTypes.snack'],
  ['drink', 'mealPlan.mealTypes.drink'],
  ['boisson', 'mealPlan.mealTypes.drink'],
  ['dessert', 'mealPlan.mealTypes.dessert'],
]);

const normalize = (name: string) => name.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[\s\p{Pd}]+/gu, '');

/** One glyph per daily meal, shown wherever that meal is named (planning, categories, cards). */
export const MEAL_ICONS = { breakfast: 'croissant', lunch: 'salad', dinner: 'soup', snack: 'cookie' } as const;
export type IconMeal = keyof typeof MEAL_ICONS;

const MEAL_ICON_BY_TYPE = new Map(Object.entries(MEAL_ICONS));

export function mealIcon(type: string): typeof MEAL_ICONS[IconMeal] | undefined {
  return MEAL_ICON_BY_TYPE.get(type);
}

/** The meal a recognized category or tag names ("Petit-déjeuner" → breakfast); unknown names have none. */
export function categoryMealIcon(name: string) {
  const key = MEAL_CATEGORY_KEYS.get(normalize(name));
  return key ? mealIcon(key.slice(key.lastIndexOf('.') + 1)) : undefined;
}

/** Translate recognized meal labels in categories and tags for display only.
 * Keep Mealie names, slugs and IDs intact, including unknown or custom labels. */
export function categoryLabel(name: string, translate: (key: string) => string): string {
  const key = MEAL_CATEGORY_KEYS.get(normalize(name));
  return key ? translate(key) : name;
}
