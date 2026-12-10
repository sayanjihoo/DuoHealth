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
