import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import { recipeSchema } from '../src/lib/mealieSchemas';
import { recipeContentDraft, serializeRecipeContent, withStarterRows } from '../src/lib/recipeEditDraft';
import { categoryLabel, categoryMealIcon } from '../src/lib/categoryLabel';
import { recipeCategoryGroups } from '../src/lib/recipeCategoryFilter';
import { toggleRecipeCategoryGroup } from '../src/lib/recipeCategorySelection';
import { selectRecipeClassification } from '../src/lib/recipeClassification';
import { invalidNutritionFields, mealieNutritionFields, nutritionDraft, nutritionPayload } from '../src/lib/recipeNutrition';
import { followSavedRecipe } from '../src/lib/recipeRename';
import type { ClassificationResult } from '../src/lib/recipeClassification';
import type { Recipe, RecipeTag } from '../src/types';

interface Element { type: string; props: { children?: unknown; label?: string; accessibilityLabel?: string; active?: boolean; onPress?: () => void } }
interface Deferred { resolve: (value: { items: RecipeTag[] }) => void; reject: (cause: Error) => void }
interface EffectSlot { deps: readonly unknown[]; cleanup?: () => void }
interface Output { tagChoices: RecipeTag[]; categoryChoices: RecipeTag[]; selectedTags: RecipeTag[]; selectedCategories: RecipeTag[]; sections: Element[]; handleSave: () => Promise<void>; handleClassificationAdded: (result: ClassificationResult) => void }
const sameDeps = (a: readonly unknown[], b: readonly unknown[]) => a.length === b.length && a.every((item, index) => Object.is(item, b[index]));
const drain = () => new Promise<void>(resolve => setImmediate(resolve));
const text = readFileSync('src/screens/RecipeEditScreen.tsx', 'utf8');
const ast = ts.createSourceFile('RecipeEditScreen.tsx', text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const sections: string[] = [];
const visit = (node: ts.Node) => {
  if (ts.isJsxElement(node) && node.openingElement.getText(ast) === '<View style={styles.optionsSection}>') {
    const section = node.getText(ast);
    if (section.includes('<SectionLabel')) sections.push(section);
  }
  ts.forEachChild(node, visit);
};
visit(ast);
assert.equal(sections.length, 2, 'Execute the actual tag/category regions from the screen');
const start = text.indexOf('  const [selectedTags');
const end = text.indexOf('\n  if (loading)', start);
assert.ok(start >= 0 && end > start);
const program = ts.transpileModule(`return (() => {
  ${text.slice(start, end)}
  return { tagChoices, categoryChoices, selectedTags, selectedCategories, handleSave, handleClassificationAdded, sections: [${sections.join(',')}] };
})()`, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX } }).outputText;
const selected = { id: 'existing-tag', slug: 'existing-tag', name: 'Existing tag' };
const category = { id: 'existing-category', slug: 'existing-category', name: 'Existing category' };
const newTag = { id: 'new-tag', slug: 'new-tag', name: 'New tag' };

