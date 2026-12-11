/** Synthetic values used only in teaching examples, with the example's own reference intervals. */
export const demoBloodCount = [
  {
    marker: "hemoglobin",
    value: 112,
    unit: "g/L",
    reference: { min: 120, max: 150, unit: "g/L" },
  },
  {
    marker: "leukocytes",
    value: 6.4,
    unit: "10⁹/L",
    reference: { min: 4, max: 9, unit: "10⁹/L" },
  },
] as const;
