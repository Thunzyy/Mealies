import { moveDraft } from '../src/lib/recipeEditDraft';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import { formatIngredientPreview } from '../src/lib/ingredientFormatting';
import { ingredientSchema, recipeSchema } from '../src/lib/mealieSchemas';
import { applyParsedIngredients, editIngredientText, recipeContentDraft, serializeRecipeContent } from '../src/lib/recipeEditDraft';
import { invalidNutritionFields, mealieNutritionFields, nutritionDraft, nutritionPayload } from '../src/lib/recipeNutrition';
import { followSavedRecipe } from '../src/lib/recipeRename';
import type { ParsedIngredient, Recipe, RecipeIngredient } from '../src/types';

const fixture = () => recipeSchema.parse({
  id: 'qa-recipe', userId: 'qa-user', groupId: 'qa-group', name: 'Avant', slug: 'qa-recipe',
  settings: { public: false, showNutrition: true, disableComments: false, locked: false },
  nutrition: { calories: '330 kcal', proteinContent: '12', saturatedFatContent: '2 g' },
  recipeIngredient: [
    { referenceId: 'salt-ref', quantity: 0, food: { id: 'salt', name: 'sel' }, unit: { id: 'pinch', name: 'pincée' }, note: 'au goût', futureField: { preserve: true } },
    { referenceId: 'free-ref', note: '  une poignée de persil  ', originalText: '  une poignée de persil  ', futureField: 42 },
  ],
  recipeInstructions: [
    { id: 'step-1', title: 'Sauce', text: '  Remuer.  ', ingredientReferences: [{ referenceId: 'salt-ref' }], image: 'qa.webp', futureField: { preserve: true } },
    { id: 'step-image', text: '', image: 'details.webp' },
  ],
  notes: [{ title: 'Astuce', text: '  Sans sel ajouté.  ', futureField: { attribution: 'qa' } }],
  futureRecipeField: { preserve: true },
});
const json = <T>(value: T): T => JSON.parse(JSON.stringify(value));

test('loading and saving recipe content preserves nested unknown fields, IDs and zero-amount foods', () => {
  const recipe = fixture();
  const draft = recipeContentDraft(recipe);
  assert.equal(draft.ingredients[0].parsed?.food?.id, 'salt');
  assert.deepEqual(json(serializeRecipeContent(draft.ingredients, draft.steps, draft.notes)), json({
    recipeIngredient: recipe.recipeIngredient, recipeInstructions: recipe.recipeInstructions, notes: recipe.notes,
  }));
});

test('editing text keeps ingredient references and step media while changing only the edited fields', () => {
  const draft = recipeContentDraft(fixture());
  draft.ingredients[1].text = 'Deux poignées de persil';
  draft.steps[0].text = 'Remuer doucement.';
  draft.notes[0].text = 'Servir tiède.';
  const result = recipeSchema.parse({ ...fixture(), ...serializeRecipeContent(draft.ingredients, draft.steps, draft.notes) });
  assert.equal(result.recipeIngredient[1].referenceId, 'free-ref');
  assert.equal(result.recipeIngredient[1].note, 'Deux poignées de persil');
  assert.equal(result.recipeIngredient[1].futureField, 42);
  assert.equal(result.recipeInstructions[0].id, 'step-1');
  assert.equal(result.recipeInstructions[0].image, 'qa.webp');
  assert.deepEqual(result.recipeInstructions[0].ingredientReferences, [{ referenceId: 'salt-ref' }]);
  assert.equal(result.recipeInstructions[0].text, 'Remuer doucement.');
  assert.deepEqual(result.notes[0].futureField, { attribution: 'qa' });
});

test('explicit edit-as-text clears parsed fields but preserves the ingredient identity', () => {
  const draft = recipeContentDraft(fixture());
  draft.ingredients[0] = { ...draft.ingredients[0], parsed: undefined, asText: true, text: 'Sel facultatif' };
  const ingredient = ingredientSchema.parse(serializeRecipeContent(draft.ingredients, [], []).recipeIngredient[0]);
  assert.equal(ingredient.referenceId, 'salt-ref');
  assert.equal(ingredient.note, 'Sel facultatif');
  assert.equal(ingredient.quantity, 0);
  assert.equal(ingredient.food, undefined);
  assert.equal(ingredient.unit, undefined);
  assert.deepEqual(ingredient.futureField, { preserve: true });
});

