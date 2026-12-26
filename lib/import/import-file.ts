import { importBackupJson } from '@/lib/storage/backup';
import type { Resume } from '@/lib/storage/types';
import { INVALID_BACKUP_ERROR } from '@/lib/storage/resume-store';

export const IMPORT_ACCEPT = '.pdf,.docx,.doc,.json';

export interface DocumentDraft {
  fileName: string;
  text: string;
  profile: Resume;
}

export function fileKind(file: File) {
  if (/\.json$/i.test(file.name)) return 'backup';
  if (!/\.(pdf|docx?)$/i.test(file.name)) throw new Error('unsupported-format');
  if (file.size > 10 * 1024 * 1024) throw new Error('too-large');
  return 'document';
}

export async function importBackupFile(file: File) {
  if (fileKind(file) !== 'backup') throw new Error('unsupported-format');
  await importBackupJson(await file.text());
}

export async function parseDocument(file: File, signal: AbortSignal): Promise<DocumentDraft> {
  if (fileKind(file) !== 'document') throw new Error('unsupported-format');
  const buffer = await file.arrayBuffer();
  signal.throwIfAborted();
  const header = new TextDecoder().decode(buffer.slice(0, 1024));
  const text = (header.includes('%PDF-')
    ? await (await import('./pdf-parser')).extractTextFromPdf(buffer, signal)
    : await (await import('./word-parser')).extractTextFromWord(buffer)
  ).replace(/\r\n?/g, '\n').replace(/\0/g, '').trim();
  signal.throwIfAborted();
  if (text.length > 250_000 || text.split('\n').length > 12_000) throw new Error('too-large');
  if (!text || !/[\p{L}\p{N}]/u.test(text)) throw new Error('no-text');
  const { extractResumeFields, toResume } = await import('./resume-extractor');
  const extracted = extractResumeFields(text);
  const name = extracted.basic.name || file.name.replace(/\.[^.]+$/, '');
  return { fileName: file.name, text, profile: toResume(extracted, '', name) };
}

export function importErrorKey(err: unknown): string {
  switch (err instanceof Error ? err.message : '') {
    case INVALID_BACKUP_ERROR: return 'import.error.json';
    case 'unsupported-format': return 'import.error.format';
    case 'legacy-doc': return 'import.error.legacyDoc';
    case 'too-large': return 'import.error.large';
    case 'no-text': return 'import.error.empty';
    default: return 'import.error.document';
  }
}
