/**
 * DuoHealth design tokens — direction «Midnight & Lime».
 *
 * Midnight green carries trust and contrast; warm ivory makes the patient side welcoming; a muted
 * lime is the signature accent, used ONLY on dark surfaces (it fails contrast on white). The
 * doctor works in a dark midnight workspace, so the two roles are told apart at a glance.
 * The clinic ribbon keeps its own colour, so the person always sees WHICH clinic's data is on
 * screen (ТЗ 3.3).
 */
export const colors = {
  /** Warm ivory page */
  paper: "#F5F4EF",
  surface: "#FFFFFF",
  /** Slightly sunken areas: inputs at rest, segmented controls, table heads */
  sunken: "#EEEDE6",
  /** Graphite text */
  ink: "#151D1B",
  inkMuted: "#545E5B",
  /** Placeholders, disabled rows, chevrons — still 4.5:1 on white. */
  inkFaint: "#66706D",
  line: "#E2E0D7",
  lineStrong: "#CFCCC1",
  /** Midnight green — primary action and brand */
  primary: "#0F3B35",
  primaryPressed: "#0A2B27",
  primarySoft: "#E5EEEA",
  onPrimary: "#FFFFFF",
  /** Signature lime — on midnight only */
  lime: "#CDEB6A",
  limeSoft: "#EEF7CF",
  /** Doctor workspace */
  midnight: "#0D2622",
  midnightRaised: "#163632",
  onMidnight: "#F2F5EE",
  onMidnightMuted: "#A9B8B2",
  danger: "#A8321F",
  dangerSoft: "#FAE9E4",
  success: "#2B6E45",
  successSoft: "#E5F1E8",
  warning: "#7C5500",
  warningSoft: "#FBF0D6",
  focus: "#3F7F72",
  scrim: "#0D262299",
} as const;

/** Clinic ribbon colours, assigned in registry order; all pass 4.5:1 with white text. */
export const clinicAccents = [
  "#1F6B5C",
  "#5B4BB0",
  "#9A4F1C",
  "#2C5B9E",
  "#8C3260",
  "#4C6620",
] as const;

export function clinicAccent(clinicId: string, order: readonly string[]): string {
  const index = order.indexOf(clinicId);
  const fallback = [...clinicId].reduce((sum, ch) => sum + ch.charCodeAt(0), 0);
  return clinicAccents[(index >= 0 ? index : fallback) % clinicAccents.length]!;
}

export const space = { xxs: 2, xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32, xxxl: 48 } as const;

/** Restrained radii: precise, not bubbly. */
export const radius = { sm: 8, md: 12, lg: 16, pill: 999 } as const;

/** Wide screens (desktop browser, tablet): the app sits in a centred frame, text in a readable column. */
export const layout = {
  wide: 900,
  sidebar: 1100,
  frame: 1080,
  frameWide: 1360,
  content: 920,
} as const;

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
  title3: { fontFamily: fonts.semibold, fontSize: 18, lineHeight: 24, letterSpacing: -0.1 },
  title2: { fontFamily: fonts.semibold, fontSize: 22, lineHeight: 28, letterSpacing: -0.3 },
  title1: { fontFamily: fonts.bold, fontSize: 28, lineHeight: 34, letterSpacing: -0.6 },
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

/** Soft card elevation that looks the same on iOS, Android and the web. */
export const shadow = {
  card: {
    shadowColor: "#0D2622",
    shadowOpacity: 0.05,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 2 },
    elevation: 1,
  },
  raised: {
    shadowColor: "#0D2622",
    shadowOpacity: 0.12,
    shadowRadius: 20,
    shadowOffset: { width: 0, height: 8 },
    elevation: 6,
  },
} as const;
