import { useCallback, useState } from 'react';
import { Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { loadGroupPreferences, loadHouseholdPreferences, saveGroupPreferences, saveHouseholdPreferences } from '../../lib/settings/householdAdmin';
import { dayNames, recipeDefaultFlags, type HouseholdPreferences, type GroupPreferences } from '../../lib/settings/householdModels';
import type { ShoppingRequestScope } from '../../lib/mealieApi';
import type { UserProfile } from '../../types';
import { useThemedStyles } from '../../theme';
import FormDialog from '../FormDialog';
import { Card } from '../controls/Card';
import SettingsRow from './SettingsRow';
import { settingsSurfaces } from './settingsAppearance';
import ActionButton from '../ActionButton';
import { householdStyles, HouseholdChoice, HouseholdLoadState, HouseholdResult, SettingsToggle, useHouseholdResource, useHouseholdWrite } from './HouseholdControls';

interface Props { user: UserProfile; scope: ShoppingRequestScope; onClose: () => void }

// Keep independent drafts and save results. If only one write succeeds, retrying
// the other must never send the successful change twice.
function usePreferences<T extends HouseholdPreferences | GroupPreferences>(
  { user, scope }: Props, name: string, load: (scope: ShoppingRequestScope) => Promise<T>,
  save: (opened: T, draft: T, user: UserProfile, scope: ShoppingRequestScope) => Promise<T>,
  enabled = true,
) {
  const read = useCallback(() => load(scope), [load, scope]);
  const data = useHouseholdResource(scope, read, name, enabled);
  const write = useHouseholdWrite(scope);
  const [changes, change] = useState<Partial<T>>({});
  const draft = data.value && { ...data.value, ...changes };
  const changed = Boolean(draft && Object.keys(changes).some(key => draft[key] !== data.value?.[key]));
  const reload = () => { change({}); write.clear(); data.reload(); };
  const set = (patch: Partial<T>) => { write.clear(); change(old => ({ ...old, ...patch })); };
  const submit = () => {
    const opened = data.value;
    if (!enabled || !opened || !draft || !changed || write.failed) return;
    void write.run(() => save(opened, draft, user, scope), value => { change({}); data.setValue(value); });
  };
  return {
    draft, set, changed, submit, busy: write.busy, canSave: changed && !write.failed,
    loading: !draft && <HouseholdLoadState failed={data.failed} onRetry={reload} />,
    result: <HouseholdResult failed={write.failed} saved={write.saved} reload={reload} />,
  };
}

function useHomePreferences(props: Props) {
  return usePreferences(props, 'householdPreferences', loadHouseholdPreferences, saveHouseholdPreferences, Boolean(props.user.canManageHousehold));
}

export function NativeHouseholdPreferences(props: Props & { onRules: () => void }) {
  const { t, i18n } = useTranslation();
  const styles = useThemedStyles(householdStyles);
  const surfaces = useThemedStyles(settingsSurfaces);
  const home = useHomePreferences(props);
  const { draft, busy } = home;
  const weekdays = dayNames.map((key, index) => ({ key, label: new Intl.DateTimeFormat(i18n.language, { weekday: 'long', timeZone: 'UTC' }).format(Date.UTC(2026, 1, 1 + index)) }));
  return <FormDialog nativePickers visible page title={t('profile.householdSettings')} busy={busy} onClose={props.onClose}
    footer={draft && <ActionButton primary label={t('householdAdmin.apply')} loading={busy} disabled={!home.canSave} onPress={home.submit} />}>
    {home.loading}
    {draft && <>
      <HouseholdChoice grouped label={t('householdAdmin.firstDay')} options={weekdays} value={dayNames[draft.firstDayOfWeek]}
        disabled={busy} onChange={day => home.set({ firstDayOfWeek: dayNames.indexOf(day) })} />
      <View style={styles.section}>
        <Text accessibilityRole="header" style={surfaces.label}>{t('householdAdmin.defaults')}</Text>
        <Card>{recipeDefaultFlags.map((flag, index) => <SettingsToggle key={flag} first={index === 0} label={t('householdAdmin.' + flag)}
          checked={draft[flag]} disabled={busy} onChange={() => home.set({ [flag]: !draft[flag] })} />)}</Card>
      </View>
      <Card><SettingsRow first label={t('householdAdmin.rules')} icon="calendar" disabled={busy || home.changed} onPress={props.onRules} /></Card>
      {home.result}
    </>}
  </FormDialog>;
}

export function SharedPreferences(props: Props & { page: 'privacy' | 'announcements' }) {
  const { t } = useTranslation();
  const styles = useThemedStyles(householdStyles);
  const surfaces = useThemedStyles(settingsSurfaces);
  const [helpOpen, setHelpOpen] = useState(false);
  const { user, page, onClose } = props;
  const privacy = page === 'privacy';
  const home = useHomePreferences(props);
  const group = usePreferences(props, 'groupPreferences', loadGroupPreferences, saveGroupPreferences);
  const busy = home.busy || group.busy;
  const save = () => {
    if (busy) return;
    if (user.canManageHousehold) home.submit();
    if (user.canManage) group.submit();
  };
  return <FormDialog nativePickers visible page title={t(privacy ? 'profile.privacy' : 'profile.sharedAnnouncements')} busy={busy} onClose={onClose}
    footer={(user.canManageHousehold || user.canManage) && <ActionButton primary label={t('householdAdmin.apply')} loading={busy}
      disabled={!home.canSave && !group.canSave} onPress={save} />}>
    {user.canManageHousehold && <View style={styles.section}>
      <Text accessibilityRole="header" style={surfaces.label}>{[t('settings.household'), user.household].filter(Boolean).join(' · ')}</Text>
      {home.loading}
      {home.draft && <Card>
        {privacy ? <>
          <SettingsToggle first label={t('householdAdmin.privateHousehold')} hint={t('householdAdmin.householdPrivacyHint')}
            checked={home.draft.privateHousehold} disabled={busy} onChange={() => home.set({ privateHousehold: !home.draft?.privateHousehold })} />
          <SettingsToggle label={t('householdAdmin.lockRecipeEditsFromOtherHouseholds')}
            checked={home.draft.lockRecipeEditsFromOtherHouseholds} disabled={busy}
            onChange={() => home.set({ lockRecipeEditsFromOtherHouseholds: !home.draft?.lockRecipeEditsFromOtherHouseholds })} />
        </> : <SettingsToggle first label={t('profile.householdAnnouncements')} checked={home.draft.showAnnouncements}
          disabled={busy} onChange={() => home.set({ showAnnouncements: !home.draft?.showAnnouncements })} />}
      </Card>}
      {home.result}
    </View>}
    <View style={styles.section}>
      <Text accessibilityRole="header" style={surfaces.label}>{[t('settings.group'), user.group].filter(Boolean).join(' · ')}</Text>
      {group.loading}
      {group.draft && <Card>
        {privacy ? <SettingsToggle first label={t('householdAdmin.privateGroup')} hint={t('householdAdmin.groupPrivacyHint')}
          checked={group.draft.privateGroup} disabled={busy || !user.canManage} onChange={() => group.set({ privateGroup: !group.draft?.privateGroup })} />
          : <SettingsToggle first label={t('profile.groupAnnouncements')} checked={group.draft.showAnnouncements}
            disabled={busy || !user.canManage} onChange={() => group.set({ showAnnouncements: !group.draft?.showAnnouncements })} />}
      </Card>}
      {!user.canManage && <Text style={styles.note}>{t('householdAdmin.readOnly')}</Text>}
      {group.result}
    </View>
    {privacy && <Card>
      <SettingsRow first label={t('householdAdmin.privacy')} expanded={helpOpen} onPress={() => setHelpOpen(open => !open)} />
      {helpOpen && <Text style={[styles.note, styles.memberHeader]}>{t('householdAdmin.privacyHelp')}</Text>}
    </Card>}
  </FormDialog>;
}
