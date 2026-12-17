import { z } from 'zod';
import { eventKind, groupForEvent, pushChannel, pushPreview, isShoppingTripEvent, target, type notificationData, type PushEventKind, type PushLanguage } from '../../src/lib/push/contract.ts';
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
  data: z.infer<typeof notificationData> & { sender?: { name: string; avatar: string; key: string } };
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

// Keep user-authored labels out of the translations. The second line is the
// subject itself, so it remains readable even when the OS shortens the title.
const actions = {
  recipeCreated: ['added a recipe', 'a ajouté une recette', 'hat ein Rezept hinzugefügt', 'añadió una receta', 'adicionou uma receita'],
  recipeUpdated: ['updated a recipe', 'a modifié une recette', 'hat ein Rezept geändert', 'actualizó una receta', 'alterou uma receita'],
  recipeDeleted: ['removed a recipe', 'a supprimé une recette', 'hat ein Rezept entfernt', 'eliminó una receta', 'removeu uma receita'],
  recipeTimeline: ['updated the recipe history', 'a modifié l’historique', 'hat den Verlauf geändert', 'actualizó el historial', 'alterou o histórico'],
  shoppingItemAdded: ['added an item', 'a ajouté un article', 'hat einen Artikel hinzugefügt', 'añadió un artículo', 'adicionou um artigo'],
  shoppingItemDeleted: ['removed an item', 'a retiré un article', 'hat einen Artikel entfernt', 'quitó un artículo', 'removeu um artigo'],
  shoppingItemAssigned: ['assigned an item', 'a attribué un article', 'hat einen Artikel zugewiesen', 'asignó un artículo', 'atribuiu um artigo'],
  shoppingItemUnassigned: ['removed an assignment', 'a retiré une attribution', 'hat eine Zuweisung aufgehoben', 'retiró una asignación', 'removeu uma atribuição'],
  shoppingItemCollected: ['put an item in the cart', 'a mis un article dans le panier', 'hat einen Artikel in den Einkaufswagen gelegt', 'añadió un artículo al carrito', 'pôs um artigo no carrinho'],
  shoppingItemReturned: ['took an item out of the cart', 'a sorti un article du panier', 'hat einen Artikel aus dem Einkaufswagen genommen', 'sacó un artículo del carrito', 'retirou um artigo do carrinho'],
  shoppingListCreated: ['created a shopping list', 'a créé une liste de courses', 'hat eine Einkaufsliste erstellt', 'creó una lista de la compra', 'criou uma lista de compras'],
  shoppingListDeleted: ['removed a shopping list', 'a supprimé une liste de courses', 'hat eine Einkaufsliste gelöscht', 'eliminó una lista de la compra', 'removeu uma lista de compras'],
  mealCreated: ['planned a meal', 'a planifié un repas', 'hat eine Mahlzeit geplant', 'planificó una comida', 'planeou uma refeição'],
  mealUpdated: ['updated a meal', 'a modifié un repas', 'hat eine Mahlzeit geändert', 'actualizó una comida', 'alterou uma refeição'],
  mealDeleted: ['removed a meal', 'a retiré un repas', 'hat eine Mahlzeit entfernt', 'quitó una comida', 'removeu uma refeição'],
  cookbookCreated: ['created a cookbook', 'a créé un livre de recettes', 'hat ein Kochbuch erstellt', 'creó un recetario', 'criou um livro de receitas'],
  cookbookUpdated: ['updated a cookbook', 'a modifié un livre de recettes', 'hat ein Kochbuch geändert', 'actualizó un recetario', 'alterou um livro de receitas'],
  cookbookDeleted: ['removed a cookbook', 'a supprimé un livre de recettes', 'hat ein Kochbuch entfernt', 'eliminó un recetario', 'removeu um livro de receitas'],
  memberJoined: ['added a household member', 'a ajouté un membre au foyer', 'hat ein Haushaltsmitglied hinzugefügt', 'añadió un miembro al hogar', 'adicionou um membro ao agregado'],
} satisfies Record<PushEventKind, [string,string,string,string,string]>;
const languageIndex = { en: 0, fr: 1, de: 2, es: 3, pt: 4 } satisfies Record<PushLanguage, number>;

