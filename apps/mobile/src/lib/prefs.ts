import { IS_WEB } from "./config";
import { secureStorage } from "./secureStorage";

/**
 * Interface settings that are not secrets (language, text size): on web in localStorage, on
 * phones next to the other settings. Failures are swallowed: a lost setting is not worth an error.
 */
export async function readPref(key: string): Promise<string | null> {
  if (IS_WEB) {
    try {
      return globalThis.localStorage?.getItem(key) ?? null;
    } catch {
      return null;
    }
  }
  return secureStorage.get(key).catch(() => null);
}

export async function writePref(key: string, value: string): Promise<void> {
  if (IS_WEB) {
    try {
      globalThis.localStorage?.setItem(key, value);
    } catch {
      // private mode: the choice lasts until the page is closed
    }
    return;
  }
  await secureStorage.set(key, value).catch(() => undefined);
}
