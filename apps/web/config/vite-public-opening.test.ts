// @vitest-environment jsdom
/// <reference types="node" />
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { runInNewContext } from "node:vm";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import index from "../index.html?raw";
import boot from "../public/bootstrap-entry.js?raw";
import theme from "../public/bootstrap-theme.js?raw";
import { stripModulePreloadLinks } from "../src/app/service-worker/studio-service-worker-navigation";

import { attachPublicEntryHints } from "./vite-public-entry-hints";
import { openingPalette, openingPick, preparePublicOpening, stageAppResources } from "./vite-public-opening";

const palette = readFileSync(join(import.meta.dirname, "../src/app/styles/design-themes.css"), "utf8");
const entry = '<script type="module" crossorigin src="/assets/index-aBCde_01.js"></script>';
const assets = [
  entry,
  '<link rel="modulepreload" crossorigin href="/assets/react-runtime-aBCde_01.js">',
  '<link rel="stylesheet" crossorigin href="/assets/index-abcd0123.css">',
].join("\n");
const built = attachPublicEntryHints(index.replace('<script type="module" src="/src/app/main.tsx"></script>', "")
  .replace("</head>", assets + "</head>"), [
  "assets/UnifiedHomePage-12345678.js",
  "assets/DiscoverHubPage-12345678.js",
]);

const first = {
  id: "a", slug: "a", title: "첫 작품", author: "가", type: "webtoon", genres: [], tags: [],
  synopsis: "", cover: ["#222", "#eee"], status: "ongoing", ageRating: "all", availability: [],
  releaseYear: 2026, stats: {
    views: 0, likes: 0, bookmarks: 0, ratingAvg: 0, ratingCount: 0,
    ratingDist: [0, 0, 0, 0, 0], rankDelta: 0, trendingScore: 0, completionRate: 0, bingeIndex: 0,
  },
} satisfies NonNullable<Parameters<typeof openingPick>[0]["spotlight"]>;
const snapshot = {
  spotlight: first,
  featured: [{ ...first, id: "b", slug: "b", title: "책 <img> & $&", author: "나", coverImage: "/api/cover?u=example" }],
  topRated: [], todayReleases: [], newest: [], waitFree: [], genres: [], todayDay: "월",
  stats: { titles: 2, genres: 0, platforms: 1 }, generatedAt: "2026-12-13T00:00:00Z",
};
const staged = stageAppResources(built, openingPalette(palette), openingPick(snapshot));
it("최적화가 주석을 없앤 배포용 HTML에도 앱과 같은 첫 화면 스타일을 넣는다", () => {
  const optimized = built.replace(/\/\*[\s\S]*?\*\//gu, "");
  const prepared = preparePublicOpening(optimized, join(import.meta.dirname, ".."));
  const document = new DOMParser().parseFromString(prepared, "text/html");
  const template = document.querySelector<HTMLTemplateElement>("#public-opening-template");
  expect(template?.content.querySelector("style")?.textContent).toContain("--home-cover-ink:");
  expect(template?.content.querySelector("style")?.textContent).toContain("min-block-size: clamp(34rem, 74svh, 46rem)");
  expect(document.getElementById("app-resources")).not.toBeNull();
});

const style = () => document.head.querySelector('link[rel="stylesheet"][href*="/assets/index-"]');
const modules = () => document.head.querySelectorAll('script[type="module"]');
const hints = () => document.head.querySelectorAll("link[data-first-page]");

function start(path: string, saveData = false, mode = "cold") {
  history.replaceState({}, "", path);
  const doc = new DOMParser().parseFromString(mode === "warm" ? stripModulePreloadLinks(staged) : staged, "text/html");
  const resources = doc.getElementById("app-resources");
  const template = doc.getElementById("public-opening-template");
  const current = doc.querySelector<HTMLScriptElement>('script[src="/bootstrap-theme.js"]');
  if (!resources || !template || !current) throw new Error("빌드 결과에 첫 화면이나 앱 진입점이 없습니다.");
  const root = document.createElement("div");
  root.id = "root";
  document.head.replaceChildren(document.importNode(resources, true));
  document.body.replaceChildren(document.importNode(template, true), root);
  vi.spyOn(document, "currentScript", "get").mockReturnValue(current);
  const environment = { connection: { saveData } };
  const context = { document, location, localStorage, window: { navigator: environment }, navigator: environment, Event, setTimeout, clearTimeout };
  runInNewContext(theme, context);
  const art = document.querySelector("#public-opening img[fetchpriority=high]");
  if (art) Object.defineProperty(art, "complete", { value: false });
  if (mode !== "blocked") runInNewContext(boot, { ...context, window });
  return art;
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(document, "hidden", "get").mockReturnValue(false);
  vi.spyOn(window, "requestAnimationFrame").mockImplementation((fn) => window.setTimeout(() => fn(0), 16));
});

