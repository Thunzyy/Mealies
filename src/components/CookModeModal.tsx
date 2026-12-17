import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Image, Keyboard, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View, useWindowDimensions, type ImageSourcePropType, type ScrollViewInstance } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { useKeepAwake } from 'expo-keep-awake';
import { useTranslation } from 'react-i18next';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import CataloguePhoto from './CataloguePhoto';
import ActionButton from './ActionButton';
import CloseButton from './CloseButton';
import CookPage from './CookPage';
import { useRoute } from '@react-navigation/native';
import { reviewAfterCompletion } from '../lib/storeReview';
import AppSheet from './AppSheet';
import CookTimerFloat, { initialTimerFloatPlace, type TimerFloatPlace } from './CookTimerFloat';
import StepPhoto from './StepPhoto';
import { AppAlert } from '../lib/appAlert';
import { formatCountdown, MAX_TIMER_SECONDS, type CookTimerSnapshot } from '../lib/countdown';
import { useCountdown } from '../hooks/useCountdown';
import { useCookActivity } from '../hooks/useCookActivity';
import { stepIngredientIndexes } from '../lib/stepIngredients';
import { formatLocalDate } from '../lib/dateFormat';
import { formatTimeText, parseMinutes } from '../lib/timeEstimate';
import { compactDuration } from '../lib/compactDuration';
import Animated from 'react-native-reanimated';
import { useCookReader } from '../hooks/useCookReader';
import { stepTextParts } from '../lib/stepTimers';
import { type ThemeColors, useThemedStyles, useTheme, corners, layout, typography } from '../theme';

export type { CookTimerSnapshot } from '../lib/countdown';

interface CookModeStep {
  title?: string;
  /** Step text without its photos. */
  text: string;
  /** Photo sources written in the step (Mealie asset or web image). */
  images?: string[];
  ingredientReferences?: { referenceId?: string | null }[] | null;
}

interface Props {
  visible: boolean;
  onClose: () => void;
  recipeName: string;
  /** Scopes the timer kept after the app closes and its alarm. */
  recipeId: string;
  /** Set by the confirmed "leave recipe" path: the timer and its alarm are dropped. */
  abandonTimerRef?: { current: boolean };
  steps: CookModeStep[];
  /** `food` is the structured food name, used only for whole-word matches in step text; `referenceId` matches Mealie's step links. */
  ingredientLines: { text: string; title?: string; food?: string; foodId?: string; referenceId?: string }[];
  image?: ImageSourcePropType;
  totalTime?: string | null;
  initialStep?: number;
  initialTimerOpen?: boolean;
  onTimerStateChange?: (snapshot: CookTimerSnapshot) => void;
  /** False while the recipe screen holding the timer status is not on screen. */
  statusShown?: boolean;
  /** Steps marked done, shared with the recipe screen's preparation list (local only). */
  doneSteps?: Set<number>;
  onSetStepDone?: (index: number, done: boolean) => void;
}

type Panel = 'steps' | 'ingredients' | 'timer';
type Timer = ReturnType<typeof useCountdown>;

/** The wrapper stays mounted: closing cooking mode keeps its timer, current
 * step and local checklist. */
