import { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View, type ViewInstance } from 'react-native';
import { SwitchTrack } from '../controls/Switch';
import { useTranslation } from 'react-i18next';
import type { ShoppingRequestScope } from '../../lib/mealieApi';
import DelayedSpinner from '../DelayedSpinner';
import { readSessionCache, sessionCacheKey, writeSessionCache } from '../../lib/sessionCache';
import { layout, spacing, typography, useThemedStyles, type ThemeColors } from '../../theme';
import ActionButton from '../ActionButton';
import SettingsRow from './SettingsRow';
import { Card, CardRow } from '../controls/Card';
import DropdownMenu, { type DropdownOption } from '../DropdownMenu';

export const householdStyles = (colors: ThemeColors) => StyleSheet.create({
  memberHeader: { padding: layout.cardPadding },
  memberEdit: { marginHorizontal: layout.cardPadding, marginBottom: layout.cardPadding },
  section: { gap: layout.cardGap }, card: { gap: spacing.sm },
  row: { flexDirection: 'row', alignItems: 'center', minHeight: layout.touchTarget, gap: spacing.sm },
  text: { color: colors.textPrimary, fontSize: typography.size.md, flexShrink: 1 },
  note: { color: colors.textSecondary, fontSize: typography.size.sm, lineHeight: 20 },
  title: { color: colors.textPrimary, fontSize: typography.size.lg, fontWeight: typography.weight.semibold },
  copy: { flex: 1, minWidth: 0, gap: spacing.xs },
  result: { color: colors.accentText, fontSize: typography.size.md },
  error: { color: colors.error, fontSize: typography.size.md },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
});

export function SettingsToggle({ first, label, hint, checked, onChange, disabled, pending }: {
  first?: boolean; label: string; hint?: string; checked: boolean; onChange: () => void; disabled?: boolean; pending?: boolean;
}) {
  return <CardRow first={first} label={label} hint={hint} chevron={false} disabled={disabled || pending} busy={pending}
    accessibilityRole="switch" accessibilityState={{ checked }} onPress={onChange}>
    <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <SwitchTrack on={checked} disabled={disabled && !pending} />
    </View>
  </CardRow>;
}

export function HouseholdToggle({ label, checked, onChange, disabled }: {
  label: string; checked: boolean; onChange: () => void; disabled?: boolean;
}) {
  const styles = useThemedStyles(householdStyles);
  return <Pressable accessibilityRole="switch" accessibilityLabel={label} accessibilityState={{ checked, disabled }}
    disabled={disabled} onPress={onChange} style={styles.row}>
    <View style={styles.copy}><Text style={styles.text}>{label}</Text></View>
    <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <SwitchTrack on={checked} disabled={disabled} />
    </View>
  </Pressable>;
}

export function HouseholdChoice<K extends string>({ label, options, value, onChange, disabled, grouped, chevron = true }: {
  label: string; options: DropdownOption<K>[]; value: K; onChange: (value: K) => void; disabled?: boolean;
  /** Hide the down arrow when the selected value alone reads as the control. */
  chevron?: boolean;
  grouped?: boolean;
}) {
  const anchor = useRef<ViewInstance>(null);
  const [open, setOpen] = useState(false);
  const styles = useThemedStyles(householdStyles);
  const selected = options.find(item => item.key === value)?.label ?? value;
  return <View style={styles.card} ref={anchor} collapsable={false}>
    {grouped ? <Card><SettingsRow first label={label} value={selected} expanded={open} disabled={disabled} onPress={() => setOpen(true)} /></Card> : <>
    <Text style={styles.note}>{label}</Text>
    <ActionButton label={selected} accessibilityLabel={label + ' · ' + selected} icon={chevron ? 'chevron-down' : undefined} expanded={open} disabled={disabled} onPress={() => setOpen(true)} />
    </>}
    <DropdownMenu visible={open} anchor={anchor} matchAnchorWidth title={label} selected={value} options={options} onSelect={onChange} onClose={() => setOpen(false)} />
  </View>;
}

/** Loads a settings resource. With `cacheName`, reopening the page shows the last answer at once and refreshes it quietly. */
export function useHouseholdResource<T>(scope: ShoppingRequestScope, load: () => Promise<T>, cacheName?: string, enabled = true) {
  const key = enabled && cacheName ? sessionCacheKey(scope, cacheName) : undefined;
  const [value, setValue] = useState<T | undefined>(() => readSessionCache<T>(key));
  const [loading, setLoading] = useState(() => readSessionCache<T>(key) === undefined);
  const [failed, setFailed] = useState(false);
  const [revision, setRevision] = useState(0);
  const reload = useCallback(() => setRevision(n => n + 1), []);
  // Local edits are remembered too, so reopening never shows an older list.
  useEffect(() => { if (value !== undefined) writeSessionCache(key, value); }, [key, value]);
  useEffect(() => {
    if (!enabled) return;
    let current = true;
    const cached = readSessionCache<T>(key);
    setFailed(false);
    if (cached === undefined) { setLoading(true); setValue(undefined); } else setValue(cached);
    load().then(data => {
      if (current && scope.isCurrent()) setValue(data);
    }).catch(() => { if (current && scope.isCurrent() && cached === undefined) setFailed(true); })
      .finally(() => { if (current && scope.isCurrent()) setLoading(false); });
    return () => { current = false; };
  }, [load, scope, revision, key, enabled]);
  return { value, setValue, reload, loading, failed };
}

export function HouseholdLoadState({ failed, onRetry }: { failed: boolean; onRetry: () => void }) {
  const { t } = useTranslation();
  const styles = useThemedStyles(householdStyles);
  return failed ? <View style={styles.section}>
    <Text accessibilityRole="alert" style={styles.error}>{t('householdAdmin.loadFailed')}</Text>
    <ActionButton label={t('common.retry')} icon="refresh" onPress={onRetry} />
  </View> : <DelayedSpinner />;
}

// A write owns its form until the server answers. Never deliver a late write
// response to another settings page or account, or dispatch twice on rapid taps.
export function useHouseholdWrite(scope: ShoppingRequestScope) {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [saved, setSaved] = useState(false);
  const mounted = useRef(false);
  const locked = useRef(false);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  // `announce: false` is for changes that are already visible, such as a removed row.
  const run = async <T,>(mutate: () => Promise<T>, accept: (value: T) => void, { announce = true } = {}) => {
    if (locked.current || !mounted.current || !scope.isCurrent()) return;
    locked.current = true; setBusy(true); setFailed(false); setSaved(false);
    try {
      const result = await mutate();
      if (mounted.current && scope.isCurrent()) { setSaved(announce); accept(result); }
    } catch { if (mounted.current && scope.isCurrent()) setFailed(true); }
    finally { locked.current = false; if (mounted.current && scope.isCurrent()) setBusy(false); }
  };
  const clear = () => { setSaved(false); setFailed(false); };
  return { run, busy, saved, failed, clear };
}

export function HouseholdResult({ failed, saved, reload }: { failed: boolean; saved: boolean; reload: () => void }) {
  const { t } = useTranslation();
  const styles = useThemedStyles(householdStyles);
  if (failed) return <View style={styles.card}>
    <Text accessibilityRole="alert" style={styles.error}>{t('householdAdmin.saveFailed')}</Text>
    <ActionButton label={t('common.reload')} icon="refresh" onPress={reload} />
  </View>;
  return saved ? <Text accessibilityRole="alert" style={styles.result}>{t('householdAdmin.saved')}</Text> : null;
}
