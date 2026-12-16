import DelayedSpinner from '../components/DelayedSpinner';
import React, { useEffect, useRef, useState } from 'react';
import { FlatList, StyleSheet, Text, type ViewInstance, View, useWindowDimensions } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useAuth } from '../context/AuthContext';
import { warmCookbookPage } from '../lib/cookbookCache';
import { api } from '../lib/mealieApi';
import { householdBooks, moveHouseholdBook } from '../lib/cookbookRules';
import CookbookEditorDialog from '../components/CookbookEditorDialog';
import { AppAlert as Alert } from '../lib/appAlert';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useFocusEffect } from '@react-navigation/native';
import { useTranslation } from 'react-i18next';
import { useCookbooks } from '../hooks/useCookbooks';
import CookbookIdentity from '../components/CookbookIdentity';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useBottomTabBarHeight } from '@react-navigation/bottom-tabs';
import { useTabBarScroll } from '../navigation/tabBarMinimize';
import SearchField from '../components/SearchField';
import ScreenHeading from '../components/ScreenHeading';
import ActionButton from '../components/ActionButton';
import LibraryMenu, { type LibraryOption } from '../components/LibraryMenu';
import { mediumImpact } from '../lib/haptics';
import AppIcon from '../components/AppIcon';
import { PressTap, PressTapTarget } from '../components/controls/PressTap';
import AppCard from '../components/AppCard';
import { EmptyCard } from '../components/controls/EmptyCard';
import { HouseholdToggle } from '../components/settings/HouseholdControls';
import { type ThemeColors, useThemedStyles, useTheme, corners, layout, spacing, typography } from '../theme';
import type { Cookbook } from '../types';
import type { CookbooksStackParams } from '../navigation/RootNavigator';

type Props = {
  navigation: NativeStackNavigationProp<CookbooksStackParams, 'CookbooksList'>;
};

export default function CookbooksScreen({ navigation }: Props) {
  const { user, serverUrl } = useAuth();
  const preferenceKey = 'mealie.cookbooks.hideOthers.' + JSON.stringify([serverUrl, user?.id]);
  return <Library key={preferenceKey} navigation={navigation} householdId={user?.householdId} preferenceKey={preferenceKey} />;
}

type BookMenu = { book: Cookbook; anchor: ViewInstance; preview: React.ReactNode };

function BookCard({ book, own, grid, onOpen, onManage }: {
  book: Cookbook; own: boolean; grid: boolean; onOpen: () => void; onManage?: (menu: BookMenu) => void;
}) {
  const { colors } = useTheme();
  const { t } = useTranslation();
  const styles = useThemedStyles(createStyles);
  const anchor = useRef<ViewInstance>(null);
  const content = <AppCard ref={anchor} collapsable={false} variant="grouped" style={styles.card}>
    <View style={styles.cover}><AppIcon name="book" size={30} color={colors.accentIcon} /></View>
    <View style={styles.copy}>
      <CookbookIdentity name={book.name} description={book.description} isPublic={book.public} />
      {!own && book.household?.name && <Text style={styles.owner}>{book.household.name}</Text>}
    </View>
  </AppCard>;
  const manage = () => {
    if (!anchor.current || !onManage) return;
    mediumImpact();
    onManage({ book, anchor: anchor.current, preview: React.cloneElement(content, {
      ref: null, style: [styles.card, StyleSheet.absoluteFill],
    }) });
  };
  return <PressTap style={grid && styles.gridCard}>
    <PressTapTarget style={styles.frame} onPress={onOpen} accessibilityRole="button"
      onPressIn={() => { void warmCookbookPage(book.id, api.getRecipes); }}
      onLongPress={onManage ? manage : undefined}
      accessibilityActions={onManage ? [{ name: 'manage', label: t('cookbooks.manage', { name: book.name }) }] : undefined}
      onAccessibilityAction={event => { if (event.nativeEvent.actionName === 'manage') manage(); }}>
      {content}
    </PressTapTarget>
  </PressTap>;
}

