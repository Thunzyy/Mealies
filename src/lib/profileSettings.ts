import type { UserProfile } from '../types';

export const startupTabs = ['Recipes', 'MealPlan', 'Shopping'] as const;
export type StartupTab = (typeof startupTabs)[number];
export function readStartupTab(value: string | null): StartupTab {
  return startupTabs.find(tab => tab === value) ?? 'Recipes';
}
export function startupKey(server: string, userId: string) {
  return 'mealie.startup.' + JSON.stringify([server.replace(/\/+$/, ''), userId]);
}

export interface PersonalChanges {
  username?: string;
  fullName?: string;
  email?: string;
  advanced?: boolean;
  showAnnouncements?: boolean;
}

const personalFields = ['username', 'fullName', 'email', 'advanced', 'showAnnouncements'] as const;

export function editedProfileFields(opened: UserProfile, draft: Required<Omit<PersonalChanges, 'showAnnouncements'>>): PersonalChanges {
  return {
    ...(draft.username !== opened.username && { username: draft.username }),
    ...(draft.fullName !== (opened.fullName ?? '') && { fullName: draft.fullName }),
    ...(draft.email !== (opened.email ?? '') && { email: draft.email }),
    ...(draft.advanced !== (opened.advanced === true) && { advanced: draft.advanced }),
  };
}

// Mealie replaces UserBase on PUT. Preserve the freshly read role, household,
// authentication method and announcement cursor, without echoing token records.
export function profileUpdate(user: UserProfile, changes: PersonalChanges, opened?: UserProfile) {
  const { id, username, fullName, email, authMethod, admin, group, household, advanced,
    showAnnouncements, lastReadAnnouncement, canInvite, canManage, canManageHousehold, canOrganize } = user;
  if (!authMethod || [advanced, showAnnouncements, canInvite, canManage, canManageHousehold, canOrganize]
    .some(flag => flag === undefined)) throw new Error('Incomplete profile');
  if (opened && personalFields.some(key =>
    changes[key] !== undefined && user[key] !== opened[key] && user[key] !== changes[key])) throw new Error('Profile changed');
  return { id, username, fullName, email, authMethod, admin, group, household, advanced,
    showAnnouncements, lastReadAnnouncement, canInvite, canManage, canManageHousehold, canOrganize, ...changes };
}

export function passwordStrength(value: string) {
  if (value.length < 6 || /password|mealie|admin|qwerty|login/i.test(value)) return 'weak';
  const counts = new Map<string, number>();
  let score = 0;
  for (const character of value) {
    const count = (counts.get(character) ?? 0) + 1;
    counts.set(character, count);
    score += 5 / count;
  }
  score += 10 * ([/\d/, /[a-z]/, /[A-Z]/, /\W/].filter(test => test.test(value)).length - 1);
  if (score < 50) return 'weak';
  if (score < 80) return 'good';
  return score < 100 ? 'strong' : 'veryStrong';
}

// Every account can open the directory. Editing is gated inside the member pages.
export function managementLinks(user: UserProfile, passwordAllowed = false) {
  const household: ('members' | 'invite' | 'householdSettings' | 'privacy' | 'announcements')[] = ['members'];
  if (user.canInvite && passwordAllowed) household.push('invite');
  if (user.canManageHousehold) household.push('householdSettings');
  household.push('privacy', 'announcements');
  const integrations: ('server' | 'imageGeneration' | 'tokens' | 'webhooks')[] = ['server', 'imageGeneration'];
  if (user.advanced) integrations.push('tokens', 'webhooks');
  return {
    household,
    library: ['totalRecipes', 'totalCategories', 'totalTags', 'totalFoods', 'totalTools'] as const,
    integrations,
  };
}
