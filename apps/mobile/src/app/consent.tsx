import { useRouter } from "expo-router";
import { useTranslation } from "react-i18next";
import { AppText } from "@/components/AppText";
import { Button } from "@/components/Button";
import { Screen } from "@/components/Screen";
import { ErrorState } from "@/components/States";
import { useAcceptConsent, useSignOut } from "@/api/queries";

/** Shown once after the first login (AGENTS.md §8.5). */
export default function Consent() {
  const { t } = useTranslation();
  const router = useRouter();
  const accept = useAcceptConsent();
  const acceptAndGo = () => accept.mutate(undefined, { onSuccess: () => router.replace("/") });
  const signOut = useSignOut();
  return (
    <Screen narrow>
      <AppText variant="title2" accessibilityRole="header">
        {t("consent.title")}
      </AppText>
      <AppText variant="body">{t("consent.body")}</AppText>
      {accept.error ? <ErrorState error={accept.error} onRetry={acceptAndGo} /> : null}
      <Button title={t("consent.accept")} loading={accept.isPending} onPress={acceptAndGo} />
      <Button title={t("common.signOut")} variant="quiet" onPress={() => void signOut()} />
    </Screen>
  );
}
