import DelayedSpinner from '../components/DelayedSpinner';
import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, StyleSheet, Text, View, type ViewInstance } from 'react-native';
import { AppAlert as Alert } from '../lib/appAlert';
import { useFocusEffectBesideSheets } from '../navigation/sheetFocus';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useTranslation } from 'react-i18next';
import SearchField from '../components/SearchField';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useBottomTabBarHeight } from '@react-navigation/bottom-tabs';
import { useTabBarScroll } from '../navigation/tabBarMinimize';
import { useRecipes } from '../hooks/useRecipes';
import { useRecipeView, type RecipeView } from '../hooks/useRecipeView';
import { useRecipeFilterOptions } from '../hooks/useRecipeFilterOptions';
import { api } from '../lib/mealieApi';
import { applyClientSideSort, sortQueryParams } from '../lib/recipeSort';
import { selectRecipeCategory } from '../lib/recipeCategoryFilter';
import { useFavorites } from '../context/FavoritesContext';
import AppIcon from '../components/AppIcon';
import ActionButton from '../components/ActionButton';
import { FiltersButton } from '../components/controls/FiltersButton';
import { applyDeviceFilters, EMPTY_FILTERS, hasDeviceFilters, isLimitFilterKey, recipeFilterQuery } from '../hooks/useRecipes';
import RecipeCard from '../components/RecipeCard';
import TodayPlan from '../components/TodayPlan';
import RecipeTypeFilter from '../components/RecipeTypeFilter';
import RecipeFilterModal from '../components/RecipeFilterModal';
import RecipeSuggestionsSheet from '../components/RecipeSuggestionsSheet';
import ScreenHeading from '../components/ScreenHeading';
import LibraryMenu, { type LibraryOption } from '../components/LibraryMenu';
import { mediumImpact } from '../lib/haptics';
import RecipePlanDialog from '../components/RecipePlanDialog';
import RecipeDestinationSheet from '../components/RecipeDestinationSheet';
import ActiveFilterChips from '../components/ActiveFilterChips';
import { EmptyCard } from '../components/controls/EmptyCard';
import { type ThemeColors, useThemedStyles, useTheme, corners, layout, spacing, typography } from '../theme';
import type { RecipeSummary } from '../types';
import type { RecipeFilters } from '../hooks/useRecipes';
import type { MainTabParams, RecipesStackParams } from '../navigation/RootNavigator';
import type { NavigationProp } from '@react-navigation/native';

type FilterKey = Exclude<keyof RecipeFilters, 'matchAnyTag'>;

type Props = {
  navigation: NativeStackNavigationProp<RecipesStackParams, 'RecipesList'>;
};

const FILTER_PRELOAD_DELAY_MS = 4000;

