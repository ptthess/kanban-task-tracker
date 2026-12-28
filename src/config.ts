export interface SupabaseConfig {
  url: string;
  anonKey: string;
  /** SHA-256 of the allowed email, so that the address itself is not published with the app. */
  allowedEmailHash: string;
}

export const SUPABASE_CONFIG: SupabaseConfig = {
  url: (import.meta.env.VITE_SUPABASE_URL ?? '').trim(),
  anonKey: (import.meta.env.VITE_SUPABASE_ANON_KEY ?? import.meta.env.VITE_SUPABASE_KEY ?? '')
    .replace(/\s/g, ''),
  allowedEmailHash: import.meta.env.ALLOWED_EMAIL_HASH ?? ''
};
