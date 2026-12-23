/**
 * @academic-rescue/shared — Core Domain Types, State Machines & Structured Document Schema
 *
 * Strictly separates Google Classroom's LMS submission lifecycle from our
 * internal proactive rescue state machine to prevent race conditions and
 * ensure human-in-the-loop review before any manual submission.
 */

export const LMS_SUBMISSION_STATES = [
  'NEW',
  'CREATED',
  'TURNED_IN',
  'RETURNED',
  'RECLAIMED_BY_STUDENT',
] as const;

export type LmsSubmissionState = (typeof LMS_SUBMISSION_STATES)[number];

export const SYSTEM_STATES = [
  'NO_DUE_DATE',
  'UPCOMING',
  'PENDING',
  'AT_RISK',
  'RESCUE_PROCESSING',
  'DRAFT_READY',
  'UNDER_REVIEW',
  'SUBMITTED',
  'OVERDUE',
  'FAILED',
] as const;

export type SystemState = (typeof SYSTEM_STATES)[number];

export type RescueDeliverableFormat = 'DOCX' | 'PDF' | 'CODE' | 'TEXT';

export interface RescueStudentHeader {
  studentName?: string;
  courseName?: string;
  institution?: string;
  submissionDate?: string;
}

export type RescueBlock =
  | {
      type: 'paragraph';
      content: string;
    }
  | {
      type: 'bullet_list';
      items: string[];
    }
  | {
      type: 'numbered_list';
      items: string[];
    }
  | {
      type: 'code';
      language?: string;
      content: string;
    }
  | {
      type: 'table';
      headers: string[];
      rows: string[][];
    };

export interface RescueSection {
  id: string;
  heading: string;
  level: 1 | 2 | 3;
  blocks: RescueBlock[];
}

export interface RescueReference {
  title: string;
  authors?: string[];
  publication?: string;
  year?: string;
  url?: string;
  doi?: string;
  citationStyle?: string;
}

export interface RescueRubricItem {
  requirement: string;
  addressed: boolean;
}

export interface RescueGenerationMetadata {
  wordCount?: number;
  assumptions?: string[];
  verificationNotes?: string[];
}

export interface RescueDocument {
  title: string;
  subtitle?: string;
  format: RescueDeliverableFormat;
  studentHeader?: RescueStudentHeader;
  sections: RescueSection[];
  references: RescueReference[];
  rubricChecklist?: RescueRubricItem[];
  generationMetadata?: RescueGenerationMetadata;
}

