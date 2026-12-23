import { build } from 'esbuild';
import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';

function loadEnvFile(filePath) {
  const env = {};
  if (!existsSync(filePath)) {
    return env;
  }
  const content = readFileSync(filePath, 'utf8');
  for (const line of content.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eqIndex = trimmed.indexOf('=');
    if (eqIndex === -1) continue;
    const key = trimmed.slice(0, eqIndex).trim();
    const val = trimmed.slice(eqIndex + 1).trim();
    env[key] = val;
  }
  return env;
}

const rootDir = resolve(import.meta.dirname, '..');
const fileEnv = {
  ...loadEnvFile(resolve(rootDir, '.env')),
  ...loadEnvFile(resolve(rootDir, '.env.local')),
};

const supabaseUrl =
  process.env.VITE_SUPABASE_URL || fileEnv.VITE_SUPABASE_URL || '';
const supabaseAnonKey =
  process.env.VITE_SUPABASE_ANON_KEY || fileEnv.VITE_SUPABASE_ANON_KEY || '';

await build({
  entryPoints: [
    resolve(rootDir, 'src/content/authBridge.ts'),
    resolve(rootDir, 'src/content/classroomInjector.ts'),
  ],
  outdir: resolve(rootDir, 'dist/content'),
  bundle: true,
  format: 'iife',
  target: 'chrome120',
  platform: 'browser',
  minify: true,
  define: {
    'import.meta.env.VITE_SUPABASE_URL': JSON.stringify(supabaseUrl),
    'import.meta.env.VITE_SUPABASE_ANON_KEY': JSON.stringify(supabaseAnonKey),
  },
});
