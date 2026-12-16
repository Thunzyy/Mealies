import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createSheetPortal } from '../src/lib/sheetPortal';
import { sheetRoom } from '../src/lib/sheetRoom';

test('a sheet dragged away tells its owner once; one the owner closed calls nobody back', () => {
  const portal = createSheetPortal<string>();
  let closed = 0;
  portal.set('a', { content: 'filters', onDismiss: () => { closed += 1; } });
  assert.equal(portal.get('a')?.content, 'filters');
  portal.dismissed('a');
  portal.dismissed('a');
  assert.equal(closed, 1);
  assert.equal(portal.get('a'), undefined);

  portal.set('b', { content: 'add', onDismiss: () => { closed += 1; } });
  portal.release('b');
  portal.dismissed('b');
  assert.equal(closed, 1, 'Apply closes the sheet itself: no second close');
});

test('the open sheet follows its owner\'s latest content', () => {
  const portal = createSheetPortal<string>();
  let seen = 0;
  const stop = portal.subscribe(() => { seen += 1; });
  portal.set('a', { content: 'one', onDismiss: () => undefined });
  portal.set('a', { content: 'two', onDismiss: () => undefined });
  assert.equal(portal.get('a')?.content, 'two');
  stop();
  portal.release('a');
  assert.equal(seen, 2);
});

test('a sheet is as tall as its content, a list sheet drags up to the top; both take the theme surface', () => {
  const options = readFileSync('src/navigation/sheetOptions.ts', 'utf8');
  assert.match(options, /presentation: 'formSheet'/);
  assert.match(options, /sheetAllowedDetents: expand \? EXPANDING_DETENTS : 'fitToContents'/);
  assert.match(options, /export const EXPANDING_DETENTS = \[0\.62, 1\]/);
  assert.match(options, /sheetGrabberVisible: expand,/);
  assert.match(options, /backgroundColor: Platform\.OS === 'android' \? 'transparent' : colors\.surface/, 'no system glass: the theme colour');
  const navigator = readFileSync('src/navigation/RootNavigator.tsx', 'utf8');
  assert.match(navigator, /name="Sheet" component=\{SheetScreen\} options=\{\(\{ route \}\) => sheetOptions\(colors, route\.params\.expand\)\}/);
  assert.match(navigator, /name="AddRecipe" component=\{AddRecipeScreen\} options=\{sheetOptions\(colors\)\}/);
  assert.match(navigator, /ref=\{navigationRef\}/);
  for (const [file, pattern] of [
    ['src/hooks/usePlanningAdd.tsx', /<AppSheet visible=\{showAdd\} expand/],
    ['src/components/ShoppingAddSheet.tsx', /<AppSheet visible expand/],
    ['src/components/RecipeFilterModal.tsx', /<AppSheet visible=\{visible\} expand/],
    ['src/screens/RecipeDetailScreen.tsx', /<AppSheet visible=\{showListPicker\} expand/],
  ] as const) assert.match(readFileSync(file, 'utf8'), pattern, file);
});

