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

## Questions for the owner

#### Should completed cards keep the date they were finished?

- **Asked:** 2026-12-28, bug review
- **Where:** `src/history.ts`
- **Why it matters:** the list of completed cards uses the date of a card's last change, because the database stores no other. Fixing a typo in a card finished in August moves it to today in the list, marked "Completed" at the time of the edit.
- **Suggested:** yes. Add a `completed_at` column in Supabase, set it when a card enters Done, and clear it when it leaves. Cards already in Done would start with the date of their last change. It needs one line of SQL from you before the new version goes live.
- **Answer:**

#### Should the sample board's due dates move with today's date?

- **Asked:** 2026-12-28, interface
- **Where:** `src/sample-board.ts`
- **Why it matters:** the sample cards have fixed due dates in August and September 2026. By now a new visitor sees every open card with a date marked as overdue.
- **Suggested:** yes. Set the dates relative to the day someone first opens the sample, with one card overdue and the others due in the coming days.
- **Answer:**

#### Where should imported Trello cards go when their list has another name?

- **Asked:** 2026-12-28, bug review
- **Where:** `src/import-cards.ts`
- **Why it matters:** a CSV import only knows the lists "Ideas", "Backlog (Accepted Ideas)", "In Progress" and "Done", spelled exactly like that. Cards from any other list, such as "Backlog" or "To Do", go to Ideas without a message.
- **Suggested:** also accept "Backlog", "To Do" and "Doing" in any letter case, keep Ideas for the rest, and say after the import how many cards that was.
- **Answer:**

#### Can the two CNAME files be removed?

- **Asked:** 2026-12-28, code cleanup
- **Where:** `CNAME` and `public/CNAME`
- **Why it matters:** both hold the app's web address. The app is deployed by a GitHub Actions workflow, and then GitHub takes the address from the repository's Pages settings and ignores these files. They look unused, but the settings could not be read during the review, and a mistake would take the app off its address.
- **Suggested:** check that Settings → Pages shows the address as the custom domain, then remove both files.
- **Answer:**
