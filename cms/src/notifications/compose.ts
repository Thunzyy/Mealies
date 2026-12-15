export type PendingRequest = {
  contributionId: number;
  kind: 'name' | 'photo';
  itemKind: 'food' | 'tool';
  name: string;
  language: string;
  createdAt: string;
};

const MAX_LISTED = 20;

function quantity(count: number, one: string, many: string): string {
  return `${count} ${count <= 1 ? one : many}`;
}

function escapeHtml(text: string): string {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;').replaceAll("'", '&#39;');
}

function inboxUrl(origin: string | null): string | null {
  if (!origin || !URL.canParse(origin)) return null;
  const url = new URL(origin);
  if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password ||
      url.pathname !== '/' || url.search || url.hash) return null;
  return `${url.origin}/?tab=contributions`;
}

function formatRequest(request: PendingRequest) {
  const kind = request.itemKind === 'food' ? 'Aliment' : 'Ustensile';
  const language = request.language.toUpperCase();
  const photo = request.kind === 'photo';
  return {
    text: `- [${kind}] ${request.name} (${language})${photo ? ' — photo à examiner' : ''}`,
    html: `<tr>
      <td style="padding:13px 10px 13px 0;border-top:1px solid #ede5db;font-size:16px;line-height:22px;overflow-wrap:anywhere;word-break:break-word">
        <strong dir="auto">${escapeHtml(request.name)}</strong>${photo ? '<br><span style="font-size:13px;color:#984127">Photo à examiner</span>' : ''}
      </td>
      <td align="right" width="118" style="border-top:1px solid #ede5db;color:#6b5c53;font-size:13px;line-height:20px">
        ${kind} &nbsp;·&nbsp; ${escapeHtml(language)}
      </td>
    </tr>`,
  };
}

// Inline styles and presentation tables also work when the mail client strips the document head.
function renderHtml(title: string, summary: string, content: string, url: string | null): string {
  return `<!doctype html>
<html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;background:#f6f1ea">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f6f1ea">
  <tr><td align="center" style="padding:24px 12px">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#fffefa;border-radius:18px;color:#33251f;font-family:Arial,sans-serif">
      <tr><td style="padding:28px 6% 24px">
        <div style="font: bold 23px Georgia,serif;color:#a43f24">Mealie <span style="font:bold 12px Arial,sans-serif;letter-spacing:1px">CMS</span></div>
        <h1 style="margin:24px 0 6px;font:bold 29px/1.16 Georgia,serif;letter-spacing:-0.5px;text-wrap:balance">${title}</h1>
        <p style="margin:0;color:#6b5c53;font-size:15px;line-height:22px">${summary}</p>
        ${content}
        ${url ? `<table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="margin-top:24px">
          <tr><td align="center" bgcolor="#a43f24" style="border-radius:12px">
            <a href="${escapeHtml(url)}" style="display:block;padding:15px;color:#ffffff;text-decoration:none;font:bold 16px/20px Arial,sans-serif">Ouvrir le CMS</a>
          </td></tr>
        </table>` : ''}
      </td></tr>
    </table>
  </td></tr>
</table>
</body></html>`;
}

export type ComposedMail = { subject: string; text: string; html: string };

export function composeMail(input: {
  newRequests: readonly PendingRequest[];
  totals: { names: number; photos: number };
  cmsOrigin: string | null;
}): ComposedMail {
  const { newRequests, totals, cmsOrigin } = input;
  const url = inboxUrl(cmsOrigin);
  const total = totals.names + totals.photos;
  const title = quantity(total, 'demande en attente', 'demandes en attente');
  const names = quantity(totals.names, 'nom', 'noms');
  const photos = quantity(totals.photos, 'photo', 'photos');
  const count = newRequests.length;
  const heading = quantity(count, 'nouvelle demande', 'nouvelles demandes');
  const lines = [`${total} en attente : ${names}, ${photos} à examiner`];
  let content = '';
  if (count > 0) {
    const rows = newRequests.slice(0, MAX_LISTED).map(formatRequest);
    const remaining = count - rows.length;
    const more = remaining > 0 ? `… et ${quantity(remaining, 'autre', 'autres')}` : '';
    lines.push('', count === 1 ? 'Nouvelle demande :' : 'Nouvelles demandes :', ...rows.map(row => row.text));
    if (more) lines.push(more);
    content = `<h2 style="margin:30px 0 12px;color:#a43f24;font-size:15px;line-height:20px">${heading}</h2>
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="table-layout:fixed;color:#33251f;font-family:Arial,sans-serif">
        ${rows.map(row => row.html).join('')}
      </table>
      ${more ? `<p style="margin:6px 0 0;color:#6b5c53;font-size:14px">${more}</p>` : ''}`;
  }
  if (url) lines.push('', `Ouvrir le CMS : ${url}`);
  return {
    subject: `Mealie CMS : ${count ? heading : title}`,
    text: `${lines.join('\n')}\n`,
    html: renderHtml(title, `${names} &nbsp;·&nbsp; ${photos}`, content, url),
  };
}
