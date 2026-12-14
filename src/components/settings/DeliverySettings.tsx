import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import type { UserProfile } from '../../types';
import { AppAlert } from '../../lib/appAlert';
import type { ShoppingRequestScope } from '../../lib/mealieApi';
import { deleteDelivery, listDelivery, saveDelivery, testDelivery } from '../../lib/settings/deliveryApi';
import { editDelivery, eventGroups, isLocalTime, toLocalTime, type DeliveryDraft, type DeliveryItem, type DeliveryKind } from '../../lib/settings/delivery';
import { layout, spacing, typography, useThemedStyles, type ThemeColors } from '../../theme';
import ActionButton from '../ActionButton';
import DelayedSpinner from '../DelayedSpinner';
import { readSessionCache, sessionCacheKey, writeSessionCache } from '../../lib/sessionCache';
import AppCard from '../AppCard';
import FormDialog from '../FormDialog';
import FormField from '../FormField';
import { HouseholdToggle } from './HouseholdControls';
import { appriseExamples, deliveryCopy } from './DeliveryCopy';

interface Props {
  initial: DeliveryKind; user: UserProfile; scope: ShoppingRequestScope; onClose: () => void;
}
interface Editor { original?: DeliveryItem; draft: DeliveryDraft }
export default function DeliverySettings(props: Props) {
  const { i18n } = useTranslation();
  const labels = deliveryCopy(i18n.language);
  const styles = useThemedStyles(createStyles);
  if (!props.user.advanced) return <FormDialog visible page title={labels[props.initial]} onClose={props.onClose}>
    <Text style={styles.body}>{labels.access}</Text>
  </FormDialog>;
  return <DeliveryPanel key={JSON.stringify([props.scope.serverUrl, props.user.id, props.user.householdId, props.initial])} {...props} />;
}

