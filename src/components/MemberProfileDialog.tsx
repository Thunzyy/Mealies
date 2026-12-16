import DelayedSpinner from './DelayedSpinner';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../context/AuthContext';
import { usePhotoPicker } from '../hooks/usePhotoPicker';
import { AppAlert } from '../lib/appAlert';
import { api } from '../lib/mealieApi';
import { accountEdited, memberDisplayName, recentShoppingAdditions, validateMemberAccount,
  type MemberAccountInput, type MemberSummary, type ShoppingAddition } from '../lib/memberProfile';
import { adminMember, canEditMember, permissionsChanged, type HouseholdMember, type PermissionEdit } from '../lib/settings/householdModels';
import { SectionLabel } from './controls/SectionLabel';
import { PermissionSwitches, togglePermission, useProfilePermissions } from './settings/useProfilePermissions';
import MemberPermissions from './settings/MemberPermissions';
import { Card } from './controls/Card';
import { MemberAccountError, saveMemberAccount } from '../lib/settings/memberAccount';
import { corners, groupedRow, layout, spacing, typography, useTheme, useThemedStyles, type ThemeColors } from '../theme';
import type { RecipeSummary } from '../types';
import ActionButton from './ActionButton';
import AppCard from './AppCard';
import AppIcon from './AppIcon';
import FormDialog from './FormDialog';
import FormField from './FormField';
import MemberAvatar from './MemberAvatar';
import PlanningRecipeThumbnail from './PlanningRecipeThumbnail';
import ShoppingItemPhoto from './ShoppingItemPhoto';

type Section<T> = { status: 'loading' } | { status: 'error' } | { status: 'ready'; value: T };
interface CookingEvent { id: string; subject: string; timestamp: string; recipe?: RecipeSummary }
interface ProfileData {
  recipes: Section<{ total: number; items: RecipeSummary[] }>;
  cooking: Section<{ total: number; items: CookingEvent[] }>;
  shopping: Section<ShoppingAddition[]>;
}

interface Props {
  member: MemberSummary;
  onClose: () => void;
  /** Present when the profile sits inside another page, which it returns to. */
  onBack?: () => void;
  /** Opens a recipe; recipe rows are plain text without it. */
  onOpenRecipe?: (recipe: RecipeSummary) => void;
  /** Opens straight on the administrator's account form. */
  initialView?: 'profile' | 'edit';
  householdMember?: HouseholdMember;
  onPermissionsSaved?: (member: HouseholdMember) => void;
  onReloadPermissions?: () => void;
  onEdited?: (member: MemberSummary) => void;
}

/**
 * A household member's page: photo, name and what they did in Mealie — recipes added,
 * cooking history, the last dish cooked and items they put on a shopping list. An
 * administrator can also edit another member's name, username, email and password here.
 */
