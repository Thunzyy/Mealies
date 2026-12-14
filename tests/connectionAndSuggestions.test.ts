import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

test('a 5xx HTML page means the Mealie server is down, not that Cloudflare Access must be renewed', () => {
  const bridge = readFileSync('src/lib/browserTransportCore.ts', 'utf8');
  assert.match(bridge, /if \(response\.status >= 500\) \{ post\(\{type: 'server-unavailable'\}\);/);
  assert.match(bridge, /else if \(html && probe\.status >= 500\) post\(\{type: 'server-unavailable'\}\);/);
  assert.match(readFileSync('src/lib/mealieSchemas.ts', 'utf8'), /z\.literal\('server-unavailable'\)/);
  const provider = readFileSync('src/components/CloudflareSessionProvider.tsx', 'utf8');
  // A server outage shows its own message and never opens the browser window.
  assert.match(provider, /else if \(data\.type === 'server-unavailable'\) setNotice\('cloudflare\.serverNotice'\);/);
  // « Full Mealie » is only the page the user opened; a sign-in or renewal keeps the sign-in title.
  assert.match(provider, /!login\.current && openedByUser\.current\) \{\s*setBrowsing\(true\);/);
  assert.match(provider, /openedByUser\.current = true;\s*setBrowsing\(true\);/);
  for (const lang of ['fr', 'en', 'de', 'es', 'pt']) {
    const section = JSON.parse(readFileSync(`src/i18n/locales/${lang}.json`, 'utf8')).cloudflare;
    assert.ok(section.serverNotice && !/cloudflare/i.test(section.serverNotice), lang);
  }
});

test('« What can I make » is a sheet built as the Filters one: chip sections, Find in its header, results as a second step', () => {
  const sheet = readFileSync('src/components/RecipeSuggestionsSheet.tsx', 'utf8');
  assert.match(sheet, /<AppSheet visible=\{visible\} expand busy=\{searching\}/);
  assert.match(sheet, /<CatalogSearchSection label=\{t\('suggestions\.ingredientsLabel'\)\} kind="food" /);
  assert.match(sheet, /<CatalogSearchSection label=\{t\('suggestions\.toolsLabel'\)\} kind="tool" /);
  assert.match(sheet, /onBack=\{showingResults \? backToChoices : undefined\}/, 'Back returns to the choices');
  assert.match(sheet, /confirm=\{showingResults \? undefined : \{/, 'Find is the header confirm, as Apply');
  assert.match(sheet, /icon: 'reset'/, 'Clear all is the secondary item, as in Filters');
  assert.doesNotMatch(sheet, /CatalogPhotoPicker|collapsible|footer: \{/);
  const recipes = readFileSync('src/screens/RecipesScreen.tsx', 'utf8');
  assert.match(recipes, /onPress=\{\(\) => setShowSuggestions\(true\)\}/);
  assert.doesNotMatch(readFileSync('src/navigation/RootNavigator.tsx', 'utf8'), /RecipeSuggestions/);
});

test('Utensils and foods are searched as in the shopping add sheet: photo rows, highlighted names, ticks, chosen rows first, utensils folded', () => {
  const section = readFileSync('src/components/CatalogSearchSection.tsx', 'utf8');
  assert.match(section, /<SearchField /);
  assert.match(section, /label=\{<HighlightedText text=\{option\.name\} search=\{checked \? '' : search\} \/>\}/);
  assert.match(section, /<CataloguePhoto kind=\{kind\}/);
  assert.match(section, /accessibilityRole="checkbox"/);
  assert.match(section, /<Tick selected=\{checked\} \/>/);
  assert.match(section, /<Card>\{chosen\.map\(\(option, index\) => row\(option, index, true\)\)\}<\/Card>/, 'the chosen ones are photo rows too, ticked');
  assert.match(section, /\.filter\(option => !selected\.includes\(option\.value\)\)/, 'a chosen one is not listed twice');
  assert.doesNotMatch(section, /ToggleChip/);
  assert.match(section, /const \[open, setOpen\] = useState\(!folded \|\| selected\.length > 0\);/, 'folded unless something is chosen');
  assert.match(section, /accessibilityState=\{\{ expanded: open \}\}/);
  const filters = readFileSync('src/components/RecipeFilterModal.tsx', 'utf8');
  assert.match(filters, /<CatalogSearchSection label=\{t\('filterModal\.tools'\)\} kind="tool" folded /, 'utensils start folded');
  assert.match(readFileSync('src/components/RecipeSuggestionsSheet.tsx', 'utf8'), /<CatalogSearchSection label=\{t\('suggestions\.toolsLabel'\)\} kind="tool" folded /);
  assert.match(filters, /<CatalogSearchSection label=\{t\('filterModal\.foods'\)\} kind="food"/);
  assert.match(filters, /photoId: tool\.id/, 'a tool filter keeps its slug and shows the photo saved for its ID');
});
