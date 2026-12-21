/**
 * Map colours from the SG Observatory spec (section 6.1). The UI shell reads the same
 * values as CSS custom properties from index.css; keep the two in step.
 */
export const palette = {
  bg: "#F5F7F8",
  surface: "#FFFFFF",
  sky: "#EAF1F4",
  text: "#26343B",
  textMuted: "#78858D",
  border: "#E3E8EB",
  accent: "#398B83",

  road: "#E5E8EA",
  roadMajor: "#FFFFFF",
  roadCasing: "#DCE1E4",
  expressway: "#FFFFFF",
  expresswayCasing: "#C9D1D5",
  rail: "#B9C3C8",
  boundary: "#9AA7AE",

  building: "#FFFFFF",
  buildingOutline: "#D9E0E3",
  landuseBuilt: "#EEF1F2",

  park: "#DCE9DC",
  parkOutline: "#CBDDCB",
  water: "#DCEBF2",
  waterLine: "#C6DDE8",
  waterLabel: "#6F93A3",
} as const;
