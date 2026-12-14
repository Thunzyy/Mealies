import { useEffect } from 'react';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { usePush } from '../context/PushContext';
import { api } from '../lib/mealieApi';
import type { PushTarget } from '../lib/push/contract';
import type { RootStackParams } from './RootNavigator';

async function resolveDestination(target: PushTarget): Promise<RootStackParams['MainTabs']> {
  switch (target.screen) {
    case 'recipes': {
      const recipe = target.slug ? await api.getRecipe(target.slug).catch(() => undefined) : undefined;
      return { screen: 'Recipes', params: recipe
        ? { screen: 'RecipeDetail', params: { slug: recipe.slug, name: recipe.name }, initial: false }
        : { screen: 'RecipesList' } };
    }
    case 'shopping': {
      const list = target.listId ? await api.getShoppingList(target.listId).catch(() => undefined) : undefined;
      return { screen: 'Shopping', params: list
        ? { screen: 'ShoppingListDetail', params: { listId: list.id, listName: list.name }, initial: false }
        : { screen: 'ShoppingLists', params: { chooseList: true } } };
    }
    case 'cookbooks': {
      const book = target.cookbookId ? await api.getCookbook(target.cookbookId).catch(() => undefined) : undefined;
      return { screen: 'Cookbooks', params: book
        ? { screen: 'CookbookDetail', params: { slug: book.slug, name: book.name, isPublic: book.public }, initial: false }
        : { screen: 'CookbooksList' } };
    }
    case 'planning': return { screen: 'MealPlan' };
    case 'settings': return { screen: 'Settings' };
  }
}

export function usePushNavigation(ready: boolean) {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParams, 'MainTabs'>>();
  const { destination, clearDestination } = usePush();
  useEffect(() => {
    if (!ready || !destination) return;
    let active = true;
    void resolveDestination(destination.target).then(params => {
      if (!active) return;
      navigation.navigate('MainTabs', params);
      clearDestination(destination.message);
    });
    return () => { active = false; };
  }, [ready, destination, navigation, clearDestination]);
}
