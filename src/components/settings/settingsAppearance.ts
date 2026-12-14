import { createContext, useContext } from 'react';
import { StyleSheet } from 'react-native';
import type { ThemeColors } from '../../theme';

// FormDialog renders through a portal, so each settings page provides this locally.
export const SettingsAppearance = createContext(false);
export const useSettingsAppearance = () => useContext(SettingsAppearance);

export const settingsSurfaces = (colors: ThemeColors) => StyleSheet.create({
  card: { backgroundColor: colors.surface, borderRadius: 22, borderWidth: 0, boxShadow: 'none' },
  label: { paddingHorizontal: 8, color: colors.textSecondary, fontSize: 14, fontWeight: '600' },
});
