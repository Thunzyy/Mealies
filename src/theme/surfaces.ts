import type { TextStyle, ViewStyle } from 'react-native';
import type { ThemeColors } from './palettes';
import { layout, corners, typography } from './tokens';

/** Semantic surfaces never add margins, padding, or a flex layout. */
export function cardSurface(colors: ThemeColors): ViewStyle {
  return {
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: corners.card,
    boxShadow: [{ offsetX: 0, offsetY: 2, blurRadius: 8, color: colors.shadow }],
  };
}

export function fieldSurface(colors: ThemeColors): ViewStyle {
  return {
    backgroundColor: colors.surface,
    borderColor: colors.borderLight,
    borderWidth: 1,
    borderRadius: corners.field,
    minHeight: layout.touchTarget,
  };
}

export function groupedRow(colors: ThemeColors): ViewStyle {
  return { minHeight: layout.touchTarget, borderBottomWidth: 1, borderBottomColor: colors.border };
}

export function modalSurface(colors: ThemeColors): ViewStyle {
  return { ...cardSurface(colors), borderRadius: corners.modal };
}

export function screenTitle(colors: ThemeColors): TextStyle {
  return {
    color: colors.textPrimary, fontSize: typography.size.display,
    fontWeight: typography.weight.bold, letterSpacing: -0.7, lineHeight: 38,
  };
}

/** A raised button or segment thumb: the thumb colour and a soft shadow, no outline (as in Norish). */
export function thumbSurface(colors: ThemeColors): ViewStyle {
  return { backgroundColor: colors.thumb, borderWidth: 0, boxShadow: [{ offsetX: 0, offsetY: 1, blurRadius: 3, color: colors.shadow }] };
}