test('a fitted body never stretches and stays above the home indicator; a list fills what it is dragged to', () => {
  const sheet = readFileSync('src/components/AppSheet.tsx', 'utf8');
  assert.match(sheet, /style=\{\[expand \? styles\.fill : \{ maxHeight: room \}, \{ transform: \[\{ translateX: drag \}\] \}\]\}>\s*<View collapsable=\{false\} \/>\s*<SheetHeader/);
  assert.match(sheet, /<ScrollView style=\{expand \? styles\.fill : styles\.body\}/);
  assert.match(sheet, /body: \{ flexGrow: 0, flexShrink: 1 \}/);
  assert.match(sheet, /const underSheet = androidCard \? SHEET_CARD_MARGIN \* 2 \+ bottomInset : sheetFloats \? bottomInset : 0;/,
    'the floating iOS sheet keeps its content above the gap under it');
  assert.doesNotMatch(sheet, /stickyHeaderIndices/);
  assert.match(sheet, /androidCard: \{ margin: SHEET_CARD_MARGIN, marginBottom: SHEET_CARD_MARGIN \+ bottomInset/, 'Android floats a card above the navigation bar');
  assert.match(sheet, /keyboardWillChangeFrame/);
  assert.match(sheet, /keyboardDidShow/);
});

test('the room ends at the keyboard or the screen, under the status bar', () => {
  assert.equal(sheetRoom(800, 50, null), 734);
  assert.equal(sheetRoom(800, 50, 500), 434);
});

test('the filters use the sheet: close on the left, reset and Apply in its header', () => {
  const filters = readFileSync('src/components/RecipeFilterModal.tsx', 'utf8');
  assert.match(filters, /<AppSheet visible=\{visible\}/);
  assert.doesNotMatch(filters, /FormDialog/);
  assert.match(filters, /secondary=\{\[\{ label: t\('common\.clearAll'\), icon: 'reset', onPress: clearAll \}\]\}/);
  const sheet = readFileSync('src/components/AppSheet.tsx', 'utf8');
  assert.match(sheet, /alertController\.registerHost/, 'Alerts raised from a sheet show inside it');
});

test('adding a recipe is a sheet that first offers a link or writing it yourself', () => {
  const screen = readFileSync('src/screens/AddRecipeScreen.tsx', 'utf8');
  assert.match(screen, /<SheetSurface>/);
  assert.match(screen, /<SheetLayout /);
  assert.match(screen, /addRecipe\.fromLink/);
  assert.match(screen, /addRecipe\.writeYourself/);
  assert.doesNotMatch(screen, /useBottomTabBarHeight/);
});

test('a sheet whose owner is writing cannot be dragged away or closed by Android Back', () => {
  const sheet = readFileSync('src/components/AppSheet.tsx', 'utf8');
  assert.match(sheet, /navigation\.setOptions\(\{ gestureEnabled: !busy \}\)/);
  assert.match(sheet, /addEventListener\('hardwareBackPress', \(\) => Boolean\(sheetPortal\.get\(id\)\?\.busy\)\)/);
  assert.match(sheet, /onDismiss: \(\) => latestClose\.current\(\),\s*busy,/);
  assert.match(sheet, /<GestureHandlerRootView style=\{expand \? styles\.fill : request \? [^\n]*? : styles\.fit\}>/, 'never the default flex: 1');
  const portal = createSheetPortal<string>();
  portal.set('a', { content: 'x', onDismiss: () => undefined, busy: true });
  assert.equal(portal.get('a')?.busy, true);
});

test('the screen under its own sheet stays focused: no lost draft, no reload when the sheet closes', () => {
  const ref = readFileSync('src/navigation/navigationRef.ts', 'utf8');
  assert.match(ref, /sheetOwners\.set\(params\.id, navigationRef\.getCurrentRoute\(\)\?\.key\);\s*navigationRef\.navigate\('Sheet', params\);/);
  const shopping = readFileSync('src/screens/ShoppingListDetailScreen.tsx', 'utf8');
  assert.doesNotMatch(shopping, /navigation\.isFocused\(\)/, 'the add sheet must not count as leaving the list');
  assert.match(shopping, /useFocusEffectBesideSheets\(useCallback\(\(\) => \(\) => \{\s*assignmentIntent\.current = null;/);
  assert.match(readFileSync('src/screens/RecipeDetailScreen.tsx', 'utf8'), /useFocusEffectBesideSheets\(useCallback\(\(\) => \{ load\(\); \}, \[load\]\)\)/);
  const sheet = readFileSync('src/components/AppSheet.tsx', 'utf8');
  assert.match(sheet, /useLayoutEffect\(\(\) => \{\s*if \(!visible\) return;\s*openSheetRoute\(\{ id, expand \}\);/, 'opened in the commit that shows it');
});

test('one close button everywhere a window closes', () => {
  const closers = ['src/components/norish/ModalHeader.tsx', 'src/components/FormDialog.tsx', 'src/components/AppAlertProvider.tsx', 'src/components/CookModeModal.tsx',
    'src/components/ImageViewerModal.tsx', 'src/components/FoodOrUnitPicker.tsx', 'src/components/IngredientParseReviewModal.tsx',
    'src/components/OidcLoginModal.tsx', 'src/components/CloudflareSessionProvider.tsx',
    'src/components/CookbookRuleEditor.tsx'];
  for (const file of closers) {
    const source = readFileSync(file, 'utf8');
    assert.match(source, /<CloseButton /, file);
    assert.doesNotMatch(source, /label=\{t\('(common\.close|common\.cancel|oidc\.cancel|guide\.close)'\)\} icon="x"|icon="x" label=\{t\('(common\.close|common\.cancel)'\)\}/, file);
  }
  assert.match(readFileSync('src/components/AppSheet.tsx', 'utf8'), /<ModalHeader /, 'every sheet closes through the header');
  const button = readFileSync('src/components/CloseButton.tsx', 'utf8');
  assert.match(button, /<ActionButton label=\{name\} icon=\{icon\} compact/);
  assert.match(readFileSync('src/components/ActionButton.tsx', 'utf8'), /width: layout\.touchTarget, height: layout\.touchTarget/);
});

test('buttons, sheet groups, fields and segments follow Norish: raised thumb, sand, hairlines', () => {
  const button = readFileSync('src/components/ActionButton.tsx', 'utf8');
  assert.match(button, /paddingHorizontal: 16, paddingVertical: 10, borderRadius: corners\.pill, gap: 7, \.\.\.thumbSurface\(colors\)/);
  assert.match(button, /size=\{onPrimary \? 24 : compact \? 20 : 17\}/, 'on-primary, compact and pill icon sizes');
  assert.match(readFileSync('src/theme/tokens.ts', 'utf8'), /pressScale: 0\.96/, 'Norish\'s press scale');
  assert.match(button, /selected: \{ backgroundColor: colors\.primaryLight, borderWidth: 1\.5, borderColor: colors\.outline \}/, 'selection keeps an outline');
  const card = readFileSync('src/components/norish/Card.tsx', 'utf8');
  assert.match(card, /backgroundColor: colors\.sand, borderColor: colors\.border, borderWidth: StyleSheet\.hairlineWidth, borderRadius: 22/);
  assert.match(readFileSync('src/components/SearchField.tsx', 'utf8'), /sheet: \{ backgroundColor: colors\.sand, borderWidth: StyleSheet\.hairlineWidth, borderColor: colors\.border, borderRadius: corners\.pill, minHeight: 48 \}/);
  assert.match(readFileSync('src/components/AppSheet.tsx', 'utf8'), /<InSheet\.Provider value>/);
  const plan = readFileSync('src/hooks/usePlanningAdd.tsx', 'utf8');
  assert.match(plan, /<Segmented tabsLabel=/, 'the meal segments are the Norish sliding control');
  assert.match(plan, /<Card>/);
  for (const file of ['Card', 'Segmented', 'IconButton', 'PressableScale', 'PillButton', 'Pill', 'ToggleChip', 'Stepper', 'SectionLabel', 'Checkmark',
    'ServingsStepper', 'EmptyCard', 'ChoiceCard', 'Section', 'SheetNote', 'PressTap', 'CountRow', 'ModalHeader', 'AnimatedNumber', 'RollingText']) {
    assert.match(readFileSync(`src/components/norish/${file}.tsx`, 'utf8'), /^\/\/ Adapted from Norish \(https:\/\/github\.com\/norish-recipes\/norish\).*\r?\n\/\/ .*GNU AGPL-3\.0/m, `${file} credits Norish`);
  }
  for (const file of ['src/lib/headerActions.ts', 'src/lib/rollingSlots.ts']) {
    assert.match(readFileSync(file, 'utf8'), /^\/\/ Adapted from Norish \(https:\/\/github\.com\/norish-recipes\/norish\).*\r?\n\/\/ .*GNU AGPL-3\.0/m, `${file} credits Norish`);
  }
  assert.match(readFileSync('src/components/norish/PressableScale.tsx', 'utf8'), /if \(reduceMotion\) return;/, 'no press dip under Reduce Motion');
  const segmented = readFileSync('src/components/norish/Segmented.tsx', 'utf8');
  assert.match(segmented, /const jump = !placed\.get\(\) \|\| reduceMotion;/, 'the thumb jumps under Reduce Motion');
  assert.match(segmented, /0\.8 \* full \+ ICON_ROOM \+ 2 \* STANDARD_INSET > frame\.width/, 'labels too long beside their icon go under it instead of being cut');
  assert.match(readFileSync('LICENSE', 'utf8'), /GNU AFFERO GENERAL PUBLIC LICENSE/);
  const options = readFileSync('src/navigation/sheetOptions.ts', 'utf8');
  assert.match(options, /sheetGrabberVisible: expand,/);
  assert.match(options, /sheetExpandsWhenScrolledToEdge: expand,/);
});
