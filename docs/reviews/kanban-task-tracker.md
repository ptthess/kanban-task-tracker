# Review: Kanban Task Tracker

- Reviewed: 2026-12-28

### Critical

### High

### Medium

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
