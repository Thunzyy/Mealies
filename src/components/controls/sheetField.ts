// Adapted from Norish (https://github.com/norish-recipes/norish), apps/mobile/src/components/sheet-input.tsx,
// licensed under the GNU AGPL-3.0. Changes: the field's look only, as React Native styles read from the theme;
// FormField applies it inside a sheet (the `InSheet` context), beside SearchField's own sand capsule.
import { StyleSheet } from 'react-native';
import { corners, type ThemeColors } from '../../theme';

/** The sheets' one field: the sand fill, a 48 pt capsule with a hairline, no ring, shadow or focus outline;
 * several lines round it to a card instead. */
export const createSheetFieldStyles = (colors: ThemeColors) => StyleSheet.create({
  field: {
    backgroundColor: colors.sand, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border,
    borderRadius: corners.pill, minHeight: 48, paddingHorizontal: 16, paddingVertical: 0, fontSize: 16, boxShadow: 'none',
  },
  textArea: {
    backgroundColor: colors.sand, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border,
    borderRadius: 22, paddingHorizontal: 16, paddingVertical: 14, fontSize: 16, lineHeight: 23, boxShadow: 'none',
  },
});
