import { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, StyleSheet, Text, View, type ViewInstance } from 'react-native';
import SafeKeyboardAvoidingView from './SafeKeyboardAvoidingView';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import { api, type ShoppingRequestScope } from '../lib/mealieApi';
import { blankRule, cookbookFields, mealRuleFields, fieldLabels, isDateField, operatorLabels, operatorsFor, type CookbookField, type CookbookRule } from '../lib/cookbookRules';
import { corners, layout, spacing, typography, useTheme, useThemedStyles, type ThemeColors } from '../theme';
import ActionButton from './ActionButton';
import CloseButton from './CloseButton';
import { Tick } from './controls/Checkmark';
import AppModal from './AppModal';
import DropdownMenu, { type DropdownOption } from './DropdownMenu';
import FormField from './FormField';
import SearchField from './SearchField';

type Option = { id: string; name: string };
async function getOptions(field: CookbookField, scope?: ShoppingRequestScope): Promise<Option[]> {
  if (field === 'id') return (await api.getRecipes({ perPage: -1 }, scope)).items;
  const sources = {
    'recipe_category.id': api.getCategories, 'tags.id': api.getTags, 'tools.id': api.getTools,
    'recipe_ingredient.food.id': (current?: ShoppingRequestScope) => api.getFoods(undefined, current), household_id: api.getCookbookHouseholds,
  };
  if (field === 'user_id') return (await api.getCookbookMembers(scope)).items.map(user => ({ id: user.id, name: user.fullName || user.username || user.id }));
  if (field === 'created_at' || field === 'updated_at' || field === 'last_made') return [];
  return (await sources[field](scope)).items.flatMap(item => item.id ? [{ id: item.id, name: item.name }] : []);
}

function Choice<K extends string>({ title, options, value, onChange }: {
  title: string; options: DropdownOption<K>[]; value: K; onChange: (key: K) => void;
}) {
  const anchor = useRef<ViewInstance>(null);
  const [open, setOpen] = useState(false);
  const label = options.find(option => option.key === value)?.label ?? value;
  return <View ref={anchor} collapsable={false}>
    <ActionButton label={label} accessibilityLabel={title + ' · ' + label} expanded={open} icon="chevron-down" onPress={() => setOpen(true)} />
    <DropdownMenu visible={open} anchor={anchor} title={title} matchAnchorWidth options={options} selected={value}
      onClose={() => setOpen(false)} onSelect={onChange} />
  </View>;
}

