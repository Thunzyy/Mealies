import { ActivityIndicator, StyleSheet, Text } from 'react-native';
import { useTranslation } from 'react-i18next';
import ActionButton from './ActionButton';
import type { AppIconName } from './AppIcon';
import { PressableScale } from './controls/PressableScale';
import { IconButton } from './controls/IconButton';
import { corners, layout, useTheme } from '../theme';

interface Props {
  onPress: () => void;
  /** Spoken label; Close (or Back) by default. */
  label?: string;
  /** Back to the previous step instead of closing. */
  back?: boolean;
  disabled?: boolean;
  small?: boolean;
}

export function HeaderIconButton({ icon, label: name, tone = 'default', disabled = false, loading = false, small, onPress }: {
  icon: AppIconName; label: string; tone?: 'default' | 'danger'; disabled?: boolean;
  small?: boolean;
  /** A spinner in place of the icon while the owner works; the item is disabled meanwhile. */
  loading?: boolean;
  onPress: () => void;
}) {
  if (small) return <IconButton icon={icon} label={name} tone={tone} disabled={disabled} busy={loading} onPress={onPress} />;
  return <ActionButton label={name} icon={icon} compact tone={tone} disabled={disabled} loading={loading} onPress={onPress} />;
}

export function HeaderConfirmButton({ label, accessibilityLabel, destructive = false, loading = false, disabled = false, small, onPress }: {
  label: string; accessibilityLabel?: string; destructive?: boolean;
  small?: boolean;
  /** A spinner beside the label while the owner writes. */
  loading?: boolean; disabled?: boolean; onPress: () => void;
}) {
  const { colors } = useTheme();
  const color = destructive ? colors.error : colors.textInverse;
  const content = <>
    {loading ? <ActivityIndicator size="small" color={color} /> : null}
    <Text numberOfLines={1} style={[styles.confirmLabel, small && styles.smallLabel, { color }]}>{label}</Text>
  </>;
  const a11y = { accessibilityRole: 'button' as const, accessibilityLabel: accessibilityLabel ?? label,
    accessibilityState: { disabled, busy: loading } };
  return <PressableScale {...a11y} disabled={disabled} onPress={onPress} hitSlop={small ? 4 : undefined}
    style={[styles.confirmPress, styles.confirmCapsule, small && styles.smallPress, destructive ? styles.plain : { backgroundColor: colors.primary }, disabled && styles.off]}>
    {content}
  </PressableScale>;
}

/** The one close button of the app, in every sheet, dialog and full-screen window. */
export default function CloseButton({ onPress, label, back = false, disabled = false, small }: Props) {
  const { t } = useTranslation();
  return <HeaderIconButton icon={back ? 'chevron-left' : 'x'} label={label ?? t(back ? 'common.back' : 'common.close')}
    small={small} disabled={disabled} onPress={onPress} />;
}

const styles = StyleSheet.create({
  confirmPress: { minHeight: layout.touchTarget, minWidth: layout.touchTarget, flexDirection: 'row', alignItems: 'center',
    justifyContent: 'center', gap: 7, paddingHorizontal: 16 },
  confirmCapsule: { borderRadius: corners.pill },
  smallPress: { minHeight: 40, paddingHorizontal: 12 },
  smallLabel: { fontSize: 14 },
  plain: { paddingHorizontal: 8 },
  off: { opacity: 0.5 },
  confirmLabel: { fontSize: 15, fontWeight: '600', flexShrink: 1 },
});
