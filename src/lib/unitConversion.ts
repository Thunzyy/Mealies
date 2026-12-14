import AsyncStorage from '@react-native-async-storage/async-storage';
import type { RecipeUnit } from '../types';
import { formatQuantity } from './quantityFormat';

// Mealie's own server-side unit-system feature is an unreleased/unmerged PR as of
// this writing, so we do a lightweight client-side "original <-> metric" conversion
// instead of depending on an API that most self-hosted servers won't have yet.

export type UnitSystemPreference = 'original' | 'metric';

const PREF_KEY = 'mealie_go.unit_system';

export async function getUnitSystemPreference(): Promise<UnitSystemPreference> {
  const v = await AsyncStorage.getItem(PREF_KEY);
  return v === 'metric' ? 'metric' : 'original';
}

export async function setUnitSystemPreference(pref: UnitSystemPreference): Promise<void> {
  await AsyncStorage.setItem(PREF_KEY, pref);
}

type Dimension = 'volume' | 'mass';

interface UnitDef {
  dimension: Dimension;
  toBase: number; // multiplier to base unit (ml for volume, g for mass)
  keep?: boolean; // displayed unchanged in metric mode
}

// Grams per millilitre for common dry/solid foods usually measured by volume
// in US recipes. Matched only on exact (lowercased, trimmed) food names --
// never substrings -- so "flour tortillas" stays in ml. Unknown foods keep a
// volume conversion rather than an invented weight.
const DENSITY_G_PER_ML: Record<string, number> = {};
function addDensity(gramsPerCup: number, ...names: string[]) {
  for (const name of names) DENSITY_G_PER_ML[name] = gramsPerCup / 236.588;
}
addDensity(125, 'flour', 'all-purpose flour', 'all purpose flour', 'plain flour', 'wheat flour', 'farine', 'farine de blé', 'mehl', 'harina', 'farinha');
addDensity(120, 'bread flour', 'whole wheat flour', 'farine complète');
addDensity(200, 'sugar', 'granulated sugar', 'white sugar', 'caster sugar', 'sucre', 'sucre en poudre', 'sucre semoule', 'zucker', 'azúcar', 'açúcar');
addDensity(220, 'brown sugar', 'packed brown sugar', 'light brown sugar', 'dark brown sugar', 'cassonade', 'sucre roux');
addDensity(120, 'powdered sugar', 'icing sugar', "confectioners' sugar", 'confectioners sugar', 'sucre glace');
addDensity(227, 'butter', 'unsalted butter', 'salted butter', 'beurre', 'butter (unsalted)');
addDensity(185, 'rice', 'white rice', 'long grain rice', 'riz');
addDensity(90, 'rolled oats', 'oats', "old-fashioned oats", "flocons d'avoine");
addDensity(85, 'cocoa powder', 'unsweetened cocoa powder', 'cacao en poudre');
addDensity(100, 'almond flour', 'ground almonds', 'poudre d’amande', "poudre d'amande");
addDensity(340, 'honey', 'miel');
addDensity(170, 'chocolate chips', 'semisweet chocolate chips', 'pépites de chocolat');
addDensity(100, 'grated parmesan', 'parmesan', 'parmesan râpé');
addDensity(110, 'shredded cheese', 'shredded cheddar', 'fromage râpé');
addDensity(120, 'cornstarch', 'corn starch', 'fécule de maïs', 'maïzena');
addDensity(240, 'yogurt', 'plain yogurt', 'greek yogurt', 'yaourt');
addDensity(240, 'sour cream', 'crème fraîche');

function densityFor(foodName?: string): number | null {
  if (!foodName) return null;
  const key = foodName.trim().toLowerCase().replace(/\s+/g, ' ');
  return DENSITY_G_PER_ML[key] ?? null;
}

