import { getLocales } from "expo-localization";
import i18n from "i18next";
import { initReactI18next } from "react-i18next";
import { kk } from "./kk";
import { ru } from "./ru";

const deviceLanguage = getLocales()[0]?.languageCode;

void i18n.use(initReactI18next).init({
  resources: { ru: { translation: ru }, kk: { translation: kk } },
  // Russian is the main language; Kazakh is a skeleton for now, so it is opt-in.
  lng: deviceLanguage === "kk" && process.env.EXPO_PUBLIC_ENABLE_KK === "true" ? "kk" : "ru",
  fallbackLng: "ru",
  interpolation: { escapeValue: false },
  returnNull: false,
});

export default i18n;
