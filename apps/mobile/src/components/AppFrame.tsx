import type { ReactNode } from "react";
import { Platform, StyleSheet, useWindowDimensions, View } from "react-native";
import { usePathname } from "expo-router";
import { PatientSidebar } from "./DesktopNav";
import { useSession } from "@/state/session";
import { colors, layout, shadow } from "@/theme/tokens";

/** Gates shown right after login, before the patient area: no sidebar there. */
const GATES = /^\/(consent|choose-role)/;

/**
 * Desktop browser: a wide workspace instead of a phone stretched to 1440 px — for the patient a
 * sidebar plus the content column, for everything else a centred frame. Phones and narrow
 * windows get the app edge to edge, as before.
 */
export function AppFrame({ children }: { children: ReactNode }) {
  const { width } = useWindowDimensions();
  const path = usePathname();
  const role = useSession((s) => (s.status === "signedIn" ? s.me?.activeRole : undefined));
  if (Platform.OS !== "web" || width < layout.wide) return <>{children}</>;
  const sidebar = role === "patient" && width >= layout.sidebar && !GATES.test(path);
  return (
    <View style={styles.page}>
      <View style={[styles.frame, sidebar && styles.withSidebar]}>
        {sidebar ? <PatientSidebar /> : null}
        <View style={styles.main}>{children}</View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.sunken, alignItems: "center" },
  frame: {
    flex: 1,
    flexDirection: "row",
    width: "100%",
    maxWidth: layout.frame,
    backgroundColor: colors.paper,
    borderLeftWidth: 1,
    borderRightWidth: 1,
    borderColor: colors.line,
    overflow: "hidden",
    ...shadow.raised,
  },
  withSidebar: { maxWidth: layout.frameWide },
  main: { flex: 1, minWidth: 0 },
});
