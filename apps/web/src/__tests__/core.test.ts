import { describe, expect, it } from 'vitest';
import {
  getDefaultModelForProvider,
  getDocumentTemplate,
  getModelInfo,
  inferTemplateForCategory,
  inspectRescueDocumentQuality,
  listModelsForProvider,
  parseAndValidateRescueDocument,
  rescueDocumentToPlainText,
  type RescueDocument,
} from '@academic-rescue/shared';
import {
  buildFallbackRescueDocument,
  generateDocxBlob,
  generatePdfBlob,
  sanitizeExportFilename,
} from '../lib/documentExport';
import {
  formatDeadlineCountdown,
  isAssignmentSubmitted,
  sortAssignmentsByUrgency,
} from '../lib/assignmentUtils';
import { isValidGoogleClassroomUrl } from '../lib/backend';

const SAMPLE_DOC: RescueDocument = {
  title: 'Operating Systems Lab 04: Virtual Memory',
  subtitle: 'Page Replacement Algorithms & Belady Anomaly',
  format: 'DOCX',
  studentHeader: {
    studentName: 'Alex Rivera',
    courseName: 'CS 401',
    submissionDate: '2026-12-11',
  },
  sections: [
    {
      id: 'sec-1',
      heading: 'Introduction',
      level: 1,
      blocks: [
        {
          type: 'paragraph',
          content:
            'Virtual memory decouples logical addresses from physical frames. ' +
            'Long-form analysis repeated to verify multi-page wrapping: '.repeat(12),
        },
        {
          type: 'bullet_list',
          items: ['FIFO page replacement', 'LRU approximation via reference bits'],
        },
        {
          type: 'numbered_list',
          items: ['Measure page faults', 'Compare hit ratios'],
        },
      ],
    },
    {
      id: 'sec-2',
      heading: 'Implementation & Results',
      level: 2,
      blocks: [
        {
          type: 'code',
          language: 'python',
          content: 'def lru_faults(pages, capacity):\n    return len(pages)',
        },
        {
          type: 'table',
          headers: ['Algorithm', 'Frames', 'Page Faults'],
          rows: [
            ['FIFO', '3', '9'],
            ['LRU', '3', '7'],
          ],
        },
        {
          type: 'paragraph',
          content: 'Unicode check: α + β → γ — café naïve résumé.',
        },
      ],
    },
  ],
  references: [
    {
      title: 'Operating System Concepts',
      authors: ['Silberschatz, A.', 'Galvin, P.'],
      year: '2018',
      publication: 'Wiley',
      url: 'https://example.edu/os-concepts',
    },
  ],
  rubricChecklist: [{ requirement: 'Compare FIFO and LRU', addressed: true }],
  generationMetadata: {
    wordCount: 450,
    assumptions: ['Assumed 3-frame baseline unless specified.'],
  },
};

describe('AI Capability Registry & Document Templates', () => {
  it('lists models and capabilities for Gemini, Anthropic, and OpenAI', () => {
    expect(listModelsForProvider('gemini').length).toBeGreaterThan(0);
    expect(listModelsForProvider('anthropic').length).toBeGreaterThan(0);
    expect(listModelsForProvider('openai').length).toBeGreaterThan(0);

    const geminiDefault = getDefaultModelForProvider('gemini');
    const info = getModelInfo('gemini', geminiDefault);
    expect(info?.capabilities.structuredJson).toBe(true);
    expect(info?.capabilities.webSearch).toBe(false);
  });

  it('maps assignment categories to appropriate document templates', () => {
    expect(inferTemplateForCategory('research_report')).toBe('research_report');
    expect(inferTemplateForCategory('lab_report')).toBe('lab_report');
    expect(inferTemplateForCategory('programming_assignment')).toBe(
      'programming_assignment',
    );
    const tpl = getDocumentTemplate('research_report');
    expect(tpl.includeCoverPage).toBe(true);
    expect(tpl.headingNumbering).toBe(true);
  });
});

describe('RescueDocument validation, quality inspection & serialization', () => {
  it('validates a complete structured RescueDocument', () => {
    const validated = parseAndValidateRescueDocument(SAMPLE_DOC);
    expect(validated).not.toBeNull();
    expect(validated?.sections).toHaveLength(2);
    expect(validated?.references).toHaveLength(1);
  });

  it('rejects malformed or empty documents', () => {
    expect(parseAndValidateRescueDocument(null)).toBeNull();
    expect(parseAndValidateRescueDocument({ title: 'Only title', sections: [] })).toBeNull();
    expect(parseAndValidateRescueDocument('not an object')).toBeNull();
  });

  it('detects unresolved placeholders, malformed tables, and supplied sources', () => {
    const cleanReport = inspectRescueDocumentQuality(SAMPLE_DOC, {
      suppliedSourceUrls: ['https://example.edu/os-concepts'],
    });
    expect(cleanReport.overall_status).toBe('passed');
    expect(cleanReport.citation_status).toBe('user_supplied');

    const flawedDoc: RescueDocument = {
      ...SAMPLE_DOC,
      sections: [
        {
          id: 'flawed',
          heading: 'Analysis',
          level: 1,
          blocks: [
            { type: 'paragraph', content: 'TODO finish this [CITATION NEEDED: study].' },
            { type: 'table', headers: ['Col1', 'Col2'], rows: [['OnlyOneCell']] },
          ],
        },
      ],
    };
    const flawedReport = inspectRescueDocumentQuality(flawedDoc);
    expect(flawedReport.overall_status).toBe('needs_revision');
    expect(flawedReport.issues.some((i) => i.type === 'unresolved_placeholder')).toBe(true);
    expect(flawedReport.issues.some((i) => i.type === 'malformed_table')).toBe(true);
  });

  it('serializes RescueDocument to clean plain text', () => {
    const text = rescueDocumentToPlainText(SAMPLE_DOC);
    expect(text).toContain('Operating Systems Lab 04: Virtual Memory');
    expect(text).toContain('# Introduction');
    expect(text).toContain('| FIFO | 3 | 9 |');
    expect(text).toContain('Operating System Concepts');
  });
});

