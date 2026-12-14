import { useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import AppSheet from './AppSheet';
import TimeWheel from './TimeWheel';
import { layout, spacing, typography, useThemedStyles, type ThemeColors } from '../theme';
import MealLabel from './MealLabel';

interface Props {
  /** breakfast / lunch / dinner, for the meal's glyph. */
  mealType?: string;
  meal: string;
  time: string;
  /** Shown under the meal, e.g. the usual hour when this day has its own. */
  note?: string;
  disabled?: boolean;
  /** Whether this row's wheel is shown. The parent keeps one wheel open at a time. */
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onChange: (time: string) => Promise<boolean | void>;
}

export default function MealTimeStepper({ meal, mealType, time, note, disabled, open, onOpenChange, onChange }: Props) {
  const { t } = useTranslation();
  const styles = useThemedStyles(createStyles);
  const [draft, setDraft] = useState(time);
  const choose = () => {
    if (open) { onOpenChange(false); return; }
    setDraft(time);
    onOpenChange(true);
  };
  const confirm = async () => {
    if (draft === time || await onChange(draft) !== false) onOpenChange(false);
  };
  return <View style={styles.block}>
    <View style={styles.row}>
      <View style={styles.label}>
        <MealLabel type={mealType ?? ''} label={meal} style={styles.meal} />
        {note ? <Text style={styles.note}>{note}</Text> : null}
      </View>
      <TouchableOpacity accessibilityRole="button" accessibilityLabel={`${t('mealPlan.chooseHour', { meal })} · ${[time, note].filter(Boolean).join(' · ')}`}
        accessibilityState={{ disabled, expanded: open }} accessibilityLiveRegion="polite"
        disabled={disabled} onPress={choose} style={[styles.timeButton, open && styles.timeButtonOpen]}>
        <Text style={styles.time}>{time}</Text>
      </TouchableOpacity>
    </View>
    {open && <AppSheet visible title={meal} busy={disabled} onClose={() => onOpenChange(false)}
      confirm={{ label: t('common.ok'), loading: disabled, onPress: confirm }}>
      <TimeWheel time={draft} onChange={setDraft} />
    </AppSheet>}
  </View>;
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  block: { gap: spacing.sm },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  label: { flex: 1, minWidth: 0 },
  meal: { color: colors.textPrimary, fontSize: typography.size.md },
  note: { color: colors.textSecondary, fontSize: typography.size.sm },
  timeButton: {
    minWidth: 64, minHeight: layout.touchTarget, justifyContent: 'center', alignItems: 'center',
    borderRadius: 10, borderWidth: 1, borderColor: colors.border, paddingHorizontal: spacing.xs,
  },
  timeButtonOpen: { borderColor: colors.outline, borderWidth: 2 },
  time: { color: colors.textPrimary, fontSize: typography.size.md, fontWeight: typography.weight.semibold, textAlign: 'center', fontVariant: ['tabular-nums'] },
});
