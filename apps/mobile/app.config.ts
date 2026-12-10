import type { ConfigContext, ExpoConfig } from "expo/config";

/**
 * app.json plus what exists only on the build server, never in the repository:
 * GOOGLE_SERVICES_JSON — the Firebase file for Android push (FCM), an EAS environment variable
 * of type "file" (docs/release.md). Without it the build works, but Android gets no push.
 */
export default ({ config }: ConfigContext): ExpoConfig => {
  const googleServicesFile = process.env.GOOGLE_SERVICES_JSON;
  return {
    ...config,
    name: config.name ?? "MyDoc",
    slug: config.slug ?? "mydoc-mobile",
    android: { ...config.android, ...(googleServicesFile ? { googleServicesFile } : {}) },
  };
};
