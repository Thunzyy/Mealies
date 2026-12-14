import { useNavigation } from '@react-navigation/native';
import type { BottomTabNavigationProp } from '@react-navigation/bottom-tabs';
import type { MainTabParams } from '../../navigation/RootNavigator';
import type { ShoppingRequestScope } from '../../lib/mealieApi';
import type { UserProfile } from '../../types';
import type { CatalogKind } from '../../lib/settings/dataCatalog';
import DataCatalog from './DataCatalog';
import SettingsPhotoBrowser from './SettingsPhotoBrowser';
import SettingsUtensils from './SettingsUtensils';

const countKinds = { totalCategories: 'categories', totalTags: 'tags', totalTools: 'tools', totalFoods: 'foods' } satisfies Record<string, CatalogKind>;
/** Each household statistic opens its own catalog; there is no general data panel any more. */
export type DataDestination = keyof typeof countKinds;

export default function DataSettings({ scope, user, initial, onClose }: {
  scope: ShoppingRequestScope; user: UserProfile; initial: DataDestination; onClose: () => void;
}) {
  const navigation = useNavigation<BottomTabNavigationProp<MainTabParams>>();
  function openRecipe(recipe: { name: string; slug: string }) {
    onClose();
    navigation.navigate('Recipes', { screen: 'RecipeDetail', params: { slug: recipe.slug, name: recipe.name } });
  }
  if (initial === 'totalTools') return <SettingsUtensils user={user} scope={scope} onClose={onClose} openRecipe={openRecipe} />;
  if (initial === 'totalFoods') return <SettingsPhotoBrowser
    user={user} scope={scope} onClose={onClose} openRecipe={openRecipe} />;
  const kind: CatalogKind = countKinds[initial];
  return <DataCatalog key={kind} kind={kind} user={user} scope={scope} onClose={onClose} openRecipe={openRecipe} />;
}