function Library({ navigation, householdId: profileHouseholdId, preferenceKey }: Props & { householdId?: string; preferenceKey: string }) {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const tabBarHeight = useBottomTabBarHeight();
  const onTabBarScroll = useTabBarScroll();
  const { width, fontScale } = useWindowDimensions();
  const columns = width >= 760 && fontScale < 1.3 ? 2 : 1;
  const { cookbooks, householdId, loading, error, refresh, createCookbook, updateCookbook, deleteCookbook } = useCookbooks(profileHouseholdId);

  // undefined closes the editor, null starts a new book.
  const [refreshing, setRefreshing] = useState(false);
  const [editing, setEditing] = useState<Cookbook | null>();
  const [hideOthers, setHideOthers] = useState<boolean | null>(null);
  const preferenceBusy = useRef(false);
  const orderBusy = useRef(false);
  const [ordering, setOrdering] = useState(false);
  const own = householdBooks(cookbooks, householdId);
  const [search, setSearch] = useState('');
  const query = search.trim().toLocaleLowerCase();
  const available = hideOthers === false ? [...own, ...cookbooks.filter(book => book.householdId !== householdId)] : own;

  const visible = query ? available.filter(book =>
    [book.name, book.description].some(text => text?.toLocaleLowerCase().includes(query))) : available;

  useEffect(() => {
    let active = true;
    AsyncStorage.getItem(preferenceKey).then(value => { if (active) setHideOthers(value === 'true'); })
      .catch(() => { if (active) setHideOthers(false); });
    return () => { active = false; };
  }, [preferenceKey]);

  const toggleHouseholds = async (value: boolean) => {
    if (preferenceBusy.current || hideOthers === null) return;
    preferenceBusy.current = true;
    try {
      await AsyncStorage.setItem(preferenceKey, String(value));
      setHideOthers(value);
    } catch {
      Alert.alert(t('common.error'), t('common.actionFailed'));
    } finally { preferenceBusy.current = false; }
  };

  const move = async (book: Cookbook, step: -1 | 1) => {
    if (orderBusy.current || !householdId) return;
    orderBusy.current = true;
    setOrdering(true);
    try {
      const fresh = await api.getCookbooks();
      const moved = moveHouseholdBook(fresh.items, householdId, own.map(item => item.id), book.id, step);
      if (!moved) throw new Error(t('cookbooks.orderChanged'));
      await api.orderCookbooks(moved);
    } catch (e) {
      Alert.alert(t('common.error'), e instanceof Error ? e.message : t('common.actionFailed'));
    } finally {
      await refresh();
      orderBusy.current = false;
      setOrdering(false);
    }
  };

  // Read once mounted, so a tab preloaded in the background is ready when opened.
  useEffect(() => { void refresh(true); }, [refresh]);
  // The first visit loads with a spinner; later visits check quietly and keep the list in place.
  useFocusEffect(React.useCallback(() => { void refresh(true); }, [refresh]));

  // Warm a small window sequentially, including when Books is preloaded off-screen.
  useEffect(() => {
    if (hideOthers === null || !cookbooks.length) return;
    let active = true;
    const ownBooks = householdBooks(cookbooks, householdId);
    const candidates = hideOthers ? ownBooks : [...ownBooks, ...cookbooks.filter(book => book.householdId !== householdId)];
    const warm = async () => {
      for (const book of candidates.slice(0, 4)) {
        if (!active) break;
        await warmCookbookPage(book.id, api.getRecipes);
      }
    };
    void warm();
    return () => { active = false; };
  }, [cookbooks, householdId, hideOthers]);

  const openCreate = () => setEditing(null);

  const [menu, setMenu] = useState<BookMenu>();
  const optionsFor = (cookbook: Cookbook): LibraryOption[] => {
    const index = own.findIndex(book => book.id === cookbook.id);
    return [
      { label: t('cookbooks.edit'), icon: 'pencil', run: () => setEditing(cookbook) },
      ...(index > 0 ? [{ label: t('common.moveUp'), icon: 'arrow-up' as const, run: () => move(cookbook, -1) }] : []),
      ...(index >= 0 && index < own.length - 1 ? [{ label: t('common.moveDown'), icon: 'arrow-down' as const, run: () => move(cookbook, 1) }] : []),
      {
        label: t('cookbooks.delete'),
        icon: 'trash',
        destructive: true,
        run: () => Alert.alert(t('cookbooks.deleteCookbookTitle'), t('cookbooks.deleteCookbookMsg', { name: cookbook.name }), [
          { text: t('common.cancel'), style: 'cancel' },
          {
            text: t('cookbooks.delete'),
            style: 'destructive',
            onPress: async () => {
              try {
                await deleteCookbook(cookbook.id);
              } catch (e) {
                Alert.alert(t('common.error'), e instanceof Error ? e.message : t('cookbooks.genericDeleteError'));
              }
            },
          },
        ]),
      },
    ];
  };

  return (
    <View style={[styles.container, { paddingTop: insets.top + 20 }]}>
      <ScreenHeading title={t('navigation.cookbooks')}
        actions={<ActionButton label={t('cookbooks.createCookbook')} icon="plus" compact primary disabled={ordering || loading} onPress={openCreate} />} />
      <SearchField sheetStyle containerStyle={styles.householdRow} value={search} onChangeText={setSearch}
        onClear={() => setSearch('')} accessibilityLabel={t('cookbooks.searchBooks')} placeholder={t('cookbooks.searchBooks')} />
      <View style={styles.householdRow}>
        <HouseholdToggle label={t('cookbooks.hideOthers')} checked={hideOthers === true} disabled={hideOthers === null}
          onChange={() => { void toggleHouseholds(!hideOthers); }} />
      </View>

      {hideOthers === null || (loading && cookbooks.length === 0) ? (
        <View style={styles.centered}>
          <DelayedSpinner color={colors.primary} size="large" />
        </View>
      ) : error ? (
        <View style={styles.centered}>
          <Text style={styles.errorText}>{error}</Text>
          <ActionButton label={t('common.retry')} icon="refresh" onPress={() => { void refresh(); }} />
        </View>
      ) : query && !visible.length ? (
        <EmptyCard placement="page" icon="search" title={t('cookbooks.noSearchResults')}
          action={{ label: t('common.clearSearch'), onPress: () => setSearch('') }} />
      ) : visible.length === 0 ? (
        <EmptyCard placement="page" icon="book" title={t('cookbooks.emptyTitle')} hint={t('cookbooks.emptySubtitle')} action={{ label: t('cookbooks.createCookbook'), onPress: () => openCreate() }} />
      ) : (
        <FlatList showsVerticalScrollIndicator={false} onScroll={onTabBarScroll} scrollEventThrottle={16}
          key={columns}
          data={visible}
          keyExtractor={item => item.id}
          onRefresh={() => { setRefreshing(true); void refresh().finally(() => setRefreshing(false)); }}
          refreshing={refreshing}
          numColumns={columns}
          contentContainerStyle={[styles.grid, { paddingBottom: tabBarHeight + spacing.lg }]}
          columnWrapperStyle={columns === 2 ? styles.row : undefined}
          renderItem={({ item }) => (
            <BookCard book={item} grid={columns === 2} own={item.householdId === householdId}
              onManage={!ordering && item.householdId === householdId ? setMenu : undefined}
              onOpen={() => navigation.navigate('CookbookDetail', { slug: item.id, name: item.name, description: item.description, isPublic: item.public })} />
          )}
        />
      )}

      <LibraryMenu anchor={menu?.anchor ?? null} title={menu?.book.name ?? ''} preview={menu?.preview}
        options={menu ? optionsFor(menu.book) : []} onClose={() => setMenu(undefined)} />
      {editing !== undefined && <CookbookEditorDialog editing={editing} initialPosition={(own.at(-1)?.position ?? -1) + 1}
        onSave={async data => {
          if (editing) await updateCookbook(editing.id, data);
          else await createCookbook(data);
        }} onClose={() => setEditing(undefined)} />}
    </View>
  );
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  centered: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: spacing.md },
  grid: { paddingHorizontal: layout.screenInset, gap: layout.cardGap },
  row: { gap: layout.cardGap },
  frame: { flexGrow: 1, minWidth: 0 },
  gridCard: { flex: 1, maxWidth: '49%' },
  card: { flexGrow: 1, flexDirection: 'row', alignItems: 'center', padding: 8, gap: 14, borderWidth: 0 },
  cover: { width: 72, height: 72, borderRadius: corners.field, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.primaryLight },
  copy: { flex: 1, paddingVertical: 2, paddingRight: 6 },
  owner: { fontSize: typography.size.sm, color: colors.textSecondary, marginTop: spacing.xs },
  householdRow: { marginHorizontal: layout.screenInset, marginBottom: spacing.sm },
  errorText: { color: colors.error, fontSize: typography.size.md },
});
