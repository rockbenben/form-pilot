import React, { useState } from 'react';
import Dialog, { DialogActions } from '@/components/popup/Dialog';
import { useI18n } from '@/lib/i18n';
import { saveVersionMeta, type MappingVersion } from '@/lib/storage/mapping-store';
import { BookmarkIcon, StarIcon } from '@/lib/ui/icons';

export function parseTags(tags: string) {
  const seen = new Set<string>();
  return tags.split(/[,，、،]/).map(tag => tag.trim()).filter(tag => {
    const key = tag.toLowerCase();
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export function VersionMarks({ version }: { version: MappingVersion }) {
  const { t } = useI18n();
  return (
    <>
      {version.favorite && <span title={t('history.favorite')} className="text-warning"><StarIcon size={14} /></span>}
      {version.pinned && <span title={t('history.pin')} className="text-link"><BookmarkIcon size={14} /></span>}
    </>
  );
}

export default function VersionNotes({ profileId, version, onClose, onSaved }: {
  profileId: string | null;
  version: MappingVersion;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const { t } = useI18n();
  const [note, setNote] = useState(version.note ?? '');
  const [tags, setTags] = useState(version.tags?.join(', ') ?? '');
  const [favorite, setFavorite] = useState(!!version.favorite);
  const [pinned, setPinned] = useState(!!version.pinned);
  const [status, setStatus] = useState<'idle' | 'saving' | 'stale' | 'error'>('idle');
  const busy = status === 'saving';
  const labels = parseTags(tags);
  const invalid = labels.length > 10 || labels.some(tag => tag.length > 24);
  const close = () => { if (!busy) onClose(); };
  async function save() {
    if (busy || invalid || status === 'stale') return;
    setStatus('saving');
    try {
      const ok = await saveVersionMeta(profileId, version, { note: note.trim(), tags: labels, favorite, pinned });
      if (ok) await onSaved();
      else setStatus('stale');
    } catch {
      setStatus('error');
    }
  }

  return (
    <Dialog width="w-[30rem]" title={t('history.annotate') + ' · V' + version.version}
      dismissOnBackdrop={false} onClose={close} dismissLabel={t('import.close')}
      footer={<DialogActions confirmLabel={t('history.save')} cancelLabel={t('dialog.cancel')}
        onCancel={close} onConfirm={save} confirmIsDanger={false} disabled={busy || invalid || status === 'stale'} />}>
      <fieldset disabled={busy} className="min-w-0 overflow-y-auto px-5 py-4 space-y-4 text-[13px]">
        <label className="block font-medium">
          {t('history.note')}
          <span className="float-end text-ink2 text-xs tabular-nums">{note.length} / 1000</span>
          <textarea className="fp-input block mt-2 resize-y" rows={4} maxLength={1000}
            aria-label={t('history.note')} value={note} onChange={e => setNote(e.target.value)} />
        </label>
        <div className="space-y-1.5">
          <label className="block font-medium">
            {t('history.tags')}
            <input type="text" className="fp-input block mt-2" value={tags} aria-invalid={invalid}
              onChange={e => setTags(e.target.value)} />
          </label>
          <p className={invalid ? 'text-xs text-danger' : 'text-xs text-ink2'}>
            {t(invalid ? 'history.tagError' : 'history.tagHint')}
          </p>
        </div>
        <div className="flex flex-wrap gap-3">
          <label className="flex items-center gap-1.5 cursor-pointer">
            <input className="size-4 accent-primary" type="checkbox" checked={favorite} onChange={e => setFavorite(e.target.checked)} />
            <StarIcon filled={favorite} className={favorite ? 'text-warning' : 'text-ink2'} />{t('history.favorite')}
          </label>
          <label className="flex items-center gap-1.5 cursor-pointer">
            <input className="size-4 accent-primary" type="checkbox" checked={pinned} onChange={e => setPinned(e.target.checked)} />
            <BookmarkIcon className={pinned ? 'text-link' : 'text-ink2'} />{t('history.pin')}
          </label>
        </div>
        <div className="bg-sunken rounded-lg p-3 text-xs text-ink2 leading-relaxed space-y-1">
          <p>{t('history.hint')}</p>
          <p>{t('history.transfer')}</p>
          {version.pinned && !pinned && <p className="text-warning">{t('history.unpinHint')}</p>}
        </div>
        {(status === 'error' || status === 'stale') && (
          <p role="alert" className="text-danger">{t(status === 'stale' ? 'history.metaStale' : 'status.saveFailed')}</p>
        )}
      </fieldset>
    </Dialog>
  );
}
