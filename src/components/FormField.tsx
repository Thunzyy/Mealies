import { useSettingsAppearance, settingsSurfaces } from './settings/settingsAppearance';
import { forwardRef, useState, type ComponentProps, type ReactNode } from 'react';
import { Input } from 'heroui-native/input';
import { Label } from 'heroui-native/label';
import { TextField } from 'heroui-native/text-field';
import { StyleSheet, Text, View, type TextInputInstance } from 'react-native';
import { useInSheet } from './sheetContext';
import { createSheetFieldStyles } from './controls/sheetField';
import { fieldSurface, useTheme, type ThemeColors, useThemedStyles, typography } from '../theme';

type Props = ComponentProps<typeof Input> & {
  label: string;
  /** An icon drawn inside the field, before the text. */
  leading?: ReactNode;
  /** Beside the label, such as a help button. */
  labelAccessory?: ReactNode;
  /** A message under the field; the field's border turns to the error colour while it is shown. */
  error?: string | null;
};

const FormField = forwardRef<TextInputInstance, Props>(function FormField({ label, leading, labelAccessory, error, style, isDisabled, isInvalid: invalid, onFocus, onBlur, ...props }, ref) {
  const { theme, colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const sheet = useThemedStyles(createSheetFieldStyles);
  // In a sheet, Norish's sand capsule (a card for several lines), with no focus ring.
  const settings = useSettingsAppearance();
  const surfaces = useThemedStyles(settingsSurfaces);
  const inSheet = useInSheet() || settings;
  const [focused, setFocused] = useState(false);
  const isInvalid = invalid || Boolean(error);
  const input = <Input ref={ref} keyboardAppearance={theme} placeholderTextColor={colors.textDisabled} {...props}
    isDisabled={isDisabled} isInvalid={isInvalid} accessibilityLabel={props.accessibilityLabel ?? label}
    onFocus={event => { setFocused(true); onFocus?.(event); }}
    onBlur={event => { setFocused(false); onBlur?.(event); }}
    style={[styles.input, inSheet ? (props.multiline ? sheet.textArea : sheet.field) : focused && styles.focused,
      leading ? styles.withLeading : null, isInvalid && styles.invalid, style]} />;
  return <TextField isDisabled={isDisabled} isInvalid={isInvalid}>
    {labelAccessory ? <View style={styles.labelRow}>
      <Label><Label.Text style={[styles.label, settings && surfaces.label]}>{label}</Label.Text></Label>
      {labelAccessory}
    </View> : <Label><Label.Text style={[styles.label, settings && surfaces.label]}>{label}</Label.Text></Label>}
    {leading ? <View>
      {input}
      <View style={styles.leading} pointerEvents="none">{leading}</View>
    </View> : input}
    {error ? <Text style={styles.error} accessibilityRole="alert" accessibilityLiveRegion="polite">{error}</Text> : null}
  </TextField>;
});

export default FormField;

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  label: { fontSize: typography.size.sm, fontWeight: typography.weight.medium, color: colors.textSecondary },
  input: { ...fieldSurface(colors), minHeight: 52, height: 'auto', paddingHorizontal: 16, paddingVertical: 14,
    fontSize: typography.size.md, color: colors.textPrimary, boxShadow: 'none' },
  labelRow: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 20 },
  error: { fontSize: typography.size.sm, lineHeight: 20, color: colors.error, paddingLeft: 4 },
  withLeading: { paddingLeft: 52 },
  leading: { position: 'absolute', left: 16, top: 0, bottom: 0, justifyContent: 'center' },
  focused: { borderColor: colors.outline },
  invalid: { borderColor: colors.error },
});
