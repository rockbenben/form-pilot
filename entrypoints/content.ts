import { findAdapter } from '@/lib/engine/adapters/registry';
import { orchestrateFill } from '@/lib/engine/orchestrator';
import type { FillResult, FillStatus } from '@/lib/engine/adapters/types';
import { STATUS_HEX } from '@/lib/ui/field-status';
import type { Resume, Settings } from '@/lib/storage/types';
import { createEmptyResume } from '@/lib/storage/types';
import type { DraftSnapshot, PageMemoryEntry } from '@/lib/capture/types';
import type { FormEntry } from '@/lib/storage/form-store';
import { mountToolbar } from '@/components/toolbar/mount';
import { mountDraftBadge } from '@/components/capture/mount-badge';
import { serializeFields } from '@/lib/capture/serializer';
import { restoreFields } from '@/lib/capture/restorer';
import { scanFields } from '@/lib/engine/scanner';
import { collectWriteBack } from '@/lib/capture/writeback';
import { normalizeUrlForDraft, normalizeUrlForMemory } from '@/lib/capture/url-key';
import { resolveSiteOverride, safeHostname } from '@/lib/capture/domain-match';
import { probeResumeFields } from '@/lib/engine/probe';
import { resolveVisibility, visibilityReason, type VisibilityReason } from '@/lib/engine/visibility';
import { normalizeDomain, type FieldDomainPrefs } from '@/lib/storage/domain-prefs-store';
import { makeT, resolveLocale } from '@/lib/i18n';
import { restoredMessage } from '@/lib/ui/message-outcome';
import { computeSignatureFor } from '@/lib/capture/signature';
import { wireCandidatePicker } from '@/lib/capture/picker-wiring';
import type { MountedCandidatePicker } from '@/components/capture/mount-candidate-picker';

// Count contenteditable surfaces as form elements too, so pages that are mostly
// rich-text editors / comment boxes still pass the activation gate.
// `[contenteditable]:not([contenteditable="false"])` catches true, empty, and
// plaintext-only without enumerating each.
//
// Shared with observeFormChanges() below, which watches for the same elements
// appearing later. Two copies of this selector used to live in this file; they
// had to be kept in step by hand, and the gate and the observer disagreeing
// would mean a form the observer can see and the gate cannot (or vice versa).
const FORM_SELECTOR =
  'input, select, textarea, [contenteditable]:not([contenteditable="false"])';

