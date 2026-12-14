import { useEffect, useState } from 'react';
import { z } from 'zod';
import { entrySchema } from '../../shared/catalogue-contract/contract';
import type { Contribution } from './ContributionsPanel';
import { matchesContribution } from './entryDraft';
import { Button } from './ui/button';
import { useT } from './i18n';

type Target = { id: string; revision: number };
interface Props {
  item: Contribution;
  api: (path: string, options?: RequestInit) => Promise<Response>;
  busy: boolean;
  onAccept: (item: Contribution, target: Target | null) => void;
  onReject: () => void;
  onClose: () => void;
}

const entryList = z.object({entries: z.array(z.object({revision: z.number(), entry: entrySchema}))});

export function ContributionPhotoReview({item, api, busy, onAccept, onReject, onClose}: Props) {
  const [rows, setRows] = useState<z.infer<typeof entryList>['entries']>();
  const [target, setTarget] = useState('');
  const [imageReady, setImageReady] = useState(false);
  const [imageFailed, setImageFailed] = useState(false);
  const [large, setLarge] = useState(false);
  const [entriesFailed, setEntriesFailed] = useState(false);
  const t = useT();
  useEffect(() => {
    const controller = new AbortController();
    void api('/api/admin/entries', {signal: controller.signal})
      .then(reply => reply.json()).then(json => {
        if (controller.signal.aborted) return;
        const tools = entryList.parse(json).entries.filter(row => row.entry.kind === item.kind && row.entry.status !== 'archived');
        const matching = tools.filter(row => matchesContribution(row.entry, item.name));
        setRows(tools);
        setTarget(!matching.length ? 'new:' : matching.length === 1 && matching[0].entry.status === 'draft' && !matching[0].entry.image ? matching[0].entry.id : '');
      }).catch(() => { if (!controller.signal.aborted) setEntriesFailed(true); });
    return () => controller.abort();
  }, [item.id]);

  const compatible = rows?.filter(row => row.entry.status === 'draft' && !row.entry.image) ?? [];
  const existing = rows?.some(row => matchesContribution(row.entry, item.name));
  const selected = compatible.find(row => row.entry.id === target);
  const labelFor = (row: typeof compatible[number]) => row.entry.translations[item.language]?.label || row.entry.translations.fr?.label || Object.values(row.entry.translations)[0]?.label || row.entry.id;
  const canCreate = Boolean(rows && !existing && target === 'new:');
  return <section className="photo-review" aria-label={t('photo.reviewLabel', { name: item.name })}>
    <div className={large ? 'review-image is-enlarged' : 'review-image'}>
      <img src={`/api/admin/contributions/${item.id}/photo`} alt={t('photo.alt', { name: item.name })}
        onLoad={() => {setImageReady(true);setImageFailed(false);}}
        onError={() => {setImageReady(false);setImageFailed(true);}}/>
    </div>
    <div className="review-fields">
      {imageFailed && <p role="alert" className="error">{t('photo.unavailable')}</p>}
      {entriesFailed && <p role="alert" className="error">{t('photo.entriesFailed')}</p>}
      <label>{t('photo.target')}<select disabled={!rows || busy} value={target} onChange={event => setTarget(event.target.value)}>
        <option value="" disabled>{t('photo.chooseEntry')}</option>
        {!existing && <option value="new:">{t('photo.createEntry', { name: item.name })}</option>}
        {compatible.map(row => <option key={row.entry.id} value={row.entry.id}>{labelFor(row)} · {row.entry.id}</option>)}
      </select></label>
      {existing && !selected && <p className="muted">{t('photo.existingHint')}</p>}
      <div className="actions">
        <Button disabled={busy || !imageReady || !(selected || canCreate)} onClick={() => onAccept(item, selected ? {id:selected.entry.id, revision:selected.revision} : null)}>{t('photo.accept')}</Button>
        <Button variant="outline" aria-expanded={large} disabled={!imageReady} onClick={()=>setLarge(!large)}>{large?t('photo.shrink'):t('photo.enlarge')}</Button>
        <Button variant="outline" disabled={busy} onClick={onReject}>{t('photo.reject')}</Button>
        <Button variant="ghost" disabled={busy} onClick={onClose}>{t('photo.closePreview')}</Button>
      </div>
    </div>
  </section>;
}
