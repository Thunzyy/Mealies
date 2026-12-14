// Adapted from Norish (https://github.com/norish-recipes/norish), apps/mobile/src/components/sheet-note.tsx,
// licensed under the GNU AGPL-3.0. Changes: theme colours through StyleSheet, no lock mark (nothing
// here is read-only), `centred`, and the alert role or live region a problem or progress note needs.
import type { ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { type ThemeColors, typography, useThemedStyles } from '../../theme';

type Tone = 'plain' | 'accent' | 'problem';

/** A sheet's plain note text under a field or above a card. `alert` announces a problem at once,
 * `live` reads a changing note (progress, a status). */
export function SheetNote({ children, tone = 'plain', alert = false, live, centred = false, testID }: {
  children: ReactNode;
  tone?: Tone;
  alert?: boolean;
  live?: 'polite' | 'assertive';
  centred?: boolean;
  testID?: string;
}) {
  const styles = useThemedStyles(createStyles);
  return <View style={styles.note} testID={testID}>
    <Text accessibilityRole={alert ? 'alert' : undefined} accessibilityLiveRegion={live}
      style={[styles.text, styles[tone], centred && styles.centred]}>{children}</Text>
  </View>;
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  note: { flexDirection: 'row', alignItems: 'flex-start', paddingHorizontal: 8 },
  text: { flex: 1, minWidth: 0, fontSize: typography.size.sm, lineHeight: 19 },
  plain: { color: colors.textSecondary },
  accent: { color: colors.accentText },
  problem: { color: colors.error },
  centred: { textAlign: 'center' },
});
