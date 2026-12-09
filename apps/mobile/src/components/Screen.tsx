import type { ReactNode } from "react";
import {
  KeyboardAvoidingView,
  Platform,
  RefreshControl,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { colors, space } from "@/theme/tokens";
import { OfflineBanner } from "./OfflineBanner";

interface ScreenProps {
  children: ReactNode;
  /** Rendered above the scroll area, edge to edge (e.g. the clinic ribbon). */
  header?: ReactNode;
  scroll?: boolean;
  refreshing?: boolean;
  onRefresh?: () => void;
  /** Respect the top inset (screens without a navigation header). */
  topInset?: boolean;
}

export function Screen({
  children,
  header,
  scroll = true,
  refreshing,
  onRefresh,
  topInset = true,
}: ScreenProps) {
  const insets = useSafeAreaInsets();
  const content = <View style={styles.content}>{children}</View>;
  return (
    <View style={[styles.root, { paddingTop: topInset && !header ? insets.top : 0 }]}>
      {header}
      <OfflineBanner />
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        {scroll ? (
          <ScrollView
            style={styles.flex}
            contentContainerStyle={{ paddingBottom: insets.bottom + space.xl }}
            keyboardShouldPersistTaps="handled"
            refreshControl={
              onRefresh ? (
                <RefreshControl
                  refreshing={Boolean(refreshing)}
                  onRefresh={onRefresh}
                  tintColor={colors.primary}
                />
              ) : undefined
            }
          >
            {content}
          </ScrollView>
        ) : (
          content
        )}
      </KeyboardAvoidingView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.paper },
  flex: { flex: 1 },
  content: { paddingHorizontal: space.lg, paddingTop: space.lg, gap: space.lg },
});
