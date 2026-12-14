export const spacing = {
  xs: 4, sm: 8, md: 16, lg: 24, xl: 32, xxl: 48,
};

export const layout = {
  screenInset: 20,
  cardGap: 12,
  cardPadding: 16,
  ingredientPhoto: 32,
  sectionGap: 24,
  touchTarget: 48,
};

export const corners = { field: 16, image: 16, card: 24, modal: 28, pill: 999 };
/** `easeOut` is a cubic-bezier for UI that enters, leaves or settles: fast start, no slow wind-up. */
export const motion = { pressScale: 0.96, duration: 180, easeOut: [0.23, 1, 0.32, 1] as const };

export const typography = {
  // iOS Body and Subheadline at the default text size. Native Text handles scaling.
  listBody: { fontSize: 17, lineHeight: 22 },
  listDetail: { fontSize: 15, lineHeight: 20 },
  size: { xs: 11, sm: 13, md: 15, lg: 17, xl: 20, xxl: 24, display: 32 },
  /** Guided cooking keeps instructions readable while away from the screen. */
  cooking: { body: 22, section: 24 },
  weight: {
    regular: '400' as const, medium: '500' as const,
    semibold: '600' as const, bold: '700' as const,
  },
};
