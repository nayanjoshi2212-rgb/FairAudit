// Builds Group_84_Project_Report.docx
const fs = require('fs');
const path = require('path');
const L = require('./lib');
const {
  D, FONT, BODY, HEAD, CONTENT_W, p,
} = L;
const {
  Document, Packer, Paragraph, TextRun, ImageRun, Table, TableRow, TableCell, WidthType, ShadingType, BorderStyle, AlignmentType, Header, Footer,
  PageNumber, NumberFormat, LevelFormat, TableOfContents, PageBreak, TabStopType, HeadingLevel, VerticalAlign,
} = D;

// ------------------------------------------------------------------ details that come from the college / group
const COLLEGE_NAME = process.env.COLLEGE_NAME || 'L J University';
const COLLEGE_LOGO = process.env.COLLEGE_LOGO || path.join(__dirname, '..', 'assets', 'logo.jpeg');   // LJ MCA crest taken from the certificate format
const GUIDE = 'Ajay Chauhan';
const GROUP = '84';
const TITLE = 'Fairness Auditing & Bias Detection Tool';
const YEAR = '2026 - 2027';
const STUDENTS = [
  { name: 'Harshad Baldaniya', enrol: '25004401110148', div: 'A', roll: '06' },
  { name: 'Nayan Joshi', enrol: '25004401110043', div: 'A', roll: '23' },
  { name: 'Ansh Dudhat', enrol: '25004401110040', div: 'A', roll: '15' },
];

const centre = (text, o = {}) => new Paragraph({
  alignment: AlignmentType.CENTER, spacing: { before: o.before ?? 0, after: o.after ?? 120, line: o.line || 276, lineRule: 'auto' }, keepNext: o.keepNext,
  children: [new TextRun({ text, font: FONT, size: o.size || BODY, bold: o.bold, color: o.color, italics: o.italics, allCaps: o.caps })],
});
const left = (text, o = {}) => new Paragraph({
  alignment: o.align || AlignmentType.JUSTIFIED, spacing: { before: o.before ?? 0, after: o.after ?? 120, line: o.line || 360, lineRule: 'auto' }, indent: o.indent,
  children: L.runs(text, { size: o.size || BODY, bold: o.bold }),
});
const rule = (color = '1F9E94', size = 12) => new Paragraph({ spacing: { after: 160 }, border: { bottom: { style: BorderStyle.SINGLE, size, color, space: 4 } }, children: [] });

// ------------------------------------------------------------------ front page
function logoBlock() {
  if (COLLEGE_LOGO && fs.existsSync(COLLEGE_LOGO)) {
    const b = fs.readFileSync(COLLEGE_LOGO); const ext = /\.png$/i.test(COLLEGE_LOGO) ? 'png' : 'jpg';
    return new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after: 160 }, children: [new ImageRun({ type: ext, data: b, transformation: { width: 120, height: 105 } })] });
  }
  const bd = { style: BorderStyle.DASHED, size: 8, color: '1F9E94' };
  return new Table({
    width: { size: 2200, type: WidthType.DXA }, columnWidths: [2200], alignment: AlignmentType.CENTER,
    rows: [new TableRow({ height: { value: 1700, rule: 'exact' }, children: [new TableCell({
      width: { size: 2200, type: WidthType.DXA }, verticalAlign: VerticalAlign.CENTER, borders: { top: bd, bottom: bd, left: bd, right: bd },
      children: [centre('[College logo]', { size: 22, color: '7F7F7F', italics: true, after: 0 })],
    })] })],
  });
}

function studentTable() {
  const w = [700, 3000, 2300, 1100, 1200]; // sums to 8300
  const bd = { style: BorderStyle.SINGLE, size: 6, color: '1F9E94' };
  const borders = { top: bd, bottom: bd, left: bd, right: bd };
  const cellf = (t, i, hdr) => new TableCell({
    width: { size: w[i], type: WidthType.DXA }, borders, margins: { top: 70, bottom: 70, left: 80, right: 80 }, verticalAlign: VerticalAlign.CENTER,
    shading: hdr ? { fill: 'E6F4F2', type: ShadingType.CLEAR, color: 'auto' } : undefined,
    children: [new Paragraph({ alignment: i === 1 ? AlignmentType.LEFT : AlignmentType.CENTER, spacing: { after: 0 }, children: [new TextRun({ text: t, font: FONT, size: 24, bold: hdr })] })],
  });
  const rows = [new TableRow({ children: ['Sr.', 'Name of the student', 'Enrolment number', 'Roll no.', 'Division'].map((t, i) => cellf(t, i, true)) })];
  STUDENTS.forEach((s, k) => rows.push(new TableRow({ children: [String(k + 1), s.name, s.enrol, s.roll, s.div].map((t, i) => cellf(t, i, false)) })));
  return new Table({ width: { size: 8300, type: WidthType.DXA }, columnWidths: w, alignment: AlignmentType.CENTER, rows });
}