export default function CookModeModal({ visible, initialStep, initialTimerOpen, onTimerStateChange, statusShown = true, recipeId, abandonTimerRef, ...props }: Props) {
  const timer = useCountdown(visible || statusShown);
  const [stepIndex, setStepIndex] = useState(0);
  const [startedAt, setStartedAt] = useState<number>();
  const [checked, setChecked] = useState<Set<string>>(() => new Set());
  const [panel, setPanel] = useState<Panel>('steps');
  const [timerLabel, setTimerLabel] = useState<string | null>(null);
  const [floatPlace, setFloatPlace] = useState<TimerFloatPlace>(initialTimerFloatPlace);
  useCookActivity({
    recipeId, recipeName: props.recipeName, visible, stepIndex: Math.max(0, Math.min(stepIndex, props.steps.length - 1)),
    steps: props.steps, timer: timer.state, timerLabel, restore: timer.restore, reset: timer.reset, setTimerLabel, abandonRef: abandonTimerRef,
  });
  const wasVisible = useRef(false);
  const route = useRoute();
  const finish = () => {
    setStartedAt(undefined);
    props.onClose();
    if (timer.state.status === 'idle') reviewAfterCompletion(route.key, () => !wasVisible.current);
  };

  useEffect(() => {
    if (visible && !wasVisible.current) {
      // A timer-only visit or a jump into the middle is not the start of a recipe.
      if (!initialTimerOpen && props.steps.length && (initialStep ?? stepIndex) === 0) {
        const now = Date.now();
        setStartedAt(previous => previous ?? now);
      }
      if (initialStep !== undefined && Number.isFinite(initialStep)) setStepIndex(Math.max(0, Math.min(props.steps.length - 1, Math.floor(initialStep))));
      setPanel(initialTimerOpen || props.steps.length === 0 ? 'timer' : 'steps');
    }
    wasVisible.current = visible;
  }, [visible, initialStep, initialTimerOpen, props.steps.length, stepIndex]);

  // While cooking mode covers the recipe, its status beside the steps is hidden: report only status
  // changes, so the recipe screen behind is not rendered again every second; closing reports the time left.
  const reportedSeconds = visible ? null : timer.remainingSeconds;
  const latestSeconds = useRef(timer.remainingSeconds);
  latestSeconds.current = timer.remainingSeconds;
  useEffect(() => {
    onTimerStateChange?.({ status: timer.state.status, remainingSeconds: reportedSeconds ?? latestSeconds.current });
  }, [timer.state.status, reportedSeconds, onTimerStateChange]);

  const toggleIngredient = (key: string) => setChecked(current => {
    const next = new Set(current);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    return next;
  });

  return <CookPage visible={visible} onClose={props.onClose}>
    <CookModeViewport>
      {visible && <CookModeContent {...props} startedAt={startedAt} onFinish={finish}
        timer={timer} timerLabel={timerLabel} setTimerLabel={setTimerLabel} panel={panel} setPanel={setPanel}
        floatPlace={floatPlace} setFloatPlace={setFloatPlace} stepIndex={Math.max(0, Math.min(stepIndex, props.steps.length - 1))} setStepIndex={setStepIndex}
        checked={checked} toggleIngredient={toggleIngredient} />}
    </CookModeViewport>
  </CookPage>;
}

/** Use the full-screen guide’s own safe area. */
function CookModeViewport({ children }: { children: React.ReactNode }) {
  const insets = useSafeAreaInsets();
  const styles = useThemedStyles(createStyles);
  return <View style={[styles.overlay, { paddingTop: insets.top, paddingBottom: insets.bottom,
    paddingLeft: insets.left, paddingRight: insets.right }]}>{children}</View>;
}

interface ContentProps extends Omit<Props, 'visible' | 'initialStep' | 'initialTimerOpen' | 'onTimerStateChange' | 'statusShown' | 'recipeId' | 'abandonTimerRef'> {
  startedAt?: number;
  onFinish: () => void;
  timer: Timer;
  timerLabel: string | null;
  setTimerLabel: (label: string | null) => void;
  panel: Panel;
  setPanel: (panel: Panel) => void;
  floatPlace: TimerFloatPlace;
  setFloatPlace: (place: TimerFloatPlace) => void;
  stepIndex: number;
  setStepIndex: (index: number) => void;
  checked: Set<string>;
  toggleIngredient: (key: string) => void;
}

