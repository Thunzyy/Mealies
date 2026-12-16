import PlanningRecipeThumbnail from './PlanningRecipeThumbnail';
import { CardRow } from './controls/Card';
import { IconCircle } from './controls/IconButton';
import { HighlightedText } from './controls/HighlightedText';
import { useAuth } from '../context/AuthContext';
import { formatTimeText } from '../lib/timeEstimate';
import { compactDuration } from '../lib/compactDuration';
import type { RecipeSummary } from '../types';

interface Props { recipe: RecipeSummary; accessibilityLabel: string; accessibilityHint?: string; disabled?: boolean; first?: boolean; replacing?: boolean;
  /** The sheet's search, highlighted in the name. */
  search?: string; onPress: () => void }

/** One recipe row of the add-a-meal sheet, as Norish's: its photo, name and time, then the planning glyph. The row is the action. */
export default function PlanningRecipeChoice({ recipe, accessibilityLabel, accessibilityHint, disabled, replacing, first = false, search = '', onPress }: Props) {
  const { serverUrl, token } = useAuth();
  const duration = formatTimeText(recipe.totalTime);
  return <CardRow first={first} label={<HighlightedText text={recipe.name} search={search} />} labelLines={2} hint={duration && compactDuration(duration)} chevron={false}
    media={<PlanningRecipeThumbnail recipe={recipe} compact serverUrl={serverUrl} token={token} />}
    accessibilityLabel={accessibilityLabel} accessibilityHint={accessibilityHint} disabled={disabled} busy={disabled} onPress={onPress}>
    <IconCircle icon={replacing ? 'arrow-left-right' : 'calendar-plus'} />
  </CardRow>;
}
