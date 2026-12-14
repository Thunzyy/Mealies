import { activityProps, planAlarm, selectEntry, type CookActivityCopy, type CookActivityEntry, type CookActivityProps } from './cookActivity';
import { COOK_TIMER_PREFIX, cookAlarmId, cookTimerKey, isExpired, readCookTimerRecord, type CookTimerRecord } from './cookTimerRecord';

/** The system surface: Live Activity on iOS, ongoing notification on Android, nothing elsewhere. */
export interface ActivityHost {
  show(props: CookActivityProps, staleAt: number | null): Promise<void>;
  /** Ends the shown activity; `final` keeps a last state visible under the default dismissal. */
  end(final: CookActivityProps | null): Promise<void>;
  /** Attaches to an activity left by a previous process; true when one exists. */
  adopt(): Promise<boolean>;
}

export interface AlarmPort {
  schedule(id: string, at: number, title: string, body: string): Promise<void>;
  cancel(id: string): Promise<void>;
}

export interface StoragePort {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
  remove(key: string): Promise<void>;
  keys(): Promise<string[]>;
}

interface Deps {
  host: ActivityHost;
  alarm: AlarmPort;
  storage: StoragePort;
  now: () => number;
  copy: () => CookActivityCopy;
}

const restoredId = (id: string) => `restored:${id}`;

/** Owns the single system activity and the per-recipe alarms for every mounted recipe screen.
 * Operations run one after another; the stored record is written before the alarm changes. */
export class CookActivityCoordinator {
  private readonly entries = new Map<string, CookActivityEntry>();
  /** Timers kept from a previous process or an unmounted screen, keyed by recipe id. */
  private readonly orphans = new Map<string, CookTimerRecord>();
  /** Screens to reset when a finished timer is dismissed from the system activity. */
  private readonly dismissers = new Map<string, () => void>();
  private scope: string | null = null;
  private showing = false;
  private chain: Promise<unknown> = Promise.resolve();

  constructor(private readonly deps: Deps) {}

  setScope(scope: string | null): void {
    if (scope === this.scope) return;
    this.scope = scope;
    this.orphans.clear();
  }

  upsert(entry: CookActivityEntry): Promise<void> {
    return this.run(async () => {
      const previous = this.entries.get(entry.instanceId);
      const orphan = this.orphans.get(entry.recipeId);
      this.entries.set(entry.instanceId, entry);
      if (entry.timer) this.orphans.delete(entry.recipeId);
      const before = previous ? previous.timer : orphan ?? null;
      // A first idle report never erases a stored timer: the screen may not have restored it yet.
      // Another screen of the same recipe owning a timer keeps it: this one never erases or cancels it.
      const sharedOwner = !entry.timer && this.ownedElsewhere(entry.recipeId, entry.instanceId);
      if (entry.timer) await this.write(entry.recipeId, entry.timer);
      else if (previous?.timer && !sharedOwner) await this.erase(entry.recipeId);
      // Only a screen that reported a timer may cancel it; a stored one stays until adopted.
      if ((previous || entry.timer) && !sharedOwner) await this.applyAlarm(before, entry.timer, entry.recipeId);
      await this.refresh();
    });
  }

  remove(instanceId: string, abandonTimer: boolean): Promise<void> {
    return this.run(async () => {
      const entry = this.entries.get(instanceId);
      if (!entry) return;
      this.entries.delete(instanceId);
      if (entry.timer && !this.ownedElsewhere(entry.recipeId, instanceId)) {
        if (abandonTimer) {
          await this.erase(entry.recipeId);
          await this.deps.alarm.cancel(cookAlarmId(entry.recipeId));
        } else {
          this.orphans.set(entry.recipeId, entry.timer);
        }
      }
      await this.refresh();
    });
  }

  onDismiss(instanceId: string, reset: () => void): () => void {
    this.dismissers.set(instanceId, reset);
    return () => { if (this.dismissers.get(instanceId) === reset) this.dismissers.delete(instanceId); };
  }

  /** The finished timer's button on the Lock Screen or Dynamic Island: every finished timer is
   * cleared (its screen resets it, a stored one is erased) and the activity goes away at once,
   * unless something is still in progress. A running or paused timer is never touched. */
  dismissFinished(): Promise<void> {
    return this.run(async () => {
      const now = this.deps.now();
      const cleared = new Set<string>();
      for (const entry of this.entries.values()) {
        if (this.expire(entry, now).timer?.status !== 'finished') continue;
        cleared.add(entry.instanceId);
        this.dismissers.get(entry.instanceId)?.();
      }
      for (const record of this.orphans.values()) {
        const ranOut = record.status === 'running' && record.deadline !== null && record.deadline <= now;
        if (record.status !== 'finished' && !ranOut) continue;
        this.orphans.delete(record.recipeId);
        await this.erase(record.recipeId);
      }
      const left = this.candidates().filter(entry => !cleared.has(entry.instanceId)).map(entry => this.expire(entry, now));
      const next = selectEntry(left);
      if (next && next.timer?.status !== 'finished') { await this.refresh(); return; }
      await this.deps.host.end(null);
      this.showing = false;
    });
  }

