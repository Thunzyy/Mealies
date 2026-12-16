import { useMemo, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import type { RecipeIngredient, RecipeTool } from '../types';
import { ingredientPresentation } from '../lib/ingredientPresentation';
import { type ThemeColors, corners, groupedRow, layout, typography, useTheme, useThemedStyles } from '../theme';
import { Tick } from './controls/Checkmark';
import AppCard from './AppCard';
import ActionButton from './ActionButton';
import AppIcon from './AppIcon';
import CataloguePhoto from './CataloguePhoto';
import { useAutoContribute } from '../lib/catalogue/autoContribute';

const PHOTO_SIZE = layout.ingredientPhoto;

interface Props {
  ingredients: RecipeIngredient[];
  tools?: RecipeTool[];
  displayLines: string[];
  checkedIngredients: ReadonlySet<number>;
  onToggleIngredient: (index: number) => void;
  onAddToShopping: () => void;
}

/** Local checklist and tabs; quantities remain owned by the recipe's scaling logic. */
export default function RecipeIngredients({
  ingredients, tools = [], displayLines,
  checkedIngredients, onToggleIngredient, onAddToShopping,
}: Props) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const [tab, setTab] = useState<'ingredients' | 'tools'>('ingredients');
  // Only Mealie's structured food names are proposed: free-text lines may hold quantities or notes.
  const foodNames = useMemo(() => ingredients.flatMap(ingredient => ingredient.food?.name ? [ingredient.food.name] : []), [ingredients]);
  const toolNames = useMemo(() => tools.map(tool => tool.name), [tools]);
  useAutoContribute(foodNames, toolNames);

  return <AppCard style={styles.container}>
    <View style={styles.tabs}>
      {([
        { key: 'ingredients', label: t('recipeDetail.tabIngredients'), icon: 'carrot' },
        { key: 'tools', label: t('recipeDetail.toolsTitle'), icon: 'utensils' },
      ] as const).map(item => <TouchableOpacity
        key={item.key}
        style={[styles.tab, tab === item.key && styles.selectedTab]}
        accessibilityRole="tab"
        accessibilityLabel={item.label}
        accessibilityState={{ selected: tab === item.key }}
        onPress={() => setTab(item.key)}
      >
        <AppIcon name={item.icon} size={20} color={tab === item.key ? colors.accentIcon : colors.textSecondary} />
        <Text style={[styles.tabLabel, tab === item.key && styles.selectedTabLabel]}>{item.label}</Text>
      </TouchableOpacity>)}
    </View>

    {tab === 'ingredients' ? <View style={styles.panel}>
      <View>
        {displayLines.length === 0 ? <Text style={styles.empty}>{t('recipeDetail.noIngredients')}</Text>
          : displayLines.map((line, index) => {
            const ingredient = ingredients[index];
            const presentation = ingredientPresentation(ingredient, line);
            const checked = checkedIngredients.has(index);
            return <View key={ingredient?.referenceId ?? index}>
              {ingredient?.title ? <Text style={styles.groupTitle}>{ingredient.title}</Text> : null}
              <TouchableOpacity
                style={[styles.item, index === displayLines.length - 1 && styles.lastItem, checked && styles.completed]}
                onPress={() => onToggleIngredient(index)}
                accessibilityRole="checkbox"
                accessibilityLabel={line}
                accessibilityState={{ checked }}
              >
                <Tick selected={checked} completion />
                <CataloguePhoto kind="food" name={ingredient?.food?.name ?? presentation.name} foodId={ingredient?.food?.id} size={PHOTO_SIZE} />
                <Text key={checked ? 'done' : 'pending'} style={[styles.itemName, styles.itemBody, checked && styles.checkedText]}>
                  {presentation.amount && <Text style={[styles.amount, checked && styles.checkedText]}>{presentation.amount} </Text>}
                  {presentation.name}
                  {presentation.note && <Text style={styles.note}> ({presentation.note})</Text>}
                </Text>
              </TouchableOpacity>
            </View>;
          })}
      </View>

      {displayLines.length > 0 && <ActionButton primary label={t('recipeDetail.addToShoppingListModalTitle')}
        accessibilityLabel={t('recipeDetail.addToShoppingListButton')} onPress={onAddToShopping} />}
    </View> : <View style={styles.panel}>
      {tools.length === 0 ? <Text style={styles.empty}>{t('recipeDetail.noTools')}</Text>
        : <View>{tools.map((tool, index) => <View style={[styles.item, index === tools.length - 1 && styles.lastItem]} key={tool.id ?? `${tool.slug}-${index}`}>
          <CataloguePhoto kind="tool" name={tool.name} toolId={tool.id} size={PHOTO_SIZE} />
          <Text style={[styles.itemName, styles.itemBody]}>{tool.name}</Text>
        </View>)}</View>}
    </View>}
  </AppCard>;
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  container: { gap: 12 },
  tabs: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  tab: { flex: 1, minWidth: 120, minHeight: 48, paddingHorizontal: 12, paddingVertical: 12,
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, borderWidth: 1, borderColor: colors.border, borderRadius: corners.pill, backgroundColor: colors.surfaceElevated },
  selectedTab: { borderWidth: 2, borderColor: colors.outline, backgroundColor: colors.primaryLight },
  tabLabel: { flexShrink: 1, color: colors.textSecondary, fontSize: typography.size.lg,
    fontWeight: typography.weight.medium, textAlign: 'center' },
  selectedTabLabel: { color: colors.accentText, fontWeight: typography.weight.bold },
  panel: { gap: 12 },
  item: { ...groupedRow(colors), flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 45, paddingVertical: 6 },
  // The card edge closes the list; a rule under the final row reads as a stray line.
  lastItem: { borderBottomWidth: 0 },
  completed: { opacity: 0.62 },
  itemBody: { flex: 1, minWidth: 0 },
  itemName: { fontSize: 16, lineHeight: 22, color: colors.textPrimary },
  amount: { fontWeight: typography.weight.bold, color: colors.accentText },
  note: { fontSize: typography.size.sm, color: colors.textSecondary },
  checkedText: { textDecorationLine: 'line-through' },
  groupTitle: { color: colors.textPrimary, fontSize: typography.size.md,
    fontWeight: typography.weight.semibold, marginTop: 8, marginBottom: 12 },
  empty: { color: colors.textSecondary, fontSize: typography.size.md, paddingVertical: 12 },
});
