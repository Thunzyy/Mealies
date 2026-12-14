import { useState } from 'react';
import { Image, StyleSheet, View } from 'react-native';
import AppIcon from './AppIcon';
import { useAuthenticatedImage } from '../hooks/useAuthenticatedImage';
import { recipeImageUrl } from '../lib/mealieApi';
import { corners, useThemedStyles, useTheme, type ThemeColors } from '../theme';
import type { RecipeSummary } from '../types';

/** Without a recipe (a dish typed by name), a note icon tells it apart from recipe rows that open. */
export default function PlanningRecipeThumbnail({ recipe, compact, serverUrl, token }: {
  recipe?: Pick<RecipeSummary, 'id' | 'image'>; compact: boolean; serverUrl: string; token: string;
}) {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const uri = recipe?.image && serverUrl ? recipeImageUrl(serverUrl, recipe.id, recipe.image, 'tiny') : undefined;
  const source = useAuthenticatedImage(uri, token);
  const [failedUri, setFailedUri] = useState<string | null>(null);
  return <View style={[styles.frame, compact && styles.compact]} accessible={false} importantForAccessibility="no-hide-descendants">
    {source && failedUri !== uri ? <Image source={source} resizeMode="cover" style={styles.image}
      accessible={false} onError={() => setFailedUri(uri ?? null)} />
      : <AppIcon name={recipe ? 'utensils' : 'clipboard'} size={compact ? 20 : 26} color={recipe ? colors.accentIcon : colors.textSecondary} />}
  </View>;
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  frame: { width: 68, height: 68, flexShrink: 0, borderRadius: corners.field, overflow: 'hidden', backgroundColor: colors.surfaceElevated,
    alignItems: 'center', justifyContent: 'center' },
  // Norish's planned thumb: 40 pt, 11 pt corners.
  compact: { width: 40, height: 40, borderRadius: 11 },
  image: { width: '100%', height: '100%' },
});
