/**
 * A new recipe's photo is drawn on its own only when it was just created here, the switch is on,
 * a provider is set up and the recipe has no photo (an imported recipe usually brings one).
 */
export function shouldAutoDraw(input: { justCreated: boolean; auto: boolean; ready: boolean; hasImage: boolean }) {
  return input.justCreated && input.auto && input.ready && !input.hasImage;
}

/** The names a picture prompt lists: the linked food when there is one, else the line as written. */
export function ingredientNames(rows: readonly { text: string; parsed?: { food?: { name?: string | null } | null } }[]) {
  return rows.map(row => row.parsed?.food?.name?.trim() || row.text.trim()).filter(Boolean);
}
