import type { ReactNode } from 'react';
import { Text } from 'react-native';
import { useTranslation } from 'react-i18next';
import { useThemedStyles } from '../../theme';
import AppSheet from '../AppSheet';
import { Card, CardRow } from '../controls/Card';
import type { HeaderConfirm } from '../controls/ModalHeader';
import { householdStyles } from './HouseholdControls';
import SettingsRow from './SettingsRow';

type Credential = { title: string; status: string; busy: boolean };

export function ApiCredentialRow({ first, title, hint, status, busy, onPress }: Credential & {
  first: boolean; hint?: string; onPress: () => void;
}) {
  const styles = useThemedStyles(householdStyles);
  return <CardRow first={first} label={title} hint={hint} disabled={busy} onPress={onPress}>
    <Text style={styles.note}>{status}</Text>
  </CardRow>;
}

export function ApiCredentialSheet({ title, status, busy, onClose, removeLabel, onRemove, confirm, children, error }: Credential & {
  onClose: () => void; removeLabel: string; onRemove: () => void; confirm?: HeaderConfirm; children: ReactNode; error?: string;
}) {
  const { t } = useTranslation();
  const styles = useThemedStyles(householdStyles);
  return <AppSheet visible title={title} busy={busy} onClose={onClose} confirm={confirm}
    secondary={[{ icon: 'trash', label: removeLabel, destructive: true, disabled: busy, onPress: onRemove }]}>
    <Card>
      <SettingsRow first label={t('settings.imageGeneration.status')} value={status} />
      {children}
    </Card>
    {error && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
  </AppSheet>;
}
