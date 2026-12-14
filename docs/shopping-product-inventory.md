# Shopping product inventory — issue 58

## Current quantity behavior — 27 October 2026, issue 61 / PR 62

Selecting a catalogue product no longer assigns an implicit quantity. Each selected card has an optional editable decimal field; clearing it keeps the product selected. Custom names have the same field in the selection summary. Invalid input blocks the entire submission, including when that product is hidden by a search/filter. Selection, field changes and cancellation remain local until Add.

Manual additions also allow a blank quantity. The API sends `quantity: 0`, Mealie's representation of an unspecified quantity, instead of omitting the field and accepting its default of one. Existing quantities are not migrated. Each shopping row has a separate pencil action to change or remove its quantity through an explicit Apply/Cancel dialog.

Since 28 October 2026, shopping rows also display the catalogue thumbnail between the checkbox and name. The structured food name takes precedence over a manual note; matching uses the exact approved food/tool aliases. Formatted display text is not parsed, and unknown names use a decorative basket icon. This applies to the normal list, shopping mode and items in the cart, without changing server content or quantities.

## Quick article selector — 1 November 2026, issue 61 / PR 62

Recipe ingredient selection and the shopping list's recipe/planning import dialogs also offer **Add without quantities**. Only the shopping copy loses structured quantities/units, including nested recipes. Freeform notes remain intact. Existing item quantities are not reset. Both add actions use the same guarded submission and selection; recipe imports still do not increase manual product frequency.

The header + is the sole entry to the product catalogue on the shopping detail screen. It opens searchable photo cards with aisle filters (all, produce, fresh, pantry, utensils, household, Mealie), inspired by the former Browse products menu. Cards use two columns when space and font scale permit, otherwise one column. Picking a card collapses the catalogue and reveals the optional quantity. Pressing the selected article reopens the catalogue and clears the previous quantity. A custom label must also be explicitly selected before its quantity appears. One FormDialog ScrollView owns vertical scrolling; category chips scroll horizontally, and additional cards appear in batches of 30 through Show more items. The redundant bottom Browse products button is removed in both normal and shopping mode.

Exact duplicate labels retain both their curated aisle and Mealie category membership after deduplication; similar names are never assigned an inferred aisle. Usage ranking is preserved within every category and search result. The shared legacy ShoppingProductPicker remains available in the codebase, but is no longer mounted on this screen.

Confirmed manual and catalogue additions record a local usage count, shared across lists for the same server/account. Frequency comes first, then most recent use, then alphabetical order. Custom names remain available. History starts with this feature, is limited to 500 labels and stays on the device; recipe imports, selections and cancellations do not increase it. Writes are serialized, malformed history falls back to alphabetical suggestions, and a local storage failure cannot turn a confirmed Mealie addition into an error. No server content is changed for ranking. Only identical normalized labels are collapsed in this label-based chooser; aliases remain search terms, never identity evidence.



## Initial delivery evidence

- Product picker: ShoppingProductPicker.tsx, shoppingProducts.ts, ShoppingListDetailScreen.tsx; FR/EN copy.
- Two-column photos, accent-insensitive search, produce/fresh/pantry/utensils/household/Mealie categories. Mealie names stay verbatim; no identity inferred from a photo alias.
- Picking prepares the existing manual form. Quantity is retained. Only its explicit Add action writes, through the existing attribution-safe transport. Closing/searching do not write. Local suggestions remain available on remote failure.
- Validation at 5b8b340: lint, TypeScript, 364 tests passed; Android/iOS exports passed from the integrated primary checkout. Initial isolated iOS export failed because the node_modules junction resolves Expo entry from the primary checkout during integration; rerun on primary passed.
- Expo Go / LDPlayer, primary Metro 8093: opened catalog; saw local food photos; searched carotte and saw curated Carotte and actual Mealie carotte râpée/carottes; selecting Carotte populated form while list stayed 0/1; cleared draft; reopened, filtered utensils with photos; Android Back closed. No production writes performed.
- Not verified interactively: iPhone, dark mode, English, enlarged fonts. No new dependency. Shared primary fast-forwarded locally for live validation, issue branch pushed, PR59 targets feat/46-history-count.

## Multi-selection — issue 60

Code 48f5dcb, integrated with committed planning changes at 53c8e73. Product cards expose selected state and minus/plus (0 removes, max999); selection persists across filters and search. Footer lists selected names/quantities and submits through the existing addItem transport sequentially. Double-submit ref guards repeated taps. Unmount stops subsequent sends. First failed/uncertain request stops the batch; completed and uncertain items are removed from retry selection, untouched products remain selected. The themed notice asks to inspect the list before manually selecting an uncertain product again. No atomic multi-item API claim.

Validation: 372 tests after integration PASS, lint and TypeScript PASS. Android/iOS exports from primary completed. LDPlayer Expo: selected Carotte2 and Pomme de terre1, observed checks, quantity steppers and footer count2; closed without submission. Actual batch writes tested with synthetic transport including partial failure and cancellation; production writes and iPhone not tested. Concurrent planning changes in primary preserved. PR creation found no commits between base and feature because shared branch was already pushed by concurrent work; issue60 holds the handoff.
