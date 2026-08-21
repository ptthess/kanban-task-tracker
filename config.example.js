// Placeholder only. Real config.js is generated from .env.local and is gitignored.
//
// 1. Copy .env.example to .env.local and fill in your dedicated Kanban Supabase project
// 2. Run: npm run generate-config
// 3. Do not commit config.js — GitHub Actions generates it at deploy time
const SUPABASE_CONFIG = {
    url: 'https://YOUR_PROJECT_REF.supabase.co',
    anonKey: 'your-anon-key',
    allowedEmail: 'you@example.com'
};
