import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import ActionButton from '../ActionButton';
import FormField from '../FormField';
import { corners, spacing, typography, useThemedStyles, type ThemeColors } from '../../theme';
import { useDataText } from './DataText';

export function DataPicker({ label, options, value, onChange, optional = false }: {
  label: string; options: { id: string; name: string }[]; value: string; onChange: (id: string) => void; optional?: boolean;
}) {
  const t = useDataText();
  const styles = useThemedStyles(dataStyles);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(0);
  const filtered = options.filter(row => row.name.toLocaleLowerCase().includes(query.toLocaleLowerCase()));
  const chosen = options.find(row => row.id === value);
  function choose(id: string) { onChange(id); setOpen(false); }
  return <View style={styles.stack}>
    <Text style={styles.heading}>{label}</Text>
    <ActionButton label={chosen?.name || t.choose} accessibilityLabel={label + ' · ' + (chosen?.name || t.choose)}
      icon="chevron-down" expanded={open} onPress={() => { setQuery(''); setPage(0); setOpen(!open); }} />
    {open && <>
      {options.length > 10 && <FormField label={t.search} value={query} onChangeText={text => { setQuery(text); setPage(0); }} />}
      {optional && <ActionButton label={t.none} selected={!value} onPress={() => choose('')} />}
      {filtered.slice(page * 15, page * 15 + 15).map(item => <ActionButton key={item.id} label={item.name}
        selected={item.id === value} onPress={() => choose(item.id)} />)}
      {!filtered.length && <Text style={styles.text}>{t.empty}</Text>}
      <DataPager page={page} total={filtered.length} onChange={setPage} />
    </>}
  </View>;
}

export function DataPager({ page, total, onChange }: { page: number; total: number; onChange: (page: number) => void }) {
  const t = useDataText();
  const styles = useThemedStyles(dataStyles);
  if (total <= 15) return null;
  const pages = Math.ceil(total / 15);
  return <View style={styles.line}>
    <ActionButton compact label={t.prev} icon="chevron-left" disabled={!page} onPress={() => onChange(page - 1)} />
    <Text style={styles.text}>{page + 1} / {pages}</Text>
    <ActionButton compact label={t.next} icon="chevron-right" disabled={page + 1 >= pages} onPress={() => onChange(page + 1)} />
  </View>;
}

export const dataStyles = (colors: ThemeColors) => StyleSheet.create({
  stack: { gap: spacing.sm }, line: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm },
  spread: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
  heading: { color: colors.textPrimary, fontSize: typography.size.md, fontWeight: typography.weight.semibold },
  text: { color: colors.textSecondary, fontSize: typography.size.sm }, error: { color: colors.error, fontSize: typography.size.md },
  colorChip: { width: 40, height: 20, borderRadius: 5, borderWidth: 1, borderColor: colors.border },
  // Selected cards get a check and a stronger border, never color alone.
  checkbox: { width: 26, height: 26, borderRadius: corners.pill, borderWidth: 1.5, borderColor: colors.border,
    alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surface },
  checkboxChecked: { backgroundColor: colors.primary, borderColor: colors.outline },
  cardChecked: { borderWidth: 2, borderColor: colors.outline, backgroundColor: colors.primaryLight },
  listHeader: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
  toolbar: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  cardRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 44 },
  cardTitle: { flex: 1, minWidth: 0, color: colors.textPrimary, fontSize: typography.size.md, fontWeight: typography.weight.semibold },
  // Pinned selection actions: the count and select-all on one line, the actions sharing the width below.
  selectionBar: { gap: spacing.sm, paddingTop: spacing.sm, borderTopWidth: 1, borderTopColor: colors.border },
  selectionActions: { flexDirection: 'row', gap: spacing.sm },
  selectionAction: { flex: 1 },
});
