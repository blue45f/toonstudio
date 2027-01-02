import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const source = readFileSync(
  new URL("./studio-story-i18n.ts", import.meta.url),
  "utf8",
);

function keysFor(locale: "ko" | "en"): string[] {
  const block = source.split(`registerI18nLocaleEntries("${locale}", {`)[1];
  if (!block) return [];
  return [...block.split("});")[0].matchAll(/"(studio\.[^"]+)":/gu)].map(
    (match) => match[1],
  );
}

describe("스토리·영상 편집 사전", () => {
  it("ko/en 키가 정확히 짝을 이룬다", () => {
    const ko = keysFor("ko").sort();
    const en = keysFor("en").sort();
    expect(ko.length).toBeGreaterThan(200);
    expect(en).toEqual(ko);
  });

  it("영어 값에 한국어가 남지 않는다", () => {
    const block = source.split('registerI18nLocaleEntries("en", {')[1];
    const values = [...block.split("});")[0].matchAll(/: "([^"]*)",/gu)].map(
      (match) => match[1],
    );
    expect(values.filter((value) => /[가-힣]/u.test(value))).toEqual([]);
  });
});
