import { Platform } from "react-native";

/**
 * Gateway address, inlined at build time from EXPO_PUBLIC_API_URL (eas.json / .env).
 * "same-origin" — the web build is served by the gateway itself (demo deployment).
 */
const RAW_API_URL = process.env.EXPO_PUBLIC_API_URL ?? "http://localhost:8080";
export const API_URL = RAW_API_URL === "same-origin" ? "" : RAW_API_URL.replace(/\/+$/, "");

export const IS_WEB = Platform.OS === "web";
const profile = process.env.EXPO_PUBLIC_DEPLOYMENT_PROFILE;
export const SHOW_DEMO_ACCOUNTS =
  profile !== "staging" && profile !== "production" && profile !== "live-demo";

export const REQUEST_TIMEOUT_MS = 20_000;
