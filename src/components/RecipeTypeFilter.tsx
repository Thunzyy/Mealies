import DelayedSpinner from './DelayedSpinner';
import { useState, type ReactNode } from 'react';
import { ScrollView, StyleSheet } from 'react-native';
import { useTranslation } from 'react-i18next';
import ActionButton from './ActionButton';
import AppSheet from './AppSheet';
import { SheetNote } from './controls/SheetNote';
import { ChipSection, serverTagChoices } from './RecipeFilterModal';
import { recipeCategoryGroups } from '../lib/recipeCategoryFilter';
import type { RecipeCategory, RecipeTag } from '../types';
import { layout } from '../theme';

interface Props {
  categories: RecipeCategory[];
  selected: string[];
  favoritesOnly: boolean;
  onSelect: (slugs?: string[]) => void;
  onToggleFavorites: () => void;
  /** Controls shown before the shortcuts on the same scrolling row (sort). */
  leading?: ReactNode;
  /** Quick tag choice after the meal types; omitted where tags are not offered. */
  tags?: {
    options: RecipeTag[];
    selected: string[];
    loading: boolean;
    error: boolean;
    /** Reads the server's tags when the menu is first opened. */
    onOpen: () => void;
    onApply: (slugs: string[]) => void;
  };
}

export default function RecipeTypeFilter({ categories, selected, favoritesOnly, onSelect, onToggleFavorites, leading, tags }: Props) {
  const { t } = useTranslation();
  const [draft, setDraft] = useState<string[] | null>(null);
  const tagsOpen = draft !== null;
  const toggleTag = (slug: string) => setDraft(current => {
    if (!current) return null;
    return current.includes(slug) ? current.filter(value => value !== slug) : [...current, slug];
  });
  const applyTags = () => {
    if (!tags || !draft) return;
    setDraft(null);
    if (draft.length !== tags.selected.length || draft.some(slug => !tags.selected.includes(slug))) {
      tags.onApply(draft);
    }
  };
  const tagCount = tags?.selected.length ?? 0;
  const tagLabel = tagCount ? t('recipes.tagsWithCount', { count: tagCount }) : t('recipes.tagsQuick');
  return (<>
    <ScrollView showsVerticalScrollIndicator={false} horizontal showsHorizontalScrollIndicator={false} style={styles.container}
      contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      {leading}
      <ActionButton style={styles.item} label={t('recipes.favorites')} icon="heart" primary={favoritesOnly} selected={favoritesOnly} onPress={onToggleFavorites} />
      {recipeCategoryGroups(categories, t).map(group => {
        const active = group.slugs.some(slug => selected.includes(slug));
        return <ActionButton style={styles.item} key={group.slugs[0]} label={group.label} icon={group.icon}
          primary={active} selected={active} onPress={() => onSelect(active ? undefined : group.slugs)} />;
      })}
      {tags && <ActionButton style={styles.item} label={tagLabel} icon="tag" primary={tagCount > 0} selected={tagCount > 0}
        expanded={tagsOpen} accessibilityHint={t('recipes.tagsQuickHint')}
        onPress={() => { setDraft([...tags.selected]); tags.onOpen(); }} />}
    </ScrollView>
    {tags && <AppSheet visible={tagsOpen} title={t('recipes.tagsQuick')} onClose={() => setDraft(null)} expand
      confirm={{ label: draft?.length ? t('common.applyWithCount', { count: draft.length }) : t('common.apply'),
        disabled: tags.loading || tags.error, onPress: applyTags }}>
      {tags.loading ? <DelayedSpinner /> : tags.error ? <>
        <SheetNote alert tone="problem">{t('filterModal.loadError')}</SheetNote>
        <ActionButton label={t('common.retry')} onPress={tags.onOpen} />
      </> : !tags.options.length ? <SheetNote centred>{t('recipeEdit.noTags')}</SheetNote> : null}
      {tagsOpen && <ChipSection standalone search label={t('recipes.tagsQuick')} options={serverTagChoices(tags.options)}
        selected={draft} onToggle={toggleTag} />}
    </AppSheet>}
  </>);
}

const styles = StyleSheet.create({
  // ScrollView defaults to flexShrink: 1. The recipe list must receive the
  // remaining height without compressing this row below its buttons/content.
  container: { flexGrow: 0, flexShrink: 0, minHeight: 44 + 4 + 12 },
  // Light pills: borderless at rest, filled with the primary color when selected.
  item: { flexShrink: 0, minHeight: 44, paddingVertical: 8, paddingHorizontal: 16, borderWidth: 1.5, borderColor: 'transparent' },
  content: { paddingHorizontal: layout.screenInset, paddingTop: 4, paddingBottom: 12, gap: 8, alignItems: 'center' },
});
