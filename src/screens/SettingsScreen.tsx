import { openReviewPage } from '../lib/storeReview';
import { SettingsAppearance, settingsSurfaces } from '../components/settings/settingsAppearance';
import { useEffect, useRef, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { AppAlert as Alert } from '../lib/appAlert';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useBottomTabBarHeight } from '@react-navigation/bottom-tabs';
import { useTabBarScroll } from '../navigation/tabBarMinimize';
import SettingsRow from '../components/settings/SettingsRow';
import { Card } from '../components/controls/Card';
import { useFocusedBesideSheets } from '../navigation/sheetFocus';
import AppCard from '../components/AppCard';
import ActionButton from '../components/ActionButton';
import FormDialog from '../components/FormDialog';
import { ChoiceCard } from '../components/controls/ChoiceCard';
import MealieProfileSection from '../components/MealieProfileSection';
import Constants from 'expo-constants';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../context/AuthContext';
import { getUnitSystemPreference, setUnitSystemPreference } from '../lib/unitConversion';
import type { UnitSystemPreference } from '../lib/unitConversion';
import { getLanguagePreference, SUPPORTED_LANGUAGES, setLanguage, type LanguagePreference } from '../i18n';
import {
  useTheme, useThemedStyles,
  type ThemeColors, layout, typography,
} from '../theme';
import AppearanceSettings from '../components/settings/AppearanceSettings';
import LauncherIconSetting from '../components/LauncherIconSetting';
import PrivacyPolicyLink from '../components/PrivacyPolicyLink';
import { MadeWithLove, StarProjectLink } from '../components/ProjectCredits';
import MealHoursSettings from '../components/settings/MealHoursSettings';
import { imageGeneration, warmImageModels } from '../lib/imageGeneration/runtime';
import CatalogueSourceSettings from '../components/settings/CatalogueSourceSettings';
import ImageGenerationSettings from '../components/settings/ImageGenerationSettings';
import NotificationSettings from '../components/settings/NotificationSettings';
import { useIsFocused } from '@react-navigation/native';