afterEach(() => {
  window.dispatchEvent(new Event("pagehide"));
  vi.runAllTimers();
  vi.restoreAllMocks();
  vi.useRealTimers();
  document.head.replaceChildren();
  document.body.replaceChildren();
  history.replaceState({}, "", "/");
});

describe("공개 화면의 첫 그림과 앱 시작 순서", () => {
  it("기존 진입점과 테마를 보존하고, Vite 출력이 다르거나 다른 문서이면 그대로 둔다", () => {
    expect(openingPalette(palette).match(/--color-canvas:/gu)).toHaveLength(9);
    expect(staged.split(entry)).toHaveLength(2);
    expect(staged).toContain('<script defer src="/bootstrap-entry.js"></script>');
    expect(stageAppResources(staged, "", "")).toBe(staged);
    for (const html of [index, built.replace(entry, ""), built.replace('id="public-opening-template"', ""), built.replace("/assets/index-", "https://example.org/")]) {
      expect(stageAppResources(html, "", "")).toBe(html);
    }
  });

  it("앱이 선택하는 추천작을 표시하고 제목을 HTML로 해석하거나 외부 표지를 요청하지 않는다", () => {
    const art = start("/discover");
    expect(art?.getAttribute("src")).toBe("/brand/illustrated-20260928/luna-640.webp");
    const link = art?.closest("a");
    expect(link?.getAttribute("href")).toBe("/title/b");
    expect(link?.querySelector("strong")?.textContent).toBe("책 <img> & $&");
    expect(link?.querySelectorAll("img")).toHaveLength(1);
    expect(document.querySelector(".opening-home")).toBeNull();
    expect(openingPick({ ...snapshot, spotlight: null, featured: [] })).toBe("");
    expect(openingPick({ ...snapshot, featured: [], spotlight: { ...snapshot.spotlight, slug: "../a" } })).toBe("");
    expect(hints()).toHaveLength(0);
    expect(style()).toBeNull();
    art?.dispatchEvent(new Event("load"));
    vi.advanceTimersByTime(31);
    expect(style()).toBeNull();
    vi.advanceTimersByTime(1);
    expect(hints()).toHaveLength(1);
    expect(hints()[0].getAttribute("data-first-page")).toBe("discover");
    expect(modules()).toHaveLength(0);
    style()?.dispatchEvent(new Event("load"));
    vi.advanceTimersByTime(1000);
    expect(modules()).toHaveLength(1);
    expect(modules()[0].getAttribute("src")).toBe("/assets/index-aBCde_01.js");
  });

  it("새 스크립트 전송 실패 시 원래 진입점으로 복구한다", () => {
    start("/", false, "blocked");
    document.dispatchEvent(new Event("DOMContentLoaded"));
    expect(modules()).toHaveLength(1);
    expect(style()).not.toBeNull();
  });

  it.each(["/studio", "/", "/discover"])("%s 서비스 워커가 제거한 미리 읽기를 되살리지 않는다", (path) => {
    start(path, false, "warm");
    expect(hints()).toHaveLength(0);
    expect(document.head.querySelector('link[rel="modulepreload"]')).toBeNull();
    style()?.dispatchEvent(new Event("load"));
    expect(modules()).toHaveLength(1);
  });

  it("스타일 응답이 멈춰도 앱을 시작하고 늦게 도착한 응답은 무시한다", () => {
    start("/");
    window.dispatchEvent(new Event("pointerdown"));
    vi.advanceTimersByTime(1500);
    expect(modules()).toHaveLength(1);
    style()?.dispatchEvent(new Event("load"));
    expect(modules()).toHaveLength(1);
  });

  it.each(["keydown", "pointerdown", "error", "timeout"])("%s 시 지체 없이 한 번만 시작한다", (reason) => {
    const art = start("/");
    expect(art?.classList.contains("opening-art")).toBe(true);
    expect(document.querySelector(".opening-pick")).toBeNull();
    expect(style()).toBeNull();
    if (reason === "timeout") vi.advanceTimersByTime(750);
    else if (reason === "error") art?.dispatchEvent(new Event("error"));
    else window.dispatchEvent(new Event(reason));
    expect(style()).not.toBeNull();
    style()?.dispatchEvent(new Event("error"));
    art?.dispatchEvent(new Event("load"));
    vi.runAllTimers();
    expect(hints()).toHaveLength(1);
    expect(modules()).toHaveLength(1);
  });

  it.each(["/studio", "/auth/login", "/#story", "/discover?q=ink", "/discover/genre", "/"])(
    "%s 깊은 링크와 데이터 절약 모드는 그림을 기다리지 않는다", (path) => {
      expect(start(path, path === "/")).toBeNull();
      expect(style()).not.toBeNull();
      style()?.dispatchEvent(new Event("load"));
      expect(modules()).toHaveLength(1);
    },
  );
});
