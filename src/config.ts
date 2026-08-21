export interface SupabaseConfig {
  url: string;
  anonKey: string;
  allowedEmail: string;
}

export const SUPABASE_CONFIG: SupabaseConfig = {
  url: (import.meta.env.VITE_SUPABASE_URL ?? '').trim(),
  anonKey: (import.meta.env.VITE_SUPABASE_ANON_KEY ?? import.meta.env.VITE_SUPABASE_KEY ?? '')
    .replace(/\s/g, ''),
  allowedEmail: (
    import.meta.env.KANBAN_ALLOWED_EMAIL ??
    import.meta.env.VITE_KANBAN_ALLOWED_EMAIL ??
    ''
  )
    .replace(/[\r\n]/g, '')
    .trim()
};
