import type { RescueDocument } from '../types';
import type {
  CitationVerificationStatus,
  ExtractedRequirements,
  QualityIssue,
  QualityReport,
} from './types';

export function countRescueDocumentWords(doc: RescueDocument): number {
  let words = 0;
  const countStr = (s: string) => {
    const trimmed = s.trim();
    if (!trimmed) return 0;
    return trimmed.split(/\s+/).length;
  };

  words += countStr(doc.title);
  if (doc.subtitle) words += countStr(doc.subtitle);

  for (const section of doc.sections) {
    words += countStr(section.heading);
    for (const block of section.blocks) {
      switch (block.type) {
        case 'paragraph':
          words += countStr(block.content);
          break;
        case 'bullet_list':
        case 'numbered_list':
          for (const item of block.items) words += countStr(item);
          break;
        case 'code':
          words += countStr(block.content);
          break;
        case 'table':
          for (const h of block.headers) words += countStr(h);
          for (const row of block.rows) {
            for (const cell of row) words += countStr(cell);
          }
          break;
      }
    }
  }

  return words;
}

/**
 * Deterministic pre-export and academic quality inspector.
 * Validates structure, placeholders, tables, citations, and word counts
 * without fabricating arbitrary numeric scores.
 */
export function inspectRescueDocumentQuality(
  doc: RescueDocument,
  options?: {
    requirements?: ExtractedRequirements | null;
    suppliedSourceUrls?: string[];
  },
): QualityReport {
  const issues: QualityIssue[] = [];
  const wordCount = countRescueDocumentWords(doc);

  if (doc.sections.length === 0) {
    issues.push({
      type: 'empty_section',
      severity: 'high',
      description: 'Document contains no sections.',
    });
  }

  const seenUrls = new Set<string>();
  const seenTitles = new Set<string>();
  let hasUnresolvedCitationPlaceholder = false;

  for (const section of doc.sections) {
    if (section.blocks.length === 0) {
      issues.push({
        type: 'empty_section',
        severity: 'high',
        section: section.heading,
        description: `Section "${section.heading}" has no content blocks.`,
      });
    }

    for (const block of section.blocks) {
      if (block.type === 'paragraph') {
        if (/\[CITATION NEEDED:/i.test(block.content)) {
          hasUnresolvedCitationPlaceholder = true;
          issues.push({
            type: 'unresolved_placeholder',
            severity: 'medium',
            section: section.heading,
            description: `Section "${section.heading}" contains an unresolved [CITATION NEEDED] placeholder that requires a verified source.`,
          });
        }
        if (/(\[TODO|\bTODO\b|\bTBD\b|INSERT HERE)/i.test(block.content)) {
          issues.push({
            type: 'unresolved_placeholder',
            severity: 'high',
            section: section.heading,
            description: `Section "${section.heading}" contains an unresolved draft placeholder.`,
          });
        }
      } else if (block.type === 'table') {
        const expectedCols = block.headers.length;
        const hasMalformedRow = block.rows.some(
          (row) => expectedCols > 0 && row.length !== expectedCols,
        );
        if (hasMalformedRow) {
          issues.push({
            type: 'malformed_table',
            severity: 'medium',
            section: section.heading,
            description: `A table in "${section.heading}" has rows whose column count does not match its headers.`,
          });
        }
      }
    }
  }

  for (const ref of doc.references) {
    const normTitle = ref.title.trim().toLowerCase();
    if (seenTitles.has(normTitle)) {
      issues.push({
        type: 'citation_mismatch',
        severity: 'low',
        description: `Duplicate reference detected: "${ref.title}".`,
      });
    }
    seenTitles.add(normTitle);

    if (ref.url) {
      if (seenUrls.has(ref.url)) {
        issues.push({
          type: 'citation_mismatch',
          severity: 'low',
          description: `Duplicate reference URL: ${ref.url}`,
        });
      }
      seenUrls.add(ref.url);
    }
  }

  let citationStatus: CitationVerificationStatus = 'not_verified';
  const suppliedUrls = new Set(options?.suppliedSourceUrls ?? []);
  if (doc.references.length === 0 && !hasUnresolvedCitationPlaceholder) {
    citationStatus = suppliedUrls.size > 0 ? 'user_supplied' : 'not_verified';
  } else if (doc.references.length > 0) {
    const allSupplied = doc.references.every(
      (r) => r.url && suppliedUrls.has(r.url),
    );
    citationStatus = allSupplied ? 'user_supplied' : 'partially_verified';
  }

  let wordCountStatus: QualityReport['word_count_status'] = 'no_target';
  const reqs = options?.requirements;
  if (reqs?.targetWordCount || reqs?.minWordCount || reqs?.maxWordCount) {
    const min = reqs.minWordCount ?? Math.round((reqs.targetWordCount ?? 0) * 0.8);
    const max = reqs.maxWordCount ?? Math.round((reqs.targetWordCount ?? 999999) * 1.25);
    if (wordCount < min) {
      wordCountStatus = 'below_target';
      issues.push({
        type: 'word_count_deviation',
        severity: 'medium',
        description: `Current word count (${wordCount}) is below the target minimum (${min} words).`,
      });
    } else if (wordCount > max) {
      wordCountStatus = 'above_target';
      issues.push({
        type: 'word_count_deviation',
        severity: 'low',
        description: `Current word count (${wordCount}) exceeds the target maximum (${max} words).`,
      });
    } else {
      wordCountStatus = 'within_range';
    }
  }

  const rubricItems = doc.rubricChecklist ?? [];
  const requirementsTotal =
    rubricItems.length > 0
      ? rubricItems.length
      : reqs?.rubricCriteria.length ?? doc.sections.length;
  const requirementsCovered =
    rubricItems.length > 0
      ? rubricItems.filter((r) => r.addressed).length
      : doc.sections.length;

  const hasHighSeverity = issues.some((i) => i.severity === 'high');

  return {
    overall_status: hasHighSeverity ? 'needs_revision' : 'passed',
    requirements_covered: requirementsCovered,
    requirements_total: requirementsTotal,
    issues,
    citation_status: citationStatus,
    word_count: wordCount,
    word_count_status: wordCountStatus,
  };
}
