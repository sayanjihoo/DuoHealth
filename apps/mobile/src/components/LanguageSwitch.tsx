import { StyleSheet, View } from "react-native";
import { useTranslation } from "react-i18next";
import { LANGUAGES, setLanguage, type Language } from "@/i18n/language";
import { space } from "@/theme/tokens";
import { AppText } from "./AppText";
import { Segmented } from "./Segmented";
import { tr } from "@/i18n/tr";

/** «Қазақша / Русский». The whole interface switches at once; data from the MIS stays as is. */
export function LanguageSwitch({ label = true }: { label?: boolean }) {
  const { i18n } = useTranslation();
  const value = (i18n.language === "kk" ? "kk" : "ru") as Language;
  return (
    <View style={styles.wrap}>
      {label ? (
        <AppText variant="label" tone="muted">
          {tr("Тіл · Язык")}
        </AppText>
      ) : null}
      <Segmented value={value} options={LANGUAGES} onChange={(v) => void setLanguage(v)} />
    </View>
  );
}

const styles = StyleSheet.create({ wrap: { gap: space.xs } });
