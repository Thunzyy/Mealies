import MealHoursDialog from '../MealHoursDialog';
import { useMealHours } from '../../hooks/useMealHours';

/** Settings → Meal times: the usual hours of every day, and the weekdays with their own. */
export default function MealHoursSettings({ onClose }: { onClose: () => void }) {
  const { hours, saving, changeHour, resetDay } = useMealHours();
  return <MealHoursDialog hours={hours} saving={saving} onChange={changeHour} onResetDay={resetDay} onClose={onClose} />;
}
