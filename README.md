<p align="center">
  <img src="public/icon/128.png" width="80" height="80" alt="FormPilot">
</p>

<h1 align="center">FormPilot</h1>

<p align="center">
  Fill web forms in one click with details saved on your device
</p>

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-green.svg" alt="License: MIT"></a>
  <a href="https://github.com/rockbenben/365opensource"><img src="https://img.shields.io/badge/365%20Open%20Source%20Plan-%23008-1f6feb" alt="365 Open Source Plan #008"></a>
</p>

<p align="center">
  Reuse your answers across registrations, surveys and job applications.
</p>

<p align="center">
  <a href="https://chromewebstore.google.com/detail/formpilot/hhmmkjhbonceogplepkeildfepmcjaah"><b>Chrome Web Store</b></a> &middot;
  <a href="#install">Install</a> &middot;
  <a href="#what-it-does-for-you">What it does</a> &middot;
  <a href="#how-to-use-it">How to use</a> &middot;
  <a href="README.zh.md">中文</a>
</p>

---

## The problem

An event asks for your phone number. An invoice needs your company name. A job application asks for your email again. Why type the same details on every site?

FormPilot can remember answers from a form you’ve filled in or use details you add yourself.

## What it does for you

**Selective fill.** Save contact details and custom answers, then use **Preview and fill** to choose which fields to fill. For job applications, you can also import education, employment and projects from a PDF or Word resume.

**Reuse answers across sites.** Remember a dietary preference on one registration form and reuse it on another. FormPilot can match options by their visible text even when the sites use different internal codes.

**Multi-value fields with a picker.** Got a personal phone and a work phone? A personal email and a school email? FormPilot keeps all of them. A small ▾ appears next to the field so you can switch on the fly. It remembers which one you used where (your work email on Workday, your personal on Lagou).

**Draft save and restore.** Drafts are kept for 30 days per URL. When you reopen a form, autosave pauses until you restore or delete the previous draft. Choose **Restore draft** before you continue typing.

**Works without fighting weird widgets.** Chinese recruiter sites love custom radio libraries (jqradio, iCheck, Select2, wjx). FormPilot clicks the visible widget the way a user would, instead of just stuffing the hidden input. Group headings ("性别", "民族") get resolved even when the site doesn't wire `<label for>` properly.

**Sensitive fields are skipped by default.** FormPilot checks labels and field attributes for ID numbers, verification codes and payment details. Even with filtering off, it skips password inputs and fields marked with password, one-time code or payment card `autocomplete` tokens.

## Install

