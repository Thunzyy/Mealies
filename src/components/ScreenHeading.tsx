import type { ReactNode } from 'react';
import { StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { type ThemeColors, useThemedStyles, layout, screenTitle, typography } from '../theme';

export interface ScreenHeadingProps {
  title: string;
  subtitle?: string;
  /** For an accessible back ActionButton or another explicit leading control. */
  leading?: ReactNode;
  actions?: ReactNode;
  variant?: 'screen' | 'compact' | 'modal' | 'onPhoto';
  style?: StyleProp<ViewStyle>;
}

export default function ScreenHeading({ title, subtitle, leading, actions, variant = 'screen', style }: ScreenHeadingProps) {
  const styles = useThemedStyles(createStyles);
  return <View style={[styles.header, variant === 'compact' && styles.compact,
    variant === 'modal' && styles.modal, style]}>
    {leading}
    <View style={styles.copy}>
      <Text accessibilityRole="header" style={[styles.title, variant === 'modal' && styles.modalTitle,
        variant === 'onPhoto' && styles.onPhoto]}>{title}</Text>
      {subtitle ? <Text style={[styles.subtitle, variant === 'onPhoto' && styles.onPhoto]}>{subtitle}</Text> : null}
    </View>
    {actions ? <View style={styles.actions}>{actions}</View> : null}
  </View>;
}
const createStyles = (colors: ThemeColors) => StyleSheet.create({
  header: { paddingHorizontal: layout.screenInset, paddingBottom: layout.sectionGap, gap: 12,
    flexDirection: 'row', alignItems: 'center' },
  compact: { paddingBottom: 12 },
  modal: { paddingHorizontal: 0, paddingBottom: 16 },
  copy: { flex: 1, minWidth: 0 },
  title: screenTitle(colors),
  modalTitle: { fontSize: typography.size.xl, lineHeight: 28, letterSpacing: -0.3 },
  onPhoto: { color: colors.onPhoto },
  subtitle: { fontSize: typography.size.md, lineHeight: 22, color: colors.textSecondary, marginTop: 6 },
  actions: { flexDirection: 'row', flexShrink: 1, gap: 8, flexWrap: 'wrap', justifyContent: 'flex-end' },
});
