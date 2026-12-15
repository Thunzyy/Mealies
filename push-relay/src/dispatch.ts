import { z } from 'zod';
import { eventKind, groupForEvent, pushChannel, pushPreview, target, type notificationData, type PushEventKind, type PushLanguage } from '../../src/lib/push/contract.ts';
import { eventLabel, pushCopy } from '../../src/lib/push/copy.ts';
import { deliveryLifetime, type PushJob, type PushStore } from './store.ts';

const expoStatus = z.discriminatedUnion('status', [
  z.object({ status: z.literal('ok'), id: z.string().optional() }),
  z.object({ status: z.literal('error'), details: z.object({ error: z.string() }).optional() }),
]);
export type ExpoStatus = z.infer<typeof expoStatus>;

export interface ExpoMessage {
  to: string;
  title: string;
  body: string;
  data: z.infer<typeof notificationData>;
  richContent?: { image: string };
  mutableContent?: true;
  ttl: number;
  priority: 'high';
  sound: 'default';
  channelId: string;
  threadId: string;
  collapseId: string;
  tag: string;
}

export interface PushTransport {
  send: (messages: ExpoMessage[]) => Promise<ExpoStatus[]>;
  receipts: (ids: string[]) => Promise<Record<string, ExpoStatus>>;
}

/** Expo push service. The access token is only needed when the Expo project enables enhanced push security. */
export class ExpoTransport implements PushTransport {
  private readonly accessToken?: string;

  constructor(accessToken?: string) {
    this.accessToken = accessToken || undefined;
  }

