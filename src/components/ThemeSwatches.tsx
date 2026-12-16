import { Pressable, StyleSheet, Text, View } from 'react-native';
import AppIcon from './AppIcon';
import { CardRow } from './controls/Card';
import { type ThemeColors, useTheme, useThemedStyles, layout, spacing } from '../theme';

interface Swatch<T extends string> { id: T; name: string; color: string }

interface Props<T extends string> {
  label: string;
  options: Swatch<T>[];
  selected: T;
  expanded: boolean;
  first?: boolean;
  onToggle: () => void;
  disabled?: boolean;
  onSelect: (id: T) => void;
}

/** A row of color presets: the selected tone has a ring and a visible name. */
export default function ThemeSwatches<T extends string>({ label, options, selected, expanded, first, onToggle, disabled, onSelect }: Props<T>) {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const current = options.find(option => option.id === selected);
  return <>
    <CardRow first={first} label={label} hint={current?.name} onPress={onToggle} chevron={false}
      accessibilityState={{ expanded }} accessibilityLabel={[label, current?.name].join(', ')}>
      <View style={[styles.swatch, { backgroundColor: current?.color }]} />
      <AppIcon name={expanded ? 'chevron-up' : 'chevron-down'} size={17} color={colors.textSecondary} />
    </CardRow>
    {expanded && <View style={styles.row} accessibilityRole="radiogroup" accessibilityLabel={label}>
      {options.map(option => {
        const active = option.id === selected;
        if (option.id === 'auto') return <Pressable key={option.id} disabled={disabled}
          accessibilityRole="radio" accessibilityState={{ checked: active, disabled }}
          style={[styles.inherit, active && styles.follow]} onPress={() => { if (!active) onSelect(option.id); }}>
          <Text style={active ? styles.selectedLabel : styles.label}>{option.name}</Text>
        </Pressable>;
        return <Pressable key={option.id} disabled={disabled} onPress={() => { if (!active) onSelect(option.id); }}
          accessibilityRole="radio" accessibilityLabel={option.name} accessibilityState={{ checked: active, disabled }}
          style={[styles.ring, active && { borderColor: colors.textPrimary }]}>
          <View style={[styles.swatch, { backgroundColor: option.color }]} />
        </Pressable>;
      })}
    </View>}
  </>;
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', paddingHorizontal: spacing.md, paddingBottom: spacing.sm, gap: 4 },
  inherit: { alignItems: 'center', justifyContent: 'center', borderRadius: 24, minHeight: layout.touchTarget,
    paddingHorizontal: spacing.md, backgroundColor: colors.thumb, maxWidth: '100%' },
  follow: { borderWidth: 2, borderColor: colors.outline, backgroundColor: colors.primaryLight },
  label: { color: colors.textPrimary },
  selectedLabel: { color: colors.accentText, fontWeight: '600' },
  ring: { width: layout.touchTarget, height: layout.touchTarget, borderRadius: layout.touchTarget / 2, borderWidth: 2,
    borderColor: 'transparent', alignItems: 'center', justifyContent: 'center' },
  swatch: { width: 32, height: 32, borderRadius: 16, borderWidth: 1, borderColor: colors.borderLight,
    alignItems: 'center', justifyContent: 'center' },
});
