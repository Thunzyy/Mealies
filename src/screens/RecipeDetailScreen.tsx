import { compactDuration } from '../lib/compactDuration';
import DelayedSpinner from '../components/DelayedSpinner';
import CataloguePhoto from '../components/CataloguePhoto';
import { ingredientPresentation } from '../lib/ingredientPresentation';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { shoppingPreferenceKey } from '../lib/shoppingPreference';
import RecipeNoteContent from '../components/RecipeNoteContent';
import RecipeFooter from '../components/RecipeFooter';
import PortionDialog from '../components/PortionDialog';
import RecipeDeclaredNutrition from '../components/RecipeDeclaredNutrition';
import AppIcon from '../components/AppIcon';
import { StarRating } from '../components/norish/StarRating';
import ActionButton from '../components/ActionButton';
import AppCard from '../components/AppCard';
import RecipeIngredients from '../components/RecipeIngredients';
import RecipeHeaderSummary from '../components/RecipeHeaderSummary';
import RecipePlanDialog from '../components/RecipePlanDialog';
import AppModal from '../components/AppModal';
import AppSheet from '../components/AppSheet';
import { Card, CardRow } from '../components/norish/Card';
import { Stepper } from '../components/norish/Stepper';
import { Tick } from '../components/norish/Checkmark';
import { IconButton } from '../components/norish/IconButton';
import { PillButton } from '../components/norish/PillButton';
import { AppAlert as Alert } from '../lib/appAlert';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator, Image, Platform, Pressable, ScrollView, Share,
  StyleSheet, Text, TouchableOpacity, View,
} from 'react-native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { RouteProp, type NavigationProp, useIsFocused, usePreventRemove } from '@react-navigation/native';
import { useFocusEffectBesideSheets } from '../navigation/sheetFocus';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useBottomTabBarHeight } from '@react-navigation/bottom-tabs';
import { useTabBarScroll } from '../navigation/tabBarMinimize';
import * as Print from 'expo-print';
import { useTranslation } from 'react-i18next';
import { successHaptic } from '../lib/successHaptic';
import i18n from '../i18n';
import { useAuth } from '../context/AuthContext';
import { actorFromUser, ShoppingAttributionError } from '../lib/shoppingCollaboration';
import { useFavorites } from '../context/FavoritesContext';
import { useRecipeMedia } from '../hooks/useRecipeMedia';
import { authenticatedAsset } from '../lib/browserTransport';
import { useAuthenticatedImage } from '../hooks/useAuthenticatedImage';
import { api, recipeImageUrl } from '../lib/mealieApi';
import { getRecipeRevision } from '../lib/recipeChanges';
import { shoppingMergeBlockKey, shoppingMutationGateFor } from '../lib/shoppingMerge';
import RecipeAttachments from '../components/RecipeAttachments';
import StepPhoto from '../components/StepPhoto';
import { splitStepMedia } from '../lib/stepMedia';
import { promptSaveOrShare } from '../lib/saveFile';
import { escapeHtml, recipePdfIngredients } from '../lib/recipePdf';
import CookModeModal, { type CookTimerSnapshot } from '../components/CookModeModal';
import { categoryLabel, categoryMealIcon } from '../lib/categoryLabel';
import { formatCountdown } from '../lib/countdown';
import { displayCookTime, estimateCookMinutes, estimatePrepMinutes, formatTimeText } from '../lib/timeEstimate';
import { headerCalories } from '../lib/recipeNutrition';
import PrepCookBar from '../components/PrepCookBar';
import HeroFade from '../components/HeroFade';
import { formatQuantity, usesFractions } from '../lib/quantityFormat';
import {
  convertToMetric, convertInstructionTemperatures, scaleFreeformIngredientText,
  getUnitSystemPreference,
} from '../lib/unitConversion';
import type { UnitSystemPreference } from '../lib/unitConversion';
import { type ThemeColors, useThemedStyles, useTheme, groupedRow, screenTitle, corners, layout, spacing, typography } from '../theme';
import type { Recipe, RecipeIngredient, RecipeShareToken, ShoppingList } from '../types';
import type { MainTabParams, RecipesStackParams } from '../navigation/RootNavigator';

type Props = {
  navigation: NativeStackNavigationProp<RecipesStackParams, 'RecipeDetail'>;
  route: RouteProp<RecipesStackParams, 'RecipeDetail'>;
};

function formatQty(qty: number, unitLabel?: string): string {
  return formatQuantity(qty, { fractions: usesFractions(unitLabel) });
}

function buildRecipePdfHtml(recipe: Recipe, imageTag: string): string {
  const ingredients = recipePdfIngredients(recipe.recipeIngredient);
  const steps = recipe.recipeInstructions
    .map((step, i) => `<li><strong>${i + 1}.</strong> ${step.title ? `<strong>${escapeHtml(step.title)}</strong> — ` : ''}${escapeHtml(step.text)}</li>`)
    .join('');
  const notes = recipe.notes
    .map(n => `<div class="note">${n.title ? `<strong>${escapeHtml(n.title)}</strong><br/>` : ''}${escapeHtml(n.text)}</div>`)
    .join('');
  const prepTime = formatTimeText(recipe.prepTime);
  const cookTime = displayCookTime(recipe);
  const totalTime = formatTimeText(recipe.totalTime);
  const meta = [
    prepTime ? escapeHtml(i18n.t('time.prepLabel', { time: prepTime })) : '',
    cookTime ? escapeHtml(i18n.t('time.cookLabel', { time: cookTime })) : '',
    totalTime ? escapeHtml(i18n.t('recipeDetail.pdfTotalLabel', { time: totalTime })) : '',
    recipe.recipeYield ? escapeHtml(i18n.t('recipeDetail.pdfYieldLabel', { value: recipe.recipeYield })) : '',
    recipe.recipeServings ? escapeHtml(i18n.t('recipeDetail.pdfServesLabel', { count: formatQty(recipe.recipeServings) })) : '',
  ].filter(Boolean).join(' &nbsp;·&nbsp; ');

  return `
    <html>
      <head>
        <meta charset="utf-8" />
        <style>
          body { font-family: -apple-system, Helvetica, Arial, sans-serif; color: #1a1a1a; padding: 24px; }
          h1 { font-size: 24px; margin-bottom: 4px; }
          .meta { color: #555; font-size: 13px; margin-bottom: 16px; }
          .description { margin-bottom: 16px; }
          h2 { font-size: 16px; border-bottom: 1px solid #ddd; padding-bottom: 4px; margin-top: 24px; }
          li { margin-bottom: 6px; line-height: 1.4; }
          .note { background: #f5f5f5; padding: 10px; border-radius: 6px; margin-bottom: 8px; }
        </style>
      </head>
      <body>
        ${imageTag}
        <h1>${escapeHtml(recipe.name ?? '')}</h1>
        ${meta ? `<div class="meta">${meta}</div>` : ''}
        ${recipe.description ? `<div class="description">${escapeHtml(recipe.description)}</div>` : ''}
        ${ingredients ? `<h2>${escapeHtml(i18n.t('recipeDetail.pdfIngredientsHeader'))}</h2><ul>${ingredients}</ul>` : ''}
        ${steps ? `<h2>${escapeHtml(i18n.t('recipeDetail.pdfInstructionsHeader'))}</h2><ol style="list-style:none;padding-left:0;">${steps}</ol>` : ''}
        ${notes ? `<h2>${escapeHtml(i18n.t('recipeDetail.pdfNotesHeader'))}</h2>${notes}` : ''}
      </body>
    </html>
  `;
}

// Changes made elsewhere (Mealie web, another phone) show up on a return after this delay.
const RECIPE_RECHECK_MS = 5 * 60 * 1000;

