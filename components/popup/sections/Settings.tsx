import React, { useEffect, useState } from 'react';
import type { Settings } from '@/lib/storage/types';
import { getSettings, updateSettings } from '@/lib/storage/settings-store';
import { useI18n, LOCALES, type Locale } from '@/lib/i18n';
import { STATUS_COLORS } from '@/lib/ui/field-status';
import PageHeading from '../PageHeading';

function Group({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="fp-card p-5">
      <h3 className="text-sm font-semibold text-ink mb-4 pb-2.5 border-b border-line">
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
    <div>
      <PageHeading
        title={t('settings.title')}
        action={(
          <span
            className={`text-xs font-medium transition-opacity ${saving || saved ? 'opacity-100' : 'opacity-0'}`}
            style={{ color: saved && !saving ? STATUS_COLORS.filled : undefined }}
          >
            {saving ? t('status.saving') : t('status.saved')}
          </span>
        )}
      />

      <div className="flex flex-col gap-5">
        <Group title={t('settings.group.general')}>
          <label className="flex flex-wrap items-center gap-3">
            <span className="text-sm text-ink font-medium whitespace-nowrap">{t('settings.language')}</span>
            <div className="w-52 max-w-full shrink-0">
              <select
                className="fp-input"
                value={locale}
                onChange={(e) => setLocale(e.target.value as Locale)}
              >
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
          <div className="flex flex-col gap-2.5">
            {(['auto', 'manual'] as const).map((mode) => {
              const active = settings.triggerMode === mode;
              return (
                <label
                  key={mode}
                  className={`flex items-start gap-3 rounded-xl border px-3.5 py-3 cursor-pointer transition-colors
                    ${active
                      ? 'border-primary bg-tint'
                      : 'border-line bg-sunken/50 hover:bg-sunken'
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
                    <span className={active ? 'text-ink font-semibold' : 'text-ink font-medium'}>
                      {t(`settings.trigger.${mode}.label`)}
                    </span>
                    <span className={`block text-xs mt-0.5 ${active ? 'text-ink' : 'text-ink2'}`}>
                      {t(`settings.trigger.${mode}.hint`)}
                    </span>
                  </span>
                </label>
              );
            })}
          </div>
          <p className="text-xs text-ink3 mt-3">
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
            <p className="text-sm text-ink2">{t('settings.sites.empty')}</p>
          ) : (
            <ul className="flex flex-col divide-y divide-line border border-line rounded-xl overflow-hidden bg-sunken/50">
              {overrides.map(([domain, value]) => (
                <li
                  key={domain}
                  className="flex items-center gap-3 px-3.5 py-2.5 hover:bg-canvas transition-colors"
                >
                  <span className="text-sm font-medium text-ink truncate">{domain}</span>
                  <span
                    className={`shrink-0 text-[11px] font-medium px-2 py-0.5 rounded-full
                      ${value === 'always'
                        ? 'bg-tint text-link'
                        : 'bg-fill text-ink2'
                      }`}
                  >
                    {t(`settings.sites.${value}`)}
                  </span>
                  <span className="flex-1" />
                  <button
                    type="button"
                    onClick={() => handleRemoveOverride(domain)}
                    className="fp-focus shrink-0 min-h-6 px-2.5 py-1 rounded-full text-xs font-medium text-ink2 hover:text-danger hover:bg-danger-bg transition-colors"
                  >
                    {t('settings.sites.remove')}
                  </button>
                </li>
              ))}
            </ul>
          )}
          <p className="text-xs text-ink3 mt-3">{t('settings.sites.hint')}</p>
        </Group>

        <Group title={t('settings.group.privacy')}>
          <label className="flex items-start gap-3 cursor-pointer">
            <input
              type="checkbox"
              className="fp-focus mt-0.5"
              checked={settings.skipSensitive}
              onChange={(e) => handleChange({ skipSensitive: e.target.checked })}
            />
            <span className="text-sm leading-snug text-ink font-medium">
              {t('settings.capture.skipSensitive')}
              <span className="block text-xs font-normal text-ink2 mt-0.5">
                {t('settings.capture.skipSensitive.hint')}
              </span>
            </span>
          </label>
        </Group>
      </div>
    </div>
  );
}
