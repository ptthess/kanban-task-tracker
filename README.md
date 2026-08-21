# Kanban Task Tracker

A browser Kanban board. Visitors can try a sample board in this browser. Signing in with Google loads boards saved in Supabase.

- Live demo: [kanban.hessprogramming.com](https://kanban.hessprogramming.com)
- Listed on: [hessprogramming.com](https://hessprogramming.com)

## What it does

- Columns for Ideas, Backlog, In Progress, and Done
- Multiple boards, drag and drop, themes, and date filters
- CSV and JSON import/export
- Sample board stored only in `localStorage` (not on the server)
- Signed-in boards stored in Supabase, limited to one Google account by Row Level Security

## Stack

HTML, CSS, JavaScript, Supabase, Google sign-in.

## Run locally

1. Copy `.env.example` to `.env.local`.
2. Set `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, and `KANBAN_ALLOWED_EMAIL`. The anon key must be the full `anon`/`publishable` value from Project Settings → API (it starts with `eyJ` or `sb_publishable_`). Do not use the `service_role`/`secret` key.
3. Generate the gitignored client config:

```bash
npm run generate-config
```

4. Serve the folder:

```bash
python -m http.server 8080
```

5. Open [http://localhost:8080](http://localhost:8080). Use **Try sample board** without an account.

Do not commit `.env.local` or `config.js`. GitHub Actions generates `config.js` at deploy time from repository secrets.

## Database

The schema SQL is local-only (`scripts/database_schema.sql`, gitignored). It creates `boards` and `tickets` with RLS. In the Supabase SQL editor, replace the placeholder email before running. Do not commit a filled-in copy.

## License

MIT. See [LICENSE](LICENSE).
