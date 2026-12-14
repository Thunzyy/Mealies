import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import { ingredientSchema } from '../src/lib/mealieSchemas';
import { ingredientDraft, serializeRecipeContent, type IngredientDraft } from '../src/lib/recipeEditDraft';
import { ingredientFields, editIngredientFields, parseIngredientQuantity, changeIngredientUnit, serializeIngredientFields } from '../src/lib/ingredientEditing';

interface ElementProps { value?: ReturnType<typeof ingredientFields>; label?: string; onChange?: (patch: Partial<ReturnType<typeof ingredientFields>>) => void }
interface Element { type: string; props: ElementProps }
const json = <T>(value: T): T => JSON.parse(JSON.stringify(value));

test('actual editor rows expose separate ingredient fields, isolate edits and restore the original payload', () => {
  const source = readFileSync('src/screens/RecipeEditScreen.tsx', 'utf8');
  const ast = ts.createSourceFile('RecipeEditScreen.tsx', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  let expression: string | undefined;
  const visit = (node: ts.Node) => {
    if (ts.isJsxExpression(node) && node.expression?.getText(ast).startsWith('ingredients.map((ing, idx)')) expression = node.expression.getText(ast);
    ts.forEachChild(node, visit);
  };
  visit(ast); assert.ok(expression);
  const structured = ingredientSchema.parse({ referenceId: 'synthetic-chicken', quantity: 260,
    food: { id: 'chicken', name: 'blanc de poulet' }, unit: { id: 'grams', name: 'g' }, futureField: 'preserved' });
  const first = ingredientDraft(structured, 'first');
  const second = ingredientDraft(ingredientSchema.parse({ note: 'Poivre', referenceId: 'synthetic-pepper' }), 'second');
  let ingredients = [first, second];
  let nodes: Element[] = [];
  const jsx = (type: string, props: ElementProps) => { const node = { type, props }; nodes.push(node); return node; };
  const context = {
    ingredients, ingredientFields, editIngredientFields, exports: {}, styles: {}, theme: 'light', colors: {}, t: (key: string) => key,
    IngredientFields: 'IngredientFields', IngredientEditorRow: 'IngredientEditorRow', Text: 'Text', TextInput: 'TextInput', View: 'View', TouchableOpacity: 'TouchableOpacity', AppIcon: 'AppIcon', ActionButton: 'ActionButton',
    setIngredients: (update: (previous: IngredientDraft[]) => IngredientDraft[]) => { ingredients = update(ingredients); context.ingredients = ingredients; },
    require: (name: string) => { assert.equal(name, 'react/jsx-runtime'); return { jsx, jsxs: jsx }; },
  };
  const program = ts.transpileModule(expression, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  }).outputText;
  const render = () => {
    nodes = []; vm.runInNewContext(`(() => { ${program} })()`, context);
    return nodes.filter(node => node.type === 'IngredientFields');
  };
  const inputs = render();
  assert.equal(inputs.length, 2);
  assert.equal(inputs[0].props.value?.quantity, '260');
  assert.equal(inputs[0].props.value?.unit, 'g');
  assert.equal(inputs[0].props.value?.name, 'blanc de poulet');
  assert.ok(!nodes.some(node => node.props.label === 'recipeEdit.editAsText'));
  assert.deepEqual(json(serializeRecipeContent(ingredients, [], []).recipeIngredient[0]), json(structured));
  inputs[0].props.onChange!({ quantity: '300' });
  assert.equal(ingredients[1], second);
  assert.equal(ingredients[0].fields?.quantity, '300');
  const changed = serializeRecipeContent(ingredients, [], []).recipeIngredient[0];
  assert.equal(changed.food?.id, 'chicken'); assert.equal(changed.referenceId, 'synthetic-chicken');
  assert.equal(changed.unit?.id, 'grams'); assert.equal(changed.quantity, 300);
  render()[0].props.onChange!({ quantity: '260' });
  assert.deepEqual(json(serializeRecipeContent(ingredients, [], []).recipeIngredient[0]), json(structured));
  assert.equal(ingredients[1], second);
});


