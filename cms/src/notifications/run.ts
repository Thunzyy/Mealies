import { composeMail } from './compose';
import { decide, needsWork } from './policy';
import { isComplete } from './settings';
import type { MailSender } from './smtp';
import {
  acquireLease, loadNotificationSettings, loadNotificationState, loadPendingRequests, markNotified, notifiedKeys,
  markDirty, pruneNotified, recordFailure, recordSuccess, releaseLease, takeDirty,
} from './store';

// Worst case of one send: 10 s socket + about 12 SMTP replies x 15 s each is roughly 190 s, and writes have no timeout.
// The lease must outlive it, or a run a minute later could take an expired lease and send a duplicate.
const LEASE_MS = 5 * 60_000;

export type RunResult = 'disabled' | 'incomplete' | 'busy' | 'idle' | 'sent' | 'failed';

export function redact(message: string, password: string | null): string {
  return password === null || password === '' ? message : message.split(password).join('***');
}

export async function runNotifications(env: { DB: D1Database; PUBLIC_ORIGIN?: string }, now: Date, send: MailSender): Promise<RunResult> {
  const { settings, password } = await loadNotificationSettings(env.DB);
  if (!settings.enabled) return 'disabled';
  if (!isComplete(settings)) return 'incomplete';
  // Two single-row reads decide most minutes: no lease, prune or request query unless a send is possible.
  if (!needsWork(settings, await loadNotificationState(env.DB), now)) return 'idle';
  const token = crypto.randomUUID();
  if (!await acquireLease(env.DB, token, now, LEASE_MS)) return 'busy';
  try {
    // Cleared before reading requests: a change during this run sets it again for the next one. The state is read
    // again under the lease, since a run that just released it may have sent.
    const state = await takeDirty(env.DB);
    await pruneNotified(env.DB);
    const pending = await loadPendingRequests(env.DB);
    const seen = await notifiedKeys(env.DB);
    const newRequests = pending.filter(request => !seen.has(`${request.contributionId}:${request.kind}`));
    const decision = decide({ settings, state, now, pendingTotal: pending.length, newCount: newRequests.length });
    if (!decision.send) {
      // A run that finished between the pre-check and the lease (a send, a failure starting the backoff) can make
      // this one decline: keep the flag so unannounced requests are not skipped until an unrelated change.
      if (settings.rhythm !== 'daily' && newRequests.length > 0) await markDirty(env.DB);
      return 'idle';
    }
    const mail = composeMail({
      newRequests,
      totals: { names: pending.filter(request => request.kind === 'name').length, photos: pending.filter(request => request.kind === 'photo').length },
      reason: decision.reason,
      settings,
      cmsOrigin: env.PUBLIC_ORIGIN ?? null,
    });
    const at = now.toISOString();
    try {
      await send(settings, password, mail);
    } catch (error) {
      await recordFailure(env.DB, at, redact(error instanceof Error ? error.message : 'Unknown error', password));
      return 'failed';
    }
    // recordSuccess first: it sets lastDailyDate/lastSentAt, which stop a repeat in daily mode. A failed mark
    // then only announces the same requests again with the next change in immediate/grouped mode.
    await recordSuccess(env.DB, at, decision.reason === 'daily' ? decision.localDate : null);
    // One short line: never the error text, which could quote request names.
    await markNotified(env.DB, newRequests, at).catch(() => { console.error('notifications: mark failed'); });
    return 'sent';
  } finally {
    await releaseLease(env.DB, token);
  }
}
