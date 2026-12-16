import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ingredientNames, shouldAutoDraw } from '../src/lib/imageGeneration/autoDraw';
import { routesAfterCreate } from '../src/lib/newRecipeRoutes';

const read = (path: string) => readFileSync(path, 'utf8');
const ready = { justCreated: true, auto: true, ready: true, hasImage: false };

test('a new recipe gets its photo drawn only when created here, switched on, set up and still without a photo', () => {
  assert.equal(shouldAutoDraw(ready), true);
  assert.equal(shouldAutoDraw({ ...ready, justCreated: false }), false, 'Editing an existing recipe never draws on its own');
  assert.equal(shouldAutoDraw({ ...ready, auto: false }), false, 'The Settings switch turns it off');
  assert.equal(shouldAutoDraw({ ...ready, ready: false }), false, 'No provider, key or model: nothing is drawn');
  assert.equal(shouldAutoDraw({ ...ready, hasImage: true }), false, 'An imported photo is kept');
});

test('the dish prompt names foods from parsed rows and falls back to the written line', () => {
  assert.deepEqual(ingredientNames([
    { text: '200 g flour', parsed: { food: { name: 'Flour' } } },
    { text: '2 eggs', parsed: { food: null } },
    { text: '  ' },
    { text: 'salt', parsed: { food: { name: ' ' } } },
  ]), ['Flour', '2 eggs', 'salt']);
});

test('both ways of creating a recipe ask the editor to draw a missing photo', () => {
  const add = read('src/screens/AddRecipeScreen.tsx');
  assert.match(add, /autoParse: parseAfterImport, generatePhoto: true/);
  assert.match(add, /openEditor\(\{ slug, name: trimmed, generatePhoto: true \}\)/);
  const routes = routesAfterCreate([{ key: 'add' }], 'add', { slug: 's', name: 'Soup', generatePhoto: true });
  assert.deepEqual(routes.at(-1), { name: 'RecipeEdit', params: { slug: 's', name: 'Soup', generatePhoto: true, initialSave: true } });
});

test('the editor offers Generate image only when set up and writes to Mealie only on Use', () => {
  const editor = read('src/screens/RecipeEditScreen.tsx');
  assert.match(editor, /handlePickImage\(generation\.ready \? drawDish : undefined\)/);
  assert.match(editor, /generation\.ready \? \(\) => drawStep\(step\) : undefined/);
  assert.match(editor, /route\.params\.generatePhoto === true/);
  assert.match(editor, /const uri = photos\.take\('dish'\);\s*if \(uri && await uploadImage\(uri\)\) photos\.finish\('dish'\);/);
  assert.match(editor, /uploadStepPhoto\(stepKey, uri, fileName => addStepImage\(stepKey, fileName\)\)\) photos\.finish\(stepKey\)/);
  assert.doesNotMatch(editor, /from 'react-native'[^;]*\bAlert\b/, 'App-owned notices use AppAlert');
  const media = read('src/hooks/useRecipeMedia.ts');
  assert.match(media, /askSource\(Boolean\(onGenerate\)\)/);
  assert.match(read('src/hooks/usePhotoPicker.ts'), /icon: 'wand' as const/);
  assert.match(read('src/screens/SettingsScreen.tsx'), /<ImageGenerationSettings onClose=/);
});

test('every image generation text exists in the five app languages', () => {
  const failures = ['key', 'quota', 'model', 'refused', 'server', 'timeout', 'network', 'invalid', 'cancelled', 'setup'];
  const settings = ['title', 'provider', 'off', 'generic', 'endpoint', 'key', 'keyOptional', 'keySaved', 'status', 'active', 'rejected', 'saved', 'replaceKey',
    'removeKeyTitle', 'removeKeyMessage', 'model', 'deployment', 'chooseModel', 'noModels', 'auto'];
  const preview = ['drawing', 'use', 'regenerate', 'discard', 'dishLabel', 'stepEmptyTitle', 'stepEmpty'];
  for (const language of ['en', 'fr', 'de', 'es', 'pt']) {
    const locale = JSON.parse(read(`src/i18n/locales/${language}.json`));
    assert.ok(locale.photoSource.generate, `${language} photoSource.generate`);
    assert.ok(locale.common.save, `${language} common.save`);
    for (const key of settings) assert.ok(locale.settings.imageGeneration[key], `${language} settings.imageGeneration.${key}`);
    for (const key of preview) assert.ok(locale.imageGeneration[key], `${language} imageGeneration.${key}`);
    for (const key of failures) assert.ok(locale.imageGeneration.errors[key], `${language} imageGeneration.errors.${key}`);
  }
});

test('image settings discover models automatically and only offer returned choices before saving', () => {
  const page = read('src/components/settings/ImageGenerationSettings.tsx');
  assert.match(page, /if \(!canList \|\| !provider\) return/);
  assert.match(page, /clearTimeout\(timer\); controller\.abort\(\)/);
  assert.match(page, /if \(!signal\.aborted\) setModels/);
  assert.match(page, /<HouseholdChoice label=\{t\('settings.imageGeneration.model'\)\}/);
  assert.match(page, /choices\.includes\(draft.model\)/);
  assert.doesNotMatch(page, /showModels|slice\(0, 40\)/);
});
