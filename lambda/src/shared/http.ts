/**
 * Shared HTTP & Auth helpers for Academic Rescue AWS Lambda handlers
 * (API Gateway HTTP API v2 / Function URL event shape).
 */

export interface LambdaHttpEvent {
  requestContext?: {
    http?: {
      method?: string;
      path?: string;
    };
  };
  headers?: Record<string, string | undefined>;
  body?: string | null;
  isBase64Encoded?: boolean;
}

export interface LambdaHttpResponse {
  statusCode: number;
  headers: Record<string, string>;
  body: string;
}

const CORS_HEADERS: Record<string, string> = {
  'Content-Type': 'application/json',
  'Access-Control-Allow-Origin': process.env.ALLOWED_ORIGIN || '*',
  'Access-Control-Allow-Headers': 'authorization, content-type, x-cron-secret',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

export function jsonResponse(statusCode: number, payload: unknown): LambdaHttpResponse {
  return {
    statusCode,
    headers: CORS_HEADERS,
    body: JSON.stringify(payload),
  };
}

export function handleCorsPreflight(event: LambdaHttpEvent): LambdaHttpResponse | null {
  const method = event.requestContext?.http?.method?.toUpperCase();
  if (method === 'OPTIONS') {
    return {
      statusCode: 204,
      headers: CORS_HEADERS,
      body: '',
    };
  }
  return null;
}

export function parseJsonBody<T>(event: LambdaHttpEvent): T | null {
  if (!event.body) return null;
  const raw = event.isBase64Encoded
    ? Buffer.from(event.body, 'base64').toString('utf8')
    : event.body;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

export function getHeader(event: LambdaHttpEvent, name: string): string | undefined {
  const headers = event.headers ?? {};
  const target = name.toLowerCase();
  for (const [k, v] of Object.entries(headers)) {
    if (k.toLowerCase() === target) return v;
  }
  return undefined;
}

/**
 * Verifies that an internal scheduled request carries the configured CRON_SECRET.
 */
export function verifyCronSecret(event: LambdaHttpEvent): boolean {
  const expected = process.env.CRON_SECRET;
  if (!expected) return false;
  const received = getHeader(event, 'x-cron-secret');
  return Boolean(received && received === expected);
}
