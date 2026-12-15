import type { ComponentProps } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { colors, radius, shadow, space } from "@/theme/tokens";
import { AppText } from "./AppText";

/** A section of the cabinet as a tappable tile: icon, name, and a badge when something is new. */
export function QuickTile({
  icon,
  label,
  onPress,
  badge,
}: {
  icon: ComponentProps<typeof Ionicons>["name"];
  label: string;
  onPress: () => void;
  badge?: number;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={badge ? `${label}, ${badge}` : label}
      onPress={onPress}
      style={({ pressed }) => [styles.tile, pressed && styles.pressed]}
    >
      <View style={styles.icon}>
        <Ionicons name={icon} size={22} color={colors.primary} />
        {badge ? (
          <View style={styles.badge}>
            <AppText variant="caption" tone="onPrimary" style={styles.badgeText}>
              {badge > 9 ? "9+" : badge}
            </AppText>
          </View>
        ) : null}
      </View>
      <AppText variant="label" style={styles.label} numberOfLines={2}>
        {label}
      </AppText>
    </Pressable>
  );
}

/** Two tiles per row on a phone, four in a row on a wide screen. */
export function QuickTiles({ children }: { children: React.ReactNode }) {
  return <View style={styles.grid}>{children}</View>;
}

const styles = StyleSheet.create({
  grid: { flexDirection: "row", flexWrap: "wrap", gap: space.md },
  tile: {
    flexGrow: 1,
    flexBasis: 150,
    minHeight: 96,
    padding: space.lg,
    gap: space.sm,
    borderRadius: radius.lg,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line,
    ...shadow.card,
  },
  pressed: { backgroundColor: colors.primarySoft, transform: [{ scale: 0.98 }] },
  icon: {
    width: 40,
    height: 40,
    borderRadius: radius.md,
    backgroundColor: colors.primarySoft,
    alignItems: "center",
    justifyContent: "center",
  },
  badge: {
    position: "absolute",
    top: -6,
    right: -8,
    minWidth: 20,
    height: 20,
    paddingHorizontal: 5,
    borderRadius: 10,
    backgroundColor: colors.danger,
    alignItems: "center",
    justifyContent: "center",
  },
  badgeText: { fontSize: 11, lineHeight: 14, fontWeight: "700" },
  label: { color: colors.ink },
});