function OrganizerValues({ rule, load, onChange }: {
  rule: CookbookRule; load: (field: CookbookField) => Promise<Option[]>; onChange: (ids: string[]) => void;
}) {
  const { t } = useTranslation();
  const styles = useThemedStyles(makeStyles);
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [items, setItems] = useState<Option[]>([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [attempt, retry] = useState(0);
  useEffect(() => {
    let active = true;
    setItems([]); setFailed(false); setLoading(true);
    load(rule.field).then(result => { if (active) setItems(result); })
      .catch(() => { if (active) setFailed(true); }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [rule.field, load, attempt]);
  const nameById = new Map(items.map(item => [item.id, item.name]));
  const available = [...items, ...rule.values.filter(id => !nameById.has(id)).map(id => ({ id, name: id }))];
  const query = search.trim().toLocaleLowerCase();
  const title = rule.field === 'id' ? t('navigation.recipes') : t('cookbooks.rules.' + fieldLabels[rule.field]);
  return <>
    <ActionButton label={rule.values.length ? rule.values.map(id => nameById.get(id) ?? id).join(', ') : t('cookbooks.rules.select')}
      labelLines={2} icon="list" expanded={open} onPress={() => { setSearch(''); setOpen(true); }} />
    {open && <AppModal page transparent onRequestClose={() => setOpen(false)}>
      <SafeKeyboardAvoidingView behavior="padding" bottomInset={insets.bottom + spacing.md} style={[styles.picker, { paddingTop: insets.top + spacing.md }]}>
        <View style={styles.heading}><Text style={styles.title}>{title}</Text>
          <CloseButton onPress={() => setOpen(false)} /></View>
        <SearchField sheetStyle accessibilityLabel={t('cookbooks.rules.search')} placeholder={t('cookbooks.rules.search')}
          value={search} onChangeText={setSearch} onClear={() => setSearch('')} />
        {loading ? <ActivityIndicator color={colors.primary} /> : failed ? <ActionButton icon="refresh" label={t('common.retry')} onPress={() => retry(value => value + 1)} /> : null}
        <FlatList showsVerticalScrollIndicator={false} data={available.filter(item => item.name.toLocaleLowerCase().includes(query))} keyExtractor={item => item.id}
          keyboardShouldPersistTaps="handled" ListEmptyComponent={!loading && !failed ? <Text style={styles.note}>{t('cookbooks.rules.noValues')}</Text> : undefined}
          renderItem={({ item }) => {
            const selected = rule.values.includes(item.id);
            return <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: selected }} onPress={() =>
              onChange(selected ? rule.values.filter(id => id !== item.id) : [...rule.values, item.id])} style={styles.option}>
              <Text style={styles.optionLabel}>{item.name}</Text>
              <Tick selected={selected} />
            </Pressable>;
          }} />
        <ActionButton label={t('common.ok')} primary onPress={() => setOpen(false)} />
      </SafeKeyboardAvoidingView>
    </AppModal>}
  </>;
}

interface Props {
  rules: CookbookRule[] | null; raw: string; onChange: (rules: CookbookRule[]) => void; error?: string; includeLastMade?: boolean; scope?: ShoppingRequestScope;
}
export default function CookbookRuleEditor({ rules, raw, onChange, error, includeLastMade, scope }: Props) {
  const { t } = useTranslation();
  const styles = useThemedStyles(makeStyles);
  const nextKey = useRef(rules?.length ?? 0);
  const [advanced, setAdvanced] = useState(() => Boolean(rules?.some(rule => rule.left || rule.right)));
  const load = useMemo(() => {
    const cache = new Map<CookbookField, Promise<Option[]>>();
    return (field: CookbookField) => {
      const cached = cache.get(field);
      if (cached) return cached;
      const request = getOptions(field, scope).then(items => {
        if (scope && !scope.isCurrent()) throw new Error('Session changed');
        return items;
      }).catch(reason => { cache.delete(field); throw reason; });
      cache.set(field, request);
      return request;
    };
  }, [scope]);
  const tr = (key: string) => t('cookbooks.rules.' + key);
  if (!rules) return <View style={styles.section}><Text style={styles.title}>{tr('title')}</Text>
    <Text style={styles.note}>{tr('preserved')}</Text><Text selectable style={styles.note}>{raw}</Text>
    <ActionButton label={tr('replace')} icon="pencil" onPress={() => onChange([])} /></View>;
  const update = (key: number, changes: Partial<CookbookRule>) => onChange(rules.map(rule => rule.key === key ? { ...rule, ...changes } : rule));
  const move = (index: number, step: number) => {
    const ordered = [...rules];
    [ordered[index], ordered[index + step]] = [ordered[index + step], ordered[index]];
    onChange(ordered);
  };
  return <View style={styles.section}>
    <Text accessibilityRole="header" style={styles.title}>{tr('title')}</Text>
    {!rules.length && !includeLastMade && <Text style={styles.note}>{tr('unfiltered')}</Text>}
    {rules.map((rule, index) => <View key={rule.key} style={styles.rule}>
      <View style={styles.heading}><Text style={styles.number}>{t('cookbooks.rules.number', { number: index + 1 })}</Text>
        {rules.length > 1 && <>
          <ActionButton compact appearance="plain" icon="arrow-up" label={t('common.moveUp')} disabled={!index} onPress={() => move(index, -1)} />
          <ActionButton compact appearance="plain" icon="arrow-down" label={t('common.moveDown')} disabled={index === rules.length - 1} onPress={() => move(index, 1)} />
        </>}
        <ActionButton compact appearance="plain" icon="trash" label={t('common.remove')} onPress={() => onChange(rules.filter(entry => entry.key !== rule.key))} />
      </View>
      {index > 0 && <Choice title={tr('join')} options={(['AND', 'OR'] as const).map(key => ({ key, label: tr(key) }))}
        value={rule.join} onChange={join => update(rule.key, { join })} />}
      {advanced && <Choice title={tr('left')} value={rule.left} options={['', '(', '((', '((('].map(key => ({ key, label: key || tr('noLeft') }))}
        onChange={left => update(rule.key, { left })} />}
      <Choice title={tr('field')} options={(includeLastMade ? mealRuleFields : cookbookFields).map(key => ({ key, label: key === 'id' ? t('navigation.recipes') : key === 'last_made' ? t('householdAdmin.lastMade') : tr(fieldLabels[key]) }))} value={rule.field}
        onChange={field => update(rule.key, { field, operator: operatorsFor(field)[0], values: field === 'last_made' ? ['$NOW-30d'] : [] })} />
      <Choice title={tr('condition')} options={operatorsFor(rule.field).map(key => ({ key, label: rule.field === 'last_made' ? t(key === '<=' ? 'householdAdmin.older' : 'householdAdmin.newer') : tr(operatorLabels[key]) }))} value={rule.operator}
        onChange={operator => update(rule.key, { operator })} />
      {rule.field === 'last_made' ? <FormField label={t('householdAdmin.daysAgo')} keyboardType="number-pad"
        value={rule.values[0]?.match(/^\$NOW-(\d+)d$/)?.[1] ?? ''} onChangeText={value => update(rule.key, { values: value ? ['$NOW-' + value.replace(/\D/g, '') + 'd'] : [] })} /> :
        isDateField(rule.field) ? <FormField label={tr('date')} placeholder={tr('dateFormat')} autoCapitalize="none" autoCorrect={false}
        value={rule.values[0] ?? ''} onChangeText={value => update(rule.key, { values: [value] })} /> :
        <OrganizerValues key={rule.field} rule={rule} load={load} onChange={values => update(rule.key, { values })} />}
      {advanced && <Choice title={tr('right')} value={rule.right} options={['', ')', '))', ')))'].map(key => ({ key, label: key || tr('noRight') }))}
        onChange={right => update(rule.key, { right })} />}
    </View>)}
    {error && <Text accessibilityRole="alert" style={styles.error}>{error === 'invalidRelative' ? t('householdAdmin.invalidRelative') : tr(error)}</Text>}
    <View style={styles.actions}><ActionButton label={tr('add')} onPress={() => onChange([...rules, blankRule(nextKey.current++)])} />
      {!!rules.length && <ActionButton label={tr('advanced')} selected={advanced} icon="settings"
        onPress={() => setAdvanced(value => !value)} />}</View>
  </View>;
}
const makeStyles = (colors: ThemeColors) => StyleSheet.create({
  section: { gap: spacing.sm },
  title: { flexShrink: 1, fontSize: typography.size.lg, color: colors.textPrimary, fontWeight: typography.weight.bold },
  rule: { borderWidth: 1, borderColor: colors.border, borderRadius: corners.field, padding: spacing.md, gap: spacing.sm },
  number: { flex: 1, color: colors.accentText, fontWeight: typography.weight.semibold },
  heading: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  note: { fontSize: typography.size.md, color: colors.textSecondary },
  error: { fontSize: typography.size.sm, color: colors.error },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  picker: { flex: 1, backgroundColor: colors.surface, gap: spacing.md, paddingHorizontal: layout.screenInset },
  option: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: layout.touchTarget,
    paddingVertical: spacing.sm, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
  optionLabel: { flex: 1, fontSize: typography.size.md, color: colors.textPrimary },
});
