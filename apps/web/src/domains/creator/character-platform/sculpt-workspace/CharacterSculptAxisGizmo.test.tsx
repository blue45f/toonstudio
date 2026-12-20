// @vitest-environment jsdom
import { poserTestHost } from "../../vrm/studio-vrm-poser-host.test-fixture";
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CharacterShaperAxisGizmo } from "./CharacterSculptAxisGizmo";

import type { StudioVrmPoserHost } from "../../vrm/StudioVrmPoserHost";

const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
const BEHIND = [-1, 0, 0, 0, 0, 1, 0, 0, 0, 0, -1, 0, 0, 0, 0, 1];

function host(elements: number[], status = "ready"): StudioVrmPoserHost {
  return poserTestHost({ status, captureRef: { current: { camera: { matrixWorldInverse: { elements } } } } });
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["requestAnimationFrame", "cancelAnimationFrame"] });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("CharacterShaperAxisGizmo", () => {
  it("따라 그리는 축 끝점이 실제 카메라 회전을 반영한다", () => {
    const elements = [...IDENTITY];
    render(<CharacterShaperAxisGizmo h={host(elements)} />);
    act(() => { vi.advanceTimersToNextFrame(); });
    const xLine = document.querySelector('[data-axis="x"] line');
    expect(Number(xLine?.getAttribute("x2"))).toBeGreaterThan(32);
    // 같은 카메라 객체가 뒤쪽으로 돌면 다음 프레임에 X가 왼쪽으로 뒤집힌다.
    elements.splice(0, elements.length, ...BEHIND);
    act(() => { vi.advanceTimersToNextFrame(); });
    expect(Number(document.querySelector('[data-axis="x"] line')?.getAttribute("x2"))).toBeLessThan(32);
    expect(document.querySelector("svg")?.lastElementChild?.getAttribute("data-axis")).not.toBe("z");
  });

  it("축 깊이가 뒤집혀도 같은 SVG 노드에서 색, 라벨, 선과 순서를 갱신한다", () => {
    const elements = [...IDENTITY];
    const { container } = render(<CharacterShaperAxisGizmo h={host(elements)} />);
    const slots = [...container.querySelectorAll<SVGGElement>("[data-axis]")];
    const moves = new MutationObserver(() => undefined);
    moves.observe(container, { childList: true, subtree: true });
    act(() => { vi.advanceTimersToNextFrame(); });
    elements.splice(0, elements.length, ...BEHIND);
    act(() => { vi.advanceTimersToNextFrame(); });
    expect(slots.map(group => group.dataset.axis)).toEqual(["z", "x", "y"]);
    for (const group of slots) {
      expect(group.classList.contains(`character-axis-gizmo__axis--${group.dataset.axis}`)).toBe(true);
      expect(group.querySelector("text")?.textContent).toBe(group.dataset.axis?.toUpperCase());
    }
    expect(slots[0]?.getAttribute("opacity")).toBe("0.45");
    expect(moves.takeRecords()).toHaveLength(0);
    moves.disconnect();
  });

  it("한 프레임의 변화가 미세해도 마지막으로 그린 시점에서 멀어지면 방향을 갱신한다", () => {
    const elements = [...IDENTITY];
    render(<CharacterShaperAxisGizmo h={host(elements)} />);
    act(() => { vi.advanceTimersToNextFrame(); });
    for (let i = 1; i <= 8; i += 1) {
      elements[1] = 0.00008 * i;
      act(() => { vi.advanceTimersToNextFrame(); });
    }
    expect(Number(document.querySelector('[data-axis="x"] line')?.getAttribute("y2"))).toBeLessThan(32);
  });

  it("모델이 준비되기 전에는 그리지 않는다", () => {
    render(<CharacterShaperAxisGizmo h={host([...IDENTITY], "loading")} />);
    expect(document.querySelector("[data-character-axis-gizmo]")).toBeNull();
  });
});