export default defineContentScript({
  // Injection is scoped by the in-script form-element gate below (> 3 inputs);
  // matching broadly keeps the extension usable on generic form sites
  // (问卷星, 金数据, 腾讯文档表单, Google Forms, ATS pages that don't match
  // the narrower host list we used to ship). Non-form pages exit before
  // mounting anything.
  matches: ['http://*/*', 'https://*/*'],
  cssInjectionMode: 'ui',

  async main(ctx) {
    await new Promise((r) => setTimeout(r, 1000));

    const countFormElements = () => document.querySelectorAll(FORM_SELECTOR).length;

    // Load settings
    let settings: Settings | null = null;
    try {
      const res = await chrome.runtime.sendMessage({ type: 'GET_SETTINGS' });
      if (res?.ok) settings = res.data as Settings;
    } catch { /* use defaults */ }

    const stored = await chrome.storage.local.get('formpilot:locale');
    const locale = resolveLocale(stored['formpilot:locale']);
    const t = makeT(locale);

    const DEFAULT_POSITION = { x: 16, y: 80 };
    const initialPosition = settings?.toolbarPosition ?? DEFAULT_POSITION;
    let skipSensitive = settings?.skipSensitive ?? true;

    // Cache active-resume presence (refreshed on fetch)
    let hasActive = false;

    async function fetchActiveResume(): Promise<Resume | null> {
      try {
        const res = await chrome.runtime.sendMessage({ type: 'GET_ACTIVE_RESUME' });
        if (res?.ok) {
          hasActive = !!res.data;
          return res.data as Resume | null;
        }
      } catch { /* ignore */ }
      return null;
    }

    interface FillContext {
      resume: Resume | null;
      memory: PageMemoryEntry[];
      formEntries: Record<string, FormEntry>;
      domainPrefs: FieldDomainPrefs;
      currentDomain: string;
      profileDomainPrefs: Record<string, Record<string, string>>;
    }

    /**
     * Batched fetch for handleFill — one IPC round-trip instead of three.
     * Background resolves the active resume, per-URL memory, and the global
     * form-entries map in parallel.
     */
    async function fetchFillContext(): Promise<FillContext> {
      const currentDomain = normalizeDomain(window.location.hostname);
      try {
        const res = await chrome.runtime.sendMessage({
          type: 'GET_FILL_CONTEXT',
          memoryUrl: normalizeUrlForMemory(window.location.href),
          pageDomain: currentDomain,
        });
        if (res?.ok) {
          const data = res.data as FillContext;
          hasActive = !!data.resume;
          return {
            resume: data.resume,
            memory: data.memory ?? [],
            formEntries: data.formEntries ?? {},
            domainPrefs: data.domainPrefs ?? {},
            currentDomain: data.currentDomain || currentDomain,
            profileDomainPrefs: data.profileDomainPrefs ?? {},
          };
        }
      } catch { /* ignore */ }
      return {
        resume: null,
        memory: [],
        formEntries: {},
        domainPrefs: {},
        currentDomain,
        profileDomainPrefs: {},
      };
    }

    // ── Fill handler ────────────────────────────────────────────────────────
    async function handleFill(): Promise<FillResult> {
      // `empty: 0` was missing. This object is what a fill returns when it
      // cannot run, and it travels to the popup, which reads `.empty` for the
      // 「待补」 count and to decide whether to show the "complete your profile"
      // hint. Undefined there rendered a NaN-wide bar segment and hid the hint.
      const empty: FillResult = { items: [], filled: 0, uncertain: 0, empty: 0, unrecognized: 0 };
      // Unmount any pickers from a previous fill before starting a new one.
      for (const p of mountedPickers) { try { p.unmount(); } catch { /* ignore */ } }
      mountedPickers = [];
      try {
        const { resume, memory, formEntries, domainPrefs, currentDomain, profileDomainPrefs } = await fetchFillContext();
        const adapter = findAdapter(window.location.href);
        // A missing resume is fine — memory + form entries still let us fill.
        const effectiveResume = resume ?? createEmptyResume('_', '_');
        const result = await orchestrateFill(
          document,
          effectiveResume,
          adapter,
          memory,
          formEntries,
          domainPrefs,
          currentDomain,
          profileDomainPrefs,
          skipSensitive,
        );
        applyFieldHighlights(result);
        // Fire-and-forget BUMP_FORM_HIT for every Phase 4 fill.
        const hits = result.formHits ?? [];
        for (const hit of hits) {
          chrome.runtime.sendMessage({
            type: 'BUMP_FORM_HIT',
            signature: hit.signature,
            candidateId: hit.candidateId,
            sourceUrl: window.location.href,
          });
        }

        const profileHits = result.profileHits ?? [];
        for (const hit of profileHits) {
          chrome.runtime.sendMessage({
            type: 'BUMP_PROFILE_HIT',
            resumePath: hit.resumePath,
            candidateId: hit.candidateId,
            sourceUrl: window.location.href,
          });
        }

        // Mount a ▾ picker beside every multi-candidate field. Both phases run
        // the same implementation (lib/capture/picker-wiring.ts); what differs
        // is only the IPC vocabulary, the stored value shape, and where
        // "manage all" lands in the dashboard.
        for (const it of result.items) {
          if (!it.element) continue;
          const element = it.element;

          // Phase 4: signature-keyed form entries.
          if (it.source === 'form') {
            const sig = computeSignatureFor(element);
            const entry = formEntries[sig];
            if (!entry) continue;
            if (entry.kind === 'checkbox') continue;
            if (entry.candidates.length < 2) continue;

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
              // Form entries store what the site showed the user, so that is the
              // string to write back.
              valueFor: (c) => (c.displayValue && c.displayValue.length > 0 ? c.displayValue : c.value),
              fallbackKind: entry.kind,
              rememberPromptValue: (_c, filled) => filled,
              onBump: (c) => {
                chrome.runtime.sendMessage({
                  type: 'BUMP_FORM_HIT',
                  signature: sig,
                  candidateId: c.id,
                  sourceUrl: window.location.href,
                });
              },
              onRemember: (c) => {
                chrome.runtime.sendMessage({
                  type: 'SET_DOMAIN_PREF',
                  signature: sig,
                  domain: currentDomain,
                  candidateId: c.id,
                });
              },
              onPin: (candidateId) =>
                chrome.runtime.sendMessage({ type: 'SET_FORM_PIN', signature: sig, candidateId }),
              onDelete: (candidateId) =>
                chrome.runtime.sendMessage({ type: 'DELETE_FORM_CANDIDATE', signature: sig, candidateId }),
              manageAllHash: '#savedPages',
            });
            continue;
          }

          // Phase 2: profile multi-value (basic.phone / basic.email).
          if (it.resumePath === 'basic.phone' || it.resumePath === 'basic.email') {
            if (!resume) continue;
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
              // Phone / email can be text, tel, or a <select> for country-code
              // splits; 'text' is only the last resort.
              fallbackKind: 'text',
              // Profile candidates carry a human label ("个人手机") that reads
              // better in the prompt than the raw number.
              rememberPromptValue: (c, filled) => c.label ?? filled,
              onBump: (c) => {
                chrome.runtime.sendMessage({
                  type: 'BUMP_PROFILE_HIT',
                  resumePath,
                  candidateId: c.id,
                  sourceUrl: window.location.href,
                });
              },
              onRemember: (c) => {
                chrome.runtime.sendMessage({
                  type: 'SET_PROFILE_DOMAIN_PREF',
                  resumePath,
                  domain: currentDomain,
                  candidateId: c.id,
                });
              },
              onPin: (candidateId) =>
                chrome.runtime.sendMessage({ type: 'SET_PROFILE_PIN', resumePath, candidateId }),
              onDelete: (candidateId) =>
                chrome.runtime.sendMessage({ type: 'DELETE_PROFILE_CANDIDATE', resumePath, candidateId }),
              manageAllHash: '#basic',
            });
          }
        }

        return result;
      } catch {
        // Any unexpected throw from the cascade engine, adapter, or messaging
        // layer must not crash the content script; a benign empty result keeps
        // the toolbar usable.
        return empty;
      }
    }

    // ── Save-mode handlers ──────────────────────────────────────────────────
    async function handleSaveDraft(): Promise<{ ok: boolean; msg: string }> {
      const { fields, skipped } = serializeFields(document, { skipSensitive });
      try {
        const res = await chrome.runtime.sendMessage({
          type: 'SAVE_DRAFT',
          url: normalizeUrlForDraft(window.location.href),
          fields,
        });
        if (!res?.ok) return { ok: false, msg: t('capture.toast.storageFull') };
        // Invalidate the badge so the next refresh pulls the fresh snapshot
        // (field count, timestamp, button targets). Without this, a user who
        // saves a second draft on the same URL still sees the prior badge.
        badge?.unmount();
        badge = null;
        badgeUrl = null;
        refreshDraftBadge().catch(() => { /* ignore */ });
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
      const res = await chrome.runtime.sendMessage({
        type: 'WRITE_BACK_TO_RESUME',
        resumeId: id,
        pairs,
        sourceUrl: window.location.href,
      });
      if (res?.ok) {
        return {
          ok: true,
          msg: t('capture.toast.writeback.done', { n: res.data.updated, name: res.data.name }),
        };
      }
      return {
        ok: false,
        msg: t(res?.error === 'resume not found' ? 'capture.toast.noActiveResume' : 'popup.save.error'),
      };
    }

    async function handleSaveMemory(): Promise<{ ok: boolean; msg: string }> {
      const { fields } = serializeFields(document, { skipSensitive });
      try {
        const res = await chrome.runtime.sendMessage({
          type: 'SAVE_PAGE_MEMORY',
          url: normalizeUrlForMemory(window.location.href),
          fields,
        });
        if (!res?.ok) return { ok: false, msg: t('capture.toast.storageFull') };
        return { ok: true, msg: t('capture.toast.memory.saved', { n: fields.length }) };
      } catch {
        return { ok: false, msg: t('capture.toast.storageFull') };
      }
    }

    function savePosition(pos: { x: number; y: number }) {
      chrome.runtime
        .sendMessage({ type: 'SAVE_TOOLBAR_POSITION', position: pos })
        .catch(() => { /* ignore */ });
    }

    // ── Mount state (lazy) ──────────────────────────────────────────────────
    // Declared ahead of the opt-in gate below because the gate may call
    // refreshDraftBadge() (which reads/writes this state) before it mounts
    // anything.
    let mounted = false;
    let toolbar: { unmount: () => void } | null = null;
    let badge: { unmount: () => void } | null = null;
    let badgeUrl: string | null = null;
    let cleanupObservers: (() => void) | null = null;
    let mountedPickers: MountedCandidatePicker[] = [];
    let promptedDomainPrefs: Set<string> = new Set();

    // Monotonically increasing token: if a newer refreshDraftBadge started
    // while this one was mid-await, abandon our work. Prevents two rapid
    // save-drafts from leaking the first in-flight mount.
    let badgeRefreshToken = 0;

    // Same pattern for ensureMounted(): if a teardown (or a teardown
    // followed by a fresh mount) runs while mountToolbar() is mid-await, the
    // stale call must not resurrect a toolbar the code believes is gone —
    // or, worse, overwrite a newer one. Bumped on every teardown path.
    let toolbarMountToken = 0;

    // ── Shared teardown ─────────────────────────────────────────────────────
    // Every caller tears the same thing down and never the draft badge: hiding
    // the toolbar for a page, or for a whole site, is a statement about the
    // product's UI, not about the draft the user left here themselves. The
    // badge comes down when the user dismisses or deletes it, or when
    // refreshDraftBadge() replaces it.
    function teardownToolbar(): void {
      // Must run first: the observer installed by ensureMounted() calls real
      // autofill on DOM mutations, so leaving it alive after a teardown is a
      // silent-autofill bug.
      cleanupObservers?.();
      cleanupObservers = null;
      toolbar?.unmount();
      toolbar = null;
      mounted = false;
      // Abandons any in-flight ensureMounted() so it cannot resurrect a
      // toolbar this teardown just tore down.
      ++toolbarMountToken;
    }

    // ── Opt-in gate ─────────────────────────────────────────────────────────
    // The content script runs on every http(s) page so TRIGGER_FILL and
    // TOGGLE_TOOLBAR can always reach us, but it stays invisible unless the
    // page actually asks for resume information — or the user says otherwise.
    // Precedence lives in resolveVisibility(); see lib/engine/visibility.ts.
    const hostname = safeHostname(window.location.href);
    // Mutable: these model the currently effective settings for this page.
    // The storage listener below keeps them in sync, so a settings change in
    // another tab is reflected the next time runGate() runs or the badge
    // condition is evaluated — not just at this initial page load.
    let triggerMode = settings?.triggerMode ?? 'auto';
    let currentOverride = resolveSiteOverride(hostname, settings?.siteOverrides ?? {});

    /**
     * Evaluate the gate for the page as it stands right now. Fires the two
     * storage lookups first and runs the probe while they are in flight — the
     * probe is synchronous main-thread work, so it costs nothing extra inside
     * a window we were going to spend on IPC anyway.
     */
    async function runGate(): Promise<{ show: boolean; hasDraft: boolean; reason: VisibilityReason }> {
      const pending = Promise.all([
        chrome.runtime.sendMessage({
          type: 'GET_DRAFT',
          url: normalizeUrlForDraft(window.location.href),
        }),
        chrome.runtime.sendMessage({ type: 'HAS_PROFILE_DATA' }),
        chrome.runtime.sendMessage({
          type: 'GET_PAGE_MEMORY',
          url: normalizeUrlForMemory(window.location.href),
        }),
      ]).catch(() => [null, null, null] as const);

      const resumeFieldCount = probeResumeFields(document);

      const [draftRes, profileRes, memRes] = await pending;
      const hasDraft = !!(draftRes?.ok && draftRes.data);
      const hasMemory = !!(memRes?.ok && (memRes.data as PageMemoryEntry[])?.length);
      // A failed lookup must not silence the toolbar for someone whose profile
      // is fine, so an unusable reply is treated as "has data".
      const profileHasData = profileRes?.ok ? profileRes.data !== false : true;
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
        // The same decision, kept so the popup can say *why* this page got no
        // toolbar instead of recomputing the precedence over there.
        reason: visibilityReason(gateInput),
        hasDraft,
      };
    }

    // A page can start with no form at all and grow one only once the user
    // clicks an "edit" affordance — the 猎聘 / 智联 / BOSS resume pages all
    // render read-only until you do, so at load time they expose zero inputs.
    // This check used to `return` outright, which also skipped registering the
    // message listeners further down and left the extension unreachable by
    // keyboard command or popup on exactly those pages. It now gates only the
    // auto-show work; everything summonable stays wired up regardless.
    const pageHasForm = countFormElements() > 3;

    // A page with no form to speak of has already been answered by the gate's
    // own first clause; the reason only has to be honest about that.
    const gate = pageHasForm
      ? await runGate()
      : { show: false, hasDraft: false, reason: 'few-fields' as VisibilityReason };
    const shouldAutoShow = gate.show;

    // The draft badge is not governed by resolveVisibility, and not governed by
    // a site rule either. A draft is the user's own half-finished application
    // coming back to find them; "stop showing me here" is about the product's
    // toolbar, and swallowing the badge with it loses work silently.
    if (gate.hasDraft) {
      await refreshDraftBadge();
    }

    const storageListener = (
      changes: Record<string, chrome.storage.StorageChange>,
      area: string,
    ) => {
      if (area !== 'local') return;
      if ('formpilot:activeResumeId' in changes || 'formpilot:resumes' in changes) {
        fetchActiveResume().catch(() => { /* ignore */ });
      }
      if ('formpilot:settings' in changes) {
        const next = changes['formpilot:settings'].newValue as Partial<Settings> | undefined;
        // Sync the effective-settings bindings before anything below (this
        // branch's own checks, or a later runGate()) reads them — otherwise
        // runGate() would keep evaluating resolveVisibility() against the
        // page-load snapshot forever, and the auto-mode re-probe below would
        // be permanently dead once triggerMode started out as 'manual'.
        currentOverride = resolveSiteOverride(hostname, next?.siteOverrides ?? {});
        triggerMode = next?.triggerMode ?? 'auto';
        skipSensitive = next?.skipSensitive ?? true;

        // 'never' wins regardless of mount state. The badge has a lifecycle
        // independent of `mounted` — and it is deliberately outside this rule,
        // so a site mute never takes the user's own saved draft with it.
        if (currentOverride === 'never') {
          teardownToolbar();
          return;
        }

        // Only 'never' tears down a live toolbar. Switching auto → manual
        // takes effect from the next page load: yanking a toolbar out from
        // under someone mid-fill is worse than one page of inconsistency.
        if (mounted) return;

        if (currentOverride === 'always') {
          ensureMounted().catch(() => { /* ignore */ });
          // Unconditional and idempotent (guarded by its own
          // `url === badgeUrl && badge` check) — simpler than a second
          // draft lookup just to decide whether to call it.
          refreshDraftBadge().catch(() => { /* ignore */ });
          return;
        }
        if (triggerMode === 'auto') {
          // Re-probe: the page may well qualify now that manual mode is off.
          // Reuse the hasDraft runGate() already computed instead of a
          // second lookup, so a draft saved in another tab shows up here
          // too instead of waiting for a reload.
          runGate()
            .then(async (g) => {
              if (!g.show) return;
              await ensureMounted();
              if (g.hasDraft) await refreshDraftBadge();
            })
            .catch(() => { /* ignore */ });
        }
      }
    };

    async function refreshDraftBadge(): Promise<void> {
      const myToken = ++badgeRefreshToken;
      const url = normalizeUrlForDraft(window.location.href);
      if (url === badgeUrl && badge) return;
      badge?.unmount();
      badge = null;
      badgeUrl = url;
      try {
        const res = await chrome.runtime.sendMessage({ type: 'GET_DRAFT', url });
        if (myToken !== badgeRefreshToken) return;
        const snapshot = res?.ok ? (res.data as DraftSnapshot | null) : null;
        if (!snapshot) return;
        const newBadge = await mountDraftBadge({
          ctx,
          snapshot,
          onRestore: async () => {
            const { restored, missing, elements } = restoreFields(document, snapshot.fields);
            paintDraftHighlights(elements);
            return { filled: restored, total: restored + missing };
          },
          onRestoreAndFill: async () => {
            const { restored, missing, elements } = restoreFields(document, snapshot.fields);
            paintDraftHighlights(elements);
            await handleFill();
            return { filled: restored, total: restored + missing };
          },
          onIgnore: () => { badge?.unmount(); badge = null; },
          onDelete: async () => {
            await chrome.runtime.sendMessage({ type: 'DELETE_DRAFT', url });
            badge?.unmount();
            badge = null;
          },
        });
        if (myToken !== badgeRefreshToken) {
          newBadge.unmount();
          return;
        }
        // If a previous in-flight mount somehow still set `badge`, unmount it
        // before replacing — defense beyond the token check. Read through an
        // explicitly typed alias: the `badge = null` above narrows it to null
        // for the rest of this body, and control-flow analysis cannot see that
        // another invocation may have assigned it across the await.
        (badge as typeof newBadge | null)?.unmount();
        badge = newBadge;
      } catch { /* ignore */ }
    }

    async function ensureMounted(): Promise<void> {
      if (mounted) return;
      mounted = true;
      const myToken = ++toolbarMountToken;
      await fetchActiveResume(); // prime hasActive for the save menu
      const newToolbar = await mountToolbar({
        ctx,
        initialPosition,
        onPositionSave: savePosition,
        onFill: handleFill,
        onSaveDraft: handleSaveDraft,
        onWriteBack: handleWriteBack,
        onSaveMemory: handleSaveMemory,
        getHasActiveResume: () => hasActive,
        onHidePage: () => {
          teardownToolbar();
        },
        onNeverSite: () => {
          chrome.runtime
            .sendMessage({ type: 'SET_SITE_OVERRIDE', domain: hostname, value: 'never' })
            .catch(() => { /* ignore */ });
          // The badge stays: this click mutes the product, not the draft the
          // user left here themselves.
          teardownToolbar();
        },
      });
      // A teardown (or a teardown followed by a fresh ensureMounted()) may
      // have run while mountToolbar() was mid-await. `!mounted` catches a
      // plain teardown; the token catches a teardown followed by a newer
      // mount, which would otherwise let this stale call overwrite it.
      if (myToken !== toolbarMountToken || !mounted) {
        newToolbar.unmount();
        return;
      }
      toolbar = newToolbar;
      // Drop the gate-mode observer (if any) before installing the
      // fill-oriented one, so a page never runs both.
      cleanupObservers?.();
      cleanupObservers = observeFormChanges(ctx, handleFill, () => {
        refreshDraftBadge().catch(() => { /* ignore */ });
      });
    }

    // Always subscribe to storage changes — even when we haven't mounted —
    // so flipping a site override to 'always' (or turning off manual mode)
    // mounts the toolbar live, and resume create/delete keeps hasActive fresh.
    chrome.storage.onChanged.addListener(storageListener);

    /**
     * Watch for a form that only appears after the user acts.
     *
     * Read-only resume pages render their fields when an "edit" control is
     * clicked, so at load there is nothing to gate on. A MutationObserver would
     * catch it, but running one on every formless page in the browser is a poor
     * trade — a click listener costs nothing until the user actually clicks,
     * and "user clicked something" is precisely the signal that precedes the
     * form appearing.
     *
     * Bounded: stops after the first successful mount, and after 15 fruitless
     * re-checks so a click-heavy page cannot keep re-probing forever.
     */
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
              if (g.hasDraft) refreshDraftBadge().catch(() => {});
              if (g.show) return ensureMounted();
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

    // Re-probing is not the same decision as showing. `runGate()` already
    // applies resolveVisibility(), so a manual mode or a site mute keeps the
    // toolbar off from here on — what the watchers also do is find a draft
    // badge for a page whose form only appeared after load, and the 猎聘 / 智联
    // / BOSS class the gate above calls common is exactly that page. Gating the
    // watchers by mode hid the user's own saved draft, which no mode was asked
    // to swallow.
    if (shouldAutoShow) {
      await ensureMounted();
    } else if (pageHasForm) {
      // Not showing yet, but this may be an SPA that navigates into a real
      // application form without a reload. Watch for that and re-run the gate.
      // Once mounted, ensureMounted() swaps in the fill-oriented observer.
      cleanupObservers = observeFormChanges(
        ctx,
        () => {
          runGate()
            .then((g) => { if (g.show) return ensureMounted(); })
            .catch(() => { /* ignore */ });
        },
        () => {
          runGate()
            .then((g) => {
              if (g.hasDraft) refreshDraftBadge().catch(() => {});
              if (g.show) return ensureMounted();
            })
            .catch(() => { /* ignore */ });
        },
        { maxFormChangeFires: 20 },
      );
    } else {
      cleanupLateFormWatcher = watchForLateForm();
    }

    // ── TRIGGER_FILL listener — always on (even before mount) ──────────────
    const messageListener = (
      message: { type?: string; save?: 'draft' | 'writeback' | 'memory'; url?: string; resumeId?: string },
      _sender: chrome.runtime.MessageSender,
      sendResponse: (response: unknown) => void,
    ): true | void => {
      if (message?.type === 'TRIGGER_FILL') {
        (async () => {
          // Lazy-mount so the user can use the save menu after a popup fill.
          await ensureMounted();
          const result = await handleFill();
          // `items` carries live Element references, which do not survive
          // serialization — send only the counts the popup actually renders.
          sendResponse({
            ok: true,
            data: {
              filled: result.filled,
              uncertain: result.uncertain,
              empty: result.empty,
              unrecognized: result.unrecognized,
            },
          });
        })().catch(() => sendResponse({ ok: false }));
        return true;
      }
      if (message?.type === 'TRIGGER_SAVE') {
        // Same three actions as the toolbar's 💾 menu, reachable from the popup
        // so they do not require the toolbar to be on screen.
        (async () => {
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
        // The saved-pages list offers this door now. The badge is not the only
        // way back into a draft, and it is not the one that waits.
        (async () => {
          const url = normalizeUrlForDraft(window.location.href);
          if (message.url !== url) return { ok: false };
          const res = await chrome.runtime.sendMessage({ type: 'GET_DRAFT', url });
          const snapshot = res?.ok ? (res.data as DraftSnapshot | null) : null;
          if (!snapshot) return { ok: false, msg: t('savedPages.drafts.empty') };
          // Mount first: the restored values are only half the story, and the
          // toolbar is where the user continues from here.
          await ensureMounted();
          const { restored, missing, elements } = restoreFields(document, snapshot.fields);
          paintDraftHighlights(elements);
          return { ok: true, msg: restoredMessage(t, restored, restored + missing) };
        })().then((r) => sendResponse(r)).catch(() => sendResponse({ ok: false }));
        return true;
      }
      if (message?.type === 'GET_VISIBILITY') {
        // The popup is explaining a page it cannot see. Handing over the clause
        // the gate already evaluated keeps one precedence instead of two.
        runGate()
          .then((g) => sendResponse({ ok: true, data: { reason: g.reason } }))
          .catch(() => sendResponse({ ok: false }));
        return true;
      }
      if (message?.type === 'TOGGLE_TOOLBAR') {
        // Summoning shows the controls; it does not fill. Filling stays an
        // explicit click, which also makes the command safe to press twice.
        if (mounted) {
          teardownToolbar();
        } else {
          ensureMounted().catch(() => { /* ignore */ });
        }
        sendResponse({ ok: true });
        return true;
      }
    };
    chrome.runtime.onMessage.addListener(messageListener);

    ctx.onInvalidated(() => {
      cleanupObservers?.();
      cleanupLateFormWatcher?.();
      toolbar?.unmount();
      badge?.unmount();
      for (const p of mountedPickers) { try { p.unmount(); } catch { /* ignore */ } }
      mountedPickers = [];
      chrome.storage.onChanged.removeListener(storageListener);
      chrome.runtime.onMessage.removeListener(messageListener);
    });
  },
});