export default function SettingsScreen() {
  const { saving } = useTheme();
  const styles = useThemedStyles(createStyles);
  const surfaces = useThemedStyles(settingsSurfaces);
  const { t, i18n } = useTranslation();
  const insets = useSafeAreaInsets();
  const tabBarHeight = useBottomTabBarHeight();
  const onTabBarScroll = useTabBarScroll();
  const { user, serverUrl, logout } = useAuth();
  const [unitSystem, setUnitSystem] = useState<UnitSystemPreference>('original');
  const [showLanguagePicker, setShowLanguagePicker] = useState(false);
  const [languagePreference, setLanguagePreference] = useState(getLanguagePreference);
  const [languageSaving, setLanguageSaving] = useState(false);
  const languageWriteInProgress = useRef(false);
  const [showNotifications, setShowNotifications] = useState(false);
  const [showMealHours, setShowMealHours] = useState(false);
  const [showImageGeneration, setShowImageGeneration] = useState(false);
  const [subPage, setSubPage] = useState<'appearance' | 'server' | 'units' | 'catalogueSource'>();
  const [unitSaving, setUnitSaving] = useState(false);
  const focused = useIsFocused();
  const stillHere = useFocusedBesideSheets();
  useEffect(() => { if (!focused && !stillHere()) { setShowNotifications(false); setShowMealHours(false); setSubPage(undefined); setShowLanguagePicker(false); setShowImageGeneration(false); } }, [focused, stillHere]);

  // Start during tab preload and refresh after saving a different provider or key.
  useEffect(() => { if (!showImageGeneration) void warmImageModels(); }, [focused, showImageGeneration]);

  useEffect(() => { getUnitSystemPreference().then(setUnitSystem); }, []);

  const openImageGeneration = async () => {
    if (!imageGeneration.getState().loaded) await imageGeneration.load();
    if (stillHere()) setShowImageGeneration(true);
  };

  const chooseUnitSystem = async (pref: UnitSystemPreference) => {
    if (unitSaving) return;
    setUnitSaving(true);
    try {
      await setUnitSystemPreference(pref);
      setUnitSystem(pref);
      setSubPage(current => current === 'units' ? undefined : current);
    } catch {
      Alert.alert(t('common.error'), t('settings.preferencesSaveError'));
    } finally {
      setUnitSaving(false);
    }
  };

  const chooseLanguage = async (code: LanguagePreference) => {
    if (languageWriteInProgress.current) return;
    languageWriteInProgress.current = true;
    setLanguageSaving(true);
    try {
      await setLanguage(code);
      setLanguagePreference(code);
      setShowLanguagePicker(false);
    } catch {
      Alert.alert(t('common.error'), t('settings.preferencesSaveError'));
    } finally {
      languageWriteInProgress.current = false;
      setLanguageSaving(false);
    }
  };

  const currentLanguage = SUPPORTED_LANGUAGES.find(language => language.code === i18n.language);
  const currentLanguageLabel = languagePreference === 'system' ? t('settings.languageSystem') : currentLanguage?.label ?? t('settings.language');
  const flag = (value: string) => <Text accessible={false} importantForAccessibility="no" style={styles.flag}>{value}</Text>;

  const handleLogout = () => {
    Alert.alert(t('settings.signOutTitle'), t('settings.signOutConfirm'), [
      { text: t('settings.cancel'), style: 'cancel' },
      { text: t('settings.signOut'), style: 'destructive', onPress: logout },
    ]);
  };

  return (
    <SettingsAppearance.Provider value>
    <ScrollView showsVerticalScrollIndicator={false} onScroll={onTabBarScroll} scrollEventThrottle={16} style={[styles.container, { marginTop: insets.top }]}
      contentContainerStyle={[styles.content, { paddingTop: layout.screenInset, paddingBottom: Math.max(insets.bottom, tabBarHeight) + layout.sectionGap }]}>
      <Text accessibilityRole="header" style={styles.heading}>{t('navigation.settings')}</Text>
      {user && <MealieProfileSection key={JSON.stringify([serverUrl, user.id])} user={user}
        onServer={() => setSubPage('server')} onImageGeneration={openImageGeneration} />}

      <View style={styles.section}>
        <Text accessibilityRole="header" style={surfaces.label}>{t('settings.cooking')}</Text>
        <Card>
          <SettingsRow first label={t('settings.ingredientUnits')} icon="ruler"
            value={t(unitSystem === 'metric' ? 'settings.metric' : 'settings.asWritten')} onPress={() => setSubPage('units')} />
          <SettingsRow label={t('mealPlan.mealHours')} icon="clock"
            onPress={() => setShowMealHours(true)} />
        </Card>
      </View>

      <View style={styles.section}>
        <Text accessibilityRole="header" style={surfaces.label}>{t('settings.preferences')}</Text>
        <Card>
          <SettingsRow first label={t('settings.appearance')} icon="sun"
            onPress={() => setSubPage('appearance')} />
          <SettingsRow label={t('settings.catalogueSource.title')} icon="images"
            onPress={() => setSubPage('catalogueSource')} />
          <SettingsRow label={t('appNotifications.title')} icon="bell"
            onPress={() => setShowNotifications(true)} />
          <SettingsRow label={t('settings.language')} icon="globe" value={currentLanguageLabel}
            onPress={() => setShowLanguagePicker(true)} />
        </Card>
      </View>

      <View style={styles.section}>
        <Text accessibilityRole="header" style={surfaces.label}>{t('settings.app')}</Text>
        <Card>
          <PrivacyPolicyLink first />
          <SettingsRow icon="clipboard" label={t('settings.version')} value={Constants.expoConfig?.version ?? '1.0.0'} />
          <SettingsRow external label={t('settings.rateApp')} icon="review"
            onPress={() => { void openReviewPage().catch(() => Alert.alert(t('common.error'), t('common.actionFailed'))); }} />
          <StarProjectLink />
        </Card>
        <MadeWithLove />
      </View>

      <View style={styles.section}><ActionButton label={t('settings.signOut')} style={styles.signOut} tone="danger" onPress={handleLogout} /></View>
      {showLanguagePicker && <FormDialog visible page title={t('settings.language')} busy={languageSaving} onClose={() => setShowLanguagePicker(false)}>
        <ChoiceCard<LanguagePreference> selected={languagePreference} disabled={languageSaving} onPick={code => { void chooseLanguage(code); }}
          options={[{ id: 'system', label: t('settings.languageSystem'), icon: 'monitor' },
            ...SUPPORTED_LANGUAGES.map(lang => ({ id: lang.code, label: lang.label, media: <View style={styles.flagSlot}>{flag(lang.flag)}</View> }))]} />
      </FormDialog>}
      {showNotifications && <NotificationSettings onClose={() => setShowNotifications(false)} />}
      {showMealHours && <MealHoursSettings onClose={() => setShowMealHours(false)} />}
      {subPage === 'catalogueSource' && <CatalogueSourceSettings onClose={() => setSubPage(undefined)} />}
      {showImageGeneration && <ImageGenerationSettings onClose={() => setShowImageGeneration(false)} />}
      {subPage === 'appearance' && <FormDialog visible page title={t('settings.appearance')} busy={saving} onClose={() => setSubPage(undefined)}>
        <AppearanceSettings />
        <LauncherIconSetting />
      </FormDialog>}
      {subPage === 'server' && <FormDialog visible page title={t('settings.server')} onClose={() => setSubPage(undefined)}>
        <AppCard variant="grouped">
          <SettingsRow first label={t('settings.url')} value={serverUrl || t('settings.notProvided')} />
          <SettingsRow label={t('settings.username')} value={user?.username ?? t('settings.notProvided')} />
          {user?.admin ? <SettingsRow label={t('settings.role')} value={t('settings.admin')} /> : null}
          {user?.group ? <SettingsRow label={t('settings.group')} value={user.group} /> : null}
          {user?.household ? <SettingsRow label={t('settings.household')} value={user.household} /> : null}
        </AppCard>
      </FormDialog>}
      {subPage === 'units' && <FormDialog visible page title={t('settings.ingredientUnits')} busy={unitSaving} onClose={() => setSubPage(undefined)}>
        <ChoiceCard<UnitSystemPreference> selected={unitSystem} disabled={unitSaving} onPick={chooseUnitSystem}
          options={[{ id: 'original', label: t('settings.asWritten') }, { id: 'metric', label: t('settings.metric') }]} />
      </FormDialog>}
    </ScrollView>
    </SettingsAppearance.Provider>
  );
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  content: { gap: layout.sectionGap },
  heading: { textAlign: 'center', color: colors.textPrimary, fontSize: 18, fontWeight: typography.weight.semibold },
  section: { gap: layout.cardGap, paddingHorizontal: layout.screenInset },
  signOut: { backgroundColor: colors.surface, borderRadius: 22, minHeight: 52, boxShadow: 'none' },
  flag: { fontSize: 21 },
  flagSlot: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
});
