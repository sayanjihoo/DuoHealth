import { StyleSheet, View } from "react-native";
import { AppText } from "./AppText";
import { colors, fonts } from "@/theme/tokens";

/**
 * DuoHealth mark: two interlocking rings — patient and doctor, one record — on a midnight tile.
 * Built from views (no image asset), so it stays sharp at any size and on every platform.
 */
export function BrandMark({ size = 32 }: { size?: number }) {
  const ring = size * 0.42;
  const stroke = Math.max(2, Math.round(size * 0.085));
  return (
    <View
      style={[styles.tile, { width: size, height: size, borderRadius: size * 0.28 }]}
      accessible={false}
      importantForAccessibility="no-hide-descendants"
    >
      <View style={{ width: ring * 1.6, height: ring }}>
        <View
          style={[
            styles.ring,
            { width: ring, height: ring, borderRadius: ring, borderWidth: stroke, left: 0 },
            { borderColor: colors.onMidnight },
          ]}
        />
        <View
          style={[
            styles.ring,
            { width: ring, height: ring, borderRadius: ring, borderWidth: stroke, right: 0 },
            { borderColor: colors.lime },
          ]}
        />
      </View>
    </View>
  );
}

/** Mark + wordmark. «Duo» in the brand weight, «Health» lighter — one word, two voices. */
export function Wordmark({ size = 32, light = false }: { size?: number; light?: boolean }) {
  const color = light ? colors.onMidnight : colors.ink;
  return (
    <View style={styles.row} accessible accessibilityRole="header" accessibilityLabel="DuoHealth">
      <BrandMark size={size} />
      <AppText style={{ fontSize: size * 0.6, lineHeight: size * 0.8, color }}>
        <AppText style={{ fontFamily: fonts.bold, fontSize: size * 0.6, color }}>Duo</AppText>
        <AppText style={{ fontFamily: fonts.regular, fontSize: size * 0.6, color }}>Health</AppText>
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  tile: { backgroundColor: colors.midnight, alignItems: "center", justifyContent: "center" },
  ring: { position: "absolute", top: 0 },
  row: { flexDirection: "row", alignItems: "center", gap: 10 },
});
