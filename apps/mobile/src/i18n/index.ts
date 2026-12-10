import i18n from "i18next";
import { initReactI18next } from "react-i18next";
import { deviceLanguage } from "./language";
import { kk } from "./kk";
import { ru } from "./ru";

void i18n.use(initReactI18next).init({
  resources: { ru: { translation: ru }, kk: { translation: kk } },
  // Russian is the main language; Kazakh is chosen on the first screen or in the profile, or
  // follows the phone. The saved choice is applied at start (restoreLanguage in _layout).
  lng: deviceLanguage(),
  fallbackLng: "ru",
  interpolation: { escapeValue: false },
  returnNull: false,
});

export default i18n;
