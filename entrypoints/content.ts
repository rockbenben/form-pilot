import { locateField, summarizeFill } from '@/lib/ui/fill-review';
import { findAdapter } from '@/lib/engine/adapters/registry';
import { applyCorrections, labelLegacyMatches, mapFields, type MappedPage } from '@/lib/engine/field-mappings';
import { mappingSources } from '@/lib/engine/mapping-sources';
import { fillMode, loadPolicies, policyKey } from '@/lib/storage/fill-policy';
import { readElementValue } from '@/lib/capture/element-value';
import { chooseAnswers, reviewManualRows } from '@/components/toolbar/manual-review';
import { fillSuggestions, explainPreview, previewEvidence, suggestAnswers, type Suggestion } from '@/lib/engine/manual-forms';
import { FillFeedback } from '@/lib/engine/fill-feedback';
import { rememberPreview, rememberChoices } from '@/lib/engine/confirmed-matches';
import { loadAutoMatches, saveManualMatches, sameTarget, loadAutoSources, updateMappings } from '@/lib/storage/mapping-store';
import { prepareFill } from '@/lib/engine/orchestrator';
import { applyFillPlan, previewRows, validateEdits, type FillEdit, type PreviewRow } from '@/lib/engine/fill-plan';
import type { FillResult, FillStatus } from '@/lib/engine/adapters/types';
import { STATUS_HEX } from '@/lib/ui/field-status';
import type { Resume, Settings } from '@/lib/storage/types';
import { createEmptyResume } from '@/lib/storage/types';
import type { DraftSnapshot, PageMemoryEntry } from '@/lib/capture/types';
import {
  bumpFormHitsBatch,
  bumpProfileHitsBatch,
  deleteCandidate,
  deleteProfileCandidate,
  loadFillContext,
  normalizeDomain,
  saveFormEntries,
  setDomainPref,
  setFormPin,
  setProfileDomainPref,
  setProfilePin,
  writeBackToResume,
  type ProfileCandidatePath,
} from '@/lib/storage/candidate-store';
import { getSettings, normalizeSettings, setSiteOverride, updateSettings } from '@/lib/storage/settings-store';
import { getActiveResumeId, resolveActiveResume } from '@/lib/storage/resume-store';
import { countFields } from '@/lib/storage/resume-utils';
import { deleteDraft, getDraft, saveDraft } from '@/lib/storage/draft-store';
import { getPageMemory, savePageMemory } from '@/lib/storage/page-memory-store';
import { mountToolbar, type MountedToolbar, type RememberResult } from '@/components/toolbar/mount';
import { serializeFields } from '@/lib/capture/serializer';
import { countRestorableDraftFields, restoreFieldsAsync } from '@/lib/capture/restorer';
import { scanFields } from '@/lib/engine/scanner';
import { collectWriteBack } from '@/lib/capture/writeback';
import { normalizeUrlForDraft, normalizeUrlForMemory } from '@/lib/capture/url-key';
import { resolveSiteOverride, safeHostname } from '@/lib/capture/domain-match';
import { probeResumeFields } from '@/lib/engine/probe';
import { resolveVisibility, visibilityReason, type VisibilityReason } from '@/lib/engine/visibility';
import { loadT, makeT, resolveLocale, type TranslateFn } from '@/lib/i18n/core';
import { restoredMessage } from '@/lib/ui/message-outcome';
import { computeSignatureFor } from '@/lib/capture/signature';
import { wireCandidatePicker } from '@/lib/capture/picker-wiring';
import type { MountedCandidatePicker } from '@/components/capture/mount-candidate-picker';

const FORM_SELECTOR =
  'input, select, textarea, [contenteditable]:not([contenteditable="false"])';

