import DelayedSpinner from '../components/DelayedSpinner';
import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View, FlatList } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useBottomTabBarHeight } from '@react-navigation/bottom-tabs';
import { useTabBarScroll } from '../navigation/tabBarMinimize';
import { AppAlert as Alert } from '../lib/appAlert';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { RouteProp, useNavigation, NavigationProp } from '@react-navigation/native';
import { useTranslation } from 'react-i18next';
import { cachedLibrary, invalidateCookbookPage, rememberLibrary } from '../lib/cookbookCache';
import { api } from '../lib/mealieApi';
import { isLimitFilterKey, recipeFilterQuery, useRecipes } from '../hooks/useRecipes';
import { useRecipeFilterOptions } from '../hooks/useRecipeFilterOptions';
import type { RecipeFilters } from '../hooks/useRecipes';
import RecipeCard from '../components/RecipeCard';
import RecipeFilterModal from '../components/RecipeFilterModal';
import { FiltersButton } from '../components/controls/FiltersButton';
import ActiveFilterChips from '../components/ActiveFilterChips';
import { EmptyCard } from '../components/controls/EmptyCard';
import ActionButton from '../components/ActionButton';
import SearchField from '../components/SearchField';
import CookbookIdentity from '../components/CookbookIdentity';
import CookbookEditorDialog from '../components/CookbookEditorDialog';
import { useAuth } from '../context/AuthContext';
import { type ThemeColors, useThemedStyles, useTheme, layout, spacing, typography } from '../theme';
import type { CookbooksStackParams, MainTabParams } from '../navigation/RootNavigator';
import type { Cookbook, RecipeSummary } from '../types';

type Props = {
  navigation: NativeStackNavigationProp<CookbooksStackParams, 'CookbookDetail'>;
  route: RouteProp<CookbooksStackParams, 'CookbookDetail'>;
};

type FilterKey = Exclude<keyof RecipeFilters, 'matchAnyTag'>;