function frontPage() {
  return [
    centre('GROUP NO. ' + GROUP, { size: 32, bold: true, color: '0F2A43', after: 200 }),
    rule(),
    logoBlock(),
    centre(COLLEGE_NAME, { size: 36, bold: true, color: '0F2A43', before: 160, after: 40 }),
    centre('School of Computer Applications', { size: 28, bold: true, after: 20 }),
    centre('Dept. of Master of Computer Applications', { size: 28, bold: true, after: 100 }),
    centre('Master of Computer Applications (MCA)', { size: 28, bold: true, after: 20 }),
    centre('Semester III', { size: 28, bold: true, after: 200 }),
    rule(),
    centre('SOFTWARE PROJECT I', { size: 28, bold: true, color: '1F9E94', before: 120, after: 60 }),
    centre('PROJECT REPORT', { size: 28, bold: true, color: '1F9E94', after: 240 }),
    centre('on', { size: 24, italics: true, after: 120 }),
    centre(TITLE.toUpperCase(), { size: 44, bold: true, color: '0F2A43', after: 80, line: 300 }),
    centre('(FairAudit)', { size: 32, bold: true, color: '1F9E94', after: 280 }),
    centre('Internal Guide', { size: 24, italics: true, after: 20 }),
    centre(GUIDE, { size: 32, bold: true, after: 260 }),
    centre('Submitted by', { size: 24, italics: true, after: 100 }),
    studentTable(),
    centre('Academic Year ' + YEAR, { size: 28, bold: true, before: 280, after: 0 }),
  ];
}

// ------------------------------------------------------------------ certificates
function certificate(s) {
  const link = new TextRun({ text: 'www.ljku.edu.in', font: FONT, size: 40, color: '0563C1', underline: {} });
  const t13 = (text, o = {}) => new Paragraph({
    alignment: o.align || AlignmentType.JUSTIFIED, spacing: { before: o.before ?? 0, after: o.after ?? 120, line: o.line || 480, lineRule: 'auto' },
    children: L.runs(text, { size: 26, bold: o.bold }),
  });
  const ul = (txt) => new TextRun({ text: txt, font: FONT, size: 26, underline: {} });
  return [
    centre('L J University', { size: 56, bold: true, after: 100 }),
    centre('School of Computer Applications', { size: 44, bold: true, after: 0, line: 252 }),
    centre('Dept. of Master of Computer Applications', { size: 44, bold: true, after: 20, line: 252 }),
    centre('Near Sarkhej Cross Roads,', { size: 40, after: 0, line: 252 }),
    centre('Ahmedabad – 382210, Gujarat, India.', { size: 40, after: 0, line: 252 }),
    new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after: 160 }, children: [new TextRun({ text: 'Website: ', font: FONT, size: 40 }), link] }),
    logoBlock(),
    centre('CERTIFICATE', { size: 32, bold: true, before: 160, after: 300 }),
    new Paragraph({ spacing: { after: 280 }, children: [
      new TextRun({ text: 'DIV: ', font: FONT, size: 24, bold: true }), new TextRun({ text: s.div, font: FONT, size: 24, bold: true, underline: {} }),
      new TextRun({ text: '     ROLL NO: ', font: FONT, size: 24, bold: true }), new TextRun({ text: s.roll, font: FONT, size: 24, bold: true, underline: {} }),
      new TextRun({ text: '     ENROLLMENT NO.: ', font: FONT, size: 24, bold: true }), new TextRun({ text: s.enrol, font: FONT, size: 24, bold: true, underline: {} }),
    ] }),
    new Paragraph({ alignment: AlignmentType.JUSTIFIED, spacing: { after: 120, line: 480, lineRule: 'auto' }, children: [
      new TextRun({ text: 'This is to certify that Mr. / Ms. ', font: FONT, size: 26 }), new TextRun({ text: s.name, font: FONT, size: 26, bold: true, underline: {} }),
      new TextRun({ text: ' studying in Master of Computer Applications (MCA), Semester III, has satisfactorily completed his/her Software Project Titled ', font: FONT, size: 26 }),
      new TextRun({ text: TITLE, font: FONT, size: 26, bold: true, underline: {} }), new TextRun({ text: ' (Group No. ' + GROUP + ').', font: FONT, size: 26 }),
    ] }),
    new Paragraph({ spacing: { before: 120, after: 0 }, children: [new TextRun({ text: 'Date of Submission:', font: FONT, size: 26, bold: true })] }),
    new Paragraph({ alignment: AlignmentType.RIGHT, spacing: { before: 700, after: 0 }, children: [new TextRun({ text: GUIDE, font: FONT, size: 26, bold: true })] }),
    new Paragraph({ alignment: AlignmentType.RIGHT, spacing: { after: 0 }, children: [new TextRun({ text: 'Internal Guide', font: FONT, size: 26, bold: true })] }),
    centre('Dr. Bhavin Shah', { size: 26, bold: true, before: 700, after: 0 }),
    centre('HOD', { size: 26, bold: true, after: 0 }),
  ];
}

