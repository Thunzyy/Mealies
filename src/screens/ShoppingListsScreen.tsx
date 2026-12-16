import DelayedSpinner from '../components/DelayedSpinner';
import { useEffect, useRef, useState } from 'react';
import { FlatList, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { AppAlert as Alert } from '../lib/appAlert';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import type { BottomTabNavigationProp } from '@react-navigation/bottom-tabs';
import { type RouteProp, StackActions, useIsFocused } from '@react-navigation/native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useTranslation } from 'react-i18next';
import { useShoppingLists } from '../hooks/useShoppingLists';
import { useAuth } from '../context/AuthContext';
import { chooseShoppingPreference, restoreShoppingPreference, shoppingPreferenceKey, ShoppingDefaultEntry } from '../lib/shoppingPreference';
import AppIcon from '../components/AppIcon';
import FormDialog from '../components/FormDialog';
import FormField from '../components/FormField';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useBottomTabBarHeight } from '@react-navigation/bottom-tabs';
import { useTabBarScroll } from '../navigation/tabBarMinimize';
import ScreenHeading from '../components/ScreenHeading';
import ActionButton from '../components/ActionButton';
import AppCard from '../components/AppCard';
import { EmptyCard } from '../components/controls/EmptyCard';
import { type ThemeColors, useThemedStyles, useTheme, corners, layout, spacing, typography } from '../theme';
import type { MainTabParams, ShoppingStackParams } from '../navigation/RootNavigator';
import type { ShoppingList } from '../types';

type Props = {
  navigation: NativeStackNavigationProp<ShoppingStackParams, 'ShoppingLists'>;
  route: RouteProp<ShoppingStackParams, 'ShoppingLists'>;
};

