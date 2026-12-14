import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Keyboard, Pressable, ScrollView, StyleSheet, Text, View, type ScrollViewInstance } from 'react-native';
import { useReducedMotion } from '../../hooks/useReducedMotion';
import { useTranslation } from 'react-i18next';
import { useNutritionGoals } from '../../hooks/useNutritionGoals';
import { useTodayPlannedNutrition } from '../../hooks/useTodayPlannedNutrition';
import { useWeightLog } from '../../hooks/useWeightLog';
import { AppAlert } from '../../lib/appAlert';
import { formatCivilDate } from '../../lib/civilDate';
import {
  ACTIVITY_LEVELS, BODY_LIMITS, SEXES, defaultRate, ratesFor, suggestGoals, targetDate, weightDirection,
  type ActivityLevel, type BodyProfile, type Sex, type WeightRate,
} from '../../lib/goalCalculator';
import { GOAL_OBJECTIVES, hasNutritionGoals, parseGoalInput, type GoalObjective, type GoalTargets, type NutritionGoals } from '../../lib/nutritionGoals';
import { withWeighIn } from '../../lib/weightLog';
import { PLANNING_KEYS, type PlanningNutrientKey } from '../../lib/planningNutrition';
import { mealieNutritionFields } from '../../lib/recipeNutrition';
import { corners, layout, spacing, typography, useTheme, useThemedStyles, type ThemeColors } from '../../theme';
import ActionButton from '../ActionButton';
import AppCard from '../AppCard';
import AppIcon, { type AppIconName } from '../AppIcon';
import FormDialog from '../FormDialog';
import FormField from '../FormField';
import NutritionGoalsToday from '../NutritionGoalsToday';
import ValueWheel, { WHEEL_ROW, WHEEL_VISIBLE } from '../ValueWheel';
import { HouseholdToggle } from './HouseholdControls';

type Drafts = Record<PlanningNutrientKey, string>;
type GoalField = Extract<typeof mealieNutritionFields[number], { key: PlanningNutrientKey }>;
const fields = mealieNutritionFields.filter((field): field is GoalField => PLANNING_KEYS.some(key => key === field.key));
const objectiveIcons = { maintain: 'scale', loss: 'trending-down', cut: 'target', gain: 'dumbbell' } satisfies Record<GoalObjective, AppIconName>;
const activityIcons = { sedentary: 'armchair', light: 'footprints', moderate: 'bike', active: 'dumbbell', veryActive: 'activity' } satisfies Record<ActivityLevel, AppIconName>;
type Step = 'objective' | 'body' | 'activity' | 'target' | 'result';
type Measure = 'birthYear' | 'height' | 'weight';
const range = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, index) => from + index);
const YEARS = range(BODY_LIMITS.birthYear.min + 30, BODY_LIMITS.birthYear.max);
const HEIGHTS = range(BODY_LIMITS.heightCm.min, BODY_LIMITS.heightCm.max);
const KILOS = range(BODY_LIMITS.weightKg.min, BODY_LIMITS.weightKg.max);
const TENTHS = range(0, 9);
// Where the wheels start before the user turns them.
const WHEEL_START = { birthYear: 1990, heightCm: 170, weightKg: 70 };
const sexIcons = { female: 'venus', male: 'mars' } satisfies Record<Sex, AppIconName>;

const text = (value?: number) => value == null ? '' : String(value);
const toDrafts = (targets: GoalTargets) => ({
  calories: text(targets.calories), proteinContent: text(targets.proteinContent),
  carbohydrateContent: text(targets.carbohydrateContent), fatContent: text(targets.fatContent),
}) satisfies Drafts;
/** A number within bounds, or undefined; `valid` is false only for something typed that is not one. */
function bounded(input: string, min: number, max: number) {
  const parsed = parseGoalInput(input);
  if (!parsed.valid) return { valid: false };
  if (parsed.value == null) return { valid: true };
  return parsed.value >= min && parsed.value <= max ? { valid: true, value: parsed.value } : { valid: false };
}

