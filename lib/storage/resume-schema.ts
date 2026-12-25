export const RESUME_KEYS = {
  basicStrings: [
    'name', 'nameEn', 'gender', 'birthday', 'nationality', 'ethnicity',
    'politicalStatus', 'location', 'workStartDate', 'currentSalary', 'jobStatus',
    'summary', 'avatar',
  ],
  educationStrings: [
    'school', 'schoolEn', 'degree', 'major', 'majorEn', 'gpa', 'gpaScale',
    'startDate', 'endDate',
  ],
  workStrings: [
    'company', 'companyEn', 'title', 'titleEn', 'department',
    'startDate', 'endDate', 'description', 'location',
  ],
  projectStrings: [
    'name', 'role', 'startDate', 'endDate', 'description', 'link',
  ],
  skillsArrays: ['languages', 'tools', 'certificates', 'frameworks'],
  jobPrefArrays: ['positions', 'industries'],
  jobPrefStrings: ['salaryRange', 'jobType', 'availableDate'],
} as const;

const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const isStr = (v: unknown): v is string => typeof v === 'string';
const isStrArr = (v: unknown): v is string[] => Array.isArray(v) && v.every(isStr);

function checkShape(
  v: unknown,
  spec: { strings?: readonly string[]; arrays?: readonly string[]; custom?: (o: Record<string, unknown>) => boolean },
): boolean {
  if (!isObj(v)) return false;
  if (spec.strings && !spec.strings.every((k) => !(k in v) || isStr(v[k]))) return false;
  if (spec.arrays && !spec.arrays.every((k) => !(k in v) || isStrArr(v[k]))) return false;
  return spec.custom ? spec.custom(v) : true;
}

function isCandidateListOrStr(v: unknown): boolean {
  if (isStr(v)) return true;
  if (!Array.isArray(v)) return false;
  return v.every(
    (c) =>
      isObj(c)
      && isStr(c.value)
      && (!('id' in c) || isStr(c.id))
      && (!('label' in c) || isStr(c.label))
      && (!('hitCount' in c) || typeof c.hitCount === 'number')
      && (!('createdAt' in c) || typeof c.createdAt === 'number')
      && (!('updatedAt' in c) || typeof c.updatedAt === 'number')
      && (!('lastUrl' in c) || isStr(c.lastUrl)),
  );
}

/** Validate that parsed JSON is a well-formed FormPilot resume backup. */
export function isResumeBackup(v: unknown): v is Record<string, unknown> {
  if (!isObj(v)) return false;
  const basicOk = checkShape(v.basic, {
    strings: RESUME_KEYS.basicStrings,
    custom: (b) =>
      (!('age' in b) || typeof b.age === 'number')
      && (!('phone' in b) || isCandidateListOrStr(b.phone))
      && (!('email' in b) || isCandidateListOrStr(b.email))
      && (!('phonePinnedId' in b) || b.phonePinnedId === null || isStr(b.phonePinnedId))
      && (!('emailPinnedId' in b) || b.emailPinnedId === null || isStr(b.emailPinnedId))
      && (!('socialLinks' in b) || (isObj(b.socialLinks) && Object.values(b.socialLinks).every(isStr))),
  });
  if (!basicOk) return false;
  if ('meta' in v && (!isObj(v.meta) || ('name' in v.meta && !isStr(v.meta.name)))) return false;
  if ('education' in v && (!Array.isArray(v.education) || !v.education.every((e) => checkShape(e, { strings: RESUME_KEYS.educationStrings, arrays: ['honors'] })))) return false;
  if ('work' in v && (!Array.isArray(v.work) || !v.work.every((w) => checkShape(w, { strings: RESUME_KEYS.workStrings })))) return false;
  if ('projects' in v && (!Array.isArray(v.projects) || !v.projects.every((p) => checkShape(p, { strings: RESUME_KEYS.projectStrings, arrays: ['techStack'] })))) return false;
  if ('skills' in v && !checkShape(v.skills, { arrays: RESUME_KEYS.skillsArrays })) return false;
  if ('jobPreference' in v && !checkShape(v.jobPreference, { strings: RESUME_KEYS.jobPrefStrings, arrays: RESUME_KEYS.jobPrefArrays })) return false;
  if ('custom' in v && (!Array.isArray(v.custom) || !v.custom.every((c) => isObj(c) && isStr(c.key) && isStr(c.value)))) return false;
  return true;
}
