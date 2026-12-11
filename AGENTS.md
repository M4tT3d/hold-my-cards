## Agent skills

### Issue tracker

Local markdown files under `.scratch/<feature>/`. See `docs/agents/issue-tracker.md`.

### Triage labels

Default canonical labels (`needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`). See `docs/agents/triage-labels.md`.

### Domain docs

Single-context layout (`CONTEXT.md` + `docs/adr/` at the repo root). See `docs/agents/domain.md`.

## Architecture & Coding Conventions

- **Routing**: Use TanStack Start file-based routing, preferring **folder-based routes** (e.g., `routes/cards/index.tsx`, `routes/cards/$cardId/index.tsx`, `routes/import/index.tsx`, `routes/api/img/$/index.ts` rather than flat dot-separated filenames).
- **Server APIs (`createServerFn`)**: Use TanStack Start `createServerFn` for all internal app-to-server operations (DB queries/mutations, batch import actions, catalog sync, pricing refresh). Reserve file-based API routes strictly for raw HTTP/media endpoints consumed directly by the browser (e.g., `/api/img/$` for `<img src="..." />`).
- **HTTP Client**: Use `redaxios` for external HTTP requests (CardTrader API v2, `VLM_API_URL`, YGOPRODeck).