test('decimal commas, fractions and unicode amounts are accepted; malformed values are never truncated', () => {
  for (const [text, expected] of [['1,5', 1.5], ['0.125', 0.125], ['1/2', 0.5], ['1 1/2', 1.5], ['½', 0.5], ['1½', 1.5], ['', 0], ['0', 0]] as const) {
    assert.equal(parseIngredientQuantity(text), expected, text);
  }
  for (const text of ['-1', '1/0', '1,2,3', '1.', '2-3', 'NaN', 'Infinity', '2g', '1e3']) assert.equal(parseIngredientQuantity(text), null, text);
});

test('freeform prefixes split conservatively and an unchanged save is lossless', () => {
  for (const [text, quantity, unit, name] of [
    ['250 ml lait', '250', 'mL', 'lait'], ['1,5 kg pommes', '1,5', 'kg', 'pommes'],
    ['260g blanc de poulet', '260', 'g', 'blanc de poulet'], ['1/2 L eau', '1/2', 'L', 'eau'],
    ['2 œufs', '2', '', 'œufs'], ['Sel au goût', '', '', 'Sel au goût'], ['2-3 œufs', '', '', '2-3 œufs'], ['1 à 2 œufs', '', '', '1 à 2 œufs'],
    ['1 ½ L eau', '1 ½', 'L', 'eau'],
    ['1 boîte de tomates', '1', '', 'boîte de tomates'],
  ]) {
    const original = ingredientSchema.parse({ note: text, display: text, referenceId: 'free', future: true });
    const draft = ingredientDraft(original, 'free');
    assert.deepEqual({ ...ingredientFields(draft) }, { quantity, unit, name, note: '' });
    const touched = editIngredientFields(draft, { name });
    assert.deepEqual(json(serializeRecipeContent([touched], [], []).recipeIngredient[0]), json(original));
  }
});

test('metric changes preserve mass/volume including round trips; cross-dimension changes do not convert', () => {
  const base = { quantity: '250', unit: 'g', name: 'farine', note: '' };
  assert.equal(changeIngredientUnit(base, 'kg').quantity, '0.25');
  assert.equal(changeIngredientUnit({ ...base, quantity: '0,25', unit: 'kg' }, 'g').quantity, '250');
  assert.equal(changeIngredientUnit({ ...base, quantity: '1/2', unit: 'L' }, 'mL').quantity, '500');
  assert.equal(changeIngredientUnit({ ...base, quantity: '12,5', unit: 'cL' }, 'mL').quantity, '125');
  assert.equal(changeIngredientUnit(base, 'mL').quantity, '250');
  assert.equal(changeIngredientUnit({ ...base, quantity: '' }, 'kg').quantity, '');
  assert.equal(changeIngredientUnit({ ...base, quantity: '1,' }, 'kg').quantity, '1,');
});

test('known unit selection retains actual server identities and precision without modifying the catalogue', () => {
  const original = ingredientSchema.parse({ referenceId: 'r', quantity: 250, unit: { id: 'g-id', name: 'grammes', abbreviation: 'g' }, food: { id: 'food-id', name: 'farine', extras: { keep: true } }, note: 'tamisée', future: 42 });
  const kg = { id: 'kg-id', name: 'kilogrammes', abbreviation: 'kg' };
  const row = ingredientDraft(original, 'row');
  const changed = editIngredientFields(row, changeIngredientUnit(ingredientFields(row), 'kg', kg));
  const payload = ingredientSchema.parse(serializeRecipeContent([changed], [], []).recipeIngredient[0]);
  assert.equal(payload.quantity, 0.25); assert.equal(payload.unit?.id, 'kg-id'); assert.deepEqual(payload.food, original.food);
  assert.equal(payload.note, 'tamisée'); assert.equal(payload.referenceId, 'r'); assert.equal(payload.future, 42);
  assert.equal(payload.originalText, undefined); assert.equal(payload.display, undefined);
  const reopened = ingredientFields(ingredientDraft(payload, 'reopened'));
  assert.equal(reopened.quantity, '0.25'); assert.equal(reopened.name, 'farine'); assert.equal(reopened.unit, 'kg');
  const reverted = editIngredientFields(changed, changeIngredientUnit(ingredientFields(changed), 'g', original.unit));
  assert.deepEqual(json(serializeRecipeContent([reverted], [], []).recipeIngredient[0]), json(original));
});

