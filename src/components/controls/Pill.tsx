// Adapted from Norish (https://github.com/norish-recipes/norish), apps/mobile/src/components/pill.tsx,
// licensed under the GNU AGPL-3.0. Changes: Lucide icons through AppIcon, theme colours through
// StyleSheet, and the `expired` tone dropped (the app has no shopping expiry).
import { StyleSheet, Text, View } from 'react-native';
import AppIcon, { type AppIconName } from '../AppIcon';
import { type ThemeColors, useTheme, useThemedStyles } from '../../theme';

type Size = 'row' | 'footer' | 'overlay' | 'tag';
type Tone = 'default' | 'surface' | 'warning' | 'active';

// Fully rounded: the radius is half the height.
const HEIGHT = { row: 24, footer: 22, overlay: 24, tag: 24 } satisfies Record<Size, number>;
const PADDING = { row: 8, footer: 7, overlay: 9, tag: 9 } satisfies Record<Size, number>;
const TEXT = { row: 13, footer: 11, overlay: 12, tag: 13 } satisfies Record<Size, number>;

/** A small capsule: a card's fact, a count or a status `tag`. An `overlay` one sits on a photo, so
 * it casts a shadow; past `maxWidth` the text is cut. Decorative: its row names what it counts. */
export function Pill({ children, icon, size, tone = 'default', maxWidth, testID }: {
  children: string | number;
  icon?: AppIconName;
  size: Size;
  tone?: Tone;
  maxWidth?: number;
  testID?: string;
}) {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const ground = { default: colors.surfaceElevated, surface: colors.surface, warning: colors.warning, active: colors.primary }[tone];
  const strong = tone === 'warning' || tone === 'active';
  const color = strong ? colors.textInverse : colors.textPrimary;
  return <View testID={testID} style={[styles.pill, size === 'overlay' && styles.overlay,
    { height: HEIGHT[size], borderRadius: HEIGHT[size] / 2, paddingHorizontal: PADDING[size], gap: size === 'tag' ? 5 : 4,
      backgroundColor: ground, maxWidth }]}>
    {icon ? <AppIcon name={icon} size={size === 'footer' ? 11 : 13} color={strong ? color : colors.textSecondary} /> : null}
    <Text numberOfLines={1} style={[styles.label, strong && styles.strong, { fontSize: TEXT[size], color }]}>{children}</Text>
  </View>;
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  pill: { flexGrow: 0, flexShrink: 0, flexDirection: 'row', alignItems: 'center' },
  overlay: { boxShadow: [{ offsetX: 0, offsetY: 2, blurRadius: 6, color: colors.shadow }] },
  label: { flexShrink: 1 },
  strong: { fontWeight: '600' },
});
