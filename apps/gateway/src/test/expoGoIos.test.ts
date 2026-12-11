import Fastify from "fastify";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { serveExpoGoIos } from "../demo/expoGoIos";

it("serves separate Expo Go manifests and keeps manifest headers off the bundle", async () => {
  const directory = await mkdtemp(join(tmpdir(), "mydoc-expo-go-ios-"));
  const app = Fastify();
  try {
    const manifest = { runtimeVersion: "exposdk:58.0.0" };
    await writeFile(join(directory, "manifest.json"), JSON.stringify(manifest));
    const preview = { ...manifest, extra: { expoClient: { extra: { labChatPreview: true } } } };
    await writeFile(join(directory, "lab-chat-preview.json"), JSON.stringify(preview));
    await writeFile(join(directory, "bundle.js"), "console.log('iOS bundle');");
    await serveExpoGoIos(app, directory, "https://mydoc.example");

    const response = await app.inject({ url: "/expo-go-ios/manifest.json" });
    expect(response.statusCode).toBe(200);
    expect(response.headers["expo-protocol-version"]).toBe("0");
    expect(response.headers["expo-sfv-version"]).toBe("0");
    expect(response.headers["cache-control"]).toBe("no-cache");
    expect(response.json()).toEqual(manifest);

    const previewManifest = await app.inject({ url: "/expo-go-ios/lab-chat-preview.json" });
    expect(previewManifest.statusCode).toBe(200);
    expect(previewManifest.headers["expo-protocol-version"]).toBe("0");
    expect(previewManifest.json()).toEqual(preview);

    const landing = await app.inject({ url: "/expo-go-ios/lab-chat-preview" });
    expect(landing.statusCode).toBe(200);
    expect(landing.body).toContain('href="exps://mydoc.example/expo-go-ios/lab-chat-preview.json"');

    const bundle = await app.inject({ url: "/expo-go-ios/bundle.js" });
    expect(bundle.statusCode).toBe(200);
    expect(bundle.headers["expo-protocol-version"]).toBeUndefined();
    expect(bundle.body).toBe("console.log('iOS bundle');");
  } finally {
    await app.close();
    await rm(directory, { recursive: true, force: true });
  }
});
