import { Platform } from "react-native";

/** Gateway address, inlined at build time from EXPO_PUBLIC_API_URL (eas.json / .env). */
export const API_URL = (process.env.EXPO_PUBLIC_API_URL ?? "http://localhost:8080").replace(
  /\/+$/,
  "",
);

export const IS_WEB = Platform.OS === "web";

export const REQUEST_TIMEOUT_MS = 20_000;