export default function MemberProfileDialog({ member: initialMember, onClose, onBack, onOpenRecipe, initialView = 'profile', householdMember, onPermissionsSaved, onReloadPermissions, onEdited }: Props) {
  const { t, i18n } = useTranslation();
  const styles = useThemedStyles(createStyles);
  const { colors } = useTheme();
  const { user, serverUrl, token } = useAuth();
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const scope = useMemo(() => ({ serverUrl: serverUrl ?? '', token: token ?? '', isCurrent: () => alive.current }), [serverUrl, token]);
  const [member, setMember] = useState(initialMember);
  const { permissions, permissionsPage, syncPermissions } = useProfilePermissions(user, member.id, scope, householdMember, onPermissionsSaved, onReloadPermissions);
  const canEdit = Boolean(user?.admin && member.id !== user.id);
  const [view, setView] = useState<'profile' | 'edit'>(canEdit ? initialView : 'profile');
  const [data, setData] = useState<ProfileData>({ recipes: { status: 'loading' }, cooking: { status: 'loading' }, shopping: { status: 'loading' } });
  const [revision, setRevision] = useState(0);
  const name = memberDisplayName(member);

  useEffect(() => {
    let current = true;
    const set = <K extends keyof ProfileData>(key: K, value: ProfileData[K]) => {
      if (current && alive.current) setData(previous => ({ ...previous, [key]: value }));
    };
    setData({ recipes: { status: 'loading' }, cooking: { status: 'loading' }, shopping: { status: 'loading' } });
    api.getRecipesAddedBy(member.id, 5, scope)
      .then(page => set('recipes', { status: 'ready', value: { total: page.total, items: page.items } }))
      .catch(() => set('recipes', { status: 'error' }));
    (async () => {
      const page = await api.getMemberCookingHistory(member.id, 10, scope);
      const events = page.items.filter(event => !event.userId || event.userId === member.id);
      // Timeline events name only the recipe ID; one request fetches every named recipe.
      const recipes = await api.getRecipesById(events.map(event => event.recipeId), scope).catch((): RecipeSummary[] => []);
      const byId = new Map(recipes.map(recipe => [recipe.id, recipe]));
      return { total: page.total, items: events.map(event => ({ id: event.id, subject: event.subject, timestamp: event.timestamp, recipe: byId.get(event.recipeId) })) };
    })().then(value => set('cooking', { status: 'ready', value })).catch(() => set('cooking', { status: 'error' }));
    (async () => {
      const lists = await api.getShoppingLists(scope);
      const details = await Promise.all(lists.items.slice(0, 10).map(list => api.getShoppingList(list.id, scope)));
      return recentShoppingAdditions(details, member.id, 5);
    })().then(value => set('shopping', { status: 'ready', value })).catch(() => set('shopping', { status: 'error' }));
    return () => { current = false; };
  }, [member.id, scope, revision]);

  const dateLabel = (timestamp?: string) => {
    const date = timestamp ? new Date(timestamp) : undefined;
    return date && Number.isFinite(date.getTime()) ? date.toLocaleDateString(i18n.language, { day: 'numeric', month: 'long', year: 'numeric' }) : '';
  };
  const count = (section: Section<{ total: number }>) => section.status === 'ready' ? String(section.value.total) : '–';
  const role = t(member.admin ? 'memberProfile.admin' : 'memberProfile.member');

  // Each recipe with its photo; an event's sentence ("Alex made this…") with the member's own photo.
  const recipeRow = (recipe: RecipeSummary | undefined, subject: string, caption: string, key: string, large = false) => {
    const content = <>
      <PlanningRecipeThumbnail recipe={recipe} compact={!large} serverUrl={serverUrl} token={token} />
      <View style={styles.rowCopy}>
        {caption ? <Text style={styles.date}>{caption}</Text> : null}
        <Text style={styles.rowTitle}>{recipe?.name ?? subject}</Text>
        {recipe && subject && subject !== recipe.name ? <View style={styles.byline}>
          <MemberAvatar member={member} size={22} />
          <Text style={[styles.caption, styles.bylineText]}>{subject}</Text>
        </View> : null}
      </View>
    </>;
    const label = [caption, recipe?.name ?? subject, recipe && subject !== recipe.name ? subject : ''].filter(Boolean).join(' · ');
    return recipe && onOpenRecipe
      ? <TouchableOpacity key={key} accessibilityRole="button" accessibilityLabel={label}
          accessibilityHint={t('memberProfile.openRecipe', { name: recipe.name })} style={styles.row} onPress={() => onOpenRecipe(recipe)}>
          {content}<AppIcon name="chevron-right" size={18} />
        </TouchableOpacity>
      : <View key={key} style={styles.row} accessible accessibilityLabel={label}>{content}</View>;
  };
  const section = <T,>(title: string, icon: Parameters<typeof AppIcon>[0]['name'], state: Section<T>, render: (value: T) => ReactNode) =>
    <AppCard style={styles.section}>
      <View style={styles.sectionHeader}>
        <AppIcon name={icon} color={colors.accentIcon} />
        <Text accessibilityRole="header" style={styles.sectionTitle}>{title}</Text>
      </View>
      {state.status === 'loading' ? <DelayedSpinner color={colors.primary} />
        : state.status === 'error' ? <Text accessibilityRole="alert" style={styles.caption}>{t('memberProfile.sectionError')}</Text>
        : render(state.value)}
    </AppCard>;

  const editor = view === 'edit' && canEdit && user ? <MemberAccountEditor member={member} onPermissionsSaved={syncPermissions} onCancel={() => initialView === 'edit' ? (onBack ?? onClose)() : setView('profile')}
      onClose={onClose} onPhoto={cacheKey => {
        const next = { ...member, cacheKey };
        setMember(next); onEdited?.(next);
      }} onSaved={saved => {
        const next = { ...member, fullName: saved.fullName ?? member.fullName, username: saved.username ?? member.username, email: saved.email };
        setMember(next); onEdited?.(next);
        if (initialView === 'edit') (onBack ?? onClose)(); else setView('profile');
      }} /> : null;

  // Keep the previous page at its scroll position under each pushed page.
  if (initialView === 'edit' && editor) return <>{editor}{permissionsPage}</>;
  const cooking = data.cooking;
  const last = cooking.status === 'ready' ? cooking.value.items[0] : undefined;
  const profile = <FormDialog visible page nativePickers busy={!!editor || !!permissionsPage} title={name} onBack={onBack} onClose={onClose}
    footer={canEdit ? <ActionButton primary icon="user-pen" label={t('memberProfile.editAccount')} onPress={() => setView('edit')} /> : undefined}>
    <View style={styles.hero} accessible accessibilityLabel={[name, member.username, role].filter(Boolean).join(' · ')}>
      <MemberAvatar member={member} size={88} />
      <Text style={styles.name}>{name}</Text>
      <Text style={styles.caption}>{[member.username, role].filter(Boolean).join(' · ')}</Text>
    </View>
    <View style={styles.stats}>
      <View style={styles.stat} accessible accessibilityLabel={`${t('memberProfile.recipesAdded')} ${count(data.recipes)}`}>
        <Text style={styles.statValue}>{count(data.recipes)}</Text>
        <Text style={styles.caption}>{t('memberProfile.recipesAdded')}</Text>
      </View>
      <View style={styles.stat} accessible accessibilityLabel={`${t('memberProfile.timesCooked')} ${count(data.cooking)}`}>
        <Text style={styles.statValue}>{count(data.cooking)}</Text>
        <Text style={styles.caption}>{t('memberProfile.timesCooked')}</Text>
      </View>
    </View>
    {section(t('memberProfile.lastCooked'), 'chef', cooking, () => last
      ? recipeRow(last.recipe, last.subject, dateLabel(last.timestamp), 'last', true)
      : <Text style={styles.caption}>{t('memberProfile.noCooking')}</Text>)}
    {section(t('memberProfile.history'), 'pot', cooking, value => value.items.length > 1
      ? <View>{value.items.slice(1).map(event => recipeRow(event.recipe, event.subject, dateLabel(event.timestamp), event.id))}</View>
      : <Text style={styles.caption}>{t(value.items.length ? 'memberProfile.noMoreCooking' : 'memberProfile.noCooking')}</Text>)}
    {section(t('memberProfile.recentRecipes'), 'book', data.recipes, value => value.items.length
      ? <View>{value.items.map(recipe => recipeRow(recipe, recipe.name, dateLabel(recipe.dateAdded), recipe.id))}</View>
      : <Text style={styles.caption}>{t('memberProfile.noRecipes')}</Text>)}
    {section(t('memberProfile.shopping'), 'basket', data.shopping, items => <>
      {items.length ? <View>{items.map(item => <View key={item.id} style={styles.row} accessible
        accessibilityLabel={[item.label, item.listName, dateLabel(item.createdAt)].filter(Boolean).join(' · ')}>
        <ShoppingItemPhoto item={item.source} />
        <View style={styles.rowCopy}>
          <Text style={styles.rowTitle}>{item.label}</Text>
          <Text style={styles.caption}>{[item.listName, dateLabel(item.createdAt)].filter(Boolean).join(' · ')}</Text>
        </View>
      </View>)}</View> : <Text style={styles.caption}>{t('memberProfile.noShopping')}</Text>}
    </>)}
    {(data.recipes.status === 'error' || data.cooking.status === 'error' || data.shopping.status === 'error')
      && <ActionButton label={t('common.retry')} icon="refresh" onPress={() => setRevision(n => n + 1)} />}
    {permissions}
    {!permissions && member.id === user?.id && <Card>
      <MemberPermissions first member={user} title={t('householdAdmin.myPermissions')} />
    </Card>}
  </FormDialog>;
  return <>{profile}{editor}{permissionsPage}</>;
}

