// @vitest-environment jsdom

/** 기울이기 도움말이 말하는 변이 캔버스에서 실제로 움직이는 변과 같은지 지킨다. */

import { cleanup, render, screen } from "@testing-library/react";
import { Transform } from "konva/lib/Util";
import { afterEach, describe, expect, it, vi } from "vitest";

import { showStudioIn } from "../__fixtures__/studio-english-screen.test-support";

import { toKonvaSkewAttrs, type SkewFields } from "./skew";
import { StudioSkewPanel } from "./StudioSkewPanel";

/** 캔버스가 쓰는 변환으로 양수로 기울였을 때 네 변의 가운데가 얼마나 움직이는지 잰다. */
function edgeMoves(skew: SkewFields) {
  const at = (fields: SkewFields, x: number, y: number) => {
    const { skewX, skewY } = toKonvaSkewAttrs(fields);
    const transform = new Transform();
    transform.translate(40, 30);
    transform.skew(skewX, skewY);
    return transform.point({ x, y });
  };
  const moved = (x: number, y: number) => {
    const before = at({}, x, y);
    const after = at(skew, x, y);
    return { right: Math.round(after.x - before.x), down: Math.round(after.y - before.y) };
  };
  return { top: moved(0, 0), bottom: moved(0, 100), left: moved(0, 0), right: moved(100, 0) };
}

function tips(lang: "ko" | "en"): string[] {
  showStudioIn(lang);
  render(<StudioSkewPanel value={{}} onPatch={vi.fn()} onReset={vi.fn()} />);
  const read = (name: string) => screen.getByText(name).title;
  const found = lang === "ko" ? [read("가로 기울임 (X)"), read("세로 기울임 (Y)")] : [read("Horizontal (X)"), read("Vertical (Y)")];
  cleanup();
  return found;
}

afterEach(() => {
  cleanup();
  showStudioIn("ko");
});

describe("기울이기 도움말", () => {
  it("가로로 기울이면 아랫변이 오른쪽으로 가고, 두 언어가 그 변을 말한다", () => {
    const { top, bottom } = edgeMoves({ skewX: 30 });
    expect(top).toEqual({ right: 0, down: 0 });
    expect(bottom.right).toBeGreaterThan(0);
    const [ko] = tips("ko");
    const [en] = tips("en");
    expect(ko).toMatch(/^아랫변을 좌우로 .*양수면 오른쪽/u);
    expect(ko).not.toContain("윗변");
    expect(en).toMatch(/bottom edge sideways.*goes right/u);
  });

  it("세로로 기울이면 오른쪽 변이 아래로 가고, 두 언어가 그 변을 말한다", () => {
    const { left, right } = edgeMoves({ skewY: 30 });
    expect(left).toEqual({ right: 0, down: 0 });
    expect(right.down).toBeGreaterThan(0);
    const [, ko] = tips("ko");
    const [, en] = tips("en");
    expect(ko).toMatch(/^오른쪽 변을 위아래로 .*양수면 아래쪽/u);
    expect(ko).not.toContain("왼변");
    expect(en).toMatch(/right edge up or down.*goes down/u);
  });
});
