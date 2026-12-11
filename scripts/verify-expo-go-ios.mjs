import { createHash } from "node:crypto";
import { pathToFileURL } from "node:url";

const releasePath = "/expo-go-ios/";
const previewManifest = `${releasePath}lab-chat-preview.json`;

export async function verifyExpoGoIos(gatewayUrl, request = fetch) {
  const gateway = new URL(gatewayUrl);
  if (gateway.protocol !== "https:" || gateway.username || gateway.password) {
    throw new Error("Pass the public HTTPS gateway URL without credentials");
  }

  const manifestPath = gateway.pathname === "/" ? `${releasePath}manifest.json` : gateway.pathname;
  if (manifestPath !== `${releasePath}manifest.json` && manifestPath !== previewManifest) {
    throw new Error("Pass the HTTPS gateway origin or an Expo Go manifest URL");
  }
  const manifestUrl = new URL(manifestPath, gateway.origin);
  const manifestResponse = await request(manifestUrl, {
    headers: { "expo-platform": "ios", accept: "application/expo+json, application/json" },
    redirect: "error",
    signal: AbortSignal.timeout(20_000),
  });
  const mediaType = manifestResponse.headers.get("content-type")?.split(";")[0].trim();
  if (!manifestResponse.ok) throw new Error(`Expo Go manifest: HTTP ${manifestResponse.status}`);
  if (mediaType !== "application/json" && mediaType !== "application/expo+json") {
    throw new Error(`Expo Go manifest: expected JSON, received ${mediaType ?? "no Content-Type"}`);
  }
  if (manifestResponse.headers.get("expo-protocol-version") !== "0") {
    throw new Error("Expo Go manifest: missing or unexpected expo-protocol-version header");
  }

  const manifest = await manifestResponse.json();
  const sdkVersion = manifest?.extra?.expoClient?.sdkVersion;
  if (
    typeof sdkVersion !== "string" ||
    manifest.runtimeVersion !== `exposdk:${sdkVersion}` ||
    manifest.launchAsset?.contentType !== "application/javascript" ||
    !Array.isArray(manifest.assets)
  ) {
    throw new Error("Expo Go manifest: invalid runtime or iOS asset list");
  }
  if (
    (manifest.extra.expoClient.extra?.labChatPreview === true) !==
    (manifestPath === previewManifest)
  ) {
    throw new Error("Expo Go manifest: unexpected lab chat preview setting");
  }

  for (const asset of [manifest.launchAsset, ...manifest.assets]) {
    if (typeof asset?.url !== "string" || typeof asset.hash !== "string") {
      throw new Error("Expo Go manifest: an asset is missing its URL or hash");
    }
    const url = new URL(asset.url);
    if (url.origin !== gateway.origin || !url.pathname.startsWith(releasePath)) {
      throw new Error("Expo Go assets must be served from the gateway's release directory");
    }
    const response = await request(url, { redirect: "error", signal: AbortSignal.timeout(20_000) });
    if (!response.ok) throw new Error(`${url.pathname}: HTTP ${response.status}`);
    const hash = createHash("sha256")
      .update(Buffer.from(await response.arrayBuffer()))
      .digest("base64url");
    if (hash !== asset.hash) throw new Error(`${url.pathname}: asset checksum mismatch`);
  }

  return {
    sdkVersion,
    files: manifest.assets.length + 1,
    url: `exps://${manifestUrl.host}${manifestUrl.pathname}`,
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const gatewayUrl = process.argv[2];
    if (!gatewayUrl)
      throw new Error("Usage: node scripts/verify-expo-go-ios.mjs <https://gateway>");
    const { sdkVersion, files, url } = await verifyExpoGoIos(gatewayUrl);
    console.log(`Verified ${files} files for Expo SDK ${sdkVersion}.`);
    console.log(url);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
