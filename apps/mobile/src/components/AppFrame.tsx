import type { ReactNode } from "react";
import { Platform, StyleSheet, View } from "react-native";
import { useWide } from "@/lib/useWide";
import { colors, layout, shadow } from "@/theme/tokens";

/**
 * On a desktop browser the app is a centred column, not a phone stretched to 1440 px:
 * headers, clinic ribbons and the bottom action line up with the content.
 * Phones and narrow windows get the app edge to edge, as before.
 */
export function AppFrame({ children }: { children: ReactNode }) {
  const wide = useWide();
  if (!wide || Platform.OS !== "web") return <>{children}</>;
  return (
    <View style={styles.page}>
      <View style={styles.frame}>{children}</View>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.sunken, alignItems: "center" },
  frame: {
    flex: 1,
    width: "100%",
    maxWidth: layout.frame,
    backgroundColor: colors.paper,
    borderLeftWidth: 1,
    borderRightWidth: 1,
    borderColor: colors.line,
    overflow: "hidden",
    ...shadow.raised,
  },
});
