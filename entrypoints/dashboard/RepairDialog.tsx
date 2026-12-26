import React, { useState } from 'react';
import Dialog, { DialogActions } from '@/components/popup/Dialog';
import { planRepairs, repairedMappings, type RepairChange, type RepairMode } from '@/lib/engine/mapping-repairs';
import type { MappingSource } from '@/lib/engine/mapping-sources';
import { useI18n } from '@/lib/i18n';
import { ruleTargets, type MatchingRule } from '@/lib/storage/mapping-store';

export interface RepairRequest {
  mode: RepairMode;
  indices: number[];
  rules: MatchingRule[];
  catalog: ReadonlyMap<string, MappingSource>;
  sources: MappingSource[];
}

function ready(change: RepairChange) {
  return change.kind === 'merge' || change.strategy === 'disable' || !!change.sourceId;
}

export default function RepairDialog({ request, onClose, onApply }: {
  request: RepairRequest;
  onClose: () => void;
  onApply: (next: MatchingRule[], count: number) => Promise<boolean>;
}) {
  const { t } = useI18n();
  const { rules, indices, catalog, sources, mode } = request;
  const [changes, setChanges] = useState(() => planRepairs(mode, rules, indices, sources, catalog));
  const [status, setStatus] = useState<'review' | 'saving' | 'failed' | 'stale'>('review');
  const selected = changes.filter(c => c.checked && ready(c)).length;
  const eligible = changes.filter(ready).length;
  const busy = status === 'saving';
  const close = () => { if (!busy) onClose(); };
  function update(change: RepairChange) {
    setChanges(items => items.map(c => c.index === change.index ? change : c));
  }

  async function apply() {
    if (!selected || busy || status === 'stale') return;
    setStatus('saving');
    try {
      if (!await onApply(repairedMappings(rules, changes), selected)) setStatus('stale');
    } catch {
      setStatus('failed');
    }
  }

  const describe = (index: number) => {
    const rule = rules[index];
    const source = catalog.get(rule.sourceId);
    return (
      <div key={index} className="text-xs leading-relaxed">
        {ruleTargets(rule).map((target, i) => (
          <div key={i}>
            <bdi className="font-medium">{target.label ?? t('rules.legacy') + ' · ' + target.field.split(':')[1]}</bdi>
            <span className="text-ink2"> · <bdi dir="ltr">{target.site}</bdi> · {t('rules.' + target.scope)}</span>
          </div>
        ))}
        <div className={source ? 'text-ink2' : 'text-warning'}>
          <bdi>{source ? source.group + ' / ' + source.label : rule.sourceId}</bdi>
          {rule.enabled === false && ' · ' + t('rules.disabled')}
        </div>
      </div>
    );
  };

  function optionLabel(index: number) {
    const rule = rules[index];
    return [rule.label ?? rule.field, catalog.get(rule.sourceId)?.label ?? rule.sourceId, new URL(rule.site).host].join(' · ');
  }

  return (
    <Dialog title={t('rules.review') + ' · ' + t('rules.' + mode)} width="w-[43rem]"
      onClose={close} dismissLabel={t('import.close')} dismissOnBackdrop={false}
      footer={<>
        {(status === 'failed' || status === 'stale') && (
          <span role="alert" className="text-danger text-xs me-auto self-center">
            {t(status === 'stale' ? 'rules.stale' : 'status.saveFailed')}
          </span>
        )}
        <DialogActions cancelLabel={t('dialog.cancel')} confirmIsDanger={false} onCancel={close}
          confirmLabel={t('rules.apply', { n: selected })} onConfirm={apply}
          disabled={busy || !selected || status === 'stale'} />
      </>}>
      <div className="px-5 pt-4 pb-3 space-y-3 text-xs shrink-0">
        <p className="text-ink2 leading-relaxed">
          {mode === 'merge' && t('rules.mergeHint') + ' '}{t('rules.reviewHint')}
        </p>
        <label className="flex items-center gap-2 font-medium">
          <input type="checkbox" className="size-4 accent-primary" checked={selected === changes.length}
            disabled={!eligible || busy} ref={el => { if (el) el.indeterminate = selected > 0 && selected < changes.length; }}
            onChange={() => setChanges(changes.map(c => ({ ...c, checked: ready(c) && selected < eligible })))} />
          {t('rules.selectAll')}
          <span className="ms-auto text-ink2" role="status">{t('rules.selected', { n: selected })} / {changes.length}</span>
        </label>
      </div>
      <ul className="overflow-y-auto px-5 pb-4 space-y-3 [overflow-wrap:anywhere]">
        {changes.map(change => {
          const { index, checked } = change;
          const rule = rules[index];
          const merging = change.kind === 'merge';
          const source = catalog.get(rule.sourceId);
          const name = merging ? t('rules.mergeCount', { n: change.members.length })
            : t(change.missing ? 'rules.invalid' : 'rules.conflict');
          return (
            <li key={index} className={'rounded-xl border p-3.5 space-y-3 ' + (checked ? 'border-primary/40 bg-tint/30' : 'border-line')}>
              <label className="flex items-center gap-2 text-sm font-semibold">
                <input type="checkbox" className="size-4 accent-primary" checked={checked} disabled={busy || !ready(change)}
                  onChange={e => update({ ...change, checked: e.target.checked })} />
                {name}
                <bdi className="text-xs font-normal text-ink2">{rule.label ?? rule.field}</bdi>
              </label>
              <div className="grid sm:grid-cols-2 gap-3">
                <div className="space-y-2">
                  <h3 className="text-xs text-ink2 font-medium">{t('rules.before')}</h3>
                  {(merging ? change.members : [index]).map(describe)}
                </div>
                <div className="space-y-2 text-sm">
                  <h3 className="text-xs text-ink2 font-medium">{t('rules.after')}</h3>
                  {merging ? (
                    <p><bdi>{source ? source.group + ' / ' + source.label : rule.sourceId}</bdi></p>
                  ) : (
                    <>
                      {change.strategy === 'site' && <p className="font-medium">{t('rules.limitSite')}</p>}
                      {change.strategy === 'disable' && <p className="font-medium">{t('rules.disable')}</p>}
                      {change.missing && (
                        sources.length ? (
                          <select className="fp-input" aria-label={t('rules.chooseSource') + ' · ' + (rule.label ?? rule.field)}
                            disabled={busy} value={change.sourceId}
                            onChange={e => update({ ...change, sourceId: e.target.value, checked: !!e.target.value })}>
                            <option value="">{t('rules.chooseSource')}</option>
                            {sources.map(s => <option key={s.id} value={s.id}>{s.group} / {s.label}</option>)}
                          </select>
                        ) : <p className="text-xs text-ink2">{t('rules.noSource')}</p>
                      )}
                      {change.related.length > 0 && <>
                        {change.swappable ? (
                          <label className="block text-xs text-ink2">
                            {t('rules.kept')}
                            <select className="fp-input mt-1" value={change.related[0]} disabled={busy}
                              onChange={() => {
                                const next = change.related[0];
                                setChanges(items => items.map(item => item === change ? {
                                  ...change, checked: true, index: next, sourceId: rules[next].sourceId, related: [index],
                                } : item));
                              }}>
                              {[index, change.related[0]].sort((a, b) => a - b).map(i => (
                                <option key={i} value={i}>{optionLabel(i)}</option>
                              ))}
                            </select>
                          </label>
                        ) : <div className="text-xs text-ink2 font-medium">{t('rules.kept')}</div>}
                        {change.related.map(describe)}
                      </>}
                    </>
                  )}
                </div>
              </div>
            </li>
          );
        })}
      </ul>
    </Dialog>
  );
}
