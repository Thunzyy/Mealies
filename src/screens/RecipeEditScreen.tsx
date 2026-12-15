import DelayedSpinner from '../components/DelayedSpinner';
import AppIcon from '../components/AppIcon';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ActivityIndicator, Image, Keyboard, KeyboardAvoidingView, Platform, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { AppAlert as Alert } from '../lib/appAlert';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { RouteProp } from '@react-navigation/native';
import { useTranslation } from 'react-i18next';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useBottomTabBarHeight } from '@react-navigation/bottom-tabs';
import ActionButton from '../components/ActionButton';
import { Card } from '../components/norish/Card';
import { ModalHeader } from '../components/norish/ModalHeader';
import { DragScrollView } from '../components/norish/dragList';
import { ServingsStepper } from '../components/norish/ServingsStepper';
import { ToggleChip } from '../components/norish/ToggleChip';
import { EditorGrip, IngredientEditorRow, OrderedFields } from '../components/EditorRows';
import { categoryLabel, categoryMealIcon } from '../lib/categoryLabel';
import { recipeCategoryGroups } from '../lib/recipeCategoryFilter';
import { toggleRecipeCategoryGroup } from '../lib/recipeCategorySelection';
import { useAuth } from '../context/AuthContext';
import { useRecipeMedia } from '../hooks/useRecipeMedia';
import { clearRecipeFilterOptionsCache, cachedClassifications } from '../hooks/useRecipeFilterOptions';
import IngredientParseReviewModal from '../components/IngredientParseReviewModal';
import ClassificationCreateDialog from '../components/ClassificationCreateDialog';
import IngredientFields from '../components/IngredientFields';
import { ingredientFields, editIngredientFields, parseIngredientQuantity } from '../lib/ingredientEditing';
import { selectRecipeClassification, type ClassificationKind, type ClassificationResult } from '../lib/recipeClassification';
import { moveDraft, applyParsedIngredients, recipeContentDraft, serializeRecipeContent, withStarterRows, type IngredientDraft as IngDraft, type StepDraft, type NoteDraft } from '../lib/recipeEditDraft';
import { useAuthenticatedImage } from '../hooks/useAuthenticatedImage';
import RecipeAttachments from '../components/RecipeAttachments';
import { api, recipeImageUrl } from '../lib/mealieApi';
import { followSavedRecipe } from '../lib/recipeRename';
import { formatTimeText } from '../lib/timeEstimate';
import { estimateDraft, invalidNutritionFields, mealieNutritionFields, nutritionDraft, nutritionPayload, type NutritionDraft } from '../lib/recipeNutrition';
import RecipeNutrition from '../components/RecipeNutrition';
import StepPhoto from '../components/StepPhoto';
import GeneratedPhotoPreview from '../components/GeneratedPhotoPreview';
import { useGeneratedPhotos } from '../hooks/useGeneratedPhotos';
import { useImageGeneration } from '../lib/imageGeneration/runtime';
import { dishPrompt, stepPrompt } from '../lib/imageGeneration/prompts';
import { ingredientNames, shouldAutoDraw } from '../lib/imageGeneration/autoDraw';
import { splitStepMedia, stepImageTag } from '../lib/stepMedia';
import { type ThemeColors, useThemedStyles, useTheme, corners, layout, spacing, typography } from '../theme';
import type { Recipe, RecipeTag, RecipeCategory } from '../types';
import type { RecipesStackParams } from '../navigation/RootNavigator';

type Props = {
  navigation: NativeStackNavigationProp<RecipesStackParams, 'RecipeEdit'>;
  route: RouteProp<RecipesStackParams, 'RecipeEdit'>;
};

// Ingredient fields edit local drafts; server identities remain intact when unchanged.
// `title` mirrors Mealie's own "toggle section" behavior: it's a section
// heading attached to whichever ingredient row starts a new section (e.g.
// "Sauce"), rendered directly above that row -- not a separate divider
// type. `undefined` means no title editor shown for this row; `''` means
// shown but not yet typed.

function uid() {
  return `${Date.now()}_${Math.random().toString(36).slice(2)}`;
}

function SectionLabel({ title }: { title: string }) {
  const sectionStyles = useThemedStyles(createSectionStyles);
  return <Text accessibilityRole="header" style={sectionStyles.label}>{title}</Text>;
}

function AddBtn({ label, onPress }: { label: string; onPress: () => void }) {
  const styles = useThemedStyles(createStyles);
  return <TouchableOpacity accessibilityRole="button" onPress={onPress} style={styles.add}>
    <Text style={styles.addLabel}>{label}</Text>
  </TouchableOpacity>;
}

