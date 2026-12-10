import i18n from "i18next";
import { kkDict } from "./kkDict";

/**
 * Interface text in the app is written in Russian right in the code and translated by this
 * function (gettext style): `tr("Записаться")`, `tr("Шаг {{n}} из {{total}}", { n, total })`.
 * Kazakh texts live in `kkDict.ts`; `pnpm lint` (scripts/check-i18n.mjs) fails if a text has no
 * Kazakh version. Data from the clinic's MIS (names of services, doctors) is shown as it is.
 */
export function tr(
  text: string,
  vars?: Record<string, string | number | null | undefined>,
): string {
  const out = i18n.language === "kk" ? (kkDict[text] ?? text) : text;
  return vars
    ? out.replace(/\{\{(\w+)\}\}/g, (_: string, k: string) => String(vars[k] ?? ""))
    : out;
}

/**
 * Marks a text defined outside a component (a table of titles, statuses) for translation; it is
 * translated where it is shown: `tr(TITLES[step])`. Returns the text unchanged.
 */
export function N_<T extends string>(text: T): T {
  return text;
}
