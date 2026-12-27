// Export the tracker to a fresh .xlsx. This writes a new file each time; it
// never edits a workbook you maintain by hand.
import { writeFileSync } from 'node:fs';
import JSZip from 'jszip';
import { deadlineOf, lastActivity, linkOf, parseScore } from './tracker.mjs';

const COLUMNS = [
  ['#', 6, (r) => r.num], ['Date', 11, (r) => r.date], ['Company', 32, (r) => r.company], ['Role', 48, (r) => r.role],
  ['Score', 7, (r) => parseScore(r.score)], ['Status', 11, (r) => r.status], ['Last activity', 12, (r) => lastActivity(r)],
  ['Deadline', 11, (r) => deadlineOf(r.notes)], ['URL', 40, (r) => linkOf(r) || r.url], ['Notes', 90, (r) => r.notes],
];
const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const PKG = 'http://schemas.openxmlformats.org/package/2006';
// Excel refuses control characters and cells over 32767 characters.
const clean = (v) => String(v).slice(0, 32767).toWellFormed().replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '');
const esc = (v) => clean(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const letter = (i) => String.fromCharCode(65 + i);

function cell(value, ref, style) {
  if (value === null || value === undefined || value === '') return '';
  if (typeof value === 'number' && Number.isFinite(value)) return `<c r="${ref}"${style}><v>${value}</v></c>`;
  return `<c r="${ref}"${style} t="inlineStr"><is><t xml:space="preserve">${esc(value)}</t></is></c>`; // text, never a formula
}

export async function exportXlsx(rows, file) {
  const line = (values, n, style = '') => `<row r="${n}">${values.map((v, i) => cell(v, `${letter(i)}${n}`, style)).join('')}</row>`;
  const range = `A1:${letter(COLUMNS.length - 1)}${rows.length + 1}`;
  const sheet = `${XML}<worksheet xmlns="${MAIN}"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>`
    + `<cols>${COLUMNS.map(([, w], i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols>`
    + `<sheetData>${line(COLUMNS.map(([h]) => h), 1, ' s="1"')}${rows.map((r, i) => line(COLUMNS.map(([, , get]) => get(r)), i + 2)).join('')}</sheetData><autoFilter ref="${range}"/></worksheet>`;
  const zip = new JSZip();
  zip.file('[Content_Types].xml', `${XML}<Types xmlns="${PKG}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${[['workbook', 'sheet.main'], ['worksheets/sheet1', 'worksheet'], ['styles', 'styles']].map(([p, t]) => `<Override PartName="/xl/${p}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.${t}+xml"/>`).join('')}</Types>`);
  zip.file('_rels/.rels', `${XML}<Relationships xmlns="${PKG}/relationships"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="xl/workbook.xml"/></Relationships>`);
  zip.file('xl/_rels/workbook.xml.rels', `${XML}<Relationships xmlns="${PKG}/relationships"><Relationship Id="rId1" Type="${REL}/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="${REL}/styles" Target="styles.xml"/></Relationships>`);
  zip.file('xl/workbook.xml', `${XML}<workbook xmlns="${MAIN}" xmlns:r="${REL}"><sheets><sheet name="Tracker" sheetId="1" r:id="rId1"/></sheets><definedNames><definedName name="_xlnm._FilterDatabase" localSheetId="0" hidden="1">Tracker!${range.replace(/([A-Z])(\d)/g, '$$$1$$$2')}</definedName></definedNames></workbook>`);
  zip.file('xl/styles.xml', `${XML}<styleSheet xmlns="${MAIN}"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`);
  zip.file('xl/worksheets/sheet1.xml', sheet);
  writeFileSync(file, await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' }));
  return file;
}
