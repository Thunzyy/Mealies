import { useEffect } from 'react';
import { useAuth } from '../context/AuthContext';
import { cookActivity } from '../lib/cookActivityRuntime';
import { cookTimerScope } from '../lib/cookTimerRecord';

/** Once the session is known, restores this account's cooking timers outside the app (or clears
 * them on sign-out). Waiting for `loading` avoids ending a live activity during start-up. */
export default function CookActivityScope() {
  const { loading, serverUrl, user } = useAuth();
  const scope = user ? cookTimerScope(serverUrl, user.id) : null;
  useEffect(() => {
    if (loading) return;
    cookActivity.setScope(scope);
    void cookActivity.reconcile().catch(() => undefined);
  }, [loading, scope]);
  return null;
}