  stored(recipeId: string): Promise<CookTimerRecord | null> {
    return this.run(async () => {
      // A second screen of a recipe whose timer is live elsewhere starts idle instead of sharing it.
      if (!this.scope || this.ownedElsewhere(recipeId, null)) return null;
      const record = readCookTimerRecord(await this.deps.storage.get(cookTimerKey(this.scope, recipeId)), this.deps.now());
      // Remembered so the screen adopting it does not schedule its alarm a second time.
      if (record && ![...this.entries.values()].some(entry => entry.recipeId === recipeId && entry.timer)) this.orphans.set(recipeId, record);
      return record;
    });
  }

  reconcile(): Promise<void> {
    return this.run(async () => {
      this.orphans.clear();
      const now = this.deps.now();
      const scope = this.scope;
      if (scope) {
        const prefix = `${COOK_TIMER_PREFIX}${scope}:`;
        const keys = (await this.deps.storage.keys()).filter(key => key.startsWith(prefix));
        for (const key of keys) {
          const record = readCookTimerRecord(await this.deps.storage.get(key), now);
          if (!record || cookTimerKey(scope, record.recipeId) !== key) await this.deps.storage.remove(key);
          else if (![...this.entries.values()].some(entry => entry.recipeId === record.recipeId)) this.orphans.set(record.recipeId, record);
        }
      } else {
        this.entries.clear();
      }
      this.showing = await this.deps.host.adopt() || this.showing;
      await this.refresh(true);
    });
  }

  private run<T>(task: () => Promise<T>): Promise<T> {
    const next = this.chain.then(task, task);
    this.chain = next.catch(() => undefined);
    return next;
  }

  private ownedElsewhere(recipeId: string, instanceId: string | null): boolean {
    return [...this.entries.values()].some(entry => entry.recipeId === recipeId && entry.instanceId !== instanceId && entry.timer !== null);
  }

  // Storage failures never stop the alarm from following the timer.
  private async write(recipeId: string, record: CookTimerRecord) {
    if (!this.scope) return;
    try { await this.deps.storage.set(cookTimerKey(this.scope, recipeId), JSON.stringify(record)); } catch { /* kept in memory */ }
  }

  private async erase(recipeId: string) {
    if (!this.scope) return;
    try { await this.deps.storage.remove(cookTimerKey(this.scope, recipeId)); } catch { /* expires on its own */ }
  }

  private async applyAlarm(before: CookTimerRecord | null, after: CookTimerRecord | null, recipeId: string) {
    const plan = planAlarm(before, after, recipeId, this.deps.copy(), this.deps.now());
    if (plan.kind === 'schedule') await this.deps.alarm.schedule(plan.id, plan.at, plan.title, plan.body);
    else if (plan.kind === 'cancel') await this.deps.alarm.cancel(plan.id);
  }

  private candidates(): CookActivityEntry[] {
    const restored = [...this.orphans.values()].map((record): CookActivityEntry => ({
      instanceId: restoredId(record.recipeId), recipeId: record.recipeId, recipeName: record.recipeName,
      cookModeOpen: false, stepIndex: record.stepIndex, stepCount: record.stepCount, stepTitle: record.stepTitle,
      timer: record, touchedAt: record.touchedAt,
    }));
    return [...this.entries.values(), ...restored];
  }

  /** On launch, a timer that ended while the app was gone is shown as done once, then dismissed. */
  private async refresh(launch = false) {
    const now = this.deps.now();
    const copy = this.deps.copy();
    for (const record of this.orphans.values()) {
      if (!isExpired(record, now)) continue;
      this.orphans.delete(record.recipeId);
      await this.erase(record.recipeId);
    }
    const live = this.candidates().map(entry => this.expire(entry, now));
    const active = live.filter(entry => !(launch && entry.instanceId.startsWith('restored:') && entry.timer?.status === 'finished'));
    const selected = selectEntry(active);
    if (selected) {
      const props = activityProps(selected, copy, now);
      await this.deps.host.show(props, props.timerEnd);
      this.showing = true;
      return;
    }
    const finished = selectEntry(live);
    if (this.showing || finished) {
      await this.deps.host.end(finished ? activityProps(finished, copy, now) : null);
      this.showing = false;
    }
  }

  private expire(entry: CookActivityEntry, now: number): CookActivityEntry {
    const timer = entry.timer;
    if (timer?.status !== 'running' || timer.deadline === null || timer.deadline > now) return entry;
    return { ...entry, timer: { ...timer, status: 'finished', deadline: null, remainingMs: 0, finishedAt: timer.deadline } };
  }
}
