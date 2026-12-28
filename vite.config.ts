import { createHash } from 'node:crypto';
import { defineConfig, loadEnv, type Plugin } from 'vite';

/** Stops a build that would publish a key with full access to the database. */
function assertPublicKey(key: string): void {
  let role = '';
  try {
    role = JSON.parse(Buffer.from(key.split('.')[1], 'base64url').toString()).role;
  } catch {
    // Not a JWT. The app itself reports keys it cannot use.
  }
  if (key.startsWith('sb_secret_') || role === 'service_role') {
    throw new Error(
      'The Supabase key is a secret (service_role) key. Use the anon or publishable key, and replace the secret key if it was ever published.'
    );
  }
}

/** Lets the published page run only its own scripts and talk only to Supabase. */
function contentSecurityPolicy(supabaseUrl: string): Plugin {
  const supabaseOrigin = URL.canParse(supabaseUrl) ? new URL(supabaseUrl).origin : '';
  return {
    name: 'content-security-policy',
    apply: 'build',
    transformIndexHtml: () => [
      {
        tag: 'meta',
        attrs: {
          'http-equiv': 'Content-Security-Policy',
          content: [
            "default-src 'self'",
            `connect-src 'self' ${supabaseOrigin}`.trim(),
            "style-src 'self' 'unsafe-inline'",
            "object-src 'none'",
            "base-uri 'none'"
          ].join('; ')
        },
        injectTo: 'head-prepend'
      }
    ]
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), ['VITE_', 'KANBAN_']);
  const allowedEmail = (env.KANBAN_ALLOWED_EMAIL ?? env.VITE_KANBAN_ALLOWED_EMAIL ?? '')
    .trim()
    .toLowerCase();
  assertPublicKey((env.VITE_SUPABASE_ANON_KEY ?? env.VITE_SUPABASE_KEY ?? '').replace(/\s/g, ''));

  return {
    define: {
      'import.meta.env.ALLOWED_EMAIL_HASH': JSON.stringify(
        allowedEmail && createHash('sha256').update(allowedEmail).digest('hex')
      )
    },
    plugins: [contentSecurityPolicy((env.VITE_SUPABASE_URL ?? '').trim())],
    server: {
      port: 8080,
      strictPort: true
    },
    preview: {
      port: 8080,
      strictPort: true
    },
    build: {
      outDir: 'dist',
      emptyOutDir: true
    }
  };
});
