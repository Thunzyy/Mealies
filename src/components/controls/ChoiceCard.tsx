// Adapted from Norish (https://github.com/norish-recipes/norish), apps/mobile/src/components/choice-card.tsx,
// licensed under the GNU AGPL-3.0. Changes: an optional Lucide `icon` or `media` before a label, a
// radio role with a checked state, and `disabled` for the whole card while a choice saves.
import type { ReactNode } from 'react';
import type { AppIconName } from '../AppIcon';
import { Card, CardRow } from './Card';
import { Checkmark } from './Checkmark';

type ChoiceCardOption<T extends string> = { id: T; label: string; hint?: string; icon?: AppIconName; media?: ReactNode; testID?: string };

/** A card of options to pick one from: the `selected` one carries the kit's check, a `hint` goes
 * under a label. */
export function ChoiceCard<T extends string>({ options, selected, disabled = false, onPick }: {
  options: readonly ChoiceCardOption<T>[];
  selected?: T | null;
  disabled?: boolean;
  onPick: (id: T) => void;
}) {
  return <Card>
    {options.map((option, index) => {
      const checked = selected === option.id;
      return <CardRow key={option.id} chevron={false} first={index === 0} label={option.label} hint={option.hint}
        icon={option.icon} media={option.media} disabled={disabled} testID={option.testID}
        accessibilityLabel={option.label} accessibilityRole="radio" accessibilityState={{ checked }}
        onPress={() => onPick(option.id)}>
        {/* State, not a button icon: the check marks the option in use. */}
        {checked ? <Checkmark /> : null}
      </CardRow>;
    })}
  </Card>;
}
