import { Ionicons } from "@expo/vector-icons";
import { type Href, useRouter } from "expo-router";
import { Platform, Pressable, StyleSheet } from "react-native";
import { tr } from "@/i18n/tr";
import { colors, radius, touch } from "@/theme/tokens";

/**
 * Back button of the web build. The stock one is 30×30 and tells screen readers
 * «welcome, back» in English; phones keep their native back button (system size and language).
 */
function HeaderBack({ fallback }: { fallback: Href }) {
  const router = useRouter();
  return (
    <Pressable
      // A page opened by link or after a reload has no history: go up to the section's start
      // instead of hiding the arrow. Multi-step screens intercept both and step back first.
      onPress={() => (router.canGoBack() ? router.back() : router.replace(fallback))}
      accessibilityRole="button"
      accessibilityLabel={tr("Назад")}
      style={({ pressed }) => [styles.button, pressed && { backgroundColor: colors.primarySoft }]}
    >
      <Ionicons name="chevron-back" size={26} color={colors.primary} />
    </Pressable>
  );
}

/** Spread into a Stack's screenOptions; `fallback` is where «Назад» leads without history. */
export function webHeaderBack(fallback: Href) {
  return Platform.OS === "web" ? { headerLeft: () => <HeaderBack fallback={fallback} /> } : {};
}

const styles = StyleSheet.create({
  button: {
    width: touch,
    height: touch,
    borderRadius: radius.md,
    alignItems: "center",
    justifyContent: "center",
  },
});
