import { StyleSheet, Text, View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';
import { useTranslation } from 'react-i18next';
import { declaredNutrition, isMacroField, macroEnergySplit, type DeclaredValue, type MacroField } from '../lib/recipeNutrition';
import type { RecipeNutrition } from '../types';
import { type ThemeColors, spacing, typography, useTheme, useThemedStyles } from '../theme';
import AppCard from './AppCard';
import AppIcon from './AppIcon';
import ActionButton from './ActionButton';

const RING = 124;
const STROKE = 12;
/** Space left between two arcs of the ring, in points along the circle. */
const GAP = 4;

const macroColor = (colors: ThemeColors) =>
  ({ proteinContent: colors.accent, carbohydrateContent: colors.warning, fatContent: colors.success }) satisfies Record<MacroField, string>;

interface Props {
  nutrition?: RecipeNutrition;
  /** The page's portions: Mealie's per-serving numbers are multiplied by it; free text is shown as written. */
  servings: number;
  onDecreaseServings: () => void;
  onIncreaseServings: () => void;
}

/** Nutrition entered in Mealie, hidden while the recipe has no value, shown for the page's portions. */
export default function RecipeDeclaredNutrition({ nutrition, servings, onDecreaseServings, onIncreaseServings }: Props) {
  const { t, i18n } = useTranslation();
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const values = declaredNutrition(nutrition);
  if (!values.length) return null;
  const number = (text: string) => new Intl.NumberFormat(i18n.language, { maximumFractionDigits: 1 }).format(Number(text.replace(',', '.')) * servings);
  const label = (item: DeclaredValue) => t(`recipeDetail.${item.label}`);
  const colorOf = macroColor(colors);
  const calories = values.find(item => item.key === 'calories');
  const macros = values.filter(item => isMacroField(item.key));
  const others = values.filter(item => item !== calories && !isMacroField(item.key));
  const split = macroEnergySplit(values);
  const showRing = calories != null || split.length > 0;

  const radius = (RING - STROKE) / 2;
  const circumference = 2 * Math.PI * radius;
  let start = 0;
  const arcs = split.map(part => {
    const length = part.share * circumference;
    const arc = { key: part.key, offset: -start, length: split.length > 1 ? Math.max(0, length - GAP) : length };
    start += length;
    return arc;
  });

  const row = (item: DeclaredValue, last: boolean) => <View key={item.key} style={[styles.row, !last && styles.rowDivider]}
    accessible accessibilityLabel={`${label(item)} ${item.numeric ? `${number(item.value)} ${item.unit}` : item.value}`}>
    <AppIcon name={item.icon} size={18} color={isMacroField(item.key) ? colorOf[item.key] : colors.accentIcon} />
    <Text style={styles.rowLabel} numberOfLines={1}>{label(item)}</Text>
    <Text style={styles.rowValue} numberOfLines={1}>
      {item.numeric ? <>{number(item.value)}<Text style={styles.unit}> {item.unit}</Text></> : item.value}
    </Text>
  </View>;

  // Fiber, sugar, salt... line up with the macros beside the ring, not underneath it.
  const side = [...macros, ...others];
  return <AppCard style={styles.box}>
    <View style={styles.header}>
      <Text accessibilityRole="header" style={styles.title}>{t('recipeDetail.nutritionTitle')}</Text>
      <View style={styles.stepper}>
        <ActionButton compact appearance="plain" icon="minus" label={t('common.decreaseServings')} disabled={servings <= 1} onPress={onDecreaseServings} />
        {/* The portion count itself, as in the header; the full phrase is spoken. */}
        <Text style={styles.count} accessibilityLiveRegion="polite"
          accessibilityLabel={servings === 1 ? t('nutrition.perServing') : t('nutrition.forServings', { count: servings })}>
          {servings}
        </Text>
        <ActionButton compact appearance="plain" icon="plus" label={t('common.increaseServings')} onPress={onIncreaseServings} />
      </View>
    </View>
    <View style={styles.main}>
      {showRing && <View style={styles.ring} accessible
        accessibilityLabel={calories ? `${label(calories)} ${calories.numeric ? `${number(calories.value)} ${calories.unit}` : calories.value}` : undefined}
        importantForAccessibility={calories ? 'yes' : 'no-hide-descendants'} accessibilityElementsHidden={!calories}>
        {/* The macros' share of the energy, one arc each, in the colour of their icon below. */}
        <Svg width={RING} height={RING} style={StyleSheet.absoluteFill}>
          <Circle cx={RING / 2} cy={RING / 2} r={radius} stroke={arcs.length ? colors.border : colors.primary} strokeWidth={STROKE} fill="none" />
          {arcs.map(arc => <Circle key={arc.key} cx={RING / 2} cy={RING / 2} r={radius} stroke={colorOf[arc.key]} strokeWidth={STROKE} fill="none"
            strokeDasharray={`${arc.length} ${circumference}`} strokeDashoffset={arc.offset} transform={`rotate(-90 ${RING / 2} ${RING / 2})`} />)}
        </Svg>
        {calories && <>
          <Text style={styles.ringValue} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.5}>
            {calories.numeric ? number(calories.value) : calories.value}
          </Text>
          <Text style={styles.caption} numberOfLines={1}>{label(calories)}</Text>
        </>}
      </View>}
      {side.length > 0 && <View style={styles.list}>{side.map((item, index) => row(item, index === side.length - 1))}</View>}
    </View>
  </AppCard>;
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  box: { gap: 14 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' },
  stepper: { flexDirection: 'row', alignItems: 'center' },
  title: { fontSize: typography.size.xl, fontWeight: typography.weight.bold, color: colors.textPrimary },
  count: { minWidth: 28, textAlign: 'center', fontSize: typography.size.lg, fontWeight: typography.weight.bold, color: colors.textPrimary, fontVariant: ['tabular-nums'] },
  caption: { fontSize: typography.size.sm, lineHeight: 19, color: colors.textSecondary },
  // Large text moves the rows under the ring instead of squeezing them.
  main: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.lg },
  ring: { width: RING, height: RING, alignItems: 'center', justifyContent: 'center' },
  ringValue: { maxWidth: RING - STROKE * 2 - 12, fontSize: 28, lineHeight: 34, fontWeight: typography.weight.bold, color: colors.textPrimary, fontVariant: ['tabular-nums'] },
  list: { flex: 1, minWidth: 160 },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 44, paddingVertical: spacing.xs },
  rowDivider: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  rowLabel: { flex: 1, minWidth: 0, fontSize: typography.size.md, color: colors.textPrimary },
  rowValue: { fontSize: typography.size.md, fontWeight: typography.weight.bold, color: colors.textPrimary, fontVariant: ['tabular-nums'] },
  unit: { fontWeight: typography.weight.regular, color: colors.textSecondary },
});