export default function RecipesScreen({ navigation }: Props) {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const insets = useSafeAreaInsets();
  const tabBarHeight = useBottomTabBarHeight();
  const onTabBarScroll = useTabBarScroll();
  const [refreshing, setRefreshing] = useState(false);
  const visibleBottom = useRef(0);
  const [filterMinHeight, setFilterMinHeight] = useState(0);
  const { t } = useTranslation();
  const { view, ready: viewReady, choose: chooseView } = useRecipeView();
  const viewIcons = { compact: 'list', expanded: 'images', grid: 'grid' } as const;
  const viewAnchor = useRef<ViewInstance>(null);
  const [menu, setMenu] = useState<{ anchor: ViewInstance; recipe?: RecipeSummary; preview?: React.ReactNode }>();
  const [picker, setPicker] = useState<{ kind: 'shopping' | 'plan' | 'book'; recipe: RecipeSummary }>();
  const deleting = useRef(false);
  const chooseRecipeView = (option: RecipeView) => {
    void chooseView(option).catch(() => Alert.alert(t('common.error'), t('common.actionFailed')));
  };
  const {
    recipes, loading, loadingMore, error, search, setSearch,
    refresh, revalidate, loadMore, filters, applyFilters, activeFilterCount: filterCount,
    sort,
  } = useRecipes();
  // Only an explicit pull should move the list for the native refresh control.
  const pullToRefresh = async () => {
    setRefreshing(true);
    try { await refresh(); } finally { setRefreshing(false); }
  };
  const applyShortcut = (next: RecipeFilters) => {
    // A short result list would otherwise clamp the scroll position and
    // push the shortcuts down as soon as the response arrives.
    setFilterMinHeight(visibleBottom.current);
    void applyFilters(next);
  };

  const { options, loading: filterLoading, loaded: filterLoaded, error: filterError, ensureLoaded, ensureCategories } = useRecipeFilterOptions();
  const { favoriteIds, isFavoriteSaving, toggleFavorite } = useFavorites();
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const activeFilterCount = filterCount + Number(favoritesOnly);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [visibleIds, setVisibleIds] = useState(() => new Set<string>());
  const trackVisible = React.useCallback(({ viewableItems }: { viewableItems: { item: RecipeSummary }[] }) => {
    setVisibleIds(new Set(viewableItems.map(({ item }) => item.id)));
  }, []);
  const [showFilter, setShowFilter] = useState(false);
  const [randomizing, setRandomizing] = useState(false);

  // "Favorites only" must search the whole server, not just the recipes
  // already paginated into `recipes` — otherwise favorites that haven't been
  // scrolled to yet (or were favorited from Mealie's own web UI) never show.
  const [favoriteRecipesFull, setFavoriteRecipesFull] = useState<RecipeSummary[]>([]);
  const [loadingFavorites, setLoadingFavorites] = useState(false);
  const [favoriteError, setFavoriteError] = useState<string | null>(null);
  const [favoriteReload, setFavoriteReload] = useState(0);

  // The first load happens on mount; later visits revalidate without a spinner or a reset list.
  useFocusEffectBesideSheets(React.useCallback(() => { void revalidate(); }, [revalidate]));

  // Quick shortcuts need only the categories; tags, utensils and the large foods table are read
  // when the filter sheet opens (or when a chip has to name an active filter). Both use one
  // session cache with a stable identity and deduplicated requests.
  useFocusEffectBesideSheets(React.useCallback(() => { void ensureCategories(); }, [ensureCategories]));
  const namesNeeded = filters.tools.length + filters.foods.length > 0;
  useEffect(() => { if (namesNeeded) void ensureLoaded(); }, [namesNeeded, ensureLoaded]);
  // The full lists are read once per session, after the first screen is shown and settled,
  // so the filter sheet opens ready without competing with the recipe list at startup.
  useEffect(() => {
    const timer = setTimeout(() => { void ensureLoaded(); }, FILTER_PRELOAD_DELAY_MS);
    return () => clearTimeout(timer);
  }, [ensureLoaded]);

  // Search text the favorites were last read for; typing waits for a pause before reading the
  // whole library again (one request per keystroke before), other changes read at once.
  const favoritesSearched = useRef<string | null>(null);
  useEffect(() => {
    if (!favoritesOnly) { favoritesSearched.current = null; return; }
    let cancelled = false;
    setLoadingFavorites(true);
    setFavoriteError(null);
    const typing = favoritesSearched.current !== null && favoritesSearched.current !== search;
    const timer = setTimeout(() => {
      favoritesSearched.current = search;
      api.getRecipes({
        // -1 = every match; a fixed cap here silently hid favorites past it.
        perPage: -1,
        search: search || undefined,
        ...recipeFilterQuery(filters),
        ...sortQueryParams(sort),
      })
        // Time and nutrition limits are checked on the device, as in the main list.
        .then(async data => {
          const items = await applyDeviceFilters(data.items, filters);
          if (!cancelled) setFavoriteRecipesFull(items);
        })
        .catch(error => { if (!cancelled) setFavoriteError(error instanceof Error ? error.message : t('recipes.favoritesLoadError')); })
        .finally(() => { if (!cancelled) setLoadingFavorites(false); });
    }, typing ? 400 : 0);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [favoritesOnly, search, filters, sort, favoriteReload, t]);

  const removeFilter = (key: FilterKey, value: string) => {
    if (isLimitFilterKey(key)) {
      applyFilters({ ...filters, [key]: undefined });
      return;
    }
    applyFilters({ ...filters, [key]: filters[key].filter(v => v !== value) });
  };

  const openFilter = () => {
    setShowFilter(true);
    ensureLoaded();
  };

  const handleRandom = async () => {
    setRandomizing(true);
    try {
      // Mealie's random pick cannot apply time or nutrition limits: draw from the complete filtered list instead.
      const recipe = hasDeviceFilters(filters)
        ? recipes[Math.floor(Math.random() * recipes.length)]
        : await api.getRandomRecipe({
          search: search || undefined,
          ...recipeFilterQuery(filters),
        });
      if (!recipe) { Alert.alert(t('recipes.noRecipesFoundAlert')); return; }
      navigation.navigate('RecipeDetail', { slug: recipe.slug, name: recipe.name });
    } catch (e) {
      Alert.alert(t('common.error'), e instanceof Error ? e.message : t('recipes.genericRandomError'));
    } finally {
      setRandomizing(false);
    }
  };

  // Memoized because this filters (and re-sorts) the FULL recipe set, which the
  // favorites-only fetch pulls in one page — recomputing it on every render also
  // handed FlatList a new array identity each time, re-rendering the whole list.
  const displayedRecipes = React.useMemo(() => (
    favoritesOnly
      // `recipes` is already sorted by the hook; this parallel favorites-only
      // set is fetched here instead, so it needs the same client-side sort pass.
      ? applyClientSideSort(
          favoriteRecipesFull.filter(r => favoriteIds.has(r.id)),
          sort,
          favoriteIds,
        )
      : recipes
  ), [favoritesOnly, favoriteRecipesFull, favoriteIds, sort, recipes]);
  const showLoading = favoritesOnly ? loadingFavorites : loading;
  const displayError = favoritesOnly ? favoriteError : error;
  const retry = () => { if (favoritesOnly) setFavoriteReload(value => value + 1); else refresh(); };

  const confirmDelete = (recipe: RecipeSummary) => {
    Alert.alert(t('recipeDetail.deleteRecipeMsg', { name: recipe.name }), t('recipes.quick.irreversible'), [
      { text: t('common.cancel'), style: 'cancel' },
      { text: t('recipeDetail.delete'), style: 'destructive', onPress: async () => {
        if (deleting.current) return;
        deleting.current = true;
        try {
          await api.deleteRecipe(recipe.slug, recipe.name, recipe.id);
          setFavoriteRecipesFull(previous => previous.filter(item => item.id !== recipe.id));
          setFavoriteReload(value => value + 1);
          void refresh();
        } catch {
          Alert.alert(t('common.error'), t('recipeDetail.genericDeleteRecipeError'));
        } finally { deleting.current = false; }
      } },
    ]);
  };
  const target = menu?.recipe;
  const starred = !!target && favoriteIds.has(target.id);
  const menuOptions: LibraryOption[] = target ? [
    { icon: 'heart', label: t(starred ? 'recipes.quick.unfavorite' : 'recipes.quick.favorite'), filled: starred,
      disabled: isFavoriteSaving(target.id), run: async () => {
        if (!isFavoriteSaving(target.id) && !await toggleFavorite(target.id, target.slug))
          Alert.alert(t('common.error'), t('recipeHeader.favoriteFailed'));
      } },
    { icon: 'basket', label: t('recipes.quick.shopping'), run: () => setPicker({ kind: 'shopping', recipe: target }) },
    { icon: 'calendar', label: t('recipes.quick.plan'), run: () => setPicker({ kind: 'plan', recipe: target }) },
    { icon: 'book', label: t('recipes.quick.book'), run: () => setPicker({ kind: 'book', recipe: target }) },
    { icon: 'trash', label: t('recipeDetail.delete'), destructive: true, run: () => confirmDelete(target) },
  ] : (['compact', 'expanded', 'grid'] as const).map(key => ({
    icon: viewIcons[key], label: t(`recipes.view.${key}`), selected: key === view, disabled: !viewReady,
    run: () => { if (key !== view) chooseRecipeView(key); },
  }));

  // As Norish's Recipes: Today on top, then Your library with its actions, the search, the quick filters
  // and the recipes. Everything scrolls together; the header is one element, so the search field keeps
  // its focus and its keyboard while the results change under it.
  const libraryHeader = <View style={styles.listHeader}>
    <TodayPlan
      onOpen={(slug, name) => navigation.navigate('RecipeDetail', { slug, name })}
      onCook={(slug, name) => navigation.navigate('RecipeDetail', { slug, name, cook: true })}
      onShowPlanning={() => navigation.getParent<NavigationProp<MainTabParams>>()?.navigate('MealPlan')} />
    <View style={styles.libraryRow}>
      <AppIcon name="book" size={22} color={colors.accentIcon} />
      <Text style={styles.libraryTitle} accessibilityRole="header">{t('recipes.today.library')}</Text>
      <View style={styles.libraryActions}>
        <View ref={viewAnchor} collapsable={false}>
          <ActionButton label={t(`recipes.view.${view}`)} icon={viewIcons[view]} compact appearance="plain" disabled={!viewReady}
            expanded={!!menu && !target} onPress={() => { if (viewAnchor.current) setMenu({ anchor: viewAnchor.current }); }} />
        </View>
        <ActionButton label={t('recipes.useIngredients')} icon="carrot" compact appearance="plain" onPress={() => setShowSuggestions(true)} />
        <ActionButton label={t('addRecipe.title')} icon="plus" compact primary onPress={() => navigation.navigate('AddRecipe')} />
      </View>
    </View>
    <View style={styles.searchRow}>
      <SearchField containerStyle={styles.searchBar}
        placeholder={t('recipes.searchPlaceholder')}
        accessibilityLabel={t('recipes.searchLabel')}
        placeholderTextColor={colors.textDisabled}
        value={search}
        onChangeText={setSearch}
        autoCapitalize="none"
        autoCorrect={false}
        onClear={() => setSearch('')}
      />
      <ActionButton label={t('common.randomRecipe')} icon="shuffle" compact loading={randomizing} onPress={handleRandom} />
      <FiltersButton count={activeFilterCount} onPress={openFilter}
        label={activeFilterCount ? t('recipes.filtersWithCount', { count: activeFilterCount }) : t('recipes.filters')} />
    </View>
    <RecipeTypeFilter categories={options.categories} selected={filters.categories}
      favoritesOnly={favoritesOnly} onToggleFavorites={() => setFavoritesOnly(value => !value)}
      onSelect={slug => applyShortcut(selectRecipeCategory(filters, slug))}
      tags={{ options: options.tags, selected: filters.tags, error: filterError, loading: filterLoading && !filterLoaded,
        onOpen: () => { void ensureLoaded(); },
        onApply: tags => applyShortcut({ ...filters, tags }) }} />
    {/* The Tags shortcut already shows the count and opens the selection. */}
    <ActiveFilterChips filters={{ ...filters, tags: [] }} options={options} onRemove={removeFilter} />
  </View>;

  return (
    <View style={[styles.container, { paddingTop: insets.top + 12 }]}>
      {/* The tab's title stays on top; Your library under Today carries the recipes' own actions. */}
      <ScreenHeading title={t('navigation.recipes')} variant="compact" />
      <FlatList showsVerticalScrollIndicator={false} scrollEventThrottle={16}
        onScroll={event => {
          onTabBarScroll(event);
          const { contentOffset, layoutMeasurement } = event.nativeEvent;
          visibleBottom.current = Math.ceil(Math.max(0, contentOffset.y) + layoutMeasurement.height);
        }}
        key={view}
        onViewableItemsChanged={trackVisible}
        data={displayError ? [] : displayedRecipes}
        numColumns={view === 'grid' ? 2 : 1}
        columnWrapperStyle={view === 'grid' ? styles.gridRow : undefined}
        keyExtractor={item => item.id}
        ListHeaderComponent={libraryHeader}
        ListEmptyComponent={displayError ? (
          <View style={styles.errorContainer}>
            <Text style={styles.errorText}>{displayError}</Text>
            <ActionButton label={t('common.retry')} icon="refresh" onPress={retry} />
          </View>
        ) : showLoading ? (
          <View style={styles.loadingContainer}>
            <DelayedSpinner color={colors.primary} size="large" />
          </View>
        ) : (
          <EmptyCard placement="page"
            icon={favoritesOnly ? 'heart' : 'utensils'}
            action={favoritesOnly || search || activeFilterCount ? { label: t('recipes.viewAll'), onPress: () => { setFavoritesOnly(false); setSearch(''); applyFilters(EMPTY_FILTERS); } } : { label: t('addRecipe.title'), onPress: () => navigation.navigate('AddRecipe') }}
            title={favoritesOnly
              ? t('recipes.emptyFavoritesTitle')
              : search || activeFilterCount ? t('recipes.emptySearchTitle') : t('recipes.emptyTitle')}
            hint={favoritesOnly
              ? t('recipes.emptyFavoritesSubtitle')
              : search || activeFilterCount ? t('recipes.emptySearchSubtitle') : t('recipes.emptySubtitle')}
          />
        )}
        renderItem={({ item }) => (
          <RecipeCard
            recipe={item}
            variant={view}
            loadCalories={visibleIds.has(item.id)}
            onLongPress={(anchor, preview) => {
              mediumImpact();
              setMenu({ anchor, recipe: item, preview });
            }}
            style={{ marginHorizontal: 0 }}
            onPress={() => navigation.navigate('RecipeDetail', { slug: item.slug, name: item.name })}
          />
        )}
        onRefresh={favoritesOnly ? undefined : pullToRefresh}
        refreshing={refreshing}
        onEndReached={favoritesOnly ? undefined : loadMore}
        onEndReachedThreshold={0.3}
        contentContainerStyle={[styles.list, { paddingBottom: tabBarHeight + spacing.lg, minHeight: filterMinHeight }]}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        ListFooterComponent={loadingMore
          ? <ActivityIndicator color={colors.primary} style={styles.footerLoader} />
          : undefined
        }
      />

      <LibraryMenu anchor={menu?.anchor ?? null} title={target?.name ?? t('recipes.view.title')} preview={menu?.preview}
        options={menuOptions} onClose={() => setMenu(undefined)} />
      {picker && (picker.kind === 'plan'
        ? <RecipePlanDialog visible recipe={picker.recipe} onClose={() => setPicker(undefined)} />
        : <RecipeDestinationSheet kind={picker.kind} recipe={picker.recipe} onClose={() => setPicker(undefined)} />)}

      <RecipeSuggestionsSheet visible={showSuggestions} onClose={() => setShowSuggestions(false)}
        onOpenRecipe={(slug, name) => navigation.navigate('RecipeDetail', { slug, name })} />

      <RecipeFilterModal
        visible={showFilter}
        loading={filterLoading}
        loaded={filterLoaded}
        error={filterError}
        onRetry={() => { void ensureLoaded(); }}
        options={options}
        filters={filters}
        onApply={(next, order, favorites) => {
          setFavoritesOnly(favorites);
          void applyFilters(next, order);
        }}
        sort={sort}
        favoritesOnly={favoritesOnly}
        onClose={() => setShowFilter(false)}
      />
    </View>
  );
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  searchRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingHorizontal: layout.screenInset, paddingBottom: spacing.sm },
  searchBar: { flex: 1, borderRadius: corners.pill },
  // The header runs to the screen's edges: Today's row and the quick filters scroll edge to edge.
  listHeader: { marginHorizontal: -layout.screenInset },
  libraryRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: layout.screenInset, paddingTop: 28, paddingBottom: spacing.md },
  // Same type as the Today heading above it: it marks where the plan ends and the recipes begin.
  libraryTitle: { flex: 1, minWidth: 0, color: colors.textPrimary, fontSize: 24, lineHeight: 30, fontWeight: '600' },
  libraryActions: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  gridRow: { justifyContent: 'space-between', alignItems: 'stretch' },
  list: { paddingHorizontal: layout.screenInset, paddingTop: spacing.xs },
  loadingContainer: { paddingVertical: spacing.xl, alignItems: 'center', justifyContent: 'center' },
  errorContainer: { paddingVertical: spacing.xl, alignItems: 'center', justifyContent: 'center', gap: spacing.md },
  errorText: { color: colors.error, fontSize: typography.size.md, textAlign: 'center', paddingHorizontal: spacing.xl },
  footerLoader: { paddingVertical: spacing.lg },
});
