/**
 * AWS Lambda: generate-rescue
 *
 * Generates structured RescueDocument JSON (DOCX | PDF | CODE | TEXT) via Gemini
 * with prompt-injection isolation (`<untrusted_assignment_instructions>`) and
 * transient demand fallback (gemini-3.5-flash-lite -> gemini-3.6-flash -> gemini-3.8-flash).
 */

import {
  getHeader,
  handleCorsPreflight,
  jsonResponse,
  parseJsonBody,
  verifyCronSecret,
  type LambdaHttpEvent,
  type LambdaHttpResponse,
} from '../shared/http.js';
import { generateStructuredDraftWithGemini } from '../shared/gemini.js';

interface GenerateRescueBody {
  assignment_id?: string;
  course_name?: string;
  title?: string;
  description?: string;
  max_points?: number | null;
  preferred_format?: 'DOCX' | 'PDF' | 'CODE' | 'TEXT';
  model_override?: string;
  practice_mode?: boolean;
}

export async function handler(event: LambdaHttpEvent): Promise<LambdaHttpResponse> {
  const preflight = handleCorsPreflight(event);
  if (preflight) return preflight;

  const isInternalCron = verifyCronSecret(event);
  const authHeader = getHeader(event, 'authorization');
  if (!isInternalCron && !authHeader?.startsWith('Bearer ')) {
    return jsonResponse(401, { error: 'Unauthorized: bearer token or x-cron-secret required.' });
  }

  const body = parseJsonBody<GenerateRescueBody>(event);
  if (!body?.assignment_id) {
    return jsonResponse(400, { error: 'Missing required field: assignment_id.' });
  }

  try {
    const result = await generateStructuredDraftWithGemini({
      courseName: body.course_name ?? 'Course',
      assignmentTitle: body.title ?? 'Assignment',
      description: body.description ?? '',
      maxPoints: body.max_points ?? null,
      preferredFormat: body.preferred_format,
      requestedModel: body.model_override,
    });

    const structured = JSON.parse(result.rawText) as Record<string, unknown>;

    return jsonResponse(200, {
      success: true,
      provider: 'gemini',
      model: result.modelUsed,
      structured_content: structured,
      input_tokens: result.inputTokens,
      output_tokens: result.outputTokens,
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Rescue generation failed.';
    return jsonResponse(500, { error: message });
  }
}
