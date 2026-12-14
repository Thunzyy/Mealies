import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import type { Cookbook } from '../src/types';

interface CookbookSaveContext {
  rulesChanged: boolean; compiled: { query: string; error?: string };
  editing: Cookbook; name: string; description: string; isPublic: boolean; saveInFlight: { current: boolean };
  setSaving: () => void; onClose: () => void; t: (key: string) => string;
  onSave: (data: Cookbook) => Promise<void>;
  Alert: { alert: () => never }; run?: () => Promise<void>;
}

test('renaming a filtered cookbook preserves its server filter, slug and metadata', async () => {
  const source = readFileSync('src/components/CookbookEditorDialog.tsx', 'utf8');
  const start = source.indexOf('  const handleSave =');
  const end = source.indexOf('\n  return (', start);
  assert.ok(start >= 0 && end > start);
  const editing: Cookbook = {
    id: 'synthetic-book', groupId: 'group', householdId: 'household', slug: 'original-book', name: 'Original',
    description: 'Description', position: 5, public: false, queryFilterString: 'recipeCategory.name = "Dessert"',
  };
  let written: Cookbook | undefined;
  let writeCount = 0;
  const context: CookbookSaveContext = {
    rulesChanged: false, compiled: { query: '' },
    editing, name: 'Renamed', description: 'New description', isPublic: false, saveInFlight: { current: false },
    setSaving: () => {}, onClose: () => {}, t: (key: string) => key,
    onSave: async data => { assert.equal(data.id, editing.id); written = data; writeCount++; },
    Alert: { alert: () => { assert.fail('A successful rename must not report an error'); } },
  };
  vm.runInNewContext(ts.transpileModule(source.slice(start, end) + '\nglobalThis.run = handleSave;', {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  }).outputText, context);
  assert.ok(context.run);
  await Promise.all([context.run(), context.run()]);
  assert.ok(written);
  assert.equal(writeCount, 1, 'Repeated taps before rendering must not send a second write');
  assert.equal(context.saveInFlight.current, false);
  assert.equal(written.name, 'Renamed');
  assert.equal(written.description, 'New description');
  assert.equal(written.queryFilterString, editing.queryFilterString);
  assert.equal(written.slug, editing.slug);
  assert.equal(written.position, 5);
});

test('book actions share the recipe lift and only appear for editable books', () => {
  const list = readFileSync('src/screens/CookbooksScreen.tsx', 'utf8');
  const card = list.slice(list.indexOf('function BookCard'), list.indexOf('function Library('));
  assert.doesNotMatch(card, /<ActionButton/);
  assert.match(card, /onLongPress=\{onManage \? manage : undefined\}/);
  assert.match(card, /mediumImpact\(\);\s+onManage\(/);
  assert.match(list, /onManage=\{!ordering && item.householdId === householdId/);
  assert.match(list, /<LibraryMenu .*preview=\{menu\?\.preview\}/);
  const detail = readFileSync('src/screens/CookbookDetailScreen.tsx', 'utf8');
  assert.match(detail, /<RecipeCard\s+recipe=\{item\}\s+variant="compact"/);
  const tools = detail.slice(detail.indexOf('<View style={styles.tools}'), detail.indexOf('<View style={styles.bookHeader}'));
  assert.match(tools, /canEdit && <ActionButton compact .*icon="pencil"[\s\S]*icon="shuffle"/);
});

test('book search uses the Recipes filter sheet and keeps the count with the book title', () => {
  const detail = readFileSync('src/screens/CookbookDetailScreen.tsx', 'utf8');
  assert.match(detail, /<FiltersButton count=\{activeFilterCount\} onPress=\{openFilter\}/);
  assert.match(detail, /<RecipeFilterModal[\s\S]*sort=\{sort\}[\s\S]*favoritesOnly=\{favoritesOnly\}/);
  assert.match(detail, /<CookbookIdentity[^>]*count=\{loading && !recipes.length \? undefined : total\}/);
  assert.doesNotMatch(detail, /RecipeSortBar|icon="list"/);
});