export default function CookbookDetailScreen({ navigation, route }: Props) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const tabBarHeight = useBottomTabBarHeight();
  const onTabBarScroll = useTabBarScroll();
  const styles = useThemedStyles(createStyles);
  const { t } = useTranslation();
  const { slug, name } = route.params;
  const { user } = useAuth();
  const [refreshing, setRefreshing] = useState(false);
  const [book, setBook] = useState<Cookbook | null>(() => cachedLibrary()?.items.find(item => item.id === slug) ?? null);
  const [householdId, setHouseholdId] = useState(user?.householdId ?? cachedLibrary()?.householdId);
  const readVersion = useRef(0);
  const [readingError, setReadingError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [editing, setEditing] = useState(false);
  useEffect(() => {
    let active = true;
    const version = ++readVersion.current;
    setBook(previous => previous?.id === slug ? previous : cachedLibrary()?.items.find(item => item.id === slug) ?? null);
    setEditing(false);
    setReadingError(false);
    Promise.all([api.getCookbook(slug), user?.householdId ?? api.getCookbookHousehold().then(home => home.id)])
      .then(([current, home]) => {
        if (!active || version !== readVersion.current) return;
        setBook(current);
        setHouseholdId(home);
      }).catch(() => { if (active && version === readVersion.current) setReadingError(true); });
    return () => { active = false; };
  }, [slug, user?.householdId, attempt]);
  const canEdit = !!book && book.householdId === householdId;
  const cookbookId = book?.id ?? slug;
  const {
    recipes, loading, loadingMore, error, search, setSearch,
    refresh, loadMore, total, filters, applyFilters, activeFilterCount,
    sort, favoritesOnly,
  } = useRecipes(cookbookId);
  const { options, loading: filterLoading, loaded: filterLoaded, error: filterError, ensureLoaded } = useRecipeFilterOptions();
  const [showFilter, setShowFilter] = useState(false);
  const [randomizing, setRandomizing] = useState(false);
  const randomInFlight = useRef(false);
  const tabNavigation = useNavigation<NavigationProp<MainTabParams>>();

  const openRecipe = (item: RecipeSummary) => {
    tabNavigation.navigate('Recipes', {
      screen: 'RecipeDetail',
      params: { slug: item.slug, name: item.name, returnTo: 'Cookbooks' },
    });
  };

  const openFilter = () => {
    setShowFilter(true);
    ensureLoaded();
  };

  const removeFilter = (key: FilterKey, value: string) => {
    if (isLimitFilterKey(key)) {
      applyFilters({ ...filters, [key]: undefined });
      return;
    }
    applyFilters({ ...filters, [key]: filters[key].filter(v => v !== value) });
  };

  const handleRandom = async () => {
    if (randomInFlight.current || loading || error) return;
    randomInFlight.current = true;
    setRandomizing(true);
    try {
      // A complete result set already includes any time filters applied on the device.
      const recipe = recipes.length === total ? recipes[Math.floor(Math.random() * recipes.length)] : await api.getRandomRecipe({
        cookbook: cookbookId,
        search: search || undefined,
        ...recipeFilterQuery(filters),
      });
      if (!recipe) { Alert.alert(t('cookbooks.noRecipesFoundInCookbookAlert')); return; }
      openRecipe(recipe);
    } catch (e) {
      Alert.alert(t('common.error'), e instanceof Error ? e.message : t('recipes.genericRandomError'));
    } finally {
      randomInFlight.current = false;
      setRandomizing(false);
    }
  };

  // Pass an element so changing the query reconciles the existing search input.
  const [visibleIds, setVisibleIds] = useState(() => new Set<string>());
  const trackVisible = React.useCallback(({ viewableItems }: { viewableItems: { item: RecipeSummary }[] }) => {
    setVisibleIds(new Set(viewableItems.map(({ item }) => item.id)));
  }, []);
  const listHeader = (
    <>
      <View style={styles.toolbar}>
        <ActionButton icon="chevron-left" label={t('navigation.cookbooks')} accessibilityLabel={t('common.back')}
          compact onPress={() => navigation.goBack()} />
        <View style={styles.tools}>
          {canEdit && <ActionButton compact label={t('cookbooks.edit')} icon="pencil"
            onPress={() => { readVersion.current++; setEditing(true); }} />}
          <ActionButton compact icon="shuffle" label={t('common.randomRecipe')} disabled={loading || !!error}
            loading={randomizing} onPress={() => { void handleRandom(); }} />
        </View>
      </View>
      <View style={styles.bookHeader}>
        <CookbookIdentity name={book?.name ?? name} description={book ? book.description : route.params.description}
          isPublic={book?.public ?? route.params.isPublic} detail
          count={loading && !recipes.length ? undefined : total} />
        {readingError && <ActionButton label={t('common.retry')} icon="refresh" onPress={() => setAttempt(value => value + 1)} />}
      </View>
      <View style={styles.searchRow}>
        <SearchField sheetStyle containerStyle={styles.search} accessibilityLabel={t('cookbooks.searchPlaceholder')}
          placeholder={t('cookbooks.searchPlaceholder')} value={search} onChangeText={setSearch} onClear={() => setSearch('')}
          autoCapitalize="none" autoCorrect={false} />
        <FiltersButton count={activeFilterCount} onPress={openFilter}
          label={activeFilterCount ? t('recipes.filtersWithCount', { count: activeFilterCount }) : t('recipes.filters')} />
      </View>
      <ActiveFilterChips filters={filters} options={options} onRemove={removeFilter} />
    </>
  );

  return (
    <View style={[styles.container, { paddingTop: insets.top + layout.screenInset }]}>
      <FlatList showsVerticalScrollIndicator={false} onScroll={onTabBarScroll} scrollEventThrottle={16}
        data={error ? [] : recipes}
        onViewableItemsChanged={trackVisible}
        ListHeaderComponent={listHeader}
        ListEmptyComponent={loading ? (
          <View style={styles.centered}>
            <DelayedSpinner color={colors.primary} size="large" />
          </View>
        ) : error ? (
          <View style={styles.centered}>
            <Text style={styles.errorText}>{error}</Text>
            <ActionButton label={t('common.retry')} icon="refresh" onPress={() => { void refresh(); }} />
          </View>
        ) : (
          <EmptyCard placement="page"
            icon="book"
            title={search || activeFilterCount ? t('recipes.emptySearchTitle') : t('cookbooks.noRecipesTitle')}
            hint={search || activeFilterCount ? t('recipes.emptySearchSubtitle') : t('cookbooks.noRecipesSubtitle')}
          />
        )}
        keyExtractor={item => item.id}
        onRefresh={() => {
          setRefreshing(true);
          void refresh().finally(() => setRefreshing(false));
        }}
        refreshing={refreshing}
        onEndReached={!loading && !error && recipes.length > 0 ? loadMore : undefined}
        onEndReachedThreshold={0.3}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        contentContainerStyle={[styles.list, { paddingBottom: tabBarHeight + spacing.lg }]}
        renderItem={({ item }) => (
          <RecipeCard
            recipe={item}
            variant="compact"
            loadCalories={visibleIds.has(item.id)}
            style={styles.recipeCard}
            onPress={() => openRecipe(item)}
          />
        )}
        ListFooterComponent={!loading && !error && loadingMore
          ? <ActivityIndicator color={colors.primary} style={styles.footerLoader} />
          : undefined
        }
      />

      {editing && canEdit && book && <CookbookEditorDialog editing={book} onClose={() => setEditing(false)}
        onSave={async data => {
          const saved = await api.updateCookbook(book.id, data);
          readVersion.current++;
          const library = cachedLibrary();
          if (library) rememberLibrary(library.items.map(item => item.id === saved.id ? saved : item), library.householdId);
          else invalidateCookbookPage(saved.id);
          setBook(saved);
          navigation.setParams({ name: saved.name, description: saved.description, isPublic: saved.public });
          if (saved.queryFilterString !== book.queryFilterString) void refresh();
        }} />}
      <RecipeFilterModal
        visible={showFilter}
        loading={filterLoading}
        loaded={filterLoaded}
        error={filterError}
        onRetry={() => { void ensureLoaded(); }}
        options={options}
        filters={filters}
        sort={sort}
        favoritesOnly={favoritesOnly}
        onApply={applyFilters}
        onClose={() => setShowFilter(false)}
      />
    </View>
  );
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  toolbar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm,
    paddingHorizontal: layout.screenInset, paddingBottom: spacing.md },
  tools: { flexDirection: 'row', gap: spacing.sm },
  bookHeader: { paddingHorizontal: layout.screenInset, paddingBottom: layout.sectionGap },
  searchRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingHorizontal: layout.screenInset },
  search: { flex: 1, minWidth: 0 },
  centered: { flex: 1, paddingHorizontal: layout.screenInset, paddingVertical: spacing.lg, alignItems: 'center', justifyContent: 'center', gap: spacing.md },
  list: { flexGrow: 1, gap: layout.cardGap },
  recipeCard: { width: 'auto', marginHorizontal: layout.screenInset, marginBottom: 0 },
  footerLoader: { paddingVertical: spacing.lg },
  errorText: { color: colors.error, fontSize: typography.size.md },
});
