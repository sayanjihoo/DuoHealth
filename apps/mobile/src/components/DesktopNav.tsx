import Ionicons from "@expo/vector-icons/Ionicons";
import { usePathname, useRouter, type Href } from "expo-router";
import { Pressable, StyleSheet, View } from "react-native";
import { AppText } from "./AppText";
import { Wordmark } from "./BrandMark";
import { N_, tr } from "@/i18n/tr";
import { colors, radius, space } from "@/theme/tokens";

type Item = {
  href: Href;
  match: string;
  label: string;
  icon: React.ComponentProps<typeof Ionicons>["name"];
};

/** The same destinations as the patient home tiles: the sidebar adds no new feature. */
const PATIENT: Item[] = [
  { href: "/home", match: "/home", label: N_("Главная"), icon: "home-outline" },
  {
    href: "/appointments",
    match: "/appointments",
    label: N_("Мои записи"),
    icon: "calendar-outline",
  },
  { href: "/records", match: "/records", label: N_("Медкарта"), icon: "document-text-outline" },
  { href: "/book", match: "/book", label: N_("Записаться"), icon: "add-circle-outline" },
  {
    href: "/booking-assistant",
    match: "/booking-assistant",
    label: N_("Подобрать время"),
    icon: "infinite-outline",
  },
  {
    href: "/notifications",
    match: "/notifications",
    label: N_("Уведомления"),
    icon: "notifications-outline",
  },
  { href: "/more", match: "/more", label: N_("Ещё"), icon: "ellipsis-horizontal" },
];

/**
 * Desktop sidebar for the patient (web, ≥ layout.sidebar px). Phones and tablets keep the
 * home tiles and back buttons; nothing here is reachable only from the sidebar.
 */
export function PatientSidebar() {
  const router = useRouter();
  const path = usePathname();
  return (
    <View style={styles.side} accessibilityRole="menu">
      <View style={styles.brand}>
        <Wordmark size={30} />
      </View>
      {PATIENT.map((item) => {
        const active = path === item.match || path.startsWith(`${item.match}/`);
        return (
          <Pressable
            key={item.match}
            accessibilityRole="menuitem"
            accessibilityState={{ selected: active }}
            accessibilityLabel={tr(item.label)}
            onPress={() => router.navigate(item.href)}
            style={({ pressed, hovered }) => [
              styles.item,
              (hovered || pressed) && !active && styles.hover,
              active && styles.active,
            ]}
          >
            <Ionicons
              name={item.icon}
              size={20}
              color={active ? colors.onPrimary : colors.inkMuted}
            />
            <AppText variant="label" tone={active ? "onPrimary" : "ink"}>
              {tr(item.label)}
            </AppText>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  side: {
    width: 248,
    paddingHorizontal: space.md,
    paddingVertical: space.lg,
    gap: space.xs,
    backgroundColor: colors.surface,
    borderRightWidth: 1,
    borderColor: colors.line,
  },
  brand: { paddingHorizontal: space.sm, paddingBottom: space.lg },
  item: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
    minHeight: 44,
    paddingHorizontal: space.md,
    borderRadius: radius.md,
  },
  hover: { backgroundColor: colors.sunken },
  active: { backgroundColor: colors.primary },
});
