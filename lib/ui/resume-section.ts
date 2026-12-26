export const PROFILE_SECTIONS: ReadonlySet<string> = new Set([
  'basic', 'education', 'work', 'projects', 'skills', 'jobPreference', 'custom',
]);

export function sectionForResumePath(path: string): string {
  const root = path.split('.')[0];
  return PROFILE_SECTIONS.has(root) ? root : 'basic';
}

export function isDashboardSection(section: unknown): section is string {
  return typeof section === 'string' && (section === 'savedPages' || PROFILE_SECTIONS.has(section));
}

export function openDashboardSection(section: string): void {
  chrome.runtime.sendMessage({ type: 'OPEN_DASHBOARD', section }).catch(() => {});
}
