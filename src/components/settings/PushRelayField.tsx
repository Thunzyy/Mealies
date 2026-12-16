import { useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import ActionButton from '../ActionButton';
import { Card } from '../controls/Card';
import SettingsRow from './SettingsRow';
import FormField from '../FormField';
import { useAuth } from '../../context/AuthContext';
import { revokeOtherPushKeys } from '../../lib/push/client';
import { pushRelayUrl, savePushRelay, usePushRelay } from '../../lib/push/relay';
import { layout, spacing, typography, useThemedStyles, type ThemeColors } from '../../theme';

/** The relay this phone uses for household notifications: the public one by default, or the household's own. */
export default function PushRelayField() {
  const { t } = useTranslation();
  const styles = useThemedStyles(createStyles);
  const { serverUrl, token } = useAuth();
  const relay = usePushRelay();
  const [expanded, setExpanded] = useState(false);
  const [draft, setDraft] = useState<string>();
  const [error, setError] = useState<'relayInvalid' | 'relayFailed'>();
  const [busy, setBusy] = useState(false);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  const value = draft ?? relay.url ?? '';
  const changed = draft !== undefined && pushRelayUrl(draft) !== relay.url;
  const save = async (next: string | null) => {
    if (next !== null && !pushRelayUrl(next)) { setError('relayInvalid'); return; }
    setBusy(true);
    setError(undefined);
    try {
      // Leave the current relay while it is still active, so it stops sending to this phone.
      await savePushRelay(next, () => revokeOtherPushKeys({ serverUrl, token, isCurrent: () => alive.current }));
      if (alive.current) setDraft(undefined);
    } catch {
      if (alive.current) setError('relayFailed');
    } finally {
      if (alive.current) setBusy(false);
    }
  };

  return <Card>
    <SettingsRow first label={t('appNotifications.relay')} expanded={expanded} disabled={busy}
      onPress={() => setExpanded(open => !open)} />
    {expanded && <View style={styles.card}>
    <FormField label={t('settings.url')} value={value} onChangeText={text => { setDraft(text); setError(undefined); }}
      autoCapitalize="none" autoCorrect={false} keyboardType="url" inputMode="url" isDisabled={busy || !relay.loaded}
      isInvalid={error === 'relayInvalid'} onSubmitEditing={() => { if (changed) void save(value); }} />
    {error && <Text accessibilityRole="alert" style={styles.error}>{t(`appNotifications.${error}`)}</Text>}
    <View style={styles.actions}>
      {relay.custom && <ActionButton label={t('appNotifications.relayDefault')} disabled={busy}
        onPress={() => { void save(null); }} />}
      <ActionButton primary label={t('appNotifications.relaySave')} loading={busy} disabled={busy || !changed}
        onPress={() => { void save(value); }} />
    </View>
  </View>}
  </Card>;
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  card: { gap: layout.cardGap, padding: layout.cardPadding },
  actions: { gap: spacing.sm },
  error: { color: colors.error, fontSize: typography.size.sm },
});
