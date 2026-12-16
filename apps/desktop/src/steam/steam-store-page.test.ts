import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

/**
 * Steam 스토어 초안 수치 가드.
 *
 * 배경 소재 수치는 theme-packs.json totals 실측(2026-12-16 확인:
 * 테마 팩 49개·배치 가능 1,929개·프리셋 0개)만 쓴다. 과거 스냅샷
 * 수치가 한/영 스토어 문구에 현재 수치처럼 되돌아오지 않게 막는다.
 * (사업계획·기술문서 내려받기 가드와 같은 금지 토큰 방식)
 */

const storePage = JSON.parse(
  readFileSync(new URL("../../steam/steam-store-page.json", import.meta.url), "utf8"),
) as {
  about: { en: string[]; ko: string[] };
  shortDescription: { en: string; ko: string };
  tagline: { en: string; ko: string };
  note: string;
};

describe("steam-store-page.json", () => {
  it("한/영 소개에 실측 수치(49팩·배치 가능 1,929개)를 쓴다", () => {
    expect(storePage.about.en.join("\n")).toContain("49 theme packs");
    expect(storePage.about.en.join("\n")).toContain("1,929 placeable background assets");
    expect(storePage.about.ko.join("\n")).toContain("49개 테마 팩");
    expect(storePage.about.ko.join("\n")).toContain("배경 소재 1,929개");
    // 프리셋은 현재 0개라 있다고 안내하지 않는다.
    expect(storePage.about.en.join("\n")).toContain("no background-creation presets yet");
    expect(storePage.about.ko.join("\n")).toContain("배경 생성 프리셋은 아직 없습니다");
  });

  it("옛 스냅샷 수치가 스토어 문구에 남아 있지 않다", () => {
    const copy = JSON.stringify(storePage);
    expect(copy).not.toMatch(/42 theme packs|42개 테마 팩|14,928|226 background-creation presets|226개 배경 생성 프리셋/);
  });

  it("수치 근거(theme-packs.json totals 실측)를 초안 메모에 남긴다", () => {
    expect(storePage.note).toContain("theme-packs.json totals");
    expect(storePage.note).toContain("프리셋 0개");
  });
});
