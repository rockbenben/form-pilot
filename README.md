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

**Draft save and restore.** Half-filled a long application, got interrupted? 💾 → Save Draft. Come back tomorrow, restore in one click. Per-URL, 30-day keep.

**Works without fighting weird widgets.** Chinese recruiter sites love custom radio libraries (jqradio, iCheck, Select2, wjx). FormPilot clicks the visible widget the way a user would, instead of just stuffing the hidden input. Group headings ("性别", "民族") get resolved even when the site doesn't wire `<label for>` properly.

**Sensitive fields stay untouched.** ID numbers, captchas, passwords, bank cards are skipped by default. You opt in per-site if you want those saved.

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

For familiar forms, choose **Quick fill** or click the toolbar’s lightning button to skip the preview. This may replace existing values.

Filled fields get color-coded so you can see at a glance what's trustworthy:

🟢 filled from your profile &middot; 🟡 uncertain match, worth checking &middot; 🔴 not recognized, fill yourself &middot; 🟣 remembered from last time you were here &middot; 🩷 remembered from some other site &middot; 🩵 restored from a draft

### Save, remember, restore

FormPilot has a `💾` button in the floating toolbar with three modes:

- **📝 Save Draft** — snapshots the whole page. Come back to the same URL any day in the next 30, click the badge, everything's back.
- **↩️ Save to Profile** — pushes your manual corrections back into your profile, so next time it fills correctly everywhere.
- **🧠 Remember This Page** — learns the answers. The same URL fills automatically next time. The same _questions_ on any other site also fill ("民族" on a new recruiter you've never used before).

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

**Four-phase fill cascade.** Each field tries layers in order until one fills it:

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