function harness(withSelections = true, translate = (key: string) => key, initialCategories = [category], warm = false) {
  const slots: unknown[] = [];
  const effects: Array<() => void> = [];
  const tags: Deferred[] = [];
  const categories: Deferred[] = [];
  const saves: Recipe[] = [];
  let cursor = 0;
  let dirty = false;
  let mounted = true;
  let writesAfterUnmount = 0;
  let filterInvalidations = 0;
  let output: Output;
  // SAFETY: each stable hook slot is initialized before reading.
  const slot = <T>(index: number): T => slots[index] as T;
  const hookState = <T>(initial: T) => {
    const index = cursor++;
    if (!(index in slots)) slots[index] = initial;
    return [slot<T>(index), (next: T | ((previous: T) => T)) => {
      if (!mounted) writesAfterUnmount++;
      // SAFETY: functional React updaters receive the previous state value.
      // eslint-disable-next-line anti-slop/no-runtime-typeof
      const value = typeof next === 'function' ? (next as (previous: T) => T)(slot<T>(index)) : next;
      if (!Object.is(value, slots[index])) { slots[index] = value; dirty = true; }
    }] as const;
  };
  const jsx = (type: string, props: Element['props']) => ({ type, props });
  const context = vm.createContext({
    Error, slug: 'synthetic-recipe', serverUrl: 'https://synthetic-edit.example', user: { id: 'synthetic-user' },
    recipe: null, route: { params: {} }, styles: {}, sectionStyles: {}, saving: false, colors: {},
    name: '', description: '', recipeYield: '', prepTime: '', performTime: '', totalTime: '', ingredients: [], steps: [], notes: [],
    useState: hookState,
    useRef: <T>(initial: T) => {
      const index = cursor++;
      if (!(index in slots)) slots[index] = { current: initial };
      return slot<{ current: T }>(index);
    },
    cachedClassifications: () => ({}),
    useLayoutEffect: (effect: () => (() => void) | void, deps: readonly unknown[]) => {
      const index = cursor++;
      const previous = slot<EffectSlot | undefined>(index);
      if (previous && sameDeps(previous.deps, deps)) return;
      const state: EffectSlot = { deps }; slots[index] = state;
      effects.push(() => { previous?.cleanup?.(); const cleanup = effect(); if (cleanup) state.cleanup = cleanup; });
    },
    setRecipe: (value: Recipe | null) => { context.recipe = value; },
    setLoading: () => {}, deletePending: { current: false }, setSaving: () => {}, setShowParseModal: () => {},
    setName: (value: string) => { context.name = value; },
    setDescription: () => {}, setRecipeYield: () => {}, setPrepTime: () => {}, setPerformTime: () => {}, setTotalTime: () => {},
    setIngredients: () => {}, setSteps: () => {}, setNotes: () => {},
    formatTimeText: () => '', recipeContentDraft, serializeRecipeContent, withStarterRows, uid: () => 'new-row',
    nutrition: nutritionDraft(), setNutrition: () => {}, nutritionDraft, invalidNutritionFields, nutritionPayload, mealieNutritionFields,
    categoryLabel, categoryMealIcon, AppIcon: 'AppIcon', recipeCategoryGroups, toggleRecipeCategoryGroup, selectRecipeClassification, t: translate,
    clearRecipeFilterOptionsCache: () => { filterInvalidations++; },
    followSavedRecipe, navigation: { getState: () => ({ index: 0, routes: [{ key: 'edit', name: 'RecipeEdit' }] }), dispatch: () => {}, goBack: () => {} }, Alert: { alert: () => assert.fail('No recipe load/save failure expected') },
    View: 'View', Text: 'Text', ActionButton: 'ActionButton', ToggleChip: 'ToggleChip', SectionLabel: 'SectionLabel', DelayedSpinner: 'DelayedSpinner',
    api: {
      peekRecipe: (slug: string) => warm ? { recipe: recipeSchema.parse({
        id: slug, slug, userId: 'synthetic-user', groupId: 'synthetic-group', name: 'Warm recipe', tags: [selected],
      }) } : undefined,
      getRecipe: async (slug: string) => warm ? assert.fail('Duplicate recipe read') : recipeSchema.parse({ id: slug, slug, userId: 'synthetic-user', groupId: 'synthetic-group', name: 'Synthetic recipe', tags: withSelections ? [selected] : [], recipeCategory: withSelections ? initialCategories : [] }),
      getTags: () => new Promise<{ items: RecipeTag[] }>((resolve, reject) => tags.push({ resolve, reject })),
      getCategories: () => new Promise<{ items: RecipeTag[] }>((resolve, reject) => categories.push({ resolve, reject })),
      updateRecipe: async (_slug: string, recipe: Recipe) => { saves.push(recipe); return recipe; },
    },
    require: (name: string) => { assert.equal(name, 'react/jsx-runtime'); return { jsx, jsxs: jsx }; },
  });
  const render = () => {
    let passes = 0;
    do {
      assert.ok(passes++ < 10, 'Editor regions must settle after effects');
      cursor = 0; dirty = false;
      // SAFETY: the evaluated program returns its actual state and JSX regions.
      output = vm.runInContext(`(() => { const exports = {}; ${program} })()`, context) as Output;
      while (effects.length) effects.shift()!();
    } while (dirty);
  };
  const nodes = (node: Element): Element[] => {
    const children = [node.props.children].flat(Infinity);
    // SAFETY: the JSX factory gives every rendered element its props field.
    const elements = children.filter(child => child && Object.hasOwn(Object(child), 'props')) as Element[];
    return [node, ...elements.flatMap(child => nodes(child))];
  };
  const allNodes = () => output.sections.flatMap(section => nodes(section));
  const action = (label: string) => {
    const result = allNodes().find(node => node.props.accessibilityLabel === label || node.props.label === label);
    assert.ok(result?.props.onPress, `Missing action ${label}`); return result.props.onPress;
  };
  render();
  return {
    tags, categories, saves, action, render, output: () => output,
    categoryButtons: () => nodes(output.sections[sections.findIndex(section => section.includes('recipeEdit.categoriesLabel'))])
      .filter(node => node.type === 'ToggleChip'),
    ready: async () => { await drain(); render(); },
    hasText: (value: string) => allNodes().some(node => node.props.children === value),
    changeRecipe: () => { context.slug = 'second-synthetic-recipe'; render(); },
    changeAccount: () => { context.user = { id: 'second-synthetic-user' }; render(); },
    unmount: () => {
      for (const state of slots) {
        // SAFETY: only effect slots expose cleanup; optional access skips other hooks.
        const effect = state as EffectSlot | undefined; effect?.cleanup?.();
      }
      mounted = false;
    },
    writesAfterUnmount: () => writesAfterUnmount,
    filterInvalidations: () => filterInvalidations,
  };
}

