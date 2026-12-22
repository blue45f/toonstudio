/// <reference types="node" />
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

import { describe, expect, it } from "vitest";

import { attachPublicEntryHints } from "./vite-public-entry-hints";

const source = readFileSync(new URL("../public/bootstrap-theme.js", import.meta.url), "utf8");
const index = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const outputs = [
  "assets/UnifiedHomePage-97ae_ab0.js",
  "assets/CreatorHomeExperience-DplJtGLv.js", "assets/CreatorHomeExperience-Bp8yw42m.css",
  "assets/DiscoverHubPage-BV_CPH4z.js", "assets/DiscoverHubPage-BoYDO-fP.css",
  "assets/DiscoverHubPage-BoYDO-fP.css", "assets/DiscoverHubPage-old.js.map",
  "assets/OtherModule-AoYDO-fP.js", "assets/StudioPage-12345678.js",
  "assets/CreatorHomeExperience-../out.js", 'assets/CreatorHomeExperience-12345678.js" onload="x',
];
const html = attachPublicEntryHints(index, outputs);
const attributes = new Map([...html.matchAll(/(data-first-\w+)="([^"]*)"/gu)].map((match) => [match[1], match[2]] as const));

function hints(pathname: string, phone = true, saveData = false, hash = "") {
  const links: Array<Record<string, string>> = [];
  runInNewContext(source, {
    location: { pathname, hash },
    localStorage: { getItem() { throw new Error("차단"); } },
    window: {
      matchMedia: (query: string) => ({ matches: phone && query === "(width < 768px)" }),
      navigator: { connection: { saveData } },
    },
    document: {
      currentScript: { getAttribute: (key: string) => attributes.get(key) },
      documentElement: { style: {}, setAttribute() {} },
      createElement: () => ({ imageSrcset: "", setAttribute() {} }),
      head: { appendChild: (item: Record<string, string>) => links.push(item) },
    },
  });
  return links;
}

describe("공개 첫 화면의 빠른 읽기", () => {
  it("빌드한 경로별 파일만 중복 없이 기록하고 다른 문서와 개발 원본은 그대로 둔다", () => {
    expect(attributes.size).toBe(2);
    expect(attributes.get("data-first-home")?.split(" ")).toHaveLength(3);
    expect(attributes.get("data-first-discover")?.split(" ")).toHaveLength(2);
    expect(html).not.toContain("OtherModule-");
    expect(attributes.get("data-first-home")).not.toMatch(/\.\.|onload|StudioPage/u);
    expect(attachPublicEntryHints(html, outputs)).toBe(html);
    expect(attachPublicEntryHints(index, [])).toBe(index);
    expect(attachPublicEntryHints("<html></html>", outputs)).toBe("<html></html>");
  });

  it("휴대폰은 작은 첫 장 한 개만 받고 큰 화면에서는 실제 원화와 같은 크기 후보를 쓴다", () => {
    const small = hints("/");
    const portrait = small.filter((link) => link.as === "image");
    expect(portrait).toHaveLength(1);
    expect(portrait[0]?.imageSrcset).toContain("courier-cover-portrait-450.webp 450w");
    expect(index).toContain(`srcset="${portrait[0]?.imageSrcset}"`);
    expect(small.filter((item) => item.rel === "modulepreload")).toHaveLength(2);
    expect(small.some((item) => item.href?.includes("DiscoverHubPage"))).toBe(false);
    const large = hints("/", false).find((link) => link.as === "image");
    expect(large?.imageSrcset).toContain("courier-cover-1280.webp 1280w");
    expect(index).toContain(`srcset="${large?.imageSrcset}"`);
    expect(index).toContain(`sizes="${large?.imageSizes}"`);
  });

  it("탐색은 홈 원화를 받지 않고 데이터 절약·앵커 이동·작업실에서는 요청이 없다", () => {
    for (const path of ["/discover", "/discover/"]) {
      const links = hints(path);
      expect(links.map((item) => item.href)).toEqual(["/assets/DiscoverHubPage-BV_CPH4z.js", "/assets/DiscoverHubPage-BoYDO-fP.css"]);
      expect(links[1]?.as).toBe("style");
    }
    for (const path of ["/studio", "/studio/p/project/d/doc", "/home", "/auth/login", "/discover/other"]) {
      expect(hints(path)).toEqual([]);
    }
    expect(hints("/", true, false, "#introduction")).toEqual([]);
    expect(hints("/", false, true)).toEqual([]);
    expect(hints("/discover", true, true)).toEqual([]);
  });
});
