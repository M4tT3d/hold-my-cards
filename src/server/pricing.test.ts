import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { computeLowestMeanCents, type MarketplaceProduct } from "./pricing";

const listing = (
  cents: number,
  props: Record<string, unknown>,
  graded = false,
): MarketplaceProduct => ({
  graded,
  price: { cents, currency: "EUR" },
  properties_hash: props,
});

describe("computeLowestMeanCents", () => {
  it("filters MTG standard (!mtg_foil) vs foil (mtg_foil === true)", () => {
    const listings: MarketplaceProduct[] = [
      listing(100, { condition: "Near Mint", mtg_language: "en", mtg_foil: false }),
      listing(200, { condition: "Near Mint", mtg_language: "en" }),
      listing(900, { condition: "Near Mint", mtg_language: "en", mtg_foil: true }),
      listing(1100, { condition: "Near Mint", mtg_language: "en", mtg_foil: true }),
    ];

    assert.equal(
      computeLowestMeanCents(listings, "Near Mint", "en", { gameId: 1, variant: "standard" }),
      150,
    );
    assert.equal(
      computeLowestMeanCents(listings, "Near Mint", "en", { gameId: 1, variant: "foil" }),
      1000,
    );
  });

  it("filters Pokémon standard (!pokemon_reverse) vs reverse_holo", () => {
    const listings: MarketplaceProduct[] = [
      listing(50, { condition: "Near Mint", pokemon_language: "it", pokemon_reverse: false }),
      listing(70, { condition: "Near Mint", pokemon_language: "it" }),
      listing(400, { condition: "Near Mint", pokemon_language: "it", pokemon_reverse: true }),
    ];

    assert.equal(
      computeLowestMeanCents(listings, "Near Mint", "it", { gameId: 5, variant: "standard" }),
      60,
    );
    assert.equal(
      computeLowestMeanCents(listings, "Near Mint", "it", { gameId: 5, variant: "reverse_holo" }),
      400,
    );
  });

  it("filters Yu-Gi-Oh! standard (matches both) vs first_edition", () => {
    const listings: MarketplaceProduct[] = [
      listing(100, { condition: "Near Mint", yugioh_language: "it", first_edition: false }),
      listing(300, { condition: "Near Mint", yugioh_language: "it", first_edition: true }),
    ];

    assert.equal(
      computeLowestMeanCents(listings, "Near Mint", "it", { gameId: 4, variant: "standard" }),
      200,
    );
    assert.equal(
      computeLowestMeanCents(listings, "Near Mint", "it", { gameId: 4, variant: "first_edition" }),
      300,
    );
  });

  it("maps One Piece en and ja -> jp via onepiece_language", () => {
    const listings: MarketplaceProduct[] = [
      listing(250, { condition: "Near Mint", onepiece_language: "en" }),
      listing(650, { condition: "Near Mint", onepiece_language: "jp" }),
    ];

    assert.equal(
      computeLowestMeanCents(listings, "Near Mint", "en", { gameId: 15 }),
      250,
    );
    assert.equal(
      computeLowestMeanCents(listings, "Near Mint", "ja", { gameId: 15 }),
      650,
    );
  });

  it("falls back to /_language$/ key when adapter key is absent", () => {
    const listings: MarketplaceProduct[] = [
      listing(320, { condition: "Near Mint", custom_language: "fr" }),
    ];

    assert.equal(
      computeLowestMeanCents(listings, "Near Mint", "fr", { gameId: 5 }),
      320,
    );
  });

  it("excludes graded listings, mismatched conditions, and extreme high-price outliers; returns null when empty", () => {
    const listings: MarketplaceProduct[] = [
      listing(10, { condition: "Near Mint", yugioh_language: "it" }, true),
      listing(20, { condition: "Played", yugioh_language: "it" }),
      listing(100, { condition: "Near Mint", yugioh_language: "it" }),
      listing(200, { condition: "Near Mint", yugioh_language: "it" }),
      listing(10000, { condition: "Near Mint", yugioh_language: "it" }),
    ];

    assert.equal(computeLowestMeanCents(listings, "Near Mint", "it"), 150);
    assert.equal(computeLowestMeanCents(listings, "Poor", "it"), null);
  });
});
