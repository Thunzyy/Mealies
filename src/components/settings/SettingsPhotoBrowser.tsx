import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { UserProfile } from '../../types';
import type { ShoppingRequestScope } from '../../lib/mealieApi';
import { listCatalog } from '../../lib/settings/dataCatalogApi';
import { itemName } from '../../lib/settings/dataCatalog';
import ActionButton from '../ActionButton';
import { CatalogPhotoList } from '../CatalogPhotoPicker';
import FormDialog from '../FormDialog';
import DataCatalog from './DataCatalog';
import { HouseholdLoadState, useHouseholdResource } from './HouseholdControls';

interface Props {
  scope: ShoppingRequestScope; user: UserProfile;
  onClose: () => void; openRecipe: (recipe: {id: string; slug: string; name: string}) => void;
}

/** Illustrated ingredient list filling the window; management stays behind the Mealie permission. */
export default function SettingsPhotoBrowser({ scope, user, onClose, openRecipe }: Props) {
  const { t } = useTranslation();
  const [panel, setPanel] = useState<'list' | 'manage'>('list');
  const load = useCallback(async () => (await listCatalog('foods', scope)).map(row => ({ id: row.id, name: itemName(row) })), [scope]);
  const { value: items, failed, reload } = useHouseholdResource(scope, load, 'foods');
  if (panel === 'manage' && user.canOrganize) return <DataCatalog kind="foods" scope={scope} user={user}
    openRecipe={openRecipe} onClose={() => { setPanel('list'); reload(); }} />;
  return <FormDialog visible page contentScroll={false} title={t('recipeDetail.tabIngredients')} onClose={onClose}
    footerLayout="singleAction" footer={user.canOrganize && <ActionButton primary icon="settings" label={t('nativeAdmin.manageFoods')}
      onPress={() => setPanel('manage')} />}>
    {items ? <CatalogPhotoList kind="food" items={items} />
      : <HouseholdLoadState failed={failed} onRetry={reload} />}
  </FormDialog>;
}
