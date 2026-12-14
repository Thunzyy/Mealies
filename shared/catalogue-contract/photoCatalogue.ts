import { normalizeToolName } from './contract';

/** Curated exact aliases only: unknown/composite foods must keep their icon. */
export const photoAliases = {
  food: {
    "carrot": ["Carotte", "Carrot", "carottes"],
    "potato": ["Pomme de terre", "Potato", "pommes de terre"],
    "sweet-potato": ["Patate douce", "Sweet potato", "patates douces"],
    "onion": ["Oignon", "Onion", "oignons"],
    "red-onion": ["Oignon rouge", "Red onion", "oignons rouges"],
    "tomato": ["Tomate", "Tomato", "tomates"],
    "cucumber": ["Concombre", "Cucumber", "concombres"],
    "zucchini": ["Courgette", "Zucchini", "courgettes"],
    "aubergine": ["Aubergine", "Eggplant", "aubergines"],
    "bell-pepper": ["Poivron rouge", "Red bell pepper", "poivrons rouges"],
    "mushroom": ["Champignon de Paris", "Button mushroom", "champignons de paris"],
    "spinach": ["Épinards", "Spinach", "épinard"],
    "lettuce": ["Laitue", "Lettuce", "salade verte"],
    "cauliflower": ["Chou-fleur", "Cauliflower", "choux-fleurs"],
    "green-beans": ["Haricots verts", "Green beans", "haricot vert"],
    "peas": ["Petits pois", "Peas", "petit pois"],
    "avocado": ["Avocat", "Avocado", "avocats"],
    "apple": ["Pomme", "Apple", "pommes"],
    "banana": ["Banane", "Banana", "bananes"],
    "orange": ["Orange", "Orange", "oranges"],
    "lime": ["Citron vert", "Lime", "citrons verts"],
    "strawberry": ["Fraise", "Strawberry", "fraises"],
    "egg": ["Œuf", "Egg", "œufs", "oeufs", "oeuf", "eggs", "large eggs", "Ei", "Eier"],
    "milk": ["Lait", "Milk", "lait entier", "Milch"],
    "butter": ["Beurre", "Butter", "beurre doux"],
    "cream": ["Crème fraîche", "Cream", "crème", "creme fraiche"],
    "yogurt": ["Yaourt nature", "Plain yogurt", "yaourt", "yaourts nature"],
    "feta": ["Feta", "Feta", "féta"],
    "parmesan": ["Parmesan", "Parmesan", "parmigiano reggiano"],
    "mozzarella": ["Mozzarella", "Mozzarella"],
    "salmon": ["Saumon", "Salmon fillet", "filet de saumon", "pavé de saumon", "pavés de saumon"],
    "tuna": ["Thon", "Tuna", "thon au naturel"],
    "beef": ["Bœuf", "Beef", "boeuf"],
    "minced-beef": ["Bœuf haché", "Ground beef", "boeuf haché", "viande hachée de bœuf"],
    "pork": ["Porc", "Pork"],
    "shrimp": ["Crevettes", "Shrimp", "crevette"],
    "rice": ["Riz blanc", "White rice", "riz", "riz cru", "riz blanc cru"],
    "brown-rice": ["Riz complet", "Brown rice", "riz complet cru"],
    "pasta": ["Pâtes", "Pasta", "pâtes sèches", "pates"],
    "flour": ["Farine de blé", "Wheat flour", "farine", "farine de blé t55", "flour", "plain flour", "Mehl", "Weizenmehl"],
    "sugar": ["Sucre", "Sugar", "sucre blanc", "sucre en poudre", "caster sugar", "Zucker"],
    "salt": ["Sel", "Salt", "sel fin", "sel de table"],
    "lentils": ["Lentilles vertes", "Green lentils", "lentilles"],
    "red-lentils": ["Lentilles corail", "Red lentils"],
    "chickpeas": ["Pois chiches", "Chickpeas", "pois chiche"],
    "kidney-beans": ["Haricots rouges", "Kidney beans", "haricot rouge"],
    "oats": ["Flocons d'avoine", "Rolled oats", "flocons d’avoine"],
    "bread": ["Pain", "Bread"],
    "couscous": ["Semoule de couscous", "Couscous", "couscous", "semoule"],
    "soy-sauce": ["Sauce soja", "Soy sauce"],
    "honey": ["Miel", "Honey"],
    "mustard": ["Moutarde", "Mustard", "moutarde de dijon"],
    "paprika": ["Paprika", "Paprika"],
    "cumin": ["Cumin moulu", "Ground cumin", "cumin"],
    "cinnamon": ["Cannelle", "Cinnamon", "cannelle moulue"],
    "parsley": ["Persil", "Parsley", "persil frais"],
    "basil": ["Basilic", "Basil", "basilic frais"],
    chicken: ['poulet', 'blanc de poulet', 'blancs de poulet', 'filet de poulet', 'filets de poulet', 'chicken', 'chicken breast', 'chicken breasts'],
    quinoa: ['quinoa', 'quinoa cru', 'quinoa blanc', 'quinoa blanc cru', 'white quinoa', 'raw quinoa', 'uncooked quinoa'],
    broccoli: ['brocoli', 'brocolis', 'broccoli'],
    oil: ["huile d'olive", 'huile olive', 'olive oil', 'extra virgin olive oil', "huile d'olive vierge extra"],
    garlic: ['ail', 'gousse d’ail', "gousse d'ail", "gousses d'ail", 'garlic', 'garlic clove', 'garlic cloves'],
    pepper: ['poivre', 'poivre noir', 'poivre noir en grains', 'black pepper', 'black peppercorns', 'peppercorns'],
    lemon: ['citron', 'citrons', 'citron jaune', 'citrons jaunes', 'lemon', 'lemons', 'lemon wedges', 'Zitrone', 'Zitronen'],
  },
  tool: {
    "knife": ["Couteau", "Chef knife", "couteau de chef", "couteau de cuisine", "chef's knife"],
    "saucepan": ["Casserole", "Saucepan", "casserole en inox"],
    "pot": ["Marmite", "Stockpot", "faitout", "pot"],
    "steamer": ["Cuiseur vapeur", "Food steamer", "cuit-vapeur", "cuit vapeur"],
    "juicer": ["Presse-agrumes", "Citrus juicer", "presse agrumes"],
    "colander": ["Passoire", "Colander"],
    "sieve": ["Tamis", "Sieve", "passoire fine", "chinois"],
    "whisk": ["Fouet", "Whisk", "fouet de cuisine"],
    "spatula": ["Spatule", "Spatula", "spatule silicone", "spatule en silicone"],
    "wooden-spoon": ["Cuillère en bois", "Wooden spoon"],
    "ladle": ["Louche", "Ladle", "louche de cuisine"],
    "tongs": ["Pince de cuisine", "Kitchen tongs", "pinces de cuisine"],
    "peeler": ["Économe", "Vegetable peeler", "éplucheur", "épluche-légumes"],
    "grater": ["Râpe", "Grater", "râpe à fromage"],
    "bowl": ["Saladier", "Mixing bowl", "cul-de-poule"],
    "measuring-jug": ["Verre doseur", "Measuring jug", "pichet doseur"],
    "scale": ["Balance de cuisine", "Kitchen scale", "balance"],
    "rolling-pin": ["Rouleau à pâtisserie", "Rolling pin"],
    "baking-dish": ["Plat à gratin", "Baking dish", "plat allant au four"],
    "baking-tray": ["Plaque de cuisson", "Baking tray", "plaque à pâtisserie", "plaque de four"],
    "oven": ["Four", "Oven", "four traditionnel", "four électrique"],
    "blender": ["Blender", "Blender", "mixeur"],
    "immersion-blender": ["Mixeur plongeant", "Immersion blender"],
    "food-processor": ["Robot de cuisine", "Food processor", "robot multifonction"],
    "rice-cooker": ["Cuiseur à riz", "Rice cooker", "rice cooker"],
    "garlic-press": ["Presse-ail", "Garlic press", "presse ail"],
    pan: ['poêle', 'poele', 'poêle à frire', 'poêle en inox', 'frying pan', 'skillet'],
    board: ['planche', 'planche à découper', 'planche a decouper', 'planche à découper en bois', 'cutting board', 'chopping board'],
  },
} as const;

export type PhotoKind = keyof typeof photoAliases;
export type PhotoId = keyof typeof photoAliases.food | keyof typeof photoAliases.tool;

export function normalizePhotoName(value: string): string {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/œ/g, 'oe').replace(/[’‘]/g, "'").replace(/\s+/g, ' ').trim();
}

export function findPhoto(kind: PhotoKind, name: string | undefined): PhotoId | undefined {
  if (!name?.trim()) return undefined;
  const normalize = kind === 'tool' ? normalizeToolName : normalizePhotoName;
  const normalized = normalize(name);
  for (const [id, aliases] of Object.entries(photoAliases[kind])) {
    if (aliases.some((alias: string) => normalize(alias) === normalized)) {
      // SAFETY: Object.entries yielded an own key of the closed photoAliases tables.
      return id as PhotoId;
    }
  }
  return undefined;
}
