import * as SecureStore from "expo-secure-store";
import { IS_WEB } from "./config";

/**
 * Only the refresh token (and the «no push on this phone» choice) is persisted, in the iOS Keychain / Android Keystore via SecureStore.
 * The access token lives in memory. On web there is no secure store, so nothing is persisted
 * (a page reload signs the user out) — acceptable for the jury preview build.
 */
const memory = new Map<string, string>();

export const secureStorage = {
  async get(key: string): Promise<string | null> {
    if (IS_WEB) return memory.get(key) ?? null;
    return SecureStore.getItemAsync(key);
  },
  async set(key: string, value: string): Promise<void> {
    if (IS_WEB) {
      memory.set(key, value);
      return;
    }
    await SecureStore.setItemAsync(key, value, {
      keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
    });
  },
  async remove(key: string): Promise<void> {
    if (IS_WEB) {
      memory.delete(key);
      return;
    }
    await SecureStore.deleteItemAsync(key);
  },
};

export const REFRESH_TOKEN_KEY = "mydoc.refreshToken";
/** "1" — the person turned push off on this phone; the app does not register it on its own. */
export const PUSH_OPT_OUT_KEY = "mydoc.pushOptOut";
