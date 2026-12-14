/** Only remove an explicit leading amount/unit for visual lookup; never rewrite recipe text. */
export function catalogueIngredientName(line: string): string {
  const amount = '(?:\\d+\\s+\\d+[/⁄]\\d+|\\d+[/⁄]\\d+|\\d+(?:[.,]\\d+)?|[¼½¾⅓⅔⅛⅜⅝⅞])';
  const unit = '(?:kg|mg|g|ml|cl|dl|l|oz|lb|lbs|tsp|tbsp|cups?|tablespoons?|teaspoons?|grammes?|grams?|kilogrammes?|kilograms?|millilitres?|milliliters?|litres?|liters?)';
  const withUnit = new RegExp(`^${amount}\\s*${unit}\\s+(?:de\\s+|d['’])?(.+)$`, 'i').exec(line.trim());
  if (withUnit) return withUnit[1].trim();
  const withoutUnit = new RegExp(`^${amount}\\s+(.+)$`).exec(line.trim());
  return withoutUnit?.[1].trim() ?? line;
}
