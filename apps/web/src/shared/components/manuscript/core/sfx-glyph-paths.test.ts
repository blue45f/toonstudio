import { describe, expect, it } from "vitest";

import { HALFTONE_MAX_DOTS, halftoneField } from "./halftone-field";
import type { SfxId } from "./print-types";
import { SFX_LETTER_STROKES, SFX_MEANINGS, SFX_WORDS } from "./sfx-glyph-paths";
import { sfxLettering } from "./sfx-lettering";

const IDS = Object.keys(SFX_WORDS) as SfxId[];
const subpaths = (d: string) => (d.match(/M/gu) ?? []).length;

describe("효과음 획 path", () => {
  it("여덟 효과음의 낱자는 모두 획 표에 있고, 점은 0~100 칸 안이다", () => {
    expect(IDS).toHaveLength(8);
    for (const id of IDS) {
      for (const letter of SFX_WORDS[id]) {
        const strokes = SFX_LETTER_STROKES[letter];
        expect(strokes, `${id}:${letter}`).toBeDefined();
        for (const point of strokes!.flat()) {
          expect(point[0]).toBeGreaterThanOrEqual(-2);
          expect(point[0]).toBeLessThanOrEqual(102);
          expect(point[1]).toBeGreaterThanOrEqual(-2);
          expect(point[1]).toBeLessThanOrEqual(102);
        }
      }
    }
  });

  it("같은 입력이면 같은 path, 획 하나 = 닫힌 조각 하나, NaN 없음", () => {
    for (const id of IDS) {
      const first = sfxLettering(id);
      expect(sfxLettering(id)).toEqual(first);
      expect(first.d).not.toMatch(/NaN|Infinity/u);
      const strokes = [...SFX_WORDS[id]].reduce((sum, letter) => sum + SFX_LETTER_STROKES[letter]!.length, 0);
      expect(subpaths(first.d), id).toBe(strokes);
      expect(first.viewBox[2]).toBeGreaterThan(0);
      expect(first.viewBox[3]).toBeGreaterThan(0);
    }
    expect(sfxLettering("tak", -4).d).not.toBe(sfxLettering("tak", 4).d);
  });

  it("영어 뜻 낱말은 한 낱말 영어(한글 0), 404 만 뜻 낱말이 없다", () => {
    for (const id of IDS) {
      const meaning = SFX_MEANINGS[id];
      if (id === "404") { expect(meaning).toBeNull(); continue; }
      expect(meaning!.en).toMatch(/^[a-z]+$/u);
      expect(meaning!.ko).toMatch(/[가-힣]/u);
    }
    expect(Object.values(SFX_MEANINGS).filter(Boolean).map((meaning) => meaning!.en).sort())
      .toEqual(["alert", "broken", "done", "draw", "empty", "saved", "unknown"]);
  });
});

describe("halftoneField path", () => {
  it("점은 400개 이하, 결정론적, 면 밖으로 중심이 나가지 않는다", () => {
    const rect = { x: 10, y: 20, w: 300, h: 220 };
    const d = halftoneField({ rect, cell: 3, angle: 15, coverage: 50 });
    expect(subpaths(d)).toBeLessThanOrEqual(HALFTONE_MAX_DOTS);
    expect(subpaths(d)).toBeGreaterThan(50);
    expect(halftoneField({ rect, cell: 3, angle: 15, coverage: 50 })).toBe(d);
    for (const match of d.matchAll(/M([\d.-]+) ([\d.-]+)a([\d.]+)/gu)) {
      const cx = Number(match[1]) + Number(match[3]);
      const cy = Number(match[2]);
      expect(cx).toBeGreaterThanOrEqual(rect.x - 0.1);
      expect(cx).toBeLessThanOrEqual(rect.x + rect.w + 0.1);
      expect(cy).toBeGreaterThanOrEqual(rect.y - 0.1);
      expect(cy).toBeLessThanOrEqual(rect.y + rect.h + 0.1);
    }
  });

  it("덮음률이 클수록 점이 크고, 0 이면 비어 있으며, 함수로 번짐을 줄 수 있다", () => {
    const rect = { x: 0, y: 0, w: 60, h: 60 };
    const radius = (coverage: number) => Number(/a([\d.]+)/u.exec(halftoneField({ rect, cell: 6, angle: 0, coverage }))?.[1] ?? 0);
    expect(radius(70)).toBeGreaterThan(radius(30));
    expect(halftoneField({ rect, cell: 6, angle: 0, coverage: 0 })).toBe("");
    const ramp = halftoneField({ rect, cell: 6, angle: 0, coverage: (u) => u * 90 });
    expect(subpaths(ramp)).toBeGreaterThan(0);
    expect(subpaths(ramp)).toBeLessThan(subpaths(halftoneField({ rect, cell: 6, angle: 0, coverage: 90 })));
  });
});
