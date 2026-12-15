import { useEffect, useState } from 'react';
import { CircleHelp } from 'lucide-react';
import { z } from 'zod';
import { Button } from './ui/button';
import { useLang, useT } from './i18n';

const statusSchema = z.object({ connected: z.boolean(), lastSeen: z.string().nullable() });
type Api = (path: string, options?: RequestInit) => Promise<Response>;

export function RelayHelp({ api }: { api: Api }) {
  const t = useT();
  const { lang } = useLang();
  const [expanded, setExpanded] = useState(false);
  const [status, setStatus] = useState<z.infer<typeof statusSchema> | null>(null);
  const [offline, setOffline] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    let pending = false;
    async function read() {
      if (pending || document.hidden) return;
      pending = true;
      try {
        const response = await api('/api/admin/relay', {
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(10000)]),
        });
        const current = statusSchema.parse(await response.json());
        if (!controller.signal.aborted) { setStatus(current); setOffline(false); }
      } catch {
        if (!controller.signal.aborted) setOffline(true);
      } finally { pending = false; }
    }
    void read();
    const timer = setInterval(read, expanded ? 10000 : 60000);
    document.addEventListener('visibilitychange', read);
    return () => {
      controller.abort();
      clearInterval(timer);
      document.removeEventListener('visibilitychange', read);
    };
  }, [expanded]);

  async function download() {
    setFailed(false);
    setDownloading(true);
    try {
      const [{ strToU8, unzipSync, zipSync }, response] = await Promise.all([
        import('fflate'), api('/relay-windows.zip', { signal: AbortSignal.timeout(30000) }),
      ]);
      const files = unzipSync(new Uint8Array(await response.arrayBuffer()));
      if (!files['Installer.cmd'] || !files['codex-relay.mjs']) throw new Error();
      // Only the site origin belongs in the download. The installer asks for credentials on the PC.
      files['cms-origin.txt'] = strToU8(window.location.origin);
      const blob = new Blob([new Uint8Array(zipSync(files))], { type: 'application/zip' });
      const link = document.createElement('a');
      link.href = URL.createObjectURL(blob);
      link.download = 'Mealie-Relais-PC.zip';
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 30000);
    } catch { setFailed(true); } finally { setDownloading(false); }
  }

  return <div className="relay-help">
    <div className="relay-heading">
      <button type="button" aria-expanded={expanded} aria-controls="relay-guide" onClick={() => setExpanded(!expanded)}>
        {t('relay.title')}<CircleHelp size={17} aria-hidden="true"/>
      </button>
      <span className="muted" aria-live="polite" data-connected={!offline && status?.connected}>
        {offline ? t('relay.unavailable') : !status ? t('dashboard.loading') :
          t(status.connected ? 'dashboard.relayOnline' : 'dashboard.relayOffline')}
      </span>
    </div>
    <div id="relay-guide" hidden={!expanded}>
      {status && !offline && <p className="muted">{status.lastSeen ? t('dashboard.relaySeen', {
        ago: new Date(status.lastSeen).toLocaleString(lang, { dateStyle: 'short', timeStyle: 'short' }),
      }) : t('dashboard.relayNever')}</p>}
      <p>{t('relay.restart')}</p>
      <ol>
        <li>{t('relay.requirements')}</li>
        <li>{t('relay.install', { origin: window.location.origin })}</li>
        <li>{t('relay.configure')}</li>
      </ol>
      <Button type="button" variant="outline" disabled={downloading} onClick={download}>
        {t(downloading ? 'relay.preparing' : 'relay.download')}
      </Button>
      {failed && <p className="error" role="alert">{t('relay.failed')}</p>}
    </div>
  </div>;
}
