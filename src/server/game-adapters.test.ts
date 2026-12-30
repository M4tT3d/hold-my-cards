import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  extractBlueprintRarity,
  extractListingLanguage,
  getGameAdapter,
  getGameAdapterById,
} from "./game-adapters";

describe("game-adapters registry", () => {
  it("provides aspect ratios and VLM prompts for all curated games", () => {
    assert.ok(Math.abs(getGameAdapter("yugioh").cardAspectRatio - 86 / 59) < 1e-9);
    for (const id of [1, 5, 15]) {
      const adapter = getGameAdapterById(id);
      assert.ok(adapter);
      assert.ok(Math.abs(adapter.cardAspectRatio - 88 / 63) < 1e-9);
      assert.match(adapter.vlmPrompt, /"set_code"/);
    }
  });

  it("extracts rarity and language with pattern fallbacks", () => {
    const pkmn = getGameAdapter("pokemon");
    assert.equal(
      extractBlueprintRarity({ pokemon_rarity: "Illustration Rare" }, pkmn),
      "Illustration Rare",
    );
    assert.equal(
      extractBlueprintRarity({ custom_rarity: "Promo" }, pkmn),
      "Promo",
    );
    assert.equal(
      extractListingLanguage({ pokemon_language: "jp" }, pkmn),
      "jp",
    );
    assert.equal(
      extractListingLanguage({ alt_language: "it" }, pkmn),
      "it",
    );
  });

  it("filters variants per game accurately", () => {
    const mtg = getGameAdapter("mtg");
    assert.equal(mtg.matchesVariant({ mtg_foil: false }, "standard"), true);
    assert.equal(mtg.matchesVariant({}, "standard"), true);
    assert.equal(mtg.matchesVariant({ mtg_foil: true }, "standard"), false);
    assert.equal(mtg.matchesVariant({ mtg_foil: true }, "foil"), true);

    const pkmn = getGameAdapter("pokemon");
    assert.equal(pkmn.matchesVariant({ pokemon_reverse: false }, "standard"), true);
    assert.equal(pkmn.matchesVariant({ pokemon_reverse: true }, "standard"), false);
    assert.equal(pkmn.matchesVariant({ pokemon_reverse: true }, "reverse_holo"), true);

    const ygo = getGameAdapter("yugioh");
    assert.equal(ygo.matchesVariant({ first_edition: true }, "standard"), true);
    assert.equal(ygo.matchesVariant({ first_edition: false }, "standard"), true);
    assert.equal(ygo.matchesVariant({ first_edition: true }, "first_edition"), true);
    assert.equal(ygo.matchesVariant({ first_edition: false }, "first_edition"), false);

    const op = getGameAdapter("onepiece");
    assert.equal(op.matchesVariant({}, "standard"), true);
  });
});
