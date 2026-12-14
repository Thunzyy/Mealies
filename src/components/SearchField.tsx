import { useSettingsAppearance } from './settings/settingsAppearance';
import { forwardRef, useState, type ComponentProps } from 'react';
import { Input } from 'heroui-native/input';
import { StyleSheet, View, type StyleProp, type ViewStyle, type TextInputInstance } from 'react-native';
import { useTranslation } from 'react-i18next';
import AppIcon from './AppIcon';
import ActionButton from './ActionButton';
import { corners, fieldSurface, useTheme, useThemedStyles, typography, type ThemeColors } from '../theme';
import { useInSheet } from './sheetContext';

export type SearchFieldProps = ComponentProps<typeof Input> & {
  accessibilityLabel: string;
  onClear?: () => void;
  clearAccessibilityLabel?: string;
  containerStyle?: StyleProp<ViewStyle>;
  sheetStyle?: boolean;
};

/** Input props and ref belong to the actual field; placement belongs to its caller. */
const SearchField = forwardRef<TextInputInstance, SearchFieldProps>(function SearchField({
  onClear, clearAccessibilityLabel, containerStyle, sheetStyle, style, value, isDisabled, isInvalid, onFocus, onBlur, ...props
}, ref) {
  const { theme, colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const { t } = useTranslation();
  const [focused, setFocused] = useState(false);
  const settings = useSettingsAppearance();
  const inSheet = useInSheet() || sheetStyle || settings;
  return <View style={[styles.container, inSheet && styles.sheet, focused && styles.focused, isInvalid && styles.invalid, containerStyle]}>
    <AppIcon name="search" size={21} color={colors.textSecondary} />
    <Input ref={ref} keyboardAppearance={theme} placeholderTextColor={colors.textDisabled}
      returnKeyType="search" autoCapitalize="none" autoCorrect={false}
      {...props} value={value} isDisabled={isDisabled} isInvalid={isInvalid} clearButtonMode={onClear ? 'never' : props.clearButtonMode}
      onFocus={event => { setFocused(true); onFocus?.(event); }}
      onBlur={event => { setFocused(false); onBlur?.(event); }}
      background={null} style={[styles.input, inSheet && styles.sheetInput, style]} />
    {onClear && Boolean(value?.length) && <ActionButton compact icon="x" appearance="plain"
      label={clearAccessibilityLabel ?? t('common.clearSearch')} disabled={isDisabled || props.editable === false} onPress={onClear} />}
  </View>;
});

export default SearchField;

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  container: { ...fieldSurface(colors), flexDirection: 'row', alignItems: 'center', gap: 8, paddingLeft: 16, paddingRight: 4 },
  // In a sheet, as Norish: a sand capsule with a hairline outline.
  sheet: { backgroundColor: colors.sand, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border, borderRadius: corners.pill, minHeight: 48 },
  sheetInput: { minHeight: 46, paddingVertical: 12, fontSize: 16 },
  focused: { borderColor: colors.outline },
  invalid: { borderColor: colors.error },
  input: { flex: 1, minWidth: 0, minHeight: 52, height: 'auto', paddingHorizontal: 0,
    paddingVertical: 14, borderWidth: 0, borderRadius: 0, backgroundColor: 'transparent',
    // HeroUI draws its own focus outline on iOS; the container already shows focus, so the
    // inner outline would appear as two thin vertical lines around the typed text.
    outlineWidth: 0, outlineColor: 'transparent',
    color: colors.textPrimary, fontSize: typography.size.md, boxShadow: 'none' },
});
