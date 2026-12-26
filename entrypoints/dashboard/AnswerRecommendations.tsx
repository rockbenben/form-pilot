import React, { useState } from 'react';
import { arrow, useI18n } from '@/lib/i18n';
import { correctedPeers, recommendedField, type Recommendation } from '@/lib/engine/answer-recommendations';
import { ruleTargets, sameTarget, type AnswerLink, type MatchingRule } from '@/lib/storage/mapping-store';

interface Props {
  rows: Recommendation[];
  rules: MatchingRule[];
  busy: boolean;
  onApply: (snapshot: MatchingRule[], links: AnswerLink[]) => void;
}

interface Draft {
  checked: boolean;
  candidate: string;
  field: string;
  custom: string;
  site: string;
}

function initial(row: Recommendation): Draft {
  return {
    checked: false, candidate: row.candidates.length === 1 ? row.candidates[0].id : '',
    field: row.uncertain ? '' : row.recommended, custom: '', site: '',
  };
}

function sourceOrigin(text: string) {
  try {
    const url = new URL(text.includes('://') ? text : 'https://' + text);
    if (!url.username && !url.password && /^https?:$/.test(url.protocol)) return url.origin;
  } catch { /* Show a validation message beside the row. */ }
  return '';
}

function resolve(row: Recommendation, draft: Draft): AnswerLink | undefined {
  const candidate = row.candidates.find(c => c.id === draft.candidate);
  const option = row.options.find(o => o.field === draft.field);
  const label = draft.field === 'custom' ? draft.custom.trim() : option?.label;
  if (!candidate || !label || label === candidate.value.trim()) return;
  const site = candidate.site || sourceOrigin(draft.site.trim());
  const field = option?.field || recommendedField(label, row.kind);
  if (!site || !field) return;
  return {
    signature: row.signature, candidateId: candidate.id, value: candidate.value,
    site, field, label, peers: row.peers.filter(peer => peer !== field).sort(),
  };
}

const action = 'fp-focus rounded-lg text-xs font-semibold px-3 py-2 disabled:opacity-45';
const primary = action + ' bg-primary text-on-primary hover:bg-primary-hover';
const secondary = action + ' border border-line hover:bg-fill';
const input = 'fp-input text-sm min-w-0';