// Matched against unit.abbreviation/unit.name, lowercased, with trailing
// "s" stripped so both singular and plural forms hit the same entry.
const UNIT_TABLE = {
  // Teaspoons and tablespoons are kept as spoons: "4.93 ml" is not a
  // measure anyone cooks with, and metric kitchens use spoons too.
  tsp: { dimension: 'volume', toBase: 4.92892, keep: true },
  teaspoon: { dimension: 'volume', toBase: 4.92892, keep: true },
  tbsp: { dimension: 'volume', toBase: 14.7868, keep: true },
  tablespoon: { dimension: 'volume', toBase: 14.7868, keep: true },
  'fl oz': { dimension: 'volume', toBase: 29.5735 },
  'fluid ounce': { dimension: 'volume', toBase: 29.5735 },
  cup: { dimension: 'volume', toBase: 236.588 },
  pint: { dimension: 'volume', toBase: 473.176 },
  pt: { dimension: 'volume', toBase: 473.176 },
  quart: { dimension: 'volume', toBase: 946.353 },
  qt: { dimension: 'volume', toBase: 946.353 },
  gallon: { dimension: 'volume', toBase: 3785.41 },
  gal: { dimension: 'volume', toBase: 3785.41 },
  oz: { dimension: 'mass', toBase: 28.3495 },
  ounce: { dimension: 'mass', toBase: 28.3495 },
  lb: { dimension: 'mass', toBase: 453.592 },
  lbs: { dimension: 'mass', toBase: 453.592 },
  pound: { dimension: 'mass', toBase: 453.592 },
} satisfies Record<string, UnitDef>;

const UNIT_DEFINITIONS = new Map<string, UnitDef>(Object.entries(UNIT_TABLE));

function normalizeKey(raw: string): string {
  const lower = raw.trim().toLowerCase();
  return lower.endsWith('s') && !UNIT_DEFINITIONS.has(lower) ? lower.slice(0, -1) : lower;
}

function lookupUnit(unit?: RecipeUnit): UnitDef | null {
  if (!unit) return null;
  const candidates = [unit.abbreviation, unit.name].filter((candidate): candidate is string => Boolean(candidate));
  for (const c of candidates) {
    const key = normalizeKey(c);
    const definition = UNIT_DEFINITIONS.get(key);
    if (definition) return definition;
  }
  return null;
}

function roundNice(n: number): number {
  if (n >= 100) return Math.round(n);
  if (n >= 10) return Math.round(n * 10) / 10;
  return Math.round(n * 100) / 100;
}

export interface ConvertedQuantity {
  quantity: number;
  unitLabel: string;
}

/** Converts a quantity + unit to metric for display. Returns null if the unit isn't recognized. */
export function convertToMetric(quantity: number, unit?: RecipeUnit, foodName?: string): ConvertedQuantity | null {
  const def = lookupUnit(unit);
  if (!def || def.keep) return null;
  return toMetric(quantity, def, foodName);
}

function toMetric(quantity: number, def: UnitDef, foodName?: string): ConvertedQuantity {
  let base = quantity * def.toBase;
  const density = def.dimension === 'volume' ? densityFor(foodName) : null;
  if (density) base *= density;
  if (def.dimension === 'volume' && !density) {
    return base >= 1000
      ? { quantity: roundNice(base / 1000), unitLabel: 'l' }
      : { quantity: roundNice(base), unitLabel: 'ml' };
  }
  return base >= 1000
    ? { quantity: roundNice(base / 1000), unitLabel: 'kg' }
    : { quantity: roundNice(base), unitLabel: 'g' };
}

const UNIT_KEYS = Object.keys(UNIT_TABLE).sort((a, b) => b.length - a.length);


// Looks for one of UNIT_TABLE's keys (longest first, so "fl oz" matches
// before a bare "oz" would) right at the start of `text`, allowing for a
// plural "s" and a trailing period. Returns the matched substring's length
// so the caller can splice it out, plus the unit definition itself.
function matchUnitAtStart(text: string): { length: number; def: UnitDef } | null {
  const leadingWs = text.length - text.replace(/^\s+/, '').length;
  const trimmed = text.slice(leadingWs);
  for (const key of UNIT_KEYS) {
    // A trailing period isn't itself a word boundary when followed by a
    // space ("tbsp. butter" -- the "." to " " transition is non-word-to-
    // non-word, so \b fails right after it) -- so the period is matched as
    // an explicit alternative to requiring \b, not in addition to it.
    const re = new RegExp(`^${key.replace(/\s+/g, '\\s+')}s?(?:\\.|\\b)`, 'i');
    const m = re.exec(trimmed);
    const definition = UNIT_DEFINITIONS.get(key);
    if (m && definition) return { length: leadingWs + m[0].length, def: definition };
  }
  return null;
}