function notificationText(job: PushJob, kind: PushEventKind, lang: PushLanguage) {
  const stored = JSON.parse(job.target);
  const destination = target.parse(stored);
  const image = z.url({ protocol: /^https$/ }).optional().parse(stored.photoUrl);
  const { actor, name, list, assignee, reassigned } = pushPreview.optional().parse(stored.preview) ?? {};
  const portrait = z.object({ url: z.url({ protocol: /^https$/ }), key: z.string().regex(/^[a-f0-9]{64}$/) }).optional().parse(stored.portrait);
  const sender = actor && portrait ? { name: actor, avatar: portrait.url, key: portrait.key } : undefined;
  const attachment = { sender, ...(image ? { richContent: { image } } : {}),
    ...(image || sender ? { mutableContent: true as const } : {}) };
  const date = destination.screen === 'planning'
    ? new Date(destination.date).toLocaleDateString(lang, { timeZone: 'UTC', day: 'numeric', month: 'short' }) : undefined;
  const subject = name || (destination.screen === 'recipes' ? destination.slug?.replace(/[-_]+/g, ' ') : undefined);
  if (isShoppingTripEvent(kind)) {
    let action = actions[kind][languageIndex[lang]];
    const moved = kind === 'shoppingItemAssigned' && reassigned;
    if (moved) {
      action = {
        en: 'reassigned an item' + (assignee ? ` to ${assignee}` : ''),
        fr: 'a réattribué un article' + (assignee ? ` à ${assignee}` : ''),
        de: 'hat ' + (assignee ? `${assignee} ` : '') + 'einen Artikel neu zugewiesen',
        es: 'reasignó un artículo' + (assignee ? ` a ${assignee}` : ''),
        pt: 'reatribuiu um artigo' + (assignee ? ` a ${assignee}` : ''),
      }[lang];
    } else if (assignee && kind === 'shoppingItemAssigned') {
      action = {
        en: `assigned an item to ${assignee}`, fr: `a attribué un article à ${assignee}`,
        de: `hat ${assignee} einen Artikel zugewiesen`, es: `asignó un artículo a ${assignee}`, pt: `atribuiu um artigo a ${assignee}`,
      }[lang];
    } else if (assignee && kind === 'shoppingItemUnassigned') {
      action = {
        en: `unassigned an item from ${assignee}`, fr: `a retiré un article à ${assignee}`,
        de: `hat die Zuweisung an ${assignee} aufgehoben`, es: `quitó la asignación a ${assignee}`, pt: `removeu a atribuição a ${assignee}`,
      }[lang];
    }
    const fallback = moved ? {
      en: 'Item reassigned', fr: 'Article réattribué', de: 'Artikel neu zugewiesen',
      es: 'Artículo reasignado', pt: 'Artigo reatribuído',
    }[lang] : eventLabel(kind, lang);
    const title = actor ? actor + ' ' + action : fallback;
    const body = [subject, !actor && assignee, list].filter(Boolean).join(' · ') || pushCopy(lang).openApp;
    return { ...attachment, title, body };
  }
  const item = kind === 'shoppingItemAdded' || kind === 'shoppingItemDeleted';
  const context = item ? list : date;
  const prefix = context ? context + (lang === 'fr' ? ' : ' : ': ') : '';
  if (!actor) return { ...attachment, title: prefix + eventLabel(kind, lang), body: subject || pushCopy(lang).openApp };
  let action = actions[kind][languageIndex[lang]];
  if (item && list) {
    const added = kind === 'shoppingItemAdded';
    if (lang === 'de') action = added ? `hat einen Artikel zu ${list} hinzugefügt` : `hat einen Artikel aus ${list} entfernt`;
    else {
      const prep = { en: added ? 'to' : 'from', fr: added ? 'à' : 'de', es: added ? 'a' : 'de', pt: added ? 'a' : 'de' };
      action += ' ' + prep[lang] + ' ' + list;
    }
  }
  return { ...attachment, title: (item ? '' : prefix) + actor + ' ' + action, body: subject || pushCopy(lang).openApp };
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
    const { sender, ...content } = kind === 'test'
      ? { title: pushCopy(device.language).testNotice, body: pushCopy(device.language).openApp, sender: undefined }
      : notificationText(job, kind, device.language);
    // iOS uses the communication sender's display name as the banner title,
    // even if the notification service sets title again. Keep the stable sender key.
    const displaySender = sender && { ...sender, name: content.title };
    pending.push({ job, message: {
      to: device.token,
      ...content,
      data: { source: 'mealie-mobile-push', version: 1, installation: device.id, message: job.id, ...(displaySender ? { sender: displaySender } : {}) },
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
