import DelayedSpinner from './DelayedSpinner';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Clipboard, Pressable, StyleSheet, Text, TextInput, View, type ImageSourcePropType } from 'react-native';
import { useTranslation } from 'react-i18next';
import { z } from 'zod';
import { usePhotoPicker } from '../hooks/usePhotoPicker';
import { api, type ShoppingRequestScope } from '../lib/mealieApi';
import { editedProfileFields, passwordStrength } from '../lib/profileSettings';
import type { UserProfile } from '../types';
import ActionButton from './ActionButton';
import AppCard from './AppCard';
import FormDialog from './FormDialog';
import FormField from './FormField';
import { Card } from './controls/Card';
import { SettingsAvatar } from './settings/SettingsAvatar';
import { settingsSurfaces } from './settings/settingsAppearance';
import SettingsRow from './settings/SettingsRow';
import HelpPopover from './HelpPopover';
import { HouseholdToggle } from './settings/HouseholdControls';
import { spacing, typography, useTheme, useThemedStyles, type ThemeColors } from '../theme';

export type ProfilePanel = 'edit' | 'password' | 'invite';
interface Props {
  panel: ProfilePanel; user: UserProfile; scope: ShoppingRequestScope; visible?: boolean;
  refresh: () => Promise<UserProfile | undefined>; onClose: () => void;
  /** Current avatar, shown large on the edit page. */
  photo?: ImageSourcePropType;
  /** Opens the password page from the edit page. */
  onPassword?: () => void;
  /** Ignore back events on the editor while the password page is above it. */
  covered?: boolean;
}

