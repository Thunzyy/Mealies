import { settingsSurfaces } from './settings/settingsAppearance';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { SettingsAvatar } from './settings/SettingsAvatar';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useFocusedBesideSheets } from '../navigation/sheetFocus';
import { useIsFocused, useNavigation } from '@react-navigation/native';
import type { BottomTabNavigationProp } from '@react-navigation/bottom-tabs';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../context/AuthContext';
import { useAuthenticatedImage } from '../hooks/useAuthenticatedImage';
import { api } from '../lib/mealieApi';
import { getRecipeRevision } from '../lib/recipeChanges';
import { managementLinks } from '../lib/profileSettings';
import { settingsWarmSteps } from '../lib/settings/settingsWarmSteps';
import { warmSessionCache } from '../lib/settings/warmSessionCache';
import type { MainTabParams } from '../navigation/RootNavigator';
import type { UserProfile } from '../types';
import { layout, spacing, typography, useThemedStyles, type ThemeColors } from '../theme';
import ActionButton from './ActionButton';
import { Card } from './controls/Card';
import SettingsRow from './settings/SettingsRow';
import AppIcon, { type AppIconName } from './AppIcon';
import ProfileDialog, { type ProfilePanel } from './ProfileDialog';
import ApiTokensPage from './settings/ApiTokensPage';
import HouseholdSettings from './settings/HouseholdSettings';
import DataSettings, { type DataDestination } from './settings/DataSettings';
import DeliverySettings from './settings/DeliverySettings';
import NutritionGoalsEntry from './settings/NutritionGoalsEntry';

type ManagementPanel = 'members' | 'householdSettings' | 'privacy' | 'announcements' | 'webhooks' | 'tokens' | DataDestination;
const icons = {
  totalRecipes: 'book', totalCategories: 'grid', totalTags: 'tag', totalFoods: 'carrot', totalTools: 'utensils',
} satisfies Record<string, AppIconName>;

type Props = {
  user: UserProfile;
  onServer: () => void;
  onImageGeneration: () => void;
};

// Counters and server details change rarely; a return within this delay reuses what is shown.
const PROFILE_RECHECK_MS = 5 * 60 * 1000;

