import test from 'node:test';
import assert from 'node:assert/strict';
import { createInstance } from 'i18next';
import en from '../src/i18n/locales/en.json';
import fr from '../src/i18n/locales/fr.json';
import { categoryLabel } from '../src/lib/categoryLabel';

async function translator(language: 'fr' | 'en') {
  const instance = createInstance();
  await instance.init({
    resources: { en: { translation: en }, fr: { translation: fr } },
    lng: language,
    fallbackLng: 'en',
  });
  return instance;
}

test('known meal categories use the selected language and ignore surrounding whitespace/case', async () => {
  const i18n = await translator('fr');
  assert.equal(categoryLabel(' Lunch ', i18n.t), 'Déjeuner');
  assert.equal(categoryLabel('BREAKFAST', i18n.t), 'Petit-déjeuner');
  assert.equal(categoryLabel('dinner', i18n.t), 'Dîner');
  assert.equal(categoryLabel('\tside\n', i18n.t), 'Accompagnement');
  assert.equal(categoryLabel('snack', i18n.t), 'Collation');
  assert.equal(categoryLabel('drink', i18n.t), 'Boisson');
  assert.equal(categoryLabel('dessert', i18n.t), 'Dessert');
  await i18n.changeLanguage('en');
  assert.equal(categoryLabel('Lunch', i18n.t), 'Lunch');
  assert.equal(categoryLabel('Breakfast', i18n.t), 'Breakfast');
  assert.equal(categoryLabel('Dinner', i18n.t), 'Dinner');
});

test('custom labels are preserved exactly and matching never changes parts of a name', async () => {
  const { t } = await translator('fr');
  for (const name of ['Healthy', 'Lunch box', 'Sunday dinner', 'Dîner de famille', ' My recipes ', '', 'constructor', '__proto__']) {
    assert.equal(categoryLabel(name, t), name);
  }
});

test('French meal aliases use the selected language, including accents and different hyphens', async () => {
  const i18n = await translator('fr');
  for (const name of ['Petit Déjeuner', 'petit-dejeuner', 'Petit‑déjeuner', ' PETIT  DEJEUNER ']) {
    assert.equal(categoryLabel(name, i18n.t), 'Petit-déjeuner');
  }
  assert.equal(categoryLabel('Diner', i18n.t), 'Dîner');
  await i18n.changeLanguage('en');
  for (const [name, expected] of [['Petit Déjeuner', 'Breakfast'], ['Déjeuner', 'Lunch'], ['Dîner', 'Dinner'],
    ['Accompagnement', 'Side'], ['Collation', 'Snack'], ['Boisson', 'Drink'], ['Dessert', 'Dessert']]) {
    assert.equal(categoryLabel(name, i18n.t), expected);
  }
});

test('localized display labels leave backend category names, IDs and slugs untouched', async () => {
  const { t } = await translator('fr');
  const category = Object.freeze({ id: 'category-42', slug: 'lunch', name: 'Lunch' });
  const option = { value: category.slug, label: categoryLabel(category.name, t) };
  assert.deepEqual(option, { value: 'lunch', label: 'Déjeuner' });
  assert.deepEqual(category, { id: 'category-42', slug: 'lunch', name: 'Lunch' });
});

test('English and French labels remain distinct filter options even when display text matches', async () => {
  const { t } = await translator('fr');
  const tags = Object.freeze([
    Object.freeze({ id: 'tag-en', slug: 'lunch', name: 'Lunch' }),
    Object.freeze({ id: 'tag-fr', slug: 'dejeuner', name: 'Déjeuner' }),
    Object.freeze({ id: 'tag-custom', slug: 'healthy', name: 'Healthy' }),
  ]);
  const options = tags.map(tag => ({ value: tag.slug, label: categoryLabel(tag.name, t) }));
  assert.deepEqual(options, [
    { value: 'lunch', label: 'Déjeuner' },
    { value: 'dejeuner', label: 'Déjeuner' },
    { value: 'healthy', label: 'Healthy' },
  ]);
  assert.deepEqual(tags.map(({ id, slug, name }) => ({ id, slug, name })), [
    { id: 'tag-en', slug: 'lunch', name: 'Lunch' },
    { id: 'tag-fr', slug: 'dejeuner', name: 'Déjeuner' },
    { id: 'tag-custom', slug: 'healthy', name: 'Healthy' },
  ]);
});
