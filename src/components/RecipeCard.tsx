import React, { useEffect, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { categoryLabel, categoryMealIcon } from '../lib/categoryLabel';
import { ActivityIndicator, Image, StyleSheet, Text, TouchableOpacity, View, type StyleProp, type ViewStyle, type ViewInstance } from 'react-native';
import AppCard from './AppCard';
import { PressTap, PressTapTarget } from './controls/PressTap';
import AppIcon, { type AppIconName } from './AppIcon';
import { useAuth } from '../context/AuthContext';
import { useFavorites } from '../context/FavoritesContext';
import { recipeImageUrl } from '../lib/mealieApi';
import { formatTimeText } from '../lib/timeEstimate';
import { compactDuration } from '../lib/compactDuration';
import { useAuthenticatedImage } from '../hooks/useAuthenticatedImage';
import { planningNutrients } from '../lib/planningNutrition';
import { recipeNutritionIndex } from '../lib/recipeNutritionIndex';
import { PlanningEntryNutrition, usePlanningNutritionText } from './PlanningNutrition';
import { type ThemeColors, useThemedStyles, useTheme, layout, corners, typography } from '../theme';
import type { RecipeNutrition, RecipeSummary } from '../types';

/**
 * Mealie's per-serving values for a recipe card. The recipe list does not return them, so each
 * shown card reads its recipe once per version through the shared index; nothing is estimated.
 */
export function useCardNutrition(recipe: RecipeSummary | undefined, enabled: boolean) {
  const active = enabled && recipe !== undefined;
  const [nutrition, setNutrition] = useState<RecipeNutrition | null | undefined>(() => active ? recipeNutritionIndex.peek(recipe) : undefined);
  useEffect(() => {
    if (!active) return;
    const known = recipeNutritionIndex.peek(recipe);
    if (known !== undefined) { setNutrition(known); return; }
    let current = true;
    recipeNutritionIndex.read(recipe).then(value => { if (current) setNutrition(value); }).catch(() => undefined);
    return () => { current = false; };
  }, [active, recipe?.id, recipe?.slug, recipe?.updatedAt]);
  return active ? nutrition : undefined;
}

interface Props {
  recipe: RecipeSummary;
  loadCalories?: boolean;
  onPress: () => void;
  onLongPress?: (anchor: ViewInstance, preview: ReactNode) => void;
  variant?: 'row' | 'grid' | 'compact' | 'expanded';
  /** The card's place in its list (margins); row retains its legacy 20-point outer inset, padded parents can override it. */
  style?: StyleProp<ViewStyle>;
  /** Context owned by the caller, inside the same card shell. */
  footer?: ReactNode;
}

export default function RecipeCard({ recipe, onPress, onLongPress, loadCalories, variant = 'row', style, footer }: Props) {
  const { t, i18n } = useTranslation();
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const { serverUrl, token } = useAuth();
  const { isFavorite, isFavoriteSaving, toggleFavorite } = useFavorites();
  const [imgError, setImgError] = useState(false);
  const card = useRef<ViewInstance>(null);
  // Mealie's tiny image is a 300 × 300 centre crop: only the square compact thumbnail uses it. The grid, row and
  // expanded photos take the uncropped min image, or covering their frame would crop the crop and look zoomed.
  const protectedImage = useAuthenticatedImage(recipe.image && serverUrl ? recipeImageUrl(serverUrl, recipe.id, recipe.image, variant === 'compact' ? 'tiny' : 'min') : undefined, token);
  const imgSrc = recipe.image && serverUrl && !imgError
    ? protectedImage
    : null;
  const favorite = isFavorite(recipe.id);
  const favoriteSaving = isFavoriteSaving(recipe.id);
  const isGrid = variant === 'grid';
  const isExpanded = variant === 'expanded';
  const isCompact = variant === 'compact';
  const photoLayout = isGrid || isExpanded;
  const imageStyle = isGrid ? styles.gridImage : isExpanded ? styles.expandedImage : isCompact ? styles.compactImage : styles.image;
  const duration = formatTimeText(recipe.totalTime);
  const category = recipe.recipeCategory?.length > 0 ? categoryLabel(recipe.recipeCategory[0].name, t) : undefined;
  const categoryIcon = recipe.recipeCategory?.length > 0 ? categoryMealIcon(recipe.recipeCategory[0].name) : undefined;
  // Keep cached facts in the layout when the card scrolls out of view.
  const facts: { icon: AppIconName; label: string }[] = [];
  const nutrition = useCardNutrition(recipe, loadCalories ?? isExpanded);
  const nutrients = planningNutrients(nutrition ?? (variant === 'row' ? undefined : recipeNutritionIndex.peek(recipe)) ?? undefined);
  const energy = nutrients.find(item => item.key === 'calories' && item.amount != null);
  if (duration) facts.push({ icon: 'clock', label: compactDuration(duration) });
  if (energy?.amount != null) facts.push({ icon: 'flame', label: new Intl.NumberFormat(i18n.language, { maximumFractionDigits: 0, useGrouping: false }).format(energy.amount) });
  const summary = isExpanded ? nutrients : energy ? [energy] : [];
  const { spoken } = usePlanningNutritionText();
  const accessibilityLabel = [recipe.name, category, duration, summary.length ? spoken(summary) : null].filter(Boolean).join(', ');
  if (isExpanded && recipe.rating) facts.push({ icon: 'star', label: String(recipe.rating) });
  const TAG_LIMIT = 3;
  // Each tag keeps its meal glyph (croissant, salad...) or the tag icon, as on the recipe page.
  const tagIcon = (name: string): AppIconName => categoryMealIcon(name) ?? 'tag';
  const tags = (recipe.tags ?? []).map(tag => ({ label: categoryLabel(tag.name, t), icon: tagIcon(tag.name) }));

  // Reuse the rendered content, including the resolved photo and current nutrition.
  // The modal preview must not take over the list item's measurement ref.
  const cardStyle = [styles.card, isGrid ? styles.gridCard : isExpanded ? styles.expandedCard : isCompact ? styles.compactCard : styles.rowCard];
  const showActions = (): void => {
    if (card.current && onLongPress) {
      onLongPress(card.current, React.cloneElement(content, { ref: null, style: [cardStyle, StyleSheet.absoluteFill] }));
    }
  };
  const content = (
    <AppCard ref={card} collapsable={false} style={cardStyle}>
    <PressTapTarget style={photoLayout ? styles.gridContent : isCompact ? styles.compactContent : styles.content} onPress={onPress} accessibilityRole="button"
      onLongPress={onLongPress ? showActions : undefined}
      accessibilityLabel={accessibilityLabel}>
      <View>
      {imgSrc ? (
        <Image
          source={imgSrc}
          style={imageStyle}
          resizeMode="cover"
          onError={() => setImgError(true)}
        />
      ) : (
        <View style={[imageStyle, styles.imagePlaceholder]}>
          <AppIcon name="utensils" size={28} color={colors.accentIcon} />
        </View>
      )}
      {photoLayout && category ? <View style={styles.photoBadge}>{categoryIcon ? <AppIcon name={categoryIcon} size={14} color={colors.onPhoto} /> : null}<Text numberOfLines={1} style={styles.photoBadgeText}>{category}</Text></View> : null}
      {isCompact && category && <View style={[styles.photoBadge, styles.thumbnailBadge]}>
        {categoryIcon ? <AppIcon name={categoryIcon} size={14} color={colors.onPhoto} /> : <Text numberOfLines={1} style={styles.photoBadgeText}>{category}</Text>}
      </View>}
      </View>
      {isExpanded ? (
        <View style={styles.expandedInfo}>
          <Text style={[styles.name, styles.expandedName]} numberOfLines={2}>{recipe.name}</Text>
          {recipe.description ? <Text style={styles.description} numberOfLines={2}>{recipe.description}</Text> : null}
          {facts.length + tags.length > 0 ? <View style={styles.facts}>
            {facts.map(fact => (
              <View key={fact.icon} style={styles.fact}>
                <AppIcon name={fact.icon} size={14} color={colors.accentIcon} />
                <Text style={styles.factText}>{fact.label}</Text>
              </View>
            ))}
            {tags.slice(0, TAG_LIMIT).map(tag => (
              <View key={tag.label} style={styles.tag}><AppIcon name={tag.icon} size={14} color={colors.textSecondary} /><Text style={styles.tagText}>{tag.label}</Text></View>
            ))}
            {tags.length > TAG_LIMIT ? <View style={styles.tag}><Text style={styles.tagText}>+{tags.length - TAG_LIMIT}</Text></View> : null}
          </View> : null}
          <PlanningEntryNutrition values={nutrients.filter(item => item !== energy)} />
        </View>
      ) : (
      <View style={isExpanded ? styles.expandedInfo : photoLayout ? styles.gridInfo : isCompact ? styles.compactInfo : styles.info}>
        <Text style={[styles.name, isCompact && styles.compactName, isGrid && styles.gridName, isExpanded && styles.expandedName]}>{recipe.name}</Text>
        {!isGrid && !isCompact && recipe.description ? (
          <Text style={styles.description} numberOfLines={isExpanded ? 2 : 1}>{recipe.description}</Text>
        ) : null}
        <View style={photoLayout || isCompact ? styles.gridMeta : styles.meta}>
          <View style={[styles.metaCopy, photoLayout && styles.photoMetaCopy, isCompact && styles.compactMetaCopy]}>
          {facts.length > 0 && <View style={styles.quickFacts}>
            {facts.map(fact => <View key={fact.icon} style={styles.time}>
              <AppIcon name={fact.icon} size={14} color={colors.textSecondary} />
              <Text style={styles.metaText}>{fact.label}</Text>
            </View>)}
          </View>}
          {!photoLayout && !isCompact && recipe.recipeCategory?.length > 0 ? (
            <View style={styles.time}>{categoryIcon && <AppIcon name={categoryIcon} size={14} />}<Text style={styles.metaText}>{categoryLabel(recipe.recipeCategory[0].name, t)}</Text></View>
          ) : null}
          </View>
        </View>
      </View>
      )}
    </PressTapTarget>
      {footer ? <View style={styles.footer}>{footer}</View> : null}
      <TouchableOpacity
        style={[styles.favoriteButton, photoLayout && styles.gridFavoriteButton, isCompact && styles.compactFavoriteButton]}
        accessibilityRole="button"
        accessibilityLabel={t(favorite ? 'common.removeFavorite' : 'common.addFavorite', { name: recipe.name })}
        accessibilityState={{ selected: favorite, disabled: favoriteSaving, busy: favoriteSaving }}
        disabled={favoriteSaving}
        onPress={() => { void toggleFavorite(recipe.id, recipe.slug); }}
      >
        {favoriteSaving ? <ActivityIndicator size="small" color={colors.primary} />
          : <AppIcon name="heart" filled={favorite} size={21} color={favorite ? colors.accentIcon : colors.textSecondary} />}
      </TouchableOpacity>
    </AppCard>
  );
  return (
    <PressTap style={[styles.frame, isGrid ? styles.gridFrame : isExpanded ? styles.expandedFrame : isCompact ? styles.compactFrame : styles.rowFrame, style]}>
      {content}
    </PressTap>
  );
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  footer: { paddingTop: 12, paddingHorizontal: 4, gap: 8 },
  // Expanded mirrors the grid: full-bleed photo, roomier copy below.
  expandedFrame: { width: '100%', marginBottom: 18 },
  expandedCard: { padding: 0, overflow: 'hidden', borderWidth: 0,
    boxShadow: [{ offsetX: 0, offsetY: 4, blurRadius: 14, color: colors.shadow }] },
  expandedImage: { width: '100%', aspectRatio: 2.3 },
  expandedInfo: { paddingHorizontal: 16, paddingBottom: 16, gap: 6 },
  photoBadge: { maxWidth: '90%', position: 'absolute', left: 10, bottom: 10, flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 10, paddingVertical: 5, borderRadius: corners.pill, backgroundColor: 'rgba(0,0,0,0.55)' },
  thumbnailBadge: { left: 3, bottom: 3, paddingHorizontal: 5, paddingVertical: 3 },
  photoBadgeText: { flexShrink: 1, fontSize: typography.size.xs, fontWeight: typography.weight.bold, color: colors.onPhoto, letterSpacing: 0.3 },
  facts: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 4 },
  fact: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 10, paddingVertical: 5, borderRadius: corners.pill, backgroundColor: colors.primaryLight },
  tag: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 10, paddingVertical: 5, borderRadius: corners.pill, backgroundColor: colors.surfaceElevated },
  tagText: { fontSize: typography.size.sm, fontWeight: typography.weight.medium, color: colors.textSecondary },
  factText: { fontSize: typography.size.sm, fontWeight: typography.weight.semibold, color: colors.accentText },
  expandedName: { fontSize: typography.size.xl, fontWeight: typography.weight.bold, lineHeight: 26 },
  // Compact is a dense list row: thumbnail, title, one meta line, quiet heart.
  compactFrame: { width: '100%', marginBottom: 10 },
  compactCard: { padding: 8, borderWidth: 0 },
  // The copy column spans the thumbnail's height so meal type and time sit on its bottom edge, as in the other views.
  compactContent: { flexDirection: 'row', alignItems: 'stretch', gap: 14, paddingRight: 48 },
  compactInfo: { flex: 1, minHeight: 72, paddingVertical: 2, gap: 4 },
  compactImage: { width: 72, height: 72, borderRadius: corners.field },
  compactName: { fontSize: typography.size.md, fontWeight: typography.weight.bold, lineHeight: 20 },
  compactFavoriteButton: { right: 4, top: 20, bottom: undefined, borderWidth: 0, backgroundColor: 'transparent' },
  // Full-bleed photo: the card clips it so the image reaches the rounded edges.
  gridFrame: { width: '48%', marginBottom: 16 },
  // The card fills its frame, which stretches to the row.
  gridCard: {
    flexGrow: 1, padding: 0, overflow: 'hidden', borderWidth: 0,
    boxShadow: [{ offsetX: 0, offsetY: 4, blurRadius: 14, color: colors.shadow }],
  },
  // Grid cards stretch to their row; meal type and time stay pinned to the bottom edge.
  gridContent: { flex: 1, gap: 10 },
  gridImage: { width: '100%', aspectRatio: 1.3 },
  gridInfo: { flex: 1, gap: 6, paddingHorizontal: 10, paddingBottom: 12 },
  gridMeta: { flexDirection: 'row', alignItems: 'flex-start', marginTop: 'auto' },
  gridFavoriteButton: { top: 6, right: 6, bottom: undefined, borderWidth: 0, backgroundColor: colors.surface, opacity: 0.94 },
  gridName: { fontSize: typography.size.lg, fontWeight: typography.weight.bold, lineHeight: 22 },
  frame: { marginBottom: layout.cardGap },
  card: { padding: 12 },
  rowFrame: { marginHorizontal: layout.screenInset },
  rowCard: { minHeight: 132 },
  content: { flexDirection: 'row', gap: 14 },
  image: {
    width: 96,
    height: 124,
    borderRadius: corners.image,
  },
  imagePlaceholder: {
    backgroundColor: colors.surfaceElevated,
    alignItems: 'center',
    justifyContent: 'center',
  },
  favoriteButton: {
    position: 'absolute', bottom: 12, right: 12,
    width: layout.touchTarget,
    height: layout.touchTarget,
    borderRadius: corners.pill,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    flexShrink: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  info: {
    flex: 1,
    paddingVertical: 2,
    justifyContent: 'space-between',
  },
  name: {
    fontSize: typography.size.lg,
    fontWeight: typography.weight.semibold,
    color: colors.textPrimary,
    lineHeight: 23,
  },
  description: {
    fontSize: typography.size.sm,
    color: colors.textSecondary,
    lineHeight: typography.size.sm * 1.4,
  },
  meta: {
    minHeight: layout.touchTarget,
    paddingRight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  metaText: {
    flexShrink: 1,
    fontSize: typography.size.sm,
    color: colors.textSecondary,
  },
  metaCopy: { flex: 1, gap: 3 },
  photoMetaCopy: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', columnGap: 8, rowGap: 3 },
  compactMetaCopy: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 12, rowGap: 2 },
  quickFacts: { flexDirection: 'row', flexWrap: 'wrap', maxWidth: '100%', columnGap: 6, rowGap: 3 },
  time: { flexDirection: 'row', alignItems: 'center', gap: 3 },
});
