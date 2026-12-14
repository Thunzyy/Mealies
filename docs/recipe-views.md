# Recipe home views — issue42

Compact: small thumbnail, title, time/category, independent favorite. Expanded: full-width landscape image and description. Grid: original two columns (initial default). The current view appears beside sort and opens an AppAlert menu with a checked selection. FR labels Compact/Détaillé/Grille; EN Compact/Expanded/Grid.

useRecipeView persists in AsyncStorage before applying; unreadable/invalid storage falls back to grid. Initial loading disables selection, writes are serialized, failures show the standard themed error. Only FlatList remounts when view changes, avoiding the native numColumns invariant while preserving screen queries and filters. Changing view resets scroll to the top. RecipeCard's row default remains for other screens. No server writes.

Validation: lint/typecheck;191 existing tests; Android/iOS exports. LDPlayer rendered all three layouts, menu selection and persisted Expanded after force-stop/reopen. Production read-only. iPhone and large-text/dark screenshots not performed for this change; pagination beyond27 recipes not exercised on production.