function DeliveryPanel({ initial, user, scope, onClose }: Props) {
  const { t, i18n } = useTranslation();
  const labels = deliveryCopy(i18n.language);
  const styles = useThemedStyles(createStyles);
  const webhooks = initial === 'webhooks';
  const alive = useRef(false);
  const locked = useRef(false);
  const revision = useRef(0);
  const currentScope = useRef(scope);
  currentScope.current = scope;
  const formScope = useMemo(() => ({
    ...scope, isCurrent: () => alive.current && currentScope.current === scope && scope.isCurrent(),
  }), [scope]);
  // The last list read shows at once when the page reopens; a fresh read follows.
  const cacheKey = sessionCacheKey(scope, `delivery:${initial}`);
  const [items, setItems] = useState<DeliveryItem[]>(() => readSessionCache<DeliveryItem[]>(cacheKey) ?? []);
  const [editor, setEditor] = useState<Editor>();
  const [reveal, setReveal] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [loading, setLoading] = useState(() => readSessionCache<DeliveryItem[]>(cacheKey) === undefined);
  const [loadError, setLoadError] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<'createdNotifier' | 'saved' | 'tested' | 'failed'>();
  const { id, householdId, groupId, advanced } = user;
  const owner = useMemo(() => ({ id, householdId, groupId, advanced }), [id, householdId, groupId, advanced]);

  const reload = useCallback(async () => {
    const next = ++revision.current;
    const known = readSessionCache<DeliveryItem[]>(cacheKey) !== undefined;
    setLoading(!known); setLoadError(false);
    try {
      const records = await listDelivery(initial, owner, formScope);
      if (formScope.isCurrent() && next === revision.current) setItems(records);
    } catch {
      if (formScope.isCurrent() && next === revision.current && !known) setLoadError(true);
    } finally {
      if (formScope.isCurrent() && next === revision.current) setLoading(false);
    }
  }, [initial, owner, formScope, cacheKey]);
  // Edits made here are remembered too, so reopening never shows an older list.
  useEffect(() => { if (!loading && !loadError) writeSessionCache(cacheKey, items); }, [items, loading, loadError, cacheKey]);
  useEffect(() => {
    alive.current = true;
    void reload();
    return () => { alive.current = false; revision.current++; };
  }, [reload]);
  const openEditor = (original?: DeliveryItem) => {
    setNotice(undefined); setReveal(false); setHelpOpen(false); setEditor({ original, draft: editDelivery(original) });
  };
  const close = () => {
    if (locked.current) return;
    if (editor) { setEditor(undefined); setNotice(undefined); setReveal(false); setHelpOpen(false); }
    else onClose();
  };
  const updateDraft = (changes: Partial<DeliveryDraft>) => setEditor(previous => previous
    ? { ...previous, draft: { ...previous.draft, ...changes } } : undefined);

  const perform = async (work: () => Promise<void>) => {
    if (!formScope.isCurrent() || locked.current) return;
    locked.current = true; setBusy(true); setNotice(undefined);
    try { await work(); }
    catch {
      if (formScope.isCurrent()) {
        // Especially after a lost POST response, return to the server list before another creation.
        setEditor(undefined); setReveal(false); setNotice('failed'); await reload();
      }
    } finally {
      locked.current = false;
      if (alive.current) setBusy(false);
    }
  };
  const save = () => {
    if (!editor) return;
    void perform(async () => {
      const result = await saveDelivery(initial, editor.draft, editor.original, owner, formScope);
      if (!formScope.isCurrent()) return;
      setItems(previous => [result, ...previous.filter(item => item.id !== result.id)]);
      setReveal(false); setHelpOpen(false);
      if (!editor.original && result.kind === 'notifications') {
        setEditor({ original: result, draft: editDelivery(result) }); setNotice('createdNotifier');
      } else { setEditor(undefined); setNotice('saved'); }
    });
  };
  const remove = (item: DeliveryItem) => AppAlert.alert(labels.remove, labels.removeMessage, [
    { text: labels.cancel, style: 'cancel' },
    { text: labels.remove, style: 'destructive', onPress: () => { void perform(async () => {
      await deleteDelivery(item, owner, formScope);
      if (formScope.isCurrent()) { setItems(previous => previous.filter(record => record.id !== item.id)); setEditor(undefined); }
    }); } },
  ]);
  const test = (item: DeliveryItem) => perform(async () => {
    await testDelivery(item, owner, formScope);
    if (formScope.isCurrent()) setNotice('tested');
  });
  const draft = editor?.draft;
  const original = editor?.original;
  const createTitle = webhooks ? labels.addWebhook : labels.addNotifier;
  const editTitle = webhooks ? labels.editWebhook : labels.editNotifier;
  const showState = webhooks || Boolean(original);
  return <FormDialog key={editor ? original?.id ?? 'new' : 'list'} visible page
    title={editor ? original ? editTitle : createTitle : labels[initial]} onClose={close} busy={busy}
    footer={editor && draft && <ActionButton primary label={original ? labels.save : labels.create}
      disabled={webhooks && !isLocalTime(draft.time)} loading={busy} onPress={save} />}>
    {notice && <Text accessibilityRole="alert" style={notice === 'failed' ? styles.error : styles.body}>{labels[notice]}</Text>}
    {draft ? <>
      <FormField label={labels.name} value={draft.name} isDisabled={busy} onChangeText={name => updateDraft({ name })} />
      <FormField label={webhooks ? labels.url : labels.apprise} value={draft.destination} isDisabled={busy}
        autoCapitalize="none" autoCorrect={false} autoComplete="off" textContentType="none" secureTextEntry={!reveal}
        onChangeText={destination => updateDraft({ destination })} />
      {original && !webhooks && <Text style={styles.body}>{labels.secretHint}</Text>}
      {Boolean(draft.destination) && <ActionButton appearance="plain" icon={reveal ? 'eye-off' : 'eye'}
        label={reveal ? labels.hide : labels.reveal} onPress={() => setReveal(value => !value)} />}
      {webhooks && <>
        <FormField label={labels.clock} value={draft.time} placeholder="HH:MM" maxLength={5} isDisabled={busy}
          autoCorrect={false} onChangeText={time => updateDraft({ time })} />
        {!isLocalTime(draft.time) && <Text style={styles.error}>{labels.invalidTime}</Text>}
      </>}
      {showState && <HouseholdToggle checked={draft.enabled} disabled={busy}
        label={labels.enabled} onChange={() => updateDraft({ enabled: !draft.enabled })} />}
      {!webhooks && <>
        <ActionButton icon="help" appearance="plain" label={labels.help} expanded={helpOpen} onPress={() => setHelpOpen(value => !value)} />
        {helpOpen && <AppCard style={styles.card}><Text style={styles.body}>{labels.helpNote}</Text>
          {appriseExamples.map(([service, template]) => <View key={service}>
            <Text style={styles.heading}>{service}</Text><Text selectable style={styles.body}>{template}</Text>
          </View>)}
        </AppCard>}
        {original && <>
          <Text accessibilityRole="header" style={styles.heading}>{labels.events}</Text>
          {eventGroups.map(([group, keys]) => <AppCard key={group} style={styles.card}>
            <Text accessibilityRole="header" style={styles.heading}>{labels[group]}</Text>
            <View style={styles.actions}>{keys.map((key, index) => {
              const label = key === 'userSignup' ? labels.signup : [labels.created, labels.updated, labels.deleted][index];
              const selected = Boolean(draft.options[key]);
              return <ActionButton key={key} label={label} accessibilityLabel={labels[group] + ', ' + label}
                selected={selected} disabled={busy}
                onPress={() => updateDraft({ options: { ...draft.options, [key]: !selected } })} />;
            })}</View>
          </AppCard>)}
        </>}
      </>}
      {original && <View style={styles.actions}>
        <ActionButton label={labels.test} disabled={busy} onPress={() => { void test(original); }} />
        <ActionButton icon="trash" tone="danger" label={labels.remove} disabled={busy} onPress={() => remove(original)} />
      </View>}
    </> : <>
      <Text style={styles.body}>{webhooks ? labels.webhookHint : labels.notifierHint}</Text>
      {loading ? <DelayedSpinner /> : loadError ? <>
        <Text accessibilityRole="alert" style={styles.error}>{labels.loadFailed}</Text>
        <ActionButton icon="refresh" label={t('common.retry')} onPress={reload} />
      </> : <>
        <ActionButton primary label={createTitle} disabled={busy} onPress={() => openEditor()} />
        {!webhooks && !items.length && <Text style={styles.body}>{labels.noNotifications}</Text>}
        {items.map(item => <AppCard key={item.id} style={styles.card}>
          <ActionButton appearance="row" icon={webhooks ? 'globe' : 'bell'} label={item.name || (webhooks ? labels.webhook : labels.notification)}
            accessibilityLabel={labels.edit + ' · ' + (item.name || labels[initial])} disabled={busy} onPress={() => openEditor(item)} />
          <Text style={styles.body}>{[item.enabled ? labels.enabled : labels.disabled,
            item.kind === 'webhooks' ? toLocalTime(item.scheduledTime) : undefined].filter(Boolean).join(' · ')}</Text>
        </AppCard>)}
      </>}
    </>}
  </FormDialog>;
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  body: { color: colors.textSecondary, fontSize: typography.size.md },
  heading: { color: colors.textPrimary, fontSize: typography.size.lg, fontWeight: typography.weight.semibold },
  error: { color: colors.error, fontSize: typography.size.md },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  card: { gap: layout.cardGap },
});