export default function AnswerRecommendations({ rows, rules, busy, onApply }: Props) {
  const { t, locale } = useI18n();
  const [changes, setChanges] = useState<Map<string, Draft>>(new Map());
  const [preview, setPreview] = useState<{ rules: MatchingRule[]; links: AnswerLink[]; names: Map<string, string> }>();
  const existing = rules.flatMap(ruleTargets);
  const draftItems = rows.map(row => {
    const draft = changes.get(row.signature) ?? initial(row);
    const link = resolve(row, draft);
    return { row, draft, link };
  });
  const contexts = correctedPeers(rows, draftItems.flatMap(({ draft, link }) => draft.checked && link ? [link] : []));
  const items = draftItems.map(({ row, draft, link }) => {
    if (link) link.peers = contexts.get(row.signature) ?? link.peers;
    const taken = link && existing.some(target => sameTarget(target, link));
    return { row, draft, link, taken };
  });
  const chosen = items.filter(item => item.draft.checked);
  const chosenFields = new Set<string>();
  const conflicts = new Set<string>();
  for (const { link } of chosen) {
    if (!link) continue;
    if (chosenFields.has(link.field)) conflicts.add(link.field);
    chosenFields.add(link.field);
  }
  const ready = chosen.length > 0 && chosen.every(({ link, taken }) => link && !taken && !conflicts.has(link.field));
  const recommendedCounts = new Map<string, number>();
  for (const row of rows) recommendedCounts.set(row.recommended, (recommendedCounts.get(row.recommended) ?? 0) + 1);
  const safe = items.filter(({ row, link, taken }) => link && !taken && !row.uncertain &&
    link.field === row.recommended && recommendedCounts.get(link.field) === 1 &&
    !existing.some(target => target.field === link.field));

  function change(row: Recommendation, update: Partial<Draft>) {
    setChanges(previous => new Map(previous).set(row.signature, {
      ...(previous.get(row.signature) ?? initial(row)), checked: true, ...update,
    }));
  }

  if (preview) return <>
    <h3 className="font-semibold">{t('recommend.preview', { n: preview.links.length })}</h3>
    <div className="divide-y divide-line rounded-xl border border-line">
      {preview.links.map(link => <div key={link.signature} className="p-3 break-words">
        <bdi className="text-xs text-ink2">{link.site}</bdi>
        <div className="flex flex-wrap items-baseline gap-2 mt-1">
          {preview.names.get(link.signature) && preview.names.get(link.signature) !== link.label &&
            <span className="text-ink2"><bdi>{preview.names.get(link.signature)}</bdi> {arrow(locale)}</span>}
          <span className="font-semibold">{link.label}</span>
          <bdi className="whitespace-pre-wrap break-all">{link.value}</bdi>
        </div>
      </div>)}
    </div>
    <p className="text-xs text-ink2">{t('toolbar.crossHint')} {t('recommend.review')}</p>
    <div className="flex flex-wrap justify-end gap-2">
      <button className={secondary} disabled={busy} onClick={() => setPreview(undefined)}>{t('recommend.back')}</button>
      <button className={primary} disabled={busy} onClick={() => onApply(preview.rules, preview.links)}>
        {t('recommend.confirm', { n: preview.links.length })}</button>
    </div>
  </>;

  if (!rows.length) return <p className="text-center py-8 text-ink2">{t('recommend.empty')}</p>;
  return <>
    <p className="text-xs leading-relaxed text-ink2">{t('recommend.hint')} {t('recommend.review')}</p>
    <div className="sticky top-0 z-10 flex items-center flex-wrap gap-2 bg-canvas py-2">
      <button className={secondary} disabled={!safe.length} onClick={() => {
        const next = new Map(changes);
        for (const item of safe) next.set(item.row.signature, { ...item.draft, checked: true });
        setChanges(next);
      }}>{t('recommend.safe')}</button>
      <span className="me-auto text-xs text-ink2">{t('policy.count', { n: chosen.length })}</span>
      <button className={primary} disabled={!ready} onClick={() => setPreview({
        rules, names: new Map(chosen.map(({ row }) => [row.signature, row.label])), links: chosen.flatMap(item => item.link ? [item.link] : []),
      })}>{t('recommend.preview', { n: chosen.length })}</button>
    </div>
    <div className="space-y-3">
      {items.map(({ row, draft, link, taken }) => {
        const candidate = row.candidates.find(c => c.id === draft.candidate);
        const caption = row.label || t('toolbar.field.unknown');
        const competing = !draft.field && row.recommended &&
          (recommendedCounts.get(row.recommended) ?? 0) > 1;
        const issue = !candidate ? 'pick' : taken ? 'taken'
          : competing || (link && conflicts.has(link.field)) ? 'conflict'
          : !draft.field ? 'uncertain' : !link ? 'invalid' : '';
        return <div key={row.signature} className={'border rounded-xl p-3 space-y-2 ' +
          (draft.checked ? 'border-primary bg-tint' : 'border-line')}>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="min-w-0 space-y-2">
              <label className="flex gap-2 items-center font-semibold cursor-pointer">
                <input type="checkbox" checked={draft.checked} onChange={e => change(row, { checked: e.target.checked })} />
                <bdi className="truncate">{caption}</bdi>
              </label>
              {row.candidates.length > 1 ?
                <select className={input} aria-label={t('policy.value') + ' · ' + caption} value={draft.candidate}
                  onChange={e => change(row, { candidate: e.target.value, site: '' })}>
                  <option value="">{t('recommend.choose')}</option>
                  {row.candidates.map(c => <option key={c.id} value={c.id}>{c.value} · {c.site}</option>)}
                </select> : <bdi className="block max-h-20 overflow-auto break-all whitespace-pre-wrap">{candidate?.value}</bdi>}
              {candidate && (candidate.site ? <bdi className="text-xs block truncate text-ink2">{candidate.site}</bdi> :
                <input className={input} value={draft.site} aria-label={t('policy.website') + ' · ' + caption}
                  placeholder={t('policy.website')} onChange={e => change(row, { site: e.target.value })} />)}
            </div>
            <div className="min-w-0 space-y-2">
              <label className="text-xs text-ink2 block">{t('recommend.field')}
                <select className={input + ' mt-1.5'} aria-label={t('recommend.field') + ' · ' + caption}
                  value={draft.field} onChange={e => change(row, { field: e.target.value })}>
                  <option value="">{t('recommend.choose')}</option>
                  {row.options.map(o => <option key={o.field} value={o.field}>
                    {o.field === row.recommended ? t('recommend.title') + ' · ' : ''}{o.label}
                  </option>)}
                  <option value="custom">{t('recommend.custom')}</option>
                </select>
              </label>
              {draft.field === 'custom' && <input className={input} maxLength={120} value={draft.custom}
                aria-label={t('recommend.custom') + ' · ' + caption} placeholder={t('recommend.custom')}
                onChange={e => change(row, { custom: e.target.value })} />}
            </div>
          </div>
          {issue && <p className="text-xs text-warning" role="status">{t('recommend.' + issue)}</p>}
        </div>;
      })}
    </div>
  </>;
}