test('unknown unit choices persist losslessly as text; renaming never rewrites an existing global food', () => {
  const original = ingredientSchema.parse({ referenceId: 'r', quantity: 250, unit: { id: 'g-id', name: 'g' }, food: { id: 'food-id', name: 'farine' }, note: 'tamisée', future: 42 });
  const row = ingredientDraft(original, 'r');
  const unknown = serializeIngredientFields({ ...ingredientFields(row), quantity: '0,25', unit: 'kg', unitRecord: undefined }, original);
  assert.equal(unknown.note, '0,25 kg farine (tamisée)'); assert.equal(unknown.unit, undefined); assert.equal(unknown.food, undefined);
  assert.equal(unknown.quantity, 0); assert.equal(unknown.referenceId, 'r'); assert.equal(ingredientSchema.parse(unknown).future, 42);
  assert.equal(ingredientFields(ingredientDraft(unknown, 'r')).unit, 'kg');
  const renamed = serializeIngredientFields({ ...ingredientFields(row), name: 'sucre' }, original);
  assert.equal(renamed.food, undefined); assert.equal(renamed.note, 'sucre tamisée'); assert.equal(renamed.quantity, 250);
  assert.equal(original.food?.name, 'farine');
});

test('invalid quantities block the real save handler before any API write', async () => {
  const source = readFileSync('src/screens/RecipeEditScreen.tsx', 'utf8');
  const start = source.indexOf('  const handleSave ='); const end = source.indexOf('\n  if (loading)', start);
  let notices = 0;
  const ctx = vm.createContext({ recipe: {}, name: 'Synthetic', ingredients: [{ fields: { quantity: '1,' } }], parseIngredientQuantity,
    Alert: { alert: () => { notices++; } }, t: (key: string) => key,
    saving: false, deletePending: { current: false }, setSaving: () => assert.fail('Invalid amount must not enter saving'),
    api: { updateRecipe: () => assert.fail('Invalid amount must not be sent') },
  });
  const code = ts.transpileModule(`${source.slice(start, end)}\nglobalThis.save = handleSave;`, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
  vm.runInContext(code, ctx); await vm.runInContext('save()', ctx); assert.equal(notices, 1);
  assert.throws(() => serializeIngredientFields({ quantity: '1,', unit: 'g', name: 'farine', note: '' }), /Invalid ingredient quantity/);
});

test('numeric ingredients whose name is stored in a recipe-local note display naturally', async () => {
  const { formatIngredientPreview } = await import('../src/lib/ingredientFormatting');
  assert.equal(formatIngredientPreview({ quantity: 2, note: 'œufs' }), '2 œufs');
  assert.equal(formatIngredientPreview({ quantity: 250, unit: { name: 'g' }, note: 'sucre' }), '250 g sucre');
});

test('custom units with an empty abbreviation remain visible and keep their server identity', () => {
  const original = ingredientSchema.parse({ quantity: 2, unit: { id: 'pinch', name: 'pincée', abbreviation: '' }, food: { id: 'salt', name: 'sel' } });
  const row = ingredientDraft(original, 'salt');
  assert.equal(ingredientFields(row).unit, 'pincée');
  const changed = editIngredientFields(row, { quantity: '3' });
  assert.equal(serializeRecipeContent([changed], [], []).recipeIngredient[0].unit?.id, 'pinch');
});

test('ingredient field and unit picker labels resolve in French and English', () => {
  const source = ['IngredientFields', 'IngredientQuantitySelect'].map(name => readFileSync(`src/components/${name}.tsx`, 'utf8')).join('\n');
  const keys = [...source.matchAll(/\bt\('([^']+)'/g)].map(match => match[1]);
  for (const locale of ['fr', 'en']) {
    const messages = JSON.parse(readFileSync(`src/i18n/locales/${locale}.json`, 'utf8'));
    for (const key of keys) {
      const [section, name] = key.split('.');
      assert.ok(messages[section]?.[name], `${locale}: ${key}`);
    }
  }
});