export default defineContentScript({
  matches: ['http://*/*', 'https://*/*'],

  async main(ctx) {
    // Yield briefly for SPA hydration without the legacy 1,000 ms hardcoded sleep.
    await new Promise<void>((resolve) => {
      if (typeof requestIdleCallback === 'function') {
        requestIdleCallback(() => resolve(), { timeout: 50 });
      } else {
        setTimeout(resolve, 0);
      }
    });

    const countFormElements = () => document.querySelectorAll(FORM_SELECTOR).length;

    let settings: Settings | null = null;
    try {
      settings = await getSettings();
    } catch { /* use defaults */ }

    const stored = await chrome.storage.local.get('formpilot:locale');
    const locale = resolveLocale(stored['formpilot:locale']);
    let t: TranslateFn = makeT(locale);
    let localeLoaded = false;
    async function ensureLocale(): Promise<TranslateFn> {
      if (!localeLoaded) {
        t = await loadT(locale);
        localeLoaded = true;
      }
      return t;
    }

    const DEFAULT_POSITION = { x: 16, y: 80 };
    const initialPosition = settings?.toolbarPosition ?? DEFAULT_POSITION;
    let skipSensitive = settings?.skipSensitive ?? true;
    let autoDraft = settings?.autoDraft ?? true;

    let hasActive = false;
    let currentDraft: DraftSnapshot | null = null;
    let pageDirty = false;
    let hidden = false;
    let promptOnly = false;
    let editCount = 0;
    const feedback = new FillFeedback();
    const { edits } = feedback;
    const blocked = new WeakSet<Element>();
    let pendingChoices: Element[] = [];
    let editTimer: ReturnType<typeof setTimeout> | undefined;
    let manualDialog: AbortController | undefined;
    const canPrompt = () => !hidden && currentOverride !== 'never' &&
      (currentOverride === 'always' || triggerMode === 'auto');

    function resetManual(clearChoices = true) {
      if (clearChoices) showChoices([]);
      manualDialog?.abort();
      clearTimeout(editTimer);
      clearTimeout(autoDraftTimer);
      feedback.reset(clearChoices);
      pageDirty = false;
      editCount = 0;
      toolbar?.setDirty(false);
    }
    let programmaticFill = false;
    let popupResult: FillResult | null = null;
    let autoDraftTimer: ReturnType<typeof setTimeout> | undefined;

    async function fetchActiveResume(): Promise<Resume | null> {
      try {
        const res = await resolveActiveResume();
        hasActive = !!res;
        return res;
      } catch { /* ignore */ }
      return null;
    }

    type Review = { token: string; url: string; page: MappedPage; rows: PreviewRow[] };
    let review: Review | undefined;
    let reviewTimer: ReturnType<typeof setTimeout> | undefined;
    let requestedUntil = 0;

    function discardReview() {
      clearTimeout(reviewTimer);
      review = undefined;
    }

    async function planPage(preview: boolean) {
      const url = window.location.href;
      const currentDomain = normalizeDomain(window.location.hostname);
      const context = await loadFillContext(normalizeUrlForMemory(url), currentDomain);
      const { resume, memory, formEntries, domainPrefs, profileDomainPrefs } = context;
      const profileId = resume?.meta.id ?? null;
      const adapter = findAdapter(url);
      const [{ rules, grants, contexts }, policies] = await Promise.all([
        loadAutoMatches(profileId, location.origin, formEntries), loadPolicies(profileId),
      ]);
      // Once an answer is bound, the generic label fallback must not bypass
      // the selected field, a disabled rule or revoked cross-site sharing.
      const linked = new Set(rules.flatMap(rule => {
        const original = rule.sourceId.startsWith('form.manual:linked:') &&
          formEntries[rule.sourceId.slice(5)]?.linkedSignature;
        return original ? [original] : [];
      }));
      const generic = linked.size
        ? Object.fromEntries(Object.entries(formEntries).filter(([key]) => !linked.has(key))) : formEntries;
      const base = await prepareFill(document, resume ?? createEmptyResume('_', '_'), adapter, memory,
        generic, domainPrefs, currentDomain, profileDomainPrefs, skipSensitive);
      const sources = preview || rules.length ? mappingSources(context, await ensureLocale(), document) : [];
      if (url !== window.location.href) throw new Error('Page changed');
      const page = mapFields(base, sources, rules, location.origin, profileId, preview, policies);
      if (preview) explainPreview(page, grants, policies, contexts, blocked);
      return { page, base, url, adapter, currentDomain, resume, formEntries, policies, grants, contexts };
    }

    async function forgetMapping(active: Review, id: number) {
      const old = active.page.matched.get(id);
      if (!old) throw new Error('Missing rule');
      const { page, url, base, policies, grants, contexts } = await planPage(true);
      const current = page.matched.get(id);
      if (active !== review || active.url !== url || active.page.profileId !== page.profileId ||
        active.page.plan[id].scan.element !== page.plan[id]?.scan.element ||
        !current || JSON.stringify(old) !== JSON.stringify(current)) throw new Error('Stale rule');
      const fallback = mapFields(base, page.sources, page.variants.filter(rule => rule !== current), location.origin, page.profileId, true, policies);
      explainPreview(fallback, grants, policies, contexts, blocked);
      const row = previewRows(fallback.plan).find(r => r.id === id);
      if (!row) throw new Error('Missing target');
      await updateMappings(page.profileId, [], [current]);
      active.page.plan[id] = fallback.plan[id];
      const prior = fallback.matched.get(id);
      if (prior) active.page.matched.set(id, prior);
      else active.page.matched.delete(id);
      active.rows = active.rows.map(r => r.id === id ? row : r);
      return row;
    }

    async function handleFill(confirmed?: { review: Review; edits: FillEdit[] }): Promise<FillResult & { mappings?: number | 'failed'; reviewNeeded?: boolean }> {
      discardReview();
      const { page, url, adapter, currentDomain, resume, formEntries, policies, grants, contexts } = await planPage(!!confirmed);
      const { plan } = page;
      if (confirmed && (confirmed.review.url !== url ||
        !validateEdits(confirmed.review.page.plan, confirmed.review.rows, plan, confirmed.edits))) {
        throw new Error('Stale review');
      }
      const changes = confirmed ? applyCorrections(confirmed.review.page, page, confirmed.edits) : [];
      for (const p of mountedPickers) { try { p.unmount(); } catch { /* ignore */ } }
      mountedPickers = [];
      programmaticFill = true;
      try {
        hasActive = !!resume;
        // A generic fill request must not silently decide an outstanding
        // choice. Explicit preview edits still use the reviewed selection.
        const unapproved = new Set<Element>();
        if (!confirmed && page.variants.some(r => r.sourceId.startsWith('form.manual:'))) {
          const suggestions = suggestAnswers(page, grants, blocked, policies, contexts);
          showChoices(suggestions);
          for (const [id, rule] of page.matched) {
            if (rule.site === location.origin || !rule.sourceId.startsWith('form.manual:')) continue;
            const el = plan[id].scan.element;
            if (!grants.has(rule.sourceId) || !suggestions.some(row => row.element === el && row.automatic)) {
              unapproved.add(el);
            }
          }
        }
        const allowQuickFill = (el: Element) => !unapproved.has(el) && !pendingChoices.includes(el) &&
          !blocked.has(el) && (!el.matches('input:not([type=checkbox]):not([type=radio]),textarea,select') ||
            !readElementValue(el));
        const result = await applyFillPlan(plan, adapter, confirmed?.edits, confirmed ? undefined : allowQuickFill);
        if (result.filled) {
          const written = new Set(result.items.filter(item => item.status === 'filled').map(item => item.element));
          const targets = page.targets.size ? page.targets : mapFields(plan, [], [], location.origin, page.profileId).targets;
          const reasons = confirmed ? undefined : previewEvidence(page, grants, policies, contexts);
          for (const [id, target] of targets) {
            const field = plan[id];
            if (!written.has(field.scan.element)) continue;
            const edited = confirmed?.edits.find(edit => edit.id === id);
            const manual = edited && (edited.mapping || edited.value !== confirmed?.review.rows.find(row => row.id === id)?.value);
            feedback.record(page.profileId, field.scan.element, target, manual
              ? { level: 'high', reason: 'manual' } : field.match?.evidence ?? reasons?.get(id));
          }
        }
        if (pendingChoices.length) {
          pendingChoices = pendingChoices.filter(el => el.isConnected && !readElementValue(el));
          toolbar?.setChoices(pendingChoices.length);
        }
        const mappings = changes.length
          ? await rememberPreview(page, changes, result).catch(() => 'failed' as const)
          : 0;
        await labelLegacyMatches(page, result, changes).catch(() => {});
        applyFieldHighlights(result);
        const hits = result.formHits ?? [];
        if (hits.length > 0) {
          void bumpFormHitsBatch(hits, window.location.href).catch(() => {});
        }

        const profileHits = (result.profileHits ?? []).filter(
          (h): h is { resumePath: ProfileCandidatePath; candidateId: string } =>
            h.resumePath === 'basic.phone' || h.resumePath === 'basic.email',
        );
        if (resume && profileHits.length > 0) {
          void bumpProfileHitsBatch(resume.meta.id, profileHits, window.location.href).catch(() => {});
        }

        for (const it of result.items) {
          if (!it.element) continue;
          const element = it.element;

          if (it.source === 'form') {
            const sig = it.formSignature ?? computeSignatureFor(element);
            const entry = formEntries[sig];
            if (!entry || entry.kind === 'checkbox' || entry.candidates.length < 2) continue;

            wireCandidatePicker({
              element,
              signature: sig,
              currentDomain,
              t,
              locale,
              prompted: promptedDomainPrefs,
              mounted: mountedPickers,
              candidates: entry.candidates,
              pinnedId: entry.pinnedId,
              currentCandidateId: hits.find((h) => h.signature === sig)?.candidateId ?? null,
              valueFor: (c) => (c.displayValue && c.displayValue.length > 0 ? c.displayValue : c.value),
              fallbackKind: entry.kind,
              rememberPromptValue: (_c, filled) => filled,
              onBump: (c) => {
                void bumpFormHitsBatch([{ signature: sig, candidateId: c.id }], window.location.href).catch(() => {});
              },
              onRemember: (c) => {
                void setDomainPref(sig, currentDomain, c.id).catch(() => {});
              },
              onPin: (candidateId) => setFormPin(sig, candidateId),
              onDelete: (candidateId) => deleteCandidate(sig, candidateId),
              manageAllSection: 'savedPages',
            });
            continue;
          }

          if (it.resumePath === 'basic.phone' || it.resumePath === 'basic.email') {
            if (!resume) continue;
            const resumeId = resume.meta.id;
            const resumePath = it.resumePath;
            const candidates =
              resumePath === 'basic.phone' ? resume.basic.phone : resume.basic.email;
            if (candidates.length < 2) continue;

            wireCandidatePicker({
              element,
              signature: `profile:${resumePath}`,
              currentDomain,
              t,
              locale,
              prompted: promptedDomainPrefs,
              mounted: mountedPickers,
              candidates,
              pinnedId:
                resumePath === 'basic.phone'
                  ? resume.basic.phonePinnedId
                  : resume.basic.emailPinnedId,
              currentCandidateId:
                profileHits.find((h) => h.resumePath === resumePath)?.candidateId ?? null,
              valueFor: (c) => c.value,
              fallbackKind: 'text',
              rememberPromptValue: (c, filled) => c.label ?? filled,
              onBump: (c) => {
                void bumpProfileHitsBatch(resumeId, [{ resumePath, candidateId: c.id }], window.location.href).catch(() => {});
              },
              onRemember: (c) => {
                void setProfileDomainPref(resumeId, resumePath, currentDomain, c.id).catch(() => {});
              },
              onPin: (candidateId) => setProfilePin(resumeId, resumePath, candidateId),
              onDelete: (candidateId) => deleteProfileCandidate(resumeId, resumePath, candidateId),
              manageAllSection: 'basic',
            });
          }
        }

        // Profile suggestions do not have a manual-answer grant. For an
        // explicit fill request, let the user select those in the preview.
        const reviewNeeded = !confirmed && plan.some(({ ask, value, scan }) => ask && value &&
          !pendingChoices.includes(scan.element) && !readElementValue(scan.element));
        return { ...result, mappings, reviewNeeded };
      } finally {
        setTimeout(() => { programmaticFill = false; }, 120);
      }
    }

    async function handleSaveDraft(): Promise<{ ok: boolean; msg: string; empty?: boolean }> {
      const { fields, skipped } = serializeFields(document, { skipSensitive, nonEmptyOnly: true });
      if (fields.length === 0) {
        return { ok: false, empty: true, msg: t('capture.toast.nothingToRemember') };
      }
      try {
        const url = normalizeUrlForDraft(window.location.href);
        await saveDraft(url, fields);
        currentDraft = { url, savedAt: Date.now(), fields };
        const msg = skipped > 0
          ? t('capture.toast.draft.partial', { n: fields.length, m: skipped })
          : t('capture.toast.draft.saved', { n: fields.length });
        return { ok: true, msg };
      } catch {
        return { ok: false, msg: t('capture.toast.storageFull') };
      }
    }

    async function handleWriteBack(resumeId?: string): Promise<{ ok: boolean; msg: string }> {
      const id = resumeId ?? (await fetchActiveResume())?.meta.id;
      if (!id) return { ok: false, msg: t('capture.toast.noActiveResume') };
      const adapter = findAdapter(window.location.href);
      const items = await scanFields(document, adapter);
      const pairs = collectWriteBack(items);
      if (pairs.length === 0) return { ok: false, msg: t('capture.toast.nothingToWriteBack') };
      const res = await writeBackToResume(id, pairs, window.location.href);
      if (res.ok) {
        return {
          ok: true,
          msg: t('capture.toast.writeback.done', { n: res.data.updated, name: res.data.name }),
        };
      }
      return {
        ok: false,
        msg: t(res.error === 'resume not found' ? 'capture.toast.noActiveResume' : 'popup.save.error'),
      };
    }

    async function handleSaveMemory(): Promise<{ ok: boolean; msg: string; empty?: boolean }> {
      const { fields } = serializeFields(document, { skipSensitive, nonEmptyOnly: true });
      if (fields.length === 0) {
        return { ok: false, empty: true, msg: t('capture.toast.nothingToRemember') };
      }
      try {
        const url = normalizeUrlForMemory(window.location.href);
        await savePageMemory(url, fields);
        await saveFormEntries(fields, url);
        return { ok: true, msg: t('capture.toast.memory.saved', { n: fields.length }) };
      } catch {
        return { ok: false, msg: t('capture.toast.storageFull') };
      }
    }

    // Capture uses the scanner and the same target identities as preview.
    // It doesn't need to read stored answers or generate suggestions.
    async function scanEdits() {
      const url = location.href;
      const [plan, profileId] = await Promise.all([
        prepareFill(document, createEmptyResume('_', '_'), findAdapter(url)), getActiveResumeId(),
      ]);
      return feedback.review(mapFields(plan, [], [], location.origin, profileId), t('toolbar.field.unknown'));
    }

    async function reviewEdits(): Promise<RememberResult> {
      if (manualDialog) return { ok: false, msg: '' };
      const controller = manualDialog = new AbortController();
      const stale = { ok: false, empty: true, msg: t('toolbar.manualStale') };
      try {
        const url = location.href;
        const [resume, rows] = await Promise.all([resolveActiveResume(), scanEdits()]);
        if (!rows.length || controller.signal.aborted) return stale;
        const profileId = resume?.meta.id ?? null;
        const expected = rows.some(row => row.cleared) ? await loadPolicies(profileId) : [];
        const selected = await reviewManualRows(rows, resume?.meta.name || '', locale, t, controller.signal);
        if (!selected) return { ok: false, msg: '' };
        const current = await scanEdits();
        if (controller.signal.aborted || url !== location.href ||
          selected.rows.some(row => !current.some(next => next.element === row.element &&
            sameTarget(next.target, row.target) && next.label === row.label && next.reviewLabel === row.reviewLabel && next.kind === row.kind &&
            next.value === row.value && next.displayValue === row.displayValue && next.previous === row.previous && next.cleared === row.cleared))) return stale;
        const clears = selected.rows.filter(row => row.cleared);
        await saveManualMatches(profileId, selected.rows.filter(row => !row.cleared), selected.auto, selected.cross,
          false, [], clears.length ? { expected, rows: clears } : undefined);
        feedback.accept(profileId, selected.rows);
        resetManual(false);
        return { ok: true, msg: t('toolbar.manualSaved', { n: selected.rows.length }) };
      } catch {
        return { ok: false, msg: t('toolbar.manualFailed') };
      } finally {
        manualDialog = undefined;
      }
    }

    async function handleRememberPage(): Promise<RememberResult> {
      const { fields } = serializeFields(document, { skipSensitive, nonEmptyOnly: true });
      if (fields.length === 0) {
        return { ok: false, empty: true, msg: t('capture.toast.nothingToRemember') };
      }
      try {
        const memUrl = normalizeUrlForMemory(window.location.href);
        await savePageMemory(memUrl, fields);
        await saveFormEntries(fields, memUrl);

        const draftUrl = normalizeUrlForDraft(window.location.href);
        saveDraft(draftUrl, fields).catch(() => { /* best effort draft checkpoint */ });
        currentDraft = { url: draftUrl, savedAt: Date.now(), fields };

        pageDirty = false;
        toolbar?.setDirty(false);

        let canSyncProfile = false;
        if (hasActive || (await fetchActiveResume())) {
          const adapter = findAdapter(window.location.href);
          const scanned = await scanFields(document, adapter);
          canSyncProfile = collectWriteBack(scanned).length > 0;
        }
        return {
          ok: true,
          msg: t('capture.toast.memory.saved', { n: fields.length }),
          canSyncProfile,
        };
      } catch {
        return { ok: false, msg: t('capture.toast.storageFull') };
      }
    }

    async function restoreDraftInternal(alsoFill: boolean): Promise<{ filled: number; total: number }> {
      const url = normalizeUrlForDraft(window.location.href);
      let snapshot = currentDraft && currentDraft.url === url ? currentDraft : null;
      if (!snapshot) {
        snapshot = await getDraft(url).catch(() => null);
      }
      if (!snapshot) return { filled: 0, total: 0 };
      programmaticFill = true;
      try {
        const policies = await loadPolicies(await getActiveResumeId());
        const fieldKeys = new Map<Element, string>();
        if (policies.some(p => p.site === location.origin && p.field)) {
          const { page } = await planPage(true);
          for (const [id, target] of page.targets) fieldKeys.set(page.plan[id].scan.element, target.field);
        }
        const { restored, missing, elements } = await restoreFieldsAsync(document, snapshot.fields, {
          skipEmpty: true,
          canRestore: el => fillMode(policies, location.origin, fieldKeys.get(el)) !== 'never',
        });
        paintDraftHighlights(elements);
        if (restored > 0 && missing === 0) {
          await deleteDraft(url).catch(() => {});
          currentDraft = null;
        }
        if (alsoFill) {
          await handleFill();
        }
        return { filled: restored, total: restored + missing };
      } finally {
        setTimeout(() => { programmaticFill = false; }, 120);
      }
    }

    async function deleteCurrentDraft(): Promise<void> {
      const url = normalizeUrlForDraft(window.location.href);
      await deleteDraft(url).catch(() => {});
      currentDraft = null;
      toolbar?.setDraftCount(null);
    }

    function savePosition(pos: { x: number; y: number }) {
      updateSettings({ toolbarPosition: pos }).catch(() => { /* ignore */ });
    }

    let mounted = false;
    let toolbar: MountedToolbar | null = null;
    let cleanupObservers: (() => void) | null = null;
    let mountedPickers: MountedCandidatePicker[] = [];
    let promptedDomainPrefs: Set<string> = new Set();
    let toolbarMountToken = 0;

    function teardownToolbar(): void {
      hidden = true;
      resetManual();
      clearTimeout(autoDraftTimer);
      cleanupObservers?.();
      cleanupObservers = null;
      toolbar?.unmount();
      toolbar = null;
      popupResult = null;
      mounted = false;
      ++toolbarMountToken;
    }

    const hostname = safeHostname(window.location.href);
    let triggerMode = settings?.triggerMode ?? 'auto';
    let currentOverride = resolveSiteOverride(hostname, settings?.siteOverrides ?? {});

    function restorableDraftCount(snapshot: DraftSnapshot | null = currentDraft): number | null {
      if (!snapshot) return null;
      const n = countRestorableDraftFields(document, snapshot.fields);
      return n > 0 ? n : null;
    }

    async function runGate(): Promise<{
      show: boolean;
      hasDraft: boolean;
      draftCount: number;
      fieldCount: number;
      reason: VisibilityReason;
    }> {
      const url = normalizeUrlForDraft(window.location.href);
      const pending = Promise.all([
        getDraft(url),
        resolveActiveResume(),
        getPageMemory(normalizeUrlForMemory(window.location.href)),
      ]).catch(() => [null, null, []] as const);

      const resumeFieldCount = probeResumeFields(document);

      const [snapshot, activeResume, memEntries] = await pending;
      currentDraft = snapshot;
      const restorable = snapshot ? countRestorableDraftFields(document, snapshot.fields) : 0;
      const hasDraft = restorable > 0;
      const hasMemory = memEntries.length > 0;
      const profileHasData = activeResume ? countFields(activeResume).filled > 0 : false;
      const gateInput = {
        override: currentOverride,
        triggerMode,
        hasDraft,
        hasMemory,
        resumeFieldCount,
        profileHasData,
      };

      return {
        show: resolveVisibility(gateInput),
        reason: visibilityReason(gateInput),
        hasDraft,
        draftCount: restorable,
        fieldCount: resumeFieldCount,
      };
    }

    async function syncDraftToCapsule(): Promise<void> {
      const url = normalizeUrlForDraft(window.location.href);
      try {
        const snapshot = await getDraft(url);
        currentDraft = snapshot;
        if (!mounted) return;
        toolbar?.setDraftCount(restorableDraftCount(snapshot));
      } catch { /* ignore */ }
    }

    const pageHasForm = countFormElements() > 3;
    const gate = pageHasForm
      ? await runGate()
      : { show: false, hasDraft: false, draftCount: 0, fieldCount: 0, reason: 'few-fields' as VisibilityReason };
    const shouldAutoShow = gate.show;

    const storageListener = (
      changes: Record<string, chrome.storage.StorageChange>,
      area: string,
    ) => {
      if (area !== 'local') return;
      if (Object.keys(changes).some(key => key.startsWith(policyKey(null)) || key.startsWith('formpilot:manualConsent:'))) {
        discardReview();
        if (Object.keys(changes).some(key => key.startsWith(policyKey(null)))) manualDialog?.abort();
        if (pendingChoices.length) {
          showChoices([]);
          void suggestions().then(result => showChoices(result?.rows ?? [])).catch(() => {});
        }
        for (const picker of mountedPickers) picker.unmount();
        mountedPickers = [];
      }
      if ('formpilot:activeResumeId' in changes || 'formpilot:resumes' in changes) {
        if ('formpilot:activeResumeId' in changes) {
          discardReview();
          resetManual();
        }
        fetchActiveResume().catch(() => { /* ignore */ });
      }
      if ('formpilot:settings' in changes) {
        const next = normalizeSettings(changes['formpilot:settings'].newValue);
        const wasDisabled = currentOverride === 'never';
        currentOverride = resolveSiteOverride(hostname, next.siteOverrides);
        if (wasDisabled && currentOverride !== 'never') hidden = false;
        triggerMode = next.triggerMode;
        skipSensitive = next.skipSensitive;
        autoDraft = next.autoDraft;
        if (!autoDraft) clearTimeout(autoDraftTimer);

        if (currentOverride === 'never') {
          teardownToolbar();
          return;
        }
        if (mounted) return;
        if (currentOverride === 'always') {
          ensureMounted(restorableDraftCount()).catch(() => { /* ignore */ });
          return;
        }
        if (triggerMode === 'auto') {
          runGate()
            .then(async (g) => {
              if (!g.show) return;
              await ensureMounted(g.hasDraft ? g.draftCount : null);
            })
            .catch(() => { /* ignore */ });
        }
      }
    };

    // Only consider trusted edits. A page script may populate other controls
    // in response to typing, and those values are not part of the review.
    async function refreshEdits() {
      const rows = edits.size ? await scanEdits() : [];
      editCount = rows.length;
      pageDirty = !!editCount;
      if (pageDirty && !mounted && canPrompt()) {
        promptOnly = true;
        await ensureMounted();
      }
      toolbar?.setDirty(pageDirty, editCount);
    }

    const onUserFormEdit = (e: Event) => {
      if (programmaticFill || !e.isTrusted || hidden || currentOverride === 'never') return;
      const target = e.target;
      if (!(target instanceof HTMLElement)) return;
      if (!target.matches(FORM_SELECTOR)) return;
      if (
        target.getAttribute('type')?.toLowerCase() === 'search'
        || target.getAttribute('role') === 'searchbox'
      ) {
        return;
      }
      blocked.add(target);
      if (pendingChoices.includes(target)) {
        pendingChoices = pendingChoices.filter(el => el !== target);
        toolbar?.setChoices(pendingChoices.length);
      }
      target.removeAttribute('data-formpilot-restored');
      feedback.edit(target);
      clearTimeout(editTimer);
      editTimer = setTimeout(() => void refreshEdits().catch(() => {}), 350);
      // A save prompt alone must not opt a new form into draft storage.
      if (!mounted || !autoDraft || promptOnly) return;
      clearTimeout(autoDraftTimer);
      autoDraftTimer = setTimeout(() => {
        if (!mounted || !autoDraft || currentOverride === 'never') return;
        const { fields } = serializeFields(document, { skipSensitive, nonEmptyOnly: true });
        if (fields.length === 0) return;
        const url = normalizeUrlForDraft(window.location.href);
        saveDraft(url, fields)
          .then(() => { currentDraft = { url, savedAt: Date.now(), fields }; })
          .catch(() => { /* ignore */ });
      }, 1500);
    };
    document.addEventListener('input', onUserFormEdit, true);
    document.addEventListener('change', onUserFormEdit, true);

    async function openPreview() {
      requestedUntil = Date.now() + 5000;
      const response = await chrome.runtime.sendMessage({ type: 'OPEN_FILL_PREVIEW' }).catch(() => null);
      if (!response?.ok) requestedUntil = 0;
      return Boolean(response?.ok);
    }

    async function ensureMounted(initialDraftCount: number | null = restorableDraftCount()): Promise<void> {
      if (mounted) {
        if (initialDraftCount !== null) toolbar?.setDraftCount(initialDraftCount);
        return;
      }
      mounted = true;
      const myToken = ++toolbarMountToken;
      await Promise.all([fetchActiveResume(), ensureLocale()]);
      const newToolbar = await mountToolbar({
        ctx,
        initialPosition,
        initialDraftCount,
        onPositionSave: savePosition,
        onFill: async () => {
          const result = await handleFill();
          if (result.reviewNeeded) await openPreview();
          return result;
        },
        onPreview: openPreview,
        onRestoreDraft: () => restoreDraftInternal(true),
        onRestoreDraftOnly: () => restoreDraftInternal(false),
        onDeleteDraft: deleteCurrentDraft,
        onRemember: reviewEdits,
        onChoose: reviewChoices,
        onSyncProfile: () => handleWriteBack(),
        onHidePage: () => {
          teardownToolbar();
        },
        onNeverSite: () => {
          setSiteOverride(hostname, 'never').catch(() => { /* ignore */ });
          teardownToolbar();
        },
      });
      if (myToken !== toolbarMountToken || !mounted) {
        newToolbar.unmount();
        return;
      }
      toolbar = newToolbar;
      toolbar.setChoices(pendingChoices.length);
      if (pageDirty) toolbar.setDirty(true, editCount);
      cleanupObservers?.();
      cleanupObservers = observeFormChanges(ctx, () => {
        void syncDraftToCapsule().catch(() => {});
      }, () => {
        discardReview();
        resetManual();
        popupResult = null;
        toolbar?.setFillResult(null);
        syncDraftToCapsule().catch(() => { /* ignore */ });
      });
    }

    chrome.storage.onChanged.addListener(storageListener);

    function watchForLateForm(): () => void {
      let timer: ReturnType<typeof setTimeout> | undefined;
      let attempts = 0;
      const onClick = () => {
        if (mounted || attempts >= 15) return;
        clearTimeout(timer);
        timer = setTimeout(() => {
          if (mounted || countFormElements() <= 3) return;
          attempts += 1;
          runGate()
            .then((g) => {
              if (g.show) return ensureMounted(g.hasDraft ? g.draftCount : null);
            })
            .catch(() => { /* ignore */ });
        }, 600);
      };
      document.addEventListener('click', onClick, { capture: true, passive: true });
      return () => {
        document.removeEventListener('click', onClick, { capture: true });
        clearTimeout(timer);
      };
    }

    let cleanupLateFormWatcher: (() => void) | null = null;

    if (shouldAutoShow) {
      await ensureMounted(gate.hasDraft ? gate.draftCount : null);
    } else if (pageHasForm) {
      cleanupObservers = observeFormChanges(
        ctx,
        () => {
          runGate()
            .then((g) => {
              if (g.show) return ensureMounted(g.hasDraft ? g.draftCount : null);
            })
            .catch(() => { /* ignore */ });
        },
        () => {
          runGate()
            .then((g) => {
              if (g.show) return ensureMounted(g.hasDraft ? g.draftCount : null);
            })
            .catch(() => { /* ignore */ });
        },
        { maxFormChangeFires: 20 },
      );
    } else {
      cleanupLateFormWatcher = watchForLateForm();
    }

    // Recompute options on opening and again on confirmation. A choice
    // must still refer to the same element, form, source site and answer.
    async function suggestions(requested = false) {
      const allowed = () => requested ? !hidden && currentOverride !== 'never' : canPrompt();
      const profileId = await getActiveResumeId();
      // Avoid scanning unrelated pages. The actual plan rechecks grants and
      // learned forms together against the same rules and answer snapshot.
      if (!allowed() || !(await loadAutoSources(profileId, location.origin)).size) return;
      const { page, url, resume, policies, grants, contexts } = await planPage(false);
      if (profileId !== page.profileId || url !== location.href || !allowed() || document.hidden) return;
      const rows = suggestAnswers(page, grants, blocked, policies, contexts);
      return { profileId, url, page, profile: resume?.meta.name || '', rows };
    }

    function showChoices(rows: Suggestion[]) {
      pendingChoices = rows.filter(row => !row.automatic && row.element.isConnected &&
        !blocked.has(row.element) && !readElementValue(row.element)).map(row => row.element);
      toolbar?.setChoices(pendingChoices.length);
    }

    async function reviewChoices() {
      if (manualDialog || currentOverride === 'never') return;
      const controller = manualDialog = new AbortController();
      const stale = () => toolbar?.notify(t('toolbar.manualStale'), true);
      try {
        const before = await suggestions(true);
        if (controller.signal.aborted) return;
        const rows = before?.rows.filter(row => !row.automatic) ?? [];
        showChoices(rows);
        if (!before || !rows.length) return stale();
        const selection = await chooseAnswers(rows, before.profile, locale, t, controller.signal);
        if (!selection) return;
        const fresh = await suggestions(true);
        if (controller.signal.aborted) return;
        showChoices(fresh?.rows ?? []);
        if (!fresh || fresh.profileId !== before.profileId || fresh.url !== before.url) return stale();
        const chosen: Suggestion[] = [];
        for (const row of selection.rows) {
          const next = fresh.rows.find(r => r.element === row.element && sameTarget(r.target, row.target));
          const option = next?.options.find(o => o.site === row.options[0].site && o.value === row.options[0].value &&
            o.sourceId === row.options[0].sourceId);
          if (next && option) chosen.push({ ...next, options: [option] });
        }
        const filled = fillSuggestions(chosen, blocked);
        for (const row of filled) feedback.record(fresh.profileId, row.element, row.target,
          chosen.find(item => item.element === row.element)?.options[0].evidence);
        showChoices(fresh.rows);
        if (!filled.length) return stale();
        if (selection.remember) {
          try {
            await rememberChoices(fresh.page, chosen, filled);
          } catch {
            toolbar?.notify(t('toolbar.choiceFailed'), true);
            return;
          }
        }
        toolbar?.notify(t('toolbar.manualFilled', { n: filled.length }));
      } catch {
        stale();
      } finally {
        manualDialog = undefined;
      }
    }

    async function fillConfirmed() {
      if (!canPrompt() || manualDialog || document.hidden || !document.querySelector(FORM_SELECTOR)) return;
      const current = await suggestions();
      if (manualDialog || !canPrompt() || document.hidden) return;
      if (!current) return showChoices([]);
      const rows = current.rows;
      const filled = fillSuggestions(rows.filter(row => row.automatic), blocked);
      for (const row of filled) feedback.record(current.profileId, row.element, row.target,
        rows.find(item => item.element === row.element)?.evidence);
      showChoices(rows);
      if (filled.length || pendingChoices.length) {
        if (!mounted) promptOnly = true;
        await ensureMounted();
        if (filled.length) toolbar?.notify(t('toolbar.manualFilled', { n: filled.length }));
      }
    }
    const triggerAutomatic = () => {
      if (edits.size && !manualDialog) void refreshEdits().catch(() => {});
      void fillConfirmed().catch(() => {});
    };
    const stopAutomatic = observeFormChanges(ctx, triggerAutomatic, () => resetManual());
    const startAutomatic = setTimeout(triggerAutomatic, 400);
    document.addEventListener('visibilitychange', triggerAutomatic);

    const messageListener = (
      message: {
        type?: string;
        save?: 'draft' | 'writeback' | 'memory' | 'smart';
        url?: string;
        resumeId?: string;
        alsoFill?: boolean;
        index?: number;
        token?: string;
        edits?: FillEdit[];
      },
      _sender: chrome.runtime.MessageSender,
      sendResponse: (response: unknown) => void,
    ): true | void => {
      if (message?.type === 'PREVIEW_FILL') {
        (async () => {
          discardReview();
          const { page, url } = await planPage(true);
          const rows = previewRows(page.plan);
          const token = crypto.getRandomValues(new Uint32Array(4)).join('-');
          review = { token, url, page, rows };
          reviewTimer = setTimeout(discardReview, 5 * 60_000);
          const sources = page.sources.map(({ id, group, value, label }) => ({ id, group, value, label }));
          sendResponse({ ok: true, data: { token, rows, sources, host: location.host } });
        })().catch(() => sendResponse({ ok: false }));
        return true;
      }
      if (message?.type === 'FORGET_MAPPING') {
        if (!review || message.token !== review.token || typeof message.index !== 'number') {
          sendResponse({ ok: false });
          return;
        }
        forgetMapping(review, message.index)
          .then(row => sendResponse({ ok: true, row }))
          .catch(() => sendResponse({ ok: false }));
        return true;
      }
      if (message?.type === 'CANCEL_FILL') {
        if (review?.token === message.token) discardReview();
        sendResponse({ ok: true });
        return;
      }
      if (message?.type === 'TRIGGER_FILL' || message?.type === 'APPLY_FILL') {
        (async () => {
          let confirmed;
          if (message.type === 'APPLY_FILL') {
            if (!review || review.token !== message.token || !message.edits) {
              sendResponse({ ok: false, stale: true });
              return;
            }
            confirmed = { review, edits: message.edits };
            discardReview();
          }
          await ensureMounted();
          const result = await handleFill(confirmed);
          popupResult = result;
          toolbar?.setFillResult(result);
          sendResponse({ ok: true, data: summarizeFill(result), mappings: result.mappings, reviewNeeded: result.reviewNeeded });
        })().catch(() => sendResponse({ ok: false }));
        return true;
      }
      if (message?.type === 'LOCATE_FIELD') {
        const idx = message.index;
        const el = typeof idx === 'number' ? popupResult?.items[idx]?.element : undefined;
        const ok = locateField(el);
        if (ok) toolbar?.closeResult();
        sendResponse({ ok });
        return true;
      }
      if (message?.type === 'TRIGGER_SAVE') {
        (async () => {
          await ensureLocale();
          if (message.save === 'smart') {
            if (edits.size) {
              sendResponse({ reviewing: true });
              await ensureMounted();
              const result = await reviewEdits();
              if (result.msg) toolbar?.notify(result.msg, !result.ok);
              return;
            }
            const res = await handleRememberPage();
            sendResponse(res);
            return;
          }
          const run =
            message.save === 'draft' ? handleSaveDraft
            : message.save === 'writeback' ? () => handleWriteBack(message.resumeId)
            : message.save === 'memory' ? handleSaveMemory
            : null;
          if (!run) { sendResponse({ ok: false }); return; }
          const { ok, msg } = await run();
          sendResponse({ ok, msg });
        })().catch(() => sendResponse({ ok: false }));
        return true;
      }
      if (message?.type === 'TRIGGER_RESTORE_DRAFT') {
        (async () => {
          await ensureLocale();
          const url = normalizeUrlForDraft(window.location.href);
          if (message.url && message.url !== url) return { ok: false };
          const snapshot = await getDraft(url);
          if (!snapshot) return { ok: false, msg: t('savedPages.drafts.empty') };
          currentDraft = snapshot;
          await ensureMounted(null);
          const { filled, total } = await restoreDraftInternal(message.alsoFill ?? false);
          toolbar?.setDraftCount(null);
          return { ok: true, msg: restoredMessage(t, filled, total) };
        })().then((r) => sendResponse(r)).catch(() => sendResponse({ ok: false }));
        return true;
      }
      if (message?.type === 'GET_VISIBILITY') {
        runGate()
          .then((g) => {
            const filledCount = serializeFields(document, {
              skipSensitive,
              nonEmptyOnly: true,
            }).fields.length;
            sendResponse({
              ok: true,
              data: {
                openPreview: requestedUntil > Date.now(),
                reason: g.reason,
                fieldCount: g.fieldCount,
                hasInputs: countFormElements() > 0,
                filledCount,
                hasDraft: g.hasDraft,
                draftCount: g.draftCount,
                isDirty: pageDirty,
              },
            });
            requestedUntil = 0;
          })
          .catch(() => sendResponse({ ok: false }));
        return true;
      }
      if (message?.type === 'TOGGLE_TOOLBAR') {
        if (mounted) {
          teardownToolbar();
        } else {
          hidden = false;
          promptOnly = false;
          ensureMounted().catch(() => { /* ignore */ });
        }
        sendResponse({ ok: true });
        return true;
      }
    };
    chrome.runtime.onMessage.addListener(messageListener);

    ctx.onInvalidated(() => {
      hidden = true;
      resetManual();
      stopAutomatic();
      clearTimeout(startAutomatic);
      document.removeEventListener('visibilitychange', triggerAutomatic);
      discardReview();
      clearTimeout(autoDraftTimer);
      document.removeEventListener('input', onUserFormEdit, true);
      document.removeEventListener('change', onUserFormEdit, true);
      cleanupObservers?.();
      cleanupLateFormWatcher?.();
      toolbar?.unmount();
      for (const p of mountedPickers) { try { p.unmount(); } catch { /* ignore */ } }
      mountedPickers = [];
      chrome.storage.onChanged.removeListener(storageListener);
      chrome.runtime.onMessage.removeListener(messageListener);
    });
  },
});

