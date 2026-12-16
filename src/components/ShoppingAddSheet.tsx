import { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Keyboard, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import ActionButton from './ActionButton';
import AppIcon from './AppIcon';
import AppSheet from './AppSheet';
import CataloguePhoto from './CataloguePhoto';
import { Card, CardRow } from './controls/Card';
import { HighlightedText } from './controls/HighlightedText';
import { EmptyCard } from './controls/EmptyCard';
import { SheetNote } from './controls/SheetNote';
import { IconCircle } from './controls/IconButton';
import { ToggleChip } from './controls/ToggleChip';
import SearchField from './SearchField';
import { useAuth } from '../context/AuthContext';
import { api } from '../lib/mealieApi';
import type { FoodUses } from '../lib/recipeFoodCounts';
import { recipeFoodIndex } from '../lib/recipeFoodIndex';
import { sessionCacheKey } from '../lib/sessionCache';
import { splitLeadingQuantity } from '../lib/shoppingPresentation';
import { buildShoppingProducts, filterShoppingProducts, type ProductCategory, type ShoppingProduct } from '../lib/shoppingProducts';
import { shoppingProductHistory } from '../lib/shoppingProductHistory';
import { rankShoppingProducts, shoppingProductNameKey, shoppingProductUsageKey, type ShoppingProductUsage } from '../lib/shoppingProductUsage';
import { layout, typography, useTheme, useThemedStyles, type ThemeColors } from '../theme';

interface Props {
  busy: boolean;
  /** Adds one article; true once Mealie has it, so the row shows it as added. */
  onAdd: (name: string, quantity?: number) => Promise<boolean>;
  onClose: () => void;
}

const PAGE = 30;
const USUAL = 8;
const FROM_RECIPES = 12;
const categories: ProductCategory[] = ['all', 'produce', 'fresh', 'pantry', 'tools', 'household', 'mealie'];
type Row = { key: string; name: string; kind?: ShoppingProduct['kind']; count?: number };

/**
 * Add to a shopping list: type an article (« 2 lait ») or tap one of the usual articles, the foods
 * most used by the recipes, or any catalogue article. The sheet stays open for the next one.
 */
export default function ShoppingAddSheet({ busy, onAdd, onClose }: Props) {
  const { t, i18n } = useTranslation();
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const { serverUrl, token, user } = useAuth();
  const [field, setField] = useState('');
  const [category, setCategory] = useState<ProductCategory>('all');
  const [limit, setLimit] = useState(PAGE);
  const [foods, setFoods] = useState<{ id?: string; name: string }[]>([]);
  const [usage, setUsage] = useState<ShoppingProductUsage>([]);
  const [uses, setUses] = useState<FoodUses | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [added, setAdded] = useState<ReadonlySet<string>>(new Set());
  const [pending, setPending] = useState<string | null>(null);
  const pendingRef = useRef(false);

  useEffect(() => {
    let active = true;
    setFailed(false);
    void shoppingProductHistory.read(shoppingProductUsageKey(serverUrl, user?.id ?? ''))
      .then(result => { if (active) setUsage(result); }).catch(() => undefined);
    void api.getFoods().then(result => { if (active) setFoods(result.items); })
      .catch(() => { if (active) setFailed(true); });
    // The counts read every recipe once per session; the sheet works without them meanwhile.
    void recipeFoodIndex.load(sessionCacheKey({ serverUrl, token }, 'recipeFoodUses'))
      .then(result => { if (active) setUses(result); }).catch(() => undefined);
    return () => { active = false; };
  }, [serverUrl, token, user?.id, attempt]);

  const products = useMemo(() => rankShoppingProducts(buildShoppingProducts(i18n.language, foods), usage, i18n.language), [i18n.language, foods, usage]);
  const byKey = useMemo(() => new Map(products.map(product => [shoppingProductNameKey(product.name), product])), [products]);
  const row = (name: string): Row => {
    const key = shoppingProductNameKey(name);
    const product = byKey.get(key);
    return { key, name: product?.name ?? name, kind: product?.kind, count: uses?.get(key)?.count };
  };
  const browsing = !field.trim() && category === 'all';
  const usual = browsing ? usage.slice(0, USUAL).map(entry => row(entry.name)) : [];
  const aboveUsual = new Set(usual.map(item => item.key));
  const fromRecipes = browsing && uses ? [...uses.entries()].filter(([key]) => !aboveUsual.has(key))
    .sort(([, a], [, b]) => b.count - a.count || a.name.localeCompare(b.name)).slice(0, FROM_RECIPES).map(([, use]) => row(use.name)) : [];
  const above = new Set([...usual, ...fromRecipes].map(item => item.key));
  const typed = splitLeadingQuantity(field);
  const listed = filterShoppingProducts(products, typed.name, category).filter(product => !above.has(shoppingProductNameKey(product.name)))
    .map(product => row(product.name));

  const typedKey = shoppingProductNameKey(typed.name);
  const typedKnown = byKey.has(typedKey);
  const addTyped = async () => {
    const { name, quantity } = typed;
    const key = shoppingProductNameKey(name);
    if (!name.trim() || busy || pendingRef.current || added.has(key)) return;
    Keyboard.dismiss();
    pendingRef.current = true;
    setPending(key);
    try {
      if (await onAdd(name.trim(), quantity)) {
        setAdded(current => new Set(current).add(key));
        setField('');
        setLimit(PAGE);
      }
    } finally {
      pendingRef.current = false;
      setPending(null);
    }
  };
  const changeField = (text: string) => { setField(text); setLimit(PAGE); };

  const renderRow = (item: Row, index: number) => {
    const done = added.has(item.key);
    const loading = pending === item.key;
    const label = done ? t('shopping.addedNamed', { name: item.name }) : item.name;
    const picked = !done && typed.name !== '' && item.key === typedKey;
    return <CardRow compactMedia key={item.key} first={index === 0} label={<HighlightedText text={item.name} search={typed.name} />} labelLines={2} chevron={false}
      hint={item.count ? t('shopping.inRecipes', { count: item.count }) : undefined}
      media={item.kind ? <CataloguePhoto kind={item.kind} name={item.name} size={layout.ingredientPhoto} />
        : <View style={styles.symbol}><AppIcon name="basket" size={20} color={colors.accentIcon} /></View>}
      accessibilityLabel={label} accessibilityHint={item.count ? t('shopping.inRecipes', { count: item.count }) : undefined}
      selected={done || picked} busy={loading} disabled={busy && !done} onPress={() => {
        if (done || busy || pendingRef.current) return;
        Keyboard.dismiss();
        changeField(typed.quantity ? `${typed.quantity} ${item.name}` : item.name);
      }}>
      <IconCircle icon="basket" filled={done}>{loading ? <ActivityIndicator color={colors.primary} /> : undefined}</IconCircle>
    </CardRow>;
  };
  const section = (title: string | null, items: Row[]) => items.length ? <View style={styles.section}>
    {title && <Text accessibilityRole="header" style={styles.sectionTitle}>{title}</Text>}
    <Card>{items.map(renderRow)}</Card>
  </View> : null;

  return <AppSheet visible expand title={t('shopping.addItemTitle')} onClose={onClose} busy={pending !== null}
    onEndReached={() => setLimit(current => current < listed.length ? current + PAGE : current)}
    confirm={{ label: t('shopping.addButton'), disabled: !typed.name || added.has(typedKey) || busy || pending !== null,
      loading: pending !== null && pending === typedKey, onPress: addTyped }}
    top={<>
      <SearchField value={field} onChangeText={changeField} onClear={() => changeField('')} maxLength={500}
        placeholder={t('shopping.addFieldPlaceholder')} accessibilityLabel={t('shopping.addFieldPlaceholder')}
        returnKeyType="done" onSubmitEditing={Keyboard.dismiss} isDisabled={busy || pending !== null} />
      <ScrollView horizontal showsHorizontalScrollIndicator={false} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled" style={styles.chips} contentContainerStyle={styles.chipContent}>
        {categories.map(value => <ToggleChip key={value} label={t(`shopping.inventory.${value}`)} active={category === value}
          onPress={() => { setCategory(value); setLimit(PAGE); }} />)}
      </ScrollView>
    </>}>
    {typed.name && !typedKnown ? section(null, [{ key: typedKey, name: typed.name }]) : null}
    {section(t('shopping.usual'), usual)}
    {section(t('shopping.fromYourRecipes'), fromRecipes)}
    {section(browsing && (usual.length || fromRecipes.length) ? t('shopping.allArticles') : null, listed.slice(0, limit))}
    {failed && <View style={styles.section}>
      <SheetNote centred>{t('shopping.inventory.offline')}</SheetNote>
      <ActionButton label={t('common.retry')} onPress={() => setAttempt(current => current + 1)} />
    </View>}
    {!listed.length && !usual.length && !fromRecipes.length && !typed.name ? <EmptyCard placement="sheet" icon="basket" title={t('shopping.inventory.empty')} /> : null}
  </AppSheet>;
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  chips: { flexGrow: 0, marginHorizontal: -layout.screenInset },
  chipContent: { gap: 8, paddingHorizontal: layout.screenInset, paddingVertical: 4, alignItems: 'center' },
  section: { gap: 8 },
  sectionTitle: { color: colors.textSecondary, fontSize: typography.size.sm, fontWeight: typography.weight.semibold, textTransform: 'uppercase', letterSpacing: 0.5, paddingHorizontal: 4 },
  symbol: { width: layout.ingredientPhoto, height: layout.ingredientPhoto, alignItems: 'center', justifyContent: 'center' },
});
