import test from 'node:test';
import assert from 'node:assert/strict';
import { joinStepMedia, resolveStepImage, splitStepMedia, stepImageTag } from '../src/lib/stepMedia';
import { stepIngredientIndexes } from '../src/lib/stepIngredients';

test('a step photo is written like Mealie web writes it: an asset image in the step text', () => {
  assert.equal(stepImageTag('r1', 'step-2.jpg'), '<img src="/api/media/recipes/r1/assets/step-2.jpg" height="100%" width="100%"/>');
  assert.equal(stepImageTag('r1', 'plat été.jpg'), '<img src="/api/media/recipes/r1/assets/plat%20%C3%A9t%C3%A9.jpg" height="100%" width="100%"/>');
});

test('images leave the step text and keep their exact markup', () => {
  const text = 'Faire revenir.\n\n<img src="/api/media/recipes/r1/assets/a.jpg" height="100%" width="100%"/>\n![plat](https://cdn.example/b.png)';
  const media = splitStepMedia(text);
  assert.equal(media.text, 'Faire revenir.');
  assert.deepEqual(media.images.map(image => image.src), ['/api/media/recipes/r1/assets/a.jpg', 'https://cdn.example/b.png']);
  assert.equal(media.images[0].raw, '<img src="/api/media/recipes/r1/assets/a.jpg" height="100%" width="100%"/>');
  assert.deepEqual(splitStepMedia('Sans photo.'), { text: 'Sans photo.', images: [] });
});

test('joining puts the photos back after the text, and an untouched step round-trips', () => {
  const raw = '<img src="/api/media/recipes/r1/assets/a.jpg"/>';
  assert.equal(joinStepMedia('Cuire.', [raw]), `Cuire.\n\n${raw}`);
  assert.equal(joinStepMedia('Cuire.', []), 'Cuire.');
  assert.equal(joinStepMedia('', [raw]), raw);
  const media = splitStepMedia(`Cuire.\n\n${raw}`);
  assert.equal(joinStepMedia(media.text, media.images.map(image => image.raw)), `Cuire.\n\n${raw}`);
});

test('the server token only goes to the server: other hosts load without it, other schemes never', () => {
  assert.deepEqual(resolveStepImage('https://mealie.example/base', '/api/media/recipes/r1/assets/a.jpg'),
    { url: 'https://mealie.example/base/api/media/recipes/r1/assets/a.jpg', authenticated: true });
  assert.deepEqual(resolveStepImage('https://mealie.example', 'https://mealie.example/api/media/x.jpg'),
    { url: 'https://mealie.example/api/media/x.jpg', authenticated: true });
  assert.deepEqual(resolveStepImage('https://mealie.example', 'https://cdn.example/b.png'), { url: 'https://cdn.example/b.png', authenticated: false });
  assert.equal(resolveStepImage('https://mealie.example', 'javascript:alert(1)'), null);
  assert.equal(resolveStepImage('https://mealie.example', 'file:///etc/passwd'), null);
});

const lines = [
  { text: '1 aubergine', food: 'aubergine', referenceId: 'a' },
  { text: '1 poivron rouge', food: 'poivron rouge', referenceId: 'b' },
  { text: '1 oignon', food: 'Oignon', referenceId: 'c' },
  { text: '200 g de quinoa', food: 'quinoa', referenceId: 'd' },
];

test("a step's ingredients come from Mealie's links first", () => {
  assert.deepEqual(stepIngredientIndexes({ text: 'Tout mélanger.', ingredientReferences: [{ referenceId: 'd' }, { referenceId: 'a' }] }, lines), [0, 3]);
});

test('without links, a food named in the step is matched as a whole word, accents and case ignored', () => {
  assert.deepEqual(stepIngredientIndexes({ text: 'Faire revenir OIGNON, aubergine et poivron rouge.' }, lines), [0, 1, 2]);
  assert.deepEqual(stepIngredientIndexes({ text: 'Ajouter les oignons émincés.' }, lines), [2]);
  assert.deepEqual(stepIngredientIndexes({ text: 'Cuire le quinoa.' }, lines), [3]);
  // "poivron" alone does not name "poivron rouge"; nothing is guessed from a fragment.
  assert.deepEqual(stepIngredientIndexes({ text: 'Couper le poivron.' }, lines), []);
  assert.deepEqual(stepIngredientIndexes({ text: 'Servir.' }, lines), []);
});

test('editing keeps an untouched step byte for byte, and a new photo is written after the text', async () => {
  const { recipeContentDraft, serializeRecipeContent } = await import('../src/lib/recipeEditDraft');
  const inline = 'Mélanger <img src="/api/media/recipes/r1/assets/a.jpg"/> puis cuire.';
  const draft = recipeContentDraft({ recipeIngredient: [], notes: [], recipeInstructions: [
    { id: 's1', text: inline, ingredientReferences: [{ referenceId: 'x' }] },
    { id: 's2', text: 'Servir.' },
  ] });
  assert.equal(draft.steps[0].text, 'Mélanger  puis cuire.');
  assert.equal(draft.steps[0].images?.length, 1);
  const untouched = serializeRecipeContent([], draft.steps, []);
  assert.equal(untouched.recipeInstructions[0].text, inline);
  assert.deepEqual(untouched.recipeInstructions[0].ingredientReferences, [{ referenceId: 'x' }]);

  const tag = stepImageTag('r1', 'step-b.jpg');
  const withPhoto = draft.steps.map(step => step.key === draft.steps[1].key ? { ...step, images: [...(step.images ?? []), { raw: tag, src: '' }] } : step);
  assert.equal(serializeRecipeContent([], withPhoto, []).recipeInstructions[1].text, `Servir.\n\n${tag}`);
  const removed = draft.steps.map(step => step.key === draft.steps[0].key ? { ...step, images: [] } : step);
  assert.equal(serializeRecipeContent([], removed, []).recipeInstructions[0].text, 'Mélanger  puis cuire.');
  // A step left with only its photo is kept.
  const photoOnly = [{ key: 'n', title: '', text: '', images: [{ raw: tag, src: '' }] }];
  assert.equal(serializeRecipeContent([], photoOnly, []).recipeInstructions[0].text, tag);
});

test('without a server, a web photo still shows and a server-relative one does not', () => {
  assert.deepEqual(resolveStepImage('', 'https://cdn.example/b.png'), { url: 'https://cdn.example/b.png', authenticated: false });
  assert.equal(resolveStepImage('', '/api/media/recipes/r1/assets/a.jpg'), null);
});
