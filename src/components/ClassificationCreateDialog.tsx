import { useEffect, useRef, useState } from 'react';
import { StyleSheet, Text } from 'react-native';
import { useTranslation } from 'react-i18next';
import ActionButton from './ActionButton';
import FormDialog from './FormDialog';
import FormField from './FormField';
import { api } from '../lib/mealieApi';
import { ensureRecipeClassification, type ClassificationKind, type ClassificationResult } from '../lib/recipeClassification';
import { typography, useThemedStyles, type ThemeColors } from '../theme';

interface Props { kind: ClassificationKind; onCreated: (result: ClassificationResult) => void; onClose: () => void; isCurrent: () => boolean }

export default function ClassificationCreateDialog({ kind, onCreated, onClose, isCurrent }: Props) {
  const { t } = useTranslation();
  const styles = useThemedStyles(createStyles);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const active = useRef(true);
  const inFlight = useRef(false);
  const completed = useRef(false);
  useEffect(() => { active.current = true; return () => { active.current = false; }; }, []);
  const close = () => {
    if (inFlight.current) return;
    active.current = false; onClose();
  };
  const submit = async () => {
    if (inFlight.current || completed.current || !active.current || !isCurrent() || !name.trim()) return;
    inFlight.current = true; setBusy(true); setError(null);
    try {
      const result = await ensureRecipeClassification(name, kind, kind === 'tags'
        ? { load: api.getTags, create: api.createTag } : { load: api.getCategories, create: api.createCategory }, t, () => active.current && isCurrent());
      if (!active.current || !isCurrent() || !result) return;
      completed.current = true;
      onCreated(result); onClose();
    } catch {
      if (active.current && isCurrent()) setError(t('recipeEdit.classificationCreateError'));
    } finally {
      inFlight.current = false;
      if (active.current && isCurrent()) setBusy(false);
    }
  };
  return <FormDialog visible title={t(kind === 'tags' ? 'recipeEdit.addTag' : 'recipeEdit.addCategory')} busy={busy} onClose={close}
    footer={<ActionButton primary label={t('common.add')} loading={busy} disabled={busy || !name.trim()} onPress={submit} />}>
    <FormField label={t('recipeEdit.classificationName')} value={name} onChangeText={setName} autoFocus
      autoCapitalize="sentences" isDisabled={busy} editable={!busy} onSubmitEditing={() => { void submit(); }} />
    {error && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
  </FormDialog>;
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  error: { fontSize: typography.size.md, color: colors.error },
});
