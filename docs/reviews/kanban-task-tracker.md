# Review: Kanban Task Tracker

- Reviewed: 2026-12-28

### Critical

### High

### Medium

#### Database rules in the live project are not verified

- **Where:** the Supabase project. The last tracked copy of the schema is `database_schema.sql` in the Git history before commit `4fa423c`.
- **What is known:** in that copy, both tables have Row Level Security on, and every rule allows only the one email. That is what protects the boards. The check in the app only decides what to show.
- **What to check in Supabase:** that the live rules match that copy, that the placeholder email was replaced, and that signing in with email and password is turned off or needs a confirmed address. Otherwise someone could register your address if it has no account yet.
- **Why it was left:** it can only be seen and changed in the Supabase dashboard.

#### Database function without a fixed search path

- **Where:** `get_authenticated_user_email` in the same schema
- **Why it looks wrong:** it runs with its owner's rights (`SECURITY DEFINER`) but does not fix where it looks up names, which Supabase's own security advisor warns about. In the worst case, someone able to create objects in the database could change what the function does. App users cannot normally do that.
- **How to fix it:** run `ALTER FUNCTION get_authenticated_user_email() SET search_path = '';` in the SQL editor. The function already names its tables in full, so it keeps working.
- **Why it was left:** the schema is not in the repository, and the live database is out of reach from here.

### Low

#### Two tabs with the sample board overwrite each other

- **Where:** `src/app.ts`, `saveGuestState`
- **What happens:** each tab saves its whole copy of the sample board in the browser, so the tab that saves last wins and changes from the other are lost.
- **Why it was left:** the sample board is for trying the app, and saved boards are not affected because they store each card on its own.

#### The same card edited on two devices keeps only the last edit

- **Where:** `src/ticket-sync.ts`
- **What happens:** a card is saved as a whole. If two devices change it before either reloads, the later save replaces the earlier one.
- **Why it was left:** boards belong to one person, and they reload whenever the tab gets the focus again, so this is rare. Merging edits would need a version check in the database.

#### CSV import does not say what it skipped

- **Where:** `src/import-cards.ts`, `cardsFromCsv`
- **What happens:** rows with too few columns, rows without a card name and cards whose title is already on the board are left out. Only the number of imported cards is shown.
- **Why it was left:** skipping known titles is what makes importing the same file twice safe, so the rule may be intended. Nothing is lost, since the file is still there.
