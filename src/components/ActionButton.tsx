import { ActivityIndicator, StyleSheet, type StyleProp, type ViewStyle } from 'react-native';
import type { ReactNode } from 'react';
import { Button } from 'heroui-native/button';
import AppIcon, { type AppIconName } from './AppIcon';
import { type ThemeColors, useThemedStyles, useTheme, corners, layout, motion, thumbSurface, typography } from '../theme';

interface Props {
  label: string;
  labelLines?: number;
  accessibilityLabel?: string;
  accessibilityHint?: string;
  icon?: AppIconName;
  /** Draws the icon after the label, for forward actions such as Next. */
  iconAfter?: boolean;
  leading?: ReactNode;
  onPress: () => void;
  compact?: boolean;
  primary?: boolean;
  selected?: boolean;
  expanded?: boolean;
  loading?: boolean;
  disabled?: boolean;
  tone?: 'default' | 'danger' | 'warning';
  appearance?: 'pill' | 'row' | 'plain' | 'onPrimary';
  style?: StyleProp<ViewStyle>;
}

/** Shared HeroUI button. Motion preferences are supplied by the app provider. */
export default function ActionButton({
  label, labelLines, accessibilityLabel, accessibilityHint, icon, iconAfter, leading, onPress, compact, primary, selected, expanded, loading, disabled,
  tone = 'default', appearance = 'pill', style,
}: Props) {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const onPrimary = compact && appearance === 'onPrimary';
  const filled = primary && appearance !== 'plain' && !onPrimary;
  const foreground = onPrimary || filled ? colors.textInverse : tone === 'danger' ? colors.error : tone === 'warning' ? colors.warning : selected ? colors.accentText : colors.textPrimary;
  return <Button
    variant={filled ? 'primary' : selected ? 'secondary' : 'tertiary'}
    isIconOnly={compact} isDisabled={disabled || loading} onPress={onPress}
    accessibilityRole="button" accessibilityLabel={accessibilityLabel ?? label}
    accessibilityHint={accessibilityHint}
    accessibilityState={{ selected, expanded, disabled: Boolean(disabled || loading), busy: Boolean(loading) }}
    feedbackVariant="scale"
    animation={{ scale: { value: motion.pressScale, ignoreScaleCoefficient: true, timingConfig: { duration: motion.duration } } }}
    style={[
      styles.button,
      appearance === 'row' && styles.row,
      compact && styles.compact,
      selected && !onPrimary && styles.selected,
      filled && styles.primary,
      filled && tone === 'danger' && styles.danger,
      filled && tone === 'warning' && styles.warning,
      (appearance === 'plain' || onPrimary) && styles.plain,
      style,
    ]}
  >
    {(() => {
      const spinner = loading ? <ActivityIndicator color={foreground} size="small" /> : null;
      // As Norish's icon button (20 pt in its circle) and pill button (17 pt before the label).
      const iconGlyph = icon ? <AppIcon name={icon} filled={selected} size={onPrimary ? 24 : compact ? 20 : 17}
        color={selected && !filled && !onPrimary && tone === 'default' ? colors.accentIcon : foreground} /> : null;
      if (compact) return spinner ?? leading ?? iconGlyph;
      const text = <Button.Label numberOfLines={labelLines} style={[styles.label, filled && styles.primaryLabel, { color: foreground }]}>{label}</Button.Label>;
      // `leading` sits before the label; with `iconAfter` the icon follows it, e.g. a tag's glyph then its cross.
      const before = spinner ?? leading ?? (iconAfter ? null : iconGlyph);
      const after = iconAfter && !spinner ? iconGlyph : null;
      return <>{before}{text}{after}</>;
    })()}
  </Button>;
}

// As Norish's buttons (pill-button.tsx, icon-button.tsx): a raised pill (thumb colour, soft shadow, no
// outline), a 15 pt medium label 7 pt from its icon, a round icon button, a filled primary with a
// semibold label, a 0.96 press scale; the selected state keeps its outline so it never relies on colour alone.
// Unlike Norish's 34 pt pill, it never drops below the 48 pt touch target.
const createStyles = (colors: ThemeColors) => StyleSheet.create({
  button: { minHeight: layout.touchTarget, minWidth: layout.touchTarget, height: 'auto', flexShrink: 1,
    paddingHorizontal: 16, paddingVertical: 10, borderRadius: corners.pill, gap: 7, ...thumbSurface(colors) },
  compact: { paddingHorizontal: 0, paddingVertical: 0, width: layout.touchTarget, height: layout.touchTarget },
  row: { borderRadius: corners.field, paddingHorizontal: 12, justifyContent: 'flex-start', backgroundColor: 'transparent', boxShadow: [] },
  plain: { borderRadius: corners.field, backgroundColor: 'transparent', boxShadow: [] },
  primary: { backgroundColor: colors.primary },
  danger: { backgroundColor: colors.error },
  warning: { backgroundColor: colors.warning },
  selected: { backgroundColor: colors.primaryLight, borderWidth: 1.5, borderColor: colors.outline },
  label: { fontSize: typography.size.md, lineHeight: 20, fontWeight: typography.weight.medium, flexShrink: 1 },
  primaryLabel: { fontWeight: typography.weight.semibold },
});
