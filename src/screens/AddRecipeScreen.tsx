import { useCallback, useState } from 'react';
import { Keyboard, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SwitchTrack } from '../components/controls/Switch';
import { SheetLayout, SheetSurface } from '../components/AppSheet';
import FormField from '../components/FormField';
import { Card, CardRow } from '../components/controls/Card';
import { SheetNote } from '../components/controls/SheetNote';
import { AppAlert as Alert } from '../lib/appAlert';
import { CommonActions, useFocusEffect, useRoute } from '@react-navigation/native';
import { routesAfterCreate } from '../lib/newRecipeRoutes';
import { successHaptic } from '../lib/successHaptic';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useTranslation } from 'react-i18next';
import { api } from '../lib/mealieApi';
import { type ThemeColors, useThemedStyles, useTheme, layout, spacing, typography } from '../theme';
import type { RecipesStackParams } from '../navigation/RootNavigator';

type Props = {
  navigation: NativeStackNavigationProp<RecipesStackParams, 'AddRecipe'>;
};

type Mode = 'url' | 'manual';

export default function AddRecipeScreen({ navigation }: Props) {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const { t, i18n } = useTranslation();
  useFocusEffect(useCallback(() => () => Keyboard.dismiss(), []));
  const route = useRoute();
  // The sheet closes and the recipe's page opens with its editor on top, as for an existing recipe.
  const openEditor = (editor: { slug: string; name: string; autoParse?: boolean; generatePhoto?: boolean }) => navigation.dispatch(state => {
    const routes = routesAfterCreate(state.routes, route.key, editor);
    return CommonActions.reset({ ...state, routes, index: routes.length - 1 });
  });
  const [mode, setMode] = useState<Mode | null>(null);
  const [importProgress, setImportProgress] = useState('');
  const [url, setUrl] = useState('');
  const [name, setName] = useState('');
  const [loading, setLoading] = useState(false);
  const [parseAfterImport, setParseAfterImport] = useState(true);

  const handleImportUrl = async () => {
    const trimmed = url.trim();
    if (!trimmed) { Alert.alert(t('addRecipe.enterUrlAlert')); return; }
    setLoading(true);
    setImportProgress('');
    try {
      const slug = await api.createRecipeFromUrl(trimmed, {
        language: i18n.language,
        onProgress: setImportProgress,
      });
      successHaptic();
      // Matches Mealie's own web app: a freshly imported recipe opens
      // straight into the editor for review, not the read-only detail view.
      openEditor({ slug, name: t('addRecipe.importedRecipeName'), autoParse: parseAfterImport, generatePhoto: true });
    } catch (e) {
      Alert.alert(t('addRecipe.importFailedTitle'), e instanceof Error ? e.message : t('addRecipe.genericUrlImportError'));
      setLoading(false);
      setImportProgress('');
    }
  };

  const handleCreateManual = async () => {
    const trimmed = name.trim();
    if (!trimmed) { Alert.alert(t('addRecipe.enterNameAlert')); return; }
    setLoading(true);
    try {
      const slug = await api.createRecipe(trimmed);
      successHaptic();
      openEditor({ slug, name: trimmed, generatePhoto: true });
    } catch (e) {
      Alert.alert(t('common.error'), e instanceof Error ? e.message : t('addRecipe.genericCreateError'));
    } finally {
      setLoading(false);
    }
  };

  const close = () => { if (!loading) navigation.goBack(); };
  const back = () => { if (loading) return; Keyboard.dismiss(); setMode(null); };

  // A native sheet as tall as its content: first the two ways in, then the chosen one's form.
  return (
    <SheetSurface>
      <SheetLayout title={mode === 'url' ? t('addRecipe.fromLink') : mode === 'manual' ? t('addRecipe.writeYourself') : t('addRecipe.title')}
        onClose={close} onBack={mode ? back : undefined} busy={loading}
        confirm={mode === 'url' ? { label: t('addRecipe.import'), accessibilityLabel: t('addRecipe.importButton'), loading, disabled: !url.trim(), onPress: handleImportUrl }
          : mode === 'manual' ? { label: t('addRecipe.create'), accessibilityLabel: t('addRecipe.createButton'), loading, disabled: !name.trim(), onPress: handleCreateManual }
          : undefined}>
        {mode === null && <Card>
          <CardRow first icon="link" label={t('addRecipe.fromLink')} hint={t('addRecipe.fromLinkHint')}
            accessibilityLabel={t('addRecipe.fromLink')} accessibilityHint={t('addRecipe.fromLinkHint')} onPress={() => setMode('url')} />
          <CardRow icon="pencil" label={t('addRecipe.writeYourself')} hint={t('addRecipe.writeYourselfHint')}
            accessibilityLabel={t('addRecipe.writeYourself')} accessibilityHint={t('addRecipe.writeYourselfHint')} onPress={() => setMode('manual')} />
        </Card>}

        {mode === 'url' && <View style={styles.form}>
          <FormField label={t('addRecipe.modeUrl')}
            placeholder={t('addRecipe.urlPlaceholder')}
            placeholderTextColor={colors.textDisabled}
            value={url}
            onChangeText={setUrl}
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="url"
            autoFocus
            onSubmitEditing={handleImportUrl}
          />
          <ParseToggle value={parseAfterImport} onChange={setParseAfterImport} />
          {loading && !!importProgress && (
            <SheetNote live="polite" centred>{importProgress}</SheetNote>
          )}
        </View>}

        {mode === 'manual' && <View style={styles.form}>
          <FormField label={t('addRecipe.namePlaceholder')}
            placeholder={t('addRecipe.namePlaceholder')}
            placeholderTextColor={colors.textDisabled}
            value={name}
            onChangeText={setName}
            autoFocus
            onSubmitEditing={handleCreateManual}
          />
        </View>}
      </SheetLayout>
    </SheetSurface>
  );
}

function ParseToggle({ value, onChange }: { value: boolean; onChange: (v: boolean) => void }) {
  const styles = useThemedStyles(createStyles);
  const { t } = useTranslation();
  return (
    <TouchableOpacity style={styles.parseRow} onPress={() => onChange(!value)} activeOpacity={0.7}
      accessibilityRole="switch" accessibilityLabel={t('addRecipe.parseAfterImport')} accessibilityState={{ checked: value }}>
      <Text style={styles.parseLabel}>{t('addRecipe.parseAfterImport')}</Text>
      <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants"><SwitchTrack on={value} /></View>
    </TouchableOpacity>
  );
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  form: { gap: spacing.md },
  parseRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: layout.touchTarget, gap: 12 },
  parseLabel: { flex: 1, fontSize: typography.size.md, color: colors.textPrimary },
});
