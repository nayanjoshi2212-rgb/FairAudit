// Helper layer over docx-js: one place for the college formatting rules
// (Times New Roman, headings 16 pt, contents 14 pt, justified, 1.5 spacing).
const fs = require('fs');
const path = require('path');
const D = require('docx');
const {
  Paragraph, TextRun, ImageRun, Table, TableRow, TableCell, WidthType, ShadingType, BorderStyle, AlignmentType,
  HeadingLevel, PageBreak, SequentialIdentifier, LevelFormat, VerticalAlign,
} = D;

const FONT = 'Times New Roman';
const BODY = 28;        // 14 pt
const HEAD = 32;        // 16 pt
const TBL = 22;         // 11 pt inside tables
const CONTENT_W = 8306; // A4 width 11906 - left 2160 - right 1440 (twips)
const ASSETS = path.join(__dirname, '..', 'assets');

let figN = 0, tblN = 0;
const fromLine = (n) => ({ line: n, lineRule: 'auto' });

function runs(text, base = {}) {
  // **bold** and `code` inline markers
  const out = [];
  const parts = String(text).split(/(\*\*[^*]+\*\*|`[^`]+`)/g).filter(Boolean);
  for (const s of parts) {
    if (s.startsWith('**')) out.push(new TextRun({ text: s.slice(2, -2), bold: true, font: FONT, size: base.size || BODY, ...base }));
    else if (s.startsWith('`')) out.push(new TextRun({ text: s.slice(1, -1), font: 'Courier New', size: (base.size || BODY) - 4 }));
    else out.push(new TextRun({ text: s, font: FONT, size: base.size || BODY, ...base }));
  }
  return out;
}

const p = (text, o = {}) => new Paragraph({
  alignment: o.align || AlignmentType.JUSTIFIED, spacing: { before: 0, after: o.after ?? 120, ...fromLine(o.line || 360) },
  indent: o.indent, keepNext: o.keepNext, children: runs(text, o.run || {}),
});

const h1 = (text) => new Paragraph({ heading: HeadingLevel.HEADING_1, pageBreakBefore: true, alignment: AlignmentType.CENTER, spacing: { before: 0, after: 240, ...fromLine(300) }, children: [new TextRun({ text, bold: true, font: FONT, size: HEAD })] });
const h2 = (text) => new Paragraph({ heading: HeadingLevel.HEADING_2, keepNext: true, alignment: AlignmentType.LEFT, spacing: { before: 280, after: 140, ...fromLine(300) }, children: [new TextRun({ text, bold: true, font: FONT, size: HEAD })] });
const h3 = (text) => new Paragraph({ heading: HeadingLevel.HEADING_3, keepNext: true, alignment: AlignmentType.LEFT, spacing: { before: 200, after: 100, ...fromLine(300) }, children: [new TextRun({ text, bold: true, font: FONT, size: BODY })] });

const bullets = (items, ref = 'bul') => items.map((t) => new Paragraph({
  numbering: { reference: ref, level: 0 }, alignment: AlignmentType.JUSTIFIED, spacing: { after: 60, ...fromLine(340) }, children: runs(t),
}));
let numRef = 0;
const numbered = (items) => { const ref = 'num' + (numRef++); numberedRefs.push(ref); return items.map((t) => new Paragraph({
  numbering: { reference: ref, level: 0 }, alignment: AlignmentType.JUSTIFIED, spacing: { after: 60, ...fromLine(340) }, children: runs(t),
})); };
const numberedRefs = [];

const cellBorder = { style: BorderStyle.SINGLE, size: 4, color: '808080' };
const borders = { top: cellBorder, bottom: cellBorder, left: cellBorder, right: cellBorder };

function cell(text, w, o = {}) {
  const lines = String(text).split('\n');
  return new TableCell({
    width: { size: w, type: WidthType.DXA }, borders, verticalAlign: VerticalAlign.TOP,
    shading: o.fill ? { fill: o.fill, type: ShadingType.CLEAR, color: 'auto' } : undefined,
    margins: { top: 50, bottom: 50, left: 90, right: 90 },
    children: lines.map((ln) => new Paragraph({ alignment: o.align || AlignmentType.LEFT, spacing: { after: 0, ...fromLine(250) }, children: runs(ln, { size: o.size || TBL, bold: o.bold }) })),
  });
}

