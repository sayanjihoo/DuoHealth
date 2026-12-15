import { colors, fonts } from "@/theme/tokens";

/**
 * Explicit label line height and item padding: with the Golos font the default tab bar cut the
 * descenders of the labels on some screens (Phase 0 screenshots).
 */
export const tabScreenOptions = {
  headerShown: false,
  tabBarActiveTintColor: colors.primary,
  tabBarInactiveTintColor: colors.inkMuted,
  tabBarLabelStyle: { fontFamily: fonts.medium, fontSize: 12, lineHeight: 16, marginBottom: 2 },
  tabBarItemStyle: { paddingTop: 4, paddingBottom: 2 },
  tabBarStyle: { backgroundColor: colors.surface, borderTopColor: colors.line, minHeight: 60 },
  sceneStyle: { backgroundColor: colors.paper },
} as const;

/** The doctor's workspace: a midnight tab bar with the lime accent — never mistaken for the patient app. */
export const doctorTabScreenOptions = {
  ...tabScreenOptions,
  tabBarActiveTintColor: colors.lime,
  tabBarInactiveTintColor: colors.onMidnightMuted,
  tabBarStyle: {
    backgroundColor: colors.midnight,
    borderTopColor: colors.midnightRaised,
    minHeight: 60,
  },
} as const;
