import { z } from 'zod';
import {
  defaultEventFlags, eventFlags, eventKind, isShoppingTripEvent, language, mobileEventLifetime, pushPath, target, tripRecipientInput,
  type ClientEvent, type PushPreferenceChange, type PushTarget, type enrollment,
} from '../../src/lib/push/contract.ts';
import { sha256 } from './instance.ts';
import { validPhoto, validCutout } from './photos.ts';
import type { Db, Stmt } from './db.ts';

const minute = 60_000;
const day = 86_400_000;
const enrollmentLifetime = 45 * day;
export const deliveryLifetime = 2 * 60 * minute;
const retention = 7 * day;
// Covers the retry backoff (30 s, 1, 2, 4, 8 min) after the phone's own 15-minute outbox.
const sendWindow = 30 * minute;
const staleClaim = 10 * minute;
const receiptDelay = 15 * minute;
const channelCapacity = 64;

/** The caller of a request, already resolved to its channel. */
export type Caller = { id: string; channel: string; manager: boolean };
export type Mode = 'verified' | 'open' | 'unavailable';
export type Enrollment = z.infer<typeof enrollment>;

function preferenceDefaults(saved?: Enrollment['events']) {
  // A legacy "all off" wrote only the previously active switches. Keep that installation silent.
  const flags = { ...defaultEventFlags, ...saved };
  if (saved?.recipeCreated === false && saved.shoppingItemAdded === false && !Object.values(saved).some(Boolean)) {
    for (const kind of eventKind.options) if (defaultEventFlags[kind]) flags[kind] = false;
  }
  return flags;
}

const deviceRow = z.object({
  id: z.string(), channel: z.string(), user_id: z.string(), token: z.string().nullable(), language,
  events: z.string().transform(value => preferenceDefaults(eventFlags.parse(JSON.parse(value)))),
  enabled: z.number().transform(Boolean), manager: z.number().transform(Boolean),
  activated_at: z.number(), expires_at: z.number(), tested_at: z.number(),
});
export type PushDevice = z.infer<typeof deviceRow>;

const jobRow = z.object({
  id: z.string(), device_id: z.string(), channel: z.string(), kind: z.string(), target: z.string(),
  occurred_at: z.number(), authorized_until: z.number(), attempts: z.number(),
  ticket: z.string().nullable(), sent_token: z.string().nullable(),
});
export type Phase = 'queued' | 'ticket';
export type PushJob = z.infer<typeof jobRow> & { phase: Phase };
const claimedState = { queued: 'sending', ticket: 'checking' } satisfies Record<Phase, string>;

export class PushStore {
  readonly db: Db;

  constructor(db: Db) {
    this.db = db;
  }

  async device(id: string): Promise<PushDevice | null> {
    const row = await this.db.prepare('SELECT * FROM devices WHERE id = ?').bind(id).first();
    return row ? deviceRow.parse(row) : null;
  }

  async ownDevice(id: string, caller: Caller) {
    const device = await this.device(id);
    return device?.user_id === caller.id && device.channel === caller.channel ? device : null;
  }

  private removal(id: string, now: number): Stmt[] {
    return [
      this.db.prepare('INSERT OR IGNORE INTO revoked_devices VALUES (?, ?)').bind(id, now),
      this.db.prepare('DELETE FROM messages WHERE device_id = ?').bind(id),
      this.db.prepare('DELETE FROM devices WHERE id = ?').bind(id),
    ];
  }

  async register(id: string, caller: Caller, input: Enrollment, now: number): Promise<'ok' | 'conflict' | 'full'> {
    if (await this.db.prepare('SELECT 1 AS revoked FROM revoked_devices WHERE id = ?').bind(id).first()) return 'conflict';
    const device = await this.device(id);
    // The installation secret proves it is the same phone: when the relay changes an instance's
    // mode, the phone's installation moves to the new channel instead of being locked out.
    if (device && device.user_id !== caller.id) return 'conflict';
    const moving = device !== null && device.channel !== caller.channel;
    if (!input.activate && (!device || !device.enabled)) return 'conflict';
    const writes: Stmt[] = [];
    if (moving) writes.push(this.db.prepare('DELETE FROM messages WHERE device_id = ?').bind(id));
    const holder = await this.db.prepare('SELECT id FROM devices WHERE token = ? AND id != ?').bind(input.token, id)
      .first<{ id: string }>();
    if (holder) {
      if (!input.activate || !(await this.ownDevice(holder.id, caller))) return 'conflict';
      writes.push(...this.removal(holder.id, now));
    }
    if (!device || moving) {
      const count = await this.db.prepare('SELECT COUNT(*) AS n FROM devices WHERE channel = ?').bind(caller.channel)
        .first<{ n: number }>();
      if ((count?.n ?? 0) - (holder ? 1 : 0) >= channelCapacity) return 'full';
    }
    const enabledSince = device?.enabled && !moving && device.expires_at > now ? device.activated_at : now;
    const flags = preferenceDefaults(input.events);
    if (!caller.manager) delete flags.memberJoined;
    writes.push(this.db.prepare(`
      INSERT INTO devices (id, channel, user_id, token, language, events, enabled, manager, activated_at, expires_at)
      VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET channel = excluded.channel, token = excluded.token, language = excluded.language, enabled = 1,
        manager = excluded.manager, activated_at = excluded.activated_at, expires_at = excluded.expires_at
    `).bind(id, caller.channel, caller.id, input.token, input.language, JSON.stringify(flags), caller.manager ? 1 : 0,
      enabledSince, now + enrollmentLifetime));
    await this.db.batch(writes);
    return 'ok';
  }