test('the actual editor groups bilingual meal choices and preserves assigned IDs on save in either language', async () => {
  const choices = [
    { id: 'en-breakfast', name: 'Breakfast', slug: 'breakfast' }, { id: 'en-dinner', name: 'Dinner', slug: 'dinner' },
    { id: 'en-lunch', name: 'Lunch', slug: 'lunch' }, { id: 'fr-lunch', name: 'Déjeuner', slug: 'dejeuner' },
    { id: 'fr-breakfast', name: 'Petit Déjeuner', slug: 'petit-dejeuner' }, { id: 'fr-dinner', name: 'Dîner', slug: 'diner' },
  ];
  for (const language of ['fr', 'en']) {
    const names = language === 'fr' ? ['Petit-déjeuner', 'Dîner', 'Déjeuner'] : ['Breakfast', 'Dinner', 'Lunch'];
    const labels = new Map([['mealPlan.mealTypes.breakfast', names[0]], ['mealPlan.mealTypes.dinner', names[1]], ['mealPlan.mealTypes.lunch', names[2]]]);
    const original = [choices[2], choices[3]];
    const h = harness(true, key => labels.get(key) ?? key, original); await h.ready();
    h.tags[0].resolve({ items: [] }); h.categories[0].resolve({ items: choices }); await h.ready();
    assert.deepEqual(h.categoryButtons().map(node => node.props.label), names);
    assert.equal(h.categoryButtons().filter(node => node.props.active).length, 1);
    assert.deepEqual(JSON.parse(JSON.stringify(h.output().selectedCategories)), original);
    await h.output().handleSave();
    assert.deepEqual(JSON.parse(JSON.stringify(h.saves[0].recipeCategory)), original);
    h.action(names[2])(); h.render();
    assert.equal(h.output().selectedCategories.length, 0);
    h.action(names[0])(); h.render();
    assert.equal(h.output().selectedCategories.length, 1);
    assert.equal(h.output().selectedCategories[0].id, language === 'fr' ? 'fr-breakfast' : 'en-breakfast');
  }
});

