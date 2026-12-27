// Read a CV file (PDF, Word .docx, text) on this computer and find the contact details in it.
// Nothing here goes to the network.
import { extname } from 'node:path';
import { findDetails } from './contacts.mjs';
import { decodeText } from './importer.mjs';

export { findDetails };
const MAX_TEXT = 3e7; // a small file can unpack to gigabytes

const entity = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n))).replace(/&amp;/g, '&');

// Plain search instead of a regular expression: many unclosed tags would make that very slow.
function withoutBlocks(xml, open, close) {
  let out = '', at = 0;
  for (;;) {
    const i = xml.indexOf(open, at), j = i < 0 ? -1 : xml.indexOf(close, i);
    if (j < 0) return out + xml.slice(at);
    out += xml.slice(at, i); at = j + close.length;
  }
}

async function docxText(data) {
  const JSZip = (await import('jszip')).default;
  const zip = await JSZip.loadAsync(data);
  const parts = Object.keys(zip.files).filter((n) => /^word\/(header\d*|document|footer\d*)\.xml$/.test(n)).sort((a, b) => ['h', 'd', 'f'].indexOf(a[5]) - ['h', 'd', 'f'].indexOf(b[5]));
  if (!parts.includes('word/document.xml')) throw new Error('not a Word document');
  const out = [];
  for (const p of parts) {
    // A text box is stored twice, the second time for old Word versions.
    if (zip.file(p)._data?.uncompressedSize > MAX_TEXT) throw new Error('the document is too large');
    const xml = withoutBlocks(await zip.file(p).async('string'), '<mc:Fallback', '</mc:Fallback>');
    out.push(entity(withoutBlocks(xml, '<w:instrText', '</w:instrText>').replace(/<w:tab\/>/g, '\t').replace(/<w:br[^>]*\/>|<\/w:p>/g, '\n').replace(/<\/w:tc>/g, '\t').replace(/<[^<>]+>/g, '')));
  }
  return out.join('\n');
}

async function pdfText(data) {
  const { extractText, getDocumentProxy } = await import('unpdf');
  const pdf = await getDocumentProxy(new Uint8Array(data));
  const { text } = await extractText(pdf, { mergePages: false });
  return text.join('\n');
}

export async function readCv(name, data) {
  const ext = extname(String(name)).toLowerCase();
  let text;
  try {
    if (ext === '.pdf') text = await pdfText(data);
    else if (ext === '.docx') text = await docxText(data);
    else if (['.txt', '.md', '.markdown'].includes(ext)) text = decodeText(data);
  } catch (e) { throw new Error(`cv-unreadable: ${e.message}`); }
  if (text === undefined) throw new Error('cv-type');
  text = text.replace(/\r/g, '').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  if (text.replace(/\s/g, '').length < 80) throw new Error('cv-empty'); // usually a scan: pictures, no text
  return { text, details: findDetails(text) };
}
