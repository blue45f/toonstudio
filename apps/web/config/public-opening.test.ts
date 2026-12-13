// @vitest-environment jsdom
/// <reference types="node" />
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { runInNewContext } from "node:vm";

import { afterEach, describe, expect, it } from "vitest";

import { PRODUCT_IDENTITY } from "../src/shared/lib/product-identity";
import { takePublicOpening } from "../src/shared/lib/public-opening";

const directory = existsSync("apps/web/index.html") ? resolve("apps/web") : process.cwd();
const source = readFileSync(resolve(directory, "public/bootstrap-theme.js"), "utf8");
const index = readFileSync(resolve(directory, "index.html"), "utf8");

function open(path: string, lang = "ko", saveData = false) {
  history.replaceState({}, "", path);
  const html = new DOMParser().parseFromString(index, "text/html");
  const template = html.querySelector<HTMLTemplateElement>("#public-opening-template")!;
  const root = document.createElement("div");
  root.id = "root";
  document.documentElement.lang = "ko";
  document.body.replaceChildren(document.importNode(template, true), root);
  runInNewContext(source, {
    document, location,
    localStorage: { getItem: (key: string) => key === "toonstudio-lang" ? JSON.stringify({ state: { lang } }) : null },
    window: { navigator: { connection: { saveData } } },
  });
  return { root, early: document.getElementById("public-opening") };
}

afterEach(() => {
  document.body.replaceChildren();
  history.replaceState({}, "", "/");
});

describe("공개 화면이 열리기 전의 작업", () => {
  it("홈 문구와 첫 원화는 앱의 한국어·영어 설정을 따른다", () => {
    for (const lang of ["ko", "en"] as const) {
      const { early } = open("/", lang);
      expect(early?.querySelector("h1")?.textContent).toBe(PRODUCT_IDENTITY[lang].headline.join(" "));
      expect(early?.querySelector("form")).toBeNull();
      expect(early?.querySelector("picture img")?.getAttribute("src")).toBe("/brand/ink-tide/courier.jpg");
      expect(early?.querySelector("picture source")?.getAttribute("srcset")).toBe("/brand/ink-tide/courier-small.jpg");
      expect(early?.querySelector(".opening-action")?.getAttribute("href")).toBe("/create");
      expect(early?.querySelector("a[href='/discover']")).toBeTruthy();
      expect(early?.querySelector("a[href='/production']")?.textContent).toBe(lang === "ko" ? "연재 관리" : "Series");
    }
  });

  it("다른 경로·깊은 링크·데이터 절약 모드에는 화면을 끼워 넣지 않는다", () => {
    for (const path of ["/auth/login", "/studio", "/home", "/publish", "/?q=foo", "/#story", "/discover?q=art", "/discover/genre"]) {
      expect(open(path).early).toBeNull();
    }
    expect(open("/", "ko", true).early).toBeNull();
    expect(open("/discover", "ko", true).early).toBeNull();
    expect(open("/", "ja").early).toBeNull();
  });

  it("탭으로 찾은 시작 버튼을 교체해도 초점과 열린 작품이 바뀌지 않는다", () => {
    const { root, early } = open("/");
    early?.querySelector<HTMLElement>(".opening-action")?.focus();
    root.innerHTML = '<a class="home-reel__start" href="/create">바로 그리기</a>';
    const close = takePublicOpening("home");
    expect(document.activeElement).toBe(root.firstElementChild);
    expect(early?.isConnected).toBe(false);
    expect(location.pathname).toBe("/");
    close?.();
  });

  it("작품 찾기가 열리기 전부터 다섯 목적지를 고르고 같은 이름의 탭에서 이어 간다", () => {
    const destinations = ["/discover", "/explore", "/ranking", "/calendar", "/search"];
    for (const lang of ["ko", "en"]) {
      const { root, early } = open("/discover", lang);
      const nav = early!.querySelector("nav")!;
      const links = Array.from(nav.querySelectorAll("a"));
      expect(links.map((link) => link.getAttribute("href"))).toEqual(destinations);
      expect(links.map((link) => link.textContent)).toEqual(lang === "ko"
        ? ["추천", "장르·조건", "인기", "요일별", "검색"]
        : ["Discover", "Explore", "Popular", "By day", "Search"]);
      expect(links[0].getAttribute("aria-current")).toBe("page");
      root.innerHTML = '<a href="/calendar">다른 요일 링크</a><nav data-testid="catalog-hub-nav"><a href="/calendar">요일별</a></nav>';
      links[3].focus();
      const cleanup = takePublicOpening("discover");
      expect(document.activeElement).toBe(root.querySelector("nav a"));
      expect(location.pathname).toBe("/discover");
      cleanup?.();
    }
  });

  it("탐색에 홈 원화를 넣지 않고 조합이 끝난 글만 한 번 넘긴다", async () => {
    const { root, early } = open("/discover/");
    expect(early?.querySelector("picture")).toBeNull();
    expect(early?.querySelector("form")?.getAttribute("action")).toBe("/search");
    const input = early!.querySelector("input")!;
    input.focus();
    input.dispatchEvent(new Event("compositionstart", { bubbles: true }));
    input.value = "항구의 ㄱ";
    const accepted: string[] = [];
    root.innerHTML = '<form class="discover-hub-search-form"><input type="search"></form>';
    const cleanup = takePublicOpening("discover", (value) => accepted.push(value));
    expect(early?.isConnected).toBe(true);
    expect(accepted).toEqual([]);
    input.value = "항구의 갈매기";
    input.dispatchEvent(new Event("compositionend", { bubbles: true }));
    await new Promise<void>((resolve) => window.requestAnimationFrame(() => resolve()));
    expect(accepted).toEqual(["항구의 갈매기"]);
    expect(early?.isConnected).toBe(false);
    expect(document.activeElement).toBe(root.querySelector("input"));
    expect(location.search).toBe("");
    cleanup?.();
  });
});
