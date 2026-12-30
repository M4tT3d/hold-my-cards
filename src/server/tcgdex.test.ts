import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type * as TcgdexModule from "./tcgdex";
import type { TcgdexHttpLike, TcgdexSetEntry } from "./tcgdex";

const {
  buildPokemonItalianLocalizationIndex,
  createHttpTcgdexLocalizationClient,
  normalizeCollectorNumber,
  normalizeSetKey,
} = (await import(
  new URL("./tcgdex.ts", import.meta.url).href
)) as typeof TcgdexModule;

describe("tcgdex normalization and matching", () => {
  it("handles leading zeros, fractional denominators, Trainer Gallery, and promo prefix stripping", () => {
    assert.equal(normalizeSetKey(" SVI-01 "), "svi01");
    assert.equal(normalizeCollectorNumber("001/198"), "1");
    assert.equal(normalizeCollectorNumber("TG01/TG30"), "tg1");
    assert.equal(normalizeCollectorNumber("SVP 001"), "svp1");

    const sets: TcgdexSetEntry[] = [
      {
        id: "sv01",
        name: "Scarlet & Violet",
        tcgOnline: "SVI",
        abbreviation: { official: "SVI", localized: "SVI" },
        cards: [
          { id: "sv01-001", localId: "001", name: "Sprigatito" },
          { id: "sv01-198", localId: "198", name: "Miraidon ex" },
        ],
      },
      {
        id: "swsh09",
        name: "Brilliant Stars",
        tcgOnline: "BRS",
        cards: [{ id: "swsh09-TG01", localId: "TG01", name: "Flareon" }],
      },
      {
        id: "svp",
        name: "Scarlet & Violet Black Star Promos",
        tcgOnline: "PR-SV",
        cards: [{ id: "svp-001", localId: "001", name: "Sprigatito" }],
      },
    ];
    const itMap = new Map<string, string>([
      ["sv01-001", "Sprigatito IT"],
      ["sv01-198", "Miraidon-ex"],
      ["swsh09-TG01", "Flareon IT"],
      ["svp-001", "Sprigatito Promo IT"],
    ]);

    const index = buildPokemonItalianLocalizationIndex(sets, itMap);

    // Leading zeros & fractional denominators
    assert.equal(index.lookup("SVI", "1", "Sprigatito"), "Sprigatito IT");
    assert.equal(index.lookup("SVI", "001/198", "Sprigatito"), "Sprigatito IT");
    assert.equal(index.lookup("sv01", "198/198", "Miraidon ex"), "Miraidon-ex");

    // Trainer Gallery
    assert.equal(index.lookup("BRS", "TG01/TG30", "Flareon"), "Flareon IT");
    assert.equal(index.lookup("brs", "tg1", "Flareon"), "Flareon IT");

    // Promo prefix strip (svp + SVP 001 -> svp:1)
    assert.equal(
      index.lookup("svp", "SVP 001", "Sprigatito"),
      "Sprigatito Promo IT",
    );

    // Unmatched returns undefined
    assert.equal(index.lookup("UNK", "999", "MissingNo"), undefined);
  });

  it("uses Tier 2 expansionName + collectorNumber and Tier 3 English name preferring real translations", () => {
    const sets: TcgdexSetEntry[] = [
      {
        id: "sv01",
        name: "Scarlet & Violet",
        cards: [
          { id: "sv01-042", localId: "042", name: "Professor's Research" },
          { id: "sv01-050", localId: "050", name: "Pawmi" },
        ],
      },
      {
        id: "sv02",
        name: "Paldea Evolved",
        cards: [
          { id: "sv02-100", localId: "100", name: "Professor's Research" },
        ],
      },
    ];
    const itMap = new Map<string, string>([
      // Untranslated English fallback in sv01
      ["sv01-042", "Professor's Research"],
      ["sv01-050", "Pawmi IT"],
      // Real Italian translation in sv02
      ["sv02-100", "Ricerca Accademica"],
    ]);

    const index = buildPokemonItalianLocalizationIndex(sets, itMap);

    // Tier 2: set code mismatch, matches normalized expansionName + collectorNumber
    assert.equal(
      index.lookup("WRONG", "050/198", "Unknown", "Scarlet  &  Violet"),
      "Pawmi IT",
    );

    // Tier 3: English name fallback prefers nameIt !== nameEn over untranslated fallback
    assert.equal(
      index.lookup("UNK", "999", "Professor’s   Research"),
      "Ricerca Accademica",
    );
  });
});

