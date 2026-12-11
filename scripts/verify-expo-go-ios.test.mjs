import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { verifyExpoGoIos } from "./verify-expo-go-ios.mjs";

const origin = "https://mydoc.example";
const bundle = "console.log('MyDoc');";
const font = Buffer.from([0, 1, 2, 3]);

function asset(name, content, contentType) {
  return {
    url: `${origin}/expo-go-ios/${name}`,
    hash: createHash("sha256").update(content).digest("base64url"),
    contentType,
  };
}

const manifest = {
  runtimeVersion: "exposdk:58.0.0",
  launchAsset: asset("bundle.js", bundle, "application/javascript"),
  assets: [asset("type.ttf", font, "font/ttf")],
  extra: { expoClient: { sdkVersion: "58.0.0" } },
};

function manifestResponse(data = manifest) {
  return Response.json(data, { headers: { "expo-protocol-version": "0" } });
}

test("returns the Expo Go link after fetching the manifest, bundle, and resources", async () => {
  const responses = [manifestResponse(), new Response(bundle), new Response(font)];
  const visited = [];
  const result = await verifyExpoGoIos(origin, async (url) => {
    visited.push(url.pathname);
    return responses.shift();
  });
  assert.deepEqual(visited, [
    "/expo-go-ios/manifest.json",
    "/expo-go-ios/bundle.js",
    "/expo-go-ios/type.ttf",
  ]);
  assert.deepEqual(result, {
    sdkVersion: "58.0.0",
    files: 2,
    url: "exps://mydoc.example/expo-go-ios/manifest.json",
  });
});

test("rejects a successful HTTP response containing the web app fallback", async () => {
  await assert.rejects(
    verifyExpoGoIos(
      origin,
      async () =>
        new Response("<!doctype html>", {
          headers: { "content-type": "text/html; charset=utf-8" },
        }),
    ),
    /expected JSON, received text\/html/,
  );
});

test("requires the lab chat preview flag only on the separate Expo Go link", async () => {
  const path = `${origin}/expo-go-ios/lab-chat-preview.json`;
  const preview = {
    ...manifest,
    extra: { expoClient: { ...manifest.extra.expoClient, extra: { labChatPreview: true } } },
  };
  const responses = [manifestResponse(preview), new Response(bundle), new Response(font)];
  assert.equal(
    (await verifyExpoGoIos(path, async () => responses.shift())).url,
    "exps://mydoc.example/expo-go-ios/lab-chat-preview.json",
  );
  await assert.rejects(
    verifyExpoGoIos(origin, async () => manifestResponse(preview)),
    /preview setting/,
  );
  await assert.rejects(
    verifyExpoGoIos(path, async () => manifestResponse()),
    /preview setting/,
  );
});

test("rejects a changed bundle even when the asset URL responds successfully", async () => {
  const responses = [manifestResponse(), new Response("wrong bundle")];
  await assert.rejects(
    verifyExpoGoIos(origin, async () => responses.shift()),
    /checksum mismatch/,
  );
});

test("does not request assets outside the release host", async () => {
  const invalid = {
    ...manifest,
    launchAsset: { ...manifest.launchAsset, url: "https://old.example/bundle.js" },
  };
  let requests = 0;
  await assert.rejects(
    verifyExpoGoIos(origin, async () => {
      requests += 1;
      return manifestResponse(invalid);
    }),
    /gateway's release directory/,
  );
  assert.equal(requests, 1);
});
