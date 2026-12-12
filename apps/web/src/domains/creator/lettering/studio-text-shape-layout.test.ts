import { beforeEach, describe, expect, it, vi } from "vitest";
import { layoutTextInShape } from "./studio-text-shape-layout";

const measured = vi.hoisted(() => ({ lengths: [] as number[] }));
vi.mock("./studio-text-path", () => ({
  textPathAdvanceWidth: ({ text }: { text: string }) => {
    measured.lengths.push(text.length);
    return Array.from(text).length * 16;
  },
}));
beforeEach(() => { measured.lengths.length = 0; });

const narrowRectangle = [0, 0, 16, 0, 16, 16, 0, 16];
describe("도형 글자 조판의 입력·계산량 예산", () => {
  it("빈 문단만 있는 입력도 4,096행을 넘으면 전체 일반 조판으로 돌아간다", () => {
    expect(layoutTextInShape("\n".repeat(5000), narrowRectangle, 16)).toBeNull();
    expect(measured.lengths).toHaveLength(0);
  });

  it("허용된 마지막 빈 행까지는 누락 없이 보존한다", () => {
    const layout = layoutTextInShape("\n".repeat(4095), narrowRectangle, 16);
    expect(layout?.lines).toHaveLength(4096);
    expect(layout?.height).toBe(4096 * 16);
  });

  it("넘친 원문과 빈 문단을 도형 아래의 개별 행으로 보존한다", () => {
    const layout = layoutTextInShape("가나\n\n다라", narrowRectangle, 16);
    expect(layout?.lines.map(({ text, y, overflow }) => [text, y, overflow])).toEqual([
      ["가", 0, false],
      ["나", 16, true],
      ["", 32, true],
      ["다", 48, true],
      ["라", 64, true],
    ]);
  });

  it("한 줄에 내부 구간이 둘이면 둘 다 글자를 담는다", () => {
    const twoLobes = [0, 0, 100, 0, 100, 40, 60, 40, 60, 0, 40, 0, 40, 40, 0, 40];
    const layout = layoutTextInShape("가나다라", twoLobes, 16);
    const tops = layout?.lines.filter((line) => line.y === 0) ?? [];
    expect(tops.length).toBeGreaterThan(1);
    expect(tops.map((line) => line.text).join("")).toContain("가");
  });

  it("한 행의 복잡한 윤곽은 글자를 부분적으로 버리기 전에 일반 조판으로 돌아간다", () => {
    const denseOutline = [...narrowRectangle, ...Array.from({ length: 800 }, (_, index) => [index % 16, 4 + index / 100]).flat()];
    expect(layoutTextInShape("가나", denseOutline, 16)).toBeNull();
    expect(measured.lengths).toHaveLength(0);
  });

  it("좁은 폭의 긴 문단은 남은 전체 원문을 반복 측정하지 않는다", () => {
    expect(layoutTextInShape("가".repeat(20000), narrowRectangle, 16)).toBeNull();
    expect(Math.max(...measured.lengths)).toBeLessThanOrEqual(2);
    expect(measured.lengths.reduce((sum, length) => sum + length, 0)).toBeLessThan(20000);
  });

  it("일반 긴 문단은 행 폭 근처만 측정하면서 모든 글자를 보존한다", () => {
    const source = "가나다라마바사아자차".repeat(200);
    const layout = layoutTextInShape(source, [0, 0, 160, 0, 160, 160, 0, 160], 16);
    expect(layout?.lines.map((line) => line.text).join("")).toBe(source);
    expect(Math.max(...measured.lengths)).toBeLessThanOrEqual(16);
    expect(measured.lengths.reduce((sum, length) => sum + length, 0)).toBeLessThan(20000);
  });
});
