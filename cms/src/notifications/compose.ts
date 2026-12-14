import type { NotificationSettings } from './settings';

export type PendingRequest = {
  contributionId: number;
  kind: 'name' | 'photo';
  itemKind: 'food' | 'tool';
  name: string;
  language: string;
  createdAt: string;
};

const MAX_LISTED = 20;

function plural(count: number, one: string, many: string): string {
  return count === 1 ? one : many;
}

function line(request: PendingRequest): string {
  const kind = request.itemKind === 'food' ? 'Aliment' : 'Ustensile';
  const suffix = request.kind === 'photo' ? ' — photo à examiner' : '';
  return `- [${kind}] ${request.name} (${request.language.toUpperCase()})${suffix}`;
}

function rhythmLabel(settings: NotificationSettings, reason: 'immediate' | 'grouped' | 'daily'): string {
  if (reason === 'immediate') return 'à chaque nouvelle demande';
  if (reason === 'grouped') return `regroupées au plus toutes les ${settings.intervalMinutes} minutes`;
  return `un récapitulatif quotidien à ${settings.dailyTime} (${settings.timeZone})`;
}

export type ComposedMail = { subject: string; text: string };

export function composeMail(input: {
  newRequests: readonly PendingRequest[];
  totals: { names: number; photos: number };
  reason: 'immediate' | 'grouped' | 'daily';
  settings: NotificationSettings;
  cmsOrigin: string | null;
}): ComposedMail {
  const { newRequests, totals, reason, settings, cmsOrigin } = input;
  const total = totals.names + totals.photos;
  const count = newRequests.length;
  const subject = count >= 1
    ? `Mealie CMS : ${count} ${plural(count, 'nouvelle demande', 'nouvelles demandes')}`
    : `Mealie CMS : ${total} ${plural(total, 'demande en attente', 'demandes en attente')}`;
  const lines = [
    `${total} en attente : ${totals.names} ${plural(totals.names, 'nom', 'noms')}, ${totals.photos} ${plural(totals.photos, 'photo', 'photos')} à examiner`,
  ];
  if (count >= 1) {
    lines.push('', count === 1 ? 'Nouvelle demande :' : 'Nouvelles demandes :', ...newRequests.slice(0, MAX_LISTED).map(line));
    if (count > MAX_LISTED) lines.push(`… et ${count - MAX_LISTED} autres`);
  }
  if (cmsOrigin !== null) lines.push('', `Ouvrir le CMS : ${cmsOrigin}`);
  lines.push('', `Vous recevez ce message : ${rhythmLabel(settings, reason)}. Modifiable dans Réglages → Notifications par e-mail.`);
  return { subject, text: `${lines.join('\n')}\n` };
}
