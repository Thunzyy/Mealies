import { photoAliases, normalizePhotoName, type PhotoKind } from '../../shared/catalogue-contract/photoCatalogue';

export type ProductCategory = 'all' | 'produce' | 'fresh' | 'pantry' | 'tools' | 'household' | 'mealie';
export interface ShoppingProduct { id: string; name: string; aliases: readonly string[]; category: ProductCategory; categories?: readonly ProductCategory[]; kind?: PhotoKind }
const produce = new Set('carrot potato sweet-potato onion red-onion tomato cucumber zucchini aubergine bell-pepper mushroom spinach lettuce cauliflower green-beans peas avocado apple banana orange lime strawberry broccoli garlic lemon parsley basil'.split(' '));
const fresh = new Set('egg milk butter cream yogurt feta parmesan mozzarella salmon tuna beef minced-beef pork shrimp chicken'.split(' '));
const english = new Map<string, string>(Object.entries({ chicken: 'Chicken', quinoa: 'Quinoa', broccoli: 'Broccoli', oil: 'Olive oil', garlic: 'Garlic', pepper: 'Black pepper', lemon: 'Lemon', pan: 'Frying pan', board: 'Cutting board' }));
const household = [ ['Papier toilette', 'Toilet paper'], ['Essuie-tout', 'Paper towels'], ['Liquide vaisselle', 'Dish soap'], ['Lessive', 'Laundry detergent'], ['Sacs poubelle', 'Trash bags'], ['Éponge', 'Sponge'], ['Savon', 'Soap'], ['Dentifrice', 'Toothpaste'] ];

export function buildShoppingProducts(language: string, foods: readonly { id?: string; name: string }[] = []): ShoppingProduct[] {
  const french = language.startsWith('fr');
  const products: ShoppingProduct[] = [];
  for (const kind of ['food', 'tool'] as const) {
    for (const [id, aliases] of Object.entries(photoAliases[kind])) {
      products.push({ id: `${kind}:${id}`, name: french ? aliases[0] : english.get(id) ?? aliases[1] ?? aliases[0], aliases, kind,
        category: kind === 'tool' ? 'tools' : produce.has(id) ? 'produce' : fresh.has(id) ? 'fresh' : 'pantry' });
    }
  }
  household.forEach((names, index) => products.push({ id: `household:${index}`, name: names[french ? 0 : 1], aliases: names, category: 'household' }));
  // Keep server names verbatim and separate from curated suggestions: aliases do not establish identity.
  const seen = new Set<string>();
  foods.forEach(food => {
    const name = food.name.trim();
    const key = normalizePhotoName(name);
    if (!key || seen.has(key)) return;
    seen.add(key);
    products.push({ id: `mealie:${food.id ?? key}`, name, aliases: [name], category: 'mealie', kind: 'food' });
  });
  return products;
}

export function filterShoppingProducts(products: readonly ShoppingProduct[], search: string, category: ProductCategory) {
  const words = normalizePhotoName(search).split(' ').filter(Boolean);
  return products.filter(product => (category === 'all' || product.category === category || product.categories?.includes(category)) &&
    words.every(word => product.aliases.concat(product.name).some(name => normalizePhotoName(name).includes(word))));
}

