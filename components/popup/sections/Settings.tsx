import React, { useEffect, useState } from 'react';
import type { Settings } from '@/lib/storage/types';
import { getSettings, setSiteOverride, updateSettings } from '@/lib/storage/settings-store';
import { exportFullBackup } from '@/lib/storage/backup';
import { useI18n, LOCALES, type Locale } from '@/lib/i18n';
import { STATUS_COLORS } from '@/lib/ui/field-status';
import { DownloadIcon } from '@/lib/ui/icons';

export default function SettingsSection() {
  const { t, locale, setLocale } = useI18n();
  const [settings, setSettings] = useState<Settings | null>(null);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [exporting, setExporting] = useState(false);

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
      const fresh = await setSiteOverride(domain, null);
      setSettings(fresh);
      setSaved(true);
      setTimeout(() => setSaved(false), 1500);
    } finally {
      setSaving(false);
    }
  };

  const handleExportBackup = async () => {
    if (exporting) return;
    setExporting(true);
    try {
      const json = await exportFullBackup();
      const date = new Date().toISOString().slice(0, 10);
      const blob = new Blob([json], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `formpilot-backup-${date}.json`;
      a.click();
      URL.revokeObjectURL(url);
    } finally {
      setExporting(false);
    }
  };

  if (!settings) {
    return <p className="text-sm text-ink2">{t('settings.loading')}</p>;
  }

  const overrides = Object.entries(settings.siteOverrides);

  return (
    <div>
      <div className="fp-card divide-y divide-line overflow-hidden">
        <div className="px-5 py-4 flex flex-wrap items-center justify-between gap-3">
          <label htmlFor="fp-lang-select" className="text-sm font-medium text-ink">
            {t('settings.language')}
          </label>
          <div className="w-52 max-w-full">
            <select
              id="fp-lang-select"
              className="fp-input py-1.5 text-sm"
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
        </div>

        <div className="px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <div className="text-sm font-medium text-ink">{t('settings.trigger.mode')}</div>
            <p className="text-xs text-ink2 mt-0.5">
              {settings.triggerMode === 'auto'
                ? t('settings.trigger.auto.hint')
                : t('settings.trigger.manual.hint')}
            </p>
          </div>
          <div className="inline-flex rounded-xl bg-fill p-1 gap-1 shrink-0 self-start sm:self-auto">
            {(['auto', 'manual'] as const).map((mode) => {
              const active = settings.triggerMode === mode;
              return (
                <button
                  key={mode}
                  type="button"
                  aria-pressed={active}
                  onClick={() => handleChange({ triggerMode: mode })}
                  className={`fp-focus px-3 py-1.5 rounded-lg text-xs transition-all ${
                    active ? 'bg-canvas text-ink font-semibold shadow-xs' : 'text-ink2 hover:text-ink'
                  }`}
                >
                  {t(`settings.trigger.${mode}.label`)}
                </button>
              );
            })}
          </div>
        </div>

        <label className="px-5 py-4 flex items-center justify-between gap-4 cursor-pointer hover:bg-sunken/50 transition-colors">
          <div>
            <div className="text-sm font-medium text-ink">{t('settings.capture.autoDraft')}</div>
            <p className="text-xs text-ink2 mt-0.5">{t('settings.capture.autoDraft.hint')}</p>
          </div>
          <input
            type="checkbox"
            className="fp-focus w-4 h-4 shrink-0"
            checked={settings.autoDraft}
            onChange={(e) => handleChange({ autoDraft: e.target.checked })}
          />
        </label>

        <label className="px-5 py-4 flex items-center justify-between gap-4 cursor-pointer hover:bg-sunken/50 transition-colors">
          <div>
            <div className="text-sm font-medium text-ink">{t('settings.capture.skipSensitive')}</div>
            <p className="text-xs text-ink2 mt-0.5">{t('settings.capture.skipSensitive.hint')}</p>
          </div>
          <input
            type="checkbox"
            className="fp-focus w-4 h-4 shrink-0"
            checked={settings.skipSensitive}
            onChange={(e) => handleChange({ skipSensitive: e.target.checked })}
          />
        </label>

        <div className="px-5 py-4">
          <div className="flex items-center justify-between gap-2">
            <span className="text-sm font-medium text-ink">{t('settings.sites.title')}</span>
            <span
              className={`text-xs font-medium transition-opacity ${saving || saved ? 'opacity-100' : 'opacity-0'}`}
              style={{ color: saved && !saving ? STATUS_COLORS.filled : undefined }}
            >
              {saving ? t('status.saving') : t('status.saved')}
            </span>
          </div>
          {overrides.length === 0 ? (
            <p className="text-xs text-ink2 mt-1.5">{t('settings.sites.empty')}</p>
          ) : (
            <ul className="mt-3 flex flex-col divide-y divide-line border border-line rounded-xl overflow-hidden bg-sunken/50">
              {overrides.map(([domain, value]) => (
                <li
                  key={domain}
                  className="flex items-center gap-3 px-3.5 py-2 hover:bg-canvas transition-colors"
                >
                  <span className="text-sm font-medium text-ink truncate">{domain}</span>
                  <span
                    className={`shrink-0 text-[11px] font-medium px-2 py-0.5 rounded-full ${
                      value === 'always' ? 'bg-tint text-link' : 'bg-fill text-ink2'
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
        </div>

        <div className="px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <div className="text-sm font-medium text-ink">{t('settings.backup.title')}</div>
            <p className="text-xs text-ink2 mt-0.5">{t('settings.backup.hint')}</p>
          </div>
          <button
            type="button"
            onClick={handleExportBackup}
            disabled={exporting}
            className="fp-focus shrink-0 self-start sm:self-auto h-9 px-3.5 rounded-xl text-xs font-semibold border border-line bg-canvas text-ink hover:bg-sunken transition-colors inline-flex items-center gap-1.5 disabled:opacity-60"
          >
            <DownloadIcon size={14} />
            <span>{t('settings.backup.export')}</span>
          </button>
        </div>
      </div>

      <p className="text-xs text-ink3 mt-3 px-1">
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
    </div>
  );
}
