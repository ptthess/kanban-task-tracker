# Kanban Task Tracker

A browser Kanban board. Visitors can try a sample board without an account. Signing in with Google opens boards saved in Supabase, which only one account can use.

- Live app: [kanban.hessprogramming.com](https://kanban.hessprogramming.com)
- Listed on: [hessprogramming.com](https://hessprogramming.com)

## What it does

- Four columns: Ideas, Backlog (Accepted Ideas), In Progress and Done
- Multiple boards, a classic and a dark theme, and a filter on due dates
- Cards move by dragging, with their arrow buttons, or by changing the column in the card
- A list of the cards in Done, by day, week or month of their last change
- Import from a Trello CSV export, and import and export of a board's cards as JSON
- The sample board is stored only in the browser's `localStorage`
- Saved boards are stored in Supabase. Row Level Security limits them to one Google account; the app checks the account too, but only to decide what to show

## Other documents

| Document | Read it for |
|---|---|
| [docs/reviews/kanban-task-tracker.md](docs/reviews/kanban-task-tracker.md) | Known bugs that are left, and questions waiting for the owner |
| [docs/removed-code.md](docs/removed-code.md) | Unused code that was taken out, before writing something like it again |

## Run locally

Needs Node.js 22.18 or newer.

1. Install dependencies and start the Vite dev server. On Windows, `scripts/serve-local.cmd` does the second step and opens the browser.

```bash
npm install
npm run dev
```

2. Open [http://localhost:8080](http://localhost:8080) and choose **Try sample board**. This needs no settings.

To use saved boards as well, copy `.env.example` to `.env.local` and set:

- `VITE_SUPABASE_URL`
- `VITE_SUPABASE_ANON_KEY`: the full `anon` or `publishable` value from Project Settings → API (it starts with `eyJ` or `sb_publishable_`). A build with the `service_role` or `secret` key fails on purpose, because the key would be published.
- `KANBAN_ALLOWED_EMAIL`: the Google account that may use saved boards. Only its hash ends up in the published app.

Do not commit `.env.local`.

## Check and deploy

| Command | What it does |
|---|---|
| `npm test` | Runs the tests in `tests/`: importing, dates and saving |
| `npm run build` | Checks the types and builds into `dist/` |
| `npm run check-secrets` | Looks for keys, tokens and email addresses in tracked files. Run it before committing |

A push to `main` runs the tests, builds, and deploys to GitHub Pages (`.github/workflows/deploy-pages.yml`). The three settings above come from the repository's GitHub Actions secrets.

## Code

| File | What is in it |
|---|---|
| `src/app.ts` | The app: sign-in, boards, cards and everything on the screen |
| `src/ticket-sync.ts` | Sends changed cards to Supabase, and keeps what failed for the next try |
| `src/import-cards.ts`, `src/csv.ts` | Read imported files |
| `src/dates.ts`, `src/history.ts` | The date filter, and grouping completed cards |
| `src/sample-board.ts` | The sample board's cards |
| `vite.config.ts` | Build settings, the content security policy and the secret key check |

## Database

Two tables, both with Row Level Security. Deleting a board deletes its cards, and the database sets `updated_at` on every update.

- `boards`: `id`, `name`, `created_at`, `updated_at`
- `tickets`: `id`, `board_id`, `title`, `description`, `category`, `due_date`, `column_name`, `created_at`, `updated_at`

The SQL that creates them is kept out of the repository (`scripts/database_schema.sql`, ignored by Git). In the Supabase SQL editor, replace the placeholder email before running it. Do not commit a filled-in copy.

## License

MIT. See [LICENSE](LICENSE).
