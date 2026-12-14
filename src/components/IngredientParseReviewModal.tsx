import AppIcon from './AppIcon';
import { useEffect, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';
import SafeKeyboardAvoidingView from './SafeKeyboardAvoidingView';
import ActionButton from './ActionButton';
import CloseButton from './CloseButton';
import ScreenHeading from './ScreenHeading';
import FormField from './FormField';
import Modal from './AppModal';
import { useTranslation } from 'react-i18next';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { api } from '../lib/mealieApi';
import { type ThemeColors, useThemedStyles, useTheme, groupedRow, modalSurface, layout, typography } from '../theme';
import FoodOrUnitPicker from './FoodOrUnitPicker';
import type { ParsedIngredient, RecipeFood, RecipeIngredient, RecipeUnit } from '../types';
import { formatIngredientPreview } from '../lib/ingredientFormatting';
export { formatIngredientPreview } from '../lib/ingredientFormatting';

// Matches Mealie's own RecipePageParseDialog.vue -- an ingredient only gets
// pulled into the one-by-one review step if its average confidence is below
// this, or the parser found no matching Food/Unit in the server's database.
const CONFIDENCE_THRESHOLD = 0.85;

interface Props {
  visible: boolean;
  ingredientLines: string[];
  onCancel: () => void;
  onComplete: (result: RecipeIngredient[], sourceIndices: number[]) => void;
}

type Phase = 'loading' | 'review' | 'reorder' | 'error';
type PickerField = 'food' | 'unit';

// Full replication of Mealie's ingredient-parsing review flow: parse via
// the server's "nlp" parser (bundled, no AI provider needed), step through
// only the ingredients that need a human look (low confidence or an
// unmatched Food/Unit), letting the user accept, keep as plain text, pick
// an existing Food/Unit, or create a new one on the spot -- then a final
// reorder-and-confirm pass over everything before saving. Reordering uses
// up/down buttons rather than drag gestures (no new native dependency),
// same end result as Mealie's drag-to-reorder step.
export default function IngredientParseReviewModal({ visible, ingredientLines, onCancel, onComplete }: Props) {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const [phase, setPhase] = useState<Phase>('loading');
  const [errorMsg, setErrorMsg] = useState('');
  const [parsed, setParsed] = useState<ParsedIngredient[]>([]);
  const [reviewQueue, setReviewQueue] = useState<number[]>([]);
  const [reviewPos, setReviewPos] = useState(0);
  const [resolved, setResolved] = useState<RecipeIngredient[]>([]);
  const [sourceIndices, setSourceIndices] = useState<number[]>([]);
  const [picker, setPicker] = useState<{ field: PickerField; initialQuery: string } | null>(null);

  useEffect(() => {
    if (!visible) return;
    let active = true;
    setPhase('loading');
    setReviewPos(0);
    api.parseIngredients(ingredientLines)
      .then(result => {
        if (!active) return;
        const needsReview = result
          .map((p, i) => ({ p, i }))
          .filter(({ p }) =>
            (p.confidence.average ?? 0) < CONFIDENCE_THRESHOLD
            || !p.ingredient.food?.id
            || !p.ingredient.unit?.id
          )
          .map(({ i }) => i);
        setParsed(result);
        setResolved(result.map(p => p.ingredient));
        setSourceIndices(result.map((_, index) => index));
        setReviewQueue(needsReview);
        setPhase(needsReview.length > 0 ? 'review' : 'reorder');
      })
      .catch(e => {
        if (!active) return;
        setErrorMsg(e instanceof Error ? e.message : t('ingredientReview.genericParseError'));
        setPhase('error');
      });
    return () => { active = false; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  if (!visible) return null;

  const currentIdx: number | undefined = reviewQueue[reviewPos];
  const currentParsed = currentIdx != null ? parsed[currentIdx] : null;
  const currentIngredient = currentIdx != null ? resolved[currentIdx] : null;

  const updateCurrentField = (field: PickerField, value: RecipeFood | RecipeUnit | undefined) => {
    if (currentIdx == null) return;
    setResolved(prev => prev.map((ing, i) => i === currentIdx ? { ...ing, [field]: value, display: undefined } : ing));
  };

  const updateCurrentNote = (value: string) => {
    if (currentIdx == null) return;
    setResolved(prev => prev.map((ing, i) => i === currentIdx ? { ...ing, note: value } : ing));
  };

  const advanceReview = (accept: boolean) => {
    if (currentIdx == null) return;
    if (!accept) {
      const original = parsed[currentIdx]?.input ?? '';
      setResolved(prev => prev.map((ing, i) => i === currentIdx
        ? { note: original, originalText: original, disableAmount: true }
        : ing
      ));
    } else {
      setResolved(prev => prev.map((ing, i) => i === currentIdx ? { ...ing, disableAmount: false } : ing));
    }
    const nextPos = reviewPos + 1;
    if (nextPos >= reviewQueue.length) {
      setPhase('reorder');
    } else {
      setReviewPos(nextPos);
    }
  };

  const handlePickerSelect = (item: RecipeFood | RecipeUnit) => {
    if (!picker || currentIdx == null || !currentParsed) return;
    const field = picker.field;
    // Choosing an existing food/unit is a local draft change. Saving global
    // aliases here would mutate Mealie even if the recipe editor is cancelled.
    updateCurrentField(field, item);
    setPicker(null);
  };

  const moveRow = (index: number, direction: -1 | 1) => {
    setResolved(prev => {
      const next = [...prev];
      const swapWith = index + direction;
      if (swapWith < 0 || swapWith >= next.length) return prev;
      [next[index], next[swapWith]] = [next[swapWith], next[index]];
      return next;
    });
    setSourceIndices(prev => {
      const next = [...prev];
      const swapWith = index + direction;
      if (swapWith < 0 || swapWith >= next.length) return prev;
      [next[index], next[swapWith]] = [next[swapWith], next[index]];
      return next;
    });
  };

  const removeRow = (index: number) => {
    setResolved(prev => prev.filter((_, i) => i !== index));
    setSourceIndices(prev => prev.filter((_, i) => i !== index));
  };

  const renderFieldRow = (label: string, field: PickerField, value?: RecipeFood | RecipeUnit) => {
    const matched = !!value?.id;
    const guessedName = value?.name;
    return (
      <View style={styles.fieldRow}>
        <Text style={styles.fieldLabel}>{label}</Text>
        <View style={styles.fieldValue}>
          {matched ? (
            <View style={styles.statusRow}><Text style={styles.matchedText}>{t('ingredientReview.matchedText', { name: guessedName })}</Text></View>
          ) : guessedName ? (
            <View style={styles.statusRow}><AppIcon name="warning" size={18} color={colors.warning} /><Text style={styles.unmatchedText}>{t('ingredientReview.unmatchedText', { name: guessedName })}</Text></View>
          ) : (
            <Text style={styles.noneText}>{field === 'unit' ? t('recipeEdit.noUnit') : t('ingredientReview.noneDetected')}</Text>
          )}
        </View>
        <ActionButton label={matched ? t('ingredientReview.changeButton') : guessedName ? t('ingredientReview.resolveButton') : t('ingredientReview.addButton')}
          onPress={() => setPicker({ field, initialQuery: guessedName ?? '' })} />
        {field === 'unit' && value && <ActionButton compact appearance="plain" icon="x"
          label={t('ingredientReview.removeUnit')} onPress={() => updateCurrentField('unit', undefined)} />}
      </View>
    );
  };

  return (
    <Modal visible={visible} page transparent onRequestClose={onCancel}>
      <SafeKeyboardAvoidingView behavior="padding" bottomInset={insets.bottom + 12} style={[styles.overlay, { paddingTop: insets.top + 12,
          paddingLeft: Math.max(layout.screenInset, insets.left + 12), paddingRight: Math.max(layout.screenInset, insets.right + 12) }]}>
      <View style={styles.container}>
        <ScreenHeading title={t('ingredientReview.title')} variant="modal"
          actions={<CloseButton label={t('common.cancel')} onPress={onCancel} />} />
        <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={styles.body}>

        {phase === 'loading' && (
          <View style={styles.centered}>
            <ActivityIndicator color={colors.primary} size="large" />
            <Text style={styles.loadingText}>{t('ingredientReview.parsingText')}</Text>
          </View>
        )}

        {phase === 'error' && (
          <View style={styles.centered}>
            <Text style={styles.errorText}>{errorMsg}</Text>
            <ActionButton label={t('ingredientReview.close')} onPress={onCancel} />
          </View>
        )}

        {phase === 'review' && currentParsed && currentIngredient && (
          <View style={styles.reviewContainer}>
            <Text style={styles.progressText}>
              {t('ingredientReview.progressText', { current: reviewPos + 1, total: reviewQueue.length })}
            </Text>
            <View style={styles.reviewCard}>
              <Text style={styles.originalLabel}>{t('ingredientReview.originalLabel')}</Text>
              <Text style={styles.originalText}>{currentParsed.input}</Text>

              <Text style={styles.confidenceText}>
                {t('ingredientReview.confidenceText', { percent: Math.round((currentParsed.confidence.average ?? 0) * 100) })}
              </Text>

              <View style={styles.divider} />

              <View style={styles.fieldRow}>
                <Text style={styles.fieldLabel}>{t('ingredientReview.quantityLabel')}</Text>
                <Text style={styles.fieldValueText}>{currentIngredient.quantity ?? '—'}</Text>
              </View>
              {renderFieldRow(t('ingredientReview.unitLabel'), 'unit', currentIngredient.unit)}
              {renderFieldRow(t('ingredientReview.foodLabel'), 'food', currentIngredient.food)}
                <FormField label={t('ingredientReview.noteLabel')}
                  value={currentIngredient.note ?? ''}
                  onChangeText={updateCurrentNote}
                  placeholder={t('ingredientReview.notePlaceholder')}
                  placeholderTextColor={colors.textDisabled}
                />
            </View>

            <View style={styles.reviewActions}>
              <ActionButton style={styles.reviewAction} label={t('ingredientReview.keepAsText')} onPress={() => advanceReview(false)} />
              <ActionButton style={styles.reviewAction} primary label={t('ingredientReview.acceptContinue')} onPress={() => advanceReview(true)} />
            </View>
          </View>
        )}

        {phase === 'reorder' && (
          <>
            <Text style={styles.reorderHint}>{t('ingredientReview.reorderHint')}</Text>
            <View style={styles.reorderList}>
              {resolved.map((ing, i) => (
                <View key={i} style={styles.reorderRow}>
                  <View style={styles.reorderMoveBtns}>
                    <ActionButton compact appearance="plain" icon="arrow-up" label={t('common.moveUp')} disabled={i === 0} onPress={() => moveRow(i, -1)} />
                    <ActionButton compact appearance="plain" icon="arrow-down" label={t('common.moveDown')} disabled={i === resolved.length - 1} onPress={() => moveRow(i, 1)} />
                  </View>
                  <Text style={styles.reorderText}>{formatIngredientPreview(ing)}</Text>
                  <ActionButton compact appearance="plain" icon="x" label={t('common.remove')} onPress={() => removeRow(i)} />
                </View>
              ))}
            </View>
            <ActionButton primary label={t('ingredientReview.saveButton', { count: resolved.length })} onPress={() => onComplete(resolved, sourceIndices)} />
          </>
        )}
        </ScrollView>
      </View>
      </SafeKeyboardAvoidingView>

      {picker && (
        <FoodOrUnitPicker
          visible
          title={picker.field === 'food' ? t('ingredientReview.pickFoodTitle') : t('ingredientReview.pickUnitTitle')}
          initialQuery={picker.initialQuery}
          search={async (q: string) => {
            const data = picker.field === 'food' ? await api.getFoods(q) : await api.getUnits(q);
            return data.items;
          }}
          create={(name: string) => picker.field === 'food' ? api.createFood({ name }) : api.createUnit({ name })}
          onSelect={handlePickerSelect}
          onClose={() => setPicker(null)}
        />
      )}
    </Modal>
  );
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  overlay: { flex: 1, paddingHorizontal: layout.screenInset, backgroundColor: 'rgba(0,0,0,0.4)' },
  container: { ...modalSurface(colors), flex: 1, width: '100%', maxWidth: 520, alignSelf: 'center', padding: layout.cardPadding },
  body: { gap: 16, paddingBottom: 8 },
  statusRow: { flexDirection: 'row', alignItems: 'center', gap: 4, flexShrink: 1 },
  centered: { minHeight: 160, alignItems: 'center', justifyContent: 'center', gap: 16 },
  loadingText: { color: colors.textSecondary, fontSize: typography.size.md },
  errorText: { color: colors.error, fontSize: typography.size.md, textAlign: 'center' },
  reviewContainer: { gap: 16 },
  progressText: { fontSize: typography.size.sm, fontWeight: typography.weight.semibold, color: colors.textSecondary, textAlign: 'center' },
  reviewCard: { gap: 12 },
  originalLabel: { fontSize: typography.size.sm, color: colors.textSecondary },
  originalText: { fontSize: typography.size.lg, color: colors.textPrimary, fontWeight: typography.weight.semibold },
  confidenceText: { fontSize: typography.size.sm, color: colors.textSecondary },
  divider: { height: 1, backgroundColor: colors.border, marginVertical: 4 },
  fieldRow: { ...groupedRow(colors), flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8, paddingVertical: 8 },
  fieldLabel: { minWidth: 70, fontSize: typography.size.sm, color: colors.textSecondary, fontWeight: typography.weight.medium },
  fieldValue: { flex: 1, minWidth: 120 },
  fieldValueText: { flex: 1, fontSize: typography.size.md, color: colors.textPrimary },
  matchedText: { flexShrink: 1, fontSize: typography.size.md, color: colors.success, fontWeight: typography.weight.medium },
  unmatchedText: { flexShrink: 1, fontSize: typography.size.md, color: colors.warning, fontWeight: typography.weight.medium },
  noneText: { fontSize: typography.size.md, color: colors.textDisabled },
  reviewActions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  reviewAction: { flexGrow: 1, flexBasis: 160 },
  reorderHint: { fontSize: typography.size.md, color: colors.textSecondary, textAlign: 'center' },
  reorderList: { gap: 8 },
  reorderRow: { ...groupedRow(colors), flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 8 },
  reorderMoveBtns: { gap: 4 },
  reorderText: { flex: 1, fontSize: typography.size.md, color: colors.textPrimary },
});
