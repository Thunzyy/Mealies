import { reviewAfterCompletion } from '../lib/storeReview';
import DelayedSpinner from '../components/DelayedSpinner';
import AppIcon from '../components/AppIcon';
import ShoppingQuantityDialog from '../components/ShoppingQuantityDialog';
import AppSheet from '../components/AppSheet';
import { useReducedMotion } from '../hooks/useReducedMotion';
import ShoppingItemPhoto from '../components/ShoppingItemPhoto';
import ShoppingAddSheet from '../components/ShoppingAddSheet';
import ShoppingAssignmentDialog from '../components/ShoppingAssignmentDialog';
import React, { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { AppState, BackHandler, Image, Keyboard, KeyboardAvoidingView, Pressable, StyleSheet, Text, TouchableOpacity, View, ScrollView, Linking, type ViewProps } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { Easing, FadeIn, FadeOut, LayoutAnimationConfig, LinearTransition, ReduceMotion, useAnimatedReaction, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import * as Haptics from 'expo-haptics';
import { successHaptic } from '../lib/successHaptic';
import { AppAlert as Alert } from '../lib/appAlert';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { RouteProp, useFocusEffect } from '@react-navigation/native';
import { useFocusedBesideSheets, useFocusEffectBesideSheets } from '../navigation/sheetFocus';
import { useTranslation } from 'react-i18next';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useBottomTabBarHeight } from '@react-navigation/bottom-tabs';
import { useTabBarScroll } from '../navigation/tabBarMinimize';
import { useShoppingListDetail } from '../hooks/useShoppingLists';
import { useAuthenticatedImage } from '../hooks/useAuthenticatedImage';
import { findPossibleMatchIds } from '../lib/shoppingMatch';
import { groupShoppingItems } from '../lib/shoppingPresentation';
import { groupShoppingModeItems, type ShoppingModeGroup } from '../lib/shoppingMode';
import { emptyShoppingSelection, selectedShoppingItems, shoppingSelectionReducer } from '../lib/shoppingSelection';
import { useAuth } from '../context/AuthContext';
import { getBrowserServer, openMealieBrowser } from '../lib/browserTransport';
import { EmptyCard } from '../components/controls/EmptyCard';
import ActionButton from '../components/ActionButton';
import AppCard from '../components/AppCard';
import { Card, SliceHairline } from '../components/controls/Card';
import { IconCircle } from '../components/controls/IconButton';
import ScreenHeading from '../components/ScreenHeading';
import { actorFromUser, canReadShoppingChoice, isShoppingItemAssignable, readShoppingCollaboration, ShoppingAttributionError, ShoppingCollaborationError, type ShoppingActor } from '../lib/shoppingCollaboration';
import { itemRecipeNames } from '../lib/shoppingRecipeSource';
import { shoppingAssignees } from '../lib/shoppingAssignment';
import { api } from '../lib/mealieApi';
import { canDropOn, dropAssignee, itemsToDrop, movesSomething, withPendingMoves } from '../lib/shoppingDrop';
import { droppedOnGroup, shoppingDragRows, type ShoppingDragHeading, type ShoppingDragItem } from '../lib/shoppingDragRows';
import { DragHandle, DragList, DragScrollView, useDragCard, useIsCarried, type Drop } from '../components/controls/dragList';
import { type ThemeColors, useThemedStyles, useTheme, corners, layout, motion, spacing, typography } from '../theme';
import type { ShoppingListItem, ShoppingListRecipeRef } from '../types';
import type { ShoppingStackParams } from '../navigation/RootNavigator';

/** Mealie profile photo of a list collaborator; a person icon stands in when none is set. */
function ActorAvatar({ id, size = 16 }: { id: string; size?: number }) {
  const { serverUrl, token } = useAuth();
  const styles = useThemedStyles(createStyles);
  const uri = serverUrl ? serverUrl + '/api/media/users/' + encodeURIComponent(id) + '/profile.webp' : undefined;
  const image = useAuthenticatedImage(uri, token ?? '');
  const [failed, setFailed] = useState('');
  return (
    <View style={[styles.actorAvatar, { width: size, height: size, borderRadius: size / 2 }]} accessible={false} importantForAccessibility="no-hide-descendants">
      {image && uri && failed !== uri
        ? <Image source={image} style={{ width: size, height: size }} onError={() => setFailed(uri)} />
        : <AppIcon name="users" size={Math.round(size * 0.6)} />}
    </View>
  );
}

// Checking an item moves it to the cart. The row fades out where it was and in where it lands while its
// neighbours close the gap, so nothing jumps. Reduced motion keeps the fades and drops the movement.
const EASE_OUT = Easing.bezier(...motion.easeOut);
const ROW_ENTER = FadeIn.duration(180).easing(EASE_OUT).reduceMotion(ReduceMotion.Never);
const ROW_EXIT = FadeOut.duration(120).easing(EASE_OUT).reduceMotion(ReduceMotion.Never);
const ROW_REFLOW = LinearTransition.duration(200).easing(EASE_OUT).reduceMotion(ReduceMotion.System);
const reflowing = { entering: ROW_ENTER, exiting: ROW_EXIT, layout: ROW_REFLOW } as const;
const GROUP_RADIUS = 22;

/** Measure the heading or individual article for the drop outline. */
function DragCardView(props: ViewProps) {
  const onCard = useDragCard();
  return <View {...props} onLayout={onCard} />;
}

function ModeItemCard({ entry, carriedCount, children }: { entry: ShoppingDragItem; carriedCount: number; children: React.ReactNode }) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const carried = useIsCarried();
  if (carried) {
    return (
      <View style={styles.liftedShadow}>
        {carriedCount > 1
          ? <View style={[styles.liftedCard, styles.dragCount]}>
            <AppIcon name="basket" size={18} color={colors.accentIcon} />
            <Text style={styles.dragCountText} numberOfLines={1}>{t('shopping.dragItems', { count: carriedCount })}</Text>
          </View>
          : <View style={styles.liftedCard}>{children}</View>}
      </View>
    );
  }
  return (
    <Animated.View entering={ROW_ENTER} exiting={ROW_EXIT} style={entry.top && !entry.labelled ? styles.cardGapAbove : null}>
      <DragCardView style={[styles.groupRow, entry.top && styles.groupTop, entry.bottom && styles.groupBottom]}>
        <DragHandle><View>{children}</View></DragHandle>
      </DragCardView>
    </Animated.View>
  );
}