export default function RecipeEditScreen({ navigation, route }: Props) {
  const { colors, theme } = useTheme();
  const insets = useSafeAreaInsets();
  const tabBarHeight = useBottomTabBarHeight();
  const sectionStyles = useThemedStyles(createSectionStyles);
  const photoStyles = useThemedStyles(createPhotoStyles);
  const styles = useThemedStyles(createStyles);
  const { t } = useTranslation();
  const { slug } = route.params;
  const { serverUrl, token, user } = useAuth();
  const [recipe, setRecipe] = useState<Recipe | null>(null);
  const cover = recipe ?? api.previewRecipe(slug);
  const protectedImage = useAuthenticatedImage(cover?.image && serverUrl ? recipeImageUrl(serverUrl, cover.id, cover.image, 'min') : undefined, token);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const deletePending = useRef(false);
  const [showParseModal, setShowParseModal] = useState(false);
  const {
    imageUploading, attachmentUploading, stepPhotoUploading, imgError, setImgError,
    handlePickImage, handleAddAttachment, handleAddStepPhoto, uploadImage, uploadStepPhoto,
  } = useRecipeMedia(
    slug,
    image => setRecipe(prev => prev ? { ...prev, image } : prev),
    asset => setRecipe(prev => prev ? { ...prev, assets: [...prev.assets, asset] } : prev),
  );
  const hasPhoto = Boolean(recipe?.image && serverUrl && !imgError);

  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [editingTitle, setEditingTitle] = useState<string>();
  const moveIngredient = (key: string, to: number) => setIngredients(rows => moveDraft(rows, key, to));
  const moveStep = (key: string, to: number) => setSteps(rows => moveDraft(rows, key, to));
  const [recipeYield, setRecipeYield] = useState('');
  const [prepTime, setPrepTime] = useState('');
  // Mealie's own edit UI writes "Cook Time" to `performTime`, not the legacy
  // `cookTime` field (that one's only ever populated by URL/migration
  // imports) — matching that here so edits made in this app show up
  // correctly in Mealie's own web UI too.
  const [performTime, setPerformTime] = useState('');
  const [totalTime, setTotalTime] = useState('');
  // Mealie's own per-serving nutrition; the local estimate only pre-fills it on request.
  const [nutrition, setNutrition] = useState<NutritionDraft>(() => nutritionDraft());
  const [estimateApplied, setEstimateApplied] = useState(false);
  const [showEstimate, setShowEstimate] = useState(false);
  const [ingredients, setIngredients] = useState<IngDraft[]>([]);
  const [steps, setSteps] = useState<StepDraft[]>([]);
  const [notes, setNotes] = useState<NoteDraft[]>([]);
  // Pictures drawn by the provider set up in Settings wait in a preview until Use uploads them.
  const generation = useImageGeneration();
  const { photos, pending: drawnPhotos } = useGeneratedPhotos();
  const pictureRecipe = () => ({ name: name.trim() || route.params.name, description, ingredients: ingredientNames(ingredients) });
  const drawDish = () => {
    Keyboard.dismiss();
    photos.draw('dish', dishPrompt(pictureRecipe()));
  };
  const drawStep = (step: StepDraft) => {
    if (!step.text.trim() && !step.title.trim()) { Alert.alert(t('imageGeneration.stepEmptyTitle'), t('imageGeneration.stepEmpty')); return; }
    Keyboard.dismiss();
    photos.draw(step.key, stepPrompt(pictureRecipe(), [step.title, step.text].filter(part => part.trim()).join('. ')));
  };
  const addStepImage = (stepKey: string, fileName: string) => {
    if (!recipe) return;
    const tag = stepImageTag(recipe.id, fileName);
    const image = { raw: tag, src: splitStepMedia(tag).images[0]?.src ?? '' };
    setSteps(prev => prev.map(s => s.key === stepKey ? { ...s, images: [...(s.images ?? []), image] } : s));
  };
  const useDrawnDish = async () => {
    const uri = photos.take('dish');
    if (uri && await uploadImage(uri)) photos.finish('dish');
  };
  const useDrawnStep = async (stepKey: string) => {
    const uri = photos.take(stepKey);
    if (uri && await uploadStepPhoto(stepKey, uri, fileName => addStepImage(stepKey, fileName))) photos.finish(stepKey);
  };
  // A recipe just created here gets its photo drawn on its own (Settings switch), still waiting for Use.
  const autoDrawn = useRef(false);
  useEffect(() => {
    if (autoDrawn.current || !recipe || !generation.loaded) return;
    autoDrawn.current = true;
    if (shouldAutoDraw({ justCreated: route.params.generatePhoto === true, auto: generation.settings.auto, ready: generation.ready, hasImage: Boolean(recipe.image) })) drawDish();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recipe, generation.loaded]);
  const previewTarget = drawnPhotos.keys().next().value;
  const preview = previewTarget && drawnPhotos.get(previewTarget);

  const [selectedTags, setSelectedTags] = useState<RecipeTag[]>([]);
  const [classificationKind, setClassificationKind] = useState<ClassificationKind | null>(null);
  const [selectedCategories, setSelectedCategories] = useState<RecipeCategory[]>([]);
  const [availableTags, setAvailableTags] = useState<RecipeTag[]>([]);
  const [availableCategories, setAvailableCategories] = useState<RecipeCategory[]>([]);
  const [optionsLoading, setOptionsLoading] = useState({ tags: false, categories: false });
  const [optionsError, setOptionsError] = useState({ tags: false, categories: false });
  const optionReads = useRef({ tags: { generation: 0, pending: false }, categories: { generation: 0, pending: false } });
  const editorMounted = useRef(true);
  const editScope = JSON.stringify([serverUrl, user?.id, slug]);
  const currentEditScope = useRef(editScope);
  currentEditScope.current = editScope;

  const loadClassificationOptions = async (kind: 'tags' | 'categories') => {
    const read = optionReads.current[kind];
    if (!editorMounted.current || read.pending || currentEditScope.current !== editScope) return;
    const generation = ++read.generation;
    const isCurrent = () => editorMounted.current && generation === read.generation && currentEditScope.current === editScope;
    read.pending = true;
    setOptionsLoading(previous => ({ ...previous, [kind]: true }));
    setOptionsError(previous => ({ ...previous, [kind]: false }));
    try {
      const data = await (kind === 'tags' ? api.getTags() : api.getCategories());
      if (isCurrent()) {
        if (kind === 'tags') setAvailableTags(data.items);
        else setAvailableCategories(data.items);
      }
    } catch {
      if (isCurrent()) setOptionsError(previous => ({ ...previous, [kind]: true }));
    } finally {
      if (isCurrent()) {
        read.pending = false;
        setOptionsLoading(previous => ({ ...previous, [kind]: false }));
      }
    }
  };

  useLayoutEffect(() => {
    editorMounted.current = true;
    let active = true;
    const isCurrent = () => active && currentEditScope.current === editScope;
    const invalidateOptions = () => {
      for (const read of [optionReads.current.tags, optionReads.current.categories]) {
        read.generation += 1;
        read.pending = false;
      }
    };
    invalidateOptions();
    setOptionsLoading({ tags: false, categories: false });
    setOptionsError({ tags: false, categories: false });
    const populate = (r: Recipe) => {
      if (!isCurrent()) return;
      setRecipe(r);
      setName(r.name);
      setDescription(r.description ?? '');
      setRecipeYield(r.recipeYield ?? '');
      setPrepTime(formatTimeText(r.prepTime) ?? '');
      setPerformTime(formatTimeText(r.performTime) ?? formatTimeText(r.cookTime) ?? '');
      setTotalTime(formatTimeText(r.totalTime) ?? '');
      setNutrition(nutritionDraft(r.nutrition));
      setSelectedTags(r.tags ?? []);
      setSelectedCategories(r.recipeCategory ?? []);
      const cached = cachedClassifications();
      setAvailableTags(cached.tags ?? r.tags ?? []);
      setAvailableCategories(cached.categories ?? r.recipeCategory ?? []);
      const draft = withStarterRows(recipeContentDraft(r), uid);
      setIngredients(draft.ingredients);
      setSteps(draft.steps);
      setNotes(draft.notes);
      void loadClassificationOptions('tags');
      void loadClassificationOptions('categories');

      // Matches Mealie's own post-import behavior (its `?parse=true` query
      // param after URL/image creation) -- offer the parse review
      // immediately rather than making the user find the button.
      if (route.params.autoParse && r.recipeIngredient.some(ing => (ing.display ?? ing.originalText ?? ing.note ?? '').trim())) {
        setShowParseModal(true);
      }
      setLoading(false);
    };
    // Seed all fields before paint. Never replace a draft with a later network response.
    const recent = api.peekRecipe(slug);
    if (recent) populate(recent.recipe);
    else {
      setLoading(true);
      setRecipe(null);
      api.getRecipe(slug).then(populate).catch(e => {
        if (!isCurrent()) return;
        Alert.alert(t('recipeEdit.genericLoadErrorTitle'), e instanceof Error ? e.message : t('recipeEdit.unknownError'));
        navigation.goBack();
      });
    }
    return () => { active = false; editorMounted.current = false; invalidateOptions(); };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editScope]);

  const tagChoices = [...availableTags, ...selectedTags.filter(tag => !availableTags.some(option => option.slug === tag.slug))];
  const categoryChoices = [...availableCategories, ...selectedCategories.filter(category => !availableCategories.some(option => option.slug === category.slug))];
  const categoryGroups = recipeCategoryGroups(categoryChoices, t);

  const handleClassificationAdded = ({ item, choices }: ClassificationResult) => {
    if (!editorMounted.current || currentEditScope.current !== editScope || !classificationKind) return;
    clearRecipeFilterOptionsCache();
    if (classificationKind === 'tags') {
      setAvailableTags(choices);
      setSelectedTags(previous => selectRecipeClassification(previous, item, 'tags', t));
    } else {
      setAvailableCategories(choices);
      setSelectedCategories(previous => selectRecipeClassification(previous, item, 'categories', t));
    }
  };

  const handleSave = async () => {
    if (!recipe || saving || deletePending.current) return;
    const trimmedName = name.trim();
    if (!trimmedName) { Alert.alert(t('recipeEdit.nameRequiredAlert')); return; }
    if (ingredients.some(row => row.fields && parseIngredientQuantity(row.fields.quantity) === null)) {
      Alert.alert(t('ingredientReview.quantityLabel'), t('recipeEdit.invalidIngredientQuantity'));
      return;
    }
    const invalidNutrition = invalidNutritionFields(nutrition, recipe.nutrition);
    if (invalidNutrition.length) {
      const names = mealieNutritionFields.filter(field => invalidNutrition.includes(field.key)).map(field => t(`recipeDetail.${field.label}`));
      Alert.alert(t('recipeDetail.nutritionTitle'), t('nutrition.invalid', { fields: names.join(', ') }));
      return;
    }
    setSaving(true);
    try {
      const saved = await api.updateRecipe(slug, {
        ...recipe,
        nutrition: nutritionPayload(recipe.nutrition, nutrition),
        name: trimmedName,
        description: description.trim() || undefined,
        recipeYield: recipeYield.trim() || undefined,
        prepTime: prepTime.trim() || undefined,
        performTime: performTime.trim() || undefined,
        totalTime: totalTime.trim() || undefined,
        tags: selectedTags,
        recipeCategory: selectedCategories,
        ...serializeRecipeContent(ingredients, steps, notes),
      });
      followSavedRecipe(navigation, slug, saved);
      navigation.goBack();
    } catch (e) {
      Alert.alert(t('recipeEdit.saveFailedTitle'), e instanceof Error ? e.message : t('recipeEdit.genericSaveError'));
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = () => {
    if (!recipe || saving || imageUploading || attachmentUploading || deletePending.current) return;
    deletePending.current = true;
    const release = () => { deletePending.current = false; };
    Alert.alert(t('recipeDetail.deleteRecipeTitle'), t('recipeDetail.deleteRecipeMsg', { name: recipe.name }), [
      { text: t('common.cancel'), style: 'cancel', onPress: release },
      { text: t('recipeDetail.delete'), style: 'destructive', onPress: async () => {
        if (!editorMounted.current || currentEditScope.current !== editScope || !navigation.isFocused()) { release(); return; }
        setDeleting(true);
        try {
          await api.deleteRecipe(slug, recipe?.name, recipe?.id);
          if (editorMounted.current && currentEditScope.current === editScope) {
            navigation.popTo('RecipesList');
          }
        } catch (error) {
          Alert.alert(t('common.error'), error instanceof Error ? error.message : t('recipeDetail.genericDeleteRecipeError'));
        } finally {
          release();
          if (editorMounted.current) setDeleting(false);
        }
      } },
    ], { onDismiss: release });
  };

  if (loading) {
    return (
      <View style={styles.container}>
        <View style={{ paddingTop: insets.top + 8, paddingHorizontal: layout.screenInset }}>
          <ModalHeader title={t('recipeEdit.title')} onClose={() => navigation.goBack()} />
        </View>
        <View style={styles.opening}>
          {cover?.image && <View style={photoStyles.container}>
            {protectedImage && <Image source={protectedImage} style={photoStyles.image} resizeMode="cover" fadeDuration={0} />}
          </View>}
          <Text style={styles.openingName}>{cover?.name ?? route.params.name}</Text>
          <DelayedSpinner color={colors.primary} />
        </View>
      </View>
    );
  }

  return (
    <KeyboardAvoidingView
      style={styles.container}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      keyboardVerticalOffset={0}
    >
      <View style={{ paddingTop: insets.top + 8, paddingHorizontal: layout.screenInset, paddingBottom: 8 }}>
        <ModalHeader title={t('recipeEdit.title')} closable={!saving && !deleting} onClose={() => navigation.goBack()}
          confirm={{ label: t('recipeEdit.save'), loading: saving, disabled: deleting, onPress: handleSave }} />
      </View>

      <DragScrollView
        style={styles.scroll}
        contentContainerStyle={[styles.scrollContent, { paddingBottom: Math.max(insets.bottom, tabBarHeight) + 24 }]}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="interactive"
        showsVerticalScrollIndicator={false}
      >
        {/* ── Photo ───────────────────────────────────────── */}
        <TouchableOpacity accessibilityRole="button" accessibilityLabel={t(recipe?.image ? 'recipeEdit.changePhoto' : 'recipeEdit.addPhoto')} style={photoStyles.container}
          onPress={() => { void handlePickImage(generation.ready ? drawDish : undefined); }} disabled={imageUploading}>
          {/* The authenticated image resolves after the first render: an Image given no source
              reports an error, which used to hide an existing photo for good. */}
          {hasPhoto && protectedImage ? (
            <Image
              fadeDuration={0}
              source={protectedImage}
              style={photoStyles.image}
              resizeMode="cover"
              onError={() => setImgError(true)}
            />
          ) : hasPhoto ? (
            <View style={photoStyles.placeholder}>
              <DelayedSpinner accessibilityLabel={t('common.loading')} />
            </View>
          ) : (
            <View style={photoStyles.placeholder}>
              <AppIcon name="camera" size={32} />
              <Text style={photoStyles.placeholderText}>{t('recipeEdit.addPhoto')}</Text>
            </View>
          )}
          {hasPhoto && !imageUploading ? (
            <View style={photoStyles.changeBadge} pointerEvents="none">
              <AppIcon name="camera" size={18} color={colors.onPhoto} />
              <Text style={photoStyles.changeBadgeText}>{t('recipeEdit.changePhoto')}</Text>
            </View>
          ) : null}
          {imageUploading && (
            <View style={photoStyles.uploadOverlay}>
              <ActivityIndicator color={colors.onPhoto} size="large" />
            </View>
          )}
        </TouchableOpacity>

        {/* ── Categories ──────────────────────────────────── */}
        <Card><View style={styles.group}>
        <View style={styles.optionsSection}>
          <View style={sectionStyles.headerRow}>
            <SectionLabel title={t('recipeEdit.categoriesLabel')} />
            <ActionButton compact appearance="plain" icon="plus" label={t('recipeEdit.addCategory')}
              disabled={saving || optionsLoading.categories || optionsError.categories} onPress={() => setClassificationKind('categories')} />
          </View>
          {optionsLoading.categories && !categoryChoices.length && <DelayedSpinner color={colors.primary} />}
          {optionsError.categories && <View style={styles.optionsSection}>
            <Text accessibilityRole="alert" style={styles.errorText}>{t('recipeEdit.categoriesLoadError')}</Text>
            <ActionButton icon="refresh" label={t('common.retry')}
              accessibilityLabel={`${t('recipeEdit.categoriesLabel')}: ${t('common.retry')}`}
              onPress={() => { void loadClassificationOptions('categories'); }} />
          </View>}
          {!optionsLoading.categories && !optionsError.categories && categoryChoices.length === 0
            && <Text style={styles.emptyText}>{t('recipeEdit.noCategories')}</Text>}
          <View style={styles.chipRow}>
            {categoryGroups.map(group => {
              const active = selectedCategories.some(category => group.slugs.includes(category.slug));
              return (
                <ToggleChip key={group.slugs.join(':')} label={group.label} icon={group.icon} active={active}
                  onPress={() => setSelectedCategories(prev =>
                    toggleRecipeCategoryGroup(prev, categoryChoices, group)
                  )}
                />
              );
            })}
          </View>
        </View>

        </View></Card>

        {/* ── Basic Info ──────────────────────────────────── */}
        <Card><View style={styles.group}>
        <SectionLabel title={t('recipeEdit.basicInfoLabel')} />

        <View style={styles.field}>
          <Text style={styles.label}>{t('recipeEdit.nameLabel')}</Text>
          <TextInput keyboardAppearance={theme}
            style={styles.input}
            value={name}
            onChangeText={setName}
            placeholder={t('recipeEdit.namePlaceholder')}
            accessibilityLabel={t('recipeEdit.namePlaceholder')}
            placeholderTextColor={colors.textDisabled}
          />
        </View>

        <View style={[styles.field, styles.divided]}>
          <Text style={styles.label}>{t('recipeEdit.descriptionLabel')}</Text>
          <TextInput keyboardAppearance={theme}
            style={[styles.input, styles.multiline]}
            value={description}
            onChangeText={setDescription}
            placeholder={t('recipeEdit.descriptionPlaceholder')}
            accessibilityLabel={t('recipeEdit.descriptionPlaceholder')}
            placeholderTextColor={colors.textDisabled}
            multiline
            scrollEnabled={false}
            textAlignVertical="top"
          />
        </View>

        </View></Card>
        <Card><View style={styles.group}>
        <View style={sectionStyles.headerRow}>
          <SectionLabel title={t('shopping.servings')} />
          <ServingsStepper servings={recipe?.recipeServings ? String(recipe.recipeServings) : '—'}
            canDecrement={(recipe?.recipeServings ?? 0) > 1}
            onDecrement={() => setRecipe(r => r && ({ ...r, recipeServings: Math.max(1, (r.recipeServings ?? 1) - 1) }))}
            onIncrement={() => setRecipe(r => r && ({ ...r, recipeServings: (r.recipeServings || 0) + 1 }))} />
        </View>
        <View style={styles.field}>
          <Text style={styles.label}>{t('recipeDetail.yieldLabel')}</Text>
          <TextInput keyboardAppearance={theme}
            style={styles.input}
            value={recipeYield}
            onChangeText={setRecipeYield}
            placeholder={t('recipeEdit.servingsYieldPlaceholder')}
            accessibilityLabel={t('recipeEdit.servingsYieldPlaceholder')}
            placeholderTextColor={colors.textDisabled}
          />
        </View>

        <View style={styles.timeRow}>
          <View style={[styles.field, styles.timeField]}>
            <Text style={styles.label}>{t('recipeDetail.prepLabel')}</Text>
            <TextInput keyboardAppearance={theme}
              style={[styles.input, styles.numberInput]}
              value={prepTime}
              onChangeText={setPrepTime}
              placeholder={t('recipeEdit.prepTimePlaceholder')}
              accessibilityLabel={t('recipeEdit.prepTimePlaceholder')}
              placeholderTextColor={colors.textDisabled}
            />
          </View>
          <View style={[styles.field, styles.timeField]}>
            <Text style={styles.label}>{t('recipeDetail.cookLabel')}</Text>
            <TextInput keyboardAppearance={theme}
              style={[styles.input, styles.numberInput]}
              value={performTime}
              onChangeText={setPerformTime}
              placeholder={t('recipeEdit.cookTimePlaceholder')}
              accessibilityLabel={t('recipeEdit.cookTimePlaceholder')}
              placeholderTextColor={colors.textDisabled}
            />
          </View>
          <View style={[styles.field, styles.timeField]}>
            <Text style={styles.label}>{t('recipeDetail.totalLabel')}</Text>
            <TextInput keyboardAppearance={theme}
              style={[styles.input, styles.numberInput]}
              value={totalTime}
              onChangeText={setTotalTime}
              placeholder={t('recipeEdit.totalTimePlaceholder')}
              accessibilityLabel={t('recipeEdit.totalTimePlaceholder')}
              placeholderTextColor={colors.textDisabled}
            />
          </View>
        </View>

        </View></Card>

        {/* ── Nutrition ───────────────────────────────────── */}
        <Card><View style={styles.group}>
        <SectionLabel title={t('nutrition.fieldsTitle')} />
        <View style={styles.timeRow}>
          {mealieNutritionFields.map(field => <View key={field.key} style={[styles.field, styles.timeField, styles.nutrient]}>
            <Text style={styles.label}>{t(`recipeDetail.${field.label}`)} ({field.unit})</Text>
            <TextInput keyboardAppearance={theme} style={[styles.input, styles.numberInput]} value={nutrition[field.key]} keyboardType="decimal-pad"
              accessibilityLabel={`${t(`recipeDetail.${field.label}`)} (${field.unit})`} editable={!saving}
              onChangeText={value => { setEstimateApplied(false); setNutrition(previous => ({ ...previous, [field.key]: value })); }} />
          </View>)}
        </View>
        {estimateApplied && <Text style={styles.label} accessibilityLiveRegion="polite">{t('nutrition.estimateApplied')}</Text>}
        {/* The estimate stays one small action away; it opens in place and closes once its values are used. */}
        {recipe && <View style={styles.estimateAction}>
          <ActionButton appearance="plain" icon="wand" label={t('nutrition.estimateTitle')} expanded={showEstimate}
            onPress={() => setShowEstimate(open => !open)} />
        </View>}
        {recipe && showEstimate && (Number.isFinite(recipe.recipeServings) && (recipe.recipeServings ?? 0) > 0
          ? <RecipeNutrition ingredients={recipe.recipeIngredient} scale={1} servings={recipe.recipeServings ?? 1} initiallyExpanded
            hasDeclaredServings baseServings={recipe.recipeServings ?? 1} storageScope={JSON.stringify([serverUrl, user?.id, recipe.id])}
            onUse={(perServing, upperBounds) => {
              setNutrition(previous => ({ ...previous, ...estimateDraft(perServing, upperBounds) }));
              setEstimateApplied(true); setShowEstimate(false);
            }} />
          : <Text style={styles.label}>{t('nutrition.noServingsForEstimate')}</Text>)}

        </View></Card>

        {/* ── Ingredients ─────────────────────────────────── */}
        <Card><View style={styles.group}>
        <View style={sectionStyles.headerRow}>
          <SectionLabel title={t('recipeEdit.ingredientsLabel')} />
          {ingredients.some(i => i.text.trim()) && (
            <ActionButton icon="wand" label={t('recipeEdit.parseIngredientsButton')} onPress={() => setShowParseModal(true)} />
          )}
        </View>

        <OrderedFields onMove={moveIngredient} disabled={saving}>
        {ingredients.map((ing, idx) => (
          <IngredientEditorRow key={ing.key} row={ing} index={idx} count={ingredients.length}
            label={t('recipeEdit.ingredientActions', { number: idx + 1 })} onMove={to => moveIngredient(ing.key, to)}>
            {ing.title !== undefined && (
              <TextInput keyboardAppearance={theme}
                style={styles.sectionTitleInput}
                value={ing.title}
                onChangeText={title =>
                  setIngredients(prev => prev.map(i => i.key === ing.key ? { ...i, title } : i))
                }
                placeholder={t('recipeEdit.sectionTitlePlaceholder')}
                accessibilityLabel={t('recipeEdit.sectionTitlePlaceholder')}
                placeholderTextColor={colors.textDisabled}
              />
            )}
            <IngredientFields value={ingredientFields(ing)} index={idx}
              actions={<ActionButton compact appearance="plain" icon="more" label={t('recipeEdit.ingredientActions', { number: idx + 1 })}
                onPress={() => Alert.alert(t('recipeEdit.ingredientName'), undefined, [
                  { text: t('common.toggleSection'), onPress: () => setIngredients(prev => prev.map(row => row.key === ing.key
                    ? { ...row, title: row.title === undefined ? '' : undefined } : row)) },
                  { text: t('common.remove'), style: 'destructive', onPress: () => setIngredients(prev => prev.filter(row => row.key !== ing.key)) },
                  { text: t('common.cancel'), style: 'cancel' },
                ], { presentation: 'menu', cancelable: true })} />}
              onChange={patch => setIngredients(prev => prev.map(row => row.key === ing.key ? editIngredientFields(row, patch) : row))} />
          </IngredientEditorRow>
        ))}
        </OrderedFields>

        <AddBtn
          label={t('recipeEdit.addIngredientButton')}
          onPress={() => setIngredients(prev => [...prev, { key: uid(), text: '' }])}
        />

        </View></Card>

        {/* ── Instructions ────────────────────────────────── */}
        <Card><View style={styles.group}>
        <SectionLabel title={t('recipeEdit.instructionsLabel')} />

        <OrderedFields onMove={moveStep} disabled={saving || stepPhotoUploading !== null}>
        {steps.map((step, idx) => (
          <View key={step.key} style={[styles.stepBlock, idx > 0 && styles.divided]}>
            <View style={styles.stepHeader}>
              <View style={styles.stepNumber}>
                <Text style={styles.stepNumText}>{idx + 1}</Text>
              </View>
              <View style={styles.stepCopy}>
                {(step.title || editingTitle === step.key) ? (
                <TextInput keyboardAppearance={theme}
                  style={[styles.input, styles.stepTitleInput]}
                  value={step.title}
                  onChangeText={v =>
                    setSteps(prev => prev.map(s => s.key === step.key ? { ...s, title: v } : s))
                  }
                  placeholder={t('recipeEdit.stepTitlePlaceholder')}
                  accessibilityLabel={t('recipeEdit.stepTitlePlaceholder')}
                  placeholderTextColor={colors.textDisabled}
                />
                ) : null}
              <TextInput keyboardAppearance={theme}
                style={[styles.input, styles.multiline, styles.stepBodyInput]}
                value={step.text}
                onChangeText={v =>
                  setSteps(prev => prev.map(s => s.key === step.key ? { ...s, text: v } : s))
                }
                placeholder={t('recipeEdit.stepBodyPlaceholder')}
                accessibilityLabel={t('recipeEdit.stepBodyPlaceholder')}
                placeholderTextColor={colors.textDisabled}
                multiline
                scrollEnabled={false}
                textAlignVertical="top"
              />
                {(step.images ?? []).length > 0 ? <View style={styles.stepPhotos}>
                  {(step.images ?? []).map((image, index) => <View key={`${index}:${image.raw}`} style={styles.stepPhotoTile}>
                    <StepPhoto src={image.src} style={styles.stepPhotoThumb} label={t('cookMode.stepPhoto', { count: idx + 1 })} />
                    <TouchableOpacity style={styles.stepPhotoRemove} accessibilityRole="button"
                      accessibilityLabel={t('recipeEdit.removeStepPhoto', { count: idx + 1 })}
                      onPress={() => setSteps(prev => prev.map(s => s.key === step.key ? { ...s, images: (s.images ?? []).filter((_, i) => i !== index) } : s))}>
                      <View style={styles.stepPhotoRemoveDot}><AppIcon name="x" size={16} color={colors.onPhoto} /></View>
                    </TouchableOpacity>
                  </View>)}
                </View> : null}
              </View>
              <View>
              <ActionButton compact appearance="plain" icon="image-plus" label={t('recipeEdit.addStepPhoto', { count: idx + 1 })}
                loading={stepPhotoUploading === step.key} disabled={stepPhotoUploading !== null || !recipe}
                onPress={() => { void handleAddStepPhoto(step.key, fileName => addStepImage(step.key, fileName), generation.ready ? () => drawStep(step) : undefined); }} />
                <EditorGrip index={idx} count={steps.length} label={t('cookMode.stepLabel', { count: idx + 1 })}
                  onMove={to => moveStep(step.key, to)} onTitle={() => setEditingTitle(step.key)}
                  onRemove={() => setSteps(prev => prev.filter(item => item.key !== step.key))} />
              </View>
            </View>
          </View>
        ))}
        </OrderedFields>

        <AddBtn
          label={t('recipeEdit.addStepButton')}
          onPress={() => setSteps(prev => [...prev, { key: uid(), title: '', text: '' }])}
        />

        </View></Card>

        {/* ── Notes ───────────────────────────────────────── */}
        <Card><View style={styles.group}>
        <SectionLabel title={t('recipeEdit.notesLabel')} />

        {notes.map(note => (
          <View key={note.key} style={styles.noteBlock}>
            <View style={styles.noteHeader}>
              <TextInput keyboardAppearance={theme}
                style={[styles.input, styles.noteTitleInput]}
                value={note.title}
                onChangeText={v =>
                  setNotes(prev => prev.map(n => n.key === note.key ? { ...n, title: v } : n))
                }
                placeholder={t('recipeEdit.noteTitlePlaceholder')}
                accessibilityLabel={t('recipeEdit.noteTitlePlaceholder')}
                placeholderTextColor={colors.textDisabled}
              />
              <ActionButton compact appearance="plain" icon="x" tone="danger" label={t('common.remove')}
                onPress={() => setNotes(prev => prev.filter(item => item.key !== note.key))} />
            </View>
            <TextInput keyboardAppearance={theme}
              style={[styles.input, styles.multiline]}
              value={note.text}
              onChangeText={v =>
                setNotes(prev => prev.map(n => n.key === note.key ? { ...n, text: v } : n))
              }
              placeholder={t('recipeEdit.noteBodyPlaceholder')}
              accessibilityLabel={t('recipeEdit.noteBodyPlaceholder')}
              placeholderTextColor={colors.textDisabled}
              multiline
              scrollEnabled={false}
              textAlignVertical="top"
            />
          </View>
        ))}

        <AddBtn
          label={t('recipeEdit.addNoteButton')}
          onPress={() => setNotes(prev => [...prev, { key: uid(), title: '', text: '' }])}
        />

        </View></Card>

        {/* ── Tags ────────────────────────────────────────── */}
        <Card><View style={styles.group}>
        <View style={styles.optionsSection}>
          <View style={sectionStyles.headerRow}>
            <SectionLabel title={t('recipeEdit.tagsLabel')} />
            <ActionButton compact appearance="plain" icon="plus" label={t('recipeEdit.addTag')}
              disabled={saving || optionsLoading.tags || optionsError.tags} onPress={() => setClassificationKind('tags')} />
          </View>
          {optionsLoading.tags && !tagChoices.length && <DelayedSpinner color={colors.primary} />}
          {optionsError.tags && <View style={styles.optionsSection}>
            <Text accessibilityRole="alert" style={styles.errorText}>{t('recipeEdit.tagsLoadError')}</Text>
            <ActionButton icon="refresh" label={t('common.retry')}
              accessibilityLabel={`${t('recipeEdit.tagsLabel')}: ${t('common.retry')}`}
              onPress={() => { void loadClassificationOptions('tags'); }} />
          </View>}
          {!optionsLoading.tags && !optionsError.tags && tagChoices.length === 0
            && <Text style={styles.emptyText}>{t('recipeEdit.noTags')}</Text>}
          {/* The recipe's own tags first, each with a cross that removes it from this recipe;
              the others below are offered to add. The tag itself stays in Mealie. */}
          {tagChoices.length > 0 && <>
            {selectedTags.length > 0 ? <View style={styles.chipRow}>
              {selectedTags.map(tag => (
                <ActionButton key={tag.slug} label={categoryLabel(tag.name, t)} selected icon="x" iconAfter disabled={saving}
                  accessibilityLabel={t('recipeEdit.removeTag', { name: categoryLabel(tag.name, t) })}
                  leading={<AppIcon name={categoryMealIcon(tag.name) ?? 'tag'} size={21} color={colors.accentIcon} />}
                  onPress={() => setSelectedTags(prev => prev.filter(sel => sel.slug !== tag.slug))} />
              ))}
            </View> : <Text style={styles.emptyText}>{t('recipeEdit.noSelectedTags')}</Text>}
            {tagChoices.some(tag => !selectedTags.some(sel => sel.slug === tag.slug)) && <>
              <Text style={styles.tagGroupLabel}>{t('recipeEdit.availableTags')}</Text>
              <View style={styles.chipRow}>
                {tagChoices.filter(tag => !selectedTags.some(sel => sel.slug === tag.slug)).map(tag => (
                  <ToggleChip key={tag.slug} active={false} label={categoryLabel(tag.name, t)} icon={categoryMealIcon(tag.name) ?? 'tag'} disabled={saving}
                    accessibilityLabel={t('recipeEdit.addExistingTag', { name: categoryLabel(tag.name, t) })}
                    onPress={() => setSelectedTags(prev => prev.some(sel => sel.slug === tag.slug) ? prev : [...prev, tag])} />
                ))}
              </View>
            </>}
          </>}
        </View>

        </View></Card>

        {/* ── Attachments ─────────────────────────────────── */}
        <Card><View style={styles.group}>
          {recipe && recipe.assets.length > 0 ? (
            <RecipeAttachments key={recipe.id} recipeId={recipe.id} assets={recipe.assets} />
          ) : <SectionLabel title={t('recipeEdit.attachmentsLabel')} />}
          <ActionButton icon="paperclip" label={t('recipeDetail.addAttachmentButton')} onPress={handleAddAttachment} loading={attachmentUploading} />
        </View></Card>

        <View style={{ marginTop: spacing.xxl }}>
          <ActionButton icon="trash" tone="danger" label={t('recipeDetail.deleteRecipeButton')}
            loading={deleting} disabled={!recipe || saving || imageUploading || attachmentUploading} onPress={handleDelete} />
        </View>
        <View style={{ height: spacing.xxl }} />
      </DragScrollView>

      {previewTarget && preview && !showParseModal && <GeneratedPhotoPreview
        photo={preview}
        label={previewTarget === 'dish' ? name || route.params.name
          : t('cookMode.stepPhoto', { count: steps.findIndex(step => step.key === previewTarget) + 1 })}
        uploading={previewTarget === 'dish' ? imageUploading : stepPhotoUploading === previewTarget}
        onUse={() => { void (previewTarget === 'dish' ? useDrawnDish() : useDrawnStep(previewTarget)); }}
        onRegenerate={() => photos.redraw(previewTarget)}
        onDiscard={() => photos.discard(previewTarget)} />}

      {classificationKind && <ClassificationCreateDialog key={`${editScope}:${classificationKind}`} kind={classificationKind}
        isCurrent={() => editorMounted.current && currentEditScope.current === editScope}
        onCreated={handleClassificationAdded} onClose={() => setClassificationKind(null)} />}

      <IngredientParseReviewModal
        visible={showParseModal}
        ingredientLines={ingredients.map(i => i.text).filter(text => text.trim())}
        onCancel={() => setShowParseModal(false)}
        onComplete={(result, sourceIndices) => {
          setIngredients(previous => applyParsedIngredients(previous, result, sourceIndices, uid));
          setShowParseModal(false);
        }}
      />
    </KeyboardAvoidingView>
  );
}

const createSectionStyles = (colors: ThemeColors) => StyleSheet.create({
  label: { flexShrink: 1, fontSize: typography.size.xl, fontWeight: typography.weight.bold,
    color: colors.textPrimary, marginBottom: 2 },
  headerRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
});

const createPhotoStyles = (colors: ThemeColors) => StyleSheet.create({
  container: { width: '100%', height: 200, borderRadius: corners.card, overflow: 'hidden',
    backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  image: { width: '100%', height: '100%' },
  changeBadge: { position: 'absolute', right: 12, bottom: 12, flexDirection: 'row', alignItems: 'center', gap: 6,
    paddingHorizontal: 12, paddingVertical: 8, borderRadius: 999, backgroundColor: 'rgba(0,0,0,0.55)' },
  changeBadgeText: { fontSize: 14, fontWeight: '600', color: '#FFFFFF' },
  placeholder: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 8 },
  placeholderText: { fontSize: typography.size.md, color: colors.textSecondary, fontWeight: typography.weight.medium },
  uploadOverlay: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0,
    backgroundColor: 'rgba(0,0,0,0.4)', alignItems: 'center', justifyContent: 'center' },
});

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  scroll: { flex: 1 },
  opening: { padding: layout.screenInset, gap: layout.cardGap },
  openingName: { fontSize: typography.size.xl, color: colors.textPrimary, fontWeight: '600' },
  scrollContent: { paddingHorizontal: layout.screenInset, gap: layout.cardGap },
  group: { padding: 16, gap: 12 },
  field: { gap: 2 },
  divided: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border, paddingTop: 12 },
  label: { fontSize: typography.size.sm, fontWeight: '600', color: colors.textSecondary },
  input: { paddingHorizontal: 0, paddingVertical: 6, minHeight: 44, fontSize: 17, lineHeight: 24, color: colors.textPrimary },
  multiline: { minHeight: 64 },
  timeRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  timeField: { flexGrow: 1, flexBasis: 78, padding: 10, borderRadius: 16, backgroundColor: colors.surface },
  nutrient: { flexBasis: '46%' },
  numberInput: { fontSize: 19, fontWeight: '600', paddingVertical: 2 },
  estimateAction: { alignSelf: 'flex-start' },
  sectionTitleInput: { paddingVertical: 10, minHeight: 44, fontSize: 16, fontWeight: '600', color: colors.textPrimary },
  stepBlock: { gap: 10, paddingVertical: 8, backgroundColor: colors.sand },
  stepHeader: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  stepNumber: { minWidth: 30, minHeight: 30, marginTop: 4, paddingHorizontal: 4, alignItems: 'center', justifyContent: 'center', borderRadius: 20, backgroundColor: colors.surface },
  stepNumText: { fontSize: typography.size.sm, fontWeight: '600', color: colors.textPrimary },
  stepCopy: { flex: 1, minWidth: 0 },
  stepTitleInput: { fontWeight: '600' },
  stepBodyInput: { minHeight: 48 },
  add: { minHeight: 48, justifyContent: 'center' },
  addLabel: { fontSize: 17, fontWeight: '600', color: colors.accentText },
  stepPhotos: { gap: 8, marginTop: 6 },
  stepPhotoTile: { width: '100%', maxWidth: 420 },
  stepPhotoThumb: { width: '100%', aspectRatio: 3 / 2 },
  stepPhotoRemove: { position: 'absolute', top: 0, right: 0, width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  stepPhotoRemoveDot: { width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.55)' },
  noteBlock: { gap: 12 },
  noteHeader: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  noteTitleInput: { flex: 1, minWidth: 0 },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  tagGroupLabel: { color: colors.textSecondary, fontSize: typography.size.sm, fontWeight: typography.weight.semibold, marginTop: 4 },
  optionsSection: { gap: layout.cardGap },
  errorText: { color: colors.error, fontSize: typography.size.md },
  emptyText: { color: colors.textDisabled, fontSize: typography.size.md, textAlign: 'center', paddingVertical: 16 },
});
