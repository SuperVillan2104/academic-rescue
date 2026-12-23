import type { AssignmentCategory } from './types';

export type DocumentTemplateId =
  | 'academic_essay'
  | 'research_report'
  | 'case_study'
  | 'lab_report'
  | 'technical_report'
  | 'literature_review'
  | 'business_report'
  | 'programming_assignment';

export interface DocumentTemplate {
  id: DocumentTemplateId;
  name: string;
  pageSize: 'A4' | 'LETTER';
  marginsMm: { top: number; right: number; bottom: number; left: number };
  fontFamily: 'Times New Roman' | 'Georgia' | 'Calibri' | 'Arial';
  headingFontFamily: 'Times New Roman' | 'Georgia' | 'Calibri' | 'Arial';
  baseFontSizePt: number;
  lineSpacing: 1.15 | 1.5 | 2.0;
  paragraphSpacingAfterPt: number;
  headingNumbering: boolean;
  includeCoverPage: boolean;
  includeTableOfContents: boolean;
  citationStyleDefault: 'APA' | 'MLA' | 'Chicago' | 'IEEE' | 'Harvard';
}

export const DOCUMENT_TEMPLATES: Record<DocumentTemplateId, DocumentTemplate> = {
  academic_essay: {
    id: 'academic_essay',
    name: 'Academic Essay (APA / Traditional)',
    pageSize: 'LETTER',
    marginsMm: { top: 25.4, right: 25.4, bottom: 25.4, left: 25.4 },
    fontFamily: 'Times New Roman',
    headingFontFamily: 'Times New Roman',
    baseFontSizePt: 12,
    lineSpacing: 2.0,
    paragraphSpacingAfterPt: 8,
    headingNumbering: false,
    includeCoverPage: false,
    includeTableOfContents: false,
    citationStyleDefault: 'APA',
  },
  research_report: {
    id: 'research_report',
    name: 'Research Report',
    pageSize: 'A4',
    marginsMm: { top: 25.4, right: 25.4, bottom: 25.4, left: 25.4 },
    fontFamily: 'Georgia',
    headingFontFamily: 'Georgia',
    baseFontSizePt: 11,
    lineSpacing: 1.5,
    paragraphSpacingAfterPt: 7,
    headingNumbering: true,
    includeCoverPage: true,
    includeTableOfContents: true,
    citationStyleDefault: 'APA',
  },
  case_study: {
    id: 'case_study',
    name: 'Case Study Analysis',
    pageSize: 'A4',
    marginsMm: { top: 25.4, right: 25.4, bottom: 25.4, left: 25.4 },
    fontFamily: 'Calibri',
    headingFontFamily: 'Calibri',
    baseFontSizePt: 11,
    lineSpacing: 1.15,
    paragraphSpacingAfterPt: 6,
    headingNumbering: true,
    includeCoverPage: true,
    includeTableOfContents: false,
    citationStyleDefault: 'Harvard',
  },
  lab_report: {
    id: 'lab_report',
    name: 'Laboratory Report',
    pageSize: 'A4',
    marginsMm: { top: 22, right: 22, bottom: 22, left: 22 },
    fontFamily: 'Arial',
    headingFontFamily: 'Arial',
    baseFontSizePt: 11,
    lineSpacing: 1.15,
    paragraphSpacingAfterPt: 6,
    headingNumbering: true,
    includeCoverPage: false,
    includeTableOfContents: false,
    citationStyleDefault: 'IEEE',
  },
  technical_report: {
    id: 'technical_report',
    name: 'Technical / Engineering Report',
    pageSize: 'A4',
    marginsMm: { top: 22, right: 22, bottom: 22, left: 22 },
    fontFamily: 'Calibri',
    headingFontFamily: 'Calibri',
    baseFontSizePt: 11,
    lineSpacing: 1.15,
    paragraphSpacingAfterPt: 6,
    headingNumbering: true,
    includeCoverPage: true,
    includeTableOfContents: true,
    citationStyleDefault: 'IEEE',
  },
  literature_review: {
    id: 'literature_review',
    name: 'Literature Review',
    pageSize: 'LETTER',
    marginsMm: { top: 25.4, right: 25.4, bottom: 25.4, left: 25.4 },
    fontFamily: 'Times New Roman',
    headingFontFamily: 'Times New Roman',
    baseFontSizePt: 12,
    lineSpacing: 2.0,
    paragraphSpacingAfterPt: 8,
    headingNumbering: false,
    includeCoverPage: false,
    includeTableOfContents: false,
    citationStyleDefault: 'APA',
  },
  business_report: {
    id: 'business_report',
    name: 'Business / Executive Report',
    pageSize: 'LETTER',
    marginsMm: { top: 22, right: 22, bottom: 22, left: 22 },
    fontFamily: 'Calibri',
    headingFontFamily: 'Calibri',
    baseFontSizePt: 11,
    lineSpacing: 1.15,
    paragraphSpacingAfterPt: 6,
    headingNumbering: true,
    includeCoverPage: true,
    includeTableOfContents: true,
    citationStyleDefault: 'Harvard',
  },
  programming_assignment: {
    id: 'programming_assignment',
    name: 'Programming & Systems Documentation',
    pageSize: 'A4',
    marginsMm: { top: 20, right: 20, bottom: 20, left: 20 },
    fontFamily: 'Arial',
    headingFontFamily: 'Arial',
    baseFontSizePt: 10.5,
    lineSpacing: 1.15,
    paragraphSpacingAfterPt: 6,
    headingNumbering: true,
    includeCoverPage: false,
    includeTableOfContents: false,
    citationStyleDefault: 'IEEE',
  },
};

export function getDocumentTemplate(id?: string | null): DocumentTemplate {
  if (id && id in DOCUMENT_TEMPLATES) {
    return DOCUMENT_TEMPLATES[id as DocumentTemplateId];
  }
  return DOCUMENT_TEMPLATES.academic_essay;
}

export function inferTemplateForCategory(
  category: AssignmentCategory,
): DocumentTemplateId {
  switch (category) {
    case 'research_paper':
    case 'research_report':
      return 'research_report';
    case 'case_study':
      return 'case_study';
    case 'lab_report':
      return 'lab_report';
    case 'technical_report':
    case 'project_documentation':
      return 'technical_report';
    case 'literature_review':
      return 'literature_review';
    case 'business_report':
    case 'presentation_content':
      return 'business_report';
    case 'programming_assignment':
      return 'programming_assignment';
    default:
      return 'academic_essay';
  }
}