test('created categories and tags are selected in the local draft and reach Mealie only on recipe Save', async () => {
  const h = harness(); await h.ready();
  h.tags[0].resolve({ items: [] }); h.categories[0].resolve({ items: [] }); await h.ready();
  const addedCategory = { id: 'created-category', name: 'Weekend', slug: 'weekend' };
  h.action('recipeEdit.addCategory')(); h.render();
  h.output().handleClassificationAdded({ item: addedCategory, choices: [addedCategory] }); h.render();
  assert.equal(h.saves.length, 0);
  assert.equal(h.output().selectedCategories.at(-1)?.id, addedCategory.id);
  assert.equal(h.filterInvalidations(), 1);
  const addedTag = { id: 'created-tag', name: 'Batch', slug: 'batch' };
  h.action('recipeEdit.addTag')(); h.render();
  h.output().handleClassificationAdded({ item: addedTag, choices: [addedTag] }); h.render();
  assert.equal(h.saves.length, 0);
  await h.output().handleSave();
  assert.equal(h.saves[0].recipeCategory.at(-1)?.id, addedCategory.id);
  assert.equal(h.saves[0].tags.at(-1)?.id, addedTag.id);
});

test('classification failures keep selected IDs visible, retry each family explicitly, and preserve the draft on save', async () => {
  const h = harness(); await h.ready();
  h.tags[0].reject(new Error('Synthetic tag failure')); h.categories[0].reject(new Error('Synthetic category failure')); await h.ready();
  assert.equal(h.hasText('recipeEdit.tagsLoadError'), true);
  assert.equal(h.hasText('recipeEdit.categoriesLoadError'), true);
  assert.equal(h.hasText('recipeEdit.noTags'), false);
  assert.deepEqual(Array.from(h.output().tagChoices, tag => tag.id), [selected.id]);
  assert.deepEqual(Array.from(h.output().categoryChoices, item => item.id), [category.id]);
  const retryTags = h.action('recipeEdit.tagsLabel: common.retry');
  retryTags(); retryTags(); h.render();
  assert.equal(h.tags.length, 2); assert.equal(h.categories.length, 1);
  h.tags[1].resolve({ items: [newTag] }); await h.ready();
  h.action(newTag.name)(); h.render();
  h.action('recipeEdit.categoriesLabel: common.retry')(); h.categories[1].resolve({ items: [] }); await h.ready();
  assert.equal(h.hasText('recipeEdit.tagsLoadError'), false);
  assert.equal(h.hasText('recipeEdit.categoriesLoadError'), false);
  assert.equal(h.saves.length, 0, 'Loading, retrying and changing local choices never save');
  await h.output().handleSave();
  assert.equal(h.saves.length, 1);
  assert.deepEqual(Array.from(h.saves[0].tags, tag => tag.id), [selected.id, newTag.id]);
  assert.deepEqual(Array.from(h.saves[0].recipeCategory, item => item.id), [category.id]);
});

test('empty classifications are shown only after a successful read', async () => {
  const h = harness(false); await h.ready();
  assert.equal(h.hasText('recipeEdit.noTags'), false); assert.equal(h.hasText('recipeEdit.noCategories'), false);
  h.tags[0].resolve({ items: [] }); h.categories[0].resolve({ items: [] }); await h.ready();
  assert.equal(h.hasText('recipeEdit.noTags'), true); assert.equal(h.hasText('recipeEdit.noCategories'), true);
  assert.equal(h.saves.length, 0);
});

test('late classification success/failure cannot affect a different recipe/account or cancelled editor', async () => {
  for (const change of ['recipe', 'account', 'unmount']) {
    const h = harness(); await h.ready();
    if (change === 'recipe') { h.changeRecipe(); await h.ready(); }
    else if (change === 'account') { h.changeAccount(); await h.ready(); }
    else h.unmount();
    h.tags[0].resolve({ items: [newTag] }); h.categories[0].reject(new Error('Obsolete synthetic failure')); await drain();
    if (change !== 'unmount') {
      h.render();
      assert.equal(h.output().tagChoices.some(tag => tag.id === newTag.id), false);
      assert.equal(h.hasText('recipeEdit.categoriesLoadError'), false);
    }
    assert.equal(h.writesAfterUnmount(), 0); assert.equal(h.saves.length, 0);
  }
});


test('Edit opens from a recent detail before either classification read resolves', async () => {
  const h = harness(true, undefined, [category], true);
  assert.equal(h.output().selectedTags[0]?.id, selected.id);
  assert.equal(h.tags.length, 1);
  assert.equal(h.categories.length, 1);
  await h.output().handleSave();
  assert.equal(h.saves[0]?.name, 'Warm recipe');
});
