import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ownPermissions } from '../../lib/settings/householdModels';
import SettingsRow from './SettingsRow';

type Props = {
  member: Parameters<typeof ownPermissions>[0];
  first?: boolean;
  title?: string;
  onEdit?: () => void;
};

export default function MemberPermissions({ member, first = false, title, onEdit }: Props) {
  const { t } = useTranslation();
  const [expanded, setExpanded] = useState(false);
  return <>
    <SettingsRow first={first} icon="shield" bareIcon label={title ?? t('householdAdmin.permissionsLabel')}
      expanded={expanded} onPress={() => setExpanded(value => !value)} />
    {expanded && <>
      {ownPermissions(member).map(({ key, enabled }) => <SettingsRow key={key}
        label={t('householdAdmin.' + key)} onPress={onEdit} value={t(enabled ? 'householdAdmin.enabled' : 'householdAdmin.disabled')} />)}
      {onEdit && <SettingsRow label={t('householdAdmin.editPermissions')} onPress={onEdit} />}
    </>}
  </>;
}
