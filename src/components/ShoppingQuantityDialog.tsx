import { useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import ShoppingItemPhoto from './ShoppingItemPhoto';
import AppSheet from './AppSheet';
import ActionButton from './ActionButton';
import { SectionLabel } from './controls/SectionLabel';
import { SheetNote } from './controls/SheetNote';
import { Stepper, StepperInput } from './controls/Stepper';
import { AppAlert } from '../lib/appAlert';
import { parseShoppingQuantity, stepShoppingQuantity } from '../lib/shoppingPresentation';
import { ShoppingCollaborationError } from '../lib/shoppingCollaboration';
import { type ThemeColors, typography, useThemedStyles } from '../theme';
import type { ShoppingListItem } from '../types';

interface Props {
  item: ShoppingListItem;
  disabled?: boolean;
  onClose: () => void;
  onApply: (quantity?: number) => Promise<void>;
}

export default function ShoppingQuantityDialog({ item, disabled, onClose, onApply }: Props) {
  const { t } = useTranslation();
  const styles = useThemedStyles(createStyles);
  const [draft, setDraft] = useState(item.quantity ? String(item.quantity) : '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inFlight = useRef(false);
  const dismissed = useRef(false);
  const active = useRef(true);
  useEffect(() => { active.current = true; return () => { active.current = false; }; }, []);
  const parsed = parseShoppingQuantity(draft);
  const busy = saving || Boolean(disabled);
  const unit = item.unit?.abbreviation || item.unit?.name;
  const name = item.food?.name || item.note || item.display || t('shopping.itemFallback');
  // Close waits while busy; a drag can still take the sheet away during a write, which then closes it once settled.
  const close = () => {
    if (inFlight.current) { dismissed.current = true; return; }
    onClose();
  };
  const apply = async () => {
    if (inFlight.current || disabled || !parsed.valid) return;
    inFlight.current = true;
    dismissed.current = false;
    setSaving(true);
    setError(null);
    try {
      await onApply(parsed.quantity);
      if (active.current) onClose();
    } catch (failure) {
      const message = failure instanceof ShoppingCollaborationError
        ? t(`shopping.collaborationError_${failure.code}`)
        : failure instanceof Error ? failure.message : t('shopping.verifyBeforeRetry');
      if (active.current && dismissed.current) { onClose(); AppAlert.alert(t('common.error'), message); }
      else if (active.current) setError(message);
    } finally {
      inFlight.current = false;
      if (active.current) setSaving(false);
    }
  };
  return <AppSheet visible title={t('shopping.editQuantityTitle')} busy={busy} onClose={close}
    confirm={{ label: t('common.apply'), loading: saving, disabled: busy || !parsed.valid, onPress: apply }}>
    <View style={styles.product}>
      <ShoppingItemPhoto item={item} size={52} />
      <Text style={styles.name}>{name}</Text>
    </View>
    <SectionLabel>{t('shopping.quantityOptional')}</SectionLabel>
    {/* As Norish's stepper: − / + step the draft (down to no quantity, never zero), the field still takes typing. */}
    <Stepper wide decreaseLabel={t('shopping.inventory.decrease', { name })} increaseLabel={t('shopping.inventory.increase', { name })}
      canDecrement={!busy && Boolean(draft) && parsed.valid} canIncrement={!busy}
      onDecrement={() => setDraft(value => stepShoppingQuantity(value, -1))} onIncrement={() => setDraft(value => stepShoppingQuantity(value, 1))}>
      <StepperInput accessibilityLabel={t('shopping.quantityOptional')} value={draft} onChangeText={setDraft}
        placeholder={t('shopping.noQuantity')} keyboardType="decimal-pad" editable={!busy} invalid={!parsed.valid} />
    </Stepper>
    {unit ? <SheetNote>{t('shopping.quantityUnit', { unit })}</SheetNote> : null}
    <ActionButton label={t('shopping.clearQuantity')} disabled={busy || !draft} onPress={() => setDraft('')} />
    {!parsed.valid ? <SheetNote alert tone="problem">{t('shopping.invalidQuantity')}</SheetNote> : null}
    {error ? <SheetNote alert tone="problem">{error}</SheetNote> : null}
  </AppSheet>;
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  product: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  name: { flex: 1, color: colors.textPrimary, fontSize: typography.size.lg, fontWeight: typography.weight.semibold, paddingHorizontal: 8 },
});
