import DelayedSpinner from '../DelayedSpinner';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Linking, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import ActionButton from '../ActionButton';
import { Card } from '../controls/Card';
import SettingsRow from './SettingsRow';
import { settingsSurfaces } from './settingsAppearance';
import FormDialog from '../FormDialog';
import MealHoursEditor from '../MealHoursEditor';
import { HouseholdChoice, SettingsToggle } from './HouseholdControls';
import PushRelayField from './PushRelayField';
import { api } from '../../lib/mealieApi';
import useSettingsJob from './useSettingsJob';
import { useAuth } from '../../context/AuthContext';
import { usePush } from '../../context/PushContext';
import { defaultEventFlags, pushGroups, type PushEventKind } from '../../lib/push/contract';
import { eventLabel, pushGroupLabel } from '../../lib/push/copy';
import {
  DEFAULT_NOTIFICATION_PREFERENCES, MEAL_LEADS, REMINDER_TIMES, WEEKDAYS,
  type NotificationPreferences,
} from '../../lib/notifications/preferences';
import { resetDayMealHours, withMealHour } from '../../lib/notifications/mealHours';
import { getPermission, loadPreferences, requestPermission, savePreferences, type PermissionState } from '../../lib/notifications/service';
import { layout, spacing, typography, useThemedStyles, type ThemeColors } from '../../theme';

/**
 * Household activity (shared push relay) and local reminders for this phone.
 * The activation card only appears while notifications are not allowed.
 */
