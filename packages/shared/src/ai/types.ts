/**
 * Provider-independent AI architecture contracts.
 */

export const AI_PROVIDER_IDS = ['gemini', 'anthropic', 'openai'] as const;
export type AIProviderId = (typeof AI_PROVIDER_IDS)[number];

export type AIUsageMode = 'built_in' | 'byok';

export interface ModelCapabilities {
  structuredJson: boolean;
  toolCalling: boolean;
  longContext: boolean;
  streaming: boolean;
  vision: boolean;
  webSearch: boolean;
  tokenUsageReporting: boolean;
}

export interface ModelInfo {
  id: string;
  provider: AIProviderId;
  displayName: string;
  contextWindow: number;
  capabilities: ModelCapabilities;
  notes?: string;
}

export interface ProviderCredentials {
  apiKey: string;
}

export interface ValidationResult {
  valid: boolean;
  error?: string;
  availableModels?: ModelInfo[];
}

export interface GenerationRequest {
  model: string;
  systemInstruction: string;
  prompt: string;
  temperature?: number;
  expectJson?: boolean;
  maxOutputTokens?: number;
}

export interface GenerationResult {
  text: string;
  provider: AIProviderId;
  model: string;
  inputTokens: number | null;
  outputTokens: number | null;
}

export interface UsageEstimate {
  estimatedInputTokens: number;
}

export interface AIProvider {
  readonly id: AIProviderId;
  readonly displayName: string;
  validateCredentials(credentials: ProviderCredentials): Promise<ValidationResult>;
  listAvailableModels(): Promise<ModelInfo[]>;
  generate(
    credentials: ProviderCredentials,
    request: GenerationRequest,
  ): Promise<GenerationResult>;
  estimateUsage?(request: GenerationRequest): Promise<UsageEstimate>;
}

export type AssignmentCategory =
  | 'academic_essay'
  | 'research_paper'
  | 'research_report'
  | 'case_study'
  | 'business_report'
  | 'technical_report'
  | 'lab_report'
  | 'literature_review'
  | 'project_documentation'
  | 'programming_assignment'
  | 'presentation_content'
  | 'short_answer'
  | 'general_written';

export interface ExtractedRequirements {
  title: string;
  topic: string;
  subject: string;
  academicLevel: string;
  category: AssignmentCategory;
  targetWordCount: number | null;
  minWordCount: number | null;
  maxWordCount: number | null;
  requiredSections: string[];
  requiredDeliverables: string[];
  citationStyle: 'APA' | 'MLA' | 'Chicago' | 'IEEE' | 'Harvard';
  requiredReferenceCount: number;
  outputFormat: 'DOCX' | 'PDF' | 'CODE' | 'TEXT';
  rubricCriteria: string[];
  programmingLanguage: string | null;
  missingClarifications: string[];
}

export interface OutlineSectionPlan {
  id: string;
  heading: string;
  level: 1 | 2 | 3;
  purpose: string;
  keyArguments: string[];
  proposedVisuals: string[];
  targetWordCount: number;
  rubricCriteriaCovered: string[];
}

export interface QualityIssue {
  type:
    | 'missing_requirement'
    | 'empty_section'
    | 'citation_mismatch'
    | 'unresolved_placeholder'
    | 'repetition'
    | 'word_count_deviation'
    | 'malformed_table';
  severity: 'high' | 'medium' | 'low';
  section?: string;
  description: string;
}

export type CitationVerificationStatus =
  | 'verified'
  | 'partially_verified'
  | 'user_supplied'
  | 'not_verified';

export interface QualityReport {
  overall_status: 'passed' | 'needs_revision';
  requirements_covered: number;
  requirements_total: number;
  issues: QualityIssue[];
  citation_status: CitationVerificationStatus;
  word_count: number;
  word_count_status: 'within_range' | 'below_target' | 'above_target' | 'no_target';
}
