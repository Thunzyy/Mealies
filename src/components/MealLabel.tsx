import { StyleSheet, Text, View, type StyleProp, type TextStyle } from 'react-native';
import { mealIcon } from '../lib/categoryLabel';
import { spacing, useTheme } from '../theme';
import AppIcon from './AppIcon';

interface Props {
  /** Mealie entry type (breakfast, lunch, dinner, snack…); other types show the text alone. */
  type: string;
  label: string;
  style?: StyleProp<TextStyle>;
  iconColor?: string;
  iconSize?: number;
}

/** A meal's name with its glyph, the same wherever a meal is named. */
export default function MealLabel({ type, label, style, iconColor, iconSize = 16 }: Props) {
  const { colors } = useTheme();
  const icon = mealIcon(type);
  if (!icon) return <Text style={style}>{label}</Text>;
  return <View style={styles.row}>
    <AppIcon name={icon} size={iconSize} color={iconColor ?? colors.accentIcon} />
    <Text style={[styles.text, style]}>{label}</Text>
  </View>;
}

const styles = StyleSheet.create({
  row: { flexShrink: 1, flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  text: { flexShrink: 1 },
});
