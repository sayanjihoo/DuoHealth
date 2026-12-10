import { Pressable, StyleSheet, View } from "react-native";
import { useTranslation } from "react-i18next";
import { useHealth } from "@/api/queries";
import { colors, radius, space } from "@/theme/tokens";
import { AppText } from "./AppText";
import { N_, tr } from "@/i18n/tr";

export interface DemoAccount {
  name: string;
  detail: string;
  /** 10 local digits */
  phone: string;
}

/** Synthetic accounts from the mock clinics (AGENTS.md §10). Shown only when the gateway runs in demo mode. */
export const DEMO_PATIENTS: DemoAccount[] = [
  { name: "Серикова Динара", detail: N_("Карточки в «Альфе» и «Бете»"), phone: "7000000001" },
  { name: "Петров Алексей", detail: N_("Карточка в «Альфе»"), phone: "7000000002" },
  { name: "Нурланов Ерлан", detail: N_("Пациент «Альфы», также врач"), phone: "7000000102" },
];
export const DEMO_DOCTORS: DemoAccount[] = [
  { name: "Ахметова Айгерим", detail: N_("Терапевт в «Альфе»"), phone: "7000000101" },
  {
    name: "Нурланов Ерлан",
    detail: N_("Кардиолог в «Альфе» и «Бете», также пациент"),
    phone: "7000000102",
  },
  { name: "Ким Елена", detail: N_("Педиатр в «Бете»"), phone: "7000000103" },
];
export const DEMO_PASSWORD = "demo1234";

export function DemoAccounts({
  accounts,
  onPick,
}: {
  accounts: DemoAccount[];
  onPick: (a: DemoAccount) => void;
}) {
  const { t } = useTranslation();
  const health = useHealth();
  if (health.data?.authProvider !== "demo") return null;
  return (
    <View style={styles.box}>
      <AppText variant="bodyStrong">{t("login.demoAccounts")}</AppText>
      <AppText variant="caption" tone="muted">
        {t("login.demoAccountsHint")}
      </AppText>
      {accounts.map((a) => (
        <Pressable
          key={a.phone + a.name}
          onPress={() => onPick(a)}
          accessibilityRole="button"
          style={({ pressed }) => [styles.item, pressed && { backgroundColor: colors.primarySoft }]}
        >
          <AppText variant="label" tone="primary">
            {a.name}
          </AppText>
          <AppText variant="caption" tone="muted">
            {tr(a.detail)}
          </AppText>
        </Pressable>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  box: {
    borderRadius: radius.md,
    borderWidth: 1,
    borderStyle: "dashed",
    borderColor: colors.primary,
    padding: space.md,
    gap: space.xs,
  },
  item: {
    minHeight: 48,
    justifyContent: "center",
    borderRadius: radius.sm,
    paddingHorizontal: space.xs,
    paddingVertical: space.xs,
  },
});
