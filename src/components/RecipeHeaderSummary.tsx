import { StyleSheet, Text, Pressable, useWindowDimensions, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import AppIcon, { type AppIconName } from './AppIcon';
import ActionButton from './ActionButton';
import { ServingsStepper } from './controls/ServingsStepper';
import AppCard from './AppCard';
import { formatCivilDate } from '../lib/civilDate';
import { compactDuration } from '../lib/compactDuration';
import { type ThemeColors, typography, useTheme, useThemedStyles } from '../theme';

interface Props {
  servings: string;
  duration?: string;
  lastMade?: string | null;
  /** Mealie's own calories for one serving, a plain number; never rescaled by the portions above. */
  calories?: string | null;
  onCook: () => void;
  onEditServings: () => void;
  onDecreaseServings: () => void;
  onIncreaseServings: () => void;
  canDecreaseServings: boolean;
  onPlan: () => void;
  onShop: () => void;
}

/** Recipe summary with local serving controls and direct guided cooking. */
export default function RecipeHeaderSummary({ servings, duration, lastMade, calories, onCook, onPlan, onShop, onEditServings, onDecreaseServings, onIncreaseServings, canDecreaseServings }: Props) {
  const { t, i18n } = useTranslation();
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const { fontScale, width } = useWindowDimensions();
  const stacked = fontScale >= 1.4 || width < 380;
  const dateOnly = Boolean(lastMade && /^\d{4}-\d{2}-\d{2}$/.test(lastMade));
  const date = lastMade ? new Date(dateOnly ? `${lastMade}T12:00:00` : lastMade) : null;
  const validDate = date && Number.isFinite(date.getTime()) && (!dateOnly || formatCivilDate(date) === lastMade);
  const madeLabel = validDate
    ? date.toLocaleDateString(i18n.language, { day: 'numeric', month: 'short', year: 'numeric' })
    : t('recipeHeader.never');
  // Time and calories are just an icon and a number above the summary; absent ones are left out.
  const facts: { icon: AppIconName; value: string; spoken: string }[] = [];
  if (duration) facts.push({ icon: 'clock', value: compactDuration(duration), spoken: `${t('recipeHeader.duration')}: ${duration}` });
  if (calories) {
    const kcal = new Intl.NumberFormat(i18n.language, { maximumFractionDigits: 0 }).format(Number(calories.replace(',', '.')));
    facts.push({ icon: 'flame', value: kcal, spoken: t('recipeHeader.caloriesSpoken', { value: kcal }) });
  }
  const portions = <View key="portions" style={[styles.stat, stacked && styles.stackedStat]}>
    <Pressable accessibilityRole="button" accessibilityLabel={t('portions.edit')} onPress={onEditServings} style={styles.portionsLabel}
      // The compact label keeps the 44-point touch target required for actions.
      hitSlop={{ top: 10, bottom: 10 }}>
      <View style={styles.labelRow}><AppIcon name="users" size={15} color={colors.accentIcon} /><Text style={styles.label}>{t('recipeDetail.servesLabel')}</Text></View>
    </Pressable>
    <ServingsStepper servings={servings} canDecrement={canDecreaseServings} centred testID="recipe-servings"
      onDecrement={onDecreaseServings} onIncrement={onIncreaseServings} onPressValue={onEditServings} />
  </View>;
  const lastMadeCell = <View key="lastMade" style={[styles.stat, stacked && styles.stackedStat]}>
    <View style={styles.labelRow}>
      <AppIcon name="pot" size={15} color={colors.accentIcon} />
      <Text style={styles.label}>{t('recipeHeader.lastMade')}</Text>
    </View>
    <View style={styles.statValue}><Text style={styles.value}>{madeLabel}</Text></View>
  </View>;
  const rows = stacked ? [[portions], [lastMadeCell]] : [[portions, lastMadeCell]];
  return <View style={styles.container}>
    {facts.length > 0 && <View style={styles.facts}>
      {facts.map(fact => <View key={fact.icon} style={styles.fact} accessible accessibilityLabel={fact.spoken}>
        <AppIcon name={fact.icon} size={18} color={colors.accentIcon} />
        <Text style={styles.factValue}>{fact.value}</Text>
      </View>)}
    </View>}
    <AppCard style={styles.summary}>
      {rows.map((row, rowIndex) => <View key={rowIndex} style={[styles.row, rowIndex > 0 && styles.horizontalDivider]}>
        {row.map((cell, cellIndex) => <View key={cellIndex} style={[styles.cell, cellIndex > 0 && styles.verticalDivider]}>{cell}</View>)}
      </View>)}
    </AppCard>
    <ActionButton primary icon="chef" label={t('recipeHeader.cook')} onPress={onCook} />
    <View style={[styles.actions, stacked && styles.stacked]}>
      <View style={[styles.action, stacked && styles.stackedAction]}><ActionButton icon="calendar" label={t('recipeHeader.plan')} onPress={onPlan} /></View>
      <View style={[styles.action, stacked && styles.stackedAction]}><ActionButton icon="basket" label={t('recipeHeader.shop')} onPress={onShop} /></View>
    </View>
  </View>;
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  container: { gap: 12 },
  facts: { flexDirection: 'row', justifyContent: 'center', flexWrap: 'wrap', alignItems: 'center', columnGap: 20, rowGap: 6 },
  fact: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 28 },
  factValue: { color: colors.textPrimary, fontSize: typography.size.md, fontWeight: typography.weight.semibold },
  summary: { padding: 0 },
  row: { flexDirection: 'row' },
  cell: { flex: 1, minWidth: 0 },
  stat: { minHeight: 48, paddingHorizontal: 10, paddingVertical: 8, alignItems: 'center', justifyContent: 'flex-start' },
  portionsLabel: { minHeight: 24, justifyContent: 'center', marginBottom: 4 },
  statValue: { minHeight: 44, justifyContent: 'center' },
  labelRow: { minHeight: 24, flexShrink: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5 },
  label: { flexShrink: 1, color: colors.textSecondary, fontSize: typography.size.sm, textAlign: 'center' },
  value: { flexShrink: 1, color: colors.textPrimary, fontSize: typography.size.lg, fontWeight: typography.weight.bold, textAlign: 'center' },
  verticalDivider: { borderLeftWidth: 1, borderLeftColor: colors.borderLight },
  horizontalDivider: { borderTopWidth: 1, borderTopColor: colors.borderLight },
  stacked: { flexDirection: 'column' },
  stackedStat: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 12, marginHorizontal: 6 },
  actions: { flexDirection: 'row', gap: 12 },
  action: { flex: 1 },
  stackedAction: { flex: 0 },
});
