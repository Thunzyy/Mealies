import { useCallback, useEffect, useRef, useState } from 'react';
import type { ShoppingRequestScope } from '../../lib/mealieApi';

export default function useSettingsJob(scope: ShoppingRequestScope) {
  const mounted = useRef(false);
  const locked = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const run = useCallback(async (job: () => Promise<void>) => {
    if (locked.current || !mounted.current || !scope.isCurrent()) return;
    locked.current = true; setBusy(true); setError(false);
    try { await job(); }
    catch { if (mounted.current && scope.isCurrent()) setError(true); }
    finally { locked.current = false; if (mounted.current) setBusy(false); }
  }, [scope]);
  return { busy, error, run };
}
