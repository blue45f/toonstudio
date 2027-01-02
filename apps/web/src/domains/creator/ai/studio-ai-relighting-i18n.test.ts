import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const SOURCES = [
  new URL("./studio-ai-relighting-i18n.ts", import.meta.url),
  new URL("../planning/story-beats/story-beats-i18n.ts", import.meta.url),
];

function blockFor(source: string, locale: "ko" | "en"): string {
  return source.split(`registerI18nLocaleEntries("${locale}", {`)[1]?.split("});")[0] ?? "";
}

describe("조명 보정·콘티 사전", () => {
  it("ko/en 키가 정확히 짝을 이룬다", () => {
    for (const url of SOURCES) {
      const source = readFileSync(url, "utf8");
      const ko = [...blockFor(source, "ko").matchAll(/"([a-zA-Z0-9_.-]+)":/gu)]
        .map((match) => match[1])
        .sort();
      const en = [...blockFor(source, "en").matchAll(/"([a-zA-Z0-9_.-]+)":/gu)]
        .map((match) => match[1])
        .sort();
      expect(ko.length).toBeGreaterThan(10);
      expect(en).toEqual(ko);
    }
  });

  it("영어 값에 한국어가 남지 않는다", () => {
    for (const url of SOURCES) {
      const source = readFileSync(url, "utf8");
      const values = [...blockFor(source, "en").matchAll(/: "([^"]*)",/gu)].map(
        (match) => match[1],
      );
      expect(values.filter((value) => /[가-힣]/u.test(value))).toEqual([]);
    }
  });
});
