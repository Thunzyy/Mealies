import DelayedSpinner from './DelayedSpinner';
import { useEffect, useRef, useState } from 'react';
import { Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../context/AuthContext';
import { AppAlert } from '../lib/appAlert';
import { householdBooks, includeRecipe } from '../lib/cookbookRules';
import { api } from '../lib/mealieApi';
import { actorFromUser, ShoppingAttributionError } from '../lib/shoppingCollaboration';
import { shoppingMergeBlockKey, shoppingMutationGateFor } from '../lib/shoppingMerge';
import { successHaptic } from '../lib/successHaptic';
import { useTheme } from '../theme';
import type { RecipeSummary } from '../types';
import AppSheet from './AppSheet';
import ActionButton from './ActionButton';
import { Card, CardRow } from './controls/Card';
import { Stepper } from './controls/Stepper';
import { Checkmark } from './controls/Checkmark';

type Destination = { id: string; name: string; householdId?: string };

export default function RecipeDestinationSheet({ recipe, kind, onClose }: {
  recipe: RecipeSummary;
  kind: 'shopping' | 'book';
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const { user, serverUrl, token } = useAuth();
  const [items, setItems] = useState<Destination[]>();
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  const [selected, select] = useState<Destination>();
  const [busy, setBusy] = useState(false);
  const writing = useRef(false);
  const shopping = kind === 'shopping';
  const base = recipe.recipeServings || recipe.recipeYieldQuantity || 1;
  const [servings, setServings] = useState(base);
  const account = JSON.stringify([serverUrl, user?.id]);
  const current = useRef(account);
  useEffect(() => {
    current.current = account;
    let live = true;
    setFailed(false);
    setItems(undefined);
    select(undefined);
    const load = async () => {
      if (shopping) return (await api.getShoppingLists()).items;
      const [books, home] = await Promise.all([api.getCookbooks(), api.getCookbookHousehold()]);
      return householdBooks(books.items, home.id);
    };
    void load().then(rows => { if (live) setItems(rows); }).catch(() => { if (live) setFailed(true); });
    return () => { live = false; current.current = ''; };
  }, [shopping, retry, account]);

  const save = async () => {
    if (!selected || writing.current || current.current !== account) return;
    writing.current = true;
    setBusy(true);
    const isCurrent = () => current.current === account;
    try {
      if (shopping) {
        await shoppingMutationGateFor(shoppingMergeBlockKey(serverUrl, selected.id)).run(() =>
          api.addRecipesToShoppingList(selected.id, [recipe.id], servings / base, user ? actorFromUser(user) : undefined, { serverUrl, token, isCurrent }));
      } else {
        const book = await api.getCookbook(selected.id);
        if (!isCurrent()) return;
        if (book.householdId !== selected.householdId || book.id !== selected.id) throw new Error(t('common.actionFailed'));
        const original = book.queryFilterString ?? '';
        const queryFilterString = includeRecipe(original, recipe.id);
        if (original !== queryFilterString) await api.updateCookbook(book.id, { ...book, queryFilterString });
      }
      if (isCurrent()) {
        successHaptic();
        onClose();
      }
    } catch (error) {
      if (!isCurrent()) return;
      if (error instanceof ShoppingAttributionError) onClose();
      AppAlert.alert(t('common.error'), error instanceof Error ? error.message : t('common.actionFailed'));
    } finally {
      writing.current = false;
      if (isCurrent()) setBusy(false);
    }
  };

  return <AppSheet visible busy={busy} onClose={onClose} subtitle={recipe.name}
    title={t(shopping ? 'recipeDetail.addToShoppingListModalTitle' : 'recipes.quick.book')}
    confirm={{ label: t('common.add'), disabled: !selected || busy, onPress: save }}>
    {failed ? <ActionButton label={t('common.retry')} onPress={() => setRetry(value => value + 1)} />
      : !items ? <DelayedSpinner color={colors.primary} />
      : !items.length ? <Text style={{ color: colors.textSecondary }}>{t(shopping ? 'recipeDetail.noShoppingLists' : 'cookbooks.emptyTitle')}</Text>
      : <>
        {shopping && <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
          <Text style={{ color: colors.textPrimary, fontSize: 17, fontWeight: '600' }}>{t('shopping.servings')}</Text>
          <Stepper decreaseLabel={t('common.decreaseServings')} increaseLabel={t('common.increaseServings')}
            canDecrement={!busy && servings > 1} canIncrement={!busy}
            onDecrement={() => setServings(n => Math.max(1, n - 1))} onIncrement={() => setServings(n => n + 1)}>
            <Text accessibilityLiveRegion="polite" style={{ color: colors.textPrimary, fontSize: 17, fontWeight: '600' }}>{servings}</Text>
          </Stepper>
        </View>}
        <Card>{items.map((item, index) => <CardRow key={item.id} first={!index} label={item.name} icon={shopping ? 'basket' : 'book'}
          disabled={busy} selected={selected?.id === item.id} chevron={false} onPress={() => select(item)}>
          {selected?.id === item.id && <Checkmark />}
        </CardRow>)}</Card></>}
  </AppSheet>;
}
