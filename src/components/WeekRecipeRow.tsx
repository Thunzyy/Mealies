import { useState, type ReactNode } from 'react';
import { Image, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import AppIcon from './AppIcon';
import { useAuthenticatedImage } from '../hooks/useAuthenticatedImage';
import { recipeImageUrl } from '../lib/mealieApi';
import { corners, typography, useTheme, useThemedStyles, type ThemeColors } from '../theme';
import type { RecipeSummary } from '../types';
import MealLabel from './MealLabel';

/** A preview of the actual recipe, with caller-owned draft actions. */
export default function WeekRecipeRow({ recipe, caption, captionMeal, serverUrl, token, children, compact = false }: {
  /** The meal the caption starts with, for its glyph. */
  recipe: RecipeSummary; caption?: string; captionMeal?: string; serverUrl: string; token: string; children?: ReactNode; compact?: boolean;
}) {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const { width, fontScale } = useWindowDimensions();
  const stacked = !compact && width / fontScale < 420;
  // Mealie's tiny image is a square centre crop: only the square compact photo uses it.
  const uri = recipe.image && serverUrl ? recipeImageUrl(serverUrl, recipe.id, recipe.image, compact ? 'tiny' : 'min') : undefined;
  const source = useAuthenticatedImage(uri, token);
  const [failedUri, setFailedUri] = useState<string>();
  return <View style={[styles.row, stacked && styles.stacked]}>
    <View style={[styles.photo, stacked && styles.widePhoto, compact && styles.compactPhoto]} accessible={false} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <AppIcon name="utensils" size={28} color={colors.textDisabled} />
      {source && failedUri !== uri && <Image source={source} resizeMode="cover" style={StyleSheet.absoluteFill}
        onError={() => setFailedUri(uri)} />}
    </View>
    <View style={[styles.content, stacked && styles.stackedContent]}>
      {caption && <MealLabel type={captionMeal ?? ''} label={caption} style={styles.caption} />}
      <Text style={[styles.name, compact && styles.compactName]}>{recipe.name}</Text>
    </View>
    {children && <View style={styles.actions}>{children}</View>}
  </View>;
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  stacked: { flexDirection: 'column', alignItems: 'stretch' },
  photo: { width: 80, height: 96, borderRadius: corners.image, overflow: 'hidden',
    backgroundColor: colors.background, alignItems: 'center', justifyContent: 'center' },
  widePhoto: { width: '100%', height: undefined, aspectRatio: 16 / 9 },
  compactPhoto: { width: 44, height: 44, flexShrink: 0, borderRadius: 12 },
  compactName: { fontSize: typography.size.md },
  content: { flex: 1, minWidth: 0, gap: 6 },
  stackedContent: { flex: 0, width: '100%' },
  caption: { fontSize: typography.size.sm, fontWeight: typography.weight.medium, color: colors.accentText },
  name: { fontSize: typography.size.lg, fontWeight: typography.weight.semibold, color: colors.textPrimary },
  actions: { flexDirection: 'row', flexShrink: 0, alignSelf: 'center', alignItems: 'center', gap: 4 },
});
