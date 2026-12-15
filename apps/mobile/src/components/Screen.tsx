import type { ComponentRef, ReactNode, Ref } from "react";
import {
  KeyboardAvoidingView,
  Platform,
  RefreshControl,
  ScrollView,
  type ScrollViewProps,
  StyleSheet,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { colors, layout, space } from "@/theme/tokens";
import { OfflineBanner } from "./OfflineBanner";

interface ScreenProps {
  children: ReactNode;
  backgroundColor?: string;
  /** Rendered above the scroll area, edge to edge (e.g. the clinic ribbon). */
  header?: ReactNode;
  /** Stays above the keyboard and outside the scroll area. */
  footer?: ReactNode;
  scrollRef?: Ref<ComponentRef<typeof ScrollView>>;
  scrollEvents?: Pick<ScrollViewProps, "onContentSizeChange" | "onScroll" | "scrollEventThrottle">;
  scrollKey?: string;
  scroll?: boolean;
  refreshing?: boolean;
  onRefresh?: () => void;
  /** Respect the top inset (screens without a navigation header). */
  topInset?: boolean;
  /** Short forms (sign-in, consent): a narrow column reads better on a wide screen. */
  narrow?: boolean;
}

export function Screen({
  children,
  backgroundColor = colors.paper,
  header,
  footer,
  scrollRef,
  scrollEvents,
  scrollKey,
  scroll = true,
  refreshing,
  onRefresh,
  topInset = true,
  narrow = false,
}: ScreenProps) {
  const insets = useSafeAreaInsets();
  const content = <View style={[styles.content, narrow && styles.narrow]}>{children}</View>;
  return (
    <View
      style={[styles.root, { backgroundColor, paddingTop: topInset && !header ? insets.top : 0 }]}
    >
      {header}
      <OfflineBanner />
      <KeyboardAvoidingView
        style={styles.flex}
        // Android draws edge to edge (SDK 54+), so the window no longer shrinks for the keyboard:
        // both phones need the padding, otherwise the keyboard covers fields and the footer.
        behavior={Platform.OS === "web" ? undefined : "padding"}
      >
        {scroll ? (
          <ScrollView
            key={scrollKey}
            ref={scrollRef}
            {...scrollEvents}
            style={styles.flex}
            contentContainerStyle={{ paddingBottom: footer ? space.lg : insets.bottom + space.xl }}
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
        {footer ? (
          <View style={{ paddingBottom: insets.bottom }}>
            <View style={styles.column}>{footer}</View>
          </View>
        ) : null}
      </KeyboardAvoidingView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.paper },
  flex: { flex: 1 },
  // A readable column on tablets and desktop; phones are narrower than it anyway.
  content: {
    paddingHorizontal: space.lg,
    paddingTop: space.lg,
    gap: space.lg,
    width: "100%",
    maxWidth: layout.content,
    alignSelf: "center",
  },
  narrow: { maxWidth: 520 },
  column: { width: "100%", maxWidth: layout.content, alignSelf: "center" },
});
