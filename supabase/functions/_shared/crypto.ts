/**
 * Server-side AES-256-GCM authenticated encryption for BYOK AI provider keys.
 *
 * Reads `AI_ENCRYPTION_KEY` from Supabase Edge Function secrets.
 * Never logs or returns plaintext credentials.
 */

const TEXT_ENCODER = new TextEncoder();
const TEXT_DECODER = new TextDecoder();

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]!);
  }
  return btoa(binary);
}

function base64ToBytes(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

async function importAesKey(rawSecret: string): Promise<CryptoKey> {
  // Derive a deterministic 256-bit key via SHA-256 so any high-entropy secret works cleanly
  const digest = await crypto.subtle.digest('SHA-256', TEXT_ENCODER.encode(rawSecret));
  return crypto.subtle.importKey(
    'raw',
    digest,
    { name: 'AES-GCM' },
    false,
    ['encrypt', 'decrypt'],
  );
}

export async function encryptSecret(plaintext: string, encryptionSecret: string): Promise<string> {
  if (!encryptionSecret || encryptionSecret.length < 16) {
    throw new Error('AI_ENCRYPTION_KEY secret is missing or too short.');
  }
  const key = await importAesKey(encryptionSecret);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encryptedBuffer = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    key,
    TEXT_ENCODER.encode(plaintext),
  );
  const cipherBytes = new Uint8Array(encryptedBuffer);
  return `v1:${bytesToBase64(iv)}:${bytesToBase64(cipherBytes)}`;
}

export async function decryptSecret(payload: string, encryptionSecret: string): Promise<string> {
  if (!encryptionSecret || encryptionSecret.length < 16) {
    throw new Error('AI_ENCRYPTION_KEY secret is missing or too short.');
  }
  const parts = payload.split(':');
  if (parts.length !== 3 || parts[0] !== 'v1') {
    throw new Error('Unsupported encrypted credential format.');
  }
  const iv = base64ToBytes(parts[1]!);
  const cipherBytes = base64ToBytes(parts[2]!);
  const key = await importAesKey(encryptionSecret);

  const decryptedBuffer = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv },
    key,
    cipherBytes,
  );
  return TEXT_DECODER.decode(decryptedBuffer);
}

export function maskApiKey(apiKey: string): string {
  const trimmed = apiKey.trim();
  if (trimmed.length <= 8) {
    return '••••';
  }
  const prefix = trimmed.slice(0, 6);
  const suffix = trimmed.slice(-4);
  return `${prefix}••••${suffix}`;
}
