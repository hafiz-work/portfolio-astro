/**
 * A card in MapFrame's card column: a floating card from md, a plain section of the bottom sheet
 * below md (the sheet is the card there). `map-card` is how the column knows it has something to show.
 * Order inside the column, every size: what was picked (order-1), its actions (order-2), tools (order-3).
 */
/** Every card floating on the map: one look for the rail and bus views. */
export const CARD =
  "rounded-xl bg-white/95 text-gray-950 shadow-lg ring-1 ring-gray-950/10 backdrop-blur-sm dark:bg-gray-900/95 dark:text-white dark:ring-white/10";

export const SHEET_CARD = "map-card max-md:rounded-none max-md:bg-transparent max-md:shadow-none max-md:ring-0 max-md:backdrop-blur-none";
