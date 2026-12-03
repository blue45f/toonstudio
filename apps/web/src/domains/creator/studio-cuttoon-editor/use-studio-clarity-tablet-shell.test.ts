// @vitest-environment jsdom
import { renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { resolveStudioClarityTabletShell, useStudioClarityTabletShell } from "./use-studio-clarity-tablet-shell";

/**
 * 미디어 질의 문자열을 직접 읽어 주어진 폭·높이·포인터로 평가한다. `and`로 이은 조각만 받고,
 * 모르는 조각이 나오면 시험을 깨뜨린다. 그래서 훅의 질의 문자열(768·1023·1366·600)이 바뀌면
 * 아래 경계 행이 바로 실패한다.
 */
function evaluateMediaQuery(query: string, width: number, height: number, coarse: boolean): boolean {
  return query.split(/\s+and\s+/).every((part) => {
    const feature = /^\((min|max)-(width|height):\s*(\d+)px\)$/.exec(part.trim());
    if (feature) {
      const [, bound, axis, raw] = feature;
      const actual = axis === "width" ? width : height;
      return bound === "min" ? actual >= Number(raw) : actual <= Number(raw);
    }
    const pointer = /^\(pointer:\s*(coarse|fine|none)\)$/.exec(part.trim());
    if (pointer) return pointer[1] === "coarse" ? coarse : pointer[1] === "fine" ? !coarse : false;
    throw new Error(`시험이 해석하지 못하는 미디어 질의 조각: ${part}`);
  });
}

function viewport(width: number, height: number, coarse: boolean) {
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    writable: true,
    value: vi.fn((query: string) => ({
      matches: evaluateMediaQuery(query, width, height, coarse),
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  });
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("useStudioClarityTabletShell — 태블릿 셸 판정", () => {
  it.each([
    ["아이패드 세로 820×1180 (터치)", 820, 1180, true, true],
    ["아이패드 미니 세로 768×1024 (터치)", 768, 1024, true, true],
    ["아이패드 가로 1180×820 (터치)", 1180, 820, true, true],
    ["아이패드 가로 1024×768 (터치)", 1024, 768, true, true],
    ["아이패드 프로 가로 1366×1024 (터치)", 1366, 1024, true, true],
    ["좁은 데스크톱 창 900×800 (마우스)", 900, 800, false, true],
    ["노트북 1280×720 (마우스)", 1280, 720, false, false],
    ["데스크톱 1024×768 (마우스)", 1024, 768, false, false],
    ["데스크톱 1440×900 (터치 모니터)", 1440, 900, true, false],
    ["폰 세로 375×812 (터치)", 375, 812, true, false],
    ["폰 가로 844×390 (터치)", 844, 390, true, false],
    ["큰 폰 가로 932×430 (터치)", 932, 430, true, false],
    // 판정 경계: 질의 문자열의 숫자가 바뀌면 이 줄들이 깨진다.
    ["경계 폭 767 (터치)", 767, 1024, true, false],
    ["경계 폭 768 (터치)", 768, 1024, true, true],
    ["경계 폭 1023 (마우스)", 1023, 800, false, true],
    ["경계 폭 1024 (마우스)", 1024, 800, false, false],
    ["경계 폭 1366 (터치)", 1366, 1024, true, true],
    ["경계 폭 1367 (터치)", 1367, 1024, true, false],
    ["경계 높이 599 (터치)", 900, 599, true, false],
    ["경계 높이 600 (터치)", 900, 600, true, true],
  ] as const)("%s", (_label, width, height, coarse, expected) => {
    viewport(width, height, coarse);
    expect(renderHook(() => useStudioClarityTabletShell()).result.current).toBe(expected);
  });

  it("터치 노트북처럼 잘못 잡히는 기기는 설정으로 덮어쓰지만, 폰·가로 폰은 덮어써도 태블릿이 되지 않는다", () => {
    viewport(1280, 800, true);
    expect(renderHook(() => useStudioClarityTabletShell("desktop")).result.current).toBe(false);
    viewport(1280, 800, false);
    expect(renderHook(() => useStudioClarityTabletShell("tablet")).result.current).toBe(true);
    viewport(375, 812, true);
    expect(renderHook(() => useStudioClarityTabletShell("tablet")).result.current).toBe(false);
    expect(resolveStudioClarityTabletShell({ inRange: false, narrow: true, coarse: true }, "tablet")).toBe(false);
  });
});
