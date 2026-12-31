# Hold My Cards

Personal digital binder and **CardTrader** market price tracker for trading card collections (starting with Yu-Gi-Oh!).

## Stack

- **Frontend / Fullstack**: TanStack Start, TanStack Router, TanStack Query, TanStack Table v9, React 19, Tailwind CSS v4, `@base-ui/react`, `shadcn`, `@tabler/icons-react`
- **Database**: PostgreSQL 19 + Drizzle ORM
- **Object Storage**: Garage (S3-compatible)
- **External Integrations**: CardTrader API v2 (catalog & pricing), optional VLM endpoint for automatic 3×3 binder scan extraction

---

## Quick Start (Docker Compose)

The easiest way to run Hold My Cards is with Docker Compose. It starts **PostgreSQL**, **Garage (S3)**, automatically initializes the storage layout/bucket/keys, pushes the database schema, and boots the web app.

### Prerequisites

- **Docker** and **Docker Compose**
- *(Optional)* A **CardTrader** API token (required only to sync the catalog and fetch market prices)

### 1. Clone and configure

```sh
git clone <your-repo-url>
cd hold-my-cards
cp .env.example .env
```

Generate the required **Garage v2** secrets and S3 keys (Garage does not auto-generate them on first boot; `garage-init` imports the keys you configure in `.env`):

```sh
# Print valid values to paste into .env
echo "GARAGE_RPC_SECRET=$(openssl rand -hex 32)"
echo "GARAGE_ADMIN_TOKEN=$(openssl rand -hex 32)"
echo "S3_ACCESS_KEY=GK$(openssl rand -hex 12)"
echo "S3_SECRET_KEY=$(openssl rand -hex 32)"
```

Key optional variables in `.env`:
- `APP_PORT` — host port for the web UI (default `3000`)
- `CARDTRADER_TOKEN` — CardTrader API v2 JWT token for catalog sync and pricing
- `VLM_API_URL` — OpenAI-compatible VLM endpoint for automated 3×3 binder scan extraction

*(Also change `POSTGRES_PASSWORD` in `.env` before exposing the app outside `localhost`.)*

### 2. Start everything

```sh
docker compose up -d --build
```

Open **`http://localhost:3000`** (`/` redirects to `/binders`).

#### Deploying with Portainer

Because [docker-compose.yml](docker-compose.yml) builds from the local `Dockerfile` and mounts `./docker/garage/garage.toml`, deploy it as a **Git Repository** stack rather than pasting into the Web editor:

1. Prepare a `.env` file locally (using `.env.example` and the generated Garage keys above).
2. In Portainer, go to **Stacks → Add stack → Repository**, point it to this Git repository, and keep `docker-compose.yml` as the Compose path.
3. Under **Environment variables**, click **Load variables from .env file** (or add `GARAGE_RPC_SECRET`, `GARAGE_ADMIN_TOKEN`, `S3_ACCESS_KEY`, `S3_SECRET_KEY`, and any optional overrides manually).
4. Click **Deploy the stack**.

### 3. Sync the CardTrader catalog (optional, recommended)

Click the **Update CardTrader catalog** icon button in the app header, or run:

```sh
docker compose exec app pnpm db:sync-catalog
```

*(Stopping and removing data: `docker compose down` stops containers while keeping your data; `docker compose down -v` also deletes the database and uploaded images.)*

---

## Local Development

If you want to develop locally with Vite hot reload:

### Prerequisites

- **Node.js** ≥ 24
- **pnpm** (`corepack enable` or global install)
- **Docker** and **Docker Compose**

### 1. Install dependencies & configure `.env`

```sh
pnpm install
cp .env.example .env
```

### 2. Start PostgreSQL, Garage, and run the init job

```sh
docker compose up -d postgres garage garage-init
```

This exposes:
- PostgreSQL on `localhost:5432` (db `yugioh_binder`, user `ygo`, password `ygo_secret_password`)
- Garage S3 API on `localhost:3900` (optional web endpoint on `localhost:3902`)

### 3. Push the database schema

```sh
pnpm db:push
```

### 4. Start the dev server

```sh
pnpm dev
```

Open the URL printed by Vite (typically `http://localhost:3000`). `/` redirects to `/binders`.

---

## Useful Scripts

| Command | Description |
| --- | --- |
| `pnpm dev` | Start the Vite / TanStack Start dev server |
| `pnpm build` | Build client + SSR bundles and run TypeScript type-checking (`tsc --noEmit`) |
| `pnpm preview` | Preview the production build locally |
| `pnpm start` | Run the production server from `dist/server/server.js` |
| `pnpm db:push` | Push the Drizzle schema (`src/db/schema.ts`) to PostgreSQL |
| `pnpm db:sync-catalog` | Sync CardTrader expansions and blueprints into PostgreSQL |
| `pnpm s3:bootstrap` | Bootstrap the Garage S3 node and bucket |
| `pnpm test:e2e` | Run Playwright end-to-end tests |

---

## Main Routes

- **`/binders`** — Digital binders dashboard (Grid and TanStack Table List views, search, sorting including estimated value, `Blank` / `From existing cards` creation wizard).
- **`/binders/$binderId`** — 3-zone binder editor (left tool rail, inside cover + `2×2`–`4×4` pocket grid, `Swap`/`Push` drag-and-drop, right inspector, explicit `Save`/`Revert`, quick card detail modal).
- **`/cards`** — Full collection view (Grid with high-contrast price pills and sortable `CardsLedger` table, filters synced with header search `?q=...`, stale price refresh).
- **`/cards/$cardId`** — Full card detail page for managing individual `CardCopy` entries, `Blueprint` relinking, and front/back scans.
- **`/import`** — Manual card entry and 3×3 binder scan (`ImportSheet`) batch import with staging review.

---

## Production Build

```sh
pnpm build
pnpm start
```

## Troubleshooting

- **Database connection error**: verify the `postgres` container is healthy (`docker compose ps`) and check `docker compose logs app`.
- **Images fail to load**: verify `garage` is running and `garage-init` completed cleanly (`docker compose logs garage-init`). You can re-run initialization safely with `docker compose up garage-init`.
- **Catalog sync returns no data or prices**: verify a valid `CARDTRADER_TOKEN` is set in `.env`, then restart the app (`docker compose up -d app`).
- **Port already in use**: change `APP_PORT`, `POSTGRES_PORT`, `GARAGE_S3_PORT`, or `GARAGE_WEB_PORT` in `.env` and run `docker compose up -d`.
