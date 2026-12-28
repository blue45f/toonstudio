// @vitest-environment jsdom
import { cleanup, render } from "@testing-library/react";
import { useRef } from "react";
import { afterEach, describe, expect, it } from "vitest";

import { Bg3dLayoutFlag, StudioBg3dLayoutFlagsProvider } from "./StudioBg3dLayoutFlags";
import { resolveBg3dEnginePanelState, useBg3dLayoutFlag, useBg3dLayoutFlagsRegistry } from "./studio-bg3d-layout-flags";

afterEach(cleanup);

function FlagProbe({ active, name }: { readonly active: boolean; readonly name: "floorPlacement" | "overheadPlan" }) {
  useBg3dLayoutFlag(name, active);
  return null;
}

describe("StudioBg3dLayoutFlags", () => {
  it("엔진 런타임 상태에서 probing·unavailable·initializing을 정확히 분류한다", () => {
    expect(resolveBg3dEnginePanelState(true, {})).toBeUndefined();
    expect(
      resolveBg3dEnginePanelState(true, {
        engineRuntime: { phase: "probing", plan: { status: "available", backend: "webgl2" }, glFactory: null, canvasStage: "waiting-for-canvas" },
      }),
    ).toBe("probing");
    expect(
      resolveBg3dEnginePanelState(true, {
        engineRuntime: { phase: "ready", plan: { status: "available", backend: "webgpu" }, glFactory: null, canvasStage: "waiting-for-canvas" },
      }),
    ).toBe("probing");
    expect(
      resolveBg3dEnginePanelState(true, {
        engineRuntime: { phase: "ready", plan: { status: "unavailable", backend: "webgpu" }, glFactory: null, canvasStage: "waiting-for-canvas" },
      }),
    ).toBe("unavailable");
    expect(
      resolveBg3dEnginePanelState(true, {
        engineRuntime: { phase: "ready", plan: { status: "available", backend: "webgl2" }, glFactory: null, canvasStage: "waiting-for-frame" },
        modelRenderer: {},
        isRestoringScene: false,
      }),
    ).toBe("initializing");
    expect(
      resolveBg3dEnginePanelState(true, {
        engineRuntime: { phase: "ready", plan: { status: "available", backend: "webgl2" }, glFactory: null, canvasStage: "rendered" },
        modelRenderer: {},
        isRestoringScene: false,
      }),
    ).toBeUndefined();
  });

  it("동일 플래그를 참조 카운트로 관리해 마지막 소비자 해제 시에만 속성을 제거한다", () => {
    function Harness({ first, second, active = true }: { readonly first: boolean; readonly second: boolean; readonly active?: boolean }) {
      const ref = useRef<HTMLDivElement>(null);
      const register = useBg3dLayoutFlagsRegistry(ref, active);
      return (
        <div ref={ref} data-testid="workspace-root">
          <StudioBg3dLayoutFlagsProvider register={register}>
            <FlagProbe name="floorPlacement" active={first} />
            <FlagProbe name="floorPlacement" active={second} />
            {first && <Bg3dLayoutFlag flag="locationBrowser" />}
          </StudioBg3dLayoutFlagsProvider>
        </div>
      );
    }

    const view = render(<Harness first second />);
    const root = view.getByTestId("workspace-root");
    expect(root.getAttribute("data-stage-floor-placement-active")).toBe("true");
    expect(root.getAttribute("data-stage-location-browser-open")).toBe("true");

    view.rerender(<Harness first={false} second />);
    expect(root.getAttribute("data-stage-floor-placement-active")).toBe("true");
    expect(root.getAttribute("data-stage-location-browser-open")).toBeNull();

    view.rerender(<Harness first={false} second={false} />);
    expect(root.getAttribute("data-stage-floor-placement-active")).toBeNull();
  });
});
