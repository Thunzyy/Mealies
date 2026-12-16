// Adapted from Norish (https://github.com/norish-recipes/norish), apps/mobile/src/components/modal-header.tsx
// and lib/header-title.ts, licensed under the GNU AGPL-3.0. Changes: the app's own header views instead of
// expo-router's native header items (CloseButton on the left, HeaderIconButton for one secondary action,
// an AppAlert menu for several, HeaderConfirmButton for the primary action).
// `actions` for any other item on the right, and a `loading` confirm.
import { useRef, type ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import CloseButton, { HeaderConfirmButton, HeaderIconButton } from '../CloseButton';
import { AppAlert } from '../../lib/appAlert';
import { confirmOff, createHeaderRunner, secondaryLayout, type HeaderAction, type HeaderConfirm } from '../../lib/headerActions';
import { type ThemeColors, layout, useThemedStyles } from '../../theme';

export type { HeaderAction, HeaderConfirm };

/** The header's title text, and the muted line a subtitle adds under it. */
export const HEADER_TITLE_SIZE = 17;
export const HEADER_SUBTITLE_SIZE = 12.5;

/**
 * A sheet's or window's header: Close (Back with `back`) on the left, the title (with an optional
 * muted subtitle) between, and on the right the secondary actions (one an icon button, several one
 * menu), any other `actions`, then the confirm. While a confirm or secondary action's promise is
 * pending, further presses do nothing.
 */
export function ModalHeader({ title, subtitle, back = false, closable = true, onClose, confirm, secondary = [], actions }: {
  title: string;
  /** A second, muted line under the title. */
  subtitle?: string;
  /** The left item goes back to the previous step instead of closing. */
  back?: boolean;
  /** False disables the left item. */
  closable?: boolean;
  onClose: () => void;
  confirm?: HeaderConfirm;
  secondary?: readonly HeaderAction[];
  /** Other items on the right, before the confirm. */
  actions?: ReactNode;
}) {
  const { t } = useTranslation();
  const styles = useThemedStyles(createStyles);
  const run = useRef(createHeaderRunner()).current;
  const shown = secondaryLayout(secondary);
  const openMenu = (entries: readonly HeaderAction[]) => {
    const label = t('common.moreActions');
    AppAlert.alert(label, undefined, [
      ...entries.map(action => ({ text: action.label, icon: action.icon, disabled: action.disabled,
        style: action.destructive ? 'destructive' as const : 'default' as const, onPress: () => { run(action); } })),
      { text: t('common.cancel'), style: 'cancel' },
    ], { presentation: 'menu', cancelable: true });
  };
  const off = confirm ? confirmOff(confirm) : true;
  const right = <>
    {shown.kind === 'button' ? <HeaderIconButton icon={shown.action.icon} label={shown.action.label}
      tone={shown.action.destructive ? 'danger' : 'default'} disabled={shown.action.disabled} onPress={() => { run(shown.action); }} />
      : shown.kind === 'menu' ? <HeaderIconButton icon="more" label={t('common.moreActions')} onPress={() => openMenu(shown.actions)} />
      : null}
    {actions}
    {confirm ? <HeaderConfirmButton label={confirm.label} accessibilityLabel={confirm.accessibilityLabel}
      destructive={confirm.destructive} loading={confirm.loading} disabled={off} onPress={() => { run(confirm); }} /> : null}
  </>;
  const empty = shown.kind === 'none' && !actions && !confirm;
  return <View style={styles.header}>
    <View style={styles.side}>
      <CloseButton back={back} disabled={!closable} onPress={onClose} />
    </View>
    {/* The title takes the room between both sides, centred in it. */}
    {subtitle ? <View accessible accessibilityRole="header" accessibilityLabel={`${title}, ${subtitle}`} style={styles.titles}>
      <Text numberOfLines={1} style={styles.title}>{title}</Text>
      <Text numberOfLines={1} style={styles.subtitle}>{subtitle}</Text>
    </View> : <Text accessibilityRole="header" numberOfLines={empty ? 3 : 1} style={[styles.titles, styles.title]}>{title}</Text>}
    <View style={styles.side}>{empty ? <View style={styles.balance} /> : right}</View>
  </View>;
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 16, paddingTop: 16, paddingBottom: 12 },
  side: { flexShrink: 0, flexDirection: 'row', alignItems: 'center', gap: 8 },
  balance: { width: layout.touchTarget },
  titles: { flex: 1, minWidth: 0, alignItems: 'center' },
  title: { textAlign: 'center', fontSize: HEADER_TITLE_SIZE, fontWeight: '600', color: colors.textPrimary },
  subtitle: { textAlign: 'center', fontSize: HEADER_SUBTITLE_SIZE, color: colors.textSecondary },
});
