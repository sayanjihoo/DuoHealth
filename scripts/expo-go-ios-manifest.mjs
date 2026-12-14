import { createHash, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { basename, join } from "node:path";

const [exportDirectory, configFile, assetBaseUrl, mode] = process.argv.slice(2);
if (
  !exportDirectory ||
  !configFile ||
  !assetBaseUrl ||
  (mode && mode !== "--lab-chat-preview" && mode !== "--android")
) {
  throw new Error(
    "Usage: expo-go-ios-manifest.mjs <export> <Expo config JSON> <asset base URL> [--lab-chat-preview | --android]",
  );
}
const preview = mode === "--lab-chat-preview";
// The same self-hosted JavaScript update also opens in Expo Go on Android (export both platforms).
const platform = mode === "--android" ? "android" : "ios";

const baseUrl = new URL(`${assetBaseUrl.replace(/\/+$/, "")}/`);
if (baseUrl.protocol !== "https:") throw new Error("Expo Go assets require an HTTPS URL");

const metadata = JSON.parse(await readFile(join(exportDirectory, "metadata.json"), "utf8"));
const ios = metadata.fileMetadata?.[platform];
if (!ios?.bundle.endsWith(".js")) {
  throw new Error(
    `Run expo export --platform ${platform} --no-bytecode before generating the manifest`,
  );
}

const { name, slug, version, sdkVersion, orientation, userInterfaceStyle, scheme, extra } =
  JSON.parse(await readFile(configFile, "utf8"));
if (!sdkVersion) throw new Error("The public Expo config is missing sdkVersion");
const projectSlug = preview ? `${slug}-lab-chat` : slug;
const sourceRevision = extra?.sourceRevision;
const expoExtra = {
  ...(typeof sourceRevision === "string" && /^[a-f0-9]{40}$/.test(sourceRevision)
    ? { sourceRevision }
    : {}),
  ...(preview ? { labChatPreview: true } : {}),
};

const contentTypes = {
  js: "application/javascript",
  png: "image/png",
  ttf: "font/ttf",
  xml: "application/xml",
};

async function asset(path, extension) {
  const contentType = contentTypes[extension];
  if (!contentType) throw new Error(`Unknown content type for ${path}`);
  const contents = await readFile(join(exportDirectory, path));
  const hash = createHash("sha256").update(contents).digest("base64url");
  return {
    hash,
    key: basename(path, `.${extension}`),
    contentType,
    fileExtension: `.${extension}`,
    url: new URL(path, baseUrl).href,
  };
}

// Published updates omit the development-server metadata. The bundle is JavaScript because
// Expo Go on iOS does not accept self-hosted Hermes bytecode.
const manifest = {
  id: randomUUID(),
  createdAt: new Date().toISOString(),
  runtimeVersion: `exposdk:${sdkVersion}`,
  launchAsset: await asset(ios.bundle, "js"),
  assets: await Promise.all(ios.assets.map(({ path, ext }) => asset(path, ext))),
  metadata: {},
  extra: {
    expoClient: {
      name: preview ? "DuoHealth · чат анализов" : name,
      slug: projectSlug,
      version,
      sdkVersion,
      orientation,
      userInterfaceStyle,
      scheme,
      ...(Object.keys(expoExtra).length ? { extra: expoExtra } : {}),
    },
    scopeKey: `@duotech/${projectSlug}`,
  },
};

process.stdout.write(`${JSON.stringify(manifest)}\n`);