// Wake lock belongs only to the visible body, never to the retained timer.
function CookModeContent({ onClose, onFinish, startedAt, recipeName, image, totalTime, steps, ingredientLines, onSetStepDone, timer, timerLabel, setTimerLabel, panel, setPanel, floatPlace, setFloatPlace, stepIndex, setStepIndex, checked, toggleIngredient }: ContentProps) {
  const styles = useThemedStyles(createStyles);
  const { t, i18n } = useTranslation();
  const stepScroll = useRef<ScrollViewInstance>(null);
  useKeepAwake();
  const { width } = useWindowDimensions();
  const duration = formatTimeText(totalTime);
  const minutes = parseMinutes(totalTime);
  const ready = startedAt && minutes && minutes > 0 ? new Date(startedAt + minutes * 60000) : null;
  const readyTime = ready && Number.isFinite(ready.getTime())
    ? formatLocalDate(ready, i18n.language, { hour: 'numeric', minute: '2-digit' }) : null;

  const step = steps[stepIndex];
  const following = steps[stepIndex + 1];
  const preceding = steps[stepIndex - 1];
  const [instructionHeight, setInstructionHeight] = useState(0);
  const timerActive = timer.state.status === 'running' || timer.state.status === 'paused';
  const [area, setArea] = useState({ width: 0, height: 0 });
  // Ingredients of the current step: Mealie's step links, else foods the step names.
  const stepIngredients = step ? stepIngredientIndexes(step, ingredientLines) : [];
  const [allIngredients, setAllIngredients] = useState(false);
  const scoped = !allIngredients && stepIngredients.length > 0;
  const shownIngredients = scoped ? stepIngredients : ingredientLines.map((_, index) => index);
  // A section title is carried to every line under it, so a step's lines keep their section.
  const sections = ingredientLines.reduce<(string | undefined)[]>((all, line, index) => [...all, line.title ?? (index > 0 ? all[index - 1] : undefined)], []);

  const ingredientKey = (line: Props['ingredientLines'][number], index: number) => `${index}:${line.title ?? ''}:${line.text}`;
  const checkedCount = shownIngredients.filter(index => checked.has(ingredientKey(ingredientLines[index], index))).length;
  const showIngredients = panel === 'ingredients';

  // A duration written in the step starts its timer; a running one is replaced only after a confirmation.
  const startStepTimer = (seconds: number, text: string) => {
    const label = `${t('cookMode.stepLabel', { count: stepIndex + 1 })} · ${text}`;
    const start = () => { timer.reset(); timer.start(seconds); setTimerLabel(label); };
    if (!timerActive) { start(); return; }
    AppAlert.alert(t('cookMode.replaceTimerTitle'), t('cookMode.replaceTimerMessage', { time: text }), [
      { text: t('common.cancel'), style: 'cancel' },
      { text: t('cookMode.replaceTimer'), onPress: start },
    ]);
  };

  const next = () => {
    onSetStepDone?.(stepIndex, true);
    if (stepIndex === steps.length - 1) onFinish(); else setStepIndex(stepIndex + 1);
  };

  const previous = () => setStepIndex(stepIndex - 1);
  const reader = useCookReader(stepIndex, steps.length, panel === 'steps', area.width, area.height, next, previous);
  const { scrollY } = reader;
  useEffect(() => {
    scrollY.value = 0;
    stepScroll.current?.scrollTo({ y: 0, animated: false });
  }, [stepIndex, panel, scrollY]);

  const preview = (item: CookModeStep | undefined, motion: typeof reader.before) => {
    if (!item || showIngredients || (reader.vertical && instructionHeight + 80 > area.height * 0.72)) return null;
    return <Animated.View pointerEvents="none" style={[styles.preview, motion]}
      accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Text style={styles.stepText} numberOfLines={reader.vertical ? 1 : 6}>{item.text || item.title}</Text>
    </Animated.View>;
  };

  return <View style={styles.container}>
    <View style={styles.topBar}>
      {image && <Image source={image} style={styles.recipeImage} accessible={false} />}
      <View style={styles.recipeInfo}>
        <Text style={styles.topTitle} numberOfLines={2} accessibilityRole="header">{recipeName}</Text>
        {duration && <Text style={styles.meta} accessibilityLabel={duration} numberOfLines={1}>{compactDuration(duration)}</Text>}
      </View>
      <CloseButton onPress={onClose} />
    </View>

    <View style={styles.content} onLayout={event => {
      const { width, height } = event.nativeEvent.layout;
      if (width !== area.width || height !== area.height) setArea({ width, height });
    }}>
    <View style={styles.viewport}>
      {preview(preceding, reader.before)}
      {preview(following, reader.after)}
      <Animated.View style={[styles.page, !showIngredients && reader.current]}>
        <GestureDetector gesture={Gesture.Simultaneous(Gesture.Native(), reader.pan)}>
          <ScrollView showsVerticalScrollIndicator={false} ref={stepScroll} bounces={false} overScrollMode="never"
            onContentSizeChange={(_, height) => { reader.contentHeight.value = height; }}
            onScroll={event => { scrollY.value = event.nativeEvent.contentOffset.y; }} scrollEventThrottle={16}
            style={styles.content} contentContainerStyle={[styles.contentBody, !showIngredients && styles.reader]}>
            {showIngredients ? <>
              {stepIngredients.length > 0 ? <View style={styles.scopeRow} accessibilityRole="tablist">
                {([false, true] as const).map(all => {
                  const active = all ? !scoped : scoped;
                  return <TouchableOpacity key={String(all)} style={[styles.scope, active && styles.scopeActive]} onPress={() => setAllIngredients(all)}
                    accessibilityRole="tab" accessibilityState={{ selected: active }}>
                    <Text style={[styles.scopeText, active && styles.scopeTextActive]}>
                      {all ? t('cookMode.ingredientsAll') : t('cookMode.ingredientsThisStep', { count: stepIndex + 1 })}
                    </Text>
                  </TouchableOpacity>;
                })}
              </View> : null}
              <Text style={styles.secondaryText}>{t('cookMode.ingredientProgress', { checked: checkedCount, total: shownIngredients.length })}</Text>
              <View style={styles.ingredientList}>
                {shownIngredients.map((index, position) => {
                  const line = ingredientLines[index];
                  const key = ingredientKey(line, index);
                  const selected = checked.has(key);
                  const section = sections[index];
                  const previous = position > 0 ? sections[shownIngredients[position - 1]] : undefined;
                  return <View key={key}>
                    {section && section !== previous ? <Text style={styles.ingredientSectionTitle}>{section}</Text> : null}
                    <TouchableOpacity accessibilityRole="checkbox" accessibilityLabel={line.text} accessibilityState={{ checked: selected }}
                      onPress={() => toggleIngredient(key)} style={styles.ingredientRow}>
                      <View style={[styles.checkbox, selected && styles.checkboxSelected]}>
                      </View>
                      <CataloguePhoto kind="food" name={line.food ?? line.text} foodId={line.foodId} size={48} />
                      <Text style={[styles.ingredientText, selected && styles.ingredientTextChecked]}>{line.text}</Text>
                    </TouchableOpacity>
                  </View>;
                })}
              </View>
            </> : step ? <View style={styles.instruction} onLayout={event => setInstructionHeight(event.nativeEvent.layout.height)}>
              {step.title ? <Text style={styles.sectionTitle}>{step.title}</Text> : null}
              {step.text ? <Text style={styles.stepText} accessibilityLiveRegion="polite">{stepTextParts(step.text).map((part, index) => {
                const seconds = part.seconds;
                return seconds === undefined ? part.text
                  : <Text key={index} style={styles.stepTimer} accessibilityRole="link" suppressHighlighting={false}
                    accessibilityLabel={t('cookMode.startTimerFor', { time: part.text })}
                    onPress={() => startStepTimer(seconds, part.text)}>{`\u00a0${part.text}\u00a0`}</Text>;
              })}</Text> : null}
              {(step.images ?? []).map((src, index) => <StepPhoto key={`${index}:${src}`} src={src}
                label={t('cookMode.stepPhoto', { count: stepIndex + 1 })} />)}
            </View> : <Text style={styles.emptyText}>{t('cookMode.noSteps')}</Text>}
          </ScrollView>
        </GestureDetector>
      </Animated.View>
    </View>
    {/* The running timer floats beside the step: it can be moved to either side and reduced to its ring. */}
    {timer.state.status !== 'idle' ? <CookTimerFloat bounds={area} place={floatPlace} onPlace={setFloatPlace}
      status={timer.state.status} remainingSeconds={timer.remainingSeconds}
      progress={timer.state.durationMs > 0 ? (timer.remainingSeconds * 1000) / timer.state.durationMs : 0}
      label={timerLabel ?? t('cookMode.timer')} onOpen={() => setPanel('timer')} onDismiss={timer.reset} /> : null}
    </View>

    <View style={[styles.footer, width < 350 && styles.narrowFooter]}>
      {showIngredients ? <ActionButton label={t('cookMode.backToSteps')} onPress={() => setPanel('steps')} /> : <>
        {step && <View>
          <View style={styles.progress}>
            <View style={styles.track}>
              <View style={[styles.fill, { width: `${100 * (stepIndex + 1) / steps.length}%` }]} />
            </View>
            {steps.map((_, index) => <TouchableOpacity key={index} style={styles.progressHit} onPress={() => setStepIndex(index)}
              accessibilityRole="button" accessibilityState={{ selected: index === stepIndex }}
              accessibilityLabel={t('cookMode.stepCounter', { current: index + 1, total: steps.length })} />)}
          </View>
          <View style={styles.progressInfo}>
            {readyTime && <Text style={[styles.meta, styles.ready]}>{t('cookMode.readyAround', { time: readyTime })}</Text>}
            <Text style={styles.meta} accessibilityLabel={t('cookMode.stepCounter', { current: stepIndex + 1, total: steps.length })}>
              {stepIndex + 1} / {steps.length}
            </Text>
          </View>
        </View>}
        <View style={styles.navRow}>
          <View style={styles.tools}>
            <ActionButton compact appearance="plain" icon={reader.vertical ? 'chevron-up' : 'chevron-left'} label={t('cookMode.prev')} disabled={stepIndex === 0}
              onPress={previous} />
            <ActionButton compact appearance="plain" icon="alarm" label={t(timerActive ? 'cookMode.openTimer' : 'cookMode.addTimer')}
              onPress={() => setPanel('timer')} />
            <ActionButton compact appearance="plain" icon="book" label={t('cookMode.ingredients')}
              onPress={() => setPanel('ingredients')} />
            <ActionButton compact appearance="plain" icon={reader.vertical ? 'arrow-left-right' : 'arrow-up-down'}
              label={t(reader.vertical ? 'cookMode.useClassic' : 'cookMode.useScroll')} onPress={reader.toggle} />
          </View>
          {step && <ActionButton primary style={styles.forward} label={t(stepIndex === steps.length - 1 ? 'cookMode.finish' : 'cookMode.next')} onPress={next} />}
        </View>
      </>}
    </View>

    {panel === 'timer' && <CookTimerPanel timer={timer} timerLabel={timerLabel}
      defaultLabel={t('cookMode.stepLabel', { count: stepIndex + 1 })}
      onStarted={label => { setTimerLabel(label); setPanel('steps'); }} onClose={() => setPanel('steps')} />}
  </View>;
}

