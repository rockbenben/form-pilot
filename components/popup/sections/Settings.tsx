import React, { useEffect, useState } from 'react';
import type { Settings } from '@/lib/storage/types';
import { getSettings, updateSettings } from '@/lib/storage/settings-store';
import { useI18n, LOCALES, type Locale } from '@/lib/i18n';
import { STATUS_COLORS } from '@/lib/ui/field-status';

/**
 * A titled group of related controls.
 *
 * The panel used to run everything under one 「保存/恢复」 heading, including
 * the trigger mode and the site rules, neither of which is about saving. Each
 * group now says what it actually governs.
 */
function Group({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="border-t border-line pt-5">
      <h3 className="fp-caps mb-3">
        {title}
      </h3>
      {children}
    </section>
  );
}

export default function SettingsSection() {
  const { t, locale, setLocale } = useI18n();
  const [settings, setSettings] = useState<Settings | null>(null);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    getSettings().then(setSettings);
  }, []);

  const handleChange = async (patch: Partial<Settings>) => {
    if (!settings) return;
    const next = { ...settings, ...patch };
    setSettings(next);
    setSaving(true);
    try {
      await updateSettings(patch);
      setSaved(true);
      setTimeout(() => setSaved(false), 1500);
    } finally {
      setSaving(false);
    }
  };

  // Routed through the background's SET_SITE_OVERRIDE handler (a fresh
  // read-modify-write) rather than a client-held full-map replacement — this
  // panel fetches settings once on mount and never refreshes, so writing a
  // locally-computed siteOverrides object would silently drop any rule
  // another tab (toolbar "Never on this site", popup Undo) wrote after this
  // panel's initial load. Refresh from storage afterward to reflect the
  // merged result, including anything else that changed concurrently.
  const handleRemoveOverride = async (domain: string) => {
    setSaving(true);
    try {
      await chrome.runtime.sendMessage({ type: 'SET_SITE_OVERRIDE', domain, value: null });
    } catch { /* ignore */ }
    try {
      const fresh = await getSettings();
      setSettings(fresh);
      setSaved(true);
      setTimeout(() => setSaved(false), 1500);
    } finally {
      setSaving(false);
    }
  };

  if (!settings) {
    return <p className="text-sm text-ink2">{t('settings.loading')}</p>;
  }

  const overrides = Object.entries(settings.siteOverrides);

  return (
    // Capped rather than stretched: these are short controls, and a 1500px-wide
    // row of them puts the label and its control at opposite ends of the screen.
    <div className="max-w-xl flex flex-col gap-6">
      <div className="flex items-baseline justify-between gap-4">
        <h2 className="text-lg font-semibold text-ink">{t('settings.title')}</h2>
        <span
          className={`text-xs transition-opacity ${saving || saved ? 'opacity-100' : 'opacity-0'}`}
          style={{ color: saved && !saving ? STATUS_COLORS.filled : undefined }}
        >
          {saving ? t('status.saving') : t('status.saved')}
        </span>
      </div>

      <Group title={t('settings.group.general')}>
        {/* Label and control sit next to each other. Pushed apart with
            justify-between they ended up ~470px from one another for a
            two-option select — the same broken relationship the site-rules
            list had. */}
        <label className="flex flex-wrap items-center gap-3">
          <span className="text-sm text-ink whitespace-nowrap">{t('settings.language')}</span>
          {/* The wrapper owns the width: `.fp-input` sets width:100% and beat
              the old `w-48` on the select itself, so the control grew to fill
              the row and squeezed 「语言」 into one character per line. */}
          <div className="w-48 max-w-full shrink-0">
            <select
              className="fp-input"
              value={locale}
              onChange={(e) => setLocale(e.target.value as Locale)}
            >
              {/* Each option is labelled in its own language. Listing them in
                  the current UI language would make the picker useless to the
                  one person who needs it: someone who cannot read the current
                  one. */}
              {LOCALES.map(({ code, name }) => (
                <option key={code} value={code}>
                  {name}
                </option>
              ))}
            </select>
          </div>
        </label>
      </Group>

      <Group title={t('settings.trigger.mode')}>
        <div className="flex flex-col gap-2">
          {(['auto', 'manual'] as const).map((mode) => {
            const active = settings.triggerMode === mode;
            return (
              <label
                key={mode}
                className={`flex items-start gap-2.5 rounded-lg border px-3 py-2.5 cursor-pointer transition-colors
                  ${active
                    ? 'border-line bg-tint'
                    : 'border-line hover:border-line hover:bg-sunken'
                  }`}
              >
                <input
                  type="radio"
                  name="triggerMode"
                  className="fp-focus mt-0.5"
                  checked={active}
                  onChange={() => handleChange({ triggerMode: mode })}
                />
                <span className="text-sm leading-snug">
                  <span className={active ? 'text-ink font-medium' : 'text-ink'}>
                    {t(`settings.trigger.${mode}.label`)}
                  </span>
                  {/* The hint sits on the tinted card when selected, and ink2 on
                      tint measures 4.43:1 in dark — below AA for 12px text. */}
                  <span className={`block text-xs mt-0.5 ${active ? 'text-ink' : 'text-ink2'}`}>
                    {t(`settings.trigger.${mode}.hint`)}
                  </span>
                </span>
              </label>
            );
          })}
        </div>
        <p className="text-xs text-ink3 mt-2">
          {t('settings.trigger.hint').split('chrome://extensions/shortcuts')[0]}
          <a
            href="chrome://extensions/shortcuts"
            target="_blank"
            rel="noreferrer"
            className="fp-focus inline-flex min-h-6 items-center rounded px-1 -mx-1 text-link hover:bg-tint hover:underline transition-colors"
          >
            chrome://extensions/shortcuts
          </a>
          {t('settings.trigger.hint').split('chrome://extensions/shortcuts')[1] ?? ''}
        </p>
      </Group>

      <Group title={t('settings.sites.title')}>
        {overrides.length === 0 ? (
          <p className="text-sm text-ink3">{t('settings.sites.empty')}</p>
        ) : (
          <ul className="flex flex-col divide-y divide-line border border-line rounded-lg overflow-hidden">
            {overrides.map(([domain, value]) => (
              <li
                key={domain}
                className="flex items-center gap-3 px-3 py-2 hover:bg-sunken transition-colors"
              >
                {/* Domain and its rule sit next to each other. They used to be
                    pushed to opposite ends by justify-between, so at full width
                    nothing connected a row's domain to its own status. */}
                <span className="text-sm text-ink truncate">{domain}</span>
                <span
                  className={`shrink-0 text-[11px] px-1.5 py-0.5 rounded-lg
                    ${value === 'always'
                      ? 'bg-tint text-link'
                      : 'bg-fill text-ink2'
                    }`}
                >
                  {t(`settings.sites.${value}`)}
                </span>
                <span className="flex-1" />
                <button
                  onClick={() => handleRemoveOverride(domain)}
                  className="fp-focus shrink-0 min-h-6 px-2 py-1 rounded-full text-xs text-ink2 hover:text-danger hover:bg-danger-bg transition-colors"
                >
                  {t('settings.sites.remove')}
                </button>
              </li>
            ))}
          </ul>
        )}
        <p className="text-xs text-ink3 mt-2">{t('settings.sites.hint')}</p>
      </Group>

      <Group title={t('settings.group.privacy')}>
        <label className="flex items-start gap-2.5 cursor-pointer">
          <input
            type="checkbox"
            className="fp-focus mt-0.5"
            checked={settings.skipSensitive}
            onChange={(e) => handleChange({ skipSensitive: e.target.checked })}
          />
          <span className="text-sm leading-snug text-ink">
            {t('settings.capture.skipSensitive')}
            <span className="block text-xs text-ink2 mt-0.5">
              {t('settings.capture.skipSensitive.hint')}
            </span>
          </span>
        </label>
      </Group>
    </div>
  );
}
