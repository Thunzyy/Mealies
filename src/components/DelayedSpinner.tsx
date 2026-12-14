import { useEffect, useState } from 'react';
import { ActivityIndicator, type ActivityIndicatorProps } from 'react-native';

/** Most reads answer in a blink: the spinner shows only for one that really takes time. */
export const SPINNER_DELAY = 400;

export default function DelayedSpinner(props: ActivityIndicatorProps) {
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setShown(true), SPINNER_DELAY);
    return () => clearTimeout(timer);
  }, []);
  return shown ? <ActivityIndicator {...props} /> : null;
}