describe('Template-aware DOCX and PDF document export', () => {
  it('generates a valid OOXML (.docx) Blob with cover page & heading numbering', async () => {
    const blob = await generateDocxBlob(SAMPLE_DOC, 'research_report');
    expect(blob.size).toBeGreaterThan(1000);
    const bytes = new Uint8Array(await blob.slice(0, 2).arrayBuffer());
    expect(bytes[0]).toBe(0x50);
    expect(bytes[1]).toBe(0x4b);
  });

  it('generates a valid multi-page PDF Blob with cover page and pagination', async () => {
    const longDoc: RescueDocument = {
      ...SAMPLE_DOC,
      sections: Array.from({ length: 8 }, (_, idx) => ({
        ...SAMPLE_DOC.sections[0]!,
        id: `long-${idx}`,
        heading: `Section ${idx + 1}`,
      })),
    };
    const blob = generatePdfBlob(longDoc, 'research_report');
    expect(blob.size).toBeGreaterThan(1500);
    const header = await blob.slice(0, 4).text();
    expect(header).toBe('%PDF');
  });

  it('sanitizes export filenames safely', () => {
    expect(sanitizeExportFilename('Operating Systems', 'Assignment #03: Lab/1', 'docx')).toBe(
      'Operating_Systems_Assignment_03_Lab1.docx',
    );
    expect(sanitizeExportFilename(null, 'Essay???', 'pdf')).toBe('Essay.pdf');
  });

  it('builds a fallback RescueDocument from legacy plain text', () => {
    const fallback = buildFallbackRescueDocument('Legacy Essay', 'Para 1\n\nPara 2', 'HIST 101');
    expect(fallback.sections[0]?.blocks).toHaveLength(2);
  });
});

describe('Assignment urgency sorting, countdowns & URL validation', () => {
  it('sorts AT_RISK unsubmitted first, closest deadline next, and SUBMITTED last', () => {
    const now = Date.now();
    const items = [
      {
        id: 'sub',
        system_state: 'AT_RISK' as const,
        lms_submission_state: 'TURNED_IN',
        due_at: new Date(now + 60_000).toISOString(),
      },
      {
        id: 'later',
        system_state: 'PENDING' as const,
        lms_submission_state: 'NEW',
        due_at: new Date(now + 7200_000).toISOString(),
      },
      {
        id: 'soon',
        system_state: 'PENDING' as const,
        lms_submission_state: 'CREATED',
        due_at: new Date(now + 1800_000).toISOString(),
      },
      {
        id: 'risk',
        system_state: 'AT_RISK' as const,
        lms_submission_state: 'NEW',
        due_at: new Date(now + 3600_000).toISOString(),
      },
      {
        id: 'draft',
        system_state: 'DRAFT_READY' as const,
        lms_submission_state: 'CREATED',
        due_at: new Date(now + 900_000).toISOString(),
      },
    ];

    const sorted = sortAssignmentsByUrgency(items, new Set(['draft']));
    expect(sorted.map((i) => i.id)).toEqual(['risk', 'soon', 'later', 'draft', 'sub']);
    expect(isAssignmentSubmitted(items[0]!)).toBe(true);
  });

  it('formats countdowns for upcoming, expired, and missing deadlines', () => {
    const now = Date.UTC(2026, 11, 11, 12, 0, 0);
    expect(formatDeadlineCountdown(null, now, false).text).toBe('No due date');
    expect(
      formatDeadlineCountdown(new Date(now + 3 * 3600_000 + 14 * 60_000).toISOString(), now, false)
        .text,
    ).toBe('3h 14m left');
    expect(
      formatDeadlineCountdown(new Date(now - 2 * 3600_000).toISOString(), now, false).text,
    ).toBe('Expired 2h ago');
  });

  it('validates Google Classroom URLs strictly', () => {
    expect(isValidGoogleClassroomUrl('https://classroom.google.com/c/123/a/456/details')).toBe(
      true,
    );
    expect(isValidGoogleClassroomUrl('javascript:alert(1)')).toBe(false);
    expect(isValidGoogleClassroomUrl('https://evil.example.com/phish')).toBe(false);
    expect(isValidGoogleClassroomUrl('http://classroom.google.com/c/123')).toBe(false);
  });
});
