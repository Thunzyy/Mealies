import type { ReactNode } from 'react';
import type { ViewProps } from 'react-native';
import { DayCard } from './controls/DayCard';

interface Props {
  title: string;
  dateLabel: string;
  fullDate: string;
  today: boolean;
  compact: boolean;
  actions?: ReactNode;
  /** Tapping the day's name, e.g. to edit its meal hours; the label names that action. */
  onTitlePress?: () => void;
  titleActionLabel?: string;
  onLayout?: ViewProps['onLayout'];
  children: ReactNode;
}

/** A Planning day: Norish's sand day card, tighter in the compact view. */
export default function PlanningDayCard({ title, dateLabel, fullDate, today, compact, actions, onTitlePress, titleActionLabel, onLayout, children }: Props) {
  return <DayCard title={title} date={dateLabel} fullDate={fullDate} today={today} compact={compact} actions={actions}
    onTitlePress={onTitlePress} titleActionLabel={titleActionLabel} onLayout={onLayout}>{children}</DayCard>;
}
