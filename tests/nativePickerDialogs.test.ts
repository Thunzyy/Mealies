import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';

// On iOS a HeroUI dialog is drawn in a FullWindowOverlay, above every native modal. The photo
// source sheet, the photo library, the camera and the file picker opened from such a page would
// slide in behind it, so a page that adds a photo must render below native modals.

function openingTags(code: string, name: string): string[] {
  const tags: string[] = [];
  for (let start = code.indexOf('<' + name); start >= 0; start = code.indexOf('<' + name, start + 1)) {
    const after = code[start + name.length + 1];
    if (after !== ' ' && after !== '\n' && after !== '>') continue;
    let depth = 0;
    let end = start;
    for (; end < code.length; end++) {
      const char = code[end];
      if (char === '{') depth++;
      else if (char === '}') depth--;
      else if (char === '>' && depth === 0) break;
    }
    tags.push(code.slice(start, end + 1));
  }
  return tags;
}

const source = (file: string) => readFileSync(file, 'utf8');

test('FormDialog renders below native modals when its page opens native pickers', () => {
  const dialog = source('src/components/FormDialog.tsx');
  assert.match(dialog, /nativePickers\?: boolean/);
  const portal = openingTags(dialog, 'Dialog.Portal');
  assert.equal(portal.length, 1);
  assert.match(portal[0], /disableFullWindowOverlay=\{nativePickers\}/);
});

test('every page that adds a photo lets the photo menu and pickers show above it', () => {
  const pages: Array<[file: string, marker: RegExp]> = [
    ['src/components/ProfileDialog.tsx', /title=\{t\('profile\.' \+ panel\)\}/],
    ['src/components/MemberProfileDialog.tsx', /memberProfile\.editTitle/],
    ['src/components/settings/DataCatalog.tsx', /title=\{title\}/],
    ['src/components/settings/SettingsUtensils.tsx', /title=\{t\('nativeAdmin\.addTool'\)\}/],
  ];
  for (const [file, marker] of pages) {
    const tags = openingTags(source(file), 'FormDialog').filter(tag => marker.test(tag));
    assert.equal(tags.length, 1, file);
    assert.match(tags[0], /\bnativePickers\b/, file);
  }
});

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap(name => {
    const path = join(dir, name).replaceAll('\\', '/');
    if (statSync(path).isDirectory()) return sources(path);
    return /\.tsx?$/.test(name) ? [path] : [];
  });
}

test('the photo source menu is only opened from those pages or from a stack screen', () => {
  const files = sources('src');
  const callers = files.filter(file => /\busePhoto(?:Picker|Sources)\(/.test(source(file)) && !file.endsWith('usePhotoPicker.ts'));
  // useRecipeMedia (through usePhotoSources, which adds Generate image) serves Edit recipe, a stack screen: native modals already show above it.
  assert.deepEqual(callers.sort(), ['src/components/MemberProfileDialog.tsx', 'src/components/ProfileDialog.tsx',
    'src/components/settings/ToolPhotoField.tsx', 'src/hooks/useRecipeMedia.ts']);
  // ToolPhotoField lives in DataEditor, rendered only by the two pages checked above.
  assert.deepEqual(files.filter(file => /<ToolPhotoField\b/.test(source(file))), ['src/components/settings/DataEditor.tsx']);
  assert.deepEqual(files.filter(file => /<DataEditor\b/.test(source(file))).sort(),
    ['src/components/settings/DataCatalog.tsx', 'src/components/settings/SettingsUtensils.tsx']);
});

test('a dialog page holding a dropdown draws in the app view tree, so the menu opens above it on iOS', () => {
  // DropdownMenu is a native window: above a HeroUI full-window overlay page it would open behind it,
  // as the Image generation provider menu did.
  const menus = /<(?:HouseholdChoice|DropdownMenu|MealHoursEditor|CookbookRuleEditor)\b/;
  const pages = sources('src').filter(file => /<FormDialog\b/.test(source(file)) && menus.test(source(file)));
  assert.ok(pages.includes('src/components/settings/ImageGenerationSettings.tsx'));
  for (const file of pages) {
    const dialogs = source(file).match(/<FormDialog\b[^>]*/g) ?? [];
    assert.ok(dialogs.length > 0 && dialogs.every(tag => /\bnativePickers\b/.test(tag)), file);
  }
});
