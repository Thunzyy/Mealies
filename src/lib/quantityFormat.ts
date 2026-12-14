// Mealie stores quantities as floats; its web UI shows them back as kitchen
// fractions. Mirror that: snap to halves, thirds, quarters and eighths when the
// value is within a small tolerance, otherwise keep a short decimal.

const FRACTIONS: ReadonlyArray<readonly [number, string]> = [
  [1 / 8, '⅛'], [1 / 4, '¼'], [1 / 3, '⅓'], [3 / 8, '⅜'], [1 / 2, '½'],
  [5 / 8, '⅝'], [2 / 3, '⅔'], [3 / 4, '¾'], [7 / 8, '⅞'],
];

const TOLERANCE = 0.004;

function formatDecimal(qty: number): string {
  if (qty === Math.floor(qty)) return String(qty);
  return parseFloat(qty.toFixed(2)).toString();
}

export function formatQuantity(qty: number, options: { fractions?: boolean } = {}): string {
  if (!Number.isFinite(qty) || qty < 0 || options.fractions === false) return formatDecimal(qty);
  let whole = Math.floor(qty);
  const remainder = qty - whole;
  if (remainder < TOLERANCE) return String(whole);
  if (remainder > 1 - TOLERANCE) return String(whole + 1);
  const hit = FRACTIONS.find(([value]) => Math.abs(remainder - value) < TOLERANCE);
  if (!hit) return formatDecimal(qty);
  return whole > 0 ? `${whole} ${hit[1]}` : hit[1];
}

const METRIC_UNITS = new Set(['g', 'kg', 'mg', 'ml', 'cl', 'dl', 'l', 'gram', 'gramme', 'kilogram', 'kilogramme', 'milliliter', 'millilitre', 'liter', 'litre']);

/** Metric units read naturally as decimals ("2.5 ml"), everything else as fractions. */
export function usesFractions(unitLabel?: string): boolean {
  if (!unitLabel) return true;
  const key = unitLabel.trim().toLowerCase().replace(/s$/, '');
  return !METRIC_UNITS.has(key);
}