/**
 * Settings → Nutrition goals. The first time, a short guided setup (objective, you, activity, target,
 * result) like common nutrition apps; afterwards, one page with the same sections to adjust. Daily
 * values are suggested from the body profile and can be replaced by the user's own.
 */
export default function NutritionGoalsSettings({ onClose }: { onClose: () => void }) {
  const { t, i18n } = useTranslation();
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const { goals, loaded, save } = useNutritionGoals();
  const { entries: weighIns, loaded: weighInsLoaded, update: updateWeighIns } = useWeightLog();
  const today = useTodayPlannedNutrition(true);
  const [objective, setObjective] = useState<GoalObjective>(goals.objective);
  const [sex, setSex] = useState<Sex | undefined>(goals.body.sex);
  const [activity, setActivity] = useState<ActivityLevel | undefined>(goals.body.activity);
  const [birthYear, setBirthYear] = useState(text(goals.body.birthYear));
  const [height, setHeight] = useState(text(goals.body.heightCm));
  const [weight, setWeight] = useState(text(goals.body.weightKg));
  const [targetWeight, setTargetWeight] = useState(text(goals.targetWeightKg));
  const [rate, setRate] = useState<WeightRate>(goals.rate);
  const [custom, setCustom] = useState(goals.mode === 'custom');
  const [drafts, setDrafts] = useState<Drafts>(() => toDrafts(goals.targets));
  const [balanceRandom, setBalanceRandom] = useState(goals.balanceRandom);
  const [doublePortions, setDoublePortions] = useState(goals.doublePortions);
  const [saving, setSaving] = useState(false);
  // The stored goals arrive after the first render: start the form from them once.
  const [started, setStarted] = useState(false);
  const [guided, setGuided] = useState(false);
  const [step, setStep] = useState(0);
  const [pageWidth, setPageWidth] = useState(0);
  const [openMeasure, setOpenMeasure] = useState<Measure | null>(null);
  const pager = useRef<ScrollViewInstance>(null);
  // The page a Continue tap asked for; it may not be laid out yet when the option was just chosen.
  const pendingPage = useRef<number | null>(null);
  const reducedMotion = useReducedMotion();
  useEffect(() => {
    if (!loaded || !weighInsLoaded || started) return;
    setObjective(goals.objective); setSex(goals.body.sex); setActivity(goals.body.activity);
    setBirthYear(text(goals.body.birthYear)); setHeight(text(goals.body.heightCm)); setWeight(text(goals.body.weightKg));
    setTargetWeight(text(goals.targetWeightKg)); setRate(goals.rate); setCustom(goals.mode === 'custom');
    setDrafts(toDrafts(goals.targets)); setBalanceRandom(goals.balanceRandom); setDoublePortions(goals.doublePortions);
    // The wheels always show a value: an empty profile starts from common values the user turns from.
    if (goals.body.birthYear == null) setBirthYear(String(WHEEL_START.birthYear));
    if (goals.body.heightCm == null) setHeight(String(WHEEL_START.heightCm));
    // A weight already logged in Weight tracking is the starting weight.
    if (goals.body.weightKg == null) setWeight(String(weighIns.at(-1)?.kg ?? WHEEL_START.weightKg));
    setGuided(!hasNutritionGoals(goals)); setStarted(true);
  }, [loaded, weighInsLoaded, started, goals, weighIns]);

  const year = bounded(birthYear, BODY_LIMITS.birthYear.min, BODY_LIMITS.birthYear.max);
  const heightCm = bounded(height, BODY_LIMITS.heightCm.min, BODY_LIMITS.heightCm.max);
  const weightKg = bounded(weight, BODY_LIMITS.weightKg.min, BODY_LIMITS.weightKg.max);
  const target = bounded(targetWeight, BODY_LIMITS.weightKg.min, BODY_LIMITS.weightKg.max);
  const direction = weightDirection(objective);
  const changing = direction !== 'none';
  const gaining = direction === 'up';
  // The target lies below the current weight when losing, above it when gaining.
  const targetBelow = target.value == null || weightKg.value == null || (gaining ? target.value > weightKg.value : target.value < weightKg.value);
  const chooseObjective = (key: GoalObjective) => {
    // Loss and gain offer different paces: switching direction starts from the recommended one.
    if (weightDirection(key) !== direction || !ratesFor(key).some(value => value === rate)) setRate(defaultRate(key));
    setObjective(key);
  };
  const body: BodyProfile = { sex, activity, birthYear: year.value, heightCm: heightCm.value, weightKg: weightKg.value };
  const plan = suggestGoals({ objective, body, targetWeightKg: changing ? target.value : undefined, rate });
  const parsed = PLANNING_KEYS.map(key => [key, parseGoalInput(drafts[key])] as const);
  const customValid = parsed.every(([, result]) => result.valid) && parsed.some(([, result]) => result.value != null);
  const targets: GoalTargets = custom
    ? Object.fromEntries(parsed.flatMap(([key, result]) => result.value == null ? [] : [[key, result.value]]))
    : plan ? { calories: plan.calories, proteinContent: plan.proteinContent, carbohydrateContent: plan.carbohydrateContent, fatContent: plan.fatContent } : {};
  const profileValid = year.valid && heightCm.valid && weightKg.valid;
  const bodyValid = profileValid && target.valid && targetBelow;
  const next: NutritionGoals = {
    objective, balanceRandom, doublePortions, body: Object.fromEntries(Object.entries(body).filter(([, value]) => value != null)),
    targetWeightKg: changing ? target.value : undefined, rate, mode: custom ? 'custom' : 'computed',
    targets, savedOn: formatCivilDate(new Date()),
  };
  // The random week's defaults: balancing, and, while it is on, doubling a meal when that helps.
  const randomToggles = <AppCard>
    <HouseholdToggle label={t('nutritionGoals.balanceRandom')} checked={balanceRandom} disabled={saving}
      onChange={() => setBalanceRandom(value => !value)} />
    {balanceRandom && <HouseholdToggle label={t('nutritionGoals.doublePortions')} checked={doublePortions} disabled={saving}
      onChange={() => setDoublePortions(value => !value)} />}
  </AppCard>;
  const canSave = started && bodyValid && (custom ? customValid : plan != null);
  const arrival = plan?.weeks != null ? targetDate(plan.weeks) : undefined;
  const number = (value: number, digits = 1) => new Intl.NumberFormat(i18n.language, { maximumFractionDigits: digits }).format(value);

  const steps: Step[] = ['objective', 'body', 'activity', ...(changing ? ['target' as const] : []), 'result'];
  const stepValid = {
    objective: true,
    body: sex != null && year.value != null && heightCm.value != null && weightKg.value != null && profileValid,
    activity: activity != null,
    target: target.value != null && targetBelow,
    result: canSave,
  } satisfies Record<Step, boolean>;

  const write = async (value: NutritionGoals) => {
    if (saving) return;
    setSaving(true);
    const saved = await save(value);
    // The weight entered here is today's weigh-in: Weight tracking starts from it without asking again.
    const kg = value.body.weightKg;
    if (saved && kg != null && (kg !== goals.body.weightKg || weighIns.length === 0)) {
      await updateWeighIns(previous => withWeighIn(previous, { date: formatCivilDate(new Date()), kg }));
    }
    setSaving(false);
    if (!saved) { AppAlert.alert(t('common.error'), t('settings.preferencesSaveError')); return; }
    onClose();
  };
  const chooseCustom = (value: boolean) => {
    // Typing one's own values starts from the suggestion, never from empty fields.
    if (value && plan && PLANNING_KEYS.every(key => !drafts[key].trim())) setDrafts(toDrafts(targets));
    setCustom(value);
  };

  // Selected options keep a thicker border and a filled icon: the state never relies on color alone.
  const option = <K extends string>(key: K, selected: boolean, onPress: () => void, icon: AppIconName, title: string, description?: string) =>
    <Pressable key={key} accessibilityRole="radio" accessibilityState={{ checked: selected, disabled: saving }} disabled={saving}
      accessibilityLabel={[title, description].filter(Boolean).join(', ')} onPress={onPress}
      style={({ pressed }) => [styles.option, selected && styles.optionSelected, pressed && styles.pressed]}>
      <View style={[styles.optionIcon, selected && styles.optionIconSelected]}>
        <AppIcon name={icon} size={22} color={selected ? colors.textInverse : colors.accentIcon} />
      </View>
      <View style={styles.optionCopy}>
        <Text style={[styles.optionTitle, selected && styles.optionTitleSelected]}>{title}</Text>
        {description ? <Text style={styles.note}>{description}</Text> : null}
      </View>
    </Pressable>;
  const section = (title: string, children: ReactNode, hint?: string) => <View style={styles.section}>
    <Text accessibilityRole="header" style={styles.heading}>{title}</Text>
    {hint ? <Text style={styles.note}>{hint}</Text> : null}
    {children}
  </View>;

  const objectiveSection = section(t('nutritionGoals.steps.objective'), <View style={styles.options}>
    {GOAL_OBJECTIVES.map(key => option(key, objective === key, () => chooseObjective(key), objectiveIcons[key],
      t(`nutritionGoals.objectives.${key}`)))}
  </View>);
  const weightValue = weightKg.value ?? WHEEL_START.weightKg;
  const kilos = Math.floor(weightValue);
  const tenths = Math.round((weightValue - kilos) * 10) % 10;
  const setWeightParts = (whole: number, tenth: number) => setWeight(tenth ? `${whole}.${tenth}` : String(whole));
  const number1 = (value: number) => new Intl.NumberFormat(i18n.language, { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(value);
  const measures = [
    { key: 'birthYear', label: t('nutritionGoals.birthYear'), value: String(year.value ?? WHEEL_START.birthYear), wheel: <ValueWheel values={YEARS}
      value={year.value ?? WHEEL_START.birthYear} width={96} label={t('nutritionGoals.birthYear')} onChange={value => setBirthYear(String(value))} /> },
    { key: 'height', label: t('nutritionGoals.height'), value: `${heightCm.value ?? WHEEL_START.heightCm} cm`, wheel: <ValueWheel values={HEIGHTS}
      value={heightCm.value ?? WHEEL_START.heightCm} width={96} label={t('nutritionGoals.height')} onChange={value => setHeight(String(value))} /> },
    { key: 'weight', label: t('nutritionGoals.weight'), value: `${number1(weightValue)} kg`, wheel: <View style={styles.weightWheels}>
      <ValueWheel values={KILOS} value={kilos} width={64} label={t('nutritionGoals.weight')} onChange={value => setWeightParts(value, tenths)} />
      <Text style={styles.wheelComma} importantForAccessibility="no" accessibilityElementsHidden>,</Text>
      <ValueWheel values={TENTHS} value={tenths} width={40} label={t('nutritionGoals.weightTenths')} onChange={value => setWeightParts(kilos, value)} />
    </View> },
  ] satisfies { key: Measure; label: string; value: string; wheel: ReactNode }[];
  const bodySection = section(t('nutritionGoals.steps.body'), <>
    <View style={styles.sexRow}>
      {SEXES.map(key => {
        const selected = sex === key;
        return <Pressable key={key} accessibilityRole="radio" accessibilityState={{ checked: selected, disabled: saving }} disabled={saving}
          accessibilityLabel={t(`nutritionGoals.sex.${key}`)} onPress={() => setSex(key)}
          style={({ pressed }) => [styles.sexTile, selected && styles.optionSelected, pressed && styles.pressed]}>
          <AppIcon name={sexIcons[key]} size={22} color={colors.accentIcon} />
          <Text style={[styles.optionTitle, selected && styles.optionTitleSelected]}>{t(`nutritionGoals.sex.${key}`)}</Text>
        </Pressable>;
      })}
    </View>
    <AppCard variant="grouped">
      {/* Each measure shows its value; its wheel opens under it on a tap, one at a time. */}
      {measures.map((item, index) => {
        const open = openMeasure === item.key;
        return <View key={item.key} style={index > 0 && styles.measureDivider}>
          <Pressable accessibilityRole="button" accessibilityState={{ expanded: open, disabled: saving }} disabled={saving}
            accessibilityLabel={`${item.label}, ${item.value}`} onPress={() => { Keyboard.dismiss(); setOpenMeasure(open ? null : item.key); }}
            style={({ pressed }) => [styles.measureRow, pressed && styles.pressed]}>
            <Text style={styles.measureLabel}>{item.label}</Text>
            <Text style={[styles.measureValue, open && styles.optionTitleSelected]}>{item.value}</Text>
            <AppIcon name={open ? 'chevron-up' : 'chevron-down'} size={18} color={colors.textSecondary} />
          </Pressable>
          {open && <View style={styles.wheels}>
            <View pointerEvents="none" style={styles.wheelBand} />
            {item.wheel}
          </View>}
        </View>;
      })}
    </AppCard>
  </>);
  const activitySection = section(t('nutritionGoals.steps.activity'), <View style={styles.options}>
    {ACTIVITY_LEVELS.map(key => option(key, activity === key, () => setActivity(key), activityIcons[key],
      t(`nutritionGoals.activity.${key}`), t(`nutritionGoals.activityHints.${key}`)))}
  </View>);
  const rateLabel = (value: WeightRate) => t(`nutritionGoals.${gaining ? 'gainRates' : 'rates'}.${Math.round(value * 100)}`);
  const targetSection = changing ? section(t('nutritionGoals.steps.target'), <>
    <FormField label={t('nutritionGoals.targetWeight')} value={targetWeight} onChangeText={setTargetWeight}
      keyboardType="decimal-pad" isInvalid={!target.valid || !targetBelow} isDisabled={saving} placeholder={weightKg.value ? String(Math.round(weightKg.value * (gaining ? 1.05 : 0.92))) : gaining ? '80' : '70'} />
    {!targetBelow && <Text accessibilityRole="alert" style={styles.error}>{t(gaining ? 'nutritionGoals.targetBelowForGain' : 'nutritionGoals.targetAbove')}</Text>}
    <Text style={styles.label}>{t('nutritionGoals.pace')}</Text>
    <View style={styles.rates}>
      {ratesFor(objective).map(value => {
        const selected = rate === value;
        const kg = weightKg.value != null ? number(weightKg.value * value / 100, 2) : undefined;
        return <Pressable key={value} accessibilityRole="radio" accessibilityState={{ checked: selected, disabled: saving }} disabled={saving}
          accessibilityLabel={[rateLabel(value), `${number(value, 2)} %`, kg ? t('nutritionGoals.perWeek', { value: kg }) : ''].filter(Boolean).join(', ')}
          onPress={() => setRate(value)} style={({ pressed }) => [styles.rate, selected && styles.optionSelected, pressed && styles.pressed]}>
          <Text style={[styles.rateTitle, selected && styles.optionTitleSelected]}>{rateLabel(value)}</Text>
          <Text style={styles.rateValue}>{number(value, 2)} %</Text>
          {kg && <Text style={styles.note}>{t('nutritionGoals.perWeek', { value: kg })}</Text>}
        </Pressable>;
      })}
    </View>
    {arrival && plan?.weeks != null && <View style={styles.eta}>
      <AppIcon name="calendar" size={20} color={colors.accentIcon} />
      <Text style={styles.etaText}>{t('nutritionGoals.summary.arrival', { count: plan.weeks,
        date: arrival.toLocaleDateString(i18n.language, { day: 'numeric', month: 'long', year: 'numeric' }) })}</Text>
    </View>}
    {!gaining && rate === 1 && <Text style={styles.warning}>{t('nutritionGoals.fastWarning')}</Text>}
    {gaining && rate === 0.5 && <Text style={styles.warning}>{t('nutritionGoals.gainFastWarning')}</Text>}
  </>) : null;
  // The same card as the profile: today's planning against the goals being edited, then the path.
  const summary = <AppCard>
    <NutritionGoalsToday targets={targets} today={today}
      weight={weightKg.value != null ? { current: weightKg.value, target: changing ? target.value : undefined, weeks: plan?.weeks, arrival,
        startedOn: weighIns[0] ? new Date(`${weighIns[0].date}T12:00:00`) : undefined } : undefined} />
  </AppCard>;
  const valuesSection = section(t('nutritionGoals.steps.result'), <>
    {Object.keys(targets).length > 0 ? summary : <Text style={styles.note}>{t('nutritionGoals.completeProfile')}</Text>}
    {plan?.floored && !custom && <Text style={styles.warning}>{t('nutritionGoals.flooredWarning')}</Text>}
    <HouseholdToggle label={t('nutritionGoals.custom')} checked={custom} disabled={saving} onChange={() => chooseCustom(!custom)} />
    {custom && <>
      <View style={styles.grid}>
        {fields.map(field => <View key={field.key} style={styles.cellHalf}>
          <FormField label={`${t(`recipeDetail.${field.label}`)} (${field.unit})`} value={drafts[field.key]} isDisabled={saving}
            isInvalid={!parseGoalInput(drafts[field.key]).valid} keyboardType="decimal-pad" placeholder={t('nutritionGoals.none')}
            onChangeText={value => setDrafts(previous => ({ ...previous, [field.key]: value }))} />
        </View>)}
      </View>
      {!customValid && <Text accessibilityRole="alert" style={styles.error}>{t('nutritionGoals.invalid')}</Text>}
    </>}
  </>);

  if (guided) {
    // Swiping right shows the previous step under the finger, swiping left the next one; the pager
    // only holds the steps already reachable, so it never runs past a step that is not filled in.
    const firstIncomplete = steps.findIndex(item => !stepValid[item]);
    const reachable = firstIncomplete === -1 ? steps.length - 1 : firstIncomplete;
    const shownStep = Math.min(step, reachable);
    const last = shownStep >= steps.length - 1;
    const scrollPager = (index: number) => pager.current?.scrollTo({ x: index * pageWidth, animated: !reducedMotion });
    const goTo = (index: number) => {
      // A value typed on an earlier step must not leave the keyboard over the next one.
      Keyboard.dismiss();
      const target = Math.max(0, Math.min(index, reachable));
      pendingPage.current = target;
      setStep(target);
      scrollPager(target);
    };
    const pages = {
      objective: objectiveSection, body: bodySection, activity: activitySection, target: targetSection,
      result: <>{valuesSection}{randomToggles}</>,
    } satisfies Record<Step, ReactNode>;
    return <FormDialog visible page showClose title={t('nutritionGoals.title')} busy={saving} onClose={onClose} contentScroll={false}
      swipeBack={shownStep === 0} onBack={shownStep > 0 ? () => goTo(shownStep - 1) : undefined}
      footer={<ActionButton primary label={last ? t('nutritionGoals.save') : t('nutritionGoals.continue')}
        loading={saving} disabled={!stepValid[steps[shownStep]]}
        onPress={() => { if (last) void write(next); else goTo(shownStep + 1); }} />}>
      <View style={styles.progress} accessible accessibilityLabel={t('nutritionGoals.stepOf', { step: shownStep + 1, total: steps.length })}>
        <Text style={styles.note}>{t('nutritionGoals.stepOf', { step: shownStep + 1, total: steps.length })}</Text>
        <View style={styles.segments} importantForAccessibility="no-hide-descendants">
          {steps.map((item, index) => <View key={item} style={[styles.segment, index <= shownStep && styles.segmentDone]} />)}
        </View>
      </View>
      <View style={styles.pagerFrame} onLayout={event => setPageWidth(event.nativeEvent.layout.width)}>
        {pageWidth > 0 && <ScrollView ref={pager} horizontal pagingEnabled showsHorizontalScrollIndicator={false} showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled" style={styles.pager}
          onScrollBeginDrag={() => { pendingPage.current = null; Keyboard.dismiss(); }}
          onContentSizeChange={width => {
            // The asked page arrived after the tap: finish the move instead of needing a second tap.
            if (pendingPage.current != null) {
              if (width >= (pendingPage.current + 1) * pageWidth - 1) scrollPager(pendingPage.current);
            } else if (width < (step + 1) * pageWidth - 1) {
              // A later step stopped being reachable: show the step to fix instead of an empty page.
              setStep(shownStep);
              scrollPager(shownStep);
            }
          }}
          onMomentumScrollEnd={event => {
            const page = Math.round(event.nativeEvent.contentOffset.x / pageWidth);
            // A move cut short by a page not laid out yet must not pull the step back.
            if (pendingPage.current != null && page !== pendingPage.current) return;
            pendingPage.current = null;
            setStep(page);
          }}>
          {steps.slice(0, reachable + 1).map(item => <ScrollView key={item} style={{ width: pageWidth }} showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled" contentContainerStyle={styles.stepPage}>
            {pages[item]}
          </ScrollView>)}
        </ScrollView>}
      </View>
    </FormDialog>;
  }

  return <FormDialog visible page title={t('nutritionGoals.title')} busy={saving} onClose={onClose}
    footer={<ActionButton primary label={t('nutritionGoals.save')} loading={saving} disabled={!canSave}
      onPress={() => { void write(next); }} />}>
    {Object.keys(targets).length > 0 && summary}
    {plan?.floored && !custom && <Text style={styles.warning}>{t('nutritionGoals.flooredWarning')}</Text>}
    {objectiveSection}
    {bodySection}
    {activitySection}
    {targetSection}
    {section(t('nutritionGoals.dailyValues'), <>
      <HouseholdToggle label={t('nutritionGoals.custom')} checked={custom} disabled={saving} onChange={() => chooseCustom(!custom)} />
      {custom ? <>
        <View style={styles.grid}>
          {fields.map(field => <View key={field.key} style={styles.cellHalf}>
            <FormField label={`${t(`recipeDetail.${field.label}`)} (${field.unit})`} value={drafts[field.key]} isDisabled={saving}
              isInvalid={!parseGoalInput(drafts[field.key]).valid} keyboardType="decimal-pad" placeholder={t('nutritionGoals.none')}
              onChangeText={value => setDrafts(previous => ({ ...previous, [field.key]: value }))} />
          </View>)}
        </View>
        {!customValid && <Text accessibilityRole="alert" style={styles.error}>{t('nutritionGoals.invalid')}</Text>}
      </> : !plan && <Text style={styles.note}>{t('nutritionGoals.completeProfile')}</Text>}
    </>)}
    {randomToggles}
    {hasNutritionGoals(goals) && <ActionButton label={t('nutritionGoals.clear')} icon="trash" tone="danger" disabled={saving}
      onPress={() => AppAlert.alert(t('nutritionGoals.clear'), t('nutritionGoals.clearPrompt'), [
        { text: t('common.cancel'), style: 'cancel' },
        { text: t('nutritionGoals.clear'), style: 'destructive', onPress: () => { void write({ ...goals, targets: {} }); } },
      ])} />}
  </FormDialog>;
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  section: { gap: spacing.sm },
  heading: { color: colors.textPrimary, fontSize: typography.size.xl, fontWeight: typography.weight.bold, marginBottom: spacing.xs },
  label: { color: colors.textPrimary, fontSize: typography.size.md, fontWeight: typography.weight.semibold, marginTop: spacing.xs },
  note: { color: colors.textSecondary, fontSize: typography.size.sm, lineHeight: 20 },
  error: { color: colors.error, fontSize: typography.size.sm, lineHeight: 20 },
  warning: { color: colors.warning, fontSize: typography.size.sm, lineHeight: 20 },
  options: { gap: spacing.sm },
  // Selected options get a check, a stronger border and a filled icon, never color alone.
  option: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: layout.touchTarget + 16, padding: 12,
    borderRadius: corners.field, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  optionSelected: { borderWidth: 2, borderColor: colors.outline, backgroundColor: colors.primaryLight },
  optionIcon: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.primaryLight },
  optionIconSelected: { backgroundColor: colors.primary },
  optionCopy: { flex: 1, minWidth: 0, gap: 2 },
  optionTitle: { color: colors.textPrimary, fontSize: typography.size.md, fontWeight: typography.weight.semibold },
  optionTitleSelected: { color: colors.accentText },
  pressed: { opacity: 0.7 },
  sexRow: { flexDirection: 'row', gap: spacing.sm },
  sexTile: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.sm, minHeight: layout.touchTarget + 8,
    paddingHorizontal: spacing.md, borderRadius: corners.field, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  measureRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: layout.touchTarget + 8, paddingHorizontal: layout.cardPadding },
  measureDivider: { borderTopWidth: 1, borderTopColor: colors.border },
  measureLabel: { flex: 1, color: colors.textPrimary, fontSize: typography.size.md },
  measureValue: { color: colors.textPrimary, fontSize: typography.size.md, fontWeight: typography.weight.semibold, fontVariant: ['tabular-nums'] },
  wheels: { flexDirection: 'row', justifyContent: 'center', height: WHEEL_ROW * WHEEL_VISIBLE, marginHorizontal: layout.cardPadding, marginBottom: spacing.sm },
  // The highlighted middle row is the chosen value.
  wheelBand: { position: 'absolute', left: 0, right: 0, top: WHEEL_ROW * Math.floor(WHEEL_VISIBLE / 2), height: WHEEL_ROW,
    borderRadius: corners.field, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.background },
  weightWheels: { flexDirection: 'row', alignItems: 'center' },
  wheelComma: { width: 10, textAlign: 'center', fontSize: typography.size.lg, fontWeight: typography.weight.bold, color: colors.textPrimary },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  cellHalf: { flexBasis: '47%', flexGrow: 1 },
  rates: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  rate: { flexBasis: '47%', flexGrow: 1, minHeight: layout.touchTarget + 24, padding: 12, gap: 2,
    borderRadius: corners.field, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  rateTitle: { color: colors.textPrimary, fontSize: typography.size.md, fontWeight: typography.weight.semibold },
  rateValue: { color: colors.textPrimary, fontSize: typography.size.sm, fontVariant: ['tabular-nums'] },
  eta: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, padding: 12, borderRadius: corners.field, backgroundColor: colors.primaryLight },
  etaText: { flex: 1, color: colors.textPrimary, fontSize: typography.size.md, fontWeight: typography.weight.medium },
  progress: { gap: spacing.xs, paddingBottom: spacing.sm },
  pagerFrame: { flex: 1, minHeight: 0, marginHorizontal: -20 },
  pager: { flex: 1 },
  stepPage: { gap: spacing.md, paddingHorizontal: 20, paddingBottom: spacing.md },
  segments: { flexDirection: 'row', gap: 6 },
  segment: { flex: 1, height: 6, borderRadius: 3, backgroundColor: colors.border },
  segmentDone: { backgroundColor: colors.primary },
});
