import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path: string) => readFileSync(path, 'utf8');

test('a confirmed addition buzzes once Mealie has it, never before the write', () => {
  assert.match(read('src/lib/successHaptic.ts'), /notificationAsync\(Haptics\.NotificationFeedbackType\.Success\)\.catch/);
  assert.match(read('src/screens/ShoppingListDetailScreen.tsx'), /await addItem\(note, quantity\);\r?\n\s+successHaptic\(\);/, 'shopping article');
  const add = read('src/screens/AddRecipeScreen.tsx');
  assert.match(add, /onProgress: setImportProgress,\r?\n\s+\}\);\r?\n\s+successHaptic\(\);/, 'imported recipe');
  assert.match(add, /await api\.createRecipe\(trimmed\);\r?\n\s+successHaptic\(\);/, 'written recipe');
  const plan = read('src/hooks/usePlanningAdd.tsx');
  assert.match(plan, /addEntry\(data, preview\)\.then\(successHaptic,/, 'planned meal, after the optimistic write is confirmed');
  assert.match(plan, /setShowAdd\(false\);\r?\n\s+successHaptic\(\);\r?\n\s+if \(kept \|\| failure\)/, 'repeated meals');
  assert.match(read('src/components/RecipePlanDialog.tsx'), /recipeId: recipe\.id \}, scope\);\r?\n\s+successHaptic\(\);/, 'planned from the recipe');
  assert.match(read('src/screens/RecipeDetailScreen.tsx'), /\.run\([\s\S]{0,300}\);\r?\n\s+successHaptic\(\);\r?\n\s+closeListPicker\(\);/, 'recipe ingredients to a list');
});
