// Adapted from Norish (https://github.com/norish-recipes/norish), apps/mobile/src/components/section.tsx,
// licensed under the GNU AGPL-3.0. Changes: theme spacing through StyleSheet and an optional Lucide
// glyph before the heading, as the Filters sheet names each section.
import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import type { AppIconName } from '../AppIcon';
import { SectionLabel } from './SectionLabel';

/** The heading's height: the Filters sheet's fixed one, or dense to its text or its control. */
const HEADING_HEIGHT = { regular: 26, text: 16, control: 32 };

/** A small heading, an optional control beside it, then what it heads: a Filters sheet section.
 * `dense` sets the heading's height to its text (or its control). */
export function Section({ title, icon, trailing, dense = false, children }: {
  title: string;
  icon?: AppIconName;
  trailing?: ReactNode;
  dense?: boolean;
  children?: ReactNode;
}) {
  const minHeight = HEADING_HEIGHT[!dense ? 'regular' : trailing ? 'control' : 'text'];
  return <View style={styles.section}>
    <View style={[styles.heading, { minHeight }]}>
      <SectionLabel icon={icon}>{title}</SectionLabel>
      {trailing}
    </View>
    {children}
  </View>;
}

const styles = StyleSheet.create({
  section: { gap: 8 },
  heading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
});
