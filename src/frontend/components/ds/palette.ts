/**
 * Shared chart color palette. Loosely follows Sure's semantic palette
 * (primary green, plus a rotating set for category breakdowns).
 */
export const CHART_COLORS = [
  '#059669', // primary green
  '#2563eb', // blue
  '#d97706', // amber
  '#dc2626', // red
  '#7c3aed', // violet
  '#0891b2', // cyan
  '#db2777', // pink
  '#65a30d', // lime
];

export function colorForIndex(i: number): string {
  return CHART_COLORS[i % CHART_COLORS.length];
}
