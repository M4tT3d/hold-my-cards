<!-- intent-skills:start -->
## Skill Loading

Use the repository’s installed Intent. If it is unavailable, report the missing dependency instead of downloading a replacement.
Before editing files for a substantial task:
- Run `pnpm exec intent list` from the workspace root to see available local skills.
- If a listed skill matches the task, run `pnpm exec intent load <package>#<skill>` before changing files.
- Use the loaded `SKILL.md` guidance while making the change.
- Monorepos: when working across packages, run the skill check from the workspace root and prefer the local skill for the package being changed.
- Multiple matches: prefer the most specific local skill for the package or concern you are changing; load additional skills only when the task spans multiple packages or concerns.
<!-- intent-skills:end -->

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
- **Tables**: Use `@tanstack/react-table` via the shared `src/components/ui/data-table.tsx` wrapper (`DataTable`) for data tables, with client-side sorting by default.
