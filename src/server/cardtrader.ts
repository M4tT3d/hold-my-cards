import redaxios from "redaxios";

const axiosInstance = redaxios.create({
  baseURL: "https://api.cardtrader.com/api/v2",
  headers: {
    Accept: "application/json",
    Authorization: `Bearer ${process.env.CARDTRADER_TOKEN}`,
  },
});
const MIN_REQUEST_INTERVAL_MS = 105; // <= 10 req/s (CardTrader global limit: 200 req / 10s)
const MAX_RETRIES = 5;
const BASE_BACKOFF_MS = 1000;

let paceChain: Promise<void> = Promise.resolve();
let lastRequestTimeMs = 0;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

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
    if (elapsed < MIN_REQUEST_INTERVAL_MS) {
      await sleep(MIN_REQUEST_INTERVAL_MS - elapsed);
    }
    lastRequestTimeMs = Date.now();
  } finally {
    release();
  }
}

function parseRetryAfterMs(header: string | null): number | null {
  if (!header) return null;
  const seconds = Number(header);
  if (Number.isFinite(seconds) && seconds > 0) {
    return Math.ceil(seconds * 1000);
  }
  return null;
}

export async function cardTraderFetch<T>(path: string): Promise<T> {
  const token = process.env.CARDTRADER_TOKEN;
  if (!token) {
    throw new Error("CARDTRADER_TOKEN environment variable is not set");
  }

  for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
    await waitForRateLimitSlot();

    const res = await axiosInstance.get<T>(path, {
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/json",
      },
    });

    if (res.status === 200) {
      return res.data;
    }

    if (res.status === 401) {
      throw new Error("CardTrader API token is invalid");
    }

    if (res.status === 429 && attempt < MAX_RETRIES) {
      const retryAfter = parseRetryAfterMs(res.headers.get("Retry-After"));
      const backoff = BASE_BACKOFF_MS * 2 ** attempt;
      const jitter = Math.floor(Math.random() * 250);
      await sleep((retryAfter ?? backoff) + jitter);
      continue;
    }

    throw new Error(
      `CardTrader API ${path} failed with HTTP ${res.status}: ${JSON.stringify(res.body)}`,
    );
  }

  throw new Error(`CardTrader API ${path} failed after ${MAX_RETRIES} retries`);
}
