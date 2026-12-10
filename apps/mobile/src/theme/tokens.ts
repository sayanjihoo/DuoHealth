/**
 * Design tokens. One idea carries the identity: every clinic has its own colour ribbon, so the
 * person always sees WHICH clinic's data is on screen (ТЗ 3.3: data of clinics never mixes).
 * Everything else stays quiet: cool clinical paper, slate ink, one steel-blue action colour.
 */
export const colors = {
  paper: "#F2F5F6",
  surface: "#FFFFFF",
  ink: "#13242C",
  inkMuted: "#56676F",
  /** Placeholders, disabled rows, chevrons — still 4.5:1 on white. */
  inkFaint: "#687880",
  line: "#D9E3E7",
  primary: "#1D6A86",
  primaryPressed: "#16566D",
  primarySoft: "#E3EFF3",
  onPrimary: "#FFFFFF",
  danger: "#B3261E",
  dangerSoft: "#FBE9E7",
  success: "#1F7A4D",
  successSoft: "#E4F3EA",
  warning: "#8A5300",
  warningSoft: "#FFF3DC",
} as const;

/** Clinic ribbon colours, assigned in registry order; all pass 4.5:1 with white text. */
export const clinicAccents = [
  "#107C66",
  "#6750C9",
  "#A8551A",
  "#2F64C2",
  "#9B3466",
  "#4F6B1F",
] as const;

export function clinicAccent(clinicId: string, order: readonly string[]): string {
  const index = order.indexOf(clinicId);
  const fallback = [...clinicId].reduce((sum, ch) => sum + ch.charCodeAt(0), 0);
  return clinicAccents[(index >= 0 ? index : fallback) % clinicAccents.length]!;
}

export const space = { xxs: 2, xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32, xxxl: 48 } as const;

export const radius = { sm: 8, md: 12, lg: 18, pill: 999 } as const;

export const fonts = {
  regular: "GolosText_400Regular",
  medium: "GolosText_500Medium",
  semibold: "GolosText_600SemiBold",
  bold: "GolosText_700Bold",
} as const;

/** Type scale (pt). Body 16 for readability by older patients; times are set large and tabular. */
export const type = {
  caption: { fontFamily: fonts.regular, fontSize: 13, lineHeight: 18 },
  body: { fontFamily: fonts.regular, fontSize: 16, lineHeight: 23 },
  bodyStrong: { fontFamily: fonts.semibold, fontSize: 16, lineHeight: 23 },
  label: { fontFamily: fonts.medium, fontSize: 14, lineHeight: 19 },
  title3: { fontFamily: fonts.semibold, fontSize: 19, lineHeight: 25 },
  title2: { fontFamily: fonts.bold, fontSize: 24, lineHeight: 30 },
  title1: { fontFamily: fonts.bold, fontSize: 32, lineHeight: 38, letterSpacing: -0.5 },
  time: {
    fontFamily: fonts.bold,
    fontSize: 44,
    lineHeight: 48,
    letterSpacing: -1,
    fontVariant: ["tabular-nums" as const],
  },
} as const;

/** Minimum touch target (pt) — above the 44 pt platform minimum. */
export const touch = 48;
