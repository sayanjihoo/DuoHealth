import type { Translations } from "./ru";

type DeepPartial<T> = { [K in keyof T]?: T[K] extends object ? DeepPartial<T[K]> : T[K] };

/**
 * Kazakh — key skeleton with the first translated strings. Missing keys fall back to Russian.
 * TODO: full translation if the customer needs it (question 6 in docs/questions.md).
 */
export const kk: DeepPartial<Translations> = {
  common: { retry: "Қайталау", cancel: "Бас тарту", close: "Жабу", signOut: "Шығу" },
  welcome: {
    patient: "Пациент ретінде кіру",
    doctor: "Дәрігер ретінде кіру",
  },
  login: { password: "Құпиясөз", submit: "Кіру", phone: "Телефон нөмірі" },
};