  private async post<T>(path: string, body: ExpoMessage[] | { ids: string[] }, schema: z.ZodType<{ data: T }>) {
    const headers = new Headers({ 'Content-Type': 'application/json', Accept: 'application/json' });
    if (this.accessToken) headers.set('Authorization', 'Bearer ' + this.accessToken);
    const response = await fetch('https://exp.host/--/api/v2/push/' + path, {
      method: 'POST', headers, body: JSON.stringify(body), redirect: 'manual', signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) throw new Error('Expo push HTTP ' + response.status);
    return schema.parse(await response.json()).data;
  }

  send(messages: ExpoMessage[]) {
    return this.post('send', messages, z.object({ data: expoStatus.array() }));
  }

  receipts(ids: string[]) {
    return this.post('getReceipts', { ids }, z.object({ data: z.record(z.string(), expoStatus) }));
  }
}

async function providerError(store: PushStore, job: PushJob, token: string, status: ExpoStatus, now: number) {
  const code = status.status === 'error' ? status.details?.error : undefined;
  if (code === 'DeviceNotRegistered') await store.invalidate(job.device_id, token);
  if (code === 'MessageRateExceeded' && job.phase === 'queued') return store.retry(job, now);
  if (code === 'InvalidCredentials' || code === 'MismatchSenderId') console.warn('Push provider credentials rejected');
  await store.settle(job.id, 'dead');
}

const actions = {
  recipeCreated: 'add', recipeUpdated: 'edit', recipeDeleted: 'remove', recipeTimeline: 'edit',
  shoppingItemAdded: 'add', shoppingItemDeleted: 'remove', shoppingListCreated: 'create', shoppingListDeleted: 'remove',
  mealCreated: 'plan', mealUpdated: 'edit', mealDeleted: 'remove',
  cookbookCreated: 'create', cookbookUpdated: 'edit', cookbookDeleted: 'remove', memberJoined: 'add',
} as const satisfies Record<PushEventKind, string>;

const verbs = {
  en: { add: 'added', edit: 'updated', remove: 'removed', create: 'created', plan: 'planned' },
  fr: { add: 'a ajouté', edit: 'a modifié', remove: 'a retiré', create: 'a créé', plan: 'a prévu' },
  es: { add: 'añadió', edit: 'actualizó', remove: 'eliminó', create: 'creó', plan: 'planificó' },
  pt: { add: 'adicionou', edit: 'alterou', remove: 'removeu', create: 'criou', plan: 'planeou' },
  de: { add: 'hinzugefügt', edit: 'geändert', remove: 'entfernt', create: 'erstellt', plan: 'geplant' },
};

function notificationText(job: PushJob, kind: PushEventKind, lang: PushLanguage) {
  const stored = JSON.parse(job.target);
  const destination = target.parse(stored);
  const image = z.url({ protocol: /^https$/ }).optional().parse(stored.photoUrl);
  const attachment = image ? { richContent: { image }, mutableContent: true as const } : {};
  const { actor, name, list } = pushPreview.optional().parse(stored.preview) ?? {};
  const date = destination.screen === 'planning'
    ? new Date(destination.date).toLocaleDateString(lang, { timeZone: 'UTC', day: 'numeric', month: 'short' }) : undefined;
  const title = [eventLabel(kind, lang), destination.screen === 'shopping' ? list : date].filter(Boolean).join(' · ');
  const subject = name || (destination.screen === 'recipes' ? destination.slug?.replace(/[-_]+/g, ' ') : undefined);
  if (!actor || !subject) return { ...attachment, title, body: subject || actor || pushCopy(lang).openApp };
  const verb = verbs[lang][actions[kind]];
  const body = lang === 'de' ? actor + ' hat „' + subject + '“ ' + verb + '.'
    : actor + ' ' + verb + (lang === 'fr' ? ' « ' + subject + ' ».' : ' “' + subject + '”.');
  return { ...attachment, title, body };
}

async function send(store: PushStore, transport: PushTransport, jobs: PushJob[], now: number) {
  const pending: { job: PushJob; message: ExpoMessage }[] = [];
  for (const job of jobs) {
    // Preferences and tokens may have changed since the event was queued.
    const device = await store.device(job.device_id);
    const kind = job.kind === 'test' ? 'test' : eventKind.safeParse(job.kind).data;
    if (!device || device.channel !== job.channel || !kind || !device.enabled || !device.token || device.expires_at <= now
        || job.authorized_until <= now || (kind !== 'test' && device.events[kind] !== true)) {
      await store.settle(job.id, 'dead');
      continue;
    }
    const group = groupForEvent(kind);
    pending.push({ job, message: {
      to: device.token,
      ...(kind === 'test' ? { title: pushCopy(device.language).testNotice, body: pushCopy(device.language).openApp }
        : notificationText(job, kind, device.language)),
      data: { source: 'mealie-mobile-push', version: 1, installation: device.id, message: job.id },
      ttl: Math.max(1, Math.ceil((job.occurred_at + deliveryLifetime - now) / 1000)),
      priority: 'high', sound: 'default', channelId: pushChannel(group), threadId: pushChannel(group),
      collapseId: job.id, tag: job.id,
    } });
  }
  for (let index = 0; index < pending.length; index += 100) {
    const batch = pending.slice(index, index + 100);
    let tickets: ExpoStatus[];
    try {
      tickets = await transport.send(batch.map(item => item.message));
      if (tickets.length !== batch.length) throw new Error('Expo ticket count');
    } catch {
      console.warn('Push provider send failed');
      for (const { job } of batch) await store.retry(job, now);
      continue;
    }
    for (const [position, { job, message }] of batch.entries()) {
      const ticket = tickets[position];
      if (ticket.status === 'ok' && ticket.id) await store.accepted(job.id, message.to, ticket.id, now);
      else await providerError(store, job, message.to, ticket, now);
    }
  }
}

async function receipts(store: PushStore, transport: PushTransport, jobs: PushJob[], now: number) {
  for (let index = 0; index < jobs.length; index += 1000) {
    const batch = jobs.slice(index, index + 1000);
    let answers: Record<string, ExpoStatus>;
    try {
      answers = await transport.receipts(batch.flatMap(job => job.ticket ? [job.ticket] : []));
    } catch {
      console.warn('Push provider receipts failed');
      for (const job of batch) await store.retry(job, now, 60_000);
      continue;
    }
    for (const job of batch) {
      const receipt = job.ticket ? answers[job.ticket] : undefined;
      if (!receipt) await store.retry(job, now, 60_000);
      else if (receipt.status === 'ok') await store.settle(job.id, 'done');
      else await providerError(store, job, job.sent_token ?? '', receipt, now);
    }
  }
}

let pruneAt = 0;

/** One pass of the queue: prune hourly, send what is due, then read due receipts. */
export async function tick(store: PushStore, transport: PushTransport, now = Date.now()) {
  if (now >= pruneAt) {
    pruneAt = now + 60 * 60_000;
    await store.prune(now);
  }
  for (let round = 0; round < 10; round++) {
    const jobs = await store.claim('queued', now);
    if (!jobs.length) break;
    await send(store, transport, jobs, now);
  }
  for (let round = 0; round < 10; round++) {
    const jobs = await store.claim('ticket', now);
    if (!jobs.length) break;
    await receipts(store, transport, jobs, now);
  }
}
