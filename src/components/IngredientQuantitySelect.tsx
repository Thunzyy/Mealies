import { useState } from 'react';
import { Keyboard, ScrollView, StyleSheet, Text, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Select } from 'heroui-native/select';
import { useTranslation } from 'react-i18next';
import AppIcon from './AppIcon';
import ActionButton from './ActionButton';
import FormDialog from './FormDialog';
import FormField from './FormField';
import { parseIngredientQuantity } from '../lib/ingredientEditing';
import { fieldSurface, useThemedStyles, typography, corners, type ThemeColors } from '../theme';

const PRESETS = ['0.25', '0.5', '1', '2', '3', '4', '5', '10', '20', '25', '50', '75', '100', '125', '150', '200', '250', '300', '400', '500', '750', '1000'];
interface Props { value: string; label: string; onChange: (quantity: string) => void }

export default function IngredientQuantitySelect({ value, label, onChange }: Props) {
  const { t, i18n } = useTranslation();
  const styles = useThemedStyles(createStyles);
  const { height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const optionsHeight = Math.min(300, Math.max(96, (height - insets.top - insets.bottom) * 0.45));
  const [open, setOpen] = useState(false);
  const [custom, setCustom] = useState(false);
  const [draft, setDraft] = useState('');
  const format = (quantity: string) => i18n.language.startsWith('fr') ? quantity.replace('.', ',') : quantity;
  const choices = value && !PRESETS.includes(value) ? [value, ...PRESETS] : PRESETS;
  const invalid = parseIngredientQuantity(draft) === null;
  const apply = () => {
    if (invalid) return;
    onChange(draft.trim()); setCustom(false);
  };
  return <>
    <Select presentation="dialog" isOpen={open} onOpenChange={next => { if (next) Keyboard.dismiss(); setOpen(next); }}
      value={{ value: value || '__none', label: value ? format(value) : t('recipeEdit.quantityShort') }}
      onValueChange={option => {
        if (!option) return;
        setOpen(false);
        if (option.value === '__custom') { setDraft(value); setCustom(true); }
        else onChange(option.value === '__none' ? '' : option.value);
      }}>
      <Select.Trigger variant="unstyled" accessibilityLabel={label} accessibilityValue={{ text: value }} style={styles.trigger}>
        <Text numberOfLines={1} style={styles.value}>{value ? format(value) : t('recipeEdit.quantityShort')}</Text>
        <AppIcon name="chevron-down" size={16} />
      </Select.Trigger>
      <Select.Portal unstable_accessibilityContainerViewIsModal>
        <Select.Overlay />
        <Select.Content presentation="dialog" isSwipeable={false} style={styles.menu}>
          <ScrollView showsVerticalScrollIndicator={false} style={[styles.options, { height: optionsHeight }]} nestedScrollEnabled keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag">
            {['__custom', '__none', ...choices].map(quantity => {
              const text = quantity === '__custom' ? t('recipeEdit.customQuantity')
                : quantity === '__none' ? t('recipeEdit.noQuantity') : format(quantity);
              return <Select.Item key={quantity} value={quantity} label={text} accessibilityLabel={text} style={[styles.option, (quantity === value || (quantity === '__none' && !value)) && styles.optionSelected]}>
                <Select.ItemLabel style={styles.optionLabel} />
              </Select.Item>;
            })}
          </ScrollView>
        </Select.Content>
      </Select.Portal>
    </Select>
    {custom && <FormDialog visible title={t('ingredientReview.quantityLabel')} onClose={() => setCustom(false)}
      footer={<ActionButton primary label={t('common.apply')} disabled={invalid} onPress={apply} />}>
      <FormField label={label} value={draft} onChangeText={setDraft} keyboardType="decimal-pad" autoFocus
        isInvalid={invalid} onSubmitEditing={apply} />
      {invalid && <Text accessibilityRole="alert" style={styles.error}>{t('recipeEdit.invalidIngredientQuantity')}</Text>}
    </FormDialog>}
  </>;
}
const createStyles = (colors: ThemeColors) => StyleSheet.create({
  trigger: { ...fieldSurface(colors), minHeight: 48, paddingHorizontal: 8, paddingVertical: 8,
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 4 },
  value: { color: colors.textPrimary, fontSize: typography.size.md, flexShrink: 1 },
  menu: { width: '90%', maxWidth: 360, borderRadius: corners.card, overflow: 'hidden', backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1, padding: 4 },
  options: { flexGrow: 0, flexShrink: 1 },
  option: { borderRadius: corners.field, minHeight: 48, paddingHorizontal: 12, paddingVertical: 10 },
  optionSelected: { backgroundColor: colors.primaryLight, borderWidth: 1, borderColor: colors.outline },
  optionLabel: { color: colors.textPrimary, fontSize: typography.size.md },
  error: { color: colors.error, fontSize: typography.size.sm },
});