export default function ShoppingListsScreen({ navigation, route }: Props) {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const tabBarHeight = useBottomTabBarHeight();
  const onTabBarScroll = useTabBarScroll();
  const { lists, loading, error, refresh, createList, deleteList } = useShoppingLists();
  const { serverUrl, user } = useAuth();
  const preferenceKey = shoppingPreferenceKey(serverUrl, user?.id ?? '');
  const currentScope = useRef(preferenceKey);
  currentScope.current = preferenceKey;
  const focused = useIsFocused();
  const defaultEntry = useRef(new ShoppingDefaultEntry());
  const [refreshing, setRefreshing] = useState(false);
  const [tabEntry, setTabEntry] = useState(0);
  const [openingList, setOpeningList] = useState<string | null>(null);
  const opening = useRef(false);
  const [showCreate, setShowCreate] = useState(false);
  const [newName, setNewName] = useState('');
  const [creating, setCreating] = useState(false);
  const createInFlight = useRef(false);

  useEffect(() => {
    const tabNavigation = navigation.getParent<BottomTabNavigationProp<MainTabParams, 'Shopping'>>();
    const enterTab = () => {
      const state = navigation.getState();
      defaultEntry.current.enterTab(state.routes[state.index]?.name === 'ShoppingLists');
      setTabEntry(entry => entry + 1);
    };
    const stopFocus = tabNavigation?.addListener('focus', enterTab);
    const stopPress = tabNavigation?.addListener('tabPress', () => {
      if (tabNavigation.isFocused()) enterTab();
    });
    return () => { stopFocus?.(); stopPress?.(); };
  }, [navigation]);

  useEffect(() => {
    const chooseList = route.params?.chooseList === true;
    // The tab is preloaded after launch: the default list opens then, unseen, so entering the
    // tab shows it at once instead of the chooser followed by a transition.
    if (!focused && (chooseList || !defaultEntry.current.waiting())) return;
    const shouldOpen = defaultEntry.current.consume(chooseList);
    if (chooseList) navigation.setParams({ chooseList: false });
    if (!shouldOpen || !preferenceKey) { if (focused) void refresh(true); return; }
    let active = true;
    const chooserOnTop = () => {
      const state = navigation.getState();
      return state.routes[state.index]?.name === 'ShoppingLists';
    };
    restoreShoppingPreference(AsyncStorage, preferenceKey, () => refresh(true),
      () => active && !opening.current && currentScope.current === preferenceKey && chooserOnTop(),
    ).then(list => {
      // A push never brings a preloaded tab forward, unlike navigate.
      if (list) navigation.dispatch(StackActions.push('ShoppingListDetail', { listId: list.id, listName: list.name, instant: true }));
    }).catch(() => {
      // A failed refresh leaves the chooser usable.
    });
    return () => { active = false; };
  }, [focused, tabEntry, preferenceKey, refresh, navigation, route.params?.chooseList]);

  const handleChooseList = async (list: ShoppingList) => {
    if (opening.current || !preferenceKey) return;
    opening.current = true;
    setOpeningList(list.id);
    try {
      // Selecting a list becomes the default only after local persistence succeeds.
      await chooseShoppingPreference(AsyncStorage, preferenceKey, list,
        () => currentScope.current === preferenceKey && navigation.isFocused(),
        chosen => navigation.navigate('ShoppingListDetail', { listId: chosen.id, listName: chosen.name }),
      );
    } catch {
      if (currentScope.current === preferenceKey && navigation.isFocused()) {
        Alert.alert(t('common.error'), t('shopping.defaultSaveError'));
      }
    } finally {
      opening.current = false;
      setOpeningList(null);
    }
  };

  const handleCreate = async () => {
    const name = newName.trim();
    if (!name || createInFlight.current) return;
    createInFlight.current = true;
    setCreating(true);
    try {
      await createList(name);
      setNewName('');
      setShowCreate(false);
    } catch (e) {
      Alert.alert(t('common.error'), e instanceof Error ? e.message : t('shopping.genericCreateError'));
    } finally {
      createInFlight.current = false;
      setCreating(false);
    }
  };

  const handleDelete = (id: string, name: string) => {
    Alert.alert(t('shopping.deleteListTitle'), t('shopping.deleteListMsg', { name }), [
      { text: t('common.cancel'), style: 'cancel' },
      { text: t('shopping.delete'), style: 'destructive', onPress: () => {
        deleteList(id).catch(error => Alert.alert(t('common.error'), error instanceof Error ? error.message : t('shopping.genericDeleteError')));
      } },
    ]);
  };

  return (
    <View style={[styles.container, { paddingTop: insets.top + 20 }]}>
      <ScreenHeading
        title={t('navigation.shopping')}
        actions={<ActionButton label={t('shopping.createList')} icon="plus" compact primary onPress={() => setShowCreate(true)} />}
      />

      {loading && !lists.length ? (
        <View style={styles.centered}>
          <DelayedSpinner color={colors.primary} size="large" />
        </View>
      ) : error ? (
        <View style={styles.centered}>
          <Text style={styles.errorText}>{error}</Text>
          <ActionButton label={t('common.retry')} icon="refresh" onPress={() => { void refresh(); }} />
        </View>
      ) : lists.length === 0 ? (
        <EmptyCard placement="page" icon="basket" title={t('shopping.emptyTitle')} hint={t('shopping.emptySubtitle')} action={{ label: t('shopping.createList'), onPress: () => setShowCreate(true) }} />
      ) : (
        <FlatList showsVerticalScrollIndicator={false} onScroll={onTabBarScroll} scrollEventThrottle={16}
          data={lists}
          keyExtractor={item => item.id}
          onRefresh={() => { setRefreshing(true); void refresh().finally(() => setRefreshing(false)); }}
          refreshing={refreshing}
          contentContainerStyle={[styles.list, { paddingBottom: tabBarHeight + spacing.lg }]}
          keyboardShouldPersistTaps="handled"
          renderItem={({ item }) => (
            <AppCard><TouchableOpacity
              style={styles.listCard}
              onPress={() => { void handleChooseList(item); }}
              disabled={openingList !== null}
              accessibilityRole="button"
              accessibilityLabel={item.name}
              accessibilityState={{ disabled: openingList !== null, busy: openingList === item.id }}
              onLongPress={() => handleDelete(item.id, item.name)}
              activeOpacity={0.75}
            >
              <View style={styles.listIcon}><AppIcon name="basket" size={23} color={colors.accentIcon} /></View>
              <Text style={styles.listName}>{item.name}</Text>
              {openingList === item.id ? <DelayedSpinner color={colors.primary} /> : <AppIcon name="chevron-right" size={20} />}
            </TouchableOpacity></AppCard>
          )}
        />
      )}

      <FormDialog visible={showCreate} title={t('shopping.newListTitle')} busy={creating} onClose={() => { setShowCreate(false); setNewName(''); }}>
            <FormField
              label={t('shopping.listNamePlaceholder')}
              value={newName}
              onChangeText={setNewName}
              isDisabled={creating}
              autoFocus
              onSubmitEditing={handleCreate}
            />
            <View style={styles.modalActions}>
              <ActionButton label={t('common.cancel')} disabled={creating} onPress={() => { setShowCreate(false); setNewName(''); }} />
              <ActionButton label={t('shopping.create')} primary loading={creating} disabled={!newName.trim()} onPress={handleCreate} />
            </View>
      </FormDialog>
    </View>
  );
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  centered: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: spacing.md },
  list: { paddingHorizontal: layout.screenInset, gap: layout.cardGap },
  listCard: {
    flexDirection: 'row', alignItems: 'center',
    minHeight: layout.touchTarget, gap: layout.cardPadding,
  },
  listIcon: { width: 48, height: 48, borderRadius: corners.image, backgroundColor: colors.primaryLight, alignItems: 'center', justifyContent: 'center' },
  listName: { flex: 1, fontSize: typography.size.lg, fontWeight: typography.weight.semibold, color: colors.textPrimary },
  errorText: { color: colors.error, fontSize: typography.size.md },
  modalActions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
});