// Best-effort scaling (and, when requested, metric conversion) for
// ingredients with no structured quantity/unit to work with — common on
// imported recipes where the amount ended up embedded in freeform text
// instead of being parsed out into separate fields. Scales a leading number
// in the text itself ("4 lobster tails" -> "8 lobster tails"), and when
// `convertUnits` is true and a recognized unit word immediately follows that
// number ("2 tsp salt"), converts both together ("2 tsp salt" -> "10 ml
// salt"). Recognizes a mixed number ("1 1/2"), a simple fraction ("1/2"), or
// a plain integer/decimal at the very start of the string; anything else (no
// leading number, or a range like "4-6") is left as-is.
export function scaleFreeformIngredientText(text: string, scale: number, convertUnits: boolean): string {
  if (!text) return text;

  let match = /^(\d+)\s+(\d+)\/(\d+)\b/.exec(text);
  let value: number;
  let rest: string;
  if (match) {
    value = parseInt(match[1], 10) + parseInt(match[2], 10) / parseInt(match[3], 10);
    rest = text.slice(match[0].length);
  } else if ((match = /^(\d+)\/(\d+)\b/.exec(text))) {
    value = parseInt(match[1], 10) / parseInt(match[2], 10);
    rest = text.slice(match[0].length);
  } else if ((match = /^(\d+(?:\.\d+)?)\b/.exec(text))) {
    value = parseFloat(match[1]);
    rest = text.slice(match[0].length);
  } else {
    return text;
  }

  const scaledValue = value * scale;

  if (convertUnits) {
    const unitHit = matchUnitAtStart(rest);
    if (unitHit && !unitHit.def.keep) {
      const after = rest.slice(unitHit.length);
      const food = after.replace(/^\s+(?:of\s+)?/i, '').replace(/,.*$/, '');
      const converted = toMetric(scaledValue, unitHit.def, food);
      return `${formatQuantity(converted.quantity, { fractions: false })} ${converted.unitLabel}${after}`;
    }
  }

  return formatQuantity(scaledValue) + rest;
}

// Strips a leading quantity (mixed number, fraction, or integer/decimal)
// and, if one immediately follows, a recognized unit word — leaving just
// the food description behind ("2 tbsp. butter, melted" -> "butter,
// melted"). Used for a conservative "might be the same food" check on
// shopping list items with no structured food link (see
// src/lib/shoppingMatch.ts) — deliberately not exported for scaling
// purposes since it discards the number entirely.
export function stripLeadingQuantityAndUnit(text: string): string {
  if (!text) return text;

  let rest: string | null = null;
  let match = /^(\d+)\s+(\d+)\/(\d+)\b/.exec(text);
  if (match) {
    rest = text.slice(match[0].length);
  } else if ((match = /^(\d+)\/(\d+)\b/.exec(text))) {
    rest = text.slice(match[0].length);
  } else if ((match = /^(\d+(?:\.\d+)?)\b/.exec(text))) {
    rest = text.slice(match[0].length);
  }
  if (rest == null) return text;

  const unitHit = matchUnitAtStart(rest);
  return unitHit ? rest.slice(unitHit.length) : rest;
}

const FAHRENHEIT_PATTERN = /(-?\d+(?:\.\d+)?)\s*°?\s*F\b/g;

/** Rewrites °F temperatures in instruction text to °C, for metric display. */
export function convertInstructionTemperatures(text: string): string {
  return text.replace(FAHRENHEIT_PATTERN, (_match, degrees: string) => {
    const f = parseFloat(degrees);
    const c = ((f - 32) * 5) / 9;
    const rounded = Number.isInteger(f) ? Math.round(c) : Math.round(c * 10) / 10;
    return `${rounded}°C`;
  });
}
