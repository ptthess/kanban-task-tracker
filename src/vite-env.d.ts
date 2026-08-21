/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_SUPABASE_URL?: string;
  readonly VITE_SUPABASE_ANON_KEY?: string;
  readonly VITE_SUPABASE_KEY?: string;
  readonly VITE_KANBAN_ALLOWED_EMAIL?: string;
  readonly KANBAN_ALLOWED_EMAIL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
