import { useState } from "react";
import { Keyboard, Modal, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTranslation } from "react-i18next";
import type { ClinicsQuery } from "@mydoc/shared";
import { useActiveClinic } from "@/state/useActiveClinic";
import { colors, radius, space, touch } from "@/theme/tokens";
import { AppText } from "./AppText";
import { Button } from "./Button";
import { awaitingData } from "@/lib/queryState";

/**
 * The app's signature element: a band in the active clinic's colour at the top of every
 * clinic-scoped screen. Tapping it switches clinic or branch.
 */
export function ClinicRibbon({
  purpose = "records",
  topInset = true,
  compact = false,
}: {
  purpose?: ClinicsQuery["purpose"];
  /** false under a navigation header, which already respects the status bar */
  topInset?: boolean;
  compact?: boolean;
}) {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const [open, setOpen] = useState(false);
  const { clinic, branch, clinics, accent, accentOf, select, query } = useActiveClinic(purpose);
  const switchable = clinics.length > 1 || (clinic?.branches.length ?? 0) > 1;

  const title = clinic?.name ?? (awaitingData(query) ? t("common.loading") : t("clinic.none"));
  const subtitle = branch
    ? t("clinic.branch", { name: branch.shortName ?? branch.name })
    : clinic && clinic.branches.length > 1
      ? t("clinic.allBranches")
      : clinic?.branches[0]
        ? t("clinic.branch", { name: clinic.branches[0].shortName ?? clinic.branches[0].name })
        : null;

  return (
    <>
      <Pressable
        onPress={() => {
          Keyboard.dismiss();
          setOpen(true);
        }}
        disabled={!switchable}
        accessibilityRole="button"
        accessibilityLabel={`${title}. ${subtitle ?? ""}`}
        accessibilityHint={switchable ? t("clinic.choose") : undefined}
        style={({ pressed }) => [
          styles.ribbon,
          compact && styles.compact,
          {
            backgroundColor: compact ? "transparent" : (accent ?? colors.primary),
            paddingTop: (topInset ? insets.top : 0) + space.md,
            opacity: pressed ? 0.92 : 1,
          },
        ]}
      >
        <View style={styles.ribbonText}>
          <AppText
            variant={compact ? "bodyStrong" : "title3"}
            tone={compact ? "ink" : "onPrimary"}
            numberOfLines={2}
          >
            {title}
          </AppText>
          <View style={styles.metaRow}>
            {subtitle ? (
              <AppText
                variant="caption"
                tone={compact ? "muted" : "onPrimary"}
                style={styles.dim}
                numberOfLines={1}
              >
                {subtitle}
              </AppText>
            ) : null}
            {clinic?.source === "mock" && !compact ? (
              <View style={styles.demo}>
                <AppText variant="caption" tone="onPrimary">
                  {t("common.demoClinic")}
                </AppText>
              </View>
            ) : null}
          </View>
        </View>
        {switchable ? (
          <AppText variant="label" tone={compact ? "ink" : "onPrimary"} style={styles.change}>
            {t("clinic.change")}
          </AppText>
        ) : null}
      </Pressable>

      <Modal visible={open} transparent animationType="slide" onRequestClose={() => setOpen(false)}>
        <Pressable
          style={styles.backdrop}
          onPress={() => setOpen(false)}
          accessibilityLabel={t("common.close")}
        />
        <View style={[styles.sheet, { paddingBottom: insets.bottom + space.lg }]}>
          <AppText variant="title2">{t("clinic.choose")}</AppText>
          <ScrollView style={styles.list} contentContainerStyle={{ gap: space.md }}>
            {clinics.map((c) => {
              const selected = c.id === clinic?.id;
              return (
                <View
                  key={c.id}
                  style={[
                    styles.clinicRow,
                    selected && { borderColor: accentOf(c.id), borderWidth: 2 },
                  ]}
                >
                  <View style={[styles.swatch, { backgroundColor: accentOf(c.id) }]} />
                  <View style={styles.clinicBody}>
                    <Pressable
                      onPress={() => {
                        select(c.id, null);
                        setOpen(false);
                      }}
                      accessibilityRole="button"
                      accessibilityState={{ selected }}
                      style={styles.clinicName}
                    >
                      <AppText variant="bodyStrong">{c.name}</AppText>
                      {c.source === "mock" ? (
                        <AppText variant="caption" tone="muted">
                          {t("common.demoClinic")}
                        </AppText>
                      ) : null}
                    </Pressable>
                    {c.branches.length > 1 ? (
                      <View style={styles.branches}>
                        {c.branches.map((b) => {
                          const on = selected && branch?.id === b.id;
                          return (
                            <Pressable
                              key={b.id}
                              onPress={() => {
                                select(c.id, b.id);
                                setOpen(false);
                              }}
                              accessibilityRole="button"
                              accessibilityState={{ selected: on }}
                              style={[
                                styles.branchChip,
                                on && {
                                  backgroundColor: accentOf(c.id),
                                  borderColor: accentOf(c.id),
                                },
                              ]}
                            >
                              <AppText variant="label" tone={on ? "onPrimary" : "ink"}>
                                {b.shortName ?? b.name}
                              </AppText>
                            </Pressable>
                          );
                        })}
                      </View>
                    ) : null}
                  </View>
                </View>
              );
            })}
          </ScrollView>
          <Button title={t("common.close")} variant="secondary" onPress={() => setOpen(false)} />
        </View>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  ribbon: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
    paddingHorizontal: space.lg,
    paddingBottom: space.md,
    minHeight: touch,
  },
  compact: { borderBottomWidth: 1, borderBottomColor: "rgba(70,40,68,0.15)" },
  ribbonText: { flex: 1, gap: space.xs },
  metaRow: { flexDirection: "row", alignItems: "center", gap: space.sm, flexWrap: "wrap" },
  dim: { opacity: 0.88 },
  demo: {
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.6)",
    borderRadius: radius.pill,
    paddingHorizontal: space.sm,
  },
  change: { textDecorationLine: "underline" },
  backdrop: { flex: 1, backgroundColor: "rgba(19,36,44,0.45)" },
  sheet: {
    backgroundColor: colors.paper,
    borderTopLeftRadius: radius.lg,
    borderTopRightRadius: radius.lg,
    padding: space.lg,
    gap: space.lg,
    maxHeight: "80%",
  },
  list: { flexGrow: 0 },
  clinicRow: {
    flexDirection: "row",
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.line,
    overflow: "hidden",
  },
  swatch: { width: 8 },
  clinicBody: { flex: 1, padding: space.md, gap: space.sm },
  clinicName: { minHeight: touch - 8, justifyContent: "center" },
  branches: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
  branchChip: {
    minHeight: 40,
    justifyContent: "center",
    paddingHorizontal: space.md,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.line,
  },
});