test('direct editing preserves structured ingredients until the text actually changes', () => {
  const recipe = fixture();
  const draft = recipeContentDraft(recipe);
  const row = draft.ingredients[0];
  assert.equal(editIngredientText(row, row.text), row);
  const changed = editIngredientText(row, 'Deux pincées de sel');
  const result = ingredientSchema.parse(serializeRecipeContent([changed], [], []).recipeIngredient[0]);
  assert.equal(result.note, 'Deux pincées de sel');
  assert.equal(result.referenceId, 'salt-ref');
  assert.equal(result.disableAmount, true);
  assert.equal(result.food, undefined); assert.equal(result.unit, undefined); assert.equal(result.quantity, 0);
  assert.deepEqual(result.futureField, { preserve: true });
  assert.equal(row.parsed?.food?.id, 'salt');
});

test('undoing text edits restores the original structured ingredient while retaining a changed section title', () => {
  const original = recipeContentDraft(fixture()).ingredients[0];
  const changed = editIngredientText(original, 'Sel facultatif');
  const restored = editIngredientText({ ...changed, title: 'Nouvelle section' }, original.text);
  assert.deepEqual(json(serializeRecipeContent([restored], [], []).recipeIngredient[0]), {
    ...json(original.original), title: 'Nouvelle section',
  });
  assert.equal(restored.parsed?.food?.id, 'salt');
});

test('explicit row removal is honored, new blank drafts are ignored and local keys never reach Mealie', () => {
  const draft = recipeContentDraft(fixture());
  draft.steps.splice(0, 1);
  draft.ingredients.push({ key: 'empty', text: '' });
  const result = serializeRecipeContent(draft.ingredients, draft.steps, []);
  assert.equal(result.recipeInstructions.length, 1);
  assert.equal(result.recipeInstructions[0].id, 'step-image');
  assert.equal(result.recipeIngredient.length, 2);
  assert.equal(JSON.stringify(result).includes('"key"'), false);
  assert.equal(JSON.stringify(result).includes('"original"'), false);
});