  async update(id: string, caller: Caller, change: PushPreferenceChange) {
    const device = await this.ownDevice(id, caller);
    if (!device) return false;
    if ('kind' in change || 'kinds' in change) {
      const kinds = 'kind' in change ? [change.kind] : change.kinds;
      if (!caller.manager && kinds.includes('memberJoined')) return false;
      const events = { ...device.events };
      for (const kind of kinds) events[kind] = change.enabled;
      await this.db.prepare('UPDATE devices SET events = ? WHERE id = ?').bind(JSON.stringify(events), id).run();
    } else {
      await this.db.prepare('UPDATE devices SET enabled = 0 WHERE id = ?').bind(id).run();
    }
    return true;
  }

  async revoke(id: string, now: number) {
    await this.db.batch(this.removal(id, now));
  }

  async invalidate(id: string, token: string) {
    await this.db.prepare('UPDATE devices SET enabled = 0, token = NULL WHERE id = ? AND token = ?').bind(id, token).run();
  }

  private queue(channel: string, kind: string, destination: PushTarget, occurredAt: number, devices: string[], now: number,
    preview?: ClientEvent['preview'], photoUrl?: string, portrait?: { url: string; key: string }) {
    // The preview travels with queued jobs only. message() parses the navigation target alone.
    const json = JSON.stringify({ ...destination, preview, photoUrl, portrait });
    return devices.map(device => this.db.prepare(`
      INSERT INTO messages (id, device_id, channel, kind, target, occurred_at, authorized_until, due_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).bind(crypto.randomUUID(), device, channel, kind, json, occurredAt, now + sendWindow, now));
  }

  /**
   * Queues an event from a member's phone for the other devices of the channel.
   * `members` is the verified household directory, or null for an open channel.
   * Returns the number of queued messages.
   */
  async acceptEvent(author: Caller, members: ReadonlyMap<string, { manager: boolean }> | null, event: ClientEvent, now: number, publicUrl?: string) {
    if (event.occurredAt < now - mobileEventLifetime || event.occurredAt > now + minute) return 0;
    const trip = isShoppingTripEvent(event.kind);
    if (trip && !event.tripRecipients?.length) return 0;
    const seen = await this.db.prepare('INSERT OR IGNORE INTO seen_events VALUES (?, ?, ?)')
      .bind(author.channel, 'app:' + author.id + ':' + event.id, now).run();
    if (!seen.meta.changes) return 0;
    const occurredAt = Math.min(now, event.occurredAt);
    const { results } = await this.db.prepare(`
      SELECT * FROM devices WHERE channel = ? AND enabled = 1 AND expires_at > ? AND activated_at <= ? AND user_id != ?
    `).bind(author.channel, now, occurredAt, author.id).all();
    const candidates = deviceRow.array().parse(results).filter(device => {
      if (device.events[event.kind] !== true) return false;
      if (!members) return event.kind !== 'memberJoined';
      const member = members.get(device.user_id);
      return member !== undefined && (event.kind !== 'memberJoined' || member.manager);
    });
    // An audience only narrows the existing household, enrollment and preference filters.
    // Never queue the audience itself, even for retries or notification taps.
    const audience = new Set(event.tripRecipients);
    const matches = trip ? await Promise.all(candidates.map(async device =>
      audience.has(await sha256(tripRecipientInput(event.id, device.user_id))))) : undefined;
    const recipients = matches ? candidates.filter((_, index) => matches[index]) : candidates;
    if (recipients.length) {
      const writes: Stmt[] = [];
      const save = (data: string | undefined, allowCutout: boolean) => {
        if (!publicUrl || !data) return;
        const ext = validPhoto(data) ? 'jpg' : allowCutout && validCutout(data) ? 'png' : undefined;
        if (!ext) return;
        const id = crypto.randomUUID();
        // The legacy jpeg column holds the bounded base64 payload for either image format.
        writes.push(this.db.prepare('INSERT INTO notification_photos (id, jpeg, expires_at) VALUES (?, ?, ?)')
          .bind(id, data, occurredAt + deliveryLifetime));
        return publicUrl + pushPath + '/photos/' + id + '.' + ext;
      };
      const photoUrl = save(event.photo, true);
      const avatar = event.preview?.actor && save(event.avatar, false);
      const portrait = avatar ? { url: avatar, key: await sha256(JSON.stringify([author.channel,author.id])) } : undefined;
      writes.push(...this.queue(author.channel, event.kind, event.target, occurredAt,
        recipients.map(item => item.id), now, event.preview, photoUrl, portrait));
      await this.db.batch(writes);
    }
    return recipients.length;
  }

  async photo(id: string, now: number) {
    const record = await this.db.prepare('SELECT jpeg FROM notification_photos WHERE id = ? AND expires_at > ?')
      .bind(id, now).first<{ jpeg: string }>();
    return record?.jpeg;
  }

  async enqueueTest(device: PushDevice, now: number) {
    if (!device.enabled || device.expires_at <= now || device.tested_at > now - minute) return false;
    await this.db.batch([
      ...this.queue(device.channel, 'test', { screen: 'settings' }, now, [device.id], now),
      this.db.prepare('UPDATE devices SET tested_at = ? WHERE id = ?').bind(now, device.id),
    ]);
    return true;
  }

  async message(device: PushDevice, id: string, now: number): Promise<PushTarget | null> {
    const row = await this.db.prepare(`
      SELECT target FROM messages WHERE id = ? AND device_id = ? AND channel = ? AND occurred_at >= ? AND state != 'dead'
    `).bind(id, device.id, device.channel, now - retention).first<{ target: string }>();
    return row ? target.parse(JSON.parse(row.target)) : null;
  }

  /** Hands out due jobs once: concurrent ticks never claim the same row. */
  async claim(phase: Phase, now: number): Promise<PushJob[]> {
    const claimed = claimedState[phase];
    await this.db.prepare('UPDATE messages SET state = ?, claimed_at = NULL WHERE state = ? AND claimed_at < ?')
      .bind(phase, claimed, now - staleClaim).run();
    const { results } = await this.db.prepare(`
      UPDATE messages SET state = ?, claimed_at = ? WHERE id IN (
        SELECT id FROM messages WHERE state = ? AND due_at <= ? AND occurred_at >= ? ORDER BY due_at LIMIT 100
      ) RETURNING *
    `).bind(claimed, now, phase, now, now - (phase === 'queued' ? deliveryLifetime : retention)).all();
    return jobRow.array().parse(results).map(job => ({ ...job, phase }));
  }

  async accepted(id: string, token: string, ticket: string, now: number) {
    await this.db.prepare(`
      UPDATE messages SET state = 'ticket', target = json_remove(target, '$.preview', '$.photoUrl', '$.portrait'), ticket = ?, sent_token = ?, attempts = 0, due_at = ?, claimed_at = NULL
      WHERE id = ?
    `).bind(ticket, token, now + receiptDelay, id).run();
  }

  async settle(id: string, state: 'done' | 'dead') {
    await this.db.prepare("UPDATE messages SET state = ?, target = json_remove(target, '$.preview', '$.photoUrl', '$.portrait'), sent_token = NULL, ticket = NULL, claimed_at = NULL WHERE id = ?")
      .bind(state, id).run();
  }

  async retry(job: PushJob, now: number, delay = 30_000) {
    if (job.attempts >= 6) return this.settle(job.id, 'dead');
    await this.db.prepare('UPDATE messages SET state = ?, due_at = ?, attempts = attempts + 1, claimed_at = NULL WHERE id = ?')
      .bind(job.phase, now + delay * 2 ** job.attempts, job.id).run();
  }

  async prune(now: number) {
    await this.db.batch([
      this.db.prepare("UPDATE messages SET target = json_remove(target, '$.preview', '$.photoUrl', '$.portrait'), state = 'dead' WHERE state IN ('queued', 'sending') AND authorized_until <= ?").bind(now),
      this.db.prepare('DELETE FROM notification_photos WHERE expires_at <= ?').bind(now),
      this.db.prepare('DELETE FROM messages WHERE occurred_at < ?').bind(now - retention),
      this.db.prepare('DELETE FROM seen_events WHERE received_at < ?').bind(now - retention),
      this.db.prepare('DELETE FROM messages WHERE device_id IN (SELECT id FROM devices WHERE expires_at <= ?)').bind(now),
      this.db.prepare('DELETE FROM devices WHERE expires_at <= ?').bind(now),
      this.db.prepare('DELETE FROM revoked_devices WHERE revoked_at < ?').bind(now - enrollmentLifetime),
      this.db.prepare('DELETE FROM instances WHERE expires_at < ?').bind(now - day),
    ]);
  }

  async instanceMode(id: string, now: number): Promise<Mode | null> {
    const row = await this.db.prepare('SELECT mode FROM instances WHERE id = ? AND expires_at > ?')
      .bind(id, now).first<{ mode: string }>();
    return z.enum(['verified', 'open', 'unavailable']).safeParse(row?.mode).data ?? null;
  }

  async saveInstanceMode(id: string, mode: Mode, now: number, lifetime: number) {
    await this.db.prepare(`
      INSERT INTO instances (id, mode, checked_at, expires_at) VALUES (?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET mode = excluded.mode, checked_at = excluded.checked_at, expires_at = excluded.expires_at
    `).bind(id, mode, now, now + lifetime).run();
  }
}
