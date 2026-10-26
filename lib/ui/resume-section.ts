/**
 * Where a missing profile field lives in the Dashboard.
 *
 * The result bubble's "go fix these" button used to open #basic no matter what
 * was missing; a fill that lacked education or work sent the user to a pane
 * with none of those fields. The first path segment is the profile section,
 * and the Dashboard's section ids match those segments for every fillable
 * branch except the basic-info default.
 */
const SECTION_BY_ROOT: Record<string, string> = {
  education: 'education',
  work: 'work',
  projects: 'projects',
  skills: 'skills',
  jobPreference: 'jobPreference',
  custom: 'custom',
};

export function sectionForResumePath(path: string): string {
  const root = path.split('.')[0];
  return SECTION_BY_ROOT[root] ?? 'basic';
}
