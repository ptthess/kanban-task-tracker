# Removed code

Unused code that was taken out, newest first. The code itself is in the Git history.

| Date | What | What it did | File |
|---|---|---|---|
| 2026-12-28 | `formatDate` | Wrote a date with year and time. Nothing used it. | `src/app.ts` |
| 2026-12-28 | `window.kanbanBoard` | Gave the page's HTML access to the app, for a click handler in the history that no longer exists. | `src/app.ts` |
| 2026-12-28 | `select` option of `createBoard` | Could create a board without opening it. Every caller opened it. | `src/app.ts`, `src/types.ts` |
| 2026-12-28 | `HistoryViewMode`, `ThemeId` | Types that nothing used. | `src/types.ts` |
