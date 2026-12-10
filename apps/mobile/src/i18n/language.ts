import { getLocales } from "expo-localization";
import i18n from "i18next";
import { readPref, writePref } from "@/lib/prefs";

export type Language = "ru" | "kk";
export const LANGUAGES: { value: Language; label: string }[] = [
  { value: "kk", label: "Қазақша" },
  { value: "ru", label: "Русский" },
];

const KEY = "mydoc.language";

/** The phone's language if it is Kazakh, otherwise Russian (the main language). */
export function deviceLanguage(): Language {
  return getLocales()[0]?.languageCode === "kk" ? "kk" : "ru";
}

/** At start: the language the person chose before, else the phone's. */
export async function restoreLanguage(): Promise<void> {
  const stored = await readPref(KEY);
  const lang: Language = stored === "kk" || stored === "ru" ? stored : deviceLanguage();
  if (i18n.language !== lang) await i18n.changeLanguage(lang);
}

export async function setLanguage(lang: Language): Promise<void> {
  await i18n.changeLanguage(lang);
  await writePref(KEY, lang);
}
