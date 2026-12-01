// entrypoints/background.ts
export default defineBackground(() => {
  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    handleMessage(message).then(sendResponse);
    return true;
  });

  chrome.commands?.onCommand.addListener(async (command) => {
    if (command !== 'toggle-toolbar') return;
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (tab?.id == null) return;
    // Pages with no content script (chrome://, the Web Store) reject here.
    // Nothing to do and nothing worth surfacing.
    chrome.tabs.sendMessage(tab.id, { type: 'TOGGLE_TOOLBAR' }).catch(() => {});
  });
});

async function handleMessage(message: { type: string; [key: string]: unknown }) {
  // getActiveResumeId was missing from this list while nine handlers below
  // called it, so it resolved as a free global and every one of them threw
  // ReferenceError. handleMessage(...).then(sendResponse) never fires on a
  // rejection, so the port just closed: the caller's sendMessage resolved to
  // undefined and the UI treated it as "nothing came back". Adding a phone
  // number in the Dashboard, pinning one, writing a page back to the profile
  // and every per-domain candidate preference had been silently doing nothing.
  const { getResume, updateResume, resolveActiveResume, getActiveResumeId } =
    await import('@/lib/storage/resume-store');
  const { getSettings, updateSettings } = await import('@/lib/storage/settings-store');
  const draftStore = await import('@/lib/storage/draft-store');
  const memStore = await import('@/lib/storage/page-memory-store');
  const formStore = await import('@/lib/storage/form-store');
  const { applyWriteback } = await import('@/lib/capture/writeback');

  switch (message.type) {
    // Just a boolean for the visibility gate. The gate runs on every page load
    // and only needs to know whether a fill could produce anything, so it must
    // not ship a whole profile across the boundary to find that out.
    case 'HAS_PROFILE_DATA': {
      const { countFields } = await import('@/lib/storage/resume-utils');
      const active = await resolveActiveResume();
      return { ok: true, data: active ? countFields(active).filled > 0 : false };
    }

    case 'GET_ACTIVE_RESUME':
      return { ok: true, data: await resolveActiveResume() };

    // Single round-trip used by content.ts::handleFill. Folds what would
    // otherwise be 3 separate chrome.runtime.sendMessage calls
    // (GET_ACTIVE_RESUME, GET_PAGE_MEMORY, GET_FORM_ENTRIES) into one.
    case 'GET_FILL_CONTEXT': {
      const { memoryUrl, pageDomain } = (message as unknown) as {
        memoryUrl?: string;
        pageDomain?: string;
      };
      const domainPrefsStore = await import('@/lib/storage/domain-prefs-store');
      const profileDomainPrefsStore = await import('@/lib/storage/profile-domain-prefs-store');
      // Resolve first — the per-resume domain prefs are keyed by the id this
      // returns, and it repairs an absent/dangling selection rather than
      // handing the fill an empty profile.
      const resume = await resolveActiveResume();
      const id = resume?.meta.id ?? null;
      const [memory, formEntries, domainPrefs, profileDomainPrefs] = await Promise.all([
        memoryUrl ? memStore.getPageMemory(memoryUrl) : Promise.resolve([]),
        formStore.listFormEntries(),
        domainPrefsStore.listFieldDomainPrefs(),
        id ? profileDomainPrefsStore.listForResume(id) : Promise.resolve({}),
      ]);
      return {
        ok: true,
        data: {
          resume, memory, formEntries, domainPrefs,
          currentDomain: pageDomain ?? '',
          profileDomainPrefs,
        },
      };
    }
    case 'GET_SETTINGS':
      return { ok: true, data: await getSettings() };
    case 'SAVE_TOOLBAR_POSITION': {
      const position = message.position as { x: number; y: number };
      await updateSettings({ toolbarPosition: position });
      return { ok: true, data: null };
    }
    case 'SET_SITE_OVERRIDE': {
      const { domain, value } = (message as unknown) as {
        domain?: string;
        value?: 'always' | 'never' | null;
      };
      if (!domain) return { ok: false, data: null };
      const current = await getSettings();
      const next = { ...current.siteOverrides };
      if (value === null || value === undefined) delete next[domain];
      else next[domain] = value;
      await updateSettings({ siteOverrides: next });
      return { ok: true, data: null };
    }

    // ── Drafts ───────────────────────────────────────────────────────────
    case 'SAVE_DRAFT': {
      const { url, fields } = (message as unknown) as { url: string; fields: unknown };
      try {
        await draftStore.saveDraft(url, fields as never);
        return { ok: true };
      } catch (err) {
        return { ok: false, error: String(err) };
      }
    }
    case 'GET_DRAFT': {
      const { url } = (message as unknown) as { url: string };
      return { ok: true, data: await draftStore.getDraft(url) };
    }
    case 'DELETE_DRAFT': {
      const { url } = (message as unknown) as { url: string };
      await draftStore.deleteDraft(url);
      return { ok: true };
    }
    case 'LIST_DRAFTS':
      return { ok: true, data: await draftStore.listDrafts() };

    // ── Page Memory (also fans out to the cross-URL form-entry store) ────
    case 'SAVE_PAGE_MEMORY': {
      const { url, fields } = (message as unknown) as {
        url: string;
        fields: Parameters<typeof memStore.savePageMemory>[1];
      };
      try {
        const saved = await memStore.savePageMemory(url, fields);
        // Mirror to the cross-URL form store so the same field on another
        // site can be auto-filled without a per-URL memory entry.
        await formStore.saveFormEntries(fields, url);
        return { ok: true, data: { saved } };
      } catch (err) {
        return { ok: false, error: String(err) };
      }
    }
    case 'GET_PAGE_MEMORY': {
      const { url } = (message as unknown) as { url: string };
      return { ok: true, data: await memStore.getPageMemory(url) };
    }
    case 'DELETE_PAGE_MEMORY': {
      const { url } = (message as unknown) as { url: string };
      await memStore.deletePageMemory(url);
      return { ok: true };
    }
    case 'LIST_PAGE_MEMORY':
      return { ok: true, data: await memStore.listPageMemory() };

    // ── Cross-URL form entries (signature-keyed) ─────────────────────────
    case 'GET_FORM_ENTRIES':
      return { ok: true, data: await formStore.listFormEntries() };
    case 'LIST_FORM_ENTRIES':
      return { ok: true, data: await formStore.listFormEntries() };
    case 'DELETE_FORM_ENTRY': {
      const { signature } = (message as unknown) as { signature: string };
      await formStore.deleteFormEntry(signature);
      return { ok: true };
    }
    case 'CLEAR_FORM_ENTRIES':
      await formStore.clearAllFormEntries();
      return { ok: true };

    case 'DELETE_FORM_CANDIDATE': {
      const { signature, candidateId } = (message as unknown) as {
        signature: string;
        candidateId: string;
      };
      await formStore.deleteCandidate(signature, candidateId);
      return { ok: true };
    }
    case 'UPDATE_FORM_CANDIDATE': {
      const { signature, candidateId, value, displayValue } = (message as unknown) as {
        signature: string;
        candidateId: string;
        value: string;
        displayValue?: string;
      };
      await formStore.updateCandidate(signature, candidateId, value, displayValue);
      return { ok: true };
    }
    case 'ADD_FORM_CANDIDATE': {
      const { signature, value, displayValue } = (message as unknown) as {
        signature: string;
        value: string;
        displayValue?: string;
      };
      const newId = await formStore.addCandidate(signature, value, displayValue);
      return { ok: true, data: { id: newId } };
    }
    case 'SET_FORM_PIN': {
      const { signature, candidateId } = (message as unknown) as {
        signature: string;
        candidateId: string | null;
      };
      await formStore.setFormPin(signature, candidateId);
      return { ok: true };
    }
    case 'BUMP_FORM_HIT': {
      const { signature, candidateId, sourceUrl } = (message as unknown) as {
        signature: string;
        candidateId: string;
        sourceUrl: string;
      };
      await formStore.bumpCandidateHit(signature, candidateId, sourceUrl);
      return { ok: true };
    }
    case 'LIST_DOMAIN_PREFS': {
      const domainPrefsStore = await import('@/lib/storage/domain-prefs-store');
      return { ok: true, data: await domainPrefsStore.listFieldDomainPrefs() };
    }
    case 'SET_DOMAIN_PREF': {
      const { signature, domain, candidateId } = (message as unknown) as {
        signature: string;
        domain: string;
        candidateId: string;
      };
      const domainPrefsStore = await import('@/lib/storage/domain-prefs-store');
      await domainPrefsStore.setDomainPref(signature, domain, candidateId);
      return { ok: true };
    }
    case 'CLEAR_DOMAIN_PREF': {
      const { signature, domain } = (message as unknown) as {
        signature: string;
        domain: string;
      };
      const domainPrefsStore = await import('@/lib/storage/domain-prefs-store');
      await domainPrefsStore.clearDomainPref(signature, domain);
      return { ok: true };
    }

    // ── Write-back to resume ─────────────────────────────────────────────
    case 'WRITE_BACK_TO_RESUME': {
      const { resumeId: id } = message;
      if (typeof id !== 'string' || !id) return { ok: false, error: 'missing resume id' };
      const pairs = message.pairs as { resumePath: string; value: string }[];
      const sourceUrl = typeof message.sourceUrl === 'string' ? message.sourceUrl : '';
      const resume = await getResume(id);
      if (!resume) return { ok: false, error: 'resume not found' };

      // Split pairs: profile multi-value paths go through upsertProfileCandidate,
      // everything else through the legacy applyWriteback.
      //
      // Order matters: legacy writeback MUST run first. applyWriteback operates on a
      // snapshot of `resume` taken above, then writes the whole `basic` sub-record
      // back via updateResume. If we ran profile upserts first, their mutations to
      // basic.phone/basic.email would be clobbered when legacy writeback writes its
      // stale snapshot. Running legacy first, then profile upserts (which re-read
      // resume from storage inside), avoids the lost-update race.
      const profilePaths = new Set(['basic.phone', 'basic.email']);
      const profilePairs = pairs.filter((p) => profilePaths.has(p.resumePath));
      const legacyPairs = pairs.filter((p) => !profilePaths.has(p.resumePath));

      if (legacyPairs.length > 0) {
        const updated = applyWriteback(resume, legacyPairs);
        const { meta: _m, ...patch } = updated;
        await updateResume(id, patch);
      }

      if (profilePairs.length > 0) {
        const { upsertProfileCandidate } = await import('@/lib/storage/profile-candidates');
        for (const { resumePath, value } of profilePairs) {
          if (!value) continue;
          await upsertProfileCandidate(
            id,
            resumePath as 'basic.phone' | 'basic.email',
            value,
            sourceUrl,
          );
        }
      }

      return { ok: true, data: { updated: pairs.length, name: resume.meta.name } };
    }

    case 'BUMP_PROFILE_HIT': {
      const { resumePath, candidateId, sourceUrl } = (message as unknown) as {
        resumePath: 'basic.phone' | 'basic.email';
        candidateId: string;
        sourceUrl: string;
      };
      const id = await getActiveResumeId();
      if (!id) return { ok: false, error: 'no active resume' };
      const { bumpProfileCandidateHit } = await import('@/lib/storage/profile-candidates');
      await bumpProfileCandidateHit(id, resumePath, candidateId, sourceUrl);
      return { ok: true };
    }
    case 'SET_PROFILE_PIN': {
      const { resumePath, candidateId } = (message as unknown) as {
        resumePath: 'basic.phone' | 'basic.email';
        candidateId: string | null;
      };
      const id = await getActiveResumeId();
      if (!id) return { ok: false, error: 'no active resume' };
      const { setProfilePin } = await import('@/lib/storage/profile-candidates');
      await setProfilePin(id, resumePath, candidateId);
      return { ok: true };
    }
    case 'ADD_PROFILE_CANDIDATE': {
      const { resumePath, value, label } = (message as unknown) as {
        resumePath: 'basic.phone' | 'basic.email';
        value: string;
        label: string;
      };
      const id = await getActiveResumeId();
      if (!id) return { ok: false, error: 'no active resume' };
      const { addProfileCandidate } = await import('@/lib/storage/profile-candidates');
      const newId = await addProfileCandidate(id, resumePath, value, label);
      return { ok: true, data: { id: newId } };
    }
    case 'UPDATE_PROFILE_CANDIDATE': {
      const { resumePath, candidateId, value, label } = (message as unknown) as {
        resumePath: 'basic.phone' | 'basic.email';
        candidateId: string;
        value: string;
        label: string;
      };
      const id = await getActiveResumeId();
      if (!id) return { ok: false, error: 'no active resume' };
      const { updateProfileCandidate } = await import('@/lib/storage/profile-candidates');
      await updateProfileCandidate(id, resumePath, candidateId, value, label);
      return { ok: true };
    }
    case 'DELETE_PROFILE_CANDIDATE': {
      const { resumePath, candidateId } = (message as unknown) as {
        resumePath: 'basic.phone' | 'basic.email';
        candidateId: string;
      };
      const id = await getActiveResumeId();
      if (!id) return { ok: false, error: 'no active resume' };
      const { deleteProfileCandidate } = await import('@/lib/storage/profile-candidates');
      await deleteProfileCandidate(id, resumePath, candidateId);
      return { ok: true };
    }
    case 'SET_PROFILE_DOMAIN_PREF': {
      const { resumePath, domain, candidateId } = (message as unknown) as {
        resumePath: 'basic.phone' | 'basic.email';
        domain: string;
        candidateId: string;
      };
      const id = await getActiveResumeId();
      if (!id) return { ok: false, error: 'no active resume' };
      const { setProfileDomainPref } = await import('@/lib/storage/profile-domain-prefs-store');
      await setProfileDomainPref(id, resumePath, domain, candidateId);
      return { ok: true };
    }
    case 'CLEAR_PROFILE_DOMAIN_PREF': {
      const { resumePath, domain } = (message as unknown) as {
        resumePath: 'basic.phone' | 'basic.email';
        domain: string;
      };
      const id = await getActiveResumeId();
      if (!id) return { ok: false, error: 'no active resume' };
      const { clearProfileDomainPref } = await import('@/lib/storage/profile-domain-prefs-store');
      await clearProfileDomainPref(id, resumePath, domain);
      return { ok: true };
    }
    case 'LIST_PROFILE_DOMAIN_PREFS': {
      const id = await getActiveResumeId();
      if (!id) return { ok: true, data: {} };
      const { listForResume } = await import('@/lib/storage/profile-domain-prefs-store');
      return { ok: true, data: await listForResume(id) };
    }

    default:
      return { ok: false, error: `Unknown message type: ${message.type}` };
  }
}
