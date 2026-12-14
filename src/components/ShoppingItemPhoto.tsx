import { StyleSheet, View } from 'react-native';
import CataloguePhoto from './CataloguePhoto';
import AppIcon from './AppIcon';
import { findPhoto } from '../../shared/catalogue-contract/photoCatalogue';
import { useTheme } from '../theme';
import type { ShoppingListItem } from '../types';
import { useCatalogueImage } from '../context/CatalogueContext';

/** Use the product identity, never the formatted quantity or a partial name. */
export default function ShoppingItemPhoto({ item, size = 64 }: { size?: number; item: Pick<ShoppingListItem, 'food' | 'note'> }) {
  const { colors } = useTheme();
  const name = (item.food ? item.food.name : item.note) ?? '';
  const foodImage = useCatalogueImage('food', name);
  const toolImage = useCatalogueImage('tool', name);
  const kind = foodImage || findPhoto('food', name) ? 'food' : toolImage || findPhoto('tool', name) ? 'tool' : null;
  if (kind) return <CataloguePhoto kind={kind} name={name} size={size} />;
  return <View style={[styles.fallback, { width: size, height: size }]} accessible={false} importantForAccessibility="no-hide-descendants">
    <AppIcon name="basket" size={Math.min(size * 0.625, 28)} color={colors.accentIcon} />
  </View>;
}

const styles = StyleSheet.create({
  fallback: { flexShrink: 0, alignItems: 'center', justifyContent: 'center' },
});
