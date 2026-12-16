import { useRef, useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';
import { Switch } from './controls/Switch';
import { useTranslation } from 'react-i18next';
import { AppAlert as Alert } from '../lib/appAlert';
import { compileRules, readRules } from '../lib/cookbookRules';
import { spacing, typography, useTheme, useThemedStyles, type ThemeColors } from '../theme';
import type { Cookbook, CookbookInput } from '../types';
import { Card } from './controls/Card';
import CookbookRuleEditor from './CookbookRuleEditor';
import FormDialog from './FormDialog';

interface Props {
  editing: Cookbook | null;
  initialPosition?: number;
  onSave: (data: CookbookInput) => Promise<void>;
  onClose: () => void;
}

export default function CookbookEditorDialog({ editing, initialPosition = 0, onSave, onClose }: Props) {
  const { t } = useTranslation();
  const { theme } = useTheme();
  const styles = useThemedStyles(createStyles);
  const [name, setName] = useState(editing?.name ?? '');
  const [description, setDescription] = useState(editing?.description ?? '');
  const [isPublic, setIsPublic] = useState(editing?.public ?? false);
  const [rules, setRules] = useState(() => editing ? readRules(editing) : []);
  const [rulesChanged, setRulesChanged] = useState(false);
  const compiled = compileRules(rules ?? []);
  const [saving, setSaving] = useState(false);
  const saveInFlight = useRef(false);

  const handleSave = async () => {
    const trimmedName = name.trim();
    if (!trimmedName || saveInFlight.current || (rulesChanged && compiled.error)) return;
    saveInFlight.current = true;
    setSaving(true);
    try {
      const data = {
        ...editing,
        name: trimmedName,
        description: description.trim(),
        public: isPublic,
        position: editing?.position ?? initialPosition,
      };
      if (rulesChanged) data.queryFilterString = compiled.query;
      await onSave(data);
      onClose();
    } catch (e) {
      Alert.alert(t('common.error'), e instanceof Error ? e.message : t('cookbooks.genericSaveError'));
    } finally {
      saveInFlight.current = false;
      setSaving(false);
    }
  };

  return (
    <FormDialog nativePickers fullScreen visible title={editing ? t('cookbooks.editTitle') : t('cookbooks.newTitle')}
      busy={saving} onClose={onClose} confirm={{ label: editing ? t('cookbooks.save') : t('cookbooks.create'),
        loading: saving, disabled: !name.trim() || Boolean(rulesChanged && compiled.error), onPress: handleSave }}>
      <Card><View style={styles.group}>
        <View style={styles.field}>
          <Text style={styles.label}>{t('cookbooks.namePlaceholder')}</Text>
          <TextInput style={styles.input} keyboardAppearance={theme} value={name} onChangeText={setName}
            accessibilityLabel={t('cookbooks.namePlaceholder')} editable={!saving} />
        </View>
        <View style={[styles.field, styles.divided]}>
          <Text style={styles.label}>{t('cookbooks.descriptionPlaceholder')}</Text>
          <TextInput style={styles.input} keyboardAppearance={theme} value={description} onChangeText={setDescription}
            accessibilityLabel={t('cookbooks.descriptionPlaceholder')} editable={!saving}
            multiline scrollEnabled={false} textAlignVertical="top" />
        </View>
      </View></Card>
      <Card><View style={styles.group} pointerEvents={saving ? 'none' : 'auto'} accessibilityElementsHidden={saving}
        importantForAccessibility={saving ? 'no-hide-descendants' : 'auto'}>
        <CookbookRuleEditor rules={rules} raw={editing?.queryFilterString ?? ''} error={rulesChanged ? compiled.error : undefined}
          onChange={next => { setRules(next); setRulesChanged(true); }} />
      </View></Card>
      <Card><View style={styles.publicRow}>
        <Text style={styles.publicLabel}>{t('cookbooks.publicLabel')}</Text>
        <Switch isSelected={isPublic} onSelectedChange={setIsPublic} disabled={saving} accessibilityLabel={t('cookbooks.publicLabel')} />
      </View></Card>
    </FormDialog>
  );
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  group: { padding: spacing.md, gap: 12 },
  field: { gap: 2 },
  divided: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border, paddingTop: 12 },
  label: { fontSize: typography.size.sm, fontWeight: '600', color: colors.textSecondary },
  input: { paddingHorizontal: 0, paddingVertical: 6, minHeight: 44, fontSize: 17, lineHeight: 24, color: colors.textPrimary },
  publicRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, padding: spacing.md },
  publicLabel: { flex: 1, ...typography.listBody, color: colors.textPrimary },
});