export default function RecipeDetailScreen({ navigation, route }: Props) {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const shareStyles = useThemedStyles(createShareStyles);
  const listPickerStyles = useThemedStyles(createListPickerStyles);
  const { t, i18n: i18nInstance } = useTranslation();
  const insets = useSafeAreaInsets();
  const tabBarHeight = useBottomTabBarHeight();
  const onTabBarScroll = useTabBarScroll();
  const [showPlanPicker, setShowPlanPicker] = useState(false);
  const [favoriteSaving, setFavoriteSaving] = useState(false);
  const favoriteWrite = useRef(false);
  const screenMounted = useRef(true);
  useEffect(() => { screenMounted.current = true; return () => { screenMounted.current = false; }; }, []);
  const [showStickyHeader, setShowStickyHeader] = useState(false);
  const [checkedIngredients, setCheckedIngredients] = useState<Set<number>>(new Set());
  // Completed preparation steps: local UI state only, never written to Mealie.
  const [doneSteps, setDoneSteps] = useState<Set<number>>(new Set());
  const toggleStep = (index: number) => setDoneSteps(previous => {
    const next = new Set(previous);
    if (next.has(index)) next.delete(index); else next.add(index);
    return next;
  });
  const setStepDone = (index: number, done: boolean) => setDoneSteps(previous => {
    if (previous.has(index) === done) return previous;
    const next = new Set(previous);
    if (done) next.add(index); else next.delete(index);
    return next;
  });
  const { slug, name } = route.params;
  const { serverUrl, token, user } = useAuth();
  const shoppingAccount = JSON.stringify([serverUrl, user?.id]);
  const shoppingAccountRef = useRef(shoppingAccount);
  shoppingAccountRef.current = shoppingAccount;
  useEffect(() => () => { shoppingAccountRef.current = ''; }, []);
  const shoppingRequestScope = { serverUrl, token, isCurrent: () => shoppingAccountRef.current === shoppingAccount };
  const { isFavorite, isFavoriteSaving, toggleFavorite } = useFavorites();
  const [initial] = useState(() => api.peekRecipe(slug));
  const [recipe, setRecipe] = useState<Recipe | null>(initial?.recipe ?? null);
  const preview = recipe ?? api.previewRecipe(slug);
  const shownRecipe = useRef<Recipe | null>(null);
  shownRecipe.current = recipe;
  const loadedSlug = useRef<string | null>(initial ? slug : null);
  // Recipe revision and time of the last read of the shown recipe.
  const recipeChecked = useRef<{ slug: string; revision: number; at: number } | null>(initial ? { slug, at: initial.at, revision: initial.revision } : null);
  const protectedImage = useAuthenticatedImage(preview?.image && serverUrl ? recipeImageUrl(serverUrl, preview.id, preview.image, 'min') : undefined, token);
  const [loading, setLoading] = useState(!initial);
  const [error, setError] = useState<string | null>(null);
  const {
    imageUploading, imgError, setImgError,
  } = useRecipeMedia(
    slug,
    image => setRecipe(prev => prev ? { ...prev, image } : prev),
    asset => setRecipe(prev => prev ? { ...prev, assets: [...prev.assets, asset] } : prev),
  );
  const [unitSystem, setUnitSystem] = useState<UnitSystemPreference>('original');

  const [servings, setServings] = useState(1);
  const [showPortions, setShowPortions] = useState(false);
  const [originalServings, setOriginalServings] = useState(initial?.recipe.recipeServings || initial?.recipe.recipeYieldQuantity || 1);

  const [rating, setRating] = useState<number | null>(null);
  const [ratingLoading, setRatingLoading] = useState(true);
  const [ratingSaving, setRatingSaving] = useState(false);
  const [ratingError, setRatingError] = useState(false);
  const [ratingHttpStatus, setRatingHttpStatus] = useState<number | null>(null);
  const ratingWrite = useRef(false);
  const ratingGeneration = useRef(0);
  useEffect(() => () => { ratingGeneration.current += 1; }, []);

  const [showActions, setShowActions] = useState(false);
  const pendingAction = useRef<(() => void) | null>(null);
  const [showShareModal, setShowShareModal] = useState(false);
  const [shareTokens, setShareTokens] = useState<RecipeShareToken[]>([]);
  const [shareTokensLoading, setShareTokensLoading] = useState(false);
  const [shareTokensError, setShareTokensError] = useState(false);
  const shareRead = useRef({ generation: 0, visible: false, pending: false, ready: false });
  const shareWrite = useRef(false);
  const [creatingToken, setCreatingToken] = useState(false);
  const [deletingTokenId, setDeletingTokenId] = useState<string | null>(null);
  const [exportingPdf, setExportingPdf] = useState(false);

  const [showListPicker, setShowListPicker] = useState(false);
  const [shoppingDestination, setShoppingDestination] = useState<ShoppingList | null>(null);
  const [shoppingServings, setShoppingServings] = useState(1);
  const [shoppingIngredients, setShoppingIngredients] = useState<Set<number>>(new Set());
  const [shoppingDefaultWarning, setShoppingDefaultWarning] = useState(false);
  const [shoppingLists, setShoppingLists] = useState<ShoppingList[]>([]);
  const [listPickerLoading, setListPickerLoading] = useState(false);
  const [listPickerError, setListPickerError] = useState(false);
  const listRead = useRef({ generation: 0, visible: false, pending: false, ready: false });
  const [addingToListId, setAddingToListId] = useState<string | null>(null);
  const addToListPhase = useRef<'sending' | null>(null);
  const collectionScope = JSON.stringify([shoppingAccount, slug, recipe?.id]);
  const collectionScopeRef = useRef(collectionScope);
  collectionScopeRef.current = collectionScope;
  useEffect(() => {
    pendingAction.current = null;
    setShowActions(false);
    // A different recipe/account must never inherit another window's read.
    for (const read of [shareRead.current, listRead.current]) {
      read.generation += 1;
      read.visible = false;
      read.pending = false;
      read.ready = false;
    }
    setShowShareModal(false);
    setShareTokens([]);
    setShareTokensLoading(false);
    setShareTokensError(false);
    setShowListPicker(false);
    setShoppingLists([]);
    setShoppingDestination(null);
    setShoppingIngredients(new Set());
    setListPickerLoading(false);
    setListPickerError(false);
  }, [collectionScope]);

  const [showCookMode, setShowCookMode] = useState(false);
  const [cookStartStep, setCookStartStep] = useState<number | undefined>();
  const [openTimer, setOpenTimer] = useState(false);
  const [timerSnapshot, setTimerSnapshot] = useState<CookTimerSnapshot>({ status: 'idle', remainingSeconds: 0 });
  // Another tab or screen in front: the timer keeps its deadline but stops ticking until shown again.
  const focused = useIsFocused();
  // UIKit must finish dismissing the menu before another native window can open.
  const finishAction = useCallback(() => {
    const run = pendingAction.current;
    pendingAction.current = null;
    run?.();
  }, []);
  useEffect(() => {
    if (!showActions && Platform.OS !== 'ios') finishAction();
  }, [showActions, finishAction]);
  const recipeDeleted = useRef(false);
  // Leaving through the confirmation (or after deletion) drops the timer and its alarm.
  const abandonTimer = useRef(false);
  const timerNeedsAttention = timerSnapshot.status === 'running' || timerSnapshot.status === 'paused';
  const returnTab = route.params.returnTo;
  usePreventRemove(timerNeedsAttention || !!returnTab, ({ data }) => {
    const leaveRecipe = () => {
      abandonTimer.current = true;
      const tabs = navigation.getParent<NavigationProp<MainTabParams>>();
      navigation.dispatch(data.action);
      if (returnTab && (data.action.type === 'GO_BACK' || data.action.type === 'POP')) tabs?.navigate(returnTab);
    };
    // Deletion already has its own confirmation. A completed deletion must
    // always leave the now-invalid recipe screen, even with a running timer.
    if (recipeDeleted.current || !timerNeedsAttention) { leaveRecipe(); return; }
    Alert.alert(t('recipeDetail.leaveTimerTitle'), t('recipeDetail.leaveTimerMessage'), [
      { text: t('common.cancel'), style: 'cancel' },
      { text: t('recipeDetail.leaveTimerAction'), style: 'destructive', onPress: leaveRecipe },
    ]);
  });
  const openCooking = (timer = false, step?: number) => {
    setOpenTimer(timer);
    setCookStartStep(step);
    setShowCookMode(true);
  };
  // Today's planned meal can open guided cooking directly, once, after the recipe loads.
  const cookRequested = route.params.cook;
  useEffect(() => {
    if (!cookRequested || !recipe) return;
    navigation.setParams({ cook: undefined });
    openCooking();
  }, [cookRequested, recipe]); // eslint-disable-line react-hooks/exhaustive-deps
  const toggleIngredient = (index: number) => setCheckedIngredients(previous => {
    const next = new Set(previous);
    if (next.has(index)) next.delete(index); else next.add(index);
    return next;
  });

  const scale = servings / (originalServings || 1);

  // Shared by the Ingredients tab and Cook Mode, so both show the exact
  // same scaled/unit-converted text without recomputing it twice.
  //
  // Rebuilds each line fresh from its structured quantity/unit/food fields
  // instead of string-replacing inside the pre-existing display text —
  // matching how Mealie's own frontend scales ingredients. The old
  // string-replace approach silently did nothing whenever the stored
  // quantity's string form didn't exactly match what was embedded in the
  // display text (e.g. quantity 0.5 but text says "1/2").
  //
  // `quantity` is falsy-checked, not null-checked: Mealie defaults it to 0
  // (not null) when no structured amount was captured, same pattern as
  // recipeServings defaulting to 0. Treating 0 as "a real quantity to scale"
  // produced a bogus "0" prefix on every ingredient of an unstructured
  // recipe. For those, the actual amount is often only in `note` or
  // `originalText` — best-effort scale a leading number in that text
  // instead of leaving it static or showing it wrapped in a stray "(...)".
  const linesForScale = useCallback((scale: number) => {
    if (!recipe) return [];
    return recipe.recipeIngredient.map(ing => {
      // `disableAmount` never survives a save/reload round-trip (Mealie v3
      // removed the field server-side -- see the type definition), so
      // anything reaching this code is judged purely on whether it has a
      // real quantity to work with.
      if (!ing.quantity) {
        const structuredParts = [
          ing.unit?.abbreviation ?? ing.unit?.name ?? '',
          ing.food?.name ?? '',
        ].filter(Boolean);
        const rawText = ing.display ?? ing.originalText ?? (
          structuredParts.length > 0
            ? [...structuredParts, ing.note ? `(${ing.note})` : ''].filter(Boolean).join(' ')
            : (ing.note ?? '')
        );
        return scaleFreeformIngredientText(rawText, scale, unitSystem === 'metric');
      }

      const scaledQty = ing.quantity * scale;
      let unitLabel = ing.unit?.abbreviation || ing.unit?.name || '';
      let qtyText = formatQty(scaledQty, unitLabel);

      if (unitSystem === 'metric') {
        const converted = convertToMetric(scaledQty, ing.unit, ing.food?.name);
        if (converted) {
          qtyText = formatQty(converted.quantity, converted.unitLabel);
          unitLabel = converted.unitLabel;
        }
      }

      return [qtyText, unitLabel, ing.food?.name ?? '', ing.note ? `(${ing.note})` : '']
        .filter(Boolean).join(' ');
    });
  }, [recipe, unitSystem]);
  const ingredientDisplayLines = useMemo(() => linesForScale(scale), [linesForScale, scale]);
  const shoppingScale = shoppingServings / (originalServings || 1);
  const shoppingLines = useMemo(() => showListPicker ? linesForScale(shoppingScale) : [], [showListPicker, linesForScale, shoppingScale]);
  const allSelected = shoppingIngredients.size === shoppingLines.length;

  const cookModeSteps = useMemo(() => {
    if (!recipe) return [];
    return recipe.recipeInstructions.map(step => {
      const media = splitStepMedia(unitSystem === 'metric' ? convertInstructionTemperatures(step.text) : step.text);
      return { title: step.title, text: media.text, images: media.images.map(image => image.src), ingredientReferences: step.ingredientReferences };
    });
  }, [recipe, unitSystem]);

  const loadSequence = useRef(0);
  const loadPersonalRating = useCallback(async (recipeId: string) => {
    if (ratingWrite.current) return;
    const generation = ++ratingGeneration.current;
    setRatingLoading(true);
    setRatingError(false);
    setRatingHttpStatus(null);
    setRating(null);
    try {
      const personal = await api.getMyRating(recipeId);
      if (generation === ratingGeneration.current) setRating(personal.rating || null);
    } catch (error) {
      if (generation === ratingGeneration.current) {
        setRatingError(true);
        const status = error instanceof Error ? /^([1-5]\d{2}):/.exec(error.message)?.[1] : undefined;
        setRatingHttpStatus(status ? Number(status) : null);
      }
    } finally {
      if (generation === ratingGeneration.current) setRatingLoading(false);
    }
  }, []);

  const load = useCallback(async () => {
    // Coming back to a recipe already on screen (tab switch, back from Edit or a picker)
    // checks it quietly: no spinner, and portions, checked ingredients and the rating stay
    // as they are unless the recipe itself changed.
    const quiet = loadedSlug.current === slug && shownRecipe.current !== null;
    // Without a recipe write in this app (Edit, photo, rating…) and within a few minutes, the shown
    // recipe is kept as it is: switching tabs no longer re-reads the full recipe every time.
    const revision = getRecipeRevision();
    const startedAt = Date.now();
    const checked = recipeChecked.current;
    if (quiet && checked?.slug === slug && checked.revision === revision && startedAt - checked.at < RECIPE_RECHECK_MS) return;
    const sequence = ++loadSequence.current;
    if (!quiet) { setLoading(true); setError(null); }
    try {
      const data = await api.getRecipe(slug);
      if (!screenMounted.current || sequence !== loadSequence.current) return;
      recipeChecked.current = { slug, revision, at: startedAt };
      const previous = quiet ? shownRecipe.current : null;
      if (previous && JSON.stringify(previous) === JSON.stringify(data)) return;
      loadedSlug.current = slug;
      setRecipe(data);
      setError(null);
      if (!previous || JSON.stringify(previous.recipeIngredient) !== JSON.stringify(data.recipeIngredient)) {
        setCheckedIngredients(new Set());
      }
      // Matches Mealie's own scale-basis logic (RecipePageScale.vue): prefer
      // recipeServings, fall back to recipeYieldQuantity. recipeYield (the
      // freeform "8 jars, 0.5 pints each" text) is a display-only field and
      // was never a servings count.
      const base = data.recipeServings || data.recipeYieldQuantity || 1;
      setOriginalServings(base);
      if (!previous) setServings(1);
    } catch (e) {
      if (screenMounted.current && sequence === loadSequence.current && !quiet) setError(e instanceof Error ? e.message : t('recipeDetail.genericLoadError'));
    } finally {
      if (screenMounted.current && sequence === loadSequence.current && !quiet) setLoading(false);
    }
  }, [slug, t]);

  useEffect(() => {
    if (preview?.id) void loadPersonalRating(preview.id);
  }, [preview?.id, loadPersonalRating]);

  // A confirmed edit invalidates the revision, including when returning from Edit.
  useFocusEffectBesideSheets(useCallback(() => { load(); }, [load]));

  useEffect(() => { getUnitSystemPreference().then(setUnitSystem); }, []);

  const handleRate = async (star: number) => {
    if (!recipe || !user || ratingLoading || ratingError || ratingWrite.current) return;
    ratingWrite.current = true;
    setRatingSaving(true);
    const generation = ++ratingGeneration.current;
    const recipeId = recipe.id;
    const previousRating = rating;
    const newRating = star === rating ? null : star;
    setRating(newRating);
    try {
      await api.setMyRating(user.id, slug, newRating);
      if (generation === ratingGeneration.current) {
        // Refresh only the aggregate: reloading the detail would reset portions
        // and cooking state. A failed read does not undo a successful vote.
        try {
          const updated = await api.getRecipe(slug);
          if (generation === ratingGeneration.current) {
            setRecipe(previous => previous?.id === recipeId && updated.id === recipeId
              ? { ...previous, rating: updated.rating } : previous);
          }
        } catch {
          if (generation === ratingGeneration.current) {
            // Hide an obsolete average until the next successful detail load.
            setRecipe(previous => previous?.id === recipeId ? { ...previous, rating: undefined } : previous);
          }
        }
      }
    } catch (error) {
      if (generation === ratingGeneration.current) {
        setRating(previousRating);
        Alert.alert(t('recipeDetail.ratingSaveFailed'), error instanceof Error ? error.message : t('recipeDetail.ratingSaveFailed'));
      }
    } finally {
      ratingWrite.current = false;
      if (generation === ratingGeneration.current) setRatingSaving(false);
    }
  };

  const loadShareTokens = useCallback(async () => {
    const read = shareRead.current;
    if (!screenMounted.current || !recipe || !read.visible || read.pending || collectionScopeRef.current !== collectionScope) return;
    const generation = ++read.generation;
    const isCurrent = () => screenMounted.current && read.visible
      && generation === read.generation && collectionScopeRef.current === collectionScope;
    read.pending = true;
    read.ready = false;
    setShareTokensLoading(true);
    setShareTokensError(false);
    try {
      const tokens = await api.getShareTokens(recipe.id);
      if (isCurrent()) {
        setShareTokens(tokens);
        read.ready = true;
      }
    } catch {
      if (isCurrent()) setShareTokensError(true);
    } finally {
      if (isCurrent()) {
        read.pending = false;
        setShareTokensLoading(false);
      }
    }
  }, [recipe, collectionScope]);

  const openShareModal = () => {
    if (!screenMounted.current || !recipe || loadedSlug.current !== slug || shareRead.current.visible) return;
    shareRead.current.visible = true;
    setShowShareModal(true);
    void loadShareTokens();
  };

  const closeShareModal = () => {
    const read = shareRead.current;
    read.generation += 1;
    read.visible = false;
    read.pending = false;
    read.ready = false;
    setShowShareModal(false);
  };

  const shareTokenLink = (tokenId: string) =>
    `${serverUrl}/g/${user?.groupSlug ?? 'home'}/shared/r/${tokenId}`;

  const handleCreateShareToken = async () => {
    const read = shareRead.current;
    if (!screenMounted.current || !recipe || !read.visible || !read.ready || read.pending || shareWrite.current
      || collectionScopeRef.current !== collectionScope) return;
    const generation = read.generation;
    const isCurrent = () => screenMounted.current && read.visible
      && generation === read.generation && collectionScopeRef.current === collectionScope;
    shareWrite.current = true;
    setCreatingToken(true);
    try {
      const created = await api.createShareToken(recipe.id);
      if (isCurrent()) setShareTokens(prev => [...prev, created]);
    } catch (e) {
      if (isCurrent()) Alert.alert(t('common.error'), e instanceof Error ? e.message : t('recipeDetail.genericShareLinkError'));
    } finally {
      shareWrite.current = false;
      if (screenMounted.current) setCreatingToken(false);
    }
  };

  const handleShareToken = async (tokenId: string) => {
    try {
      await Share.share({
        title: recipe?.name,
        message: `${recipe?.name} — ${shareTokenLink(tokenId)}`,
      });
    } catch {}
  };

  const handleDeleteShareToken = async (tokenId: string) => {
    const read = shareRead.current;
    if (!screenMounted.current || !read.visible || !read.ready || read.pending || shareWrite.current
      || collectionScopeRef.current !== collectionScope) return;
    const generation = read.generation;
    const isCurrent = () => screenMounted.current && read.visible
      && generation === read.generation && collectionScopeRef.current === collectionScope;
    shareWrite.current = true;
    setDeletingTokenId(tokenId);
    try {
      await api.deleteShareToken(tokenId);
      if (isCurrent()) setShareTokens(prev => prev.filter(tok => tok.id !== tokenId));
    } catch (e) {
      if (isCurrent()) Alert.alert(t('common.error'), e instanceof Error ? e.message : t('recipeDetail.genericRemoveShareLinkError'));
    } finally {
      shareWrite.current = false;
      if (screenMounted.current) setDeletingTokenId(null);
    }
  };

  const handleExportPdf = async () => {
    if (!recipe) return;
    setExportingPdf(true);
    try {
      let imageTag = '';
      if (recipe.image) {
        try {
          const dataUri = await authenticatedAsset(recipeImageUrl(serverUrl, recipe.id, recipe.image), token);
          imageTag = `<img src="${dataUri}" style="width:100%;max-height:320px;object-fit:cover;border-radius:8px;margin-bottom:16px;" />`;
        } catch {
          // Image is a nice-to-have in the export — proceed without it if it fails to load.
        }
      }

      const html = buildRecipePdfHtml(recipe, imageTag);
      const { uri, base64 } = await Print.printToFileAsync({ html, base64: true });
      // Offers a real save-to-a-folder as well as sharing — a share sheet isn't
      // a download, and "export" that can only hand the file to another app is
      // a dead end if what you wanted was the PDF on your device.
      promptSaveOrShare(uri, `${recipe.slug}.pdf`, 'application/pdf', base64);
    } catch (e) {
      Alert.alert(t('recipeDetail.exportFailedTitle'), e instanceof Error ? e.message : t('recipeDetail.genericExportError'));
    } finally {
      setExportingPdf(false);
    }
  };

  const loadShoppingLists = async () => {
    const read = listRead.current;
    if (!screenMounted.current || !recipe || !read.visible || read.pending || collectionScopeRef.current !== collectionScope) return;
    const generation = ++read.generation;
    const isCurrent = () => screenMounted.current && read.visible
      && generation === read.generation && collectionScopeRef.current === collectionScope;
    read.pending = true;
    read.ready = false;
    setListPickerLoading(true);
    setListPickerError(false);
    try {
      const key = shoppingPreferenceKey(serverUrl, user?.id ?? '');
      const [data, savedId] = await Promise.all([
        api.getShoppingLists(),
        key ? AsyncStorage.getItem(key).catch(() => { if (isCurrent()) setShoppingDefaultWarning(true); return null; }) : Promise.resolve(null),
      ]);
      if (isCurrent()) {
        setShoppingDestination(data.items.find(list => list.id === savedId) ?? null);
        setShoppingLists(data.items);
        read.ready = true;
      }
    } catch {
      if (isCurrent()) setListPickerError(true);
    } finally {
      if (isCurrent()) {
        read.pending = false;
        setListPickerLoading(false);
      }
    }
  };

  const openListPicker = () => {
    // An add still sending from a sheet dragged away closes the picker when it ends: wait for it.
    if (!screenMounted.current || !recipe || loadedSlug.current !== slug || listRead.current.visible || addToListPhase.current !== null) return;
    listRead.current.visible = true;
    setShoppingDestination(null);
    setShoppingDefaultWarning(false);
    setShoppingServings(servings);
    setShoppingIngredients(new Set(recipe.recipeIngredient.map((_, index) => index)));
    setShowListPicker(true);
    void loadShoppingLists();
  };

  const closeListPicker = () => {
    const read = listRead.current;
    read.generation += 1;
    read.visible = false;
    read.pending = false;
    read.ready = false;
    setShowListPicker(false);
  };

  const handleAddToList = async (list: ShoppingList, ingredients?: RecipeIngredient[], withoutQuantities = false) => {
    if (!recipe || addToListPhase.current !== null || ingredients?.length === 0) return;
    if (!Number.isFinite(shoppingScale) || shoppingScale <= 0) return;
    // Both explicit add buttons share this synchronous guard against double taps.
    addToListPhase.current = 'sending';
    setAddingToListId(list.id);
    try {
      await shoppingMutationGateFor(shoppingMergeBlockKey(serverUrl, list.id)).run(
        () => api.addRecipesToShoppingList(list.id, [recipe.id], shoppingScale, user ? actorFromUser(user) : undefined, shoppingRequestScope, ingredients, withoutQuantities),
      );
      successHaptic();
      closeListPicker();
      Alert.alert(t('recipeDetail.addedTitle'), t('recipeDetail.addedToListMsg', {name: list.name}));
    } catch (e) {
      if (e instanceof ShoppingAttributionError) closeListPicker();
      Alert.alert(t('common.error'), e instanceof Error ? e.message : t('recipeDetail.genericAddToListError'));
    } finally {
      addToListPhase.current = null;
      setAddingToListId(null);
    }
  };

  const handleDelete = () => {
    Alert.alert(t('recipeDetail.deleteRecipeTitle'), t('recipeDetail.deleteRecipeMsg', { name }), [
      { text: t('common.cancel'), style: 'cancel' },
      {
        text: t('recipeDetail.delete'),
        style: 'destructive',
        onPress: async () => {
          try {
            await api.deleteRecipe(slug, name, recipe?.id);
            recipeDeleted.current = true;
            navigation.goBack();
          } catch (e) {
            Alert.alert(t('common.error'), e instanceof Error ? e.message : t('recipeDetail.genericDeleteRecipeError'));
          }
        },
      },
    ]);
  };

  const imgSrc = !imgError ? protectedImage : undefined;
  const hero = <>
    {preview?.image && !imgError ? <View style={styles.heroImage}>
      {imgSrc && <Image source={imgSrc} style={styles.heroImage} resizeMode="cover" fadeDuration={0} onError={() => setImgError(true)} />}
      <HeroFade />
    </View> : <View style={styles.heroPlaceholder}>
      <AppIcon name="utensils" size={64} />
      <HeroFade height={90} />
    </View>}
    <TouchableOpacity accessibilityRole="button" accessibilityLabel={t("common.back")} style={[styles.backButton, { top: insets.top + 12 }]} onPress={() => navigation.goBack()}>
      <AppIcon name="chevron-left" size={26} color={colors.onPhoto} />
    </TouchableOpacity>
  </>;

  // The aggregate recipe score is never a substitute for this user's vote.
  const shownRating = ratingLoading ? (preview?.id ? api.peekRating(preview.id) : undefined) : rating;
  const waitingForRating = shownRating === undefined;
  const heading = <>
    <Text accessibilityRole="header" style={styles.recipeHeading}>{preview?.name ?? name}</Text>
    {preview?.description ? <Text style={styles.description}>{preview.description}</Text> : null}

    <View style={styles.ratingSection}>
      {!!preview?.recipeCategory?.length && <View style={styles.categoryRow}>
        {preview.recipeCategory.map(category => {
          const icon = categoryMealIcon(category.name);
          return <View key={category.id} style={styles.category}>
            {icon && <AppIcon name={icon} size={16} color={colors.accentIcon} />}
            <Text style={styles.categoryText}>{categoryLabel(category.name, t)}</Text>
          </View>;
        })}
      </View>}
      <View style={[styles.ratingRow, waitingForRating && { opacity: 0 }]} accessibilityElementsHidden={waitingForRating}
        importantForAccessibility={waitingForRating ? 'no-hide-descendants' : 'auto'}>
        <StarRating value={shownRating ?? 0} onChange={handleRate} disabled={!recipe || ratingLoading || ratingError || ratingSaving}
          labelFor={star => t('common.ratingValue', { count: star })} />
        {ratingSaving && <ActivityIndicator color={colors.primary} accessibilityLabel={t('recipeDetail.personalRating')} />}
      </View>
      {recipe && ratingError && <View>
        <Text style={styles.errorText}>{t('recipeDetail.ratingLoadFailed')}{ratingHttpStatus ? ` (${ratingHttpStatus})` : ''}</Text>
        <ActionButton appearance="plain" icon="refresh" label={t('common.retry')} onPress={() => { void loadPersonalRating(recipe.id); }} />
      </View>}
    </View>
  </>;

  if (loading) {
    const duration = formatTimeText(preview?.totalTime);
    return <View style={styles.container}>
      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        {hero}
        <View style={styles.content}>
          {heading}
          <View accessibilityState={{ busy: true }} accessibilityLabel={t('common.loading')} style={styles.ratingSection}>
            {!!duration && <View style={styles.ratingRow}>
              <AppIcon name="clock" size={18} color={colors.accentIcon} />
              <Text style={styles.previewDuration}>{compactDuration(duration)}</Text>
            </View>}
          </View>
        </View>
      </ScrollView>
    </View>;
  }

  if (!recipe) {
    return (
      <View style={styles.centered}>
        <Text style={styles.errorText}>{error ?? t('recipeDetail.notFound')}</Text>
        <ActionButton icon="refresh" label={t('common.retry')} onPress={load} />
      </View>
    );
  }


  const favorite = isFavorite(recipe.id);
  const favoriteBusy = favoriteSaving || isFavoriteSaving(recipe.id);
  const prepTimeDisplay = formatTimeText(recipe.prepTime);
  const cookTimeDisplay = displayCookTime(recipe);
  const totalTimeDisplay = formatTimeText(recipe.totalTime);

  const handleFavorite = async () => {
    if (favoriteWrite.current || isFavoriteSaving(recipe.id)) return;
    favoriteWrite.current = true;
    setFavoriteSaving(true);
    try {
      const saved = await toggleFavorite(recipe.id, slug);
      if (!saved && screenMounted.current) Alert.alert(t('common.error'), t('recipeHeader.favoriteFailed'));
    } finally {
      favoriteWrite.current = false;
      if (screenMounted.current) setFavoriteSaving(false);
    }
  };

  const openActions = () => {
    setShowActions(true);
    // A long-open detail can outlive the session snapshot. Edit joins this read if still pending.
    if (!api.peekRecipe(slug)) void api.getRecipe(slug).catch(() => {});
  };
  const chooseAction = (action: () => void) => {
    if (!showActions || pendingAction.current) return;
    pendingAction.current = action;
    setShowActions(false);
  };

  const actions = [
    { icon: 'link', label: t('recipeDetail.share'), run: openShareModal },
    { icon: 'calendar', label: t('recipeHeader.plan'), run: () => setShowPlanPicker(true) },
    { icon: 'basket', label: t('recipeHeader.shop'), run: openListPicker },
    { icon: 'pencil', label: t('recipeDetail.edit'), run: () => navigation.navigate('RecipeEdit', { slug, name: recipe.name }) },
    { icon: 'download', label: t('recipeDetail.exportPdf'), run: handleExportPdf, disabled: exportingPdf },
    { icon: 'trash', label: t('recipeDetail.deleteRecipeButton'), run: handleDelete },
  ] as const;
  const headerActions = <View style={styles.actionCapsule}>
    <ActionButton compact appearance="onPhoto" icon="heart" selected={favorite}
      label={t(favorite ? 'recipeHeader.removeFavorite' : 'recipeHeader.addFavorite')}
      loading={favoriteBusy} onPress={() => { void handleFavorite(); }} />
    <ActionButton compact appearance="onPhoto" icon="more" label={t('recipeDetail.actionsTitle')} onPress={openActions} />
  </View>;
  const closeActions = () => setShowActions(false);

  return (
    <View style={styles.container}>
      <ScrollView contentContainerStyle={[styles.scroll, { paddingBottom: Math.max(insets.bottom, tabBarHeight) + 24 }]} showsVerticalScrollIndicator={false}
        onScroll={event => { onTabBarScroll(event); setShowStickyHeader(event.nativeEvent.contentOffset.y > 210); }} scrollEventThrottle={16}>
        {hero}
        {imageUploading && (
          <View style={styles.heroUploadOverlay}>
            <ActivityIndicator color={colors.onPhoto} size="large" />
          </View>
        )}

        <View style={[styles.photoActions, { top: insets.top + 12 }]}>
          {headerActions}
        </View>

        <View style={styles.content}>
          {error && <View style={styles.refreshError}><Text style={styles.errorText}>{error}</Text><ActionButton label={t('common.retry')} icon="refresh" onPress={load} /></View>}
          {heading}

          <RecipeHeaderSummary
            servings={formatQty(servings)}
            canDecreaseServings={servings > 1}
            onDecreaseServings={() => setServings(value => Math.max(1, value - 1))}
            onIncreaseServings={() => setServings(value => value + 1)}
            onEditServings={() => setShowPortions(true)}
            duration={totalTimeDisplay}
            lastMade={recipe.lastMade}
            calories={headerCalories(recipe.nutrition)}
            onCook={() => openCooking()}
            onPlan={() => setShowPlanPicker(true)}
            onShop={openListPicker}
          />
          {recipe.recipeYield ? <Text style={styles.metaHint}>{t('recipeDetail.pdfYieldLabel', { value: recipe.recipeYield })}</Text> : null}

          {/* Values saved in Mealie, for the page's portions; the local Ciqual estimate is offered in Edit recipe as a pre-fill. */}
          <RecipeDeclaredNutrition nutrition={recipe.nutrition} servings={servings}
            onDecreaseServings={() => setServings(value => Math.max(1, value - 1))}
            onIncreaseServings={() => setServings(value => value + 1)} />

          <PortionDialog visible={showPortions} servings={servings} onClose={() => setShowPortions(false)} onApply={setServings} />
          <RecipeIngredients
            ingredients={recipe.recipeIngredient}
            tools={recipe.tools}
            displayLines={ingredientDisplayLines}
            checkedIngredients={checkedIngredients}
            onToggleIngredient={toggleIngredient}
            onAddToShopping={openListPicker}
          />
            <AppCard style={styles.section}>
              <View style={styles.sectionHeader}>
                <Text accessibilityRole="header" style={[styles.sectionTitle, styles.prepTitle]}>{t('recipeDetail.preparationTitle')}</Text>
                {/* Timers start in step by step; a running one keeps its countdown beside the steps. */}
                {(timerSnapshot.status === 'running' || timerSnapshot.status === 'paused') && <ActionButton icon="clock" selected
                  label={formatCountdown(timerSnapshot.remainingSeconds)}
                  accessibilityLabel={`${t(timerSnapshot.status === 'paused' ? 'cookMode.timerPaused' : 'cookMode.timerRunning')} · ${formatCountdown(timerSnapshot.remainingSeconds)}`}
                  onPress={() => openCooking(true)} />}
                {recipe.recipeInstructions.length > 0 && <ActionButton icon="chef" label={t('recipeHeader.cook')} onPress={() => openCooking(false, 0)} />}
              </View>
              {/* Preparation and cooking as one bar split by their share of the time. */}
              <PrepCookBar prep={prepTimeDisplay} cook={cookTimeDisplay}
                prepMinutes={estimatePrepMinutes(recipe)} cookMinutes={estimateCookMinutes(recipe)} />
              {timerSnapshot.status === 'finished' && !showCookMode && <Text style={styles.timerComplete} accessibilityLiveRegion="polite">{t('cookMode.timerFinished')}</Text>}
              {recipe.recipeInstructions.length === 0 ? (
                <Text style={styles.emptyText}>{t('recipeDetail.noInstructions')}</Text>
              ) : recipe.recipeInstructions.map((step, i) => (
                <TouchableOpacity key={i} style={[styles.step, i === recipe.recipeInstructions.length - 1 && styles.lastStep]}
                  onPress={() => toggleStep(i)} onLongPress={() => openCooking(false, i)}
                  accessibilityRole="checkbox" accessibilityState={{ checked: doneSteps.has(i) }}
                  accessibilityLabel={[t('cookMode.stepLabel', { count: i + 1 }), step.title, cookModeSteps[i]?.text].filter(Boolean).join('. ')}
                  accessibilityActions={[{ name: 'longpress', label: t('recipeDetail.openStep', { count: i + 1 }) }]}
                  onAccessibilityAction={({ nativeEvent }) => {
                    if (nativeEvent.actionName === 'longpress') openCooking(false, i);
                  }}>
                  <View style={styles.stepNumber}>
                    {doneSteps.has(i) ? <Tick selected completion /> : <Text style={styles.stepNumberText}>{i + 1}</Text>}
                  </View>
                  <View style={styles.stepContent}>
                    {/* Recreate only the text on toggle. Android can otherwise retain the old decoration. */}
                    {step.title ? <Text key={`title-${doneSteps.has(i)}`} style={[styles.stepTitle, doneSteps.has(i) && styles.stepDoneText]}>{step.title}</Text> : null}
                    {cookModeSteps[i]?.text ? <Text key={`body-${doneSteps.has(i)}`} style={[styles.stepText, doneSteps.has(i) && styles.stepDoneText]}>
                      {cookModeSteps[i].text}
                    </Text> : null}
                    {(cookModeSteps[i]?.images ?? []).map((src, index) => <StepPhoto key={`${index}:${src}`} src={src}
                      style={styles.stepPhoto} label={t('cookMode.stepPhoto', { count: i + 1 })} />)}
                  </View>
                </TouchableOpacity>
              ))}
            </AppCard>

            <AppCard style={styles.section}>
              <Text accessibilityRole="header" style={styles.sectionTitle}>{t('recipeDetail.tabNotes')}</Text>
              {recipe.notes.length === 0 ? (
                <Text style={styles.emptyText}>{t('recipeDetail.noNotes')}</Text>
              ) : recipe.notes.map((note, i) => (
                <View key={i} style={[styles.note, i === recipe.notes.length - 1 && styles.lastStep]}>
                  {note.title ? <Text style={styles.noteTitle}>{note.title}</Text> : null}
                  <RecipeNoteContent text={note.text} />
                </View>
              ))}
            </AppCard>

          {recipe.assets.length > 0 && <AppCard>
            <RecipeAttachments key={recipe.id} recipeId={recipe.id} assets={recipe.assets} />
          </AppCard>}

          <RecipeFooter key={recipe.id} recipe={recipe}
            onOpenRecipe={target => { if (target.slug !== slug) navigation.push('RecipeDetail', { slug: target.slug, name: target.name }); }} />

        </View>
      </ScrollView>

      {showStickyHeader && <View style={[styles.stickyHeader, { paddingTop: insets.top + 4 }]}>
        <ActionButton compact appearance="plain" icon="chevron-left" label={t('common.back')} onPress={() => navigation.goBack()} />
        <Text accessibilityRole="header" style={styles.stickyTitle} numberOfLines={2}>{recipe.name}</Text>
        {headerActions}
      </View>}

      <AppModal visible={showActions} transparent statusBarTranslucent onRequestClose={closeActions} onDismiss={finishAction}>
        <Pressable style={StyleSheet.absoluteFill} onPress={closeActions} accessible={false} />
        <View pointerEvents="box-none" style={[styles.menuArea, {
          paddingTop: insets.top + (showStickyHeader ? 4 : 12), paddingBottom: insets.bottom + 12,
          paddingRight: insets.right + 14, paddingLeft: insets.left + 14,
        }]}>
          <ScrollView style={styles.actionMenu} showsVerticalScrollIndicator={false} contentContainerStyle={styles.actionList} bounces={false}
            accessibilityViewIsModal accessibilityLabel={t('recipeDetail.actionsTitle')} onAccessibilityEscape={closeActions}>
            {actions.map(action => {
              const disabled = 'disabled' in action && action.disabled;
              const color = disabled ? colors.textDisabled : action.icon === 'trash' ? colors.error : colors.textPrimary;
              return <TouchableOpacity key={action.icon} style={styles.actionRow} accessibilityRole="button"
                accessibilityLabel={action.label} accessibilityState={{ disabled }} disabled={disabled}
                onPress={() => chooseAction(action.run)}>
                <AppIcon name={action.icon} size={20} strokeWidth={1.8} color={color} />
                <Text style={[styles.actionLabel, { color }]}>{action.label}</Text>
              </TouchableOpacity>;
            })}
          </ScrollView>
        </View>
      </AppModal>

      <AppSheet visible={showShareModal} title={t('recipeDetail.shareModalTitle')} onClose={closeShareModal}>
        <ActionButton primary icon="share" label={t('recipeDetail.newShareLinkButton')} loading={creatingToken}
          disabled={shareTokensLoading || shareTokensError || deletingTokenId !== null} onPress={handleCreateShareToken} />
        {shareTokensLoading && <DelayedSpinner color={colors.primary} />}
        {shareTokensError && <View style={styles.refreshError}>
          <Text accessibilityRole="alert" style={styles.errorText}>{t('recipeDetail.shareLinksLoadError')}</Text>
          <ActionButton icon="refresh" label={t('common.retry')} onPress={() => { void loadShareTokens(); }} />
        </View>}
        {!shareTokensLoading && !shareTokensError && shareTokens.length === 0
          && <Text style={styles.emptyText}>{t('recipeDetail.noShareLinks')}</Text>}
        {/* As Norish's share links: one card, each link with its end date and its share and remove buttons. */}
        {shareTokens.length > 0 && <Card>
          {shareTokens.map((token, index) => <CardRow key={token.id} first={index === 0} labelLines={2} label={shareTokenLink(token.id)}
            hint={t('recipeDetail.expiresLabel', { date: new Date(token.expiresAt).toLocaleDateString(i18nInstance.language) })}>
            <View style={shareStyles.tokenActions}>
              <IconButton icon="share" label={t('recipeDetail.shareAction')} onPress={() => handleShareToken(token.id)} />
              <IconButton icon="trash" tone="danger" label={t('recipeDetail.removeAction')}
                busy={deletingTokenId === token.id} disabled={shareTokensLoading || shareTokensError || creatingToken || deletingTokenId !== null}
                onPress={() => handleDeleteShareToken(token.id)} />
            </View>
          </CardRow>)}
        </Card>}
      </AppSheet>

      {/* The list choice, then that list's ingredients. Close waits while an add is sending; a drag can still take
          the sheet away then, and the add reports its result in an alert. */}
      <AppSheet visible={showListPicker} expand title={t('recipeDetail.addToShoppingListModalTitle')} subtitle={recipe.name} busy={addingToListId !== null} onClose={closeListPicker}
        onBack={shoppingDestination ? () => { if (addToListPhase.current !== 'sending') setShoppingDestination(null); } : undefined}
        confirm={shoppingDestination && !listPickerLoading && !listPickerError ? { label: t('recipeDetail.confirmAddToListAction'),
          loading: addingToListId !== null, disabled: shoppingIngredients.size === 0,
          onPress: () => handleAddToList(shoppingDestination, recipe.recipeIngredient.filter((_, index) => shoppingIngredients.has(index))) } : undefined}>
        {shoppingDefaultWarning && <Text accessibilityRole="alert" style={styles.errorText}>{t('recipeDetail.defaultListReadError')}</Text>}
        {listPickerLoading ? <DelayedSpinner color={colors.primary} />
          : listPickerError ? <View style={styles.refreshError}>
            <Text accessibilityRole="alert" style={styles.errorText}>{t('recipeDetail.shoppingListsLoadError')}</Text>
            <ActionButton icon="refresh" label={t('common.retry')} onPress={() => { void loadShoppingLists(); }} />
          </View>
            : shoppingLists.length === 0 ? <Text style={styles.emptyText}>{t('recipeDetail.noShoppingLists')}</Text>
            : shoppingDestination ? <>
              <View style={listPickerStyles.cardHeading}>
                <Text style={listPickerStyles.listName}>{t('shopping.servings')}</Text>
                <Stepper decreaseLabel={t('common.decreaseServings')} increaseLabel={t('common.increaseServings')}
                  canDecrement={shoppingServings > 1 && addingToListId === null} canIncrement={addingToListId === null}
                  onDecrement={() => setShoppingServings(n => Math.max(1, n - 1))} onIncrement={() => setShoppingServings(n => n + 1)}>
                  <Text style={listPickerStyles.servings} accessibilityLiveRegion="polite">{formatQty(shoppingServings)}</Text>
                </Stepper>
              </View>
              <Card>
                <View style={listPickerStyles.selection}>
                  <View style={listPickerStyles.destination}>
                    <Text accessibilityRole="header" style={listPickerStyles.listName}>{shoppingDestination.name}</Text>
                    <Text style={listPickerStyles.count}>{t('shopping.toBuy')} · {shoppingIngredients.size} / {shoppingLines.length}</Text>
                  </View>
                  <PillButton label={t(allSelected ? 'shopping.deselectAll' : 'shopping.selectAll')} disabled={addingToListId !== null}
                    onPress={() => setShoppingIngredients(new Set(allSelected ? [] : shoppingLines.map((_, i) => i)))} />
                </View>
                {shoppingLines.map((line, index) => {
                  const ingredient = recipe.recipeIngredient[index];
                  const presentation = ingredientPresentation(ingredient, line);
                  const selected = shoppingIngredients.has(index);
                  return <CardRow key={index} chevron={false}
                    accessibilityRole="checkbox" accessibilityLabel={line} accessibilityState={{ checked: selected }}
                    disabled={addingToListId !== null}
                    media={<CataloguePhoto kind="food" size={40} name={ingredient.food?.name ?? presentation.name} foodId={ingredient.food?.id} />}
                    label={<Text style={[listPickerStyles.ingredientText, !selected && listPickerStyles.excluded]}>
                      {presentation.amount && <Text style={selected && listPickerStyles.amount}>{presentation.amount} </Text>}{presentation.name}
                    </Text>}
                    hint={presentation.note}
                    onPress={() => setShoppingIngredients(previous => { const next = new Set(previous); if (next.has(index)) next.delete(index); else next.add(index); return next; })}>
                    <Tick selected={selected} completion />
                  </CardRow>;
                })}
              </Card>
              <PillButton fill label={t('shopping.addWithoutQuantities')} disabled={addingToListId !== null || shoppingIngredients.size === 0}
                onPress={() => handleAddToList(shoppingDestination, recipe.recipeIngredient.filter((_, index) => shoppingIngredients.has(index)), true)} />
            </> : <Card>{shoppingLists.map((list, index) => <CardRow key={list.id} first={index === 0} icon="basket"
              label={list.name} busy={addingToListId === list.id} disabled={addingToListId !== null}
              onPress={() => setShoppingDestination(list)}>
              {addingToListId === list.id ? <ActivityIndicator color={colors.primary} /> : null}
            </CardRow>)}</Card>}
      </AppSheet>

      <RecipePlanDialog visible={showPlanPicker} onClose={() => setShowPlanPicker(false)} recipe={recipe} />

      <CookModeModal
        doneSteps={doneSteps}
        onSetStepDone={setStepDone}
        visible={showCookMode}
        onClose={() => setShowCookMode(false)}
        recipeName={recipe.name}
        recipeId={recipe.id}
        abandonTimerRef={abandonTimer}
        image={imgSrc ?? undefined}
        totalTime={recipe.totalTime}
        initialStep={cookStartStep}
        initialTimerOpen={openTimer}
        onTimerStateChange={setTimerSnapshot}
        statusShown={focused}
        steps={cookModeSteps}
        ingredientLines={ingredientDisplayLines.map((text, i) => {
          const ingredient = recipe.recipeIngredient[i];
          return {
            text, title: ingredient?.title ?? undefined, referenceId: ingredient?.referenceId ?? undefined,
            food: ingredient?.food?.name ?? undefined, foodId: ingredient?.food?.id,
          };
        })}
      />

    </View>
  );
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  previewDuration: { color: colors.textPrimary, fontSize: typography.size.md, fontWeight: typography.weight.semibold },
  ratingSection: { alignItems: 'center', gap: spacing.xs },

  container: { flex: 1, backgroundColor: colors.background },
  scroll: { paddingBottom: spacing.xxl },
  centered: {
    flex: 1, backgroundColor: colors.background,
    alignItems: 'center', justifyContent: 'center', gap: spacing.md,
  },
  heroImage: { backgroundColor: colors.surfaceElevated, width: '100%', height: 340 },
  heroPlaceholder: {
    width: '100%', height: 200,
    backgroundColor: colors.surfaceElevated,
    alignItems: 'center', justifyContent: 'center',
  },
  heroUploadOverlay: {
    position: 'absolute', top: 0, left: 0, right: 0, height: 260,
    backgroundColor: 'rgba(0,0,0,0.4)', alignItems: 'center', justifyContent: 'center',
  },
  backButton: {
    position: 'absolute', left: layout.screenInset,
    width: 48, height: 48, borderRadius: corners.pill,
    backgroundColor: 'rgba(0,0,0,0.5)',
    alignItems: 'center', justifyContent: 'center',
  },
  menuArea: { flex: 1, alignItems: 'flex-end' },
  actionMenu: {
    width: 252, maxWidth: '100%', flexGrow: 0, borderRadius: corners.modal,
    backgroundColor: colors.thumb, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.borderLight,
    boxShadow: [{ offsetX: 0, offsetY: 8, blurRadius: 24, color: colors.shadow }],
  },
  actionList: { paddingVertical: 10 },
  actionRow: { flexDirection: 'row', alignItems: 'center', minHeight: 44, gap: 14, paddingHorizontal: 24, paddingVertical: 8 },
  actionLabel: { flex: 1, fontSize: 17, lineHeight: 22 },
  photoActions: { position: 'absolute', right: layout.screenInset },
  actionCapsule: {
    flexDirection: 'row', alignItems: 'center', borderRadius: corners.pill, gap: spacing.sm,
    backgroundColor: 'rgba(24,19,17,0.82)',
    boxShadow: [{ offsetX: 0, offsetY: 2, blurRadius: 6, color: colors.shadow }],
  },

  // The photo fades into the page (HeroFade) and the title sits on that fade, as part of the hero.
  content: { padding: layout.screenInset, paddingTop: 0, gap: 12, marginTop: -56 },
  ratingRow: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', flexWrap: 'wrap', columnGap: spacing.sm },
  recipeHeading: { ...screenTitle(colors), textAlign: 'center' },
  categoryRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, justifyContent: 'center' },
  // The glyph sits inside the chip, on its background.
  category: { maxWidth: '100%', flexDirection: 'row', alignItems: 'center', gap: spacing.xs,
    paddingHorizontal: 12, paddingVertical: 5, borderRadius: corners.pill, backgroundColor: colors.primaryLight },
  categoryText: { flexShrink: 1, fontSize: typography.size.sm, color: colors.accentText, fontWeight: typography.weight.semibold },
  timerComplete: { fontSize: typography.size.md, color: colors.accentText, fontWeight: typography.weight.semibold },
  refreshError: { gap: spacing.sm },

  stickyHeader: { position: 'absolute', top: 0, left: 0, right: 0, flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingHorizontal: spacing.sm, paddingBottom: 8, backgroundColor: colors.background, borderBottomWidth: 1, borderBottomColor: colors.border },
  // Balance the extra favorite button on the right so the title stays centered on the screen.
  stickyTitle: { flex: 1, marginLeft: layout.touchTarget + spacing.sm, textAlign: 'center', fontSize: typography.size.md, fontWeight: typography.weight.semibold, color: colors.textPrimary },
  description: { textAlign: 'center', fontSize: typography.size.md, color: colors.textSecondary, lineHeight: typography.size.md * 1.5 },
  section: { gap: 12 },
  sectionHeader: { minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
  prepTitle: { flex: 1 },
  sectionTitle: { flexShrink: 1, fontSize: typography.size.xl, fontWeight: typography.weight.bold, color: colors.textPrimary },
  metaHint: { fontSize: typography.size.sm, color: colors.textSecondary },
  emptyText: { color: colors.textDisabled, fontSize: typography.size.md, textAlign: 'center', paddingVertical: spacing.lg },

  step: { ...groupedRow(colors), flexDirection: 'row', gap: 12, paddingVertical: 16 },
  // The card's edge closes the list: no separator under the last step.
  lastStep: { borderBottomWidth: 0 },
  // Just the number, no disc; the 48-point target stays.
  stepNumber: { alignSelf: 'flex-start', minWidth: 48, minHeight: 48, marginTop: -12, marginLeft: -12, marginRight: -16, alignItems: 'center', justifyContent: 'center', flexShrink: 0 },
  stepNumberText: { fontSize: typography.size.md, fontWeight: typography.weight.bold, color: colors.accentText },
  stepContent: { flex: 1, gap: spacing.xs },
  stepDoneText: { color: colors.textSecondary, textDecorationLine: 'line-through' },
  stepTitle: { fontSize: typography.size.md, fontWeight: typography.weight.semibold, color: colors.textPrimary },
  stepText: { fontSize: typography.size.md, color: colors.textPrimary, lineHeight: typography.size.md * 1.6 },
  stepPhoto: { marginTop: 10 },
  note: { ...groupedRow(colors), paddingVertical: 12, gap: 8 },
  noteTitle: { fontSize: typography.size.md, fontWeight: typography.weight.semibold, color: colors.textPrimary },

  errorText: { color: colors.error, fontSize: typography.size.md },
});

const createShareStyles = () => StyleSheet.create({
  tokenActions: { flexDirection: 'row', gap: 8 },
});

const createListPickerStyles = (colors: ThemeColors) => StyleSheet.create({
  cardHeading: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8, paddingHorizontal: 8 },
  listName: { flexShrink: 1, color: colors.textPrimary, fontSize: typography.size.xl, fontWeight: typography.weight.bold },
  count: { color: colors.textSecondary, fontSize: typography.size.sm },
  servings: { minWidth: 42, textAlign: 'center', color: colors.textPrimary, fontSize: 17, fontWeight: '600' },
  selection: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8, padding: 16 },
  destination: { flexGrow: 1, flexShrink: 1, gap: 4 },
  amount: { color: colors.accentText, fontWeight: '600' },
  ingredientText: { fontWeight: typography.weight.medium },
  excluded: { color: colors.textDisabled, textDecorationLine: 'line-through' },
});
