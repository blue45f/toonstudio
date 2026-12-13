import { readFileSync } from "node:fs";

import { expect, test } from "vitest";

import { PRODUCT_IDENTITY } from "../apps/web/src/shared/lib/product-identity.ts";

import { brandIconChecks } from "./verify-brand-icons.mjs";

for (const [name, check] of brandIconChecks) {
  test(name, check);
}

test("현행 앱과 Jewel의 소개·바로가기를 공유하고 Spectrum 설치 정보는 따로 보존한다", () => {
  const publicRoot = new URL("../apps/web/public/", import.meta.url);
  const readManifest = (path) => JSON.parse(readFileSync(new URL(path, publicRoot), "utf8"));
  const active = readManifest("manifest.webmanifest");
  const jewel = readManifest("brand/jewel-atelier-v1/manifest.webmanifest");
  const spectrum = readManifest("brand/spectrum-ribbon-v2/manifest.webmanifest");

  expect(jewel).toEqual(active);
  expect(active.description).toContain(PRODUCT_IDENTITY.ko.headline.join(" "));
  expect(spectrum.description).not.toBe(active.description);
  expect(spectrum.shortcuts.map(({ url }) => url)).toEqual([
    "/studio/new",
    "/studio",
    "/studio/bg3d",
    "/studio/publish",
  ]);
  for (const shortcut of spectrum.shortcuts) {
    expect(shortcut.icons.map(({ src }) => src)).toEqual(["/brand/spectrum-ribbon-v2/icon-192.png"]);
  }
});