export default function ProfileDialog({ panel, user, scope, refresh, onClose, photo: avatar, onPassword, covered = false, visible = true }: Props) {
  const { t } = useTranslation();
  const styles = useThemedStyles(createStyles);
  const { theme } = useTheme();
  const surfaces = useThemedStyles(settingsSurfaces);
  const [failedAvatar, setFailedAvatar] = useState(false);
  const [opened] = useState(user);
  const [username, setUsername] = useState(user.username);
  const [fullName, setFullName] = useState(user.fullName ?? '');
  const [email, setEmail] = useState(panel === 'invite' ? '' : user.email ?? '');
  const [advanced, setAdvanced] = useState(user.advanced === true);
  const [current, setCurrent] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [reveal, setReveal] = useState(false);
  const [secret, setSecret] = useState('');
  const [copied, setCopied] = useState(false);
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const needsLoad = panel === 'invite' && user.admin;
  const [loading, setLoading] = useState(needsLoad);
  const [loadFailed, setLoadFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [groups, setGroups] = useState<{ id: string; name: string }[]>([]);
  const [households, setHouseholds] = useState<{ id: string; name: string; groupId: string }[]>([]);
  const [groupId, setGroupId] = useState(user.groupId ?? '');
  const [householdId, setHouseholdId] = useState(user.householdId ?? '');
  const locked = useRef(false);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  useEffect(() => {
    if (!needsLoad) return;
    let active = true;
    async function load() {
      const [g, h] = await Promise.all([api.inviteGroups(scope), api.inviteHouseholds(scope)]);
      if (active) { setGroups(g.items); setHouseholds(h.items); }
    }
    setLoading(true); setLoadFailed(false);
    load().catch(() => { if (active) setLoadFailed(true); }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [scope, attempt, needsLoad]);
  const run = useCallback(async (work: () => Promise<void>) => {
    if (locked.current || !alive.current || !scope.isCurrent()) return;
    locked.current = true; setBusy(true); setError('');
    try { await work(); }
    catch { if (alive.current && scope.isCurrent()) setError('profile.actionError'); }
    finally { locked.current = false; if (alive.current) setBusy(false); }
  }, [scope]);
  const pickPhoto = usePhotoPicker(0.9);
  const emailValid = z.email().safeParse(email.trim()).success;
  const changes = editedProfileFields(opened, { username: username.trim(), fullName: fullName.trim(), email: email.trim(), advanced });
  const dirty = Object.keys(changes).length > 0;
  const saveProfile = () => run(async () => {
    if (dirty) await api.updateSelf(opened.id, changes, scope, opened);
    if (scope.isCurrent()) { await refresh(); onClose(); }
  });
  const photo = () => run(async () => {
    const asset = await pickPhoto();
    if (!asset || !scope.isCurrent()) return;
    await api.updateProfileImage(user.id, { uri: asset.uri, name: asset.name ?? 'profile.jpg', type: asset.mimeType ?? 'image/jpeg' }, scope);
    if (scope.isCurrent()) { await refresh(); setFailedAvatar(false); setError('profile.photoSaved'); }
  });
  const inviteTarget = user.admin ? households.find(h => h.groupId === groupId && h.id === householdId) : undefined;
  const valueToCopy = scope.serverUrl.replace(/\/$/, '') + '/register?token=' + encodeURIComponent(secret);
  const active = () => alive.current && scope.isCurrent();
  // Every profile panel opens as a full page with back navigation.
  const page = true;
  const footer = loading || loadFailed ? undefined
    : panel === 'password' ? <ActionButton primary label={t('profile.save')} disabled={!current || password.length < 8 || password !== confirm} loading={busy} onPress={() => run(async () => {
      await api.changeMyPassword(current, password, scope); if (active()) onClose();
    })} /> : undefined;
  return <FormDialog visible={visible} page={page} nativePickers footer={footer} title={t('profile.' + panel)} busy={busy || covered} onClose={onClose}>
    {loading ? <DelayedSpinner /> : loadFailed ? <>
      <Text style={styles.error}>{t('profile.loadError')}</Text>
      <ActionButton label={t('common.retry')} onPress={() => setAttempt(n => n + 1)} />
    </> : <>
      {panel === 'edit' && <>
        <Pressable accessibilityRole="button" accessibilityLabel={t('profile.changePhoto')} disabled={busy} onPress={photo}
          hitSlop={8} style={({ pressed }) => [styles.hero, pressed && styles.pressed]}>
          <SettingsAvatar large name={fullName.trim() || username || opened.username}
            source={failedAvatar ? undefined : avatar} onError={() => setFailedAvatar(true)} />
        </Pressable>
        <FormField label={t('settings.name')} value={fullName} onChangeText={setFullName} isDisabled={busy}
          labelAccessory={<HelpPopover label={t('settings.name')} text={t('profile.nameHelp')} />} />
        <Card>
          <View style={styles.fieldRow}>
            <Text style={styles.fieldLabel}>{t('settings.email')}</Text>
            <TextInput style={styles.value} accessibilityLabel={t('settings.email')} value={email} onChangeText={setEmail}
              editable={!busy} keyboardAppearance={theme} autoCapitalize="none" autoCorrect={false} keyboardType="email-address" />
          </View>
          <View style={[styles.fieldRow, styles.divided]}>
            <Text style={styles.fieldLabel}>{t('settings.username')}</Text>
            <TextInput style={styles.value} accessibilityLabel={t('settings.username')} value={username} onChangeText={setUsername}
              editable={!busy} keyboardAppearance={theme} autoCapitalize="none" autoCorrect={false} />
          </View>
        </Card>
        <ActionButton label={t('profile.save')} primary loading={busy}
          disabled={!dirty || !username.trim() || !fullName.trim() || !emailValid} onPress={saveProfile} />
        {onPassword && <Card>
          <SettingsRow first icon="shield" bareIcon label={t('profile.password')} disabled={busy} onPress={onPassword} />
        </Card>}
        <View style={styles.list}>
          <Text accessibilityRole="header" style={surfaces.label}>{t('settings.preferences')}</Text>
          <Card>
            <View style={styles.switches}>
              <HouseholdToggle label={t('profile.advanced')} checked={advanced} disabled={busy} onChange={() => setAdvanced(!advanced)} />
            </View>
          </Card>
        </View>
      </>}
      {panel === 'password' && <>
        <FormField label={t('profile.currentPassword')} value={current} onChangeText={setCurrent} secureTextEntry={!reveal} autoCapitalize="none" autoCorrect={false} textContentType="password" />
        <FormField label={t('profile.newPassword')} value={password} onChangeText={setPassword} secureTextEntry={!reveal} autoCapitalize="none" autoCorrect={false} textContentType="newPassword" />
        <FormField label={t('profile.confirmPassword')} value={confirm} onChangeText={setConfirm} secureTextEntry={!reveal} autoCapitalize="none" autoCorrect={false} textContentType="newPassword" />
        <ActionButton label={t(reveal ? 'profile.hidePassword' : 'profile.showPassword')} icon={reveal ? 'eye-off' : 'eye'} onPress={() => setReveal(!reveal)} />
        {password ? <Text style={styles.text}>{t('profile.strength', { value: t('profile.' + passwordStrength(password)) })}</Text> : null}
        {confirm && confirm !== password ? <Text style={styles.error}>{t('profile.mismatch')}</Text> : null}
      </>}
      {panel === 'invite' && <>
        {user.admin && <>
          <Text style={styles.title}>{t('settings.group')}</Text>
          {groups.map(g => <ActionButton key={g.id} label={g.name} selected={g.id === groupId}
            disabled={busy} onPress={() => { if (g.id !== groupId) { setGroupId(g.id); setHouseholdId(''); setSecret(''); setSent(false); setCopied(false); } }} />)}
          <Text style={styles.title}>{t('settings.household')}</Text>
          {households.filter(h => h.groupId === groupId).map(h => <ActionButton key={h.id} label={h.name} selected={h.id === householdId}
            disabled={busy} onPress={() => { if (h.id !== householdId) { setHouseholdId(h.id); setSecret(''); setSent(false); setCopied(false); } }} />)}
        </>}
        {!user.admin && <Text style={styles.text}>{user.group} · {user.household}</Text>}
        {!secret && <ActionButton primary label={t('profile.createInvite')} disabled={user.admin && !inviteTarget} loading={busy} onPress={() => run(async () => {
          const result = await api.createInvitation(inviteTarget ? { groupId, householdId } : null, scope);
          if (active()) setSecret(result.token);
        })} />}
      </>}
      {secret ? <AppCard style={styles.list}>
        <Text style={styles.title}>{t('profile.inviteLink')}</Text>
        <Text selectable style={styles.text}>{valueToCopy}</Text>
        <ActionButton label={t(copied ? 'profile.copied' : 'profile.copy')} icon="copy" onPress={() => { Clipboard.setString(valueToCopy); setCopied(true); }} />
      </AppCard> : null}
      {panel === 'invite' && secret && <>
        <FormField label={t('settings.email')} value={email} keyboardType="email-address" autoCapitalize="none" onChangeText={value => { setEmail(value); setSent(false); }} />
        <ActionButton label={t(sent ? 'profile.inviteSent' : 'profile.sendInvite')} disabled={!emailValid || sent} loading={busy} onPress={() => run(async () => {
          const result = await api.emailInvitation(email.trim(), secret, scope);
          if (!result.success) throw new Error('Delivery failed');
          if (active()) setSent(true);
        })} />
      </>}
    </>}
    {error ? <Text accessibilityRole="alert" style={error === 'profile.photoSaved' ? styles.text : styles.error}>{t(error)}</Text> : null}
  </FormDialog>;
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  title: { color: colors.textPrimary, fontSize: typography.size.md, fontWeight: typography.weight.semibold },
  text: { color: colors.textSecondary, fontSize: typography.size.md }, error: { color: colors.error },
  list: { gap: spacing.sm },
  hero: { alignSelf: 'center', marginVertical: spacing.sm },
  pressed: { opacity: 0.8 },
  fieldRow: { marginHorizontal: 16, minHeight: 50, flexDirection: 'row', alignItems: 'center', gap: 12 },
  fieldLabel: { maxWidth: '46%', fontSize: 16, color: colors.textPrimary, paddingVertical: 10 },
  value: { flex: 1, minWidth: 0, minHeight: 48, padding: 0, textAlign: 'right', fontSize: 16, color: colors.textSecondary },
  divided: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  switches: { paddingHorizontal: 16, paddingVertical: 4 },
});
