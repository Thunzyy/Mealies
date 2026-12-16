import { Keyboard, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import AppIcon, { type AppIconName } from '../AppIcon';
import { CardRow } from '../controls/Card';
import { useTheme, useThemedStyles, type ThemeColors } from '../../theme';

type Props = {
  label: string;
  icon?: AppIconName;
  bareIcon?: boolean;
  value?: string;
  hint?: string;
  first?: boolean;
  onPress?: () => void;
  external?: boolean;
  expanded?: boolean;
  disabled?: boolean;
  accessibilityHint?: string;
};

export default function SettingsRow({ label, icon, bareIcon, value, hint, first, onPress, external, expanded, disabled, accessibilityHint }: Props) {
  const styles = useThemedStyles(createStyles);
  const { colors } = useTheme();
  const { width, fontScale } = useWindowDimensions();
  const stackValue = value && !hint && width / fontScale < 370 && label.length + value.length > 16;
  return <CardRow first={first} label={label} hint={stackValue ? value : hint} disabled={disabled} accessibilityHint={accessibilityHint}
    accessibilityState={{ expanded }} chevron={!external && expanded === undefined}
    onPress={onPress && (() => { Keyboard.dismiss(); onPress(); })}
    media={icon && <View style={styles.slot}><View style={[styles.tile, !bareIcon && styles.tileBackground]}><AppIcon name={icon} size={19} color={colors.textPrimary} /></View></View>}>
    {value && !stackValue ? <Text style={styles.value}>{value}</Text> : null}
    {external || expanded !== undefined ? <AppIcon name={external ? 'external-link' : expanded ? 'chevron-up' : 'chevron-down'} size={16} color={colors.textSecondary} /> : null}
  </CardRow>;
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  slot: { width: 30, paddingVertical: 10 },
  tile: { width: 30, height: 30, borderRadius: 9, alignItems: 'center', justifyContent: 'center' },
  tileBackground: { backgroundColor: colors.sand },
  value: { maxWidth: '54%', textAlign: 'right', color: colors.textSecondary, fontSize: 16, paddingVertical: 10 },
});
