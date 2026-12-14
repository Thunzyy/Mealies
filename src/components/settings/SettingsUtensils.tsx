import { useCallback, useMemo, useState } from 'react';
import { Text } from 'react-native';
import { useTranslation } from 'react-i18next';
import type { UserProfile } from '../../types';
import type { ShoppingRequestScope } from '../../lib/mealieApi';
import { AppAlert } from '../../lib/appAlert';
import { itemName, type CatalogDraft } from '../../lib/settings/dataCatalog';
import { bulkCatalogItems, listCatalog, saveCatalog, ToolNameConflictError, ToolPhotoSaveError, ToolPhotoShareError, type ToolSubmission } from '../../lib/settings/dataCatalogApi';
import type { ToolPhotoChange } from '../../lib/catalogue/localToolPhoto';
import type { ToolPhotoDestination } from '../../lib/catalogue/toolPhotoCoverage';
import { useAutoContribute } from '../../lib/catalogue/autoContribute';
import { useThemedStyles } from '../../theme';
import ActionButton from '../ActionButton';
import { CatalogPhotoList } from '../CatalogPhotoPicker';
import FormDialog from '../FormDialog';
import DataCatalog from './DataCatalog';
import DataEditor from './DataEditor';
import { dataStyles } from './DataControls';
import { useDataText } from './DataText';
import { HouseholdLoadState, useHouseholdResource } from './HouseholdControls';
import useSettingsJob from './useSettingsJob';

interface Props {
  scope: ShoppingRequestScope; user: UserProfile; onClose: () => void;
  openRecipe: (recipe: {id: string; slug: string; name: string}) => void;
}

const NO_FOODS: readonly string[] = [];

export default function SettingsUtensils({ scope, user, onClose, openRecipe }: Props) {
  const { t } = useTranslation();
  const copy = useDataText();
  const styles = useThemedStyles(dataStyles);
  const [panel, setPanel] = useState<'list' | 'create' | 'manage'>('list');
  const [photoFailed, setPhotoFailed] = useState(false);
  const [submission, setSubmission] = useState<ToolSubmission | 'shareFailed' | 'nameConflict'>();
  const load = useCallback(async () => (await listCatalog('tools', scope)).map(row => ({ id: row.id, name: itemName(row) })), [scope]);
  const tools = useHouseholdResource(scope, load, 'tools');
  const toolNames = useMemo(() => tools.value?.map(tool => tool.name) ?? [], [tools.value]);
  useAutoContribute(NO_FOODS, toolNames);
  const { busy, error, run } = useSettingsJob(scope);
  const backToList = () => { setPanel('list'); tools.reload(); };

  function create(draft: CatalogDraft, photo?: ToolPhotoChange, destination?: ToolPhotoDestination) {
    if (!user.canOrganize) return;
    void run(async () => {
      setPhotoFailed(false); setSubmission(undefined);
      try {
        const result = await saveCatalog('tools', undefined, draft, user, scope, photo, destination);
        if (scope.isCurrent()) setSubmission(result);
      } catch (failure) {
        if (scope.isCurrent()) {
          if (failure instanceof ToolPhotoSaveError) setPhotoFailed(true);
          if (failure instanceof ToolPhotoShareError) setSubmission('shareFailed');
          if (failure instanceof ToolNameConflictError) setSubmission('nameConflict');
        }
        throw failure;
      }
      finally { if (scope.isCurrent()) backToList(); }
    });
  }
  function confirmDelete(id: string) {
    const tool = tools.value?.find(item => item.id === id);
    if (!tool || !user.canOrganize || busy) return;
    AppAlert.alert(t('nativeAdmin.deleteToolQuestion', { name: tool.name }), undefined, [
      { text: copy.cancel, style: 'cancel' },
      { text: copy.remove, style: 'destructive', onPress: () => { void run(async () => {
        setPhotoFailed(false); setSubmission(undefined);
        try {
          await bulkCatalogItems('tools', [id], user, scope, confirmed => {
            tools.setValue(items => items?.filter(item => item.id !== confirmed));
          });
        } catch (failure) {
          if (scope.isCurrent()) tools.reload();
          throw failure;
        }
      }); } },
    ]);
  }

  if (user.canOrganize && panel === 'manage') return <DataCatalog kind="tools" scope={scope} user={user} onClose={backToList} openRecipe={openRecipe} />;
  if (user.canOrganize && panel === 'create') return <FormDialog visible page nativePickers title={t('nativeAdmin.addTool')} busy={busy} onClose={() => setPanel('list')}>
    <DataEditor kind="tools" labels={[]} householdSlug={user.householdSlug} busy={busy} onSave={create} />
  </FormDialog>;
  return <FormDialog visible page contentScroll={false} title={t('profile.totalTools')} onClose={onClose} busy={busy}
    footerLayout="singleAction" footer={user.canOrganize && <ActionButton primary icon="utensils" label={t('nativeAdmin.addTool')}
      disabled={busy || !tools.value} onPress={() => setPanel('create')} />}>
    {user.canOrganize && <ActionButton icon="settings" appearance="plain" label={t('nativeAdmin.manageTools')}
      disabled={busy} onPress={() => setPanel('manage')} />}
    {submission && <Text accessibilityLiveRegion="polite" style={submission === 'shareFailed' || submission === 'nameConflict' ? styles.error : styles.text}>{t('toolIndex.' + submission)}</Text>}
    {error && !submission && <Text accessibilityRole="alert" style={styles.error}>{photoFailed ? t('nativeAdmin.toolPhotoSaveFailed') : copy.error}</Text>}
    {tools.value ? <CatalogPhotoList kind="tool" items={tools.value} disabled={busy} onDelete={user.canOrganize ? confirmDelete : undefined} />
      : <HouseholdLoadState failed={tools.failed} onRetry={tools.reload} />}
  </FormDialog>;
}
