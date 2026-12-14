export type NoteVideo = { provider: 'YouTube' | 'Vimeo'; embedUrl: string; url: string };
export type NotePart = { kind: 'text'; text: string } | { kind: 'link'; text: string; url: string } | { kind: 'video'; video: NoteVideo };

export function safeNoteUrl(raw: string): URL | null {
  try {
    const url = new URL(raw.replace(/&amp;/g, '&'));
    return ['https:', 'http:'].includes(url.protocol) && !url.username && !url.password ? url : null;
  } catch { return null; }
}

function startSeconds(value: string | null): number {
  if (!value) return 0;
  if (/^\d+$/.test(value)) return Math.min(Number(value), 86400);
  const match = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/.exec(value);
  return match ? Math.min(Number(match[1] || 0) * 3600 + Number(match[2] || 0) * 60 + Number(match[3] || 0), 86400) : 0;
}

/** Build provider URLs from validated identifiers, never from arbitrary iframe HTML. */
export function noteVideo(raw: string): NoteVideo | null {
  const url = safeNoteUrl(raw);
  if (!url || url.port) return null;
  const host = url.hostname.toLowerCase();
  let id: string | undefined | null;
  if (host === 'youtu.be') id = url.pathname.slice(1);
  else if (['youtube.com', 'www.youtube.com', 'm.youtube.com', 'youtube-nocookie.com', 'www.youtube-nocookie.com'].includes(host)) {
    id = url.pathname === '/watch' ? url.searchParams.get('v') : /^\/(?:embed|shorts|live)\/([^/]+)\/?$/.exec(url.pathname)?.[1];
  }
  if (id && /^[\w-]{11}$/.test(id)) {
    const start = startSeconds(url.searchParams.get('start') || url.searchParams.get('t'));
    return { provider: 'YouTube', embedUrl: `https://www.youtube.com/embed/${id}?playsinline=1${start ? `&start=${start}` : ''}`, url: `https://www.youtube.com/watch?v=${id}${start ? `&t=${start}` : ''}` };
  }
  if (['vimeo.com', 'www.vimeo.com', 'player.vimeo.com'].includes(host)) {
    const match = /^\/(?:video\/)?(\d{1,12})(?:\/([a-f\d]{10}))?\/?$/.exec(url.pathname);
    if (match) {
      const hash = match[2] || url.searchParams.get('h');
      if (hash && !/^[a-f\d]{10}$/.test(hash)) return null;
      return { provider: 'Vimeo', embedUrl: `https://player.vimeo.com/video/${match[1]}${hash ? `?h=${hash}` : ''}`, url: `https://vimeo.com/${match[1]}${hash ? `/${hash}` : ''}` };
    }
  }
  return null;
}

export function parseNoteVideos(text: string): NotePart[] {
  const parts: NotePart[] = [];
  const pattern = /<iframe\b[^>]*>[\s\S]*?<\/iframe\s*>|\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)|https?:\/\/[^\s<>"']+/gi;
  let end = 0;
  for (const match of text.matchAll(pattern)) {
    if (match.index > end) parts.push({ kind: 'text', text: text.slice(end, match.index) });
    const iframe = /^<iframe\b/i.test(match[0]);
    const raw = iframe ? /\bsrc\s*=\s*["']([^"']+)["']/i.exec(match[0])?.[1] : match[2] || match[0].replace(/[.,;:!?)+\]]+$/, '');
    const video = raw ? noteVideo(raw) : null;
    const url = raw ? safeNoteUrl(raw) : null;
    if (video) parts.push({ kind: 'video', video });
    else if (url && !iframe) parts.push({ kind: 'link', text: match[1] || raw!, url: url.href });
    else parts.push({ kind: 'text', text: match[0] });
    if (!iframe && !match[2] && raw && raw.length < match[0].length) parts.push({ kind: 'text', text: match[0].slice(raw.length) });
    end = match.index + match[0].length;
  }
  if (end < text.length) parts.push({ kind: 'text', text: text.slice(end) });
  return parts;
}
