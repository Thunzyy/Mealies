import { useCallback, useState } from 'react';
import { Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { AppAlert } from '../../lib/appAlert';
import { compileRules, readRules, type CookbookRule } from '../../lib/cookbookRules';
import type { ShoppingRequestScope } from '../../lib/mealieApi';
import { loadMealRules, removeMealRule, saveMealRule } from '../../lib/settings/householdAdmin';
import { dayNames, ruleDays, ruleMeals, type MealRule, type RuleInput } from '../../lib/settings/householdModels';
import { useThemedStyles } from '../../theme';
import type { UserProfile } from '../../types';
import ActionButton from '../ActionButton';
import AppCard from '../AppCard';
import CookbookRuleEditor from '../CookbookRuleEditor';
import FormDialog from '../FormDialog';
import { householdStyles, HouseholdChoice, HouseholdLoadState, HouseholdResult, useHouseholdResource, useHouseholdWrite } from './HouseholdControls';

interface Props { scope: ShoppingRequestScope; user: UserProfile; onClose: () => void }

export default function HouseholdMealRules({ scope, user, onClose }: Props) {
  const { t, i18n } = useTranslation();
  const styles = useThemedStyles(householdStyles);
  const { groupId, householdId } = user;
  const load = useCallback(() => loadMealRules({ groupId, householdId }, scope), [scope, groupId, householdId]);
  const data = useHouseholdResource(scope, load, 'mealRules');
  const write = useHouseholdWrite(scope);
  const [edit, setEdit] = useState<{ rule: MealRule | null; input: RuleInput; filters: CookbookRule[] | null; filtersChanged: boolean }>();
  const [expanded, setExpanded] = useState('');
  const dayLabel = (day: MealRule['day']) => day === 'unset' ? t('householdAdmin.anyDay')
    : new Intl.DateTimeFormat(i18n.language, { weekday: 'long', timeZone: 'UTC' }).format(Date.UTC(2026, 1, 1 + dayNames.indexOf(day)));
  const mealLabel = (meal: MealRule['entryType']) => meal === 'unset' ? t('householdAdmin.anyMeal') : t('mealPlan.mealTypes.' + meal);
  const title = (rule: MealRule) => dayLabel(rule.day) + ' · ' + mealLabel(rule.entryType);
  const reload = () => { setEdit(undefined); write.clear(); data.reload(); };
  const openEditor = (rule: MealRule | null) => {
    write.clear();
    setEdit({ rule, input: rule ? { day: rule.day, entryType: rule.entryType, queryFilterString: rule.queryFilterString }
      : { day: 'unset', entryType: 'unset', queryFilterString: '' }, filters: rule ? readRules(rule, true) : [], filtersChanged: false });
  };
  const compiled = compileRules(edit?.filters ?? []);
  const expression = edit?.filtersChanged ? compiled.query : edit?.input.queryFilterString ?? '';
  const changed = edit && (!edit.rule || edit.input.day !== edit.rule.day || edit.input.entryType !== edit.rule.entryType || expression !== edit.rule.queryFilterString);
  const save = () => {
    if (!edit || !changed || !expression || (edit.filtersChanged && compiled.error)) return;
    void write.run(() => saveMealRule(user, edit.rule, { ...edit.input, queryFilterString: expression }, scope), rule => {
      data.setValue(previous => edit.rule ? previous?.map(item => item.id === rule.id ? rule : item) : [...(previous ?? []), rule]);
      setEdit(undefined);
    });
  };
  const remove = (rule: MealRule) => AppAlert.alert(t('householdAdmin.deleteRule'), t('householdAdmin.deleteRulePrompt', { name: title(rule) }), [
    { text: t('common.cancel'), style: 'cancel' },
    { text: t('common.remove'), style: 'destructive', onPress: () => { void write.run(() => removeMealRule(user, rule, scope), () => {
      data.setValue(previous => previous?.filter(item => item.id !== rule.id));
    }); } },
  ]);
  return <FormDialog nativePickers visible page title={t(!edit ? 'householdAdmin.rules' : edit.rule ? 'householdAdmin.editRule' : 'householdAdmin.newRule')}
    busy={write.busy} onClose={() => { if (edit) { setEdit(undefined); write.clear(); } else onClose(); }}
    footer={edit ? <ActionButton primary label={t(edit.rule ? 'householdAdmin.apply' : 'householdAdmin.newRule')} loading={write.busy}
      disabled={!changed || !expression.trim() || Boolean(edit.filtersChanged && compiled.error) || write.failed} onPress={save} /> : undefined}>
    {!data.value ? <HouseholdLoadState failed={data.failed} onRetry={reload} /> : edit ? <>
      <HouseholdChoice label={t('householdAdmin.ruleDay')} value={edit.input.day} options={ruleDays.map(key => ({ key, label: dayLabel(key) }))}
        disabled={write.busy} onChange={day => setEdit({ ...edit, input: { ...edit.input, day } })} />
      <HouseholdChoice label={t('householdAdmin.ruleMeal')} value={edit.input.entryType} options={ruleMeals.map(key => ({ key, label: mealLabel(key) }))}
        disabled={write.busy} onChange={entryType => setEdit({ ...edit, input: { ...edit.input, entryType } })} />
      <View pointerEvents={write.busy ? 'none' : 'auto'}>
        <CookbookRuleEditor includeLastMade scope={scope} rules={edit.filters} raw={edit.input.queryFilterString}
          onChange={filters => setEdit({ ...edit, filtersChanged: true, filters })} error={edit.filtersChanged ? compiled.error : undefined} />
      </View>
      {!expression.trim() && <Text style={styles.note}>{t('householdAdmin.filterRequired')}</Text>}
    </> : <>
      <ActionButton label={t('householdAdmin.newRule')} disabled={write.busy} onPress={() => openEditor(null)} />
      {!data.value.length && <Text style={styles.note}>{t('householdAdmin.emptyRules')}</Text>}
      {data.value.map(rule => <AppCard key={rule.id} style={styles.card}>
        <Text style={styles.title}>{title(rule)}</Text>
        <ActionButton label={t('householdAdmin.viewFilter')} appearance="plain" expanded={expanded === rule.id}
          onPress={() => setExpanded(old => old === rule.id ? '' : rule.id)} />
        {expanded === rule.id && <Text selectable style={styles.note}>{rule.queryFilterString}</Text>}
        <View style={styles.actions}>
          <ActionButton icon="pencil" label={t('householdAdmin.editRule')} disabled={write.busy} onPress={() => openEditor(rule)} />
          <ActionButton icon="trash" label={t('householdAdmin.deleteRule')} tone="danger" disabled={write.busy} onPress={() => remove(rule)} />
        </View>
      </AppCard>)}
    </>}
    <HouseholdResult saved={write.saved} failed={write.failed} reload={reload} />
  </FormDialog>;
}