function caption(kind, text) {
  const n = kind === 'Figure' ? ++figN : ++tblN;
  return new Paragraph({
    style: 'Caption', alignment: AlignmentType.CENTER, keepNext: kind === 'Table', spacing: { before: kind === 'Table' ? 160 : 60, after: 200 },
    children: [new TextRun({ text: kind + ' ', font: FONT, size: 24, bold: true }), new SequentialIdentifier(kind), new TextRun({ text: ': ' + text, font: FONT, size: 24, bold: true })],
  });
}

/** table(caption, headers, rows, widthsInFractions) */
function table(cap, headers, rows, fr, o = {}) {
  const sum = fr.reduce((a, b) => a + b, 0);
  const widths = fr.map((f) => Math.floor(CONTENT_W * f / sum));
  widths[widths.length - 1] += CONTENT_W - widths.reduce((a, b) => a + b, 0);
  const head = new TableRow({ tableHeader: true, cantSplit: true, children: headers.map((h, i) => cell(h, widths[i], { fill: 'D9E2F3', bold: true })) });
  const body = rows.map((r) => new TableRow({ cantSplit: true, children: r.map((c, i) => cell(c, widths[i], o.size ? { size: o.size } : {})) }));
  const out = [];
  if (cap) out.push(caption('Table', cap));
  out.push(new Table({ width: { size: CONTENT_W, type: WidthType.DXA }, columnWidths: widths, rows: [head, ...body] }));
  out.push(new Paragraph({ spacing: { after: 160 }, children: [] }));
  return out;
}

/** key / value table with no header */
function kv(cap, rows, fr = [3, 7]) {
  const widths = [Math.floor(CONTENT_W * fr[0] / (fr[0] + fr[1]))]; widths.push(CONTENT_W - widths[0]);
  const out = [];
  if (cap) out.push(caption('Table', cap));
  out.push(new Table({ width: { size: CONTENT_W, type: WidthType.DXA }, columnWidths: widths,
    rows: rows.map(([k, v]) => new TableRow({ cantSplit: true, children: [cell(k, widths[0], { fill: 'F2F2F2', bold: true, size: 24 }), cell(v, widths[1], { size: 24 })] })) }));
  out.push(new Paragraph({ spacing: { after: 160 }, children: [] }));
  return out;
}

function pngSize(file) {
  const b = fs.readFileSync(file);
  return { w: b.readUInt32BE(16), h: b.readUInt32BE(20) };
}

/** fig('shots/x.png', 'caption', widthInches) */
function fig(rel, cap, inches = 5.7, maxH = 7.2) {
  const file = path.join(ASSETS, rel);
  if (!fs.existsSync(file)) throw new Error('missing image ' + file);
  const { w, h } = pngSize(file);
  let wi = Math.min(inches, 5.75), hi = wi * h / w;
  if (hi > maxH) { hi = maxH; wi = hi * w / h; }
  return [
    new Paragraph({ alignment: AlignmentType.CENTER, keepNext: true, spacing: { before: 120, after: 40 }, children: [new ImageRun({
      type: 'png', data: fs.readFileSync(file), transformation: { width: Math.round(wi * 96), height: Math.round(hi * 96) },
      altText: { title: cap, description: cap, name: path.basename(rel) } })] }),
    caption('Figure', cap),
  ];
}

function code(text) {
  return text.split('\n').map((ln, i, a) => new Paragraph({
    alignment: AlignmentType.LEFT, spacing: { after: 0, line: 240, lineRule: 'auto' }, keepLines: true, keepNext: i < a.length - 1,
    shading: { type: ShadingType.CLEAR, fill: 'F4F4F4', color: 'auto' }, indent: { left: 120, right: 120 },
    children: [new TextRun({ text: ln === '' ? ' ' : ln, font: 'Courier New', size: 19 })],
  })).concat([new Paragraph({ spacing: { after: 140 }, children: [] })]);
}

const pb = () => new Paragraph({ children: [new PageBreak()] });
const spacer = (n = 1) => Array.from({ length: n }, () => new Paragraph({ children: [] }));

module.exports = { D, FONT, BODY, HEAD, CONTENT_W, p, h1, h2, h3, bullets, numbered, numberedRefs, table, kv, fig, code, pb, spacer, runs, cell, caption };
