import { useCallback, useRef, useState, type ReactNode } from 'react';
import { AccessibilityInfo, Text, TouchableOpacity, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { api, type ShoppingRequestScope } from '../../lib/mealieApi';
import { AppAlert } from '../../lib/appAlert';
import { HouseholdMemberError, HouseholdMemberSubmission, validateHouseholdMemberInput, type HouseholdMemberInput } from '../../lib/householdMembers';
import { deleteMember, loadMembers } from '../../lib/settings/householdAdmin';
import { seesMemberPermissions, type HouseholdMember } from '../../lib/settings/householdModels';
import { useThemedStyles } from '../../theme';
import type { UserProfile } from '../../types';
import ActionButton from '../ActionButton';
import MemberPermissions from './MemberPermissions';
import { Card } from '../controls/Card';
import MemberAvatar from '../MemberAvatar';
import MemberProfileDialog from '../MemberProfileDialog';
import FormDialog from '../FormDialog';
import FormField from '../FormField';
import { householdStyles, HouseholdLoadState, HouseholdResult, useHouseholdResource, useHouseholdWrite } from './HouseholdControls';

const emptyForm = (): HouseholdMemberInput => ({ fullName: '', username: '', email: '', password: '' });

interface Props { scope: ShoppingRequestScope; user: UserProfile; onClose: () => void }
export default function NativeHouseholdMembers({ scope, user, onClose }: Props) {
  const { t } = useTranslation();
  const styles = useThemedStyles(householdStyles);
  const { groupId, householdId } = user;
  const load = useCallback(() => loadMembers({ groupId, householdId }, scope), [scope, groupId, householdId]);
  const data = useHouseholdResource(scope, load, 'members');
  const write = useHouseholdWrite(scope);
  // Adding and deleting accounts are Mealie administrator actions; group managers can also edit permissions.
  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState<HouseholdMemberInput>(emptyForm);
  const [invalid, setInvalid] = useState(false);
  const [creating, setCreating] = useState(false);
  const submission = useRef(new HouseholdMemberSubmission());
  // A member's profile, or the administrator's account form, opens above the list so Back restores its scroll position.
  const [profile, setProfile] = useState<{ member: HouseholdMember; view: 'profile' | 'edit' }>();
  const name = (member: HouseholdMember) => member.fullName || member.username || member.id;
  const kind = (member: HouseholdMember) => t(member.admin ? 'householdAdmin.admin' : 'householdAdmin.user');
  const busy = write.busy || creating;
  // The signed-in account comes first; the others keep Mealie's order.
  const members = data.value ? [...data.value].sort((a, b) => Number(b.id === user.id) - Number(a.id === user.id)) : [];
  const reload = () => { write.clear(); data.reload(); };
  const closeForm = () => { if (creating) return; setAdding(false); setForm(emptyForm()); setInvalid(false); };
  const create = async () => {
    if (!user.admin || submission.current.busy || !scope.isCurrent()) return;
    const parsed = validateHouseholdMemberInput(form);
    if (!parsed.success) { setInvalid(true); return; }
    setInvalid(false); setCreating(true); write.clear();
    try {
      const result = await submission.current.run(scope, () => api.createHouseholdMember(parsed.data, scope, user));
      if (result.status !== 'saved' || !scope.isCurrent()) return;
      setAdding(false); setForm(emptyForm()); data.reload();
      AppAlert.alert(t('settings.householdMembers.created'), t('settings.householdMembers.createdMessage'));
    } catch (error) {
      if (!scope.isCurrent()) return;
      const code = error instanceof HouseholdMemberError ? error.code : 'unavailable';
      // Never show server error text: validation replies may echo credentials.
      setForm(previous => ({ ...previous, password: '' }));
      if (code === 'unconfirmed') { setAdding(false); data.reload(); }
      AppAlert.alert(t('common.error'), t(`settings.householdMembers.${code}`));
    } finally { if (scope.isCurrent()) setCreating(false); }
  };
  const confirmDelete = (member: HouseholdMember) => {
    if (!user.admin || member.id === user.id || busy) return;
    AppAlert.alert(t('householdAdmin.removeMemberTitle', { name: name(member) }), t('householdAdmin.removeMemberWarning'), [
      { text: t('common.cancel'), style: 'cancel' },
      { text: t('householdAdmin.removeMember'), style: 'destructive', onPress: () => {
        void write.run(() => deleteMember(member, user, scope), () => {
          data.setValue(previous => previous?.filter(m => m.id !== member.id));
          // Announce after the confirmation closes, or VoiceOver's focus change cuts it off.
          const message = t('householdAdmin.memberRemoved', { name: name(member) });
          setTimeout(() => AccessibilityInfo.announceForAccessibility(message), 600);
        }, { announce: false });
      } },
    ]);
  };
  const title = adding ? t('settings.householdMembers.formTitle') : t('profile.members');
  const footer = adding ? <ActionButton primary label={t('settings.householdMembers.submit')} loading={creating} onPress={() => { void create(); }} />
    : user.admin && data.value ? <ActionButton primary label={t('settings.householdMembers.add')} disabled={busy}
      onPress={() => { write.clear(); setForm(emptyForm()); setInvalid(false); setAdding(true); }} /> : undefined;
  let memberPage: ReactNode;
  if (profile) {
    const { view } = profile;
    const member = data.value?.find(m => m.id === profile.member.id) ?? profile.member;
    memberPage = <MemberProfileDialog key={member.id + view} initialView={view} householdMember={member}
      onPermissionsSaved={result => data.setValue(previous => previous?.map(m => m.id === result.id ? result : m))}
      onReloadPermissions={reload}
      member={{ id: member.id, username: member.username ?? '', fullName: member.fullName, admin: member.admin, cacheKey: member.cacheKey }}
      onClose={() => setProfile(undefined)}
      onEdited={edited => data.setValue(previous => previous?.map(m => m.id === edited.id
        ? { ...m, fullName: edited.fullName ?? m.fullName, username: edited.username || m.username } : m))} />;
  }
  return <>
    <FormDialog visible page nativePickers footerLayout="singleAction" title={title} busy={busy || !!profile} footer={footer}
      onBack={adding ? closeForm : undefined}
      onClose={adding ? closeForm : onClose}>
      {adding ? <>
        <Text style={styles.note}>{t('settings.householdMembers.fixedHousehold')}</Text>
        <FormField label={t('settings.householdMembers.fullName')} value={form.fullName} isDisabled={creating}
          autoCapitalize="words" autoCorrect={false} textContentType="name"
          onChangeText={fullName => setForm(previous => ({ ...previous, fullName }))} />
        <FormField label={t('settings.householdMembers.username')} value={form.username} isDisabled={creating}
          autoCapitalize="none" autoCorrect={false} textContentType="username"
          onChangeText={username => setForm(previous => ({ ...previous, username }))} />
        <FormField label={t('settings.householdMembers.email')} value={form.email} isDisabled={creating}
          autoCapitalize="none" autoCorrect={false} keyboardType="email-address" textContentType="emailAddress"
          onChangeText={email => setForm(previous => ({ ...previous, email }))} />
        <FormField label={t('settings.householdMembers.password')} value={form.password} isDisabled={creating}
          secureTextEntry autoCapitalize="none" autoCorrect={false} textContentType="newPassword" autoComplete="off"
          onChangeText={password => setForm(previous => ({ ...previous, password }))} />
        <Text style={styles.note}>{t('settings.householdMembers.passwordHint')}</Text>
        {invalid && <Text accessibilityRole="alert" style={styles.error}>{t('settings.householdMembers.invalid')}</Text>}
      </> : !data.value ? <HouseholdLoadState failed={data.failed} onRetry={reload} /> : <>
        <Text style={styles.title}>{user.household}</Text>
        {!data.value.length && <Text style={styles.note}>{t('householdAdmin.emptyMembers')}</Text>}
        {members.map(member => <Card key={member.id}>
          <View style={styles.memberHeader}>
            <View style={styles.row}>
              <TouchableOpacity style={[styles.row, styles.copy]} accessibilityRole="button" disabled={busy}
                accessibilityLabel={[name(member) + (member.id === user.id ? ' · ' + t('householdAdmin.me') : ''), member.username, kind(member)].filter(Boolean).join(' · ')}
                accessibilityHint={t('memberProfile.openProfile', { name: name(member) })}
                onPress={() => { write.clear(); setProfile({ member, view: 'profile' }); }}>
                <MemberAvatar member={member} />
                <View style={styles.copy}><Text style={styles.title}>{name(member)}{member.id === user.id ? ' · ' + t('householdAdmin.me') : ''}</Text>
                  <Text style={styles.note}>{[member.username, kind(member)].filter(Boolean).join(' · ')}</Text>
                </View>
              </TouchableOpacity>
              {user.admin && member.id !== user.id && <ActionButton compact appearance="plain" tone="danger" icon="trash" disabled={busy}
                label={t('householdAdmin.removeMemberTitle', { name: name(member) })} onPress={() => confirmDelete(member)} />}
            </View>
          </View>
          {seesMemberPermissions(user) && <MemberPermissions member={member} />}
            {user.admin && member.id !== user.id && <ActionButton style={styles.memberEdit} label={t('memberProfile.editAccount')} icon="user-pen" disabled={busy}
              accessibilityLabel={t('memberProfile.editTitle', { name: name(member) })}
              onPress={() => { write.clear(); setProfile({ member, view: 'edit' }); }} />}
        </Card>)}
      </>}
      {!adding && <HouseholdResult failed={write.failed} saved={write.saved} reload={reload} />}
    </FormDialog>
    {memberPage}
  </>;
}
