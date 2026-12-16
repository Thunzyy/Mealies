import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import AppSheet from './AppSheet';
import { SectionLabel } from './controls/SectionLabel';
import { SheetNote } from './controls/SheetNote';
import { Stepper, StepperInput } from './controls/Stepper';

interface Props { visible: boolean; servings: number; onClose: () => void; onApply: (count: number) => void }

/** Close discards the draft; only Apply changes the portions. − / + and typing only change the draft. */
export default function PortionDialog({ visible, servings, onClose, onApply }: Props) {
  const { t } = useTranslation();
  const [draft, setDraft] = useState(String(servings));
  useEffect(() => { if (visible) setDraft(String(servings)); }, [visible, servings]);
  const count = Number(draft.trim());
  const valid = /^\d+$/.test(draft.trim()) && Number.isSafeInteger(count) && count >= 1;
  return <AppSheet visible={visible} title={t('portions.edit')} onClose={onClose}
    confirm={{ label: t('portions.apply'), disabled: !valid, onPress: () => { if (valid) { onApply(count); onClose(); } } }}>
    <SectionLabel>{t('portions.people')}</SectionLabel>
    {/* As Norish's servings stepper, the count between the knobs still takes typing. */}
    <Stepper wide decreaseLabel={t('common.decreaseServings')} increaseLabel={t('common.increaseServings')}
      canDecrement={valid && count > 1} onDecrement={() => { if (valid && count > 1) setDraft(String(count - 1)); }}
      onIncrement={() => setDraft(valid ? String(count + 1) : '1')}>
      <StepperInput accessibilityLabel={t('portions.people')} value={draft} onChangeText={setDraft} invalid={!valid}
        keyboardType="number-pad" autoFocus />
    </Stepper>
    {!valid && <SheetNote alert tone="problem">{t('portions.invalid')}</SheetNote>}
  </AppSheet>;
}
