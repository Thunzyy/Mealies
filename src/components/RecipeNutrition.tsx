import DelayedSpinner from './DelayedSpinner';
import { useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useTranslation } from 'react-i18next';
import type { RecipeIngredient } from '../types';
import { type ThemeColors, groupedRow, typography, useTheme, useThemedStyles } from '../theme';
import AppCard from './AppCard';
import SearchField from './SearchField';
import { calculateNutrition, foodsById, ingredientFingerprint, nutrientKeys, parsePositiveAmount,
  searchNutritionFoods, parseNutritionOverrides, type NutritionOverrides, type Nutrient, type Nutrients } from '../lib/nutrition';
import ActionButton from './ActionButton';
import AppIcon from './AppIcon';
import FormDialog from './FormDialog';
import FormField from './FormField';

interface Props {
  ingredients: RecipeIngredient[]; scale: number; servings: number; baseServings: number; hasDeclaredServings: boolean; storageScope: string;
  /** Edit recipe offers the estimate as a pre-fill: the user copies it into the Mealie fields, then reviews and saves. */
  onUse?: (perServing: Nutrients, upperBounds: Nutrient[]) => void;
  /** Opened from an explicit action, the panel starts unfolded. */
  initiallyExpanded?: boolean;
}
const labels = { calories: 'nutrCalories', protein: 'nutrProtein', carbs: 'nutrCarbs',
  fat: 'nutrFat', fiber: 'nutrFiber', sugars: 'nutrSugar', sodium: 'nutrSodium' } satisfies Record<Nutrient, string>;

/** Nutrition is derived locally. Manual matches are scoped to account, recipe and exact ingredients. */
export default function RecipeNutrition(props: Props) {
  const fingerprint = ingredientFingerprint(props.ingredients);
  // A changed ingredient list gets fresh state; stale asynchronous reads cannot cross recipes.
  return <NutritionPanel key={`${props.storageScope}:${fingerprint}`} {...props} fingerprint={fingerprint} />;
}

