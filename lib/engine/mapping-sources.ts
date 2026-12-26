import { resolveCandidate } from '@/lib/capture/candidate';
import { isSensitiveLabel } from '@/lib/capture/sensitive';
import type { TranslateFn } from '@/lib/i18n/core';
import { isPresent, renderPresent } from '@/lib/present-date';
import type { FillContext } from '@/lib/storage/candidate-store';
import { RESUME_KEYS } from '@/lib/storage/resume-schema';
import { normalizeCustomKey } from './heuristic/custom-match';

export interface MappingSource {
  id: string;
  label: string;
  group: string;
  value: string;
  path?: string;
  profileHit?: { resumePath: string; candidateId: string };
  formHit?: { signature: string; candidateId: string };
}

export function mappingSources(ctx: FillContext, t: TranslateFn, doc: Document): MappingSource[] {
  const { resume, currentDomain, profileDomainPrefs, formEntries, domainPrefs } = ctx;
  const sources: MappingSource[] = [];

  function add(path: string, raw: string | string[], group: string, labelKey = path) {
    const value = Array.isArray(raw) ? raw.filter(v => v.trim()).join(', ') : raw;
    if (!value.trim()) return;
    sources.push({
      id: path, path, group, label: t(labelKey),
      value: path.endsWith('.endDate') && isPresent(value) ? renderPresent(doc) : value,
    });
  }

  if (resume) {
    const { basic } = resume;
    const group = t('basic.title');
    add('basic.name', basic.name, group);
    for (const key of ['phone', 'email'] as const) {
      const path = 'basic.' + key;
      const list = basic[key].filter(c => c.value.trim());
      const pin = key === 'email' ? basic.emailPinnedId : basic.phonePinnedId;
      const preferred = resolveCandidate(list, pin, currentDomain, profileDomainPrefs[path] ?? {});
      if (!preferred) continue;
      const label = t(path);
      sources.push({
        id: path, path, group, label, value: preferred.value,
        profileHit: { resumePath: path, candidateId: preferred.id },
      });
      if (list.length > 1) {
        list.forEach((candidate, index) => {
          sources.push({
            id: path + ':' + candidate.id, path, group, value: candidate.value,
            label: label + ' · ' + (candidate.label?.trim() || index + 1),
            profileHit: { resumePath: path, candidateId: candidate.id },
          });
        });
      }
    }
    for (const key of RESUME_KEYS.basicStrings) {
      if (key !== 'name' && key !== 'avatar') add('basic.' + key, basic[key], group);
    }
    for (const key of ['github', 'linkedin', 'portfolio', 'wechat']) {
      add('basic.socialLinks.' + key, basic.socialLinks[key] ?? '', group);
    }

    const custom = new Map<string, MappingSource | null>();
    for (const { key, value } of resume.custom) {
      const normalized = normalizeCustomKey(key);
      if (!normalized || !value.trim() || isSensitiveLabel(normalized)) continue;
      // A duplicate name cannot identify one answer after fields are reordered.
      custom.set(normalized, custom.has(normalized) ? null : {
        id: 'custom.' + normalized, path: 'custom.' + key, label: key.trim(), value, group: t('custom.title'),
      });
    }
    for (const field of custom.values()) if (field) sources.push(field);

    function addEntries<K extends string>(section: string, entries: Record<K, string | string[]>[], keys: readonly K[]) {
      entries.forEach((entry, index) => {
        const title = t(section + '.title') + ' ' + (index + 1);
        for (const key of keys) {
          const field = section + '.' + key;
          const labelKey = field === 'work.title' ? 'work.jobTitle' : field === 'work.titleEn' ? 'work.jobTitleEn' : field;
          add(section + '[' + index + '].' + key, entry[key], title, labelKey);
        }
      });
    }
    addEntries('education', resume.education, [...RESUME_KEYS.educationStrings, 'honors']);
    addEntries('work', resume.work, RESUME_KEYS.workStrings);
    addEntries('projects', resume.projects, [...RESUME_KEYS.projectStrings, 'techStack']);
    for (const key of RESUME_KEYS.skillsArrays) {
      if (key !== 'frameworks') add('skills.' + key, resume.skills[key], t('skills.title'));
    }
    for (const key of [...RESUME_KEYS.jobPrefArrays, ...RESUME_KEYS.jobPrefStrings]) {
      add('jobPreference.' + key, resume.jobPreference[key], t('jobPref.title'), 'jobPref.' + key);
    }
  }

  for (const [signature, entry] of Object.entries(formEntries)) {
    const label = entry.label.trim();
    if (!label || isSensitiveLabel(label)) continue;
    const selected = resolveCandidate(entry.candidates, entry.pinnedId, currentDomain, signature.startsWith('manual:') ? {} : domainPrefs[signature] ?? {});
    if (!selected) continue;
    const value = selected.displayValue?.trim() || selected.value;
    if (value.trim()) sources.push({
      id: 'form.' + signature, label, group: t('savedPages.form.title'), value,
      formHit: { signature, candidateId: selected.id },
    });
  }
  return sources;
}
