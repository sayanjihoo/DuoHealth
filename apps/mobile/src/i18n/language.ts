import { getLocales } from "expo-localization";
import i18n from "i18next";
import { IS_WEB } from "@/lib/config";
import { secureStorage } from "@/lib/secureStorage";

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

/** Not a secret: on web it is kept in localStorage, on phones next to the other settings. */
async function readStored(): Promise<string | null> {
  if (IS_WEB) {
    try {
      return globalThis.localStorage?.getItem(KEY) ?? null;
    } catch {
      return null;
    }
  }
  return secureStorage.get(KEY);
}

/** At start: the language the person chose before, else the phone's. */
export async function restoreLanguage(): Promise<void> {
  const stored = await readStored().catch(() => null);
  const lang: Language = stored === "kk" || stored === "ru" ? stored : deviceLanguage();
  if (i18n.language !== lang) await i18n.changeLanguage(lang);
}

export async function setLanguage(lang: Language): Promise<void> {
  await i18n.changeLanguage(lang);
  if (IS_WEB) {
    try {
      globalThis.localStorage?.setItem(KEY, lang);
    } catch {
      // private mode: the choice lasts until the page is closed
    }
    return;
  }
  await secureStorage.set(KEY, lang).catch(() => undefined);
}
