import { useSettingsAppearance, settingsSurfaces } from './settings/settingsAppearance';
import { forwardRef } from 'react';
import { StyleSheet, type ViewProps, type ViewInstance } from 'react-native';
import { Card } from 'heroui-native/card';
import { cardSurface, layout, useThemedStyles, type ThemeColors } from '../theme';

export interface AppCardProps extends ViewProps {
  /** Inset is denser, flat omits depth, grouped delegates padding to its rows. */
  variant?: 'default' | 'inset' | 'flat' | 'grouped';
}

/** Shared content shell. Callers own placement, margins and their inner layout. */
const AppCard = forwardRef<ViewInstance, AppCardProps>(function AppCard({ variant = 'default', style, ...props }, ref) {
  const styles = useThemedStyles(createStyles);
  const settings = useSettingsAppearance();
  const surfaces = useThemedStyles(settingsSurfaces);
  return <Card ref={ref} {...props} className="shadow-none" background={null}
    style={[styles.card, variant === 'inset' && styles.inset, variant === 'flat' && styles.flat,
      variant === 'grouped' && styles.grouped, settings && surfaces.card, style]} />;
});

export default AppCard;

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  card: { ...cardSurface(colors), padding: layout.cardPadding, overflow: 'visible' },
  inset: { padding: 12 },
  flat: { boxShadow: 'none' },
  grouped: { padding: 0, overflow: 'hidden' },
});
