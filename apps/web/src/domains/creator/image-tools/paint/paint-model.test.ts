import { describe, expect, it } from "vitest";
import { applyTone, cells, edit, fitPhoto, LAYOUTS, PAGE, PATTERNS, step, timeline } from "./paint-model";
import { newLetter, readLetters, saveLetters, wrapText } from "./lettering";

describe("콜라주", () => {
  it("24개 배치가 서로 다르다", () => {
    expect(new Set(LAYOUTS.map((_, i) => JSON.stringify(cells(i)))).size).toBe(24);
  });
  it.each(LAYOUTS.map((_, i) => i))("배치 %i의 면적과 사진 이동 한계", i => {
    let area = 0;
    for (const cell of cells(i)) {
      for (const [n, p] of cell.points.entries()) {
        const q = cell.points[(n + 1) % cell.points.length];
        area += (p.x * q.y - q.x * p.y) / 2;
        expect(p.x).toBeGreaterThanOrEqual(0);
        expect(p.x).toBeLessThanOrEqual(PAGE.width);
        expect(p.y).toBeGreaterThanOrEqual(0);
        expect(p.y).toBeLessThanOrEqual(PAGE.height);
      }
      for (const offset of [-1, 1]) {
        const box = fitPhoto(cell, { naturalWidth: 300, naturalHeight: 150 }, { index: 0, x: offset, y: -offset, zoom: 1.2 });
        expect(box.x).toBeLessThanOrEqual(cell.left);
        expect(box.y).toBeLessThanOrEqual(cell.top);
        expect(box.x + box.width + 1e-7).toBeGreaterThanOrEqual(cell.left + cell.width);
        expect(box.y + box.height + 1e-7).toBeGreaterThanOrEqual(cell.top + cell.height);
      }
    }
    expect(area).toBeCloseTo(800000);
  });
  it("최근 50단계만 보관하고 되돌린 뒤 수정하면 재실행 경로를 지운다", () => {
    let state = timeline(0);
    for (let i = 1; i < 80; i++) state = edit(state, i);
    expect(state.past.length).toBe(50);
    const back = step(state, true);
    expect(back.present).toBe(78);
    expect(step(back, false).present).toBe(79);
    expect(step(edit(back, 120), false).present).toBe(120);
  });
});

describe("수동 스크린톤", () => {
  it.each(PATTERNS)("%s는 선택 밖과 알파·원본을 보존한다", pattern => {
    const src = new Uint8ClampedArray([80, 40, 20, 140, 25, 70, 140, 255, 55, 33, 10, 0]);
    const initial = src.slice();
    const mask = new Uint8ClampedArray([0, 0, 0, 128, 0, 0, 0, 127, 0, 0, 0, 255]);
    const tone = { pattern, density: 60, frequency: 48, angle: 45 };
    const first = applyTone(src, 3, mask, tone);
    expect(first.marked).toBe(true);
    expect([0, 255]).toContain(first.pixels[0]);
    expect(first.pixels.slice(3)).toEqual(src.slice(3));
    expect(src).toEqual(initial);
    expect(applyTone(src, 3, mask, tone)).toEqual(first);
    expect(applyTone(src, 3, mask, { ...tone, density: 0 }).pixels[0]).toBe(255);
  });
  it("잘못된 마스크 길이를 거부한다", () => {
    expect(() => applyTone(new Uint8ClampedArray(8), 2, new Uint8ClampedArray(4),
      { pattern: "round", density: 55, frequency: 30, angle: 15 })).toThrow();
  });
});
describe("문자 레이어", () => {
  const letter = newLetter(800, 1000, "manga");
  it("프리셋별 모양과 크기를 구분한다", () => {
    expect(letter).toMatchObject({ shape: "ellipse", size: 24, width: 320 });
    expect(newLetter(800, 1000, "webtoon")).toMatchObject({ shape: "rounded", size: 30, width: 440 });
    expect(newLetter(800, 1000, "sfx").kind).toBe("sfx");
  });
  it("앞뒤 공백, 빈 줄, 결합 이모지를 분할하지 않는다", () => {
    const emoji = "👨‍👩‍👦";
    expect(wrapText("  가\n\n" + emoji + " ", 2, s => s.replaceAll(emoji, "X").length)).toEqual(["  ", "가", "", emoji + " "]);
    expect(() => wrapText("가", 2, () => 3)).toThrow();
  });
  it("레이어 8개를 숨김·순서·색과 함께 저장하고 원본이 다르면 열지 않는다", () => {
    const letters = Array.from({ length: 8 }, (_, i) => ({ ...letter, text: " 대사 " + i, visible: !!(i % 2) }));
    const file = saveLetters(letters, 800, 1000, "a");
    expect(readLetters(file, 800, 1000, "a")).toEqual(letters);
    expect(() => readLetters(file, 800, 1000, "b")).toThrow();
    expect(() => readLetters(file, 810, 1000, "a")).toThrow();
    expect(() => readLetters(saveLetters([...letters, letter], 800, 1000, "a"), 800, 1000, "a")).toThrow();
  });
  it.each([{ ink: "url(bad)" }, { size: -12 }, { x: 801 }, { visible: 1 }, { text: "a".repeat(501) }])(
    "손상된 문자 속성을 거부한다 %#", patch => {
      const file = JSON.stringify({ format: "toonstudio-lettering", width: 800, height: 1000, fingerprint: "a", layers: [{ ...letter, ...patch }] });
      expect(() => readLetters(file, 800, 1000, "a")).toThrow();
    });
});
