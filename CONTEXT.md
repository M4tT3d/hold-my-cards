# Hold My Cards

Personal digital binder and CardTrader market price tracker for trading card collections (starting with Yu-Gi-Oh!).

## Language

**Game**:
A trading card game supported by the catalog (e.g. `Yu-Gi-Oh!`).

**Blueprint**:
A specific card printing cataloged on CardTrader (`ct_blueprints`), identified by expansion, `collector_number`, and `rarity`.
_Avoid_: printing, template, catalog item

**Card**:
The logical card concept within a `Game` (e.g. *Blue-Eyes White Dragon*), grouping all owned copies across printings.
_Avoid_: master card, card group

**CardCopy**:
An inventory entry for one or more physical copies sharing the same `Blueprint` (or fallback print metadata), `condition`, and `language`, tracked via `quantity` and an optional representative front/back scan pair.
_Avoid_: copy, stack, item, product

**BinderPage**:
A front/back scan pair of a 9-pocket binder page holding up to 9 cards in a 3×3 grid.
_Avoid_: sheet, scan, grid

**ImportBatch**:
A single batch ingestion job tracking uploaded `BinderPage` scans from processing through staging review to final commit.
_Avoid_: upload job, import run

**StagedCard**:
A single card slot extracted from a `BinderPage` during an `ImportBatch`, awaiting VLM analysis, `Blueprint` matching, and user confirmation before committing to `CardCopy`.
_Avoid_: draft card, temp card