describe("createHttpTcgdexLocalizationClient", () => {
  it("fetches via 2 parallel GraphQL POSTs on primary path", async () => {
    const postCalls: Array<{ url: string; body: unknown }> = [];
    let getCalled = false;

    const http: TcgdexHttpLike = {
      async post(url, body) {
        postCalls.push({ url, body });
        const query = (body as { query: string }).query;
        if (query.includes("sets @locale")) {
          return {
            status: 200,
            data: {
              data: {
                sets: [
                  {
                    id: "sv01",
                    name: "Scarlet & Violet",
                    tcgOnline: "SVI",
                    abbreviation: { official: "SVI", localized: "SVI" },
                    cards: [
                      { id: "sv01-001", localId: "001", name: "Sprigatito" },
                    ],
                  },
                ],
              },
            } as never,
          };
        }
        return {
          status: 200,
          data: {
            data: {
              cards: [{ id: "sv01-001", name: "Sprigatito GQL" }],
            },
          } as never,
        };
      },
      async get() {
        getCalled = true;
        throw new Error("should not call REST");
      },
    };

    const client = createHttpTcgdexLocalizationClient({ http });
    const index = await client.fetchItalianLocalizationIndex();

    assert.equal(postCalls.length, 2);
    assert.equal(postCalls[0].url, "https://api.tcgdex.net/v2/graphql");
    assert.equal(postCalls[1].url, "https://api.tcgdex.net/v2/graphql");
    assert.equal(getCalled, false);
    assert.equal(index.lookup("SVI", "1", "Sprigatito"), "Sprigatito GQL");
  });

  it("falls back to 3 parallel REST GETs when GraphQL fails", async () => {
    const getUrls: string[] = [];

    const http: TcgdexHttpLike = {
      async post() {
        return {
          status: 200,
          data: { errors: [{ message: "GraphQL down" }] } as never,
        };
      },
      async get(url) {
        getUrls.push(url);
        if (url.endsWith("/v2/en/sets")) {
          return {
            status: 200,
            data: [
              {
                id: "sv01",
                name: "Scarlet & Violet",
                tcgOnline: "SVI",
              },
            ] as never,
          };
        }
        if (url.endsWith("/v2/en/cards")) {
          return {
            status: 200,
            data: [
              { id: "sv01-001", localId: "001", name: "Sprigatito" },
            ] as never,
          };
        }
        return {
          status: 200,
          data: [{ id: "sv01-001", name: "Sprigatito REST" }] as never,
        };
      },
    };

    const client = createHttpTcgdexLocalizationClient({ http });
    const index = await client.fetchItalianLocalizationIndex();

    assert.deepEqual(getUrls, [
      "https://api.tcgdex.net/v2/en/sets",
      "https://api.tcgdex.net/v2/en/cards",
      "https://api.tcgdex.net/v2/it/cards",
    ]);
    assert.equal(index.lookup("SVI", "001", "Sprigatito"), "Sprigatito REST");
  });

  it("fails soft with an empty index when both GraphQL and REST fail", async () => {
    const warnings: unknown[][] = [];
    const origWarn = console.warn;
    console.warn = (...args: unknown[]) => {
      warnings.push(args);
    };

    try {
      const http: TcgdexHttpLike = {
        async post() {
          throw new Error("GraphQL network error");
        },
        async get() {
          throw new Error("REST network error");
        },
      };

      const client = createHttpTcgdexLocalizationClient({ http });
      const index = await client.fetchItalianLocalizationIndex();

      assert.equal(warnings.length, 1);
      assert.equal(index.lookup("SVI", "001", "Sprigatito"), undefined);
    } finally {
      console.warn = origWarn;
    }
  });
});