export default function NotificationSettings({ onClose }: { onClose: () => void }) {
  const { t, i18n } = useTranslation();
  const styles = useThemedStyles(createStyles);
  const surfaces = useThemedStyles(settingsSurfaces);
  const [hoursOpen, setHoursOpen] = useState(false);
  const push = usePush();
  const { user, serverUrl, token, refreshProfile } = useAuth();
  const { status, busy, loading, notice, nativeBuild, iosSigningRequired, refresh, copy } = push;
  const [permission, setPermission] = useState<PermissionState>();
  const [savedPrefs, setPrefs] = useState<NotificationPreferences>();
  const [allTarget, setAllTarget] = useState<boolean>();
  const [savingReminders, setSavingReminders] = useState(false);
  const applyingAll = allTarget !== undefined;
  const reminderBusy = savingReminders || applyingAll || !savedPrefs;
  const currentPrefs = savedPrefs ?? DEFAULT_NOTIFICATION_PREFERENCES;
  const prefs = allTarget === undefined ? currentPrefs
    : { ...currentPrefs, mealReminder: allTarget, planningReminder: allTarget };
  const [reminderFailed, setReminderFailed] = useState(false);
  const locked = useRef(false);
  const alive = useRef(true);
  // Mealie account announcements are independent of this phone's push settings.
  const session = useRef(token);
  session.current = token;
  const scope = { serverUrl, token, isCurrent: () => alive.current && session.current === token };
  const announcements = useSettingsJob(scope);
  const toggleAnnouncements = () => announcements.run(async () => {
    if (!user) return;
    await api.updateSelf(user.id, { showAnnouncements: !user.showAnnouncements }, scope, user);
    if (scope.isCurrent()) await refreshProfile();
  });
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  const readPermission = useCallback(() => {
    getPermission().then(state => { if (alive.current) setPermission(state); }, () => {});
  }, []);
  useEffect(() => {
    readPermission();
    void refresh(true);
    loadPreferences().then(saved => { if (alive.current) setPrefs(saved); }, () => {
      if (alive.current) { setPrefs(DEFAULT_NOTIFICATION_PREFERENCES); setReminderFailed(true); }
    });
    // Returning from the system settings may have changed the permission.
    const sub = AppState.addEventListener('change', state => {
      if (state === 'active') { readPermission(); void refresh(true); }
    });
    return () => sub.remove();
  }, [readPermission, refresh]);

  const device = status?.installation;
  const granted = permission === 'granted';
  const available = nativeBuild && !iosSigningRequired && status?.available === true;
  const subscribed = granted && device?.enabled === true;
  const events = device?.events ?? defaultEventFlags;
  const householdManager = status?.householdManager ?? (user?.admin || user?.canManageHousehold);
  const switchesLocked = busy || loading || !subscribed;

  const enable = async () => {
    if (permission === 'denied') { await Linking.openSettings().catch(() => {}); return; }
    if (available) await push.activate();
    else await requestPermission(copy.title).catch(() => 'denied' as const);
    readPermission();
  };
  const visibleKinds = Object.entries(pushGroups).flatMap(([group, kinds]) =>
    group === 'household' && !householdManager ? [] : kinds);
  const pushAllOn = !available || (subscribed && visibleKinds.every(kind => events[kind] === true));
  const allOn = allTarget ?? (pushAllOn && prefs.mealReminder && prefs.planningReminder);
  const toggleAll = async () => {
    if (busy || loading || reminderBusy || locked.current) return;
    const target = !allOn;
    if (target && permission === 'denied') { await Linking.openSettings().catch(() => {}); return; }
    setAllTarget(target);
    try {
      if (available && target && !subscribed) {
        const activated = await push.activate();
        if (activated) setPermission('granted');
        else readPermission();
        if (!activated || !scope.isCurrent()) return;
      }
      const kinds = subscribed ? visibleKinds.filter(kind => (events[kind] === true) !== target) : visibleKinds;
      await Promise.all([
        available && kinds.length ? push.change({ kinds, enabled: target }) : undefined,
        updateReminders({ mealReminder: target, planningReminder: target }, granted || available),
      ]);
    } finally {
      if (alive.current) setAllTarget(undefined);
    }
  };
  const toggleEvent = (kind: PushEventKind) => {
    if (device) void push.change({ kind, enabled: device.events[kind] !== true });
  };

  // Reminder switches save immediately, like every other switch on this page. Resolves true once saved.
  const updateReminders = async (changes: Partial<NotificationPreferences>, permissionGranted = granted): Promise<boolean> => {
    if (locked.current) return false;
    const next = { ...prefs, ...changes };
    if ((next.mealReminder || next.planningReminder) && !permissionGranted) {
      const state = await requestPermission(copy.title).catch(() => 'denied' as const);
      if (alive.current) setPermission(state);
      if (state !== 'granted') return false;
    }
    locked.current = true; setSavingReminders(true); setReminderFailed(false);
    const previous = prefs;
    setPrefs(next);
    try {
      await savePreferences(next, {
        channel: t('appNotifications.channel'),
        planningTitle: t('appNotifications.planningTitle'), planningBody: t('appNotifications.planningBody'),
      });
      return true;
    } catch {
      if (alive.current) { setPrefs(previous); setReminderFailed(true); }
      return false;
    } finally {
      locked.current = false;
      if (alive.current) setSavingReminders(false);
    }
  };
  const leadLabels = { early: 'leadEarly', onTime: 'leadOnTime', recipe: 'leadRecipe' } as const;
  const leadOptions = MEAL_LEADS.map(key => ({ key, label: t(`appNotifications.${leadLabels[key]}`) }));
  const timeOptions = REMINDER_TIMES.map(key => ({ key, label: key }));
  // 1 November 2026 is a Sunday, matching weekday 1 in expo-notifications.
  const weekdayName = (day: number) => new Date(2026, 10, day, 12).toLocaleDateString(i18n.language, { weekday: 'long' });
  const dayOptions = WEEKDAYS.map(day => ({ key: String(day), label: weekdayName(day) }));

  return <FormDialog nativePickers belowSheet visible page title={t('appNotifications.title')} busy={busy || announcements.busy || reminderBusy} onClose={onClose}>
    {permission !== undefined && (!granted || (available && !subscribed && !loading)) && <Card><View style={styles.card}>
      <Text style={styles.title}>{t('appNotifications.offTitle')}</Text>
      <Text style={styles.body}>{t(permission === 'denied' ? 'appNotifications.deniedHint' : 'appNotifications.offHint')}</Text>
      <ActionButton primary label={t(permission === 'denied' ? 'appNotifications.openSettings' : 'appNotifications.allow')}
        loading={busy} disabled={busy} onPress={() => { void enable(); }} />
    </View></Card>}
    {iosSigningRequired && <Text style={styles.body}>{copy.iosSigningRequired}</Text>}
    {nativeBuild && status && !status.available && <Text style={styles.body}>{copy.unavailable}</Text>}
    {notice && notice !== 'loadFailed' && <Text accessibilityLiveRegion="polite" style={styles.error}>{copy[notice]}</Text>}
    {loading && !status && <DelayedSpinner accessibilityLabel={copy.title} />}

    <Card><SettingsToggle first label={t('appNotifications.all')} checked={allOn} pending={applyingAll}
      disabled={busy || loading || reminderBusy || permission === undefined}
      onChange={() => { void toggleAll(); }} /></Card>

    {available && <>
      {Object.entries(pushGroups).map(([group, kinds]) => {
        if (group === 'household' && !householdManager) return null;
        return <View key={group} style={styles.group}>
          <Text accessibilityRole="header" style={surfaces.label}>{pushGroupLabel(copy, group)}</Text>
          <Card>
            {kinds.map((kind, index) => <SettingsToggle first={index === 0} key={kind} label={eventLabel(kind, push.locale)}
              checked={allTarget ?? ((subscribed || !device) && events[kind] === true)} pending={applyingAll}
              disabled={switchesLocked} onChange={() => toggleEvent(kind)} />)}
          </Card>
        </View>;
      })}
    </>}

    <View style={styles.group}>
      <Text accessibilityRole="header" style={surfaces.label}>{t('appNotifications.reminders')}</Text>
      <Card>
        <SettingsToggle first label={t('appNotifications.mealReminders')} hint={t('appNotifications.mealRemindersHint')}
          checked={prefs.mealReminder} pending={applyingAll} disabled={reminderBusy}
          onChange={() => { void updateReminders({ mealReminder: !prefs.mealReminder }); }} />
        {prefs.mealReminder && <SettingsRow label={t('mealPlan.mealHours')} icon="clock" expanded={hoursOpen}
          onPress={() => setHoursOpen(open => !open)} />}
      </Card>
      {prefs.mealReminder && <>
        {hoursOpen && <Card><View style={styles.card}>
          <MealHoursEditor hours={prefs} disabled={reminderBusy}
            onChange={(type, time, day) => updateReminders(withMealHour(prefs, type, time, day))}
            onResetDay={day => updateReminders(resetDayMealHours(prefs, day))} />
        </View></Card>}
        <HouseholdChoice grouped label={t('appNotifications.mealLead')} options={leadOptions} value={prefs.mealLead} disabled={reminderBusy}
          onChange={mealLead => { void updateReminders({ mealLead }); }} />
      </>}
    </View>
    <View style={styles.group}>
      <Card>
        <SettingsToggle first label={t('appNotifications.planningReminder')} hint={t('appNotifications.planningHint')}
          checked={prefs.planningReminder} pending={applyingAll} disabled={reminderBusy}
          onChange={() => { void updateReminders({ planningReminder: !prefs.planningReminder }); }} />
      </Card>
      {prefs.planningReminder && <>
        <HouseholdChoice grouped label={t('appNotifications.day')} options={dayOptions} value={String(prefs.planningDay)} disabled={reminderBusy}
          onChange={day => { const planningDay = WEEKDAYS.find(item => String(item) === day); if (planningDay) void updateReminders({ planningDay }); }} />
        <HouseholdChoice grouped label={t('appNotifications.time')} options={timeOptions} value={prefs.planningTime}
          disabled={reminderBusy} onChange={planningTime => { void updateReminders({ planningTime }); }} />
      </>}
    </View>
    {reminderFailed && <Text accessibilityRole="alert" style={styles.error}>{t('appNotifications.notice.error')}</Text>}
    {user && <View style={styles.group}>
      <Text accessibilityRole="header" style={surfaces.label}>{t('settings.account')}</Text>
      <Card><SettingsToggle first label={t('profile.announcements')} checked={user.showAnnouncements === true}
        disabled={announcements.busy} onChange={toggleAnnouncements} /></Card>
      {announcements.error && <Text accessibilityRole="alert" style={styles.error}>{t('profile.actionError')}</Text>}
    </View>}
    {nativeBuild && <PushRelayField />}
  </FormDialog>;
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  card: { padding: layout.cardPadding, gap: layout.cardGap },
  group: { gap: spacing.sm },
  title: { color: colors.textPrimary, fontSize: typography.size.md, fontWeight: typography.weight.semibold },
  body: { color: colors.textSecondary, fontSize: typography.size.sm, lineHeight: 20 },
  error: { color: colors.error, fontSize: typography.size.sm },
});
