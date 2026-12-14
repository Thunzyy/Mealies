import { useEffect, useState, type ReactNode } from 'react';
import { ActivityIndicator, Keyboard, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import FormField from './FormField';
import { Input } from 'heroui-native/input';
import IngredientQuantitySelect from './IngredientQuantitySelect';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Select } from 'heroui-native/select';
import AppIcon from './AppIcon';
import ActionButton from './ActionButton';
import SearchField from './SearchField';
import { api } from '../lib/mealieApi';
import { changeIngredientUnit, commonIngredientUnits, ingredientRecordUnitLabel, parseIngredientQuantity, type IngredientFields as Fields } from '../lib/ingredientEditing';
import type { RecipeUnit } from '../types';
import { useThemedStyles, useTheme, fieldSurface, typography, corners, type ThemeColors } from '../theme';

interface Props { value: Fields; index: number; onChange: (patch: Partial<Fields>) => void; actions?: ReactNode }

export default function IngredientFields({ value, index, onChange, actions }: Props) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const { height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const optionsHeight = Math.min(260, Math.max(96, (height - insets.top - insets.bottom) * 0.45));
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [units, setUnits] = useState<RecipeUnit[]>([]);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!open) return;
    let active = true;
    setLoading(true); setFailed(false);
    api.getUnits().then(data => { if (active) setUnits(data.items); })
      .catch(() => { if (active) setFailed(true); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [open, attempt]);
  const choices = new Map<string, RecipeUnit | undefined>([['', undefined], ...commonIngredientUnits.map(label => [label, undefined] as const)]);
  for (const unit of [...units, ...(value.unitRecord ? [value.unitRecord] : [])]) {
    const label = ingredientRecordUnitLabel(unit);
    if (!choices.get(label)) choices.set(label, unit);
  }
  if (value.unit && !choices.has(value.unit)) choices.set(value.unit, undefined);
  const invalid = parseIngredientQuantity(value.quantity) === null;
  const labelFor = (label: string) => t('recipeEdit.ingredientField', { field: label, number: index + 1 });
  return <View style={styles.fields}>
    <View style={styles.inline}>
      <View style={styles.quantity}>
        <IngredientQuantitySelect value={value.quantity} label={labelFor(t('ingredientReview.quantityLabel'))}
          onChange={quantity => onChange({ quantity })} />
      </View>
      <Select presentation="dialog" isOpen={open} onOpenChange={next => { if (next) { Keyboard.dismiss(); setQuery(''); } setOpen(next); }}
        value={{ value: value.unit, label: value.unit || t('recipeEdit.noUnit') }}
        onValueChange={option => {
          if (!option || !choices.has(option.value)) return;
          onChange(changeIngredientUnit(value, option.value, choices.get(option.value))); setOpen(false);
        }}>
        <Select.Trigger variant="unstyled" accessibilityLabel={labelFor(t('ingredientReview.unitLabel'))}
          accessibilityValue={{ text: value.unit || t('recipeEdit.noUnit') }} style={styles.unitTrigger}>
          <Text style={styles.unitValue}>{value.unit || t('ingredientReview.unitLabel')}</Text>
          <AppIcon name="chevron-down" size={16} />
        </Select.Trigger>
        <Select.Portal unstable_accessibilityContainerViewIsModal>
          <Select.Overlay />
          <Select.Content presentation="dialog" isSwipeable={false} style={styles.menu}>
            <SearchField value={query} onChangeText={setQuery} onClear={() => setQuery('')}
              accessibilityLabel={t('filterModal.searchPlaceholder')} placeholder={t('filterModal.searchPlaceholder')} />
            {loading && <ActivityIndicator color={colors.primary} />}
            {failed && <View style={styles.fields}>
              <Text accessibilityRole="alert" style={styles.error}>{t('common.searchUnavailable')}</Text>
              <ActionButton label={t('common.retry')} icon="refresh" onPress={() => setAttempt(previous => previous + 1)} />
            </View>}
            <ScrollView showsVerticalScrollIndicator={false} style={[styles.options, { height: optionsHeight }]} nestedScrollEnabled keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag">
              {[...choices].filter(([unit, record]) =>
                `${unit} ${record?.name ?? ''}`.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase())).map(([unit]) => {
                const text = unit || t('recipeEdit.noUnit');
                return <Select.Item key={unit} value={unit} label={text} accessibilityLabel={text} disabled={loading} style={[styles.option, unit === value.unit && styles.optionSelected]}>
                  <Select.ItemLabel style={styles.unitValue} />
                </Select.Item>;
              })}
            </ScrollView>
          </Select.Content>
        </Select.Portal>
      </Select>
      <Input accessibilityLabel={labelFor(t('recipeEdit.ingredientName'))} placeholder={t('recipeEdit.ingredientName')}
        value={value.name} onChangeText={name => onChange({ name })} style={styles.name} />
      {actions}
    </View>
    {invalid && <Text accessibilityRole="alert" style={styles.error}>{t('recipeEdit.invalidIngredientQuantity')}</Text>}
    {!!value.note && <FormField label={t('ingredientReview.noteLabel')} accessibilityLabel={labelFor(t('ingredientReview.noteLabel'))}
      value={value.note} onChangeText={note => onChange({ note })} multiline />}
  </View>;
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  fields: { gap: 12, width: '100%' },
  inline: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  name: { ...fieldSurface(colors), flex: 1, minWidth: 0, minHeight: 48, height: 'auto', paddingHorizontal: 10,
    paddingVertical: 10, fontSize: typography.size.md, color: colors.textPrimary },
  quantity: { width: 68, flexShrink: 0 },
  unitTrigger: { ...fieldSurface(colors), flexShrink: 0, maxWidth: 160, minHeight: 48, paddingHorizontal: 8,
    paddingVertical: 10, flexDirection: 'row', alignItems: 'center', gap: 4 },
  unitValue: { color: colors.textPrimary, fontSize: typography.size.md, flexShrink: 1 },
  menu: { width: '90%', maxWidth: 360, borderRadius: corners.card, overflow: 'hidden', backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1, padding: 6, gap: 6 },
  options: { flexGrow: 0, flexShrink: 1 },
  optionSelected: { backgroundColor: colors.primaryLight, borderWidth: 1, borderColor: colors.outline },
  option: { borderRadius: corners.field, minHeight: 48, paddingHorizontal: 10, paddingVertical: 10 },
  error: { color: colors.error, fontSize: typography.size.sm },
});
