// @vitest-environment jsdom

import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { registerPretendardFamily } from "./pretendard-family";

interface Face { readonly family: string; readonly source: string; readonly descriptors: Record<string, string> }

describe("원고가 쓰는 이름으로 Pretendard 등록하기", () => {
  const added = new Set<Face>();
  beforeEach(() => {
    added.clear();
    vi.stubGlobal("FontFace", class { constructor(readonly family: string, readonly source: string, readonly descriptors: Record<string, string>) {} });
    Object.defineProperty(document, "fonts", { configurable: true, value: added });
  });
  afterEach(() => {
    document.head.replaceChildren();
    vi.unstubAllGlobals();
    Reflect.deleteProperty(document, "fonts");
  });

  function css(text: string) {
    const style = document.createElement("style");
    style.textContent = text;
    document.head.append(style);
  }

  it("내려받는 조각마다 같은 파일과 글자 범위를 옮겨 적고, 다른 글꼴은 건드리지 않는다", () => {
    css(`
      @font-face { font-family: 'Pretendard Variable'; font-weight: 45 920; src: url(/fonts/a.woff2); unicode-range: U+AC00-AC7F; }
      @font-face { font-family: 'Pretendard Variable'; font-weight: 45 920; src: url(/fonts/b.woff2); unicode-range: U+20-7E; }
      @font-face { font-family: 'Space Grotesk'; src: url(/fonts/c.woff2); }`);
    expect(registerPretendardFamily()).toBe(true);
    expect([...added].map(({ family, source, descriptors }) => [family, source.includes("a.woff2") ? "a" : "b", descriptors.weight, descriptors.unicodeRange])).toEqual([
      ["Pretendard", "a", "45 920", "U+AC00-AC7F"], ["Pretendard", "b", "45 920", "U+20-7E"],
    ]);
    expect(registerPretendardFamily()).toBe(false);
    expect(added.size).toBe(2);
  });

  it("목록을 읽지 못하면 통짜 파일 하나로 등록한다", () => {
    registerPretendardFamily();
    expect([...added].map(({ source }) => source)).toEqual(["url(/fonts/pretendard/v1.3.9/PretendardVariable.woff2)"]);
  });

  it("글꼴을 다룰 수 없는 곳에서는 조용히 지나간다", () => {
    Reflect.deleteProperty(document, "fonts");
    expect(registerPretendardFamily()).toBe(false);
  });

  it("첫 화면이 내려받는 목록은 아직 다른 이름으로 등록돼 있다", () => {
    // 이 이름이 "Pretendard"로 바뀌면 이 파일은 필요 없다.
    const link = /href="(\/fonts\/pretendard\/[^"]+\.css)"/u.exec(readFileSync("apps/web/index.html", "utf8"))?.[1];
    expect(link).toBeDefined();
  });
});
