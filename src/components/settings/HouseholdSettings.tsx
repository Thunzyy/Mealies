import { useState } from 'react';
import type { UserProfile } from '../../types';
import type { ShoppingRequestScope } from '../../lib/mealieApi';
import { SharedPreferences, NativeHouseholdPreferences } from './HouseholdPreferences';
import NativeHouseholdMembers from './HouseholdMembers';
import HouseholdMealRules from './HouseholdMealRules';

interface Props {
  scope: ShoppingRequestScope; user: UserProfile; initial: 'householdSettings' | 'privacy' | 'announcements' | 'members' | 'mealRules';
  onClose: () => void;
}
export default function HouseholdSettings({ user, scope, initial, onClose }: Props) {
  const [rules, setRules] = useState(false);
  if (initial === 'members') return <NativeHouseholdMembers scope={scope} user={user} onClose={onClose} />;
  if (initial === 'privacy' || initial === 'announcements') return <SharedPreferences page={initial} scope={scope} user={user} onClose={onClose} />;
  if (initial === 'mealRules' || rules) return <HouseholdMealRules scope={scope} user={user}
    onClose={initial === 'mealRules' ? onClose : () => setRules(false)} />;
  return <NativeHouseholdPreferences scope={scope} user={user} onClose={onClose} onRules={() => setRules(true)} />;
}
