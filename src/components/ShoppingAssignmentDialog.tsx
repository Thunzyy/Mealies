import DelayedSpinner from './DelayedSpinner';
import { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../context/AuthContext';
import { api } from '../lib/mealieApi';
import { shoppingAssignees } from '../lib/shoppingAssignment';
import { readShoppingCollaboration, type ShoppingActor } from '../lib/shoppingCollaboration';
import type { ShoppingListItem } from '../types';
import { layout, typography, useTheme, useThemedStyles, type ThemeColors } from '../theme';
import ActionButton from './ActionButton';
import AppIcon from './AppIcon';
import AppSheet from './AppSheet';
import MemberAvatar from './MemberAvatar';
import ShoppingItemPhoto from './ShoppingItemPhoto';
import SearchField from './SearchField';
import { Card, CardRow } from './controls/Card';
import { SheetNote } from './controls/SheetNote';

interface Props {
  items: ShoppingListItem[];
  picker?: {
    available: ShoppingListItem[];
    selectedIds: ReadonlySet<string>;
    toggle: (item: ShoppingListItem) => void;
    selectAll: () => void;
    next: () => void;
  };
  onBack?: () => void;
  busy: boolean;
  onClose: () => void;
  onConfirm: (assigneeId: string | null) => Promise<void>;
}

export default function ShoppingAssignmentDialog({ items, busy, onClose, onConfirm, picker, onBack }: Props) {
  const { t } = useTranslation();
  const { serverUrl, token, user } = useAuth();
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const [members, setMembers] = useState<ShoppingActor[]>([]);
  const [cacheKeys, setCacheKeys] = useState<ReadonlyMap<string, string | null | undefined>>(new Map());
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<string | null | undefined>(user?.id);
  useEffect(() => {
    let active = true;
    setMembers([]); setLoading(true); setFailed(false);
    if (!user) { setLoading(false); return; }
    const scope = { serverUrl, token, isCurrent: () => active };
    api.getHouseholdMembers(scope).then(result => {
      if (!active) return;
      setMembers(shoppingAssignees(result.items, user));
      setCacheKeys(new Map(result.items.map(member => [member.id, member.cacheKey])));
    }).catch(() => { if (active) setFailed(true); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [serverUrl, token, user, retry]);
  if (!user) return null;
  const self = shoppingAssignees([], user)[0];
  const choices = [self, ...members.filter(member => member.id !== self.id)];
  const canRelease = items.some(item => readShoppingCollaboration(item).assignedTo !== null);
  const choiceAvailable = selected === null ? canRelease : choices.some(choice => choice.id === selected);
  const shown = choices.filter(choice => choice.name.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase()));
  if (picker) return <AppSheet visible expand title={t('shopping.assignAction')}
    subtitle={t('shopping.selectedCount', { count: items.length })} onClose={onClose}
    confirm={{ label: t('shopping.assignSelected', { count: items.length }), disabled: busy || !items.length, onPress: picker.next }}>
    <ActionButton label={t('shopping.selectAll')} onPress={picker.selectAll} disabled={busy} />
    <Card>{picker.available.map((item, index) => {
      const picked = picker.selectedIds.has(item.id);
      const name = item.display ?? item.note ?? item.food?.name ?? t('shopping.itemFallback');
      return <CardRow key={item.id} compactMedia first={!index} chevron={false}
        accessibilityRole="checkbox" accessibilityState={{ checked: picked }} accessibilityLabel={name}
        label={<Text style={picked && styles.chosen}>{name}</Text>}
        media={<View style={[styles.product, picked && styles.ringChosen]}>
          <ShoppingItemPhoto item={item} size={layout.ingredientPhoto} />
        </View>} onPress={() => picker.toggle(item)} />;
    })}</Card>
  </AppSheet>;
  return <AppSheet visible expand={Boolean(onBack)} title={t('shopping.assignTitle')} busy={busy} onClose={onClose} onBack={onBack}
    confirm={{ label: t(selected === null ? 'shopping.releaseItem' : 'shopping.assignAction'), loading: busy, disabled: !choiceAvailable,
      onPress: () => selected === undefined ? undefined : onConfirm(selected) }}
    top={choices.length > 6 ? <SearchField value={search} onChangeText={setSearch} placeholder={t('shopping.searchMember')}
      accessibilityLabel={t('shopping.searchMember')} isDisabled={busy} /> : undefined}>
    {/* As Norish's choice cards: one card of people. The chosen one's photo is ringed and its name heavier
        (no check icon), so the choice never relies on colour alone. */}
    {shown.length || canRelease ? <Card>
      {[...shown.map((choice, index) => {
        const chosen = selected === choice.id;
        const name = choice.id === user.id ? t('shopping.assignSelf', { name: choice.name }) : choice.name;
        return <CardRow key={choice.id} first={index === 0} chevron={false} label={<Text style={chosen && styles.chosen}>{name}</Text>}
          accessibilityLabel={name} accessibilityRole="radio" accessibilityState={{ checked: chosen }} disabled={busy}
          media={<View style={[styles.ring, chosen && styles.ringChosen]}>
            <MemberAvatar member={{ id: choice.id, cacheKey: choice.id === user.id ? user.cacheKey : cacheKeys.get(choice.id) }} size={32} />
          </View>}
          onPress={() => setSelected(choice.id)} />;
      }), canRelease ? <CardRow key="nobody" first={!shown.length} chevron={false}
        label={<Text style={selected === null && styles.chosen}>{t('shopping.assignNobody')}</Text>}
        accessibilityLabel={t('shopping.assignNobody')} accessibilityRole="radio" accessibilityState={{ checked: selected === null }} disabled={busy}
        media={<View style={[styles.ring, selected === null && styles.ringChosen]}><View style={styles.nobody}><AppIcon name="minus" /></View></View>}
        onPress={() => setSelected(null)} /> : null]}
    </Card> : null}
    {loading && <DelayedSpinner color={colors.primary} accessibilityLabel={t('common.loading')} />}
    {failed ? <View style={styles.summary}>
      <SheetNote live="polite">{t('shopping.membersUnavailable')}</SheetNote>
      <ActionButton label={t('common.retry')} disabled={busy} onPress={() => setRetry(value => value + 1)} />
    </View> : !loading && choices.length === 1 && <SheetNote>{t('shopping.noOtherMembers')}</SheetNote>}
  </AppSheet>;
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  summary: { gap: 6 },
  product: { borderWidth: 2, borderRadius: 10, borderColor: 'transparent' },
  // A ring around the photo, not only a colour, marks the chosen person.
  ring: { width: 40, height: 40, borderRadius: 20, borderWidth: 2, borderColor: 'transparent', alignItems: 'center', justifyContent: 'center' },
  ringChosen: { borderColor: colors.outline },
  nobody: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surfaceElevated },
  chosen: { fontWeight: typography.weight.semibold },
});