function CookTimerPanel({ timer, timerLabel, defaultLabel, onStarted, onClose }: {
  timer: Timer;
  timerLabel: string | null;
  defaultLabel: string;
  onStarted: (label: string) => void;
  onClose: () => void;
}) {
  const styles = useThemedStyles(createStyles);
  const { colors } = useTheme();
  const { t } = useTranslation();
  const active = timer.state.status === 'running' || timer.state.status === 'paused';
  const [editingFrom, setEditingFrom] = useState<number | null>(null);
  const editing = active && editingFrom !== null;
  const controls = active && !editing;
  const [minutes, setMinutes] = useState(Math.floor(timer.state.durationMs / 60000));
  const [seconds, setSeconds] = useState(Math.round(timer.state.durationMs / 1000) % 60);
  const [label, setLabel] = useState(active ? timerLabel ?? defaultLabel : defaultLabel);
  const minuteValues = useMemo(() => Array.from(
    { length: Math.max(180, Math.floor(timer.state.durationMs / 60000)) + 1 }, (_, i) => i,
  ), [timer.state.durationMs]);
  const duration = minutes * 60 + seconds;
  const edit = () => {
    setEditingFrom(timer.remainingSeconds);
    setMinutes(Math.floor(timer.remainingSeconds / 60));
    setSeconds(timer.remainingSeconds % 60);
    setLabel(timerLabel ?? defaultLabel);
  };
  const save = () => {
    Keyboard.dismiss();
    if (!editing || duration !== editingFrom) {
      if (editing) timer.reset();
      timer.start(duration);
      if (timer.state.status === 'paused') timer.pause();
    }
    onStarted(label.trim() || defaultLabel);
  };
  const reset = () => AppAlert.alert(t('cookMode.resetTitle'), t('cookMode.resetMessage'), [
    { text: t('common.cancel'), style: 'cancel' },
    { text: t('cookMode.reset'), style: 'destructive', onPress: timer.reset },
  ]);
  const status = timer.state.status === 'paused' ? t('cookMode.timerPaused') : t('cookMode.timerRunning');
  return <AppSheet visible title={controls ? status : t(editing ? 'cookMode.editTimer' : 'cookMode.addTimer')}
    onClose={onClose} onBack={editing ? () => setEditingFrom(null) : undefined}
    secondary={controls ? [{ icon: 'pencil', label: t('cookMode.editTimer'), onPress: edit }] : undefined}
    confirm={controls ? undefined : { label: t(editing ? 'common.save' : 'cookMode.start'), disabled: duration <= 0 || duration > MAX_TIMER_SECONDS, onPress: save }}>
    {controls ? <View style={styles.timerBody}>
      <Text style={[styles.timerDigits, timer.remainingSeconds >= 3600 && styles.timerDigitsHours]}
        accessibilityLabel={t('cookMode.timeRemaining', { time: formatCountdown(timer.remainingSeconds) })}>{formatCountdown(timer.remainingSeconds)}</Text>
      {timerLabel && <Text style={styles.timerStatus}>{timerLabel}</Text>}
      <ActionButton primary label={t(timer.state.status === 'running' ? 'cookMode.pause' : 'cookMode.resume')}
        onPress={timer.state.status === 'running' ? timer.pause : timer.resume} />
      <ActionButton label={t('cookMode.reset')} onPress={reset} />
    </View> : <View style={styles.timerBody}>
      {timer.state.status === 'finished' && <Text style={styles.timerStatus} accessibilityLiveRegion="polite">{t('cookMode.timerFinished')}</Text>}
      <Text style={styles.fieldLabel}>{t('cookMode.duration')}</Text>
      <View style={styles.wheels}>
        <Wheel label={t('cookMode.minutes')} values={minuteValues} value={minutes} onChange={setMinutes} suffix="min" />
        <Wheel label={t('cookMode.seconds')} values={SECOND_VALUES} value={seconds} onChange={setSeconds} suffix="s" />
      </View>
      <Text style={styles.fieldLabel}>{t('cookMode.timerLabel')}</Text>
      <TextInput style={styles.labelInput} value={label} onChangeText={setLabel} placeholder={defaultLabel}
        placeholderTextColor={colors.textDisabled} accessibilityLabel={t('cookMode.timerLabel')} maxLength={40} returnKeyType="done" />
    </View>}
  </AppSheet>;
}

