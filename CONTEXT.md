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
An inventory entry for one or more physical copies sharing the same `Blueprint` (or fallback print metadata), `condition`, `language`, and `variant` (e.g. `standard`, `foil`, `reverse_holo`, `first_edition`), tracked via `quantity` and an optional representative front/back scan pair.
_Avoid_: copy, stack, item, product

**Binder**:
A persistent digital album within a `Game` that organizes owned `CardCopy` entries (and optionally tracked `Blueprint` placeholders) into ordered `BinderPage`s, with customizable metadata (`name`, `description`, `color`, `gridCols`×`gridRows`, `isLocked`).
_Avoid_: album, folder

**BinderPage**:
An ordered page inside a `Binder` (indexed by `pageIndex`, with an optional `label`) divided into a grid of `BinderSlot`s matching the binder's `gridCols`×`gridRows`.
_Avoid_: sheet, spread

**BinderSlot**:
A single pocket position (`slotIndex`, 0-based) on a `BinderPage` that is empty, references a `CardCopy`, or references a `Blueprint` marked with `isMissing`.
_Avoid_: pocket, cell, tile

**ImportSheet**:
A front/back scan pair of a physical 9-pocket page uploaded during an `ImportBatch`, holding up to 9 cards in a 3×3 grid for slicing into `StagedCard`s.
_Avoid_: binder page, sheet, scan, grid

**ImportBatch**:
A single batch ingestion job within a `Game` tracking uploaded `ImportSheet` scans from processing through staging review to final commit.
_Avoid_: upload job, import run

**StagedCard**:
A single card slot extracted from an `ImportSheet` during an `ImportBatch`, awaiting VLM analysis, `Blueprint` matching, and user confirmation before committing to `CardCopy`.
_Avoid_: draft card, temp card
