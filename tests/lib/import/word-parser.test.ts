import * as CFB from 'cfb';
import { strToU8, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { extractTextFromWord } from '@/lib/import/word-parser';

function docx(xml: string, extra: Record<string, Uint8Array> = {}) {
  return new Uint8Array(zipSync({ 'word/document.xml': strToU8(xml), ...extra })).buffer;
}

function binaryDoc(flags = 0x200, version = 0xc1) {
  const file = CFB.utils.cfb_new();
  const word = new Uint8Array(4096);
  const fib = new DataView(word.buffer);
  fib.setUint16(0, 0xa5ec, true);
  fib.setUint16(2, version, true);
  fib.setUint16(10, flags, true);
  fib.setUint32(0x4c, 9, true);
  fib.setUint32(0x1a2, 8, true);
  fib.setUint32(0x1a6, 33, true);
  word.set(strToU8('Name: '), 2048);
  word.set([0x20, 0x5f, 0x09, 0x4e, 13, 0, 65, 0], 1536);

  const table = new Uint8Array(41);
  const clx = new DataView(table.buffer, 8);
  clx.setUint8(0, 2);
  clx.setUint32(1, 28, true);
  clx.setUint32(9, 6, true);
  clx.setUint32(13, 10, true);
  clx.setUint32(19, 0x40000000 + 2048 * 2, true);
  clx.setUint32(27, 1536, true);
  CFB.utils.cfb_add(file, '/WordDocument', word);
  CFB.utils.cfb_add(file, flags & 0x200 ? '/1Table' : '/0Table', table);
  return new Uint8Array(CFB.write(file, { type: 'array' })).buffer;
}

describe('extractTextFromWord', () => {
  it('reads paragraphs, runs, table cells, headers and footers in order', async () => {
    const input = docx(`<w:document xmlns:w="urn:word"><w:body>
      <w:p><w:r><w:t>A&amp;B</w:t><w:tab/><w:t>研发</w:t><w:br/><w:t>张</w:t></w:r>
        <w:r><w:t>三</w:t></w:r></w:p>
      <w:tbl><w:tr><w:tc><w:p><w:r><w:t>邮箱</w:t></w:r></w:p></w:tc>
        <w:tc><w:p><w:r><w:t>a@example.com</w:t></w:r></w:p></w:tc></w:tr></w:tbl>
    </w:body></w:document>`, {
      'word/header1.xml': strToU8('<w:hdr xmlns:w="urn:word"><w:p><w:t>简历</w:t></w:p></w:hdr>'),
      'word/footer2.xml': strToU8('<w:ftr xmlns:w="urn:word"><w:p><w:t>北京</w:t></w:p></w:ftr>'),
      'word/comments.xml': strToU8('<w:t>unrelated</w:t>'),
    });
    await expect(extractTextFromWord(input)).resolves.toBe('简历\nA&B\t研发\n张三\n邮箱\ta@example.com\n北京');
  });

  it.each([0, 0x200])('reads mixed binary DOC pieces in logical order with flags %i', async flags => {
    await expect(extractTextFromWord(binaryDoc(flags))).resolves.toBe('Name: 张三');
  });

  it('separates unsupported legacy files from encrypted Word files', async () => {
    await expect(extractTextFromWord(binaryDoc(0, 0x65))).rejects.toThrow('legacy-doc');
    await expect(extractTextFromWord(binaryDoc(0x100))).rejects.toThrow('invalid-document');
  });

  it('extracts text from Word HTML without importing code or metadata', async () => {
    const html = '<html><head><title>secret</title><style>p{}</style></head><body>' +
      '<p>Jane &amp; Co<br>j@example.com</p><script>alert(1)</script><img src="https://example.org/"></body></html>';
    await expect(extractTextFromWord(new TextEncoder().encode(html).buffer)).resolves.toBe('Jane & Co\nj@example.com');
  });

  it('rejects malformed, oversized and non-Word inputs', async () => {
    for (const input of [
      docx('<document>'),
      docx('<!DOCTYPE document><document/>'),
      docx('<document/>', { 'word/header1.xml': new Uint8Array(8 * 1024 * 1024) }),
      new Uint8Array(zipSync({ 'other.xml': strToU8('<document/>') })).buffer,
      new Uint8Array([0x50, 0x4b]).buffer,
      new TextEncoder().encode('resume').buffer,
    ]) {
      await expect(extractTextFromWord(input)).rejects.toThrow('invalid-document');
    }
  });
});
