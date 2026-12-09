import { colors, fonts } from "@/theme/tokens";

export const tabScreenOptions = {
  headerShown: false,
  tabBarActiveTintColor: colors.primary,
  tabBarInactiveTintColor: colors.inkMuted,
  tabBarLabelStyle: { fontFamily: fonts.medium, fontSize: 12 },
  tabBarStyle: { backgroundColor: colors.surface, borderTopColor: colors.line },
  sceneStyle: { backgroundColor: colors.paper },
} as const;
