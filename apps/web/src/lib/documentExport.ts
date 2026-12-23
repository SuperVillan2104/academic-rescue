/**
 * Template-Aware Structured Document Export Utilities (DOCX, PDF, Plain Text)
 *
 * Uses `RescueDocument` + `DocumentTemplate` as the single source of truth so
 * Word (.docx), PDF (.pdf), and Copy Text outputs maintain consistent structure,
 * typography, heading hierarchy, and pagination.
 */

import {
  AlignmentType,
  BorderStyle,
  Document,
  Footer,
  Header,
  HeadingLevel,
  Packer,
  PageBreak,
  PageNumber,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from 'docx';
import { jsPDF } from 'jspdf';
import {
  getDocumentTemplate,
  rescueDocumentToPlainText,
  type DocumentTemplate,
  type RescueDocument,
  type RescueReference,
} from '@academic-rescue/shared';

export function sanitizeExportFilename(
  courseName: string | null | undefined,
  assignmentTitle: string,
  extension: 'docx' | 'pdf',
): string {
  const cleanPart = (value: string) =>
    value
      .replace(/[^a-zA-Z0-9\s_-]/g, '')
      .trim()
      .replace(/\s+/g, '_');

  const coursePart = courseName ? cleanPart(courseName).slice(0, 32) : '';
  const titlePart = cleanPart(assignmentTitle).slice(0, 48) || 'Assignment_Draft';
  const base = coursePart ? `${coursePart}_${titlePart}` : titlePart;

  return `${base.replace(/_+/g, '_')}.${extension}`;
}

export function buildFallbackRescueDocument(
  title: string,
  rawContent: string,
  courseName?: string | null,
): RescueDocument {
  const paragraphs = rawContent
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter((p) => p.length > 0);

  return {
    title,
    format: 'DOCX',
    studentHeader: courseName ? { courseName } : undefined,
    sections: [
      {
        id: 'section-1',
        heading: 'Draft Content',
        level: 1,
        blocks:
          paragraphs.length > 0
            ? paragraphs.map((content) => ({ type: 'paragraph', content }))
            : [{ type: 'paragraph', content: 'No content yet.' }],
      },
    ],
    references: [],
  };
}

function formatReferenceLine(ref: RescueReference): string {
  const parts = [
    ref.authors?.join(', '),
    ref.year ? `(${ref.year})` : undefined,
    ref.title,
    ref.publication,
    ref.doi ? `DOI: ${ref.doi}` : undefined,
    ref.url,
  ].filter((p): p is string => Boolean(p));
  return parts.join('. ');
}

function mapHeadingLevel(level: 1 | 2 | 3) {
  switch (level) {
    case 1:
      return HeadingLevel.HEADING_1;
    case 2:
      return HeadingLevel.HEADING_2;
    case 3:
      return HeadingLevel.HEADING_3;
  }
}

function mmToTwips(mm: number): number {
  return Math.round((mm / 25.4) * 1440);
}

function mapPdfFont(fontFamily: DocumentTemplate['fontFamily']): 'times' | 'helvetica' {
  return fontFamily === 'Times New Roman' || fontFamily === 'Georgia'
    ? 'times'
    : 'helvetica';
}

/**
 * Generates a real Microsoft Word (.docx) Blob using the selected DocumentTemplate.
 */
export async function generateDocxBlob(
  doc: RescueDocument,
  templateId?: string | null,
): Promise<Blob> {
  const template = getDocumentTemplate(templateId);
  const children: Array<Paragraph | Table> = [];
  const baseHalfPt = Math.round(template.baseFontSizePt * 2);
  const lineTwips = Math.round(template.lineSpacing * 240);

  // Cover page when enabled by template
  if (template.includeCoverPage) {
    children.push(
      new Paragraph({
        text: doc.title,
        heading: HeadingLevel.TITLE,
        alignment: AlignmentType.CENTER,
        spacing: { before: 2400, after: 200 },
      }),
    );
    if (doc.subtitle) {
      children.push(
        new Paragraph({
          alignment: AlignmentType.CENTER,
          children: [
            new TextRun({
              text: doc.subtitle,
              italics: true,
              font: template.fontFamily,
              size: baseHalfPt + 4,
              color: '52525B',
            }),
          ],
          spacing: { after: 600 },
        }),
      );
    }
    if (doc.studentHeader) {
      const h = doc.studentHeader;
      const lines = [
        h.courseName ? `Course: ${h.courseName}` : undefined,
        h.studentName ? `Prepared by: ${h.studentName}` : undefined,
        h.institution ? `Institution: ${h.institution}` : undefined,
        h.submissionDate ? `Date: ${h.submissionDate}` : undefined,
      ].filter((p): p is string => Boolean(p));

      for (const l of lines) {
        children.push(
          new Paragraph({
            alignment: AlignmentType.CENTER,
            children: [
              new TextRun({
                text: l,
                font: template.fontFamily,
                size: baseHalfPt,
                color: '3F3F46',
              }),
            ],
            spacing: { after: 100 },
          }),
        );
      }
    }
    children.push(new Paragraph({ children: [new PageBreak()] }));
  } else {
    children.push(
      new Paragraph({
        text: doc.title,
        heading: HeadingLevel.TITLE,
        spacing: { after: 120 },
      }),
    );

    if (doc.subtitle) {
      children.push(
        new Paragraph({
          children: [
            new TextRun({
              text: doc.subtitle,
              italics: true,
              font: template.fontFamily,
              color: '52525B',
              size: baseHalfPt,
            }),
          ],
          spacing: { after: 160 },
        }),
      );
    }

    if (doc.studentHeader) {
      const h = doc.studentHeader;
      const headerParts = [
        h.studentName ? `Student: ${h.studentName}` : undefined,
        h.courseName ? `Course: ${h.courseName}` : undefined,
        h.institution ? `Institution: ${h.institution}` : undefined,
        h.submissionDate ? `Date: ${h.submissionDate}` : undefined,
      ].filter((p): p is string => Boolean(p));

      if (headerParts.length > 0) {
        children.push(
          new Paragraph({
            children: [
              new TextRun({
                text: headerParts.join('  |  '),
                font: template.fontFamily,
                size: baseHalfPt - 2,
                color: '52525B',
              }),
            ],
            spacing: { after: 240 },
            border: {
              bottom: {
                color: 'D4D4D8',
                space: 6,
                style: BorderStyle.SINGLE,
                size: 6,
              },
            },
          }),
        );
      }
    }
  }

  let topSectionCount = 0;
  doc.sections.forEach((section) => {
    let headingText = section.heading;
    if (template.headingNumbering && section.level === 1) {
      topSectionCount += 1;
      if (!/^\d+\./.test(headingText)) {
        headingText = `${topSectionCount}. ${headingText}`;
      }
    }

    children.push(
      new Paragraph({
        text: headingText,
        heading: mapHeadingLevel(section.level),
        keepNext: true,
        spacing: { before: 240, after: 120 },
      }),
    );

    for (const block of section.blocks) {
      switch (block.type) {
        case 'paragraph':
          children.push(
            new Paragraph({
              children: [
                new TextRun({
                  text: block.content,
                  font: template.fontFamily,
                  size: baseHalfPt,
                }),
              ],
              spacing: {
                after: template.paragraphSpacingAfterPt * 20,
                line: lineTwips,
              },
            }),
          );
          break;

        case 'bullet_list':
          for (const item of block.items) {
            children.push(
              new Paragraph({
                children: [
                  new TextRun({
                    text: item,
                    font: template.fontFamily,
                    size: baseHalfPt,
                  }),
                ],
                bullet: { level: 0 },
                spacing: { after: 80, line: lineTwips },
              }),
            );
          }
          break;

        case 'numbered_list':
          block.items.forEach((item, idx) => {
            children.push(
              new Paragraph({
                children: [
                  new TextRun({
                    text: `${idx + 1}. `,
                    bold: true,
                    font: template.fontFamily,
                    size: baseHalfPt,
                  }),
                  new TextRun({
                    text: item,
                    font: template.fontFamily,
                    size: baseHalfPt,
                  }),
                ],
                indent: { left: 360 },
                spacing: { after: 80, line: lineTwips },
              }),
            );
          });
          break;

        case 'code': {
          const codeLines = block.content.split(/\r?\n/);
          for (const line of codeLines) {
            children.push(
              new Paragraph({
                children: [
                  new TextRun({
                    text: line || ' ',
                    font: 'Consolas',
                    size: 19,
                  }),
                ],
                shading: {
                  type: ShadingType.CLEAR,
                  color: 'auto',
                  fill: 'F4F4F5',
                },
                indent: { left: 240, right: 240 },
                spacing: { after: 20 },
              }),
            );
          }
          children.push(new Paragraph({ text: '', spacing: { after: 100 } }));
          break;
        }

        case 'table': {
          const tableRows: TableRow[] = [];
          if (block.headers.length > 0) {
            tableRows.push(
              new TableRow({
                tableHeader: true,
                children: block.headers.map(
                  (headerText) =>
                    new TableCell({
                      shading: {
                        type: ShadingType.CLEAR,
                        color: 'auto',
                        fill: 'E4E4E7',
                      },
                      children: [
                        new Paragraph({
                          children: [
                            new TextRun({
                              text: headerText,
                              bold: true,
                              font: template.fontFamily,
                              size: 20,
                            }),
                          ],
                        }),
                      ],
                    }),
                ),
              }),
            );
          }
          for (const row of block.rows) {
            tableRows.push(
              new TableRow({
                children: row.map(
                  (cellText) =>
                    new TableCell({
                      children: [
                        new Paragraph({
                          children: [
                            new TextRun({
                              text: cellText,
                              font: template.fontFamily,
                              size: 20,
                            }),
                          ],
                        }),
                      ],
                    }),
                ),
              }),
            );
          }
          if (tableRows.length > 0) {
            children.push(
              new Table({
                width: { size: 100, type: WidthType.PERCENTAGE },
                rows: tableRows,
              }),
            );
            children.push(new Paragraph({ text: '', spacing: { after: 120 } }));
          }
          break;
        }
      }
    }
  });

  if (doc.references.length > 0) {
    children.push(
      new Paragraph({
        text: 'References',
        heading: HeadingLevel.HEADING_1,
        keepNext: true,
        spacing: { before: 280, after: 120 },
      }),
    );

    doc.references.forEach((ref, idx) => {
      children.push(
        new Paragraph({
          children: [
            new TextRun({
              text: `${idx + 1}. `,
              bold: true,
              font: template.fontFamily,
              size: baseHalfPt - 1,
            }),
            new TextRun({
              text: formatReferenceLine(ref),
              font: template.fontFamily,
              size: baseHalfPt - 1,
            }),
          ],
          indent: { left: 360, hanging: 360 },
          spacing: { after: 100, line: lineTwips },
        }),
      );
    });
  }

  const wordDoc = new Document({
    styles: {
      default: {
        document: {
          run: {
            font: template.fontFamily,
            size: baseHalfPt,
          },
        },
      },
    },
    sections: [
      {
        properties: {
          page: {
            margin: {
              top: mmToTwips(template.marginsMm.top),
              right: mmToTwips(template.marginsMm.right),
              bottom: mmToTwips(template.marginsMm.bottom),
              left: mmToTwips(template.marginsMm.left),
            },
          },
        },
        headers: {
          default: new Header({
            children: [
              new Paragraph({
                alignment: AlignmentType.RIGHT,
                children: [
                  new TextRun({
                    text: doc.title,
                    font: template.fontFamily,
                    size: 18,
                    color: '71717A',
                  }),
                ],
              }),
            ],
          }),
        },
        footers: {
          default: new Footer({
            children: [
              new Paragraph({
                alignment: AlignmentType.CENTER,
                children: [
                  new TextRun({ text: 'Page ', font: template.fontFamily, size: 18, color: '71717A' }),
                  new TextRun({
                    children: [PageNumber.CURRENT],
                    font: template.fontFamily,
                    size: 18,
                    color: '71717A',
                  }),
                  new TextRun({ text: ' of ', font: template.fontFamily, size: 18, color: '71717A' }),
                  new TextRun({
                    children: [PageNumber.TOTAL_PAGES],
                    font: template.fontFamily,
                    size: 18,
                    color: '71717A',
                  }),
                ],
              }),
            ],
          }),
        },
        children,
      },
    ],
  });

  return Packer.toBlob(wordDoc);
}

/**
 * Generates a multi-page PDF Blob using the selected DocumentTemplate,
 * with keep-together heading protection, margins, tables, and page numbers.
 */
export function generatePdfBlob(
  doc: RescueDocument,
  templateId?: string | null,
): Blob {
  const template = getDocumentTemplate(templateId);
  const pdf = new jsPDF({
    unit: 'mm',
    format: template.pageSize.toLowerCase() as 'a4' | 'letter',
    orientation: 'portrait',
  });
  const pdfFont = mapPdfFont(template.fontFamily);
  const pageWidth = pdf.internal.pageSize.getWidth();
  const pageHeight = pdf.internal.pageSize.getHeight();
  const { left: marginLeft, right: marginRight, top: marginTop, bottom: marginBottom } =
    template.marginsMm;
  const maxLineWidth = pageWidth - marginLeft - marginRight;
  const lineHeightFactor = template.lineSpacing * 4.4;
  let y = marginTop;

  function ensureSpace(neededMm: number) {
    if (y + neededMm > pageHeight - marginBottom) {
      pdf.addPage();
      y = marginTop;
    }
  }

  function writeWrappedText(
    text: string,
    fontSize: number,
    lineHeightMm: number,
    options?: {
      bold?: boolean;
      italic?: boolean;
      font?: 'times' | 'helvetica' | 'courier';
      indentMm?: number;
      color?: [number, number, number];
      align?: 'left' | 'center';
    },
  ) {
    const indent = options?.indentMm ?? 0;
    const fontFamily = options?.font ?? pdfFont;
    const style = options?.bold
      ? options?.italic
        ? 'bolditalic'
        : 'bold'
      : options?.italic
        ? 'italic'
        : 'normal';

    pdf.setFont(fontFamily, style);
    pdf.setFontSize(fontSize);
    if (options?.color) {
      pdf.setTextColor(options.color[0], options.color[1], options.color[2]);
    } else {
      pdf.setTextColor(24, 24, 27);
    }

    const lines = pdf.splitTextToSize(text, maxLineWidth - indent) as string[];
    for (const line of lines) {
      ensureSpace(lineHeightMm);
      if (options?.align === 'center') {
        pdf.text(line, pageWidth / 2, y, { align: 'center' });
      } else {
        pdf.text(line, marginLeft + indent, y);
      }
      y += lineHeightMm;
    }
  }

  if (template.includeCoverPage) {
    y = pageHeight * 0.34;
    writeWrappedText(doc.title, 20, 8.5, { bold: true, align: 'center' });
    y += 3;
    if (doc.subtitle) {
      writeWrappedText(doc.subtitle, 12, 6, {
        italic: true,
        color: [82, 82, 91],
        align: 'center',
      });
      y += 8;
    }
    if (doc.studentHeader) {
      const h = doc.studentHeader;
      const lines = [
        h.courseName ? `Course: ${h.courseName}` : undefined,
        h.studentName ? `Prepared by: ${h.studentName}` : undefined,
        h.institution ? `Institution: ${h.institution}` : undefined,
        h.submissionDate ? `Date: ${h.submissionDate}` : undefined,
      ].filter((p): p is string => Boolean(p));
      for (const l of lines) {
        writeWrappedText(l, 11, 5.5, { color: [63, 63, 70], align: 'center' });
      }
    }
    pdf.addPage();
    y = marginTop;
  } else {
    writeWrappedText(doc.title, 18, 7.5, { bold: true });
    y += 1.5;

    if (doc.subtitle) {
      writeWrappedText(doc.subtitle, 11, 5.5, { italic: true, color: [82, 82, 91] });
      y += 2;
    }

    if (doc.studentHeader) {
      const h = doc.studentHeader;
      const headerParts = [
        h.studentName ? `Student: ${h.studentName}` : undefined,
        h.courseName ? `Course: ${h.courseName}` : undefined,
        h.institution ? `Institution: ${h.institution}` : undefined,
        h.submissionDate ? `Date: ${h.submissionDate}` : undefined,
      ].filter((p): p is string => Boolean(p));

      if (headerParts.length > 0) {
        writeWrappedText(headerParts.join('  |  '), 9.5, 4.8, { color: [82, 82, 91] });
        y += 2;
        pdf.setDrawColor(212, 212, 216);
        pdf.line(marginLeft, y, pageWidth - marginRight, y);
        y += 5;
      }
    }
  }

  let topSectionCount = 0;
  for (const section of doc.sections) {
    y += 3;
    let headingText = section.heading;
    if (template.headingNumbering && section.level === 1) {
      topSectionCount += 1;
      if (!/^\d+\./.test(headingText)) {
        headingText = `${topSectionCount}. ${headingText}`;
      }
    }
    const headingSize = section.level === 1 ? 14 : section.level === 2 ? 12 : 11;
    // Keep-together: ensure heading + at least 14mm for following content fit before page break
    ensureSpace(16);
    writeWrappedText(headingText, headingSize, 6.2, { bold: true });
    y += 1.5;

    for (const block of section.blocks) {
      switch (block.type) {
        case 'paragraph':
          writeWrappedText(block.content, template.baseFontSizePt, lineHeightFactor);
          y += 2.5;
          break;

        case 'bullet_list':
          for (const item of block.items) {
            writeWrappedText(`•  ${item}`, template.baseFontSizePt, lineHeightFactor, {
              indentMm: 4,
            });
            y += 1;
          }
          y += 2;
          break;

        case 'numbered_list':
          block.items.forEach((item, idx) => {
            writeWrappedText(
              `${idx + 1}.  ${item}`,
              template.baseFontSizePt,
              lineHeightFactor,
              { indentMm: 4 },
            );
            y += 1;
          });
          y += 2;
          break;

        case 'code': {
          const codeLines = block.content.split(/\r?\n/);
          for (const line of codeLines) {
            writeWrappedText(line || ' ', 9, 4.4, {
              font: 'courier',
              indentMm: 4,
              color: [39, 39, 42],
            });
          }
          y += 3;
          break;
        }

        case 'table': {
          const colCount = Math.max(block.headers.length, block.rows[0]?.length ?? 1);
          const colWidth = maxLineWidth / Math.max(1, colCount);

          const drawRow = (cells: string[], isHeader: boolean) => {
            pdf.setFont(pdfFont, isHeader ? 'bold' : 'normal');
            pdf.setFontSize(9.5);
            const wrappedCells = cells.map(
              (c) => pdf.splitTextToSize(c, colWidth - 4) as string[],
            );
            const maxLines = Math.max(1, ...wrappedCells.map((w) => w.length));
            const rowHeight = maxLines * 4.5 + 3;
            ensureSpace(rowHeight);

            if (isHeader) {
              pdf.setFillColor(244, 244, 245);
              pdf.rect(marginLeft, y - 3.5, maxLineWidth, rowHeight, 'F');
            }

            pdf.setDrawColor(212, 212, 216);
            pdf.rect(marginLeft, y - 3.5, maxLineWidth, rowHeight, 'S');

            wrappedCells.forEach((cellLines, colIdx) => {
              const x = marginLeft + colIdx * colWidth + 2;
              cellLines.forEach((line, lineIdx) => {
                pdf.text(line, x, y + lineIdx * 4.5);
              });
            });

            y += rowHeight;
          };

          if (block.headers.length > 0) drawRow(block.headers, true);
          for (const row of block.rows) drawRow(row, false);
          y += 3;
          break;
        }
      }
    }
  }

  if (doc.references.length > 0) {
    y += 4;
    ensureSpace(16);
    writeWrappedText('References', 14, 6.5, { bold: true });
    y += 1.5;
    doc.references.forEach((ref, idx) => {
      writeWrappedText(`${idx + 1}. ${formatReferenceLine(ref)}`, 9.5, 4.8, {
        indentMm: 3,
      });
      y += 1.5;
    });
  }

  // Running header (skip page 1 if cover page) & page numbering footer
  const totalPages = pdf.getNumberOfPages();
  for (let i = 1; i <= totalPages; i += 1) {
    pdf.setPage(i);
    if (!(template.includeCoverPage && i === 1)) {
      pdf.setFont(pdfFont, 'normal');
      pdf.setFontSize(8.5);
      pdf.setTextColor(113, 113, 122);
      pdf.text(doc.title.slice(0, 64), pageWidth - marginRight, 11, { align: 'right' });
    }
    pdf.setFont(pdfFont, 'normal');
    pdf.setFontSize(8.5);
    pdf.setTextColor(113, 113, 122);
    pdf.text(`Page ${i} of ${totalPages}`, pageWidth / 2, pageHeight - 10, {
      align: 'center',
    });
  }

  return pdf.output('blob');
}

export function getPlainTextExport(doc: RescueDocument): string {
  return rescueDocumentToPlainText(doc);
}

export function triggerBrowserDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