// The opaque row uncovers fixed-size actions. Even a full swipe only opens the menu.
function ShoppingSwipe({ name, enabled, onEdit, onAssign, onRemove, children, reduced }: {
  reduced: boolean; onAssign?: () => void;
  name: string; enabled: boolean; onEdit: () => void; onRemove: () => void; children: React.ReactNode;
}) {
  const { t } = useTranslation();
  const styles = useThemedStyles(createStyles);
  const { colors } = useTheme();
  const count = onAssign ? 3 : 2;
  const reveal = count * 48 + 8;
  const offset = useSharedValue(0);
  const origin = useSharedValue(0);
  const [open, setOpen] = useState(false);
  useEffect(() => { offset.value = 0; setOpen(false); }, [enabled, reveal, offset]);
  const settle = (show: boolean) => {
    offset.value = withTiming(show ? -reveal : 0, { duration: reduced ? 0 : 180 });
    setOpen(show);
  };
  const tick = () => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => undefined); };
  useAnimatedReaction(() => offset.value < -reveal * 0.85, (past, before) => {
    if (past && before === false) scheduleOnRN(tick);
  }, [reveal]);
  const base = Gesture.Pan().runOnJS(true).enabled(enabled).failOffsetY([-10, 10]);
  const pan = (open ? base.activeOffsetX([-12, 12]) : base.activeOffsetX([-12, 100000]).failOffsetX([-100000, 12]))
    .onBegin(() => { origin.value = offset.value; })
    .onUpdate(event => { offset.value = Math.max(-reveal, Math.min(0, origin.value + event.translationX)); })
    .onEnd(event => settle(offset.value + event.velocityX * 0.1 < -reveal * 0.4))
    .onFinalize((_event, success) => { if (!success && offset.value !== origin.value) settle(open); });
  const rowStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: offset.value }],
    borderRadius: Math.min(GROUP_RADIUS, -offset.value / 3),
  }));
  return <View style={styles.swipeClip}>
    <View style={[styles.swipePanel, { width: reveal }]} pointerEvents={open ? 'auto' : 'none'}
      accessibilityElementsHidden={!open} importantForAccessibility={open ? 'auto' : 'no-hide-descendants'}>
      <View style={styles.swipeButton}>
        <Pressable style={styles.swipeTarget} accessibilityRole="button"
          accessibilityLabel={t('shopping.editQuantity', { name })} onPress={() => { settle(false); onEdit(); }}>
          <View style={[styles.swipePill, styles.swipeEdit]}>
            <AppIcon name="pencil" size={20} color={colors.textInverse} />
          </View>
        </Pressable>
      </View>
      {onAssign && <View style={styles.swipeButton}>
        <Pressable style={styles.swipeTarget} accessibilityRole="button"
          accessibilityLabel={t('shopping.assignAction') + ' · ' + name} onPress={() => { settle(false); onAssign(); }}>
          <View style={[styles.swipePill, styles.swipeAssign]}>
            <AppIcon name="users" size={20} color={colors.textPrimary} />
          </View>
        </Pressable>
      </View>}
      <View style={styles.swipeButton}>
        <Pressable style={styles.swipeTarget} accessibilityRole="button"
          accessibilityLabel={t('shopping.deleteItemLabel', { name })} onPress={() => { settle(false); onRemove(); }}>
          <View style={[styles.swipePill, styles.swipeDelete]}>
            <AppIcon name="trash" size={20} color={colors.onPhoto} />
          </View>
        </Pressable>
      </View>
    </View>
    <GestureDetector gesture={pan}>
      <Animated.View style={[styles.roundedRow, rowStyle]}>
        {children}
        {open && <Pressable style={StyleSheet.absoluteFill} accessibilityRole="button" accessibilityLabel={t('common.close')}
          onPress={() => settle(false)} />}
      </Animated.View>
    </GestureDetector>
  </View>;
}

type Props = {
  navigation: NativeStackNavigationProp<ShoppingStackParams, 'ShoppingListDetail'>;
  route: RouteProp<ShoppingStackParams, 'ShoppingListDetail'>;
};

// Changes made by another shopper show up within this delay while the list is open and the app is
// in the foreground (and at once on returning to it). Every 5 s cost 24 requests a minute.
const SHOPPING_SYNC_MS = 15_000;