export default function MealieProfileSection({ user, onServer, onImageGeneration }: Props) {
  const { t } = useTranslation();
  const styles = useThemedStyles(createStyles);
  const surfaces = useThemedStyles(settingsSurfaces);
  const { serverUrl, token, refreshProfile } = useAuth();
  const navigation = useNavigation<BottomTabNavigationProp<MainTabParams>>();
  const stillHere = useFocusedBesideSheets();
  const focused = useIsFocused() || stillHere();
  const alive = useRef(false);
  const session = useRef(token);
  session.current = token;
  const scope = useMemo(() => ({ serverUrl, token, isCurrent: () => alive.current && session.current === token }), [serverUrl, token]);
  // Reads made while the tab is preloaded unseen: valid as long as this screen and session last.
  const mounted = useRef(false);
  const background = useMemo(() => ({ serverUrl, token, isCurrent: () => mounted.current && session.current === token }), [serverUrl, token]);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const [stats, setStats] = useState<Awaited<ReturnType<typeof api.profileStatistics>>>();
  const [foodCount, setFoodCount] = useState<number>();
  const [passwordAllowed, setPasswordAllowed] = useState<boolean>();
  const [loadFailed, setLoadFailed] = useState(false);
  const [revision, setRevision] = useState(0);
  const [panel, setPanel] = useState<ProfilePanel>();
  // Keep the editor mounted under Password so a back swipe reveals the draft.
  const basePanel = panel === 'password' ? 'edit' : panel;
  const [management, setManagement] = useState<ManagementPanel>();
  const activePanel = useRef(management);
  activePanel.current = management;
  const formScope = useMemo(() => ({ ...scope, isCurrent: () => scope.isCurrent() && activePanel.current === management }), [scope, management]);
  const [failedPhoto, setFailedPhoto] = useState<string>();
  const avatar = serverUrl + '/api/media/users/' + encodeURIComponent(user.id) + '/profile.webp?cacheKey=' + encodeURIComponent(user.cacheKey ?? '');
  const photo = useAuthenticatedImage(avatar, token);
  useEffect(() => { alive.current = focused; return () => { alive.current = false; }; }, [focused]);
  const reload = useCallback(() => { if (scope.isCurrent()) setRevision(n => n + 1); }, [scope]);
  // What the last complete read covered: returning to Settings re-reads the counters, server
  // details and profile only after a change made here, a recipe write, or a few minutes.
  const loaded = useRef<{ key: string; at: number } | null>(null);
  // The settings pages read ahead in the background, so opening one never shows a loader.
  // A profile refresh reruns it, but pages already read are skipped without a request.
  useEffect(() => { void warmSessionCache(background, settingsWarmSteps(user, background)); }, [background, user]);
  // Runs while the tab is preloaded too, so the counters are there when it opens.
  useEffect(() => {
    const key = `${serverUrl}:${user.id}:${revision}:${getRecipeRevision()}`;
    const startedAt = Date.now();
    if (loaded.current?.key === key && startedAt - loaded.current.at < PROFILE_RECHECK_MS) return;
    let active = true;
    setLoadFailed(false);
    api.getFoodCount(background).then(count => { if (active) setFoodCount(count); },
      () => { if (active) setFoodCount(undefined); });
    Promise.allSettled([api.profileStatistics(background), api.profileServerInfo(background), refreshProfile()]).then(([s, info, u]) => {
      if (!active) return;
      if (s.status === 'fulfilled') setStats(s.value);
      if (info.status === 'fulfilled') setPasswordAllowed(info.value.allowPasswordLogin);
      const failed = [s, info, u].some(result => result.status === 'rejected');
      setLoadFailed(failed);
      loaded.current = failed ? null : { key, at: startedAt };
    });
    return () => { active = false; };
  }, [focused, background, revision, refreshProfile]);
  useEffect(() => { if (!focused) { setPanel(undefined); setManagement(undefined); } }, [focused]);
  const closeManagement = () => { setManagement(undefined); reload(); };
  const links = managementLinks(user, passwordAllowed);
  const openCounter = (key: typeof links.library[number]) => {
    if (key === 'totalRecipes') { navigation.navigate('Recipes', { screen: 'RecipesList' }); return; }
    setManagement(key);
  };
  const rows = {
    members: { label: t('profile.members'), icon: 'users', value: stats?.totalUsers?.toString(), onPress: () => setManagement('members') },
    invite: { label: t('profile.invite'), icon: 'user-plus', onPress: () => setPanel('invite') },
    householdSettings: { label: t('profile.householdSettings'), icon: 'settings', onPress: () => setManagement('householdSettings') },
    privacy: { label: t('profile.privacy'), icon: 'shield', onPress: () => setManagement('privacy') },
    announcements: { label: t('profile.sharedAnnouncements'), icon: 'megaphone', onPress: () => setManagement('announcements') },
    server: { label: t('settings.server'), icon: 'server', onPress: onServer },
    imageGeneration: { label: t('settings.imageGeneration.title'), icon: 'images', onPress: onImageGeneration },
    tokens: { label: t('profile.tokens'), icon: 'key', onPress: () => setManagement('tokens') },
    webhooks: { label: t('profile.webhooks'), icon: 'globe', onPress: () => setManagement('webhooks') },
  } as const;
  const row = (key: keyof typeof rows, index: number) => <SettingsRow key={key} first={index === 0} {...rows[key]} />;
  return <View style={styles.sections}>
    <Card>
      <Pressable accessibilityRole="button" accessibilityLabel={t('profile.edit') + ', ' + (user.fullName || user.username)}
        onPress={() => setPanel('edit')} style={({ pressed }) => [styles.identity, pressed && styles.pressed]}>
        <SettingsAvatar name={user.fullName || user.username} source={failedPhoto !== avatar ? photo : undefined}
          onError={() => setFailedPhoto(avatar)} />
        <View style={styles.copy}>
          <Text accessibilityRole="header" style={styles.name}>{user.fullName || user.username}</Text>
          {user.email && <Text style={styles.secondary}>{user.email}</Text>}
        </View>
        <AppIcon name="chevron-right" size={22} />
      </Pressable>
    </Card>
    <NutritionGoalsEntry focused={focused} />
    <View style={styles.section}>
      <Text accessibilityRole="header" style={surfaces.label}>{t('settings.household')}</Text>
      <Card>{links.household.map(row)}</Card>
    </View>
    <View style={styles.section}>
      <Text accessibilityRole="header" style={surfaces.label}>{t('settings.recipeLibrary')}</Text>
      <Card>{links.library.map((key, index) => {
        const label = t(key === 'totalFoods' ? 'recipeDetail.tabIngredients' : 'profile.' + key);
        const count = key === 'totalFoods' ? foodCount : stats?.[key];
        return <SettingsRow key={key} first={index === 0} icon={icons[key]} label={label} value={count?.toString()} onPress={() => openCounter(key)} />;
      })}</Card>
      {loadFailed && <View><Text style={styles.secondary}>{t('profile.loadError')}</Text><ActionButton label={t('common.retry')} onPress={reload} /></View>}
    </View>
    <View style={styles.section}>
      <Text accessibilityRole="header" style={surfaces.label}>{t('settings.integrations')}</Text>
      <Card>{links.integrations.map(row)}</Card>
    </View>
    {basePanel && focused && <ProfileDialog key={basePanel} panel={basePanel} user={user} scope={scope} visible={!management}
      covered={panel === 'password'} refresh={refreshProfile}
      onClose={() => setPanel(current => current === basePanel ? undefined : current)}
      photo={photo && failedPhoto !== avatar ? photo : undefined}
      onPassword={basePanel === 'edit' && passwordAllowed ? () => setPanel('password') : undefined} />}
    {panel === 'password' && focused && <ProfileDialog panel="password" user={user} scope={scope}
      refresh={refreshProfile} onClose={() => setPanel(current => current === 'password' ? 'edit' : current)} />}
    {focused && (management === 'householdSettings' || management === 'members' || management === 'privacy' || management === 'announcements') &&
      <HouseholdSettings scope={formScope} user={user} initial={management} onClose={closeManagement} />}
    {focused && (management === 'totalCategories' || management === 'totalTags' || management === 'totalTools' || management === 'totalFoods') &&
      <DataSettings scope={formScope} user={user} initial={management} onClose={closeManagement} />}
    {focused && management === 'tokens' &&
      <ApiTokensPage scope={formScope} user={user} refresh={refreshProfile} onClose={() => setManagement(undefined)} />}
    {focused && management === 'webhooks' &&
      <DeliverySettings scope={formScope} user={user} initial={management} onClose={closeManagement} />}
  </View>;
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  sections: { gap: layout.sectionGap, paddingHorizontal: layout.screenInset }, section: { gap: layout.cardGap },
  identity: { paddingHorizontal: 16, paddingVertical: 12, flexDirection: 'row', alignItems: 'center', gap: layout.cardGap, minHeight: 48 }, pressed: { opacity: 0.7 }, copy: { flex: 1, gap: spacing.xs },
  name: { color: colors.textPrimary, fontSize: 17, fontWeight: typography.weight.semibold },
  secondary: { color: colors.textSecondary, fontSize: typography.size.sm },
});
