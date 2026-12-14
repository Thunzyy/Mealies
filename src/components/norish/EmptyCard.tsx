// Adapted from Norish (https://github.com/norish-recipes/norish), apps/mobile/src/components/empty-card.tsx,
// licensed under the GNU AGPL-3.0. Changes: Lucide icons through AppIcon, theme colours through
// StyleSheet, an optional `hint` under the title, a header role on the title, and an action without
// an icon (its label says it all).
import { StyleSheet, Text, View } from 'react-native';
import AppIcon, { type AppIconName } from '../AppIcon';
import { PressableScale } from './PressableScale';
import { useInSheet } from '../sheetContext';
import { type ThemeColors, layout, typography, useTheme, useThemedStyles } from '../../theme';

/** Where the card sits, each placement carrying its one margin: `screen` is a screen list's,
 * `section` is under a Settings group, `sheet` has none because the sheet body owns the inset.
 * `page` is no card: the icon over the title, centred in the room the page leaves. */
type EmptyCardPlacement = 'screen' | 'section' | 'sheet' | 'page';

/** A list with nothing in it: the area's icon bare in muted ink (never on a tile), the title beside
 * it (under it on a `page`) and at most one action under them. The card's ground is sand on a sheet,
 * the surface off one. */
export function EmptyCard({ icon, title, hint, placement, testID, action }: {
  icon: AppIconName;
  title: string;
  hint?: string;
  placement: EmptyCardPlacement;
  testID?: string;
  action?: { label: string; testID?: string; onPress: () => void };
}) {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const inSheet = useInSheet();
  const page = placement === 'page';
  const button = action ? <PressableScale accessibilityRole="button" accessibilityLabel={action.label} testID={action.testID}
    onPress={action.onPress} style={[styles.action, page && styles.pageAction]}>
    <Text style={styles.actionLabel}>{action.label}</Text>
  </PressableScale> : null;

  if (page) {
    return <View style={styles.page} testID={testID}>
      <AppIcon name={icon} size={44} color={colors.textSecondary} />
      <Text accessibilityRole="header" style={styles.pageTitle}>{title}</Text>
      {hint ? <Text style={styles.pageHint}>{hint}</Text> : null}
      {button}
    </View>;
  }

  return <View style={[styles.card, inSheet ? styles.sand : styles.surface, placement === 'screen' && styles.screen,
    placement === 'section' && styles.section]} testID={testID}>
    <View style={styles.line}>
      <View style={styles.icon}><AppIcon name={icon} size={22} color={colors.textSecondary} /></View>
      <View style={styles.copy}>
        <Text accessibilityRole="header" style={styles.title}>{title}</Text>
        {hint ? <Text style={styles.hint}>{hint}</Text> : null}
      </View>
    </View>
    {button}
  </View>;
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  page: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12, paddingHorizontal: layout.screenInset, paddingVertical: 64 },
  pageTitle: { color: colors.textPrimary, fontSize: typography.size.xl, fontWeight: typography.weight.semibold, textAlign: 'center' },
  pageHint: { color: colors.textSecondary, fontSize: typography.size.md, lineHeight: typography.size.md * 1.5, textAlign: 'center' },
  card: { gap: 14, padding: 18, borderRadius: 24 },
  sand: { backgroundColor: colors.sand },
  surface: { backgroundColor: colors.surface },
  screen: { marginHorizontal: layout.screenInset },
  section: { marginTop: 16 },
  line: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  icon: { width: 24, height: 24, alignItems: 'center', justifyContent: 'center' },
  copy: { flex: 1, minWidth: 0, gap: 2 },
  title: { color: colors.textPrimary, fontSize: 16 },
  hint: { color: colors.textSecondary, fontSize: typography.size.sm },
  action: { minHeight: 44, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 20, borderRadius: 999,
    backgroundColor: colors.primaryLight },
  pageAction: { marginTop: 10 },
  actionLabel: { color: colors.accentText, fontSize: 15, fontWeight: '500' },
});