**[→ Install from the Chrome Web Store](https://chromewebstore.google.com/detail/formpilot/hhmmkjhbonceogplepkeildfepmcjaah)** — one click, auto-updates. This is all most people need.

<details>
<summary>Or build from source</summary>

**Prerequisites:** Node.js 20+, Yarn (Classic)

```bash
yarn install
yarn build
```

### Load into Chrome

1. Open `chrome://extensions`
2. Turn on **Developer mode** (top-right toggle)
3. Click **Load unpacked**, select the `.output/chrome-mv3` folder
4. Pin the icon to your toolbar

That's it. The extension is installed.

</details>

## How to use it

### First time

- **Already filled out a form?** Open the extension on that page and choose **Remember**. If **Import from this page** appears, you can also save recognized details to a profile.
- **Starting from scratch?** Choose **Add my details** or use **Custom Fields** to save answers such as a billing name or seating preference.
- **Have a resume?** Select or drop a PDF, DOCX or DOC file. Review and edit the extracted fields, then choose **Confirm import**. Your new profile becomes active and existing profiles stay intact. See [import limits](docs/resume-import.md).

FormPilot JSON backups restore directly and skip the document preview.

### Fill a web form

1. Click the extension icon and choose **Preview and fill**. On pages with a floating toolbar, you can also click the pencil icon.
2. Compare suggestions with existing values. Fields with existing values, uncertain suggestions and checkboxes start unchecked. Edit any suggestion or enter an answer for a blank field to select it.
3. Confirm to fill only the checked fields. Cancel discards your edits. Neither action changes your saved answers. If the form changes, rescan when prompted.

For familiar forms, choose **Quick fill** or click the toolbar’s lightning button to skip the preview. To replace an existing date in a native input, select it in the preview. Change populated custom date pickers directly on the page.

Filled fields get color-coded so you can see at a glance what's trustworthy:

🟢 filled from your profile &middot; 🟡 uncertain match, worth checking &middot; 🔴 not recognized, fill yourself &middot; 🟣 remembered from last time you were here &middot; 🩷 remembered from some other site &middot; 🩵 restored from a draft

### Change a field match

In **Preview and fill**, click the source name or **Choose match** beside a field. Pick a profile field, a custom field or a remembered answer. For example, match “Notification email” to “Work email”. You can edit the address for this submission. The next fill uses the latest value of “Work email”.

- **Remember · This site** applies the correction to matching forms on the current site by default.
- **Just this once** leaves existing rules unchanged.
- **Remember · Similar forms across sites** allows reuse on another site when the label, control type and surrounding fields match. A single field alone cannot trigger cross-site reuse.

When a suggestion is correct, select **Remember · This site** directly in the preview. For repeated labels, the extension can use distinct purpose markers such as `business_email` and `backup_email` to recognize fields after reordering. Future fills read the latest profile values.

Only checked fields that were filled successfully create rules. Indistinguishable duplicate fields allow one-time changes only. **Forget match** immediately removes the rule and restores the previous suggestion, keeping edits on other rows. If a source disappears, the preview leaves that field blank.

Open **Matches** to search by site, form field or source, or filter by scope. Choose **Edit** to change the source or scope for the next fill. Deleting a match keeps the underlying data. Older matches have only a field signature. FormPilot adds the field name when available after a successful fill on the original form.

Select individual matches or **Select all results** to enable, disable or delete them together. Changing filters clears the selection. Disabled matches are skipped in both preview and direct fill. Other suggestions can still apply. Review the selected matches before confirming deletion.

Filter by issue for a suggested fix. Select a warning on a row to compare related matches or replace a missing source.

- **Possible duplicates** use the same source for the same field on similar forms. Check the sites and disable redundant matches.
- **Possible conflicts** use different sources for overlapping forms. Align their sources, restrict a match to its own site, or disable one.
- **Missing source** means a reference is unavailable or empty. When a replacement is suggested, select it and save to apply the change.

Checks compare enabled matches across the profile even when a search hides some rows. Disabled matches are still checked for missing sources. JSON backups retain the enabled state. Older matches default to enabled.

### Merge and repair matches

Select matches to work on, or leave them unchecked to use the current results. Review the proposed changes and uncheck any you want to skip before applying them.

- **Merge duplicates** groups matches that share a source. Each form keeps its original site, field signature and scope. Expand the merged entry to see its forms, or search by any original site or field name. Changing or forgetting a match in the fill preview affects only the matched form.
- **Repair matches** prioritizes available sources. It proposes limiting cross-site matches to their original sites or disabling competing matches on the same site. If both matches in an isolated pair have valid sources and are selected, you can choose which to keep. Pick replacement sources for missing references in the preview.
- **Undo last repair** restores the most recent merge or repair for this profile, even after reloading. After another edit, find earlier repairs in the history.

### Review changes and restore a version

Open **Matches → Change history** and select a version to compare form fields, sites, sources, scope and enabled status. Matches saved without a profile have a separate history.

- Open **Notes and tags** to describe a version. Search notes or click a tag to filter. Each version supports a 1,000-character note and up to 10 tags of 24 characters each. Editing annotations does not create a rule change.
- **Favorite** makes versions easy to find. Select **Keep forever** separately to protect important versions from automatic cleanup. Archived snapshots can still be viewed, compared and restored. Removing protection makes older versions eligible for cleanup.
- Filter by operation, keyword and local date range, including both boundary dates. Entries with no timestamp appear only when both dates are blank. Separate search terms with spaces to match fields, sites or sources on either side of a change.
- **Bulk actions** let you add or remove tags, favorites and permanent protection for selected versions in the filtered results. Expand the affected fields to check sites and sources.
- **Clean up history** skips the current version and permanently protected versions. Favorites alone are eligible for deletion. Select versions, open **Preview cleanup**, adjust the selection and confirm **Delete selected versions**. Deletion is permanent. Current matches stay unchanged. Entries whose predecessor was deleted remain available as snapshots for comparison and restoration.
- **Compare versions** lets you choose any two retained versions. Swap them to reverse the comparison. Leaving comparison mode preserves your filters.
- **Choose matches to restore** compares the current matches with the target version. Check the edits, additions or removals you want, review the preview and select **Restore selected**. Related merges and splits stay together. Unchecked matches are preserved.
- **Undo this change** reverses one operation and preserves later edits to unrelated matches. This option is disabled if the same matches changed again.
- **Restore this version** replaces all matches in the selected profile. Profile data and saved answers stay unchanged. A missing source may still need repair.
- Restores and undos preview the difference from the current matches. Confirming creates a new version that you can undo. If the matches change during review, reopen the preview.

Local history retains up to 50 changes per profile plus a starting version and protected snapshots. Above 512 KiB, older records are pruned while keeping the latest change and its previous state. Existing matches become the starting point on upgrade. A valid undo record from the previous release remains available.

Each profile keeps up to 250 form targets locally, including those in merged matches. If any version has a note, tag, favorite or permanent retention mark, both profile and full JSON backups include the entire retained history for that profile. Review old matches and notes before sharing. Unmarked profiles export only current matches. Deleting a profile removes its matches and history. A profile JSON export includes its matches. Importing creates a separate profile and leaves existing matches intact. Matches reference their sources. To transfer saved answers and matches created without a profile as well, choose **Export all data** in Settings. Local matches take priority if unassigned matches conflict. If unassigned history already exists locally, marked versions are merged as separate snapshots.

### Save, remember, restore

After typing or correcting an answer, click **Review and save** in the toolbar. Check the values, deselect anything you want to omit and click **Save selected**. No profile is required. Turn off **Autofill empty fields on this site next time** to save without automatic filling.

On return visits with the same profile, FormPilot matches field names and surrounding fields on the same origin. It skips populated, focused, manually cleared, sensitive and ambiguous fields. Native inputs, text areas and single-select menus are supported. Edit and confirm again to update an answer. Disable or delete the matching rule to stop reuse. Autofill permission stays on this device.

The automatic draft setting works independently. Showing the toolbar solely to review edits does not start automatic draft storage.

### Reuse answers across sites

In **Review and save**, select **Allow similar forms on other sites to use the selected answers**. Select only information you are comfortable sharing with other websites. Existing site-only answers stay local to their original site until you edit and approve them again.

Cross-site autofill requires an HTTPS destination, a matching field label, at least two other matching labels, at least 75% form overlap and one distinct usable answer. Identical values are grouped. For ambiguous matches, click **Choose answers** to inspect the source sites, choose a value or skip a field. Leave **Remember my choices on this site and autofill next time** checked to save a site-specific rule for each successful fill. Uncheck it for one-time use.

When you remember a choice or confirm a matching manual entry with autofill enabled, an answer already approved for cross-site use can learn up to five form layouts on this device. Each layout is matched separately and stores field signatures only. One-time choices, skipped fields and automatic fills teach nothing. Turning off sharing clears the learned layouts for that answer.

In the fill preview and **Choose answers**, each field shows a confidence level and the basis for the match. Cross-site matches can show the source site, number of other matching labels and form overlap. Overlap describes the similarity of the forms. It does not estimate the probability of a correct answer.

After changing or clearing a filled field, open **Review and save** to compare each correction with the original value. Changes default to the current site. Confirming a clear blocks that field across forms on this site for the current profile. The original answer stays available elsewhere. Remove the restriction in **Autofill settings** to resume filling. Cancel to leave saved settings unchanged.

Click the bolt or arrow beside a field to inspect approved answers, their origins and match confidence. Choose a replacement or select **Edit on page**. If the field or answer changes while the menu is open, the extension stops the switch. Use **Review and save** to remember your correction.

The toolbar undo button restores the last automatic or one-click fill in supported native inputs, text areas and single-select menus. It preserves manual edits, clears, answers you chose and values changed by the page. Saved answers remain intact.

Open the toolbar’s fill results to review fields by form. Filter for blank fields, uncertain matches or failed writes. Select a field name to locate it or the pencil to review candidates and edit the field on the page.

Check individual fields or a form heading to select its visible, reversible fields, then undo the selection. Changing filters clears the selection. You can still undo the remaining fields later.

Choose **Batch retry** to select blank, uncertain or failed fields across forms, or open a single field’s recommendations. Review the source and confidence, choose between competing answers or enter your own. A label-only match requires an explicit choice. Retry skips fields that gained content during review. By default, successful corrections are remembered for this site. Uncheck that option for a one-time retry.

Retry also supports custom menus, radio groups, checkboxes, date pickers and cascading selectors with readable selection states. Choose an available option or type the full label for a dynamic menu. Use `2027-04-15` for a date and `Region / City` for a path. Select **Yes** explicitly for a checkbox. Consent controls are excluded from retry.

Existing selections are preserved across the entire radio group or picker. Only verified writes are remembered. If a date is ambiguous, options have identical labels or the page does not show the result, locate the control and choose manually.

Use the toolbar to undo the current fill, or select fields or groups in the results panel and choose **Undo selected**. Manual edits and saved answers are preserved. The extension checks each widget before and after restoring it. If the page lacks a safe clear action, changes the control or rejects the reset, filter by **Cannot undo safely** and click the field name to inspect it.

Open **Details** to compare the original, filled and current values and see recovery advice. Choose **Review undo** to check multiple fields together. Once a control loads or its clear button appears, choose **Recheck**. Select eligible fields individually or by form, then choose **Retry undo**. Rechecking clears the selection. Each field is checked again before restoring it. Changed values are preserved and unreadable values appear as unavailable.

After a refresh or a form update, choose **Review previous fill** in the toolbar. Compare the values, identify the original field when prompted and select only the changes to undo. If fields are still loading, choose **Recheck**. Matching alone does not write anything to the page. Manual edits and clears are protected.

For multi-step forms, **Review previous fill** groups records by step. FormPilot recognizes step indicators, numbered step URLs and navigation such as **Next** within one site. Expand another step to review its original and filled values. Return to that step on the website to check the live values and undo selected fields. Identically named fields on other steps stay separate.

Choose **Review before submitting** to see progress across visited steps, missing required fields, invalid values and failed fills. Optional blanks count toward the total but do not raise an issue. The current step shows live values. Other steps show their last checked status. Progress snapshots exclude answer values. Select **Go to field** to return and correct a field on the website. Save any changes before leaving. If the website does not provide a direct route, return using its own controls. Use **Recheck** to refresh the review. The extension never submits the form.

Open **Fix multiple fields** to choose suggested answers or enter your own for missing required fields, invalid values and failed fills. Select fields, review the changes by step and confirm. Locate manually edited or cleared fields to correct them yourself.

FormPilot tries the current step immediately and checks the result. Confirmed answers for other steps stay in extension session storage for up to 30 minutes. When you return, FormPilot verifies the field, recommendation and current value before filling. It preserves existing content unless you explicitly approved replacing an invalid value that is still unchanged. You can edit or cancel pending answers in the same panel. Closing the tab clears them. Corrections do not update your profile.

Recovery is available for up to 30 minutes in the same tab, origin and profile. Each record is matched only on its original URL and step. The extension uses browser session storage for supported fields’ original and filled values, matching information and edit flags. It does not save subsequent edits as part of the recovery record. Closing the tab clears its records.

### Manage autofill

Open **Autofill settings** from the matching rules or saved answers page. Search by site, field or value, select individual answers or all visible results and review the values before enabling cross-site reuse. Turning sharing off keeps the original site's answer. Older choices lack a separate marker. Find and edit them by site in the full list.

In **Sites and fields**, enter a site and set its default or choose a recognized field for an exception. For example, ask by default, autofill the invoice name and block the attendee count. Sites are matched by protocol, host and port. Removing an exception restores the site default. Automatic mode still requires permission and a reliable match. Settings and permissions are local to the current profile.

### Match previously saved answers

Open **Autofill settings** and review the suggested matches. Select clear matches in bulk, change individual fields or type a custom field name. Choose a value when there are several candidates. Supply the original site if it is missing. Resolve conflicts by changing the target or deselecting a row.

Review the selected answers, sites and fields before confirming. Approval creates independent copies and rules, preserving original answers and existing rules. Matches based on a label alone require confirmation on other sites. You can turn off cross-site reuse later in the saved answers list.

### Multi-value fields (phone / email / anything you've answered more than one way)

When a field has more than one possible answer (your personal phone and your work phone), a small `▾` shows up next to it. Click to pick. The first time you pick a different one on a new domain, it asks "Remember on workday.com?" — say yes, and every future fill on that domain uses that choice.

You manage all your candidates in **Dashboard → Basic Info** (phone / email) and **Dashboard → Saved Pages → Form Records** (everything else you've remembered). Add, edit, rename, delete, pin a default.

### Languages

The interface ships in 18 languages — English, 简体中文, 繁體中文, 日本語, 한국어, Bahasa Indonesia, Español, Português (Brasil), Italiano, Français, Deutsch, Polski, Русский, Türkçe, Tiếng Việt, العربية, हिन्दी and ไทย — the same set as the store listing. Switch under **Settings → Language**. Each entry is written in its own script, so the picker stays usable to someone who can't read the language you're currently in, and Arabic flips the layout to RTL.

There are two separate locale sets, and they serve different surfaces:

| Where                      | What it localizes                                    | Mechanism                                    |
| -------------------------- | ---------------------------------------------------- | -------------------------------------------- |
| `lib/i18n/*.ts`            | Everything inside the popup, dashboard and toolbar   | `t()` lookup, chosen at runtime in Settings  |
| `public/_locales/<code>/`  | The extension name, description and shortcut listing | Chrome's `__MSG_*__` manifest localization   |

Both ship all 18 locales. The second one is what `chrome://extensions` shows *before* you ever open the popup, so it's the only thing a user sees in their own language at install time — and Chrome does not fall back per key: a locale directory missing a placeholder the manifest references stops the extension loading entirely. `tests/lib/i18n/manifest-locales.test.ts` pins the two sets together and re-checks Chrome's 132-character description limit (English sits at 131, so there is no room to add a sentence without cutting one).

## Develop

```bash
yarn dev              # HMR dev build, auto-reloads the extension
yarn test             # run the unit test suite (Vitest)
yarn test:watch
yarn build            # production build to .output/chrome-mv3
yarn zip              # package .output/formpilot-<version>-chrome.zip
yarn build:elsewhere  # build + zip via a temp volume, then copy into .output/
yarn verify           # typecheck + test + build, in that order
```

`build` and `zip` end with `scripts/check-build.mjs`, which fails the command if
the output is missing anything `manifest.json` points at. Worth having: `wxt
build` exits 0 even when it writes no bundles at all, and the only sign is a
`WARN` line about a few files it could not stat.

Why that happens is worth knowing, because the workaround is one command. `wxt
build` finishes by calling `removeEmptyDirs()`, and that helper decides whether a
directory is still in use by calling `rmdir` and treating `ENOTEMPTY` as "leave it
alone". On a volume that implements "remove directory" as a recursive delete, the
throw never comes, so the build wipes its own output. If that is your machine,
`yarn build:elsewhere` builds into `os.tmpdir()`, runs the gate, then copies the
result into `.output/` — the deletion happens *during* the build, so writing files
in afterwards is safe, and the gate is re-run on the copy to prove it.

## What's under the hood

**Matching order.** Saved corrections take priority. Without an applicable correction, FormPilot tries these sources in order.

| Layer                      | What it knows                                                 | Scope                           |
| -------------------------- | ------------------------------------------------------------- | ------------------------------- |
| **1. Platform Adapter**    | Hard-coded rules for known sites (Moka, Workday…)             | Per-platform                    |
| **2. Heuristic + Profile** | Pattern matching on label / name / placeholder → your profile | Your profile data               |
| **3. Page Memory**         | Snapshot of exactly this URL                                  | This URL only                   |
| **4. Form Entries**        | Cross-URL match by question signature                         | Any site with the same question |

**Storage lives on your machine.** Everything is in `chrome.storage.local` — no cloud, no network calls, nothing leaves your browser. The extension asks for `storage` and `activeTab` only, with no host permissions, so installing it does not prompt to "read your data on all websites".

**Shadow-DOM isolation.** All in-page UI (toolbar, draft badge, candidate picker) is mounted inside shadow roots, so host-page CSS never touches it and the extension's styles never touch the host page.

**SPA-aware.** `MutationObserver` + URL polling catches multi-page forms. When the page swaps sub-routes, the engine re-scans.

For the full architecture and storage layout, see [Architecture](#architecture) below. For contributing a platform adapter, see [Adding a Platform Adapter](#adding-a-platform-adapter).

## Architecture

```text
┌─ Popup ─────────────────────────────────────────────────┐
│  Active profile, Fill button, Open Dashboard            │
└──────────────┬──────────────────────────────────────────┘
               │ chrome.tabs.sendMessage
┌─ Content Script (per page) ─────────────────────────────┐
│                                                         │
│  Floating Toolbar: [⚡ Fill] [3/8] [💾 Save]            │
│                          └─ Save Draft / Save to Profile│
│                             Remember This Page          │
│                                                         │
│  Draft Badge (top-right, appears if draft exists)       │
│  [Restore] [Restore+Fill] [Ignore] [Delete]             │
│                                                         │
│  Candidate Picker (▾ next to multi-value fields)        │
│  Pick a candidate · pin · delete · open Dashboard       │
│                                                         │
│  Cascade Engine: Adapter → Heuristic+Profile → Memory   │
│                  → Form Entries (cross-URL)             │
│                                                         │
│  Highlights mark the source of each fill                │
│  Widget-proxy click-through for jqradio / iCheck / wjx  │
│  Auto-refill on SPA navigation                          │
└──────────────┬──────────────────────────────────────────┘
               │ chrome.runtime.sendMessage
┌─ Background Service Worker ─────────────────────────────┐
│  Resume / Settings CRUD · Drafts · Page Memory          │
│  Form Entries (candidates + pin + domain prefs)         │
│  Profile Candidates (basic.phone / email multi-value)   │
│  Writeback (saves page values back to your profile)     │
└──────────────┬──────────────────────────────────────────┘
               │ chrome.storage.local
┌─ Storage ───────────────────────────────────────────────┐
│  formpilot:resumes            Your profiles             │
│  formpilot:activeResumeId     Which one is active       │
│  formpilot:settings           Toolbar pos, allowed sites│
│  formpilot:drafts             Per-URL snapshots (30d)   │
│  formpilot:pageMemory         Per-URL remembered fills  │
│  formpilot:formEntries        Cross-URL candidate lists │
│  formpilot:fieldDomainPrefs   Per-sig domain overrides  │
│  formpilot:fieldMappings:*    Profile field matches     │
│  formpilot:profileDomainPrefs Per-resume profile prefs  │
└─────────────────────────────────────────────────────────┘
```

## Adding a Platform Adapter

If a site has a standard widget library (ATS platforms usually do), you can hard-code fast rules for it. Put a file at `lib/engine/adapters/my-platform.ts`:

```typescript
import type { PlatformAdapter, FieldMapping, InputType } from "./types";
import { fillElement } from "@/lib/engine/heuristic/fillers";

export const myPlatformAdapter: PlatformAdapter = {
  id: "my-platform",
  matchUrl: /my-platform\.com/i,
  version: "1.0.0",

  scan(doc: Document): FieldMapping[] {
    // Query form groups, extract labels, map to resume paths
  },

  async fill(element: Element, value: string, fieldType: InputType): Promise<boolean> {
    return fillElement(element, value, fieldType);
  },
};
```

Register it in `lib/engine/adapters/registry.ts`. No domain whitelist to update — the toolbar auto-activates wherever the resume-field probe recognizes an application form. Users can still force it on or off per site from Settings.

## About the 365 Open Source Plan

Project **#008** of the [365 Open Source Plan](https://github.com/rockbenben/365opensource) — one person + AI, 300+ open-source projects in a year. [Submit your idea →](https://365.aishort.top/) · [Discord](https://discord.gg/PZTQfJ4GjX) · [Telegram](https://t.me/aishort_top)
