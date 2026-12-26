import { importBackupJson } from '@/lib/storage/backup';
import { INVALID_BACKUP_ERROR } from '@/lib/storage/resume-store';

export const IMPORT_ACCEPT = '.json';
export const UNSUPPORTED_FORMAT_ERROR = 'unsupported-format';

export interface ImportFileResult {
  kind: 'json';
  fileName: string;
}

export async function importBackupFile(file: File): Promise<ImportFileResult> {
  const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
  if (ext !== 'json') {
    throw new Error(UNSUPPORTED_FORMAT_ERROR);
  }
  const text = await file.text();
  await importBackupJson(text);
  return { kind: 'json', fileName: file.name };
}

export function importErrorKey(err: unknown): string {
  const raw = err instanceof Error ? err.message : '';
  if (raw === INVALID_BACKUP_ERROR) return 'import.error.json';
  if (raw === UNSUPPORTED_FORMAT_ERROR) return 'import.error.format';
  return 'import.error.json';
}
