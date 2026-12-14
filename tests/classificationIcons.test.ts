import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('the editor shows each meal category\'s glyph and a tag icon on tags, as the recipe page does', () => {
  const edit = readFileSync('src/screens/RecipeEditScreen.tsx', 'utf8');
  assert.match(edit, /<ToggleChip key=\{group\.slugs\.join\(':'\)\} label=\{group\.label\} icon=\{group\.icon\}/);
  assert.match(edit, /leading=\{<AppIcon name=\{categoryMealIcon\(tag\.name\) \?\? 'tag'\}/, 'A chosen tag keeps its cross after the label');
  assert.match(edit, /label=\{categoryLabel\(tag\.name, t\)\} icon=\{categoryMealIcon\(tag\.name\) \?\? 'tag'\}/);
});

test('the filter sheet shows the same icons on categories and tags', () => {
  const filters = readFileSync('src/components/RecipeFilterModal.tsx', 'utf8');
  assert.match(filters, /icon: categoryMealIcon\(c\.name\)/);
  assert.match(filters, /label=\{option\.name\} icon=\{option\.icon\}/);
  assert.match(filters, /icon: categoryMealIcon\(tag\.name\) \?\? 'tag'/);
});

test('a button can carry a glyph before its label and another after it', () => {
  const button = readFileSync('src/components/ActionButton.tsx', 'utf8');
  assert.match(button, /const before = spinner \?\? leading \?\? \(iconAfter \? null : iconGlyph\)/);
});

test('the editor uses numbered badges and draggable steps', () => {
  const edit = readFileSync('src/screens/RecipeEditScreen.tsx', 'utf8');
  const style = edit.slice(edit.indexOf('  stepNumber: {'), edit.indexOf('\n', edit.indexOf('  stepNumber: {')));
  assert.match(edit, /<OrderedFields onMove=\{moveStep\}/);
  assert.match(style, /backgroundColor.*|borderRadius/);
});