const SECOND_VALUES = Array.from({ length: 60 }, (_, i) => i);
const WHEEL_ROW = 44;
const WHEEL_ROWS = 5;

/** Scroll wheel snapping on rows; the centered row is the value. Adjustable for screen readers. */
function Wheel({ label, values, value, onChange, suffix }: { label: string; values: number[]; value: number; onChange: (value: number) => void; suffix: string }) {
  const styles = useThemedStyles(createStyles);
  const scroll = useRef<ScrollViewInstance>(null);
  const index = Math.max(0, values.indexOf(value));
  const settle = (y: number) => {
    const next = values[Math.max(0, Math.min(values.length - 1, Math.round(y / WHEEL_ROW)))];
    if (next !== value) onChange(next);
  };
  const step = (delta: number) => {
    const next = values[Math.max(0, Math.min(values.length - 1, index + delta))];
    onChange(next);
    scroll.current?.scrollTo({ y: values.indexOf(next) * WHEEL_ROW, animated: true });
  };
  return <View style={styles.wheel} accessible accessibilityRole="adjustable" accessibilityLabel={label}
    accessibilityValue={{ text: `${value} ${suffix}` }}
    accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
    onAccessibilityAction={event => step(event.nativeEvent.actionName === 'increment' ? 1 : -1)}>
    <View style={styles.wheelHighlight} pointerEvents="none" />
    <ScrollView ref={scroll} showsVerticalScrollIndicator={false} snapToInterval={WHEEL_ROW} decelerationRate="fast"
      nestedScrollEnabled contentOffset={{ x: 0, y: index * WHEEL_ROW }}
      contentContainerStyle={{ paddingVertical: WHEEL_ROW * Math.floor(WHEEL_ROWS / 2) }}
      onMomentumScrollEnd={event => settle(event.nativeEvent.contentOffset.y)}
      onScrollEndDrag={event => settle(event.nativeEvent.contentOffset.y)}>
      {values.map(item => <View key={item} style={styles.wheelRow}>
        <Text style={[styles.wheelText, item === value && styles.wheelTextActive]}>{item}</Text>
      </View>)}
    </ScrollView>
    <Text style={styles.wheelSuffix} pointerEvents="none">{suffix}</Text>
  </View>;
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  overlay: { flex: 1, backgroundColor: colors.background },
  container: { flex: 1, width: '100%', maxWidth: 680, alignSelf: 'center', paddingVertical: 10, backgroundColor: colors.background },
  recipeImage: { width: 48, height: 48, borderRadius: corners.image, backgroundColor: colors.surfaceElevated },
  timerBody: { gap: 14 },
  fieldLabel: { fontSize: typography.size.md, fontWeight: typography.weight.semibold, color: colors.textSecondary, marginBottom: -8 },
  wheels: { flexDirection: 'row', gap: 12, padding: 12, borderRadius: corners.card, backgroundColor: colors.surfaceElevated },
  wheel: { flex: 1, height: WHEEL_ROW * WHEEL_ROWS, justifyContent: 'center' },
  wheelHighlight: { position: 'absolute', left: 0, right: 0, top: WHEEL_ROW * Math.floor(WHEEL_ROWS / 2), height: WHEEL_ROW, borderRadius: 12, backgroundColor: colors.surface },
  wheelRow: { height: WHEEL_ROW, alignItems: 'center', justifyContent: 'center' },
  wheelText: { fontSize: typography.size.xl, color: colors.textSecondary, fontVariant: ['tabular-nums'] },
  wheelTextActive: { fontSize: typography.size.xxl, fontWeight: typography.weight.bold, color: colors.textPrimary },
  wheelSuffix: { position: 'absolute', right: 16, top: WHEEL_ROW * Math.floor(WHEEL_ROWS / 2), lineHeight: WHEEL_ROW, fontSize: typography.size.sm, color: colors.textSecondary },
  labelInput: { minHeight: 52, paddingHorizontal: 18, borderRadius: corners.pill, backgroundColor: colors.surfaceElevated, fontSize: typography.size.lg, color: colors.textPrimary },
  topBar: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: layout.screenInset, paddingBottom: 8 },
  recipeInfo: { flex: 1, gap: 3 },
  topTitle: { fontSize: 17, fontWeight: '600', color: colors.textPrimary },
  meta: { fontSize: 14, lineHeight: 19, color: colors.textSecondary, fontVariant: ['tabular-nums'] },
  navRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  tools: { flexDirection: 'row', backgroundColor: colors.thumb, borderRadius: corners.pill },
  forward: { flexGrow: 1, flexBasis: 88, paddingHorizontal: 8 },
  scopeRow: { flexDirection: 'row', alignSelf: 'flex-start', flexWrap: 'wrap', gap: 8 },
  scope: { minHeight: 44, paddingHorizontal: 16, justifyContent: 'center', borderRadius: corners.pill, borderWidth: 1, borderColor: colors.border },
  scopeActive: { backgroundColor: colors.primaryLight, borderColor: colors.outline, borderWidth: 2 },
  scopeText: { fontSize: typography.size.md, fontWeight: typography.weight.semibold, color: colors.textSecondary },
  scopeTextActive: { color: colors.accentText, fontWeight: typography.weight.bold },
  progress: { flexDirection: 'row', alignItems: 'center' },
  track: { position: 'absolute', width: '100%', height: 6, backgroundColor: colors.border, borderRadius: corners.pill },
  fill: { height: '100%', borderRadius: corners.pill, backgroundColor: colors.primary },
  progressHit: { flex: 1, minHeight: 44 },
  progressInfo: { flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 10 },
  ready: { flex: 1 },
  content: { flex: 1 },
  contentBody: { paddingHorizontal: layout.screenInset, paddingVertical: 16, gap: 16 },
  reader: { flexGrow: 1, justifyContent: 'center' },
  page: { flex: 1, transformOrigin: 'left center' },
  viewport: { flex: 1, overflow: 'hidden' },
  instruction: { gap: 16 },
  preview: { ...StyleSheet.absoluteFill, transformOrigin: 'left center', justifyContent: 'center', paddingHorizontal: layout.screenInset },
  sectionTitle: { fontSize: typography.cooking.section, fontWeight: typography.weight.bold, color: colors.textPrimary },
  stepText: { fontSize: 28, lineHeight: 42, fontWeight: '500', color: colors.textPrimary },
  // A duration in the step: a highlighted span that starts its timer.
  stepTimer: { fontWeight: typography.weight.bold, color: colors.accentText, backgroundColor: colors.primaryLight },
  secondaryText: { fontSize: typography.size.md, lineHeight: 22, color: colors.textSecondary },
  emptyText: { color: colors.textSecondary, fontSize: typography.size.lg, lineHeight: 26 },
  // Raised off the bottom edge so the step controls are easy to reach.
  footer: { gap: 14, paddingBottom: 10, paddingHorizontal: layout.screenInset },
  narrowFooter: { paddingHorizontal: 12 },
  ingredientList: { gap: 2 },
  ingredientSectionTitle: { fontSize: typography.size.lg, fontWeight: typography.weight.semibold, color: colors.textPrimary, paddingTop: 16, paddingBottom: 8 },
  ingredientRow: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 44 },
  checkbox: { width: 26, height: 26, marginTop: 2, borderWidth: 1.5, borderColor: colors.borderLight, borderRadius: corners.pill, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surface },
  checkboxSelected: { backgroundColor: colors.primary, borderColor: colors.outline },
  ingredientText: { flex: 1, fontSize: typography.size.lg, lineHeight: 26, color: colors.textPrimary },
  ingredientTextChecked: { color: colors.textSecondary, textDecorationLine: 'line-through' },
  timerStatus: { textAlign: 'center', fontSize: typography.size.lg, color: colors.textSecondary },
  timerDigits: { textAlign: 'center', fontSize: 56, fontVariant: ['tabular-nums'], fontWeight: typography.weight.semibold, letterSpacing: -1.5, color: colors.textPrimary },
  timerDigitsHours: { fontSize: 40 },
});