function setImportantShadow(el: HTMLElement, shadow: string): void {
  if (shadow) {
    el.style.setProperty('box-shadow', shadow, 'important');
  } else {
    el.style.removeProperty('box-shadow');
  }
}

function applyFieldHighlights(result: FillResult): void {
  const shadowFor = (status: FillStatus): string =>
    status === 'unrecognized' ? '' : `0 0 0 2px ${STATUS_HEX[status]}`;

  for (const item of result.items) {
    if (!item.element || !(item.element instanceof HTMLElement)) continue;
    const el = item.element;
    el.removeAttribute('data-formpilot-status');
    el.removeAttribute('data-formpilot-source');
    setImportantShadow(el, shadowFor(item.status));
    if (item.status === 'unrecognized') continue;
    el.setAttribute('data-formpilot-status', item.status);
    if (item.source === 'memory' || item.source === 'form') {
      el.setAttribute('data-formpilot-source', item.source);
    }
  }
}

function paintDraftHighlights(elements: HTMLElement[]): void {
  for (const el of elements) {
    setImportantShadow(el, `0 0 0 2px ${STATUS_HEX.filled}`);
    el.setAttribute('data-formpilot-status', 'filled');
    el.setAttribute('data-formpilot-source', 'draft');
  }
}

function observeFormChanges(
  _ctx: InstanceType<typeof ContentScriptContext>,
  onFormChange: () => void,
  onUrlChange?: (newUrl: string) => void,
  opts?: { maxFormChangeFires?: number },
): () => void {
  let lastUrl = window.location.href;
  let debounceTimer: ReturnType<typeof setTimeout> | undefined;
  const maxFires = opts?.maxFormChangeFires ?? Infinity;
  let fires = 0;

  const checkUrlChange = () => {
    const currentUrl = window.location.href;
    if (currentUrl === lastUrl) return;
    lastUrl = currentUrl;
    fires = 0;
    const highlighted = document.querySelectorAll<HTMLElement>('[data-formpilot-status]');
    for (const el of highlighted) {
      el.style.removeProperty('box-shadow');
      el.removeAttribute('data-formpilot-status');
    }
    onUrlChange?.(currentUrl);
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => onFormChange(), 400);
  };

  const mutationObserver = new MutationObserver((mutations) => {
    checkUrlChange();
    if (fires >= maxFires) return;
    const hasNewFormElements = mutations.some((m) =>
      Array.from(m.addedNodes).some(
        (node) =>
          node instanceof HTMLElement &&
          (node.querySelector(FORM_SELECTOR) || node.matches?.(FORM_SELECTOR)),
      ),
    );
    if (hasNewFormElements) {
      clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        fires += 1;
        onFormChange();
      }, 400);
    }
  });

  if (document.body) {
    mutationObserver.observe(document.body, { childList: true, subtree: true });
  }

  window.addEventListener('popstate', checkUrlChange);
  window.addEventListener('hashchange', checkUrlChange);
  const nav = (window as unknown as { navigation?: EventTarget }).navigation;
  nav?.addEventListener('navigatesuccess', checkUrlChange);

  return () => {
    mutationObserver.disconnect();
    clearTimeout(debounceTimer);
    window.removeEventListener('popstate', checkUrlChange);
    window.removeEventListener('hashchange', checkUrlChange);
    nav?.removeEventListener('navigatesuccess', checkUrlChange);
  };
}
