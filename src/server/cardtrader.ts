import axios from 'redaxios'

const CARDTRADER_API_BASE = 'https://api.cardtrader.com/api/v2'
const MIN_REQUEST_INTERVAL_MS = 105 // <= 10 req/s (CardTrader global limit: 200 req / 10s)
const MAX_RETRIES = 5
const BASE_BACKOFF_MS = 1000

let paceChain: Promise<void> = Promise.resolve()
let lastRequestTimeMs = 0

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

async function waitForRateLimitSlot(): Promise<void> {
  const prev = paceChain
  let release!: () => void
  paceChain = new Promise<void>((resolve) => {
    release = resolve
  })

  await prev
  try {
    const now = Date.now()
    const elapsed = now - lastRequestTimeMs
    if (elapsed < MIN_REQUEST_INTERVAL_MS) {
      await sleep(MIN_REQUEST_INTERVAL_MS - elapsed)
    }
    lastRequestTimeMs = Date.now()
  } finally {
    release()
  }
}

function getHeader(headers: unknown, name: string): string | null {
  if (!headers || typeof headers !== 'object') return null
  if ('get' in headers && typeof (headers as Headers).get === 'function') {
    return (headers as Headers).get(name)
  }
  const record = headers as Record<string, unknown>
  const val = record[name.toLowerCase()] ?? record[name]
  return typeof val === 'string' ? val : null
}

function parseRetryAfterMs(header: string | null): number | null {
  if (!header) return null
  const seconds = Number(header)
  if (Number.isFinite(seconds) && seconds > 0) {
    return Math.ceil(seconds * 1000)
  }
  return null
}

export async function cardTraderFetch<T>(path: string): Promise<T> {
  const token = process.env.CARDTRADER_TOKEN
  if (!token) {
    throw new Error('CARDTRADER_TOKEN environment variable is not set')
  }

  const url = `${CARDTRADER_API_BASE}${path}`

  for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
    await waitForRateLimitSlot()

    try {
      const res = await axios.get<T>(url, {
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: 'application/json',
        },
      })
      return res.data
    } catch (err) {
      const status =
        err && typeof err === 'object' && 'status' in err
          ? Number((err as { status: unknown }).status)
          : 0
      const headers =
        err && typeof err === 'object' && 'headers' in err
          ? (err as { headers: unknown }).headers
          : null

      if (status === 429 && attempt < MAX_RETRIES) {
        const retryAfter = parseRetryAfterMs(getHeader(headers, 'Retry-After'))
        const backoff = BASE_BACKOFF_MS * 2 ** attempt
        const jitter = Math.floor(Math.random() * 250)
        await sleep((retryAfter ?? backoff) + jitter)
        continue
      }

      const data =
        err && typeof err === 'object' && 'data' in err
          ? (err as { data: unknown }).data
          : ''
      const bodyText =
        typeof data === 'string' ? data : JSON.stringify(data ?? '')
      throw new Error(
        `CardTrader API ${path} failed with HTTP ${status || 'ERR'}: ${bodyText.slice(0, 200)}`,
      )
    }
  }

  throw new Error(`CardTrader API ${path} failed after ${MAX_RETRIES} retries`)
}
