import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path: string) => readFileSync(path, 'utf8');

test('recipe pickers open as native sheets as tall as their content', () => {
  // Planning: the recipe name as title, the explicit submit in the header, no footer.
  const plan = read('src/components/RecipePlanDialog.tsx');
  assert.match(plan, /<AppSheet visible=\{visible\} title=\{recipe\.name\} onClose=\{close\} busy=\{busy\}/);
  assert.doesNotMatch(plan, /FormDialog|footer=/);
  // Filters open as a native sheet, Clear all and Apply side by side in its header.
  assert.match(read('src/components/RecipeFilterModal.tsx'), /<AppSheet visible=\{visible\} expand title=\{t\('recipes\.filters'\)\}/);
  const detail = read('src/screens/RecipeDetailScreen.tsx');
  // Share links and the shopping list picker are sheets too, Back returning from a list's ingredients to the lists.
  assert.match(detail, /<AppSheet visible=\{showShareModal\} title=\{t\('recipeDetail\.shareModalTitle'\)\} onClose=\{closeShareModal\}>/);
  assert.match(detail, /<AppSheet visible=\{showListPicker\} expand title=\{t\('recipeDetail\.addToShoppingListModalTitle'\)\} subtitle=\{recipe\.name\} busy=\{addingToListId !== null\} onClose=\{closeListPicker\}/);
  assert.match(detail, /onBack=\{shoppingDestination \? \(\) => \{ if \(addToListPhase\.current !== 'sending'\) setShoppingDestination\(null\); \} : undefined\}/);
  assert.doesNotMatch(detail, /<Modal\b|<AppSheet visible=\{showActions/);
  // Nothing in a sheet stretches it: no full-height overlay or page container is left.
  const pickers = detail.slice(detail.indexOf('const createShareStyles'));
  assert.doesNotMatch(pickers, /overlay:|container:|flex: 1, width: '100%'|rgba|modalSurface/);
  const dialog = read('src/components/FormDialog.tsx');
  assert.match(dialog, /const footerLayout = footerLayoutProp \?\? \(page \? 'singleAction' : 'row'\)/);
});

test('shopping, portions, quantity and assignment are sheets with a header action', () => {
  const shopping = read('src/components/ShoppingAddSheet.tsx');
  assert.match(shopping, /<AppSheet visible expand title=\{t\('shopping\.addItemTitle'\)\} onClose=\{onClose\}/);
  assert.match(shopping, /confirm=\{\{ label: t\('shopping\.addButton'\)/);
  assert.match(shopping, /onPress: addTyped/);
  const portions = read('src/components/PortionDialog.tsx');
  assert.match(portions, /<AppSheet visible=\{visible\} title=\{t\('portions\.edit'\)\} onClose=\{onClose\}\s+confirm=\{\{ label: t\('portions\.apply'\), disabled: !valid,/);
  assert.doesNotMatch(portions, /FormDialog|common\.cancel/);
  const quantity = read('src/components/ShoppingQuantityDialog.tsx');
  assert.match(quantity, /<AppSheet visible title=\{t\('shopping\.editQuantityTitle'\)\} busy=\{busy\} onClose=\{close\}\s+confirm=\{\{ label: t\('common\.apply'\), loading: saving, disabled: busy \|\| !parsed\.valid, onPress: apply \}\}/);
  const assignment = read('src/components/ShoppingAssignmentDialog.tsx');
  assert.match(assignment, /if \(picker\) return <AppSheet visible expand/);
  assert.match(assignment, /title=\{t\('shopping\.assignTitle'\)\} busy=\{busy\} onClose=\{onClose\} onBack=\{onBack\}\s+confirm=\{\{ label: t\(selected === null \? 'shopping\.releaseItem' : 'shopping\.assignAction'\), loading: busy, disabled: !choiceAvailable,/);
  // The member search stays above the scrolling people.
  assert.match(assignment, /top=\{choices\.length > 6 \? <SearchField/);
  for (const source of [shopping, portions, quantity, assignment]) assert.doesNotMatch(source, /footer=|FormDialog/);
});

test('Add recipe is a native sheet as tall as its choices (as in Norish)', () => {
  const navigator = read('src/navigation/RootNavigator.tsx');
  assert.match(navigator, /<RecipesStack\.Screen name="AddRecipe" component=\{AddRecipeScreen\} options=\{sheetOptions\(colors\)\} \/>/);
  assert.doesNotMatch(navigator, /name="AddRecipe"[\s\S]{0,80}presentation: 'modal'/);
});

test('editing a recipe waits for its authenticated photo instead of hiding it', () => {
  const edit = read('src/screens/RecipeEditScreen.tsx');
  assert.match(edit, /const hasPhoto = Boolean\(recipe\?\.image && serverUrl && !imgError\)/);
  assert.match(edit, /\{hasPhoto && protectedImage \? \(/);
});

test('guided cooking keeps the reader and controls together with a text-only forward action', () => {
  const cook = read('src/components/CookModeModal.tsx');
  assert.doesNotMatch(cook, /active \? <AppIcon name="check"/);
  assert.match(cook, /<Image source=\{image\}/);
  assert.match(cook, /const following = steps\[stepIndex \+ 1\]/);
  assert.ok(cook.indexOf('styles.progressInfo') > cook.indexOf('styles.footer'));
  assert.match(cook, /useKeepAwake\(\)/);
  assert.doesNotMatch(cook, /wakeButton|cookMode\.keepAwake/);
  assert.match(cook, /<CataloguePhoto kind="food" name=\{line.food \?\? line.text\} foodId=\{line.foodId\}/);
  assert.match(cook, /icon="book" label=\{t\('cookMode.ingredients'\)\}/);
  assert.match(cook, /'cookMode\.finish' : 'cookMode\.next'\)\} onPress=\{next\} \/>/);
  assert.doesNotMatch(cook, /label=\{t\('cookMode\.prev'\)\} icon=/);
  assert.match(read('src/components/ActionButton.tsx'), /const after = iconAfter && !spinner \? iconGlyph : null;\r?\n\s*return <>\{before\}\{text\}\{after\}<\/>;/);
});

test('the last preparation step has no separator under it', () => {
  const detail = read('src/screens/RecipeDetailScreen.tsx');
  assert.match(detail, /i === recipe\.recipeInstructions\.length - 1 && styles\.lastStep/);
  assert.match(detail, /lastStep: \{ borderBottomWidth: 0 \}/);
});

test('recipe title has its own centered line, categories precede stars and both menus have a favorite', () => {
  const detail = read('src/screens/RecipeDetailScreen.tsx');
  assert.match(detail, /recipeHeading: .*textAlign: 'center'/);
  const title = detail.indexOf('style={styles.recipeHeading}');
  const categories = detail.indexOf('style={styles.categoryRow}');
  assert.ok(title > 0 && title < categories && categories < detail.indexOf('<StarRating'));
  for (const header of ['styles.photoActions', 'styles.stickyHeader']) {
    const start = detail.indexOf(header);
    const buttons = detail.slice(start, detail.indexOf('</View>', start));
    assert.match(buttons, /\{headerActions\}/);
  }
  assert.match(detail, /actionCapsule: \{[^}]*backgroundColor: colors\.primary/);
  assert.match(read('src/components/ActionButton.tsx'), /onPrimary \|\| filled \? colors\.textInverse/);
  const capsule = detail.slice(detail.indexOf('const headerActions'), detail.indexOf('const closeActions'));
  assert.match(capsule, /styles.actionCapsule[\s\S]*appearance="onPrimary" icon="heart"[\s\S]*appearance="onPrimary" icon="more"[\s\S]*onPress=\{openActions\}/);
  assert.match(detail, /label=\{t\('recipeHeader.cook'\)\} onPress=\{\(\) => openCooking\(false, 0\)\}/);
});

test('recipe actions leave photos and files to Edit recipe', () => {
  const detail = read('src/screens/RecipeDetailScreen.tsx');
  const start = detail.indexOf('const actions = [');
  assert.ok(start >= 0);
  const menu = detail.slice(start, detail.indexOf('const closeActions', start));
  assert.equal(detail.match(/onPress=\{openActions\}/g)?.length, 1);
  const popover = detail.slice(detail.indexOf('<AppModal visible={showActions}'), detail.indexOf('</AppModal>'));
  assert.match(popover, /onRequestClose=\{closeActions\}/);
  assert.doesNotMatch(popover, /CardRow|separator|divider/i);
  assert.match(menu, /disabled: exportingPdf/);
  assert.doesNotMatch(menu, /addMediaAction|handleAddMedia|recipeEdit\.addPhoto|addAttachmentAction/);
  for (const action of ["t('recipeDetail.edit')", "t('recipeDetail.share')", "t('recipeDetail.exportPdf')", "t('recipeDetail.deleteRecipeButton')"]) {
    assert.ok(menu.includes(action), action);
  }
  const edit = read('src/screens/RecipeEditScreen.tsx');
  assert.match(edit, /handlePickImage, handleAddAttachment,/);
});

test('a full page stays anchored at the top while the keyboard resizes', () => {
  const dialog = read('src/components/FormDialog.tsx');
  assert.match(dialog, /style=\{\[styles\.viewport, fullScreen && styles\.fullScreenViewport\]\}/);
  assert.match(dialog, /fullScreenViewport: \{ justifyContent: 'flex-start' \}/);
});
