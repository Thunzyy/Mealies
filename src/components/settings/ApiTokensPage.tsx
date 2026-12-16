import { useEffect, useState } from 'react';
import { Clipboard, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { AppAlert } from '../../lib/appAlert';
import { api, type ShoppingRequestScope } from '../../lib/mealieApi';
import { useThemedStyles } from '../../theme';
import type { UserProfile } from '../../types';
import ActionButton from '../ActionButton';
import AppSheet from '../AppSheet';
import DelayedSpinner from '../DelayedSpinner';
import FormDialog from '../FormDialog';
import FormField from '../FormField';
import { Card } from '../controls/Card';
import { ApiCredentialRow, ApiCredentialSheet } from './ApiCredential';
import { householdStyles } from './HouseholdControls';
import SettingsRow from './SettingsRow';
import { settingsSurfaces } from './settingsAppearance';
import useSettingsJob from './useSettingsJob';

type Token = NonNullable<UserProfile['tokens']>[number];
type SheetProps = { scope: ShoppingRequestScope; onClose: () => void };

function createdLabel(token: Token, language: string) {
  const date = token.createdAt && new Date(token.createdAt);
  return date && Number.isFinite(date.getTime()) ? date.toLocaleDateString(language, { dateStyle: 'medium' }) : undefined;
}

// Only the create response contains the secret. Unmounting this sheet clears it.
function NewTokenSheet({ scope, onClose, onCreated }: SheetProps & { onCreated: () => void }) {
  const { t } = useTranslation();
  const styles = useThemedStyles(householdStyles);
  const [name, setName] = useState('');
  const [secret, setSecret] = useState('');
  const [copied, setCopied] = useState(false);
  const { busy, error, run } = useSettingsJob(scope);
  const create = () => run(async () => {
    if (!name.trim() || secret) return;
    const result = await api.createProfileToken(name.trim(), scope);
    if (!scope.isCurrent()) return;
    setSecret(result.token);
    onCreated();
  });
  const copy = () => { Clipboard.setString(secret); setCopied(true); };
  return <AppSheet visible title={secret ? name.trim() : t('profile.newToken')} busy={busy} onClose={onClose}
    confirm={secret ? { label: t(copied ? 'profile.copied' : 'profile.copy'), onPress: copy }
      : { label: t('profile.generate'), disabled: !name.trim(), loading: busy, onPress: create }}>
    {secret ? <>
      <Text style={styles.note}>{t('profile.oneTime')}</Text>
      <Card><Text selectable style={[styles.text, styles.memberHeader]}>{secret}</Text></Card>
    </> : <FormField label={t('profile.tokenName')} value={name} onChangeText={setName} isDisabled={busy} autoCorrect={false} />}
    {error && <Text accessibilityRole="alert" style={styles.error}>{t('profile.actionError')}</Text>}
  </AppSheet>;
}

function TokenDetails({ token, scope, onClose, onRevoked }: SheetProps & { token: Token; onRevoked: () => void }) {
  const { t, i18n } = useTranslation();
  const { busy, error, run } = useSettingsJob(scope);
  const created = createdLabel(token, i18n.language);
  const revoke = () => AppAlert.alert(t('profile.revoke'), t('profile.revokeQuestion', { name: token.name }), [
    { text: t('common.cancel'), style: 'cancel' },
    { text: t('profile.revoke'), style: 'destructive', onPress: () => { void run(async () => {
      await api.revokeProfileToken(token.id, scope);
      if (scope.isCurrent()) onRevoked();
    }); } },
  ]);
  return <ApiCredentialSheet title={token.name} status={t('profile.tokenActive')} busy={busy} onClose={onClose}
    removeLabel={t('profile.revokeNamed', { name: token.name })} onRemove={revoke} error={error ? t('profile.actionError') : undefined}>
    {created && <SettingsRow label={t('profile.tokenCreated')} value={created} />}
  </ApiCredentialSheet>;
}

export default function ApiTokensPage({ user, scope, refresh, onClose }: SheetProps & {
  user: UserProfile; refresh: () => Promise<UserProfile | undefined>;
}) {
  const { t, i18n } = useTranslation();
  const styles = useThemedStyles(householdStyles);
  const surfaces = useThemedStyles(settingsSurfaces);
  const [opened, setOpened] = useState<number | 'new'>();
  const [revoked, setRevoked] = useState<number[]>([]);
  const [attempt, setAttempt] = useState(0);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const reload = () => setAttempt(n => n + 1);
  // Render the profile's list immediately. A refresh failure must never hide a new secret.
  useEffect(() => {
    let active = true;
    setLoading(true);
    setFailed(false);
    refresh().catch(() => { if (active) setFailed(true); }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [refresh, attempt]);
  const tokens = (user.tokens ?? []).filter(item => !revoked.includes(item.id));
  const selected = tokens.find(item => item.id === opened);
  const dismiss = () => setOpened(undefined);
  return <FormDialog nativePickers belowSheet visible page title={t('profile.tokens')} onClose={onClose}>
    {loading && !user.tokens ? <DelayedSpinner /> : failed && !user.tokens ? null : <View style={styles.section}>
      <Text accessibilityRole="header" style={surfaces.label}>{t('profile.activeTokens', { count: tokens.length })}</Text>
      {tokens.length > 0 && <Card>
        {tokens.map((item, index) => <ApiCredentialRow key={item.id} first={index === 0} title={item.name}
          hint={createdLabel(item, i18n.language)} status={t('profile.tokenActive')} busy={false} onPress={() => setOpened(item.id)} />)}
      </Card>}
    </View>}
    {failed && <>
      <Text accessibilityRole="alert" style={styles.error}>{t('profile.loadError')}</Text>
      <ActionButton label={t('common.retry')} onPress={reload} />
    </>}
    <ActionButton primary label={t('profile.createToken')} onPress={() => setOpened('new')} />
    {opened === 'new' && <NewTokenSheet scope={scope} onClose={dismiss} onCreated={reload} />}
    {selected && <TokenDetails token={selected} scope={scope} onClose={dismiss} onRevoked={() => {
      setRevoked(ids => [...ids, selected.id]);
      dismiss();
      reload();
    }} />}
  </FormDialog>;
}
