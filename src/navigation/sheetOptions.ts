import { Platform } from 'react-native';
import { isGlassEffectAPIAvailable, isLiquidGlassAvailable } from 'expo-glass-effect';
import type { NativeStackNavigationOptions } from '@react-navigation/native-stack';
import { corners, type ThemeColors } from '../theme';

/** iOS 26 floats a sheet above the home indicator; older iOS attaches it to the screen's bottom. */
export const sheetFloats = Platform.OS === 'ios' && isLiquidGlassAvailable() && isGlassEffectAPIAvailable();

/** A list sheet opens at this share of the screen and drags up to its full height. */
export const EXPANDING_DETENTS = [0.62, 1];

/**
 * Every sheet in the app, as in Norish: a native form sheet exactly as tall as its content (UIKit's
 * form sheet, Material's bottom sheet), resizing when its content changes, dragged down to close.
 * A list sheet (`expand`) opens part way and drags up to the top. Its colour is the app theme's
 * surface; Android's native sheet stays transparent under the app's own floating card.
 */
export function sheetOptions(colors: ThemeColors, expand = false): NativeStackNavigationOptions {
  return {
    headerShown: false,
    presentation: 'formSheet',
    animation: 'default',
    sheetAllowedDetents: expand ? EXPANDING_DETENTS : 'fitToContents',
    sheetInitialDetentIndex: 0,
    sheetExpandsWhenScrolledToEdge: expand,
    // The grabber says a list sheet drags up; a fitted sheet has nowhere to go.
    sheetGrabberVisible: expand,
    sheetCornerRadius: corners.modal,
    contentStyle: { backgroundColor: Platform.OS === 'android' ? 'transparent' : colors.surface },
  };
}