// ─── Field Highlights ────────────────────────────────────────────────────────

/**
 * Set box-shadow with !important so host-page styles (many job sites use
 * `input { box-shadow: ... !important }` for focus/error states) don't
 * override our status highlights.
 */
function setImportantShadow(el: HTMLElement, shadow: string): void {
  if (shadow) {
    el.style.setProperty('box-shadow', shadow, 'important');
  } else {
    el.style.removeProperty('box-shadow');
  }
}

/**
 * Paint the four states onto the page's own fields.
 *
 * Colour is the *state* and nothing else — the same four values the result
 * bubble and the popup bar use, read from `STATUS_HEX`. Where a value came
 * from (profile, this page's memory, a cross-site answer) is carried as
 * `data-formpilot-source` instead: it used to be purple and pink rings, which
 * made two extra states that no surface names and no legend explains.
 *
 * `unrecognized` gets no ring at all. Those are the search box, the captcha and
 * the consent checkbox — inputs that were never ours — and drawing them in the
 * danger colour made an ordinary page look like it had failed.
 */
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
  // A restored answer is filled — its colour says the state, the source goes in
  // an attribute. The cyan ring was a fifth state nothing else names.
  for (const el of elements) {
    setImportantShadow(el, `0 0 0 2px ${STATUS_HEX.filled}`);
    el.setAttribute('data-formpilot-status', 'filled');
    el.setAttribute('data-formpilot-source', 'draft');
  }
}