export default function ShoppingListDetailScreen({ navigation, route }: Props) {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const { t } = useTranslation();
  const { serverUrl, token, user } = useAuth();
  const insets = useSafeAreaInsets();
  const tabBarHeight = useBottomTabBarHeight();
  const onTabBarScroll = useTabBarScroll();
  const { listId, listName } = route.params;
  // Only the preloaded push is instant. Restore the stack transition for Back.
  useEffect(() => {
    if (!route.params.instant) return;
    const frame = requestAnimationFrame(() => navigation.setParams({ instant: false }));
    return () => cancelAnimationFrame(frame);
  }, [navigation, route.params.instant]);
  // Its own sheets cover the list without leaving it.
  const reduced = useReducedMotion();
  const screenFocused = useFocusedBesideSheets();
  const modeScope = useMemo(() => ({ serverUrl, token, userId: user?.id, listId }), [serverUrl, token, user?.id, listId]);
  const latestModeScope = useRef(modeScope);
  latestModeScope.current = modeScope;
  const [itemMenu, setItemMenu] = useState<{ id: string; scope: typeof modeScope } | null>(null);
  const removing = useRef(false);
  const [quantityEditor, setQuantityEditor] = useState<{ item: ShoppingListItem; scope: typeof modeScope } | null>(null);
  const [addItemScope, setAddItemScope] = useState<typeof modeScope | null>(null);
  const addItemIntent = useRef<typeof modeScope | null>(null);
  const quantityEditIntent = useRef<typeof quantityEditor>(null);
  const [shoppingModeScope, setShoppingModeScope] = useState<typeof modeScope | null>(null);
  const shoppingMode = shoppingModeScope === modeScope;
  const [activeRecipeFilter, setActiveRecipeFilter] = useState<string | null>(null);
  const selectionScope = useMemo(() => ({ modeScope, activeRecipeFilter }), [modeScope, activeRecipeFilter]);
  const latestSelectionScope = useRef(selectionScope);
  latestSelectionScope.current = selectionScope;
  type AssignmentIntent = { items: ShoppingListItem[]; scope: typeof modeScope; batch: boolean; mode: number; epoch: number };
  const [assignmentEditor, setAssignmentEditor] = useState<AssignmentIntent | null>(null);
  const assignmentIntent = useRef<AssignmentIntent | null>(null);
  const [selection, dispatchSelection] = useReducer(shoppingSelectionReducer, undefined, emptyShoppingSelection);
  const activeSelection = useRef<typeof selectionScope | null>(null);
  const selectionEpoch = useRef(0);
  const selecting = shoppingMode && selection.active && activeSelection.current === selectionScope;
  const batchInProgress = useRef(false);
  const [claimingBatch, setClaimingBatch] = useState(false);
  // Drag to assign: the held article and the articles it carries (the selection it belongs to, or itself).
  const [carrying, setCarrying] = useState<{ id: string; ids: ReadonlySet<string> } | null>(null);
  // Dropped rows show in their new group at once; the writes run in the background, one after another.
  const [pendingMoves, setPendingMoves] = useState<ReadonlyMap<string, ShoppingActor | null>>(() => new Map());
  // The people a row may be dropped on: the household, read once per shopping session.
  const [assignableIds, setAssignableIds] = useState<ReadonlySet<string> | null>(null);
  const dropQueue = useRef<{ ids: string[]; assignee: ShoppingActor | null }[]>([]);
  const dropWorker = useRef(false);
  const mounted = useRef(false);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const clearSelection = useCallback(() => {
    selectionEpoch.current += 1;
    activeSelection.current = null;
    if (mounted.current) dispatchSelection({ type: 'cancel' });
  }, []);
  useEffect(() => { clearSelection(); }, [clearSelection, selectionScope]);
  const activeMode = useRef<typeof modeScope | null>(null);
  activeMode.current = shoppingMode ? modeScope : null;
  const modeEpoch = useRef(0);
  useEffect(() => {
    activeMode.current = null;
    setShoppingModeScope(null);
    return () => { activeMode.current = null; modeEpoch.current += 1; };
  }, [modeScope]);
  const {
    list, labels, loading, error, refresh,
    addItem, toggleItem, updateQuantity, assignItems, deleteItem, finishShopping,
    removeRecipe, mergeDuplicates, duplicateCount,
    mergeBusy, mergeBlocked, mergeBlockedReason, clearMergeBlock, mutationBusy,
  } = useShoppingListDetail(listId);
  const currentItems = useRef(list?.listItems ?? []);
  currentItems.current = list?.listItems ?? [];

  useFocusEffectBesideSheets(useCallback(() => () => {
    assignmentIntent.current = null;
    setAssignmentEditor(null);
    quantityEditIntent.current = null;
    setQuantityEditor(null);
    addItemIntent.current = null;
    setAddItemScope(null);
    setItemMenu(null);
  }, []));

  const editQuantity = (item: ShoppingListItem) => {
    if (selecting || mutationBusy || batchInProgress.current || !screenFocused()) return;
    const editor = { item, scope: modeScope };
    quantityEditIntent.current = editor;
    setQuantityEditor(editor);
  };
  const closeQuantityEditor = () => {
    quantityEditIntent.current = null;
    setQuantityEditor(null);
  };

  useFocusEffectBesideSheets(useCallback(() => {
    void refresh(true);
    const interval = setInterval(() => { if (AppState.currentState === 'active') void refresh(true); }, SHOPPING_SYNC_MS);
    const subscription = AppState.addEventListener('change', state => { if (state === 'active') void refresh(true); });
    return () => { modeEpoch.current += 1; clearSelection(); clearInterval(interval); subscription.remove(); };
  }, [clearSelection, refresh]));

  useFocusEffect(useCallback(() => {
    if (!selecting) return;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => { clearSelection(); return true; });
    return () => subscription.remove();
  }, [clearSelection, selecting]));

  const explainError = (error: Error | null) => error instanceof ShoppingCollaborationError
    ? t(`shopping.collaborationError_${error.code}`)
    : error instanceof ShoppingAttributionError ? t('shopping.attributionIncomplete')
    : error instanceof Error ? error.message : t('shopping.verifyBeforeRetry');

  const finishing = useRef(false);
  const [checkingOut, setCheckingOut] = useState(false);
  const toggleShoppingMode = async () => {
    if (batchInProgress.current || finishing.current || mutationBusy || dropWorker.current || !screenFocused()) return;
    if (shoppingMode) {
      const isCurrent = () => mounted.current && latestModeScope.current === modeScope && activeMode.current === modeScope;
      finishing.current = true;
      setCheckingOut(true);
      try {
        await finishShopping(isCurrent);
        if (!isCurrent()) return;
        setActiveRecipeFilter(null);
      } catch (failure) {
        if (isCurrent() && screenFocused()) Alert.alert(t('shopping.deleteFailed'), explainError(failure instanceof Error ? failure : null));
        return;
      } finally {
        finishing.current = false;
        if (mounted.current) setCheckingOut(false);
      }
    }
    assignmentIntent.current = null;
    setAssignmentEditor(null);
    clearSelection();
    modeEpoch.current += 1;
    const next = shoppingMode ? null : modeScope;
    activeMode.current = next;
    setShoppingModeScope(next);
    if (shoppingMode && list?.listItems.some(item => item.checked)) {
      reviewAfterCompletion(route.key, () => mounted.current && !activeMode.current && latestModeScope.current === modeScope);
    }
  };

  const openAssignment = (items: ShoppingListItem[], batch = false) => {
    if (!shoppingMode || mutationBusy || batchInProgress.current || !user || !screenFocused()
      || !items.length || items.some(item => item.checked || !canReadShoppingChoice(item))) return;
    const intent = { items, batch, scope: modeScope, mode: modeEpoch.current, epoch: selectionEpoch.current };
    assignmentIntent.current = intent;
    setAssignmentEditor(intent);
  };
  const closeAssignment = () => {
    if (batchInProgress.current) return;
    assignmentIntent.current = null;
    setAssignmentEditor(null);
  };

  const pressItem = (item: ShoppingListItem) => {
    if (batchInProgress.current || !screenFocused() || item.shoppingListId !== listId) return;
    if (!shoppingMode) { editQuantity(item); return; }
    // Selecting is local: it keeps working while a dropped row is being written.
    if (shoppingMode && activeSelection.current === selectionScope) {
      if (isShoppingItemAssignable(item)) dispatchSelection({ type: 'toggle', item, listId });
      return;
    }
    if (mutationBusy) return;
    if (selecting || (!item.checked && !canReadShoppingChoice(item))) return;
    const epoch = modeEpoch.current;
    const selectionVersion = selectionEpoch.current;
    const isCurrent = () => mounted.current && screenFocused()
      && latestModeScope.current === modeScope && modeEpoch.current === epoch && selectionEpoch.current === selectionVersion;
    const requireAssignment = readShoppingCollaboration(item).assignedTo !== null;
    void toggleItem(item, { requireAssignment, isCurrent }).catch(error => {
      if (isCurrent()) Alert.alert(t('shopping.updateFailed'), explainError(error instanceof Error ? error : null));
    });
  };

  const [adding, setAdding] = useState(false);
  const addInFlight = useRef(false);
  const [removingRecipeId, setRemovingRecipeId] = useState<string | null>(null);

  // The sheet closes only after a successful write to the current list.
  const addArticle = async (name: string, quantity?: number): Promise<boolean> => {
    const note = name.trim();
    const isCurrent = () => mounted.current && addItemIntent.current === modeScope
      && latestModeScope.current === modeScope && screenFocused();
    if (!note || addInFlight.current || mutationBusy || !isCurrent()) return false;
    addInFlight.current = true;
    setAdding(true);
    try {
      await addItem(note, quantity);
      successHaptic();
      return isCurrent();
    } catch (e) {
      if (!isCurrent()) return false;
      Alert.alert(t('common.error'), explainError(e instanceof Error ? e : null));
      // The article is in the list; only who added it could not be recorded.
      if (e instanceof ShoppingAttributionError) successHaptic();
      return e instanceof ShoppingAttributionError;
    } finally {
      addInFlight.current = false;
      if (mounted.current) setAdding(false);
    }
  };
  const openAddItem = () => {
    if (adding || addInFlight.current || mutationBusy || selecting || !list || !screenFocused()) return;
    addItemIntent.current = modeScope;
    setAddItemScope(modeScope);
  };
  const closeAddItem = () => {
    if (addInFlight.current) return;
    addItemIntent.current = null;
    setAddItemScope(null);
    Keyboard.dismiss();
  };

  const openItemMenu = (item: ShoppingListItem) => {
    if (!selecting && !mutationBusy && !removing.current && screenFocused()) setItemMenu({ id: item.id, scope: modeScope });
  };
  const handleDelete = async (item: ShoppingListItem) => {
    if (selecting || modeScope !== latestModeScope.current || removing.current || mutationBusy || !screenFocused()
      || item.shoppingListId !== listId || !currentItems.current.some(row => row.id === item.id)) return;
    removing.current = true;
    try {
      await deleteItem(item.id);
      if (mounted.current) setItemMenu(current => current?.id === item.id && current.scope === modeScope ? null : current);
    } catch (error) {
      if (modeScope === latestModeScope.current && screenFocused()) {
        Alert.alert(t('shopping.deleteFailed'), error instanceof Error ? error.message : t('shopping.verifyBeforeRetry'));
      }
    } finally { removing.current = false; }
  };

  const handleMergeDuplicates = async () => {
    Alert.alert(
      t('shopping.mergeDuplicatesTitle'),
      t('shopping.mergeDuplicatesMsg', { count: duplicateCount }),
      [
        { text: t('common.cancel'), style: 'cancel' },
        {
          text: t('shopping.merge'),
          style: 'destructive',
          onPress: async () => {
            try {
              const removed = await mergeDuplicates();
              Alert.alert(t('shopping.doneTitle'), removed ? t('shopping.removedDuplicatesMsg', { count: removed }) : t('shopping.noMergeableItems'));
            } catch (error) {
              Alert.alert(t('shopping.mergeNeedsReview'), error instanceof Error ? error.message : t('shopping.verifyBeforeRetry'));
            }
          },
        },
      ]
    );
  };

  const toggleRecipeFilter = (recipeId: string) => {
    setActiveRecipeFilter(prev => prev === recipeId ? null : recipeId);
  };

  const handleRemoveRecipe = (ref: ShoppingListRecipeRef) => {
    Alert.alert(
      t('shopping.removeRecipeTitle'),
      t('shopping.removeRecipeMsg', { name: ref.recipe.name }),
      [
        { text: t('common.cancel'), style: 'cancel' },
        {
          text: t('shopping.remove'),
          style: 'destructive',
          onPress: async () => {
            setRemovingRecipeId(ref.recipeId);
            try {
              if (activeRecipeFilter === ref.recipeId) setActiveRecipeFilter(null);
              await removeRecipe(ref.recipeId);
            } catch (e) {
              Alert.alert(t('common.error'), e instanceof Error ? e.message : t('shopping.genericRemoveRecipeError'));
            } finally {
              setRemovingRecipeId(null);
            }
          },
        },
      ]
    );
  };

  const filteredItems = useMemo(() => (list?.listItems ?? []).filter(item =>
    !activeRecipeFilter || (item.recipeReferences?.some(reference => reference.recipeId === activeRecipeFilter) ?? false)),
  [list?.listItems, activeRecipeFilter]);
  useEffect(() => {
    if (selecting) dispatchSelection({ type: 'reconcile', items: filteredItems, listId });
  }, [filteredItems, listId, selecting]);
  const selectedItems = selecting ? selectedShoppingItems(filteredItems, selection.selectedIds, listId) : [];
  const availableItems = filteredItems.filter(item => item.shoppingListId === listId && isShoppingItemAssignable(item));
  useEffect(() => {
    if (selecting && availableItems.length === 0 && !batchInProgress.current) clearSelection();
  }, [selecting, availableItems.length, claimingBatch, clearSelection]);
  const selectedIds = new Set(selectedItems.map(item => item.id));
  const unchecked = filteredItems.filter(item => !item.checked);
  const visibleCount = shoppingMode ? filteredItems.length : unchecked.length;
  const total = list?.listItems.length ?? 0;
  const done = list?.listItems.filter(i => i.checked).length ?? 0;
  const menuItem = itemMenu?.scope === modeScope ? list?.listItems.find(i => i.id === itemMenu.id) : undefined;

  const beginSelection = () => {
    if (!shoppingMode || availableItems.length === 0 || mutationBusy || batchInProgress.current || !screenFocused()
      || activeSelection.current === selectionScope) return;
    selectionEpoch.current += 1;
    activeSelection.current = selectionScope;
    dispatchSelection({ type: 'begin' });
  };

  const selectAllAvailable = () => {
    if (!selecting || availableItems.length === 0 || mutationBusy || batchInProgress.current || !screenFocused()) return;
    selectionEpoch.current += 1;
    activeSelection.current = selectionScope;
    dispatchSelection({ type: 'selectAll', items: filteredItems, listId });
  };

  const submitAssignment = async (assigneeId: string | null) => {
    const intent = assignmentIntent.current;
    const isCurrent = () => Boolean(intent && mounted.current && assignmentIntent.current === intent
      && latestModeScope.current === intent.scope && activeMode.current === intent.scope
      && modeEpoch.current === intent.mode && screenFocused()
      && (!intent.batch || (selectionEpoch.current === intent.epoch && activeSelection.current === latestSelectionScope.current)));
    if (!intent || !isCurrent() || mutationBusy || batchInProgress.current || !user) return;
    batchInProgress.current = true;
    setClaimingBatch(true);
    try {
      const result = await assignItems(intent.items, assigneeId, isCurrent);
      if (!isCurrent()) return;
      assignmentIntent.current = null;
      setAssignmentEditor(null);
      if (!result.error && result.completedIds.length === intent.items.length) {
        if (intent.batch) clearSelection();
      } else if (intent.batch) {
        dispatchSelection({ type: 'remaining', ids: result.remainingIds, items: currentItems.current, listId });
        Alert.alert(t('shopping.batchClaimPartialTitle'), t('shopping.batchClaimPartial', { completed: result.completedIds.length, total: intent.items.length }));
      } else {
        Alert.alert(t('shopping.updateFailed'), explainError(result.error));
      }
    } catch {
      if (isCurrent()) Alert.alert(t('shopping.batchClaimPartialTitle'), t('shopping.batchClaimUnconfirmed'));
    } finally {
      batchInProgress.current = false;
      if (mounted.current) setClaimingBatch(false);
    }
  };

  // Latest hook functions and busy state for the background drop writer.
  const dropWriter = useRef({ assignItems, refresh, mutationBusy });
  dropWriter.current = { assignItems, refresh, mutationBusy };
  useEffect(() => {
    if (!shoppingMode || !user || !serverUrl || !token) return;
    let active = true;
    api.getHouseholdMembers({ serverUrl, token, isCurrent: () => active })
      .then(result => { if (active) setAssignableIds(new Set(shoppingAssignees(result.items, user).map(actor => actor.id))); })
      .catch(() => undefined);
    return () => { active = false; };
  }, [shoppingMode, user, serverUrl, token]);
  const runDropQueue = async () => {
    if (dropWorker.current) return;
    dropWorker.current = true;
    try {
      while (mounted.current && dropQueue.current.length > 0) {
        const job = dropQueue.current[0];
        // The list takes one write at a time: a tick or a quantity being saved finishes first.
        while (mounted.current && (dropWriter.current.mutationBusy || batchInProgress.current)) await new Promise(resolve => setTimeout(resolve, 120));
        const items = job.ids.flatMap(id => currentItems.current.filter(entry => entry.id === id)).filter(isShoppingItemAssignable);
        let failure: Error | null = null;
        try {
          if (items.length) {
            const result = await dropWriter.current.assignItems(items, job.assignee?.id ?? null, () => mounted.current);
            if (result.error || result.completedIds.length !== items.length) failure = result.error ?? new Error('partial');
          }
        } catch (error) {
          failure = error instanceof Error ? error : new Error('unconfirmed');
        }
        dropQueue.current.shift();
        if (!mounted.current) return;
        setPendingMoves(current => {
          const next = new Map(current);
          for (const id of job.ids) if (next.get(id) === job.assignee) next.delete(id);
          return next;
        });
        if (failure) {
          void dropWriter.current.refresh(true);
          Alert.alert(t('shopping.updateFailed'), explainError(failure));
        }
      }
    } finally {
      dropWorker.current = false;
    }
  };
  const queueDrop = (items: ShoppingListItem[], assignee: ShoppingActor | null) => {
    if (!shoppingMode || !items.length || items.some(item => !isShoppingItemAssignable(item))) return false;
    dropQueue.current.push({ ids: items.map(item => item.id), assignee });
    setPendingMoves(current => new Map([...current, ...items.map(item => [item.id, assignee] as const)]));
    if (items.length > 1) clearSelection();
    void runDropQueue();
    return true;
  };
  // In shopping mode any row still to take can be dragged to a person, with or without Assign.
  const canDragItem = (item: ShoppingListItem) => shoppingMode && !item.checked && isShoppingItemAssignable(item)
    && Boolean(user) && !claimingBatch;
  const liftItem = (entry: ShoppingDragItem) => {
    const items = itemsToDrop(entry.item, selectedItems);
    setCarrying({ id: entry.item.id, ids: new Set(items.map(item => item.id)) });
  };
  // Only a group this account may hand articles to takes a drop: anywhere else the row goes back.
  const dropSection = (heading: ShoppingDragHeading) => user && canDropOn(heading.group, user.id, assignableIds) ? heading.group.key : null;
  // A drop on another person's group (or Unclaimed) reassigns the row, or the whole selection it belongs to;
  // false puts it back: the same group, a group that takes no drop, or nothing to change.
  const dropOnGroup = (drop: Drop<ShoppingDragHeading, ShoppingDragItem>) => {
    const group = droppedOnGroup(drop);
    if (!group || !user || batchInProgress.current || !canDropOn(group, user.id, assignableIds)) return false;
    const items = itemsToDrop(drop.item.item, selectedItems);
    const assigneeId = dropAssignee(group, user.id);
    if (assigneeId === undefined || !movesSomething(items, assigneeId)) return false;
    return queueDrop(items, group.kind === 'mine' ? actorFromUser(user) : group.kind === 'other' ? group.actor : null);
  };

  // Items with no structured food link that might be the same thing as
  // another item, worded differently (Mealie's server already auto-merges
  // items that DO share a structured food, so this only covers what that
  // can't reach). Flagged, not auto-merged -- see lib/shoppingMatch.ts.
  const possibleMatchIds = useMemo(() => findPossibleMatchIds(unchecked), [unchecked]);

  const groups = groupShoppingItems(unchecked, labels);
  const shoppingGroups = useMemo(() => groupShoppingModeItems(withPendingMoves(filteredItems, pendingMoves), labels, user?.id ?? ''),
    [filteredItems, pendingMoves, labels, user?.id]);
  // The drag list holds its rows still while one is carried and keeps a drop's order until these change.
  const dragRows = useMemo(() => shoppingDragRows(shoppingGroups), [shoppingGroups]);

  const modeGroupTitle = (group: ShoppingModeGroup) => {
    if (group.kind === 'other') return t('shopping.otherItems', { name: group.actor.name, count: group.count });
    const titles = {
      mine: 'shopping.myItems', unclaimed: selecting ? 'shopping.unclaimedItems' : 'shopping.toCollectItems',
      unavailable: 'shopping.unavailableItems', cart: 'shopping.checkedCount',
    };
    return t(titles[group.kind], { count: group.count });
  };

  const explainPossibleMatch = () => Alert.alert(
    t('shopping.possibleMatchTitle'),
    t('shopping.possibleMatchMsg'),
  );

  const renderItem = (item: ShoppingListItem, first: boolean) => {
    const label = item.display ?? item.note ?? item.food?.name ?? t('shopping.itemFallback');
    const flagged = possibleMatchIds.has(item.id);
    const recipeNames = item.checked ? [] : itemRecipeNames(item, list?.recipeReferences);
    const collaboration = readShoppingCollaboration(item);
    const authors = collaboration.addedBy.map(actor => actor.name).join(', ');
    const attribution = item.checked
      ? collaboration.checkedBy ? t('shopping.lastTakenBy', { name: collaboration.checkedBy.name }) : null
      : authors ? t(collaboration.unknownHistory ? 'shopping.addedByPartial' : 'shopping.addedBy', { names: authors })
        : t('shopping.addedByUnknown');
    const eligible = isShoppingItemAssignable(item);
    const selectionRow = selecting && eligible;
    const selected = selectionRow && selectedIds.has(item.id);
    const unavailable = shoppingMode && !item.checked && !canReadShoppingChoice(item);
    // A selection row stays usable while a dropped row is written in the background.
    const disabled = (selectionRow ? claimingBatch : mutationBusy || claimingBatch) || (selecting && !eligible) || unavailable;
    const rowChecked = !shoppingMode ? undefined : selectionRow ? selected : item.checked;
    const stateLabel = !shoppingMode ? null : selectionRow ? t('shopping.assignmentSelectionItem')
      : t(item.checked ? 'shopping.inCart' : 'shopping.toTake');
    const spokenLabel = [label, ...recipeNames, stateLabel, attribution].filter(Boolean).join('. ');
    const canSwipe = !selecting && !mutationBusy && !claimingBatch;
    const assign = shoppingMode && !selecting && eligible && user ? () => openAssignment([item]) : undefined;
    // The other articles of a carried selection fade where they are; the held one is the faded copy itself.
    const carried = carrying !== null && carrying.id !== item.id && carrying.ids.has(item.id);
    return (
      <ShoppingSwipe name={label} reduced={reduced} enabled={canSwipe} onAssign={assign}
        onEdit={() => editQuantity(item)} onRemove={() => handleDelete(item)}>
      <View style={[styles.itemCard, carried && styles.itemCarried]}>
      <SliceHairline first={first} compactMedia />
      {flagged && !item.checked ? <ActionButton compact icon="warning" tone="warning" appearance="plain"
        label={t('shopping.possibleMatchTitle')} onPress={explainPossibleMatch} /> : null}
      <TouchableOpacity
        style={styles.item}
        disabled={disabled}
        accessibilityLabel={spokenLabel}
        accessibilityHint={!shoppingMode ? t('shopping.editQuantityTitle') : t(selectionRow ? selected ? 'shopping.deselectItemHint' : 'shopping.selectItemHint'
          : selecting || unavailable ? 'shopping.itemNotSelectable' : item.checked ? 'shopping.returnToList' : 'shopping.putInCart')}
        accessibilityRole={shoppingMode ? "checkbox" : "button"} accessibilityState={{ checked: rowChecked, disabled }}
        accessibilityActions={canSwipe ? [
          { name: 'edit', label: t('shopping.editQuantity', { name: label }) },
          ...(assign ? [{ name: 'assign', label: t('shopping.assignAction') }] : []),
          { name: 'remove', label: t('shopping.deleteItemLabel', { name: label }) },
        ] : undefined}
        onAccessibilityAction={({ nativeEvent }) => {
          if (!canSwipe) return;
          if (nativeEvent.actionName === 'edit') editQuantity(item);
          if (nativeEvent.actionName === 'assign') assign?.();
          if (nativeEvent.actionName === 'remove') handleDelete(item);
        }}
        onPress={() => pressItem(item)}
        onLongPress={selecting ? undefined : () => openItemMenu(item)}
        activeOpacity={0.7}
      >
        <View style={item.checked && styles.completed}>
          <ShoppingItemPhoto item={item} size={layout.ingredientPhoto} hideFallback={item.checked} />
        </View>
        <View style={[styles.itemContent, item.checked && styles.completed]}>
          <Text style={[styles.itemText, selected && styles.picked, item.checked && styles.itemTextChecked]}>{label}</Text>
          {recipeNames.length > 0 && <Text style={styles.recipeSource}>
            {t('shopping.inRecipes', { count: recipeNames.length })}
          </Text>}
          {attribution && <View style={styles.actorLine}>
            {item.checked
              ? collaboration.checkedBy && <ActorAvatar id={collaboration.checkedBy.id} />
              : collaboration.addedBy.slice(0, 3).map(actor => <ActorAvatar key={actor.id} id={actor.id} />)}
            <Text style={styles.attribution}>{attribution}</Text>
          </View>}
        </View>
        {!item.display && item.quantity ? (
          <Text style={[styles.itemQty, item.checked && styles.itemTextChecked]}>×{item.quantity}</Text>
        ) : null}
        {shoppingMode && !selectionRow && !item.checked && <IconCircle icon="basket" />}
      </TouchableOpacity>
      </View>
      </ShoppingSwipe>
    );
  };

  const renderLabelHeader = (label: NonNullable<ReturnType<typeof groupShoppingItems>[number]['label']>) => (
    <View style={styles.labelHeader}>
      {label.color ? <View style={[styles.labelDot, { backgroundColor: label.color }]} /> : null}
      <Text style={styles.labelName}>{label.name}</Text>
    </View>
  );

  // A shopping-mode group's title: the person's photo and who takes what; the outline of a drop hugs it.
  const renderGroupHeading = (group: ShoppingModeGroup, first: boolean) => {
    const groupActorId = group.kind === 'mine' ? user?.id : group.kind === 'other' ? group.actor.id : undefined;
    return (
      <Animated.View entering={ROW_ENTER} exiting={ROW_EXIT} style={first ? null : styles.groupGapAbove}>
        <DragCardView style={styles.modeGroupHeading}>
          <View style={styles.modeGroupTitleRow}>
            {groupActorId ? <ActorAvatar id={groupActorId} size={32} /> : null}
            <Text style={styles.modeGroupTitle} accessibilityRole="header">{modeGroupTitle(group)}</Text>
          </View>
          {group.kind === 'unavailable' ? <Text style={styles.modeGroupHint}>{t('shopping.assignmentUnavailable')}</Text> : null}
        </DragCardView>
      </Animated.View>
    );
  };

  const renderCategoryGroups = (sections: ReturnType<typeof groupShoppingItems>) => sections.map(group => (
    <Animated.View key={group.label ? `label:${group.label.id}` : 'no-label'} {...reflowing}>
      {group.label && renderLabelHeader(group.label)}
      <Card>{group.items.map((item, index) => (
        <Animated.View key={item.id} {...reflowing}>{renderItem(item, index === 0)}</Animated.View>
      ))}</Card>
    </Animated.View>
  ));

  return (
    <KeyboardAvoidingView behavior="padding" style={[styles.container, { paddingTop: insets.top + layout.screenInset }]}>
      {/* A carried row scrolls this page at its edges and holds it still meanwhile. */}
      <DragScrollView onScroll={onTabBarScroll} scrollEventThrottle={16} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag"
        contentContainerStyle={[styles.content, { paddingBottom: tabBarHeight + layout.sectionGap }]}>
      <ScreenHeading title={listName} variant="compact"
        leading={<ActionButton compact icon="chevron-left" label={t('shopping.chooseList')} onPress={() => navigation.popTo('ShoppingLists', { chooseList: true })} />}
        actions={<ActionButton compact primary icon="plus" label={t('shopping.addItemTitle')} onPress={openAddItem}
          disabled={!list || loading || adding || mutationBusy || selecting} />} />
      <View style={styles.listChoice}>
        {shoppingMode && total > 0 && <View style={styles.progress} accessible accessibilityRole="progressbar"
          accessibilityLabel={t('shopping.progress', { done, total })} accessibilityValue={{ min: 0, max: total, now: done }}>
          <View style={styles.track}><View style={[styles.fill, { width: `${done / total * 100}%` }]} /></View>
          <Text style={styles.progressText}>{t('shopping.progress', { done, total })}</Text>
        </View>}
        {!selecting && <ActionButton style={styles.modeButton} label={t(shoppingMode ? 'shopping.leaveCourseMode' : 'shopping.courseMode')}
          primary loading={checkingOut} disabled={!list || mutationBusy || claimingBatch || (!shoppingMode && !total)}
          onPress={toggleShoppingMode} />}
        {shoppingMode && !selecting && availableItems.length > 0 && !loading
          ? <ActionButton label={t('shopping.assignAction')} disabled={mutationBusy || claimingBatch} onPress={beginSelection} /> : null}
      </View>
      {error && list && <View style={styles.syncNotice} accessibilityLiveRegion="polite">
        <Text style={styles.errorText}>{t('shopping.syncUnavailable')}</Text>
        <ActionButton appearance="plain" label={t('common.retry')} onPress={() => { void refresh(true); }} />
      </View>}

      {duplicateCount > 0 && <View style={styles.actionBar}>
        <ActionButton label={t('shopping.mergeDupesBtn', { count: duplicateCount })} onPress={() => { void handleMergeDuplicates(); }}
          loading={mergeBusy} disabled={mutationBusy || mergeBlocked} />
      </View>}

      {mergeBlocked && <AppCard style={styles.notice}>
        <Text style={{ color: colors.error }}>{mergeBlockedReason}</Text>
        <ActionButton label={t('shopping.verifyInMealie')} onPress={() => { if (getBrowserServer()) openMealieBrowser(); else if (serverUrl) Linking.openURL(serverUrl).catch(() => Alert.alert('Mealie', t('settings.browserError'))); }} />
        <ActionButton label={t('shopping.verifiedList')} onPress={() => Alert.alert(t('shopping.reenableMergeTitle'), t('shopping.reenableMergeDescription'), [
          { text: t('common.cancel'), style: 'cancel' },
          { text: t('shopping.verifiedList'), onPress: () => { clearMergeBlock().catch(() => Alert.alert(t('shopping.reenableFailed'), t('shopping.reenableFailedDescription'))); } },
        ])} />
      </AppCard>}

      {(list?.recipeReferences?.length ?? 0) > 0 && (
        <View>
          <ScrollView showsVerticalScrollIndicator={false} horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.recipeChipsRow}>
            <Text style={styles.recipeChipsLabel}>{t('shopping.recipesOnListTitle')}</Text>
            {list!.recipeReferences!.map(ref => {
              const active = activeRecipeFilter === ref.recipeId;
              return (
                <View key={ref.id} style={styles.recipeChip}>
                  <ActionButton label={`${ref.recipe.name}${ref.recipeQuantity > 1 ? ` ×${ref.recipeQuantity}` : ''}`}
                    selected={active} onPress={() => toggleRecipeFilter(ref.recipeId)} />
                  <ActionButton compact icon="x" appearance="plain" label={`${t('common.remove')} ${ref.recipe.name}`}
                    onPress={() => handleRemoveRecipe(ref)}
                    loading={removingRecipeId === ref.recipeId} />
                </View>
              );
            })}
          </ScrollView>
          {activeRecipeFilter && (
            <ActionButton appearance="plain" label={t('shopping.clearRecipeFilter')} onPress={() => setActiveRecipeFilter(null)} style={styles.clearFilterRow} />
          )}
        </View>
      )}

      {loading && !list ? (
        <View style={styles.centered}>
          <DelayedSpinner color={colors.primary} size="large" />
        </View>
      ) : error && !list ? (
        <View style={styles.centered}>
          <Text style={styles.errorText}>{error}</Text>
          <ActionButton label={t('common.retry')} icon="refresh" onPress={() => { void refresh(); }} />
        </View>
      ) : total === 0 || (!shoppingMode && total === done) ? (
        <EmptyCard placement="page" icon="basket" title={t('shopping.listEmptyTitle')} hint={t('shopping.listEmptySubtitle')} />
      ) : activeRecipeFilter && visibleCount === 0 ? (
        <EmptyCard placement="page" icon="utensils" title={t('shopping.recipeFilterEmptyTitle')} hint={t('shopping.recipeFilterEmptySubtitle')} />
      ) : (
        // Opening the list or switching shopping mode redraws every row at once: that stays instant.
        // Only the rows that change afterwards animate.
        <LayoutAnimationConfig key={shoppingMode ? 'shopping-mode' : 'list'} skipEntering skipExiting>
        <View style={styles.list}>
          {shoppingMode ? <View style={styles.dragList}>
            <DragList nested rows={dragRows} itemLayoutAnimation={ROW_REFLOW}
              canLift={entry => canDragItem(entry.item)} sectionOf={dropSection}
              onLift={liftItem} onHeldChange={held => { if (!held) setCarrying(null); }} onDrop={dropOnGroup}
              renderHeading={heading => heading.type === 'label'
                ? <Animated.View entering={ROW_ENTER} exiting={ROW_EXIT} style={styles.cardGapAbove}>
                  <DragCardView>{renderLabelHeader(heading.label)}</DragCardView>
                </Animated.View>
                : renderGroupHeading(heading.group, heading.first)}
              renderItem={entry => <ModeItemCard entry={entry} carriedCount={carrying?.id === entry.item.id ? carrying.ids.size : 1}>
                {renderItem(entry.item, entry.top)}
              </ModeItemCard>} />
          </View> : renderCategoryGroups(groups)}
        </View>
        </LayoutAnimationConfig>
      )}

      {menuItem && <AppSheet visible title={menuItem.display || menuItem.note || menuItem.food?.name || t('shopping.itemFallback')}
        busy={mutationBusy} onClose={() => setItemMenu(null)}>
        <View style={styles.menuPhoto}><ShoppingItemPhoto item={menuItem} size={88} /></View>
        <ActionButton label={t('shopping.editItem')} disabled={mutationBusy} onPress={() => {
          setItemMenu(null);
          editQuantity(menuItem);
        }} />
        <ActionButton label={t('shopping.remove')} tone="danger" loading={mutationBusy} onPress={() => handleDelete(menuItem)} />
        <ActionButton label={t('common.cancel')} disabled={mutationBusy} onPress={() => setItemMenu(null)} />
      </AppSheet>}
      {quantityEditor?.scope === modeScope && <ShoppingQuantityDialog key={quantityEditor.item.id}
        item={quantityEditor.item} disabled={mutationBusy} onClose={closeQuantityEditor}
        onApply={async quantity => {
          const isCurrent = () => quantityEditIntent.current === quantityEditor
            && latestModeScope.current === quantityEditor.scope && screenFocused();
          await updateQuantity(quantityEditor.item, quantity, isCurrent);
        }} />}
      </DragScrollView>
      {shoppingMode && (assignmentEditor?.scope === modeScope || selecting) && <ShoppingAssignmentDialog
        items={assignmentEditor?.items ?? selectedItems} busy={claimingBatch || mutationBusy}
        picker={assignmentEditor ? undefined : {
          available: availableItems, selectedIds, toggle: pressItem, selectAll: selectAllAvailable,
          next: () => openAssignment(selectedItems, true),
        }}
        onBack={assignmentEditor?.batch ? closeAssignment : undefined}
        onClose={() => {
          if (batchInProgress.current) return;
          closeAssignment();
          if (selecting) clearSelection();
        }}
        onConfirm={submitAssignment} />}
      {addItemScope === modeScope && <ShoppingAddSheet busy={adding || mutationBusy} onAdd={addArticle} onClose={closeAddItem} />}
    </KeyboardAvoidingView>
  );
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  content: { flexGrow: 1 },
  actionBar: { flexDirection: 'row', gap: spacing.sm, paddingHorizontal: layout.screenInset, paddingBottom: layout.cardGap, flexWrap: 'wrap' },
  recipeChipsRow: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: layout.screenInset, paddingBottom: layout.cardGap, gap: spacing.sm },
  recipeChipsLabel: { fontSize: typography.size.sm, color: colors.textSecondary, marginRight: spacing.xs },
  recipeChip: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, maxWidth: 320 },
  clearFilterRow: { marginHorizontal: layout.screenInset, marginBottom: spacing.sm },
  centered: { flexGrow: 1, alignItems: 'center', justifyContent: 'center', gap: spacing.md, padding: layout.screenInset },
  list: { paddingHorizontal: layout.screenInset, gap: layout.cardGap },
  labelHeader: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: spacing.xs, paddingBottom: spacing.sm, gap: spacing.sm },
  labelDot: { width: 8, height: 8, borderRadius: corners.pill },
  labelName: { flex: 1, fontSize: typography.size.sm, fontWeight: typography.weight.semibold, color: colors.textSecondary, textTransform: 'uppercase', letterSpacing: 0.5 },
  // Actions are icon-only so the item text keeps the row width, even in shopping mode.
  // Opaque so the swipe-to-delete action stays hidden until the row slides.
  itemCard: { flexDirection: 'row', alignItems: 'center', backgroundColor: colors.sand },
  item: { flex: 1, minWidth: 0, minHeight: 56, flexDirection: 'row', alignItems: 'center', paddingHorizontal: layout.cardPadding, paddingVertical: 6, gap: spacing.sm },
  itemContent: { flex: 1, minWidth: 0, gap: 2 },
  attribution: { ...typography.listDetail, color: colors.textSecondary, flexShrink: 1 },
  roundedRow: { overflow: 'hidden' },
  swipeClip: { overflow: 'hidden' },
  swipePanel: { position: 'absolute', top: 0, bottom: 0, right: 0, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 4 },
  swipeButton: { width: 48, flexShrink: 0 },
  swipeTarget: { height: 48, justifyContent: 'center', alignItems: 'center' },
  swipePill: { width: 40, height: 40, borderRadius: corners.pill, justifyContent: 'center', alignItems: 'center' },
  swipeAssign: { backgroundColor: colors.thumb },
  swipeEdit: { backgroundColor: colors.primary },
  swipeDelete: { backgroundColor: colors.error },
  actorLine: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  recipeSource: { ...typography.listDetail, color: colors.textSecondary },
  actorAvatar: { overflow: 'hidden', backgroundColor: colors.primaryLight, alignItems: 'center', justifyContent: 'center' },
  // The drag list measures each article separately, including the ends of the group.
  groupRow: { backgroundColor: colors.sand, overflow: 'hidden', borderColor: colors.border,
    borderLeftWidth: StyleSheet.hairlineWidth, borderRightWidth: StyleSheet.hairlineWidth },
  groupTop: { borderTopWidth: StyleSheet.hairlineWidth, borderTopLeftRadius: GROUP_RADIUS, borderTopRightRadius: GROUP_RADIUS },
  groupBottom: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomLeftRadius: GROUP_RADIUS, borderBottomRightRadius: GROUP_RADIUS },
  dragList: { paddingBottom: layout.sectionGap },
  groupGapAbove: { paddingTop: layout.sectionGap + layout.cardGap },
  cardGapAbove: { paddingTop: layout.cardGap },
  // The card a finger carries: the whole row, lifted on a shadow and outlined in the action colour.
  liftedShadow: { borderRadius: corners.card, boxShadow: [{ offsetX: 0, offsetY: 6, blurRadius: 12, color: colors.shadow }] },
  liftedCard: { overflow: 'hidden', borderRadius: corners.card, backgroundColor: colors.sand, borderWidth: 2, borderColor: colors.outline },
  dragCount: { minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingHorizontal: spacing.lg },
  dragCountText: { flex: 1, fontSize: typography.size.md, fontWeight: typography.weight.semibold, color: colors.textPrimary },
  modeGroupTitleRow: { flexShrink: 1, flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  itemCarried: { opacity: 0.4 },
  modeGroupHeading: { gap: layout.cardGap },
  modeGroupTitle: { flexShrink: 1, fontSize: typography.size.xl, fontWeight: typography.weight.bold, color: colors.textPrimary },
  modeGroupHint: { fontSize: typography.size.sm, color: colors.textSecondary },
  syncNotice: { paddingHorizontal: layout.screenInset },
  modeButton: { width: '100%' },
  listChoice: { alignItems: 'stretch', paddingHorizontal: layout.screenInset, paddingBottom: layout.cardGap, gap: spacing.sm },
  completed: { opacity: 0.62 },
  itemText: { ...typography.listBody, color: colors.textPrimary },
  picked: { fontWeight: typography.weight.bold, color: colors.accentText },
  itemTextChecked: { textDecorationLine: 'line-through' },
  itemQty: { ...typography.listBody, color: colors.textSecondary },
  notice: { marginHorizontal: layout.screenInset, marginBottom: layout.cardGap, gap: layout.cardGap },
  menuPhoto: { alignItems: 'center', paddingVertical: spacing.sm },
  progress: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingBottom: spacing.xs },
  track: { flex: 1, height: 7, backgroundColor: colors.sand, borderRadius: corners.pill, overflow: 'hidden' },
  fill: { height: '100%', backgroundColor: colors.primary, borderRadius: corners.pill },
  progressText: { maxWidth: '70%', color: colors.textSecondary, fontSize: typography.size.sm,
    fontWeight: typography.weight.semibold, fontVariant: ['tabular-nums'] },
  errorText: { color: colors.error, fontSize: typography.size.md },
});
