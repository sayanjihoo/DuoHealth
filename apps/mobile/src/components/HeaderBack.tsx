import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { Platform, Pressable, StyleSheet } from "react-native";
import { tr } from "@/i18n/tr";
import { colors, radius, touch } from "@/theme/tokens";

/**
 * Back button of the web build. The stock one is 30×30 and tells screen readers
 * «welcome, back» in English; phones keep their native back button (system size and language).
 */
function HeaderBack() {
  const router = useRouter();
  return (
    <Pressable
      onPress={() => router.back()}
      accessibilityRole="button"
      accessibilityLabel={tr("Назад")}
      style={({ pressed }) => [styles.button, pressed && { backgroundColor: colors.primarySoft }]}
    >
      <Ionicons name="chevron-back" size={26} color={colors.primary} />
    </Pressable>
  );
}

/** Spread into a Stack's screenOptions. */
export const webHeaderBack =
  Platform.OS === "web"
    ? {
        headerLeft: ({ canGoBack }: { canGoBack?: boolean }) => (canGoBack ? <HeaderBack /> : null),
      }
    : {};

const styles = StyleSheet.create({
  button: {
    width: touch,
    height: touch,
    borderRadius: radius.md,
    alignItems: "center",
    justifyContent: "center",
  },
});