const emptyInput = (member: MemberSummary): MemberAccountInput =>
  ({ fullName: member.fullName ?? '', username: member.username, email: member.email ?? '', password: '' });

function MemberAccountEditor({ member, onCancel, onClose, onSaved, onPhoto, onPermissionsSaved }: {
  onPermissionsSaved: (result: HouseholdMember) => void;
  member: MemberSummary; onCancel: () => void; onClose: () => void;
  /** The member's photo changed; the new cache key refreshes every avatar of them. */
  onPhoto: (cacheKey: string) => void;
  onSaved: (saved: { fullName?: string | null; username?: string | null; email: string }) => void;
}) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const { user, serverUrl, token } = useAuth();
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const scope = useMemo(() => ({ serverUrl: serverUrl ?? '', token: token ?? '', isCurrent: () => alive.current }), [serverUrl, token]);
  // The form opens on Mealie's current record, which also carries the email the member list may omit.
  const [rights, setRights] = useState<PermissionEdit>();
  const [opened, setOpened] = useState<MemberAccountInput>();
  const [loadFailed, setLoadFailed] = useState(false);
  const [form, setForm] = useState<MemberAccountInput>(() => emptyInput(member));
  const [invalid, setInvalid] = useState(false);
  const [saving, setSaving] = useState(false);
  const pending = useRef(false);
  const [attempt, setAttempt] = useState(0);
  const pickPhoto = usePhotoPicker(0.9);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [cacheKey, setCacheKey] = useState(member.cacheKey);
  // The photo is sent as soon as it is picked, like the administrator's own profile photo.
  const changePhoto = async () => {
    if (pending.current) return;
    const picked = await pickPhoto();
    if (!picked || !alive.current || pending.current) return;
    pending.current = true; setPhotoBusy(true);
    try {
      await api.updateProfileImage(member.id, { uri: picked.uri, name: picked.name ?? 'profile.jpg', type: picked.mimeType ?? 'image/jpeg' }, scope);
      // Mealie's new cache key when it gives one; otherwise a fresh one still reloads the photo.
      const record = await api.adminGetUser(member.id, scope).catch(() => undefined);
      const next = record?.cacheKey && record.cacheKey !== cacheKey ? record.cacheKey : Date.now().toString(36);
      if (!alive.current) return;
      setCacheKey(next); onPhoto(next);
    } catch {
      if (alive.current) AppAlert.alert(t('common.error'), t('memberProfile.errors.photo'));
    } finally {
      pending.current = false;
      if (alive.current) setPhotoBusy(false);
    }
  };
  useEffect(() => {
    let current = true;
    setLoadFailed(false);
    api.adminGetUser(member.id, scope).then(record => {
      if (!current || !alive.current) return;
      const fresh = { fullName: record.fullName ?? '', username: record.username ?? '', email: record.email, password: '' };
      const account = adminMember(record);
      setRights(account && account.id === member.id ? { original: account, draft: account } : undefined);
      setOpened(fresh); setForm(fresh);
    }).catch(() => { if (current && alive.current) setLoadFailed(true); });
    return () => { current = false; };
  }, [member.id, scope, attempt]);

  const editableRights = user?.admin && rights && canEditMember(user, rights.original) ? rights : undefined;
  const save = async () => {
    if (!opened || !user || pending.current) return;
    if (!validateMemberAccount(form).success) { setInvalid(true); return; }
    setInvalid(false);
    const edits = editableRights && permissionsChanged(editableRights) ? editableRights : undefined;
    if (!edits && !accountEdited(opened, form)) { onCancel(); return; }
    pending.current = true; setSaving(true);
    try {
      const saved = await saveMemberAccount(member.id, opened, form, user, scope, edits);
      if (!alive.current) return;
      AppAlert.alert(t('memberProfile.saved'), t('memberProfile.savedMessage'));
      const updated = adminMember(saved);
      if (edits && updated) onPermissionsSaved(updated);
      onSaved(saved);
    } catch (error) {
      if (!alive.current) return;
      const code = error instanceof MemberAccountError ? error.code : 'unavailable';
      // Never keep a password in memory after a failed write.
      setForm(previous => ({ ...previous, password: '' }));
      AppAlert.alert(t('common.error'), t(`memberProfile.errors.${code}`));
    } finally {
      pending.current = false;
      if (alive.current) setSaving(false);
    }
  };
  const field = (key: keyof MemberAccountInput) => (value: string) => setForm(previous => ({ ...previous, [key]: value }));
  return <FormDialog visible page nativePickers title={t('memberProfile.editTitle', { name: memberDisplayName(member) })} busy={saving}
    onBack={onCancel} onClose={onClose}
    footer={<ActionButton primary label={t('memberProfile.save')} loading={saving} disabled={!opened} onPress={() => { void save(); }} />}>
    {!opened ? (loadFailed
      ? <View style={styles.editState}>
          <Text accessibilityRole="alert" style={styles.error}>{t('memberProfile.sectionError')}</Text>
          <ActionButton label={t('common.retry')} icon="refresh" onPress={() => setAttempt(n => n + 1)} />
        </View>
      : <DelayedSpinner />) : <>
      <View style={styles.hero}>
        <Pressable accessibilityRole="button" accessibilityLabel={t('memberProfile.changePhoto')} accessibilityState={{ busy: photoBusy, disabled: saving || photoBusy }}
          disabled={saving || photoBusy} onPress={() => { void changePhoto(); }} hitSlop={8}
          style={({ pressed }) => [styles.photoButton, pressed && styles.pressed]}>
          <MemberAvatar member={{ id: member.id, cacheKey }} size={112} />
          <View style={styles.photoBadge} accessible={false} importantForAccessibility="no-hide-descendants">
            {photoBusy ? <ActivityIndicator color={colors.textInverse} /> : <AppIcon name="camera" size={18} color={colors.textInverse} />}
          </View>
        </Pressable>
        <ActionButton appearance="plain" label={t('memberProfile.changePhoto')} disabled={saving || photoBusy} onPress={() => { void changePhoto(); }} />
      </View>
      <FormField label={t('settings.householdMembers.fullName')} value={form.fullName} isDisabled={saving}
        autoCapitalize="words" autoCorrect={false} textContentType="name" onChangeText={field('fullName')} />
      <FormField label={t('settings.householdMembers.username')} value={form.username} isDisabled={saving}
        autoCapitalize="none" autoCorrect={false} textContentType="username" onChangeText={field('username')} />
      <FormField label={t('settings.householdMembers.email')} value={form.email} isDisabled={saving}
        autoCapitalize="none" autoCorrect={false} keyboardType="email-address" textContentType="emailAddress" onChangeText={field('email')} />
      {/* The current password is never readable; the mask shows one is set. Typing replaces it, empty keeps it. */}
      <FormField label={t('memberProfile.newPassword')} value={form.password} isDisabled={saving}
        placeholder="••••••••" placeholderTextColor={colors.textSecondary}
        secureTextEntry autoCapitalize="none" autoCorrect={false} textContentType="newPassword" autoComplete="off" onChangeText={field('password')} />
      {invalid && <Text accessibilityRole="alert" style={styles.error}>{t('memberProfile.errors.invalid')}</Text>}
      {editableRights && <>
        <SectionLabel icon="shield">{t('householdAdmin.permissionsLabel')}</SectionLabel>
        <PermissionSwitches draft={editableRights.draft} disabled={saving} onToggle={key =>
          setRights(previous => previous && togglePermission(previous, key))} />
      </>}
    </>}
  </FormDialog>;
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  hero: { alignItems: 'center', gap: spacing.xs, paddingVertical: spacing.sm },
  name: { color: colors.textPrimary, fontSize: typography.size.xl, fontWeight: typography.weight.bold, textAlign: 'center', marginTop: spacing.xs },
  caption: { color: colors.textSecondary, fontSize: typography.size.sm, lineHeight: 20 },
  stats: { flexDirection: 'row', gap: spacing.sm },
  stat: { flex: 1, alignItems: 'center', gap: 2, paddingVertical: 12, borderRadius: corners.field, borderWidth: 1, borderColor: colors.border },
  statValue: { color: colors.textPrimary, fontSize: typography.size.xl, fontWeight: typography.weight.bold, fontVariant: ['tabular-nums'] },
  section: { gap: 12 },
  sectionHeader: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 32 },
  sectionTitle: { flex: 1, color: colors.textPrimary, fontSize: typography.size.lg, fontWeight: typography.weight.semibold },
  row: { ...groupedRow(colors), flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingVertical: 10, minHeight: layout.touchTarget },
  rowCopy: { flex: 1, minWidth: 0, gap: 2 },
  rowTitle: { color: colors.textPrimary, fontSize: typography.size.md },
  byline: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  bylineText: { flexShrink: 1 },
  date: { color: colors.accentText, fontSize: typography.size.sm },
  error: { color: colors.error, fontSize: typography.size.md },
  editState: { gap: layout.cardGap },
  photoButton: { width: 112, height: 112 },
  photoBadge: { position: 'absolute', right: 2, bottom: 2, width: 36, height: 36, borderRadius: 18, backgroundColor: colors.primary,
    alignItems: 'center', justifyContent: 'center', borderWidth: 3, borderColor: colors.surface },
  pressed: { opacity: 0.7 },
});
