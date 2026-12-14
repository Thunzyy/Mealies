# History count and simplified empty state — issue46

RecipeFooter loads first history page on mount so the header count is available while collapsed. Count uses the server total for recipe_id/event_type=info, not loaded-row length; the added date is excluded. Missing count during loading/errors is not shown as zero. Unexpected out-of-scope rows suppress the server count. RecipeFooter remains keyed by recipe.id. Pagination/retry remain available.

Removed the explanatory Mealie text and empty-history sentence. Empty successful history shows only the added date and header count0. Existing server event subjects/messages remain intact. No writes.

Validation: lint/typecheck,191tests,Android/iOS exports PASS. LDPlayer authenticated real recipe shows count0 while collapsed and only Recette ajoutée le 3 juin 2026 expanded. Populated/paginated history and iPhone remain unverified live. Production data unchanged.