test('parser reorder/delete preserves the correct original metadata even for identical ingredient texts', () => {
  const recipe = recipeSchema.parse({ ...fixture(), recipeIngredient: [
    { note: 'Sel', referenceId: 'first', title: 'Sauce', futureField: 'first' },
    { note: '', referenceId: 'heading', title: 'Sauce séparée' },
    { note: 'Sel', referenceId: 'second', title: 'Garniture', futureField: 'second' },
    { note: 'Poivre', referenceId: 'removed', futureField: 'removed' },
  ].map(ingredient => ({ ...ingredient, quantity: 0 })) });
  const previous = recipeContentDraft(recipe).ingredients;
  let resolved: RecipeIngredient[] = [
    { food: { name: 'sel' }, quantity: 1 }, { food: { name: 'sel' }, quantity: 2 }, { note: 'Poivre' },
  ];
  let sourceIndices = [0, 1, 2];
  const source = readFileSync('src/components/IngredientParseReviewModal.tsx', 'utf8');
  const start = source.indexOf('  const moveRow =');
  const end = source.indexOf('\n  const renderFieldRow', start);
  assert.ok(start >= 0 && end > start);
  const code = ts.transpileModule(`${source.slice(start, end)}\nglobalThis.move = moveRow; globalThis.remove = removeRow;`, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
  const context = vm.createContext({
    setResolved: (update: (rows: RecipeIngredient[]) => RecipeIngredient[]) => { resolved = update(resolved); },
    setSourceIndices: (update: (indices: number[]) => number[]) => { sourceIndices = update(sourceIndices); },
  });
  vm.runInContext(code, context);
  vm.runInContext('move(1, -1); remove(2);', context);
  const drafts = applyParsedIngredients(previous, resolved, sourceIndices, () => 'new');
  const result = recipeSchema.parse({ ...recipe, ...serializeRecipeContent(drafts, [], []) }).recipeIngredient;
  assert.deepEqual(result.map(row => row.referenceId), ['heading', 'second', 'first']);
  assert.deepEqual(result.map(row => row.title), ['Sauce séparée', 'Garniture', 'Sauce']);
  assert.deepEqual(result.map(row => row.futureField), [undefined, 'second', 'first']);
  assert.deepEqual(result.map(row => row.quantity), [0, 2, 1]);
  assert.equal(result.some(row => row.referenceId === 'removed'), false);
});

test('the actual editor save handler sends preserved content when only the recipe name changes', async () => {
  const recipe = fixture();
  const draft = recipeContentDraft(recipe);
  const source = readFileSync('src/screens/RecipeEditScreen.tsx', 'utf8');
  const start = source.indexOf('  const handleSave =');
  const end = source.indexOf('\n  if (loading)', start);
  assert.ok(start >= 0 && end > start);
  let sent: ReturnType<typeof recipeSchema.parse> | undefined;
  let returned = false;
  type SetParams = Parameters<Parameters<typeof followSavedRecipe>[0]['dispatch']>[0];
  const dispatched: SetParams[] = [];
  const context = {
    route: { params: { initialSave: false } }, recipe, ...draft, slug: recipe.slug, name: 'Après', description: '', recipeYield: '', prepTime: '', performTime: '', totalTime: '',
    selectedTags: recipe.tags, selectedCategories: recipe.recipeCategory, serializeRecipeContent,
    nutrition: nutritionDraft(recipe.nutrition), invalidNutritionFields, nutritionPayload, mealieNutritionFields,
    saving: false, deletePending: { current: false }, setSaving: () => {}, Alert: { alert: () => assert.fail('Saving should not fail') }, t: (key: string) => key,
    // Mealie regenerates the slug from the new name and returns it.
    api: { updateRecipe: async (_slug: string, payload: Recipe) => { sent = recipeSchema.parse(payload); return { ...sent, slug: 'apres' }; } },
    followSavedRecipe,
    navigation: {
      getState: () => ({ index: 1, routes: [{ key: 'detail', name: 'RecipeDetail', params: { slug: recipe.slug, name: recipe.name } }, { key: 'edit', name: 'RecipeEdit' }] }),
      dispatch: (action: SetParams) => { dispatched.push(action); },
      goBack: () => { returned = true; },
    },
  };
  const code = ts.transpileModule(`${source.slice(start, end)}\nglobalThis.save = handleSave;`, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
  const sandbox = vm.createContext(context);
  vm.runInContext(code, sandbox);
  await vm.runInContext('save()', sandbox);
  assert.ok(sent);
  const payload = json(sent);
  assert.equal(payload.name, 'Après');
  assert.deepEqual(payload.recipeIngredient, json(recipe.recipeIngredient));
  assert.deepEqual(payload.recipeInstructions, json(recipe.recipeInstructions));
  assert.deepEqual(payload.notes, json(recipe.notes));
  assert.deepEqual(payload.futureRecipeField, { preserve: true });
  // Untouched nutrition keeps imported text and the Mealie fields the form does not show.
  assert.deepEqual(payload.nutrition, { calories: '330 kcal', proteinContent: '12', saturatedFatContent: '2 g' });
  assert.equal(returned, true);
  assert.deepEqual(dispatched, [{ type: 'SET_PARAMS', payload: { params: { slug: 'apres', name: 'Après' } }, source: 'detail' }]);
});

test('parser keeps standalone sections even when all their following ingredients are removed', () => {
  const recipe = recipeSchema.parse({ ...fixture(), recipeIngredient: [
    { note: 'Persil', referenceId: 'food' },
    { title: 'Pour servir', note: '', referenceId: 'section', futureField: true },
    { note: 'Poivre', referenceId: 'remove' },
  ] });
  const draft = recipeContentDraft(recipe);
  const parsed = applyParsedIngredients(draft.ingredients, [{ note: 'Persil' }], [0], () => 'new');
  const result = ingredientSchema.array().parse(serializeRecipeContent(parsed, [], []).recipeIngredient);
  assert.deepEqual(result.map(row => row.referenceId), ['food', 'section']);
  assert.equal(result[1].title, 'Pour servir');
  assert.equal(result[1].futureField, true);
});

test('choosing an existing parser food/unit and cancelling performs no server mutation', () => {
  const source = readFileSync('src/components/IngredientParseReviewModal.tsx', 'utf8');
  const start = source.indexOf('  const handlePickerSelect =');
  const end = source.indexOf('\n  const moveRow', start);
  assert.ok(start >= 0 && end > start);
  const code = ts.transpileModule(`${source.slice(start, end)}\nglobalThis.select = handlePickerSelect;`, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
  for (const field of ['food', 'unit']) {
    const changes: unknown[] = [];
    const context = vm.createContext({
      picker: { field }, currentIdx: 0,
      currentParsed: { ingredient: { food: { name: 'guess-food' }, unit: { name: 'guess-unit' } } },
      updateCurrentField: (...args: unknown[]) => changes.push(args), setPicker: () => {},
      api: new Proxy({}, { get: () => () => assert.fail('Selecting must not write global aliases') }),
    });
    vm.runInContext(code, context);
    const existing = { id: 'qa-existing', name: 'Different existing name', aliases: [] };
    context.existing = existing;
    vm.runInContext('select(existing, false)', context);
    assert.deepEqual(changes, [[field, existing]]);
    // Execute the actual parent cancellation callback after local selection.
    const parent = readFileSync('src/screens/RecipeEditScreen.tsx', 'utf8');
    const cancel = /onCancel=\{(\(\) => setShowParseModal\(false\))\}/.exec(parent)?.[1];
    assert.ok(cancel);
    let visible = true;
    context.setShowParseModal = (value: boolean) => { visible = value; };
    vm.runInContext(`(${cancel})()`, context);
    assert.equal(visible, false);
  }
});

test('a cancelled parser request cannot overwrite a newer review or its original row indices', async () => {
  const source = readFileSync('src/components/IngredientParseReviewModal.tsx', 'utf8');
  const start = source.indexOf('  useEffect(() => {');
  const end = source.indexOf('\n  if (!visible) return null;', start);
  assert.ok(start >= 0 && end > start);
  const requests: Array<{ resolve: (result: ParsedIngredient[]) => void }> = [];
  let cleanup: (() => void) | undefined;
  let resolved: RecipeIngredient[] = [];
  let indices: number[] = [];
  const context = vm.createContext({
    visible: true, ingredientLines: ['old'], CONFIDENCE_THRESHOLD: 0.85, Error,
    useEffect: (effect: () => (() => void) | undefined) => { cleanup = effect(); },
    setPhase: () => {}, setReviewPos: () => {}, setParsed: () => {}, setReviewQueue: () => {},
    setResolved: (value: RecipeIngredient[]) => { resolved = value; },
    setSourceIndices: (value: number[]) => { indices = value; },
    setErrorMsg: () => assert.fail('No error expected'), t: (key: string) => key,
    api: { parseIngredients: () => new Promise<ParsedIngredient[]>(resolve => { requests.push({ resolve }); }) },
  });
  const code = ts.transpileModule(source.slice(start, end), { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
  vm.runInContext(code, context);
  cleanup?.();
  context.ingredientLines = ['new-a', 'new-b'];
  vm.runInContext(code, context);
  requests[1].resolve([
    { input: 'new-a', confidence: {}, ingredient: { note: 'new-a' } },
    { input: 'new-b', confidence: {}, ingredient: { note: 'new-b' } },
  ]);
  await new Promise(resolve => setImmediate(resolve));
  requests[0].resolve([{ input: 'old', confidence: {}, ingredient: { note: 'old' } }]);
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(json(resolved.map(row => row.note)), ['new-a', 'new-b']);
  assert.deepEqual(json(indices), [0, 1]);
});


test('the actual parser review can remove a chosen unit and accept one lemon without a stale display', () => {
  const source = readFileSync('src/components/IngredientParseReviewModal.tsx', 'utf8');
  const start = source.indexOf('  const updateCurrentField =');
  const end = source.indexOf('  const handlePickerSelect =', start);
  const rowStart = source.indexOf('  const renderFieldRow =');
  const rowEnd = source.indexOf('\n  return (', rowStart);
  assert.ok(start >= 0 && end > start && rowEnd > rowStart);
  const original = ingredientSchema.parse({ referenceId: 'qa-lemon', quantity: 1,
    food: { id: 'lemon', name: 'citron' }, unit: { id: 'pinch', name: 'pincée' },
    display: '1 pincée citron', originalText: '1 citron', future: { preserve: true } });
  const other = ingredientSchema.parse({ referenceId: 'qa-other', quantity: 5, food: { id: 'other', name: 'tomates' } });
  let resolved: RecipeIngredient[] = [original, other]; let phase = 'review';
  interface Props { label?: string; onPress?: () => void; children?: string }
  const nodes: Array<{ type: string; props: Props }> = [];
  const jsx = (type: string, props: Props) => { const node = { type, props }; nodes.push(node); return node; };
  const context = vm.createContext({
    exports: {}, currentIdx: 0, reviewPos: 0, reviewQueue: [0], parsed: [{ input: '1 citron' }],
    setResolved: (update: (previous: RecipeIngredient[]) => RecipeIngredient[]) => { resolved = update(resolved); },
    setPhase: (value: string) => { phase = value; }, setReviewPos: () => {}, setPicker: () => {},
    styles: {}, colors: {}, t: (key: string) => key, ActionButton: 'ActionButton', View: 'View', Text: 'Text', AppIcon: 'AppIcon',
    require: (name: string) => { assert.equal(name, 'react/jsx-runtime'); return { jsx, jsxs: jsx }; },
  });
  const code = ts.transpileModule(`${source.slice(start, end)}\n${source.slice(rowStart, rowEnd)}
    globalThis.row = renderFieldRow; globalThis.accept = advanceReview;`, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
  }).outputText;
  vm.runInContext(code, context);
  context.original = original;
  vm.runInContext("row('Unit', 'unit', original.unit)", context);
  const remove = nodes.find(node => node.props.label === 'ingredientReview.removeUnit'); assert.ok(remove);
  remove.props.onPress!();
  assert.equal(resolved[0].unit, undefined); assert.equal(resolved[0].display, undefined);
  assert.equal(resolved[0].quantity, 1); assert.equal(resolved[0].food?.id, 'lemon');
  assert.equal(resolved[0].referenceId, 'qa-lemon'); assert.equal(resolved[1], other);
  nodes.length = 0;
  vm.runInContext("row('Unit', 'unit', undefined)", context);
  assert.ok(nodes.some(node => node.props.children === 'recipeEdit.noUnit'));
  assert.ok(!nodes.some(node => node.props.label === 'ingredientReview.removeUnit'));
  vm.runInContext('accept(true)', context); assert.equal(phase, 'reorder');
  const previous = [recipeContentDraft({ recipeIngredient: [original], recipeInstructions: [], notes: [] }).ingredients[0]];
  const result = applyParsedIngredients(previous, [resolved[0]], [0], () => 'unused');
  const payload = ingredientSchema.parse(serializeRecipeContent(result, [], []).recipeIngredient[0]);
  assert.equal(payload.unit, undefined); assert.equal(payload.quantity, 1); assert.equal(payload.food?.id, 'lemon');
  assert.equal(payload.display, undefined); assert.deepEqual(payload.future, { preserve: true });
  assert.equal(formatIngredientPreview(payload), '1 citron');
});


test('a note with no title preserves its content and an empty draft is omitted', () => {
  const result = serializeRecipeContent([], [], [
    { key: 'body-only', title: '', text: 'Conserver au frais.' },
    { key: 'blank', title: '', text: '' },
  ]);
  assert.deepEqual(result.notes, [{ title: '', text: 'Conserver au frais.' }]);
});

test('dragging a draft moves the whole row without rewriting references or discarding edits', () => {
  const rows = [
    { key: 'a', text: 'Pepper', original: { referenceId: 'ref', note: 'Pepper' } },
    { key: 'b', text: 'Salt', title: 'Seasoning' },
    { key: 'c', text: 'Lemon' },
  ];
  const moved = moveDraft(rows, 'a', 2);
  assert.deepEqual(moved, [rows[1], rows[2], rows[0]]);
  assert.equal(serializeRecipeContent(moved, [], []).recipeIngredient[2].referenceId, 'ref');
  assert.deepEqual(moveDraft(moved, 'a', 0), rows);
  assert.equal(moveDraft(rows, 'a', -1), rows);
  assert.equal(moveDraft(rows, 'deleted', 0), rows);
});
