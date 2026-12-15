import AsyncStorage from '@react-native-async-storage/async-storage';
import { randomUUID } from 'expo-crypto';
import { z } from 'zod';
import { MealieHttpError } from '../mealieApi';
import { publishClientEvent, type PushScope } from './client';
import { clientEvent, mobileEventLifetime, type ClientEvent } from './contract';

const storageKey = 'mealie_mobile.push_outbox.v1';
const entry = z.object({ account: z.string(), event: clientEvent });
type Entry = z.infer<typeof entry>;
const draining = new Set<string>();
let writes: Promise<void> = Promise.resolve();
// Entries saved by this process, once known: the periodic retry skips the storage read when none wait.
let savedCount: number | null = null;

async function readEntries() {
  const saved = await AsyncStorage.getItem(storageKey);
  if (!saved) { savedCount = 0; return []; }
  try {
    const entries = z.array(z.unknown()).parse(JSON.parse(saved)).flatMap(value => {
      const row = entry.safeParse(value);
      return row.success && Date.now() - row.data.event.occurredAt < mobileEventLifetime ? [row.data] : [];
    });
    savedCount = entries.length;
    return entries;
  } catch { return []; }
}

function editEntries(edit: (entries: Entry[]) => Entry[]) {
  const update = writes.then(async () => {
    const entries = edit(await readEntries()).slice(-128);
    await AsyncStorage.setItem(storageKey, JSON.stringify(entries));
    savedCount = entries.length;
  });
  writes = update.catch(() => {});
  return update;
}

export async function reportActivities(account: string, scope: PushScope,
  activities: Pick<ClientEvent, 'kind' | 'target' | 'preview'>[]) {
  const occurredAt = Date.now();
  await editEntries(entries => scope.isCurrent() ? [...entries, ...activities.map(activity => ({
    account, event: { ...activity, id: randomUUID(), occurredAt },
  }))] : entries);
  await flushActivities(account, scope);
}

export async function flushActivities(account: string, scope: PushScope) {
  if (draining.has(account) || !scope.isCurrent() || savedCount === 0) return;
  draining.add(account);
  try {
    for (let batch = 0; batch < 3 && scope.isCurrent(); batch++) {
      await writes;
      const pending = (await readEntries()).filter(item => item.account === account).slice(0, 24);
      if (!pending.length) break;
      for (const { event } of pending) {
        if (!scope.isCurrent()) return;
        try { await publishClientEvent(scope, event); }
        catch (error) {
          if (!(error instanceof MealieHttpError) || ![400, 403, 404, 415, 422].includes(error.status)) return;
        }
        await editEntries(entries => entries.filter(item => item.event.id !== event.id || item.account !== account));
      }
    }
  } finally {
    draining.delete(account);
  }
}
