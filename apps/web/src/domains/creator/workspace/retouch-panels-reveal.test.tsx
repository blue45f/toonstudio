// @vitest-environment jsdom

/** 단축키나 도구 막대로 픽셀 붓을 들면, 긴 속성 패널에서 그 붓의 설정 칸이 보여야 한다. */
import { cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { StudioLiquifyPanel } from "../filter/StudioLiquifyPanel";
import { StudioDodgeBurnPanel } from "./StudioDodgeBurnPanel";
import { StudioSmudgePanel } from "./StudioSmudgePanel";
import { StudioWetMixPanel } from "./StudioWetMixPanel";

import type { ReactElement } from "react";

const none = () => undefined;
const PANELS: readonly (readonly [string, (active: boolean) => ReactElement])[] = [
  ["문지르기", (active) => <StudioSmudgePanel active={active} radius={20} strength={40} onToggleActive={none} onRadiusChange={none} onStrengthChange={none} />],
  ["닷지/번", (active) => (
    <StudioDodgeBurnPanel active={active} mode="dodge" range="midtones" sponge="saturate" radiusPx={20} hardness={0.5} exposure={30}
      onToggleActive={none} onModeChange={none} onRangeChange={none} onSpongeChange={none} onRadiusChange={none} onHardnessChange={none} onExposureChange={none} />
  )],
  ["혼색", (active) => (
    <StudioWetMixPanel active={active} radius={20} strength={40} wetness={40} pickup={40} hardness={0.5} paintColor="#ffd300"
      onToggleActive={none} onRadiusChange={none} onStrengthChange={none} onWetnessChange={none} onPickupChange={none} onHardnessChange={none} />
  )],
  ["리퀴파이", (active) => (
    <StudioLiquifyPanel active={active} radius={20} strength={40} onToggleActive={none} onRadiusChange={none} onStrengthChange={none} />
  )],
];

beforeEach(() => {
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => { callback(0); return 1; });
  // 설정 칸은 스크롤 칸의 6,600px 아래에 있다.
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function box(this: HTMLElement) {
    const scroller = this.closest<HTMLElement>("[data-scroller]");
    const top = this === scroller ? 100 : 6_700 - (scroller?.scrollTop ?? 0);
    return { top, bottom: this === scroller ? 800 : top + 400, left: 0, right: 300, width: 300, height: 400, x: 0, y: top, toJSON: none } as DOMRect;
  });
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe.each(PANELS)("%s 설정 칸", (_name, panel) => {
  const inScroller = (active: boolean) => <div data-scroller style={{ overflowY: "auto" }}>{panel(active)}</div>;

  it("붓을 들면 보이고, 들지 않았으면 패널을 움직이지 않는다", () => {
    const { container, rerender } = render(inScroller(false));
    const scroller = container.querySelector<HTMLElement>("[data-scroller]")!;
    expect(scroller.scrollTop).toBe(0);
    rerender(inScroller(true));
    expect(scroller.scrollTop).toBe(6_600);
    // 붓을 든 채 작가가 다른 설정을 보러 가면 그대로 둔다.
    scroller.scrollTop = 200;
    rerender(inScroller(true));
    expect(scroller.scrollTop).toBe(200);
  });

  it("붓을 든 채 패널을 새로 열어도 보인다", () => {
    const { container } = render(inScroller(true));
    expect(container.querySelector<HTMLElement>("[data-scroller]")!.scrollTop).toBe(6_600);
  });
});
