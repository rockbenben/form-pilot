import * as CFB from 'cfb';
import { unzipSync } from 'fflate';

const MAX_TEXT_BYTES = 8 * 1024 * 1024;
const OLE_SIGNATURE = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];

export async function extractTextFromWord(buffer: ArrayBuffer): Promise<string> {
  const bytes = new Uint8Array(buffer);
  try {
    if (bytes[0] === 0x50 && bytes[1] === 0x4b) return readDocx(bytes);
    if (OLE_SIGNATURE.every((value, index) => bytes[index] === value)) return readDoc(bytes);
    return readWordHtml(bytes);
  } catch (error) {
    if (error instanceof Error && error.message === 'legacy-doc') throw error;
    throw new Error('invalid-document');
  }
}

function readDocx(bytes: Uint8Array): string {
  const names = new Set<string>();
  let size = 0;
  const files = unzipSync(bytes, {
    filter({ name, originalSize }) {
      if (!/^word\/(document|header\d*|footer\d*)\.xml$/.test(name)) return false;
      size += originalSize;
      if (names.has(name) || names.size >= 64 || size > MAX_TEXT_BYTES) throw new Error('invalid-document');
      names.add(name);
      return true;
    },
  });
  if (!files['word/document.xml']) throw new Error('invalid-document');

  const parts = Object.keys(files).sort((a, b) => partOrder(a) - partOrder(b));
  return parts.map(name => {
    const xml = new TextDecoder('utf-8', { fatal: true }).decode(files[name]);
    if (/<!DOCTYPE/i.test(xml)) throw new Error('invalid-document');
    const doc = new DOMParser().parseFromString(xml, 'application/xml');
    const root = doc.documentElement;
    if (root.localName !== ['hdr', 'document', 'ftr'][partOrder(name)] || doc.querySelector('parsererror')) {
      throw new Error('invalid-document');
    }
    const text: string[] = [];
    for (const element of doc.getElementsByTagNameNS(root.namespaceURI, '*')) {
      switch (element.localName) {
        case 'p':
          if (text.at(-1) !== '\t') text.push('\n');
          break;
        case 'tc':
          if (element.previousElementSibling?.localName === 'tc') text.push('\t');
          break;
        case 'br':
        case 'cr': text.push('\n'); break;
        case 'tab': text.push('\t'); break;
        case 't': text.push(element.textContent ?? ''); break;
      }
    }
    return text.join('').trim();
  }).filter(Boolean).join('\n');
}

function partOrder(name: string): number {
  if (name.startsWith('word/header')) return 0;
  if (name.startsWith('word/footer')) return 2;
  return 1;
}

function readWordHtml(bytes: Uint8Array): string {
  if (bytes.length > MAX_TEXT_BYTES) throw new Error('invalid-document');
  const prefix = new TextDecoder().decode(bytes.subarray(0, 2048));
  const charset = prefix.match(/<meta\s[^>]*charset\s*=\s*["']?([\w-]+)/i)?.[1];
  const html = new TextDecoder(charset, { fatal: true }).decode(bytes);
  if (!/^\s*(?:<\?xml[^>]*>\s*)?(?:<!doctype html[^>]*>\s*)?<(?:html|body)\b/i.test(html)) {
    throw new Error('invalid-document');
  }
  // Template contents stay inert, including images and external stylesheets.
  const template = document.createElement('template');
  template.innerHTML = html;
  const fragment = template.content;
  fragment.querySelectorAll('script, style, title, iframe, object, noscript, svg, xml, [hidden]').forEach(node => node.remove());
  fragment.querySelectorAll('br').forEach(node => node.replaceWith('\n'));
  fragment.querySelectorAll('p, div, li, tr, h1, h2, h3, h4, h5, h6').forEach(node => node.after('\n'));
  fragment.querySelectorAll('td, th').forEach(node => node.after('\t'));
  return (fragment.textContent ?? '').trim();
}

function readDoc(bytes: Uint8Array): string {
  const file = CFB.read(bytes, { type: 'array' });
  const word = CFB.find(file, '/WordDocument')?.content;
  if (!word) throw new Error('invalid-document');
  const data = new Uint8Array(word);
  const fib = new DataView(data.buffer);
  if (fib.getUint16(0, true) !== 0xa5ec || fib.getUint16(2, true) < 0xc1) throw new Error('legacy-doc');
  const flags = fib.getUint16(10, true);
  if (flags & 0x8100) throw new Error('invalid-document');
  const table = CFB.find(file, flags & 0x200 ? '/1Table' : '/0Table')?.content;
  if (!table) throw new Error('invalid-document');

  // MS-DOC FibRgLw97.ccpText excludes comments, footnotes and other stories.
  const characters = fib.getUint32(0x4c, true);
  const offset = fib.getUint32(0x1a2, true);
  const length = fib.getUint32(0x1a6, true);
  if (!length) throw new Error('legacy-doc');
  if (characters > MAX_TEXT_BYTES || offset + length > table.length) throw new Error('invalid-document');
  const clx = new DataView(new Uint8Array(table).buffer, offset, length);
  let pos = 0;
  while (clx.getUint8(pos) === 1) pos += 3 + clx.getUint16(pos + 1, true);
  if (clx.getUint8(pos) !== 2) throw new Error('invalid-document');
  const size = clx.getUint32(pos + 1, true);
  pos += 5;
  // PlcPcd stores N+1 character positions followed by N eight-byte descriptors.
  const count = (size - 4) / 12;
  if (pos + size > length || !Number.isInteger(count) || clx.getUint32(pos, true) !== 0) {
    throw new Error('invalid-document');
  }
  const descriptors = pos + 4 * (count + 1);
  const ansi = new TextDecoder('windows-1252');
  const unicode = new TextDecoder('utf-16le', { fatal: true });
  const pieces: string[] = [];
  let start = 0;
  for (let i = 0; i < count && start < characters; i++) {
    const end = Math.min(characters, clx.getUint32(pos + 4 * (i + 1), true));
    const fc = clx.getUint32(descriptors + i * 8 + 2, true);
    const compressed = !!(fc & 0x40000000);
    const from = (fc & 0x3fffffff) / (compressed ? 2 : 1);
    const to = from + (end - start) * (compressed ? 1 : 2);
    if (end <= start || !Number.isInteger(from) || to > data.length) throw new Error('invalid-document');
    pieces.push((compressed ? ansi : unicode).decode(data.subarray(from, to)));
    start = end;
  }
  if (start !== characters) throw new Error('invalid-document');
  return pieces.join('').replace(/\x13[^\x13-\x15]*[\x14\x15]/g, '')
    .replace(/[\r\v\f]/g, '\n').replace(/\x07/g, '\t').replace(/[\x00-\x06\x08\x0e-\x1f]/g, '').trim();
}