function NutritionPanel({ ingredients, scale, servings, baseServings, hasDeclaredServings, storageScope, fingerprint, onUse, initiallyExpanded = false }: Props & { fingerprint: string }) {
  const { t, i18n } = useTranslation();
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  // Collapsed by default: the summary stays one tap away without lengthening the page.
  const [expanded, setExpanded] = useState(initiallyExpanded);
  const [review, setReview] = useState(false);
  const [showMethod, setShowMethod] = useState(false);
  const [editing, setEditing] = useState<number | null>(null);
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState('');
  const [grams, setGrams] = useState('');
  const [overrides, setOverrides] = useState<NutritionOverrides>({});
  const [ready, setReady] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(false);
  const writePending = useRef(false);
  const storageKey = `mealie.nutrition.v1:${storageScope}`;
  useEffect(() => {
    let active = true;
    void AsyncStorage.getItem(storageKey).then(raw => {
      if (!active || !raw) return;
      setOverrides(parseNutritionOverrides(raw, fingerprint, ingredients.length));
    }).catch(() => { if (active) setError(true); }).finally(() => { if (active) setReady(true); });
    return () => { active = false; };
  }, [storageKey, fingerprint, ingredients.length]);
  const result = useMemo(() => calculateNutrition(ingredients, scale, hasDeclaredServings ? servings : NaN, overrides), [ingredients, scale, servings, hasDeclaredServings, overrides]);
  const matches = useMemo(() => searchNutritionFoods(query), [query]);
  const foodName = (food: { fr: string; en: string }) => i18n.language.startsWith('fr') ? food.fr : food.en;
  const number = (value: number, upper = false) => new Intl.NumberFormat(i18n.language, { maximumFractionDigits: 1 }).format(upper ? Math.ceil(value * 10) / 10 : value);
  const save = async (reset = false) => {
    if (editing === null || writePending.current || !ready) return;
    const amount = parsePositiveAmount(grams);
    if (!reset && (!amount || !foodsById.has(selected))) return;
    const next = { ...overrides };
    if (reset) delete next[editing];
    else next[editing] = { foodId: selected, grams: amount! };
    writePending.current = true; setSaving(true);
    try {
      await AsyncStorage.setItem(storageKey, JSON.stringify({ fingerprint, overrides: next }));
      setOverrides(next); setEditing(null); setError(false);
    } catch { setError(true); }
    finally { writePending.current = false; setSaving(false); }
  };
  const openLine = (index: number) => {
    const line = result.lines[index];
    setSelected(line.food?.id ?? ''); setGrams(line.grams ? String(Number(line.grams.toFixed(3))) : '');
    setQuery(line.food ? '' : line.label); setEditing(index);
  };

  return <AppCard style={styles.box}>
    <TouchableOpacity accessibilityRole="button" accessibilityState={{ expanded }} style={styles.header} onPress={() => setExpanded(!expanded)}>
      <View style={styles.grow}><Text style={styles.title}>{t(onUse ? 'nutrition.estimateTitle' : 'recipeDetail.nutritionTitle')}</Text>
        <Text style={styles.caption}>{t(onUse ? 'nutrition.estimateCaption' : 'nutrition.perPerson')}</Text></View>
      <AppIcon name={expanded ? 'minus' : 'plus'} />
    </TouchableOpacity>
    {expanded && <>
      {!ready ? <DelayedSpinner color={colors.primary} accessibilityLabel={t('nutrition.loading')} /> : <>
        <Text style={styles.caption} accessibilityLiveRegion="polite">{t(result.complete ? 'nutrition.estimate' : 'nutrition.partial', { count: result.covered, total: result.total })}</Text>
        <View style={styles.grid}>
          {nutrientKeys.map(key => <View key={key} style={styles.stat}>
            <Text style={styles.value}>{result.perPerson[key] === null ? '—' : `${result.upperBounds.includes(key) ? '≤ ' : ''}${number(result.perPerson[key]!, result.upperBounds.includes(key))} ${key === 'calories' ? 'kcal' : key === 'sodium' ? 'mg' : 'g'}`}</Text>
            <Text style={styles.caption}>{t(`recipeDetail.${labels[key]}`)}</Text>
          </View>)}
        </View>
        <Text style={styles.caption}>{t(hasDeclaredServings ? 'nutrition.scaling' : 'nutrition.noServings', { count: servings })}</Text>
        {!result.complete && <Text style={styles.caption}>{t('nutrition.partialHelp')}</Text>}
        {result.energyEstimated && <Text style={styles.caption}>{t('nutrition.energyEstimated')}</Text>}
        <ActionButton appearance="plain" icon="pencil" label={t('nutrition.review')} onPress={() => setReview(true)} />
        {onUse && hasDeclaredServings && result.covered > 0 && <ActionButton label={t('nutrition.useEstimate')}
          onPress={() => onUse(result.perPerson, result.upperBounds)} />}
      </>}
      {error && <Text accessibilityRole="alert" style={styles.error}>{t('nutrition.storageError')}</Text>}
    </>}
    <FormDialog visible={review} busy={saving} title={t(editing === null ? 'nutrition.review' : 'nutrition.editMatch')} onClose={() => { if (!writePending.current) { setReview(false); setEditing(null); } }}>
      {editing === null ? <>
        <TouchableOpacity accessibilityRole="button" accessibilityState={{ expanded: showMethod }} style={styles.header} onPress={() => setShowMethod(!showMethod)}>
          <Text style={[styles.link, styles.grow]}>{t('nutrition.method')}</Text><AppIcon name={showMethod ? 'minus' : 'plus'} />
        </TouchableOpacity>
        {showMethod && <View style={{ gap: 12 }}>
        <Text style={styles.caption}>{t('nutrition.source')}</Text>
        <Text style={styles.caption}>{t(hasDeclaredServings ? 'nutrition.scalingDetails' : 'nutrition.noServings', { count: servings })}</Text>
        <Text style={styles.caption}>{t('nutrition.assumptions')}</Text>
        <Text style={styles.caption}>{t('nutrition.missingValues')}</Text>
        </View>}
        {result.lines.map(line => <TouchableOpacity key={line.index} style={styles.line} accessibilityRole="button" onPress={() => openLine(line.index)}>
          <Text style={styles.lineTitle}>{line.label || t('nutrition.unnamed')}</Text>
          <Text style={styles.caption}>{line.food ? foodName(line.food) : t('nutrition.foodUnknown')}</Text>
          <Text style={styles.caption}>{line.grams !== undefined ? `${line.estimatedWeight ? '≈ ' : ''}${number(line.grams * scale)} g · ${t(line.manual ? 'nutrition.manual' : 'nutrition.automatic')}` : t('nutrition.massUnknown')}</Text>
          <Text style={styles.link}>{t('nutrition.adjust')}</Text>
        </TouchableOpacity>)}
      </> : <>
        <Text style={styles.lineTitle}>{result.lines[editing].label}</Text>
        <Text style={styles.caption}>{t(hasDeclaredServings ? 'nutrition.baseAmount' : 'nutrition.baseAmountUnknown', { count: baseServings })}</Text>
        <FormField label={t('nutrition.grams')} value={grams} onChangeText={setGrams} keyboardType="decimal-pad" />
        <Text style={styles.caption}>{t('nutrition.selectedFood')}</Text>
        <Text style={styles.lineTitle}>{foodsById.has(selected) ? foodName(foodsById.get(selected)!) : t('nutrition.foodUnknown')}</Text>
        <SearchField accessibilityLabel={t('nutrition.search')} placeholder={t('nutrition.search')} value={query} onChangeText={setQuery} onClear={() => setQuery('')} />
        {query.trim() !== '' && <Text style={styles.caption}>{t(matches.length ? 'nutrition.searchHelp' : 'nutrition.noResults')}</Text>}
        {matches.map(food => <TouchableOpacity key={food.id} style={[styles.line, selected === food.id && { backgroundColor: colors.primaryLight, borderColor: colors.outline, borderWidth: 1 }]} accessibilityRole="radio" accessibilityState={{ checked: selected === food.id }} onPress={() => { setSelected(food.id); setQuery(''); }}>
          <View style={styles.header}><Text style={[styles.lineTitle, styles.grow]}>{foodName(food)}</Text></View>
        </TouchableOpacity>)}
        {error && <Text style={styles.error}>{t('nutrition.storageError')}</Text>}
        <ActionButton primary label={t('nutrition.save')} loading={saving} disabled={!ready || !parsePositiveAmount(grams) || !foodsById.has(selected)} onPress={() => { void save(); }} />
        {overrides[editing] && <ActionButton label={t('nutrition.reset')} disabled={saving} onPress={() => { void save(true); }} />}
        <ActionButton label={t('common.cancel')} disabled={saving} onPress={() => setEditing(null)} />
      </>}
    </FormDialog>
  </AppCard>;
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  box: { gap: 12 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 48 },
  grow: { flex: 1 }, title: { color: colors.textPrimary, fontSize: typography.size.xl, fontWeight: '700' },
  caption: { color: colors.textSecondary, fontSize: typography.size.sm, lineHeight: 21 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  stat: { flexGrow: 1, flexBasis: 125, paddingVertical: 8 },
  value: { color: colors.textPrimary, fontSize: typography.size.lg, fontWeight: '600', fontVariant: ['tabular-nums'] },
  line: { ...groupedRow(colors), paddingVertical: 12, gap: 4 },
  lineTitle: { color: colors.textPrimary, fontSize: typography.size.md, fontWeight: '500' },
  link: { color: colors.accentText, fontSize: typography.size.sm },
  error: { color: colors.error, fontSize: typography.size.sm },
});