// ------------------------------------------------------------------ acknowledgement
function acknowledgement() {
  const t = (x) => left(x, { line: 330, after: 110 });
  return [
    new Paragraph({ heading: HeadingLevel.HEADING_1, alignment: AlignmentType.CENTER, spacing: { after: 300 }, children: [new TextRun({ text: 'ACKNOWLEDGEMENT', bold: true, font: FONT, size: HEAD })] }),
    t('We express our sincere gratitude to everyone who helped us to plan, build and document the project "Fairness Auditing & Bias Detection Tool (FairAudit)".'),
    t(`First and foremost, we thank our internal guide, **${GUIDE}**, for their guidance, patience and encouragement. Their questions at each review made us think harder about what the system should promise, what it should refuse to promise, and how each claim could be tested. This direction shaped both the software and this report.`),
    t(`We are grateful to the Head of the Department, the Project Committee and all the faculty members of the MCA programme of ${COLLEGE_NAME} for providing the facilities, the review schedule and the academic environment in which this work could be completed.`),
    t('We thank the authors and maintainers of the open-source tools on which the project stands, in particular Fairlearn, pandas, scikit-learn, FastAPI, ASP.NET Core, Entity Framework Core, React, TypeScript, Vite, QuestPDF, MailKit and Playwright, and the authors of the fairness research cited in the bibliography. Their documentation was our main teacher.'),
    t('We also thank our classmates and friends who tried the screens, uploaded sample files and told us honestly what was confusing, and our families for their constant support during the long weeks of development and testing.'),
    t('Finally, we thank each other: the three members of Group 84 shared the work on the analysis engine, the web interface, the database and the documentation, and learned a great deal from one another.'),
    new Paragraph({ spacing: { before: 240, after: 40 }, alignment: AlignmentType.RIGHT, children: [new TextRun({ text: 'Harshad Baldaniya', font: FONT, size: BODY, bold: true })] }),
    new Paragraph({ spacing: { after: 40 }, alignment: AlignmentType.RIGHT, children: [new TextRun({ text: 'Nayan Joshi', font: FONT, size: BODY, bold: true })] }),
    new Paragraph({ spacing: { after: 0 }, alignment: AlignmentType.RIGHT, children: [new TextRun({ text: 'Ansh Dudhat', font: FONT, size: BODY, bold: true })] }),
  ];
}

const tocTitle = (t) => new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after: 240 }, pageBreakBefore: true, children: [new TextRun({ text: t, bold: true, font: FONT, size: HEAD })] });

// ------------------------------------------------------------------ body
const chapters = ['ch1', 'ch2', 'ch3', 'ch4', 'ch5', 'ch678'].flatMap((n) => require('./' + n)(L));

const header = () => new Header({ children: [new Paragraph({
  alignment: AlignmentType.LEFT, spacing: { after: 0 }, border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: '7F7F7F', space: 2 } },
  tabStops: [{ type: TabStopType.RIGHT, position: CONTENT_W }],
  children: [new TextRun({ text: 'FairAudit - ' + TITLE, font: FONT, size: 22, italics: true }), new TextRun({ text: '\tGroup ' + GROUP + ' | MCA Sem III', font: FONT, size: 22, italics: true })],
})] });
const footer = () => new Footer({ children: [new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ children: ['Page ', PageNumber.CURRENT], font: FONT, size: 22 })] })] });

