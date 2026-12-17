const hour = 60 * 60 * 1000;
const milestones = [hour, 10 * hour, 50 * hour];
const lastMilestone = milestones[milestones.length - 1];
const storageKey = 'mealies.reviewUsage.v1';

interface Usage {
  activeMs: number;
  /** Highest milestone already handled, including any skipped ones. */
  throughMs: number;
}

interface Storage {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
}

function decode(value: string | null): Usage {
  const initial = { activeMs: 0, throughMs: 0 };
  if (!value) return initial;
  try {
    const data = JSON.parse(value);
    return data && Number.isFinite(data.activeMs) && data.activeMs >= 0
      && (data.throughMs === 0 || milestones.includes(data.throughMs)) ? data : initial;
  } catch {
    return initial;
  }
}

/** One counter per installation. Only elapsed foreground intervals count, even if the wall clock changes. */
export function createReviewUsage(storage: Storage, elapsed = () => performance.now()) {
  let start: number | null = null;
  let generation = 0;
  let usage: Usage | undefined;
  let pending = Promise.resolve();

  // Serialize startup, background saves and completions so a stale write cannot undo a request.
  function update(action: (data: Usage) => Promise<void>) {
    pending = pending.then(async () => {
      usage ??= decode(await storage.getItem(storageKey));
      await action(usage);
    }).catch(() => undefined);
    return pending;
  }
  const save = (data: Usage) => storage.setItem(storageKey, JSON.stringify(data));

  function checkpoint() {
    if (start === null) return;
    const end = elapsed();
    const delta = Math.max(0, end - start);
    start = end;
    if (!delta || usage?.activeMs === lastMilestone || usage?.throughMs === lastMilestone) return;
    return update(async data => {
      if (data.throughMs === lastMilestone) return;
      data.activeMs = Math.min(lastMilestone, data.activeMs + delta);
      await save(data);
    });
  }

  return {
    checkpoint,
    setActive(active: boolean) {
      if (active === (start !== null)) return;
      generation++;
      if (active) {
        start = elapsed();
        return;
      }
      const saved = checkpoint();
      start = null;
      return saved;
    },
    manualReview() {
      generation++;
      return update(async data => {
        data.throughMs = lastMilestone;
        await save(data);
      });
    },
    completed(safe: () => boolean, available: () => Promise<boolean>, request: () => Promise<void>) {
      if (start === null) return;
      const session = generation;
      checkpoint();
      return update(async data => {
        const current = () => session === generation && safe();
        const reached = milestones.filter(ms => ms <= data.activeMs).at(-1);
        if (!reached || reached <= data.throughMs || !current()) return;
        if (!await available() || !current()) return;
        // The stores never tell us whether the dialog was shown or a review was submitted.
        await save({ ...data, throughMs: reached });
        if (!current()) return save(data);
        data.throughMs = reached;
        await request();
      });
    },
  };
}