export interface Course {
  id: string;
  userId: string;
  googleCourseId: string;
  name: string;
  section: string | null;
  courseState: 'ACTIVE' | 'ARCHIVED' | 'PROVISIONED' | 'DECLINED' | 'SUSPENDED';
  alternateLink: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface Assignment {
  id: string;
  userId: string;
  courseId: string;
  googleCourseworkId: string;
  googleSubmissionId: string | null;
  title: string;
  description: string | null;
  alternateLink: string | null;
  dueAt: string | null;
  maxPoints: number | null;
  lmsSubmissionState: LmsSubmissionState;
  systemState: SystemState;
  lastSyncedAt: string;
  createdAt: string;
  updatedAt: string;
}

export interface RescueDraft {
  id: string;
  userId: string;
  assignmentId: string;
  contentMarkdown: string;
  contentHtml: string | null;
  modelName: string;
  promptVersion: string;
  citationsNeededCount: number;
  studentEdited: boolean;
  reviewedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AssignmentWithRescue {
  assignment: Assignment;
  course: Pick<Course, 'id' | 'name' | 'section'>;
  latestDraft: RescueDraft | null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function asNonEmptyString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : undefined;
}

function asStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((item): item is string => typeof item === 'string')
    .map((item) => item.trim())
    .filter((item) => item.length > 0);
}

function normalizeBlock(raw: unknown): RescueBlock | null {
  if (!isRecord(raw) || typeof raw.type !== 'string') return null;

  switch (raw.type) {
    case 'paragraph': {
      const content = typeof raw.content === 'string' ? raw.content.trim() : '';
      return content ? { type: 'paragraph', content } : null;
    }
    case 'bullet_list': {
      const items = asStringArray(raw.items);
      return items.length > 0 ? { type: 'bullet_list', items } : null;
    }
    case 'numbered_list': {
      const items = asStringArray(raw.items);
      return items.length > 0 ? { type: 'numbered_list', items } : null;
    }
    case 'code': {
      const content = typeof raw.content === 'string' ? raw.content : '';
      if (!content.trim()) return null;
      const language = asNonEmptyString(raw.language);
      return language ? { type: 'code', language, content } : { type: 'code', content };
    }
    case 'table': {
      const headers = asStringArray(raw.headers);
      const rawRows = Array.isArray(raw.rows) ? raw.rows : [];
      const rows = rawRows
        .filter((r): r is unknown[] => Array.isArray(r))
        .map((r) => r.map((cell) => (typeof cell === 'string' ? cell : String(cell ?? ''))));
      if (headers.length === 0 && rows.length === 0) return null;
      return { type: 'table', headers, rows };
    }
    default:
      return null;
  }
}

/**
 * Runtime validator and normalizer for AI-generated RescueDocument JSON.
 * Returns null if the payload is malformed or contains no usable sections.
 */
export function parseAndValidateRescueDocument(raw: unknown): RescueDocument | null {
  if (!isRecord(raw)) return null;

  const title = asNonEmptyString(raw.title);
  if (!title) return null;

  const formatRaw = raw.format;
  const format: RescueDeliverableFormat =
    formatRaw === 'DOCX' ||
    formatRaw === 'PDF' ||
    formatRaw === 'CODE' ||
    formatRaw === 'TEXT'
      ? formatRaw
      : 'DOCX';

  const rawSections = Array.isArray(raw.sections) ? raw.sections : [];
  const sections: RescueSection[] = [];

  for (let i = 0; i < rawSections.length; i += 1) {
    const s = rawSections[i];
    if (!isRecord(s)) continue;
    const heading = asNonEmptyString(s.heading);
    if (!heading) continue;
    const level: 1 | 2 | 3 = s.level === 1 || s.level === 2 || s.level === 3 ? s.level : 2;
    const rawBlocks = Array.isArray(s.blocks) ? s.blocks : [];
    const blocks = rawBlocks
      .map(normalizeBlock)
      .filter((b): b is RescueBlock => b !== null);

    if (blocks.length === 0) continue;

    sections.push({
      id: asNonEmptyString(s.id) ?? `section-${i + 1}`,
      heading,
      level,
      blocks,
    });
  }

  if (sections.length === 0) return null;

  const rawRefs = Array.isArray(raw.references) ? raw.references : [];
  const references: RescueReference[] = [];
  for (const r of rawRefs) {
    if (!isRecord(r)) continue;
    const refTitle = asNonEmptyString(r.title);
    if (!refTitle) continue;
    const ref: RescueReference = { title: refTitle };
    const authors = asStringArray(r.authors);
    if (authors.length > 0) ref.authors = authors;
    const pub = asNonEmptyString(r.publication);
    if (pub) ref.publication = pub;
    const year = asNonEmptyString(r.year);
    if (year) ref.year = year;
    const url = asNonEmptyString(r.url);
    if (url) ref.url = url;
    const doi = asNonEmptyString(r.doi);
    if (doi) ref.doi = doi;
    const citationStyle = asNonEmptyString(r.citationStyle);
    if (citationStyle) ref.citationStyle = citationStyle;
    references.push(ref);
  }

  const doc: RescueDocument = {
    title,
    format,
    sections,
    references,
  };

  const subtitle = asNonEmptyString(raw.subtitle);
  if (subtitle) doc.subtitle = subtitle;

  if (isRecord(raw.studentHeader)) {
    const header: RescueStudentHeader = {};
    const studentName = asNonEmptyString(raw.studentHeader.studentName);
    const courseName = asNonEmptyString(raw.studentHeader.courseName);
    const institution = asNonEmptyString(raw.studentHeader.institution);
    const submissionDate = asNonEmptyString(raw.studentHeader.submissionDate);
    if (studentName) header.studentName = studentName;
    if (courseName) header.courseName = courseName;
    if (institution) header.institution = institution;
    if (submissionDate) header.submissionDate = submissionDate;
    if (Object.keys(header).length > 0) doc.studentHeader = header;
  }

  if (Array.isArray(raw.rubricChecklist)) {
    const rubric: RescueRubricItem[] = [];
    for (const item of raw.rubricChecklist) {
      if (!isRecord(item)) continue;
      const req = asNonEmptyString(item.requirement);
      if (!req) continue;
      rubric.push({
        requirement: req,
        addressed: Boolean(item.addressed),
      });
    }
    if (rubric.length > 0) doc.rubricChecklist = rubric;
  }

  if (isRecord(raw.generationMetadata)) {
    const meta: RescueGenerationMetadata = {};
    if (typeof raw.generationMetadata.wordCount === 'number' && Number.isFinite(raw.generationMetadata.wordCount)) {
      meta.wordCount = Math.max(0, Math.round(raw.generationMetadata.wordCount));
    }
    const assumptions = asStringArray(raw.generationMetadata.assumptions);
    if (assumptions.length > 0) meta.assumptions = assumptions;
    const verificationNotes = asStringArray(raw.generationMetadata.verificationNotes);
    if (verificationNotes.length > 0) meta.verificationNotes = verificationNotes;
    if (Object.keys(meta).length > 0) doc.generationMetadata = meta;
  }

  return doc;
}

/**
 * Serializes a structured RescueDocument into clean plain text / Markdown
 * so Copy Text and fallback text views stay 100% consistent with DOCX/PDF exports.
 */
export function rescueDocumentToPlainText(doc: RescueDocument): string {
  const lines: string[] = [doc.title];
  if (doc.subtitle) {
    lines.push(doc.subtitle);
  }
  lines.push('');

  if (doc.studentHeader) {
    const h = doc.studentHeader;
    if (h.courseName) lines.push(`Course: ${h.courseName}`);
    if (h.studentName) lines.push(`Student: ${h.studentName}`);
    if (h.submissionDate) lines.push(`Date: ${h.submissionDate}`);
    lines.push('');
  }

  for (const section of doc.sections) {
    lines.push(`${'#'.repeat(section.level)} ${section.heading}`);
    lines.push('');
    for (const block of section.blocks) {
      switch (block.type) {
        case 'paragraph':
          lines.push(block.content, '');
          break;
        case 'bullet_list':
          for (const item of block.items) lines.push(`- ${item}`);
          lines.push('');
          break;
        case 'numbered_list':
          block.items.forEach((item, idx) => lines.push(`${idx + 1}. ${item}`));
          lines.push('');
          break;
        case 'code':
          lines.push(`\`\`\`${block.language ?? ''}`, block.content, '```', '');
          break;
        case 'table':
          if (block.headers.length > 0) {
            lines.push(`| ${block.headers.join(' | ')} |`);
            lines.push(`| ${block.headers.map(() => '---').join(' | ')} |`);
          }
          for (const row of block.rows) {
            lines.push(`| ${row.join(' | ')} |`);
          }
          lines.push('');
          break;
      }
    }
  }

  if (doc.references.length > 0) {
    lines.push('## References', '');
    doc.references.forEach((ref, idx) => {
      const parts = [
        ref.authors?.join(', '),
        ref.year ? `(${ref.year})` : undefined,
        ref.title,
        ref.publication,
        ref.doi ? `DOI: ${ref.doi}` : undefined,
        ref.url,
      ].filter((p): p is string => Boolean(p));
      lines.push(`${idx + 1}. ${parts.join('. ')}`);
    });
    lines.push('');
  }

  return lines.join('\n').trim();
}

export * from './ai/types';
export * from './ai/capabilityRegistry';
export * from './ai/documentTemplates';
export * from './ai/qualityInspector';
