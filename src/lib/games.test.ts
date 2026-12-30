import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  CURATED_GAMES,
  getGameConfig,
  getGameConfigById,
  isGameSlug,
  isVariantAllowedForGame,
  toCardTraderLanguage,
} from "./games";

describe("games config registry", () => {
  it("exposes all 4 curated games with expected CardTrader IDs", () => {
    assert.equal(CURATED_GAMES.length, 4);
    assert.equal(getGameConfig("mtg").ctGameId, 1);
    assert.equal(getGameConfig("yugioh").ctGameId, 4);
    assert.equal(getGameConfig("pokemon").ctGameId, 5);
    assert.equal(getGameConfig("onepiece").ctGameId, 15);

    assert.equal(getGameConfigById(4)?.slug, "yugioh");
    assert.equal(getGameConfigById(999), undefined);
    assert.equal(isGameSlug("pokemon"), true);
    assert.equal(isGameSlug("digimon"), false);
  });

  it("maps ja -> jp and ko -> kr for CardTrader", () => {
    assert.equal(toCardTraderLanguage("ja"), "jp");
    assert.equal(toCardTraderLanguage("KO"), "kr");
    assert.equal(toCardTraderLanguage("it"), "it");
    assert.equal(toCardTraderLanguage(" EN "), "en");
  });

  it("enforces per-game default languages, supported languages, and variants", () => {
    assert.equal(getGameConfig("yugioh").defaultLanguage, "it");
    assert.equal(getGameConfig("onepiece").defaultLanguage, "en");
    assert.deepEqual(getGameConfig("onepiece").supportedLanguages, ["en", "ja"]);

    assert.equal(isVariantAllowedForGame("mtg", "foil"), true);
    assert.equal(isVariantAllowedForGame("mtg", "reverse_holo"), false);
    assert.equal(isVariantAllowedForGame("pokemon", "reverse_holo"), true);
    assert.equal(isVariantAllowedForGame("yugioh", "first_edition"), true);
    assert.equal(isVariantAllowedForGame("onepiece", "foil"), false);
    assert.equal(isVariantAllowedForGame("onepiece", "standard"), true);
  });

  it("provides non-empty fallbackRarities for every game", () => {
    for (const game of CURATED_GAMES) {
      assert.ok(game.fallbackRarities.length > 0, `${game.slug} rarities`);
    }
  });
});
