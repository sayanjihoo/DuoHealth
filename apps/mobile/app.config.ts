import type { ConfigContext, ExpoConfig } from "expo/config";

/**
 * app.json plus what exists only on the build server, never in the repository:
 * GOOGLE_SERVICES_JSON — the Firebase file for Android push (FCM), an EAS environment variable
 * of type "file" (docs/release.md). Without it the build works, but Android gets no push.
 */
export default ({ config }: ConfigContext): ExpoConfig => {
  const googleServicesFile = process.env.GOOGLE_SERVICES_JSON;
  const sourceRevision = process.env.DUOHEALTH_SOURCE_REVISION;
  const profile = process.env.EXPO_PUBLIC_DEPLOYMENT_PROFILE;
  // live-demo: the final's stand bound to real MyDoc data; installs beside the jury APK.
  const managed = profile === "staging" || profile === "production" || profile === "live-demo";
  if (managed) {
    const url = new URL(process.env.EXPO_PUBLIC_API_URL ?? "");
    if (
      url.protocol !== "https:" ||
      url.username ||
      url.password ||
      url.search ||
      url.hash ||
      url.pathname !== "/" ||
      url.hostname === "mydocgateway-production.up.railway.app" ||
      url.hostname.endsWith(".invalid")
    ) {
      throw new Error(
        "Set EXPO_PUBLIC_API_URL to the approved HTTPS gateway origin for this build",
      );
    }
  }
  const bundleId = managed ? `kz.duotech.mydoc.${profile.replace("-", "")}` : undefined;
  return {
    ...config,
    name: config.name ?? "MyDoc",
    slug: config.slug ?? "mydoc-mobile",
    ...(sourceRevision && /^[a-f0-9]{40}$/.test(sourceRevision)
      ? { extra: { ...config.extra, sourceRevision } }
      : {}),
    ...(bundleId ? { ios: { ...config.ios, bundleIdentifier: bundleId } } : {}),
    android: {
      ...config.android,
      ...(bundleId ? { package: bundleId } : {}),
      ...(googleServicesFile ? { googleServicesFile } : {}),
    },
  };
};