const numbering = {
  config: [
    { reference: 'bul', levels: [{ level: 0, format: LevelFormat.BULLET, text: '•', alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 720, hanging: 360 } } } }] },
    ...L.numberedRefs.map((ref) => ({ reference: ref, levels: [{ level: 0, format: LevelFormat.DECIMAL, text: '%1.', alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 720, hanging: 400 } } } }] })),
  ],
};

const page = (extra = {}) => ({ size: { width: 11906, height: 16838 }, margin: { top: 1440, bottom: 1300, left: 2160, right: 1440, header: 600, footer: 560 }, ...extra });

const doc = new Document({
  creator: 'Group 84', title: TITLE + ' - Project Report', description: 'MCA Semester III Software Project I report',
  styles: {
    default: { document: { run: { font: FONT, size: BODY } } },
    paragraphStyles: [
      { id: 'Heading1', name: 'Heading 1', basedOn: 'Normal', next: 'Normal', quickFormat: true, run: { font: FONT, size: HEAD, bold: true, color: '000000' }, paragraph: { outlineLevel: 0 } },
      { id: 'Heading2', name: 'Heading 2', basedOn: 'Normal', next: 'Normal', quickFormat: true, run: { font: FONT, size: HEAD, bold: true, color: '000000' }, paragraph: { outlineLevel: 1 } },
      { id: 'Heading3', name: 'Heading 3', basedOn: 'Normal', next: 'Normal', quickFormat: true, run: { font: FONT, size: BODY, bold: true, color: '000000' }, paragraph: { outlineLevel: 2 } },
      { id: 'Caption', name: 'caption', basedOn: 'Normal', next: 'Normal', quickFormat: true, run: { font: FONT, size: 24, bold: true, color: '000000' } },
    ],
  },
  numbering,
  sections: [
    { properties: { page: page() }, children: frontPage() },
    {
      properties: { page: page({ pageNumbers: { start: 1, formatType: NumberFormat.LOWER_ROMAN }, margin: { top: 1000, bottom: 1000, left: 1600, right: 1600, header: 500, footer: 500 }, borders: {
        pageBorders: { display: D.PageBorderDisplay.ALL_PAGES, offsetFrom: D.PageBorderOffsetFrom.PAGE, zOrder: D.PageBorderZOrder.FRONT },
        pageBorderTop: { style: BorderStyle.DOUBLE, size: 6, color: '000000', space: 24 }, pageBorderBottom: { style: BorderStyle.DOUBLE, size: 6, color: '000000', space: 24 },
        pageBorderLeft: { style: BorderStyle.DOUBLE, size: 6, color: '000000', space: 24 }, pageBorderRight: { style: BorderStyle.DOUBLE, size: 6, color: '000000', space: 24 } } }) },
      children: STUDENTS.flatMap((s, i) => [...(i ? [new Paragraph({ children: [new PageBreak()] })] : []), ...certificate(s)]),
    },
    {
      properties: { page: page({ pageNumbers: { formatType: NumberFormat.LOWER_ROMAN } }) }, footers: { default: footer() },
      children: [
        ...acknowledgement(),
        tocTitle('TABLE OF CONTENTS'),
        new TableOfContents('Table of Contents', { hyperlink: true, headingStyleRange: '1-3' }),
        tocTitle('LIST OF FIGURES'),
        new TableOfContents('List of Figures', { hyperlink: true, captionLabelIncludingNumbers: 'Figure' }),
        tocTitle('LIST OF TABLES'),
        new TableOfContents('List of Tables', { hyperlink: true, captionLabelIncludingNumbers: 'Table' }),
      ],
    },
    { properties: { page: page({ pageNumbers: { start: 1, formatType: NumberFormat.DECIMAL } }) }, headers: { default: header() }, footers: { default: footer() }, children: chapters },
  ],
});

const outDir = process.argv[2] || __dirname;
Packer.toBuffer(doc).then((buf) => {
  const f = path.join(outDir, 'Group_84_Project_Report.docx');
  fs.writeFileSync(f, buf);
  console.log('written', f, (buf.length / 1048576).toFixed(1) + ' MB');
});
