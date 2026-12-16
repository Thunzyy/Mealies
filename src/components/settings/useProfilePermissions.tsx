import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { useTranslation } from 'react-i18next';
import type { UserProfile } from '../../types';
import type { ShoppingRequestScope } from '../../lib/mealieApi';
import { loadMembers, savePermissions } from '../../lib/settings/householdAdmin';
import { canEditMember, permissionFlags, permissionsChanged, seesMemberPermissions, type HouseholdMember, type PermissionEdit } from '../../lib/settings/householdModels';
import ActionButton from '../ActionButton';
import FormDialog from '../FormDialog';
import { Card, CardRow } from '../controls/Card';
import { SwitchTrack } from '../controls/Switch';
import { HouseholdResult, useHouseholdWrite } from './HouseholdControls';
import MemberPermissions from './MemberPermissions';

export function useProfilePermissions(user: UserProfile | null | undefined, id: string, scope: ShoppingRequestScope,
  supplied?: HouseholdMember, onSaved?: (result: HouseholdMember) => void, onReload?: () => void) {
  const { t } = useTranslation();
  const write = useHouseholdWrite(scope);
  const [loaded, setLoaded] = useState<HouseholdMember>();
  const [revision, setRevision] = useState(0);
  const [edit, setEdit] = useState<PermissionEdit>();
  const allowed = !!user && seesMemberPermissions(user);
  const groupId = user?.groupId;
  const householdId = user?.householdId;
  // Recipe authors have only a summary. Resolve membership before offering any actions.
  useEffect(() => {
    if (supplied || !allowed || !groupId || !householdId || id === user?.id) return;
    let active = true;
    setLoaded(undefined);
    loadMembers({ groupId, householdId }, scope).then(members => {
      if (active && scope.isCurrent()) setLoaded(members.find(m => m.id === id));
    }).catch(() => { /* Keep the rest of the profile available. */ });
    return () => { active = false; };
  }, [supplied, allowed, groupId, householdId, id, user?.id, scope, revision]);

  const syncPermissions = onSaved ?? setLoaded;
  const member = supplied ?? loaded;
  if (!allowed || !member || member.id !== id) return { syncPermissions };
  const editable = canEditMember(user, member);
  const permissions = <Card>
    <MemberPermissions first member={member} onEdit={editable ? () => {
      write.clear();
      setEdit({ original: member, draft: member });
    } : undefined} />
  </Card>;
  if (!edit || !editable || edit.original.id !== id) return { permissions, syncPermissions };
  const { original, draft } = edit;
  const changed = permissionsChanged(edit);
  const closePermissions = () => { setEdit(undefined); write.clear(); };
  const reload = () => {
    closePermissions();
    if (onReload) onReload(); else setRevision(n => n + 1);
  };
  const save = () => {
    if (!changed || write.failed) return;
    void write.run(() => savePermissions(original, draft, user, scope), result => {
      syncPermissions(result);
      setEdit(undefined);
    });
  };
  const permissionsPage = <FormDialog key="permissions" visible page nativePickers footerLayout="singleAction"
    title={t('householdAdmin.permissions', { name: draft.fullName || draft.username || draft.id })} busy={write.busy}
    onBack={closePermissions} onClose={closePermissions}
    footer={<ActionButton primary label={t('householdAdmin.apply')} disabled={!changed || write.failed} loading={write.busy} onPress={save} />}>
    <PermissionSwitches draft={draft} disabled={write.busy} onToggle={key => {
      write.clear();
      setEdit(previous => previous && togglePermission(previous, key));
    }} />
    <HouseholdResult failed={write.failed} saved={write.saved} reload={reload} />
  </FormDialog>;
  return { permissions, permissionsPage, syncPermissions };
}

type PermissionKey = (typeof permissionFlags)[number];

export function togglePermission(edit: PermissionEdit, key: PermissionKey): PermissionEdit {
  return { ...edit, draft: { ...edit.draft, [key]: !edit.draft[key] } };
}

export function PermissionSwitches({ draft, disabled, onToggle }: {
  draft: HouseholdMember; disabled: boolean; onToggle: (key: PermissionKey) => void;
}) {
  const { t } = useTranslation();
  return (
    <Card>
      {permissionFlags.map((key, index) => <CardRow key={key} first={index === 0} label={t('householdAdmin.' + key)}
        accessibilityRole="switch" accessibilityState={{ checked: draft[key] }} disabled={disabled}
        chevron={false} onPress={() => onToggle(key)}>
        <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          <SwitchTrack on={draft[key]} />
        </View>
      </CardRow>)}
    </Card>
  );
}
