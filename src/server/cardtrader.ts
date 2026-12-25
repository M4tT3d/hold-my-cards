import axios from "redaxios";

const CARDTRADER_API_BASE = "https://api.cardtrader.com/api/v2";
const MIN_REQUEST_INTERVAL_MS = 105; // <= 10 req/s (CardTrader global limit: 200 req / 10s)
const MAX_RETRIES = 5;
const BASE_BACKOFF_MS = 1000;

export interface CtGame {
  id: number;
  name: string;
}

export interface CtCategory {
  id: number;
  name: string;
  game_id: number;
}

export interface CtExpansion {
  id: number;
  game_id: number;
  code: string;
  name: string;
}

export interface CtBlueprint {
  id: number;
  name: string;
  game_id: number;
  version: string | null;
  category_id: number;
  expansion_id: number;
  image_url?: string | null;
  fixed_properties?: Record<string, unknown> | null;
}

export interface MarketplaceProduct {
  graded?: boolean;
  price?: {
    cents?: number;
    currency?: string;
  };
  properties_hash?: {
    condition?: string;
    yugioh_language?: string;
  };
}

export interface CardTraderClient {
  listGames(): Promise<CtGame[]>;
  listCategories(gameId: number): Promise<CtCategory[]>;
  listExpansions(): Promise<CtExpansion[]>;
  exportBlueprints(expansionId: number): Promise<CtBlueprint[]>;
  listMarketplaceProducts(blueprintId: number): Promise<MarketplaceProduct[]>;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function getHeader(headers: unknown, name: string): string | null {
  if (!headers || typeof headers !== "object") return null;
  if ("get" in headers && typeof (headers as Headers).get === "function") {
    return (headers as Headers).get(name);
  }
  const record = headers as Record<string, unknown>;
  const val = record[name.toLowerCase()] ?? record[name];
  return typeof val === "string" ? val : null;
}

function parseRetryAfterMs(header: string | null): number | null {
  if (!header) return null;
  const seconds = Number(header);
  if (Number.isFinite(seconds) && seconds > 0) {
    return Math.ceil(seconds * 1000);
  }
  return null;
}

export interface HttpCardTraderClientOptions {
  token?: string;
  baseUrl?: string;
  minRequestIntervalMs?: number;
  maxRetries?: number;
}

export function createHttpCardTraderClient(
  options: HttpCardTraderClientOptions = {},
): CardTraderClient {
  const baseUrl = options.baseUrl ?? CARDTRADER_API_BASE;
  const minIntervalMs =
    options.minRequestIntervalMs ?? MIN_REQUEST_INTERVAL_MS;
  const maxRetries = options.maxRetries ?? MAX_RETRIES;

  let paceChain: Promise<void> = Promise.resolve();
  let lastRequestTimeMs = 0;

  async function waitForRateLimitSlot(): Promise<void> {
    const prev = paceChain;
    let release!: () => void;
    paceChain = new Promise<void>((resolve) => {
      release = resolve;
    });

    await prev;
    try {
      const now = Date.now();
      const elapsed = now - lastRequestTimeMs;
      if (elapsed < minIntervalMs) {
        await sleep(minIntervalMs - elapsed);
      }
      lastRequestTimeMs = Date.now();
    } finally {
      release();
    }
  }

  async function request<T>(path: string): Promise<T> {
    const token = options.token ?? process.env.CARDTRADER_TOKEN;
    if (!token) {
      throw new Error("CARDTRADER_TOKEN environment variable is not set");
    }

    const url = `${baseUrl}${path}`;

    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      await waitForRateLimitSlot();

      try {
        const res = await axios.get<T>(url, {
          headers: {
            Authorization: `Bearer ${token}`,
            Accept: "application/json",
          },
        });
        return res.data;
      } catch (err) {
        const status =
          err && typeof err === "object" && "status" in err
            ? Number((err as { status: unknown }).status)
            : 0;
        const headers =
          err && typeof err === "object" && "headers" in err
            ? (err as { headers: unknown }).headers
            : null;

        if (status === 429 && attempt < maxRetries) {
          const retryAfter = parseRetryAfterMs(
            getHeader(headers, "Retry-After"),
          );
          const backoff = BASE_BACKOFF_MS * 2 ** attempt;
          const jitter = Math.floor(Math.random() * 250);
          await sleep((retryAfter ?? backoff) + jitter);
          continue;
        }

        const data =
          err && typeof err === "object" && "data" in err
            ? (err as { data: unknown }).data
            : "";
        const bodyText =
          typeof data === "string" ? data : JSON.stringify(data ?? "");
        throw new Error(
          `CardTrader API ${path} failed with HTTP ${status || "ERR"}: ${bodyText.slice(0, 200)}`,
        );
      }
    }

    throw new Error(
      `CardTrader API ${path} failed after ${maxRetries} retries`,
    );
  }

  async function requestArray<T>(path: string): Promise<T[]> {
    const payload = await request<T[] | { array: T[] }>(path);
    return Array.isArray(payload) ? payload : payload.array;
  }

  return {
    listGames() {
      return requestArray<CtGame>("/games");
    },

    listCategories(gameId: number) {
      return requestArray<CtCategory>(`/categories?game_id=${gameId}`);
    },

    listExpansions() {
      return requestArray<CtExpansion>("/expansions");
    },

    exportBlueprints(expansionId: number) {
      return requestArray<CtBlueprint>(
        `/blueprints/export?expansion_id=${expansionId}`,
      );
    },

    async listMarketplaceProducts(blueprintId: number) {
      const payload = await request<
        Record<string, MarketplaceProduct[] | undefined>
      >(`/marketplace/products?blueprint_id=${blueprintId}`);
      return payload[String(blueprintId)] ?? [];
    },
  };
}

export interface InMemoryCardTraderSeed {
  games?: CtGame[];
  categories?: CtCategory[];
  expansions?: CtExpansion[];
  blueprintsByExpansion?: Record<number, CtBlueprint[]>;
  marketplaceProductsByBlueprint?: Record<number, MarketplaceProduct[]>;
}

export function createInMemoryCardTraderClient(
  seed: InMemoryCardTraderSeed = {},
): CardTraderClient {
  return {
    async listGames() {
      return seed.games ?? [];
    },

    async listCategories(gameId: number) {
      return (seed.categories ?? []).filter((c) => c.game_id === gameId);
    },

    async listExpansions() {
      return seed.expansions ?? [];
    },

    async exportBlueprints(expansionId: number) {
      return seed.blueprintsByExpansion?.[expansionId] ?? [];
    },

    async listMarketplaceProducts(blueprintId: number) {
      return seed.marketplaceProductsByBlueprint?.[blueprintId] ?? [];
    },
  };
}

export const defaultCardTraderClient: CardTraderClient =
  createHttpCardTraderClient();