// ─── Form Change Observer ────────────────────────────────────────────────────

function observeFormChanges(
  ctx: InstanceType<typeof ContentScriptContext>,
  onFormChange: () => void,
  onUrlChange?: (newUrl: string) => void,
  opts?: { maxFormChangeFires?: number },
): () => void {
  let lastUrl = window.location.href;
  let debounceTimer: ReturnType<typeof setTimeout> | undefined;
  // Bounded because an unmounted gate re-probes on every fire. A page that
  // churns its DOM forever must not keep us probing forever. Reset on URL
  // change, which is the reliable SPA signal.
  const maxFires = opts?.maxFormChangeFires ?? Infinity;
  let fires = 0;

  const mutationObserver = new MutationObserver((mutations) => {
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
      }, 800);
    }
  });

  mutationObserver.observe(document.body, {
    childList: true,
    subtree: true,
  });

  const intervalId = ctx.setInterval(() => {
    const currentUrl = window.location.href;
    if (currentUrl !== lastUrl) {
      lastUrl = currentUrl;
      fires = 0;
      const highlighted = document.querySelectorAll<HTMLElement>(
        '[data-formpilot-status]',
      );
      for (const el of highlighted) {
        el.style.removeProperty('box-shadow');
        el.removeAttribute('data-formpilot-status');
      }
      onUrlChange?.(currentUrl);
      clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        onFormChange();
      }, 800);
    }
  }, 1000);

  return () => {
    mutationObserver.disconnect();
    clearTimeout(debounceTimer);
    clearInterval(intervalId);
  };
}
