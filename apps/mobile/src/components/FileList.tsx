import { Linking, Platform, Pressable, Share, StyleSheet, View } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import type { LabResult, PatientFile } from "@mydoc/shared";
import { formatDay } from "@/lib/format";
import { colors, space } from "@/theme/tokens";
import { AppText } from "./AppText";
import { ListGroup } from "./ListRow";
import { StatusChip } from "./Pieces";
import { tr } from "@/i18n/tr";

const ICON: Record<string, React.ComponentProps<typeof Ionicons>["name"]> = {
  conclusion: "document-text-outline",
  referral: "arrow-redo-outline",
  certificate: "ribbon-outline",
  lab: "flask-outline",
  image: "image-outline",
  video: "videocam-outline",
};

/** Files stay in the MIS: the app opens them by link and can share the link (ТЗ 4.7, 6). */
async function openFile(file: PatientFile) {
  if (file.url) await Linking.openURL(file.url);
}

async function shareFile(file: PatientFile) {
  if (!file.url) return;
  try {
    await Share.share(
      Platform.OS === "ios"
        ? { url: file.url, message: file.title }
        : { message: `${file.title}\n${file.url}` },
    );
  } catch {
    // sharing is optional (not available in every browser)
  }
}

export function FileList({
  files,
  showDate = true,
}: {
  files: (PatientFile | LabResult)[];
  showDate?: boolean;
}) {
  return (
    <ListGroup>
      {files.map((f) => (
        <View key={`${f.kind}-${f.id}`} style={styles.row}>
          <Pressable
            onPress={() => void openFile(f)}
            disabled={!f.url}
            accessibilityRole="link"
            accessibilityLabel={`${f.title}, ${formatDay(f.day)}`}
            style={({ pressed }) => [styles.main, pressed && { opacity: 0.7 }]}
          >
            <Ionicons name={ICON[f.kind] ?? "document-outline"} size={24} color={colors.primary} />
            <View style={styles.text}>
              <AppText variant="bodyStrong">{f.title}</AppText>
              <AppText variant="caption" tone="muted">
                {[showDate ? formatDay(f.day) : null, f.place.branchName]
                  .filter(Boolean)
                  .join(" · ")}
              </AppText>
              <View style={styles.chips}>
                {"status" in f ? (
                  <StatusChip
                    label={f.status === "ready" ? tr("Готов") : tr("В работе")}
                    tone={f.status === "ready" ? "success" : "warning"}
                  />
                ) : null}
                {f.signed ? <StatusChip label={tr("Подписан")} tone="info" /> : null}
              </View>
            </View>
          </Pressable>
          {f.url ? (
            <Pressable
              onPress={() => void shareFile(f)}
              accessibilityRole="button"
              accessibilityLabel={tr("Поделиться: {{title}}", { title: f.title })}
              hitSlop={8}
              style={styles.share}
            >
              <Ionicons name="share-outline" size={20} color={colors.inkMuted} />
            </Pressable>
          ) : null}
        </View>
      ))}
    </ListGroup>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: "row",
    alignItems: "center",
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.line,
  },
  main: {
    flex: 1,
    flexDirection: "row",
    gap: space.md,
    padding: space.lg,
    alignItems: "flex-start",
  },
  text: { flex: 1, gap: space.xxs },
  chips: { flexDirection: "row", gap: space.sm, flexWrap: "wrap" },
  share: { padding: space.lg },
});
