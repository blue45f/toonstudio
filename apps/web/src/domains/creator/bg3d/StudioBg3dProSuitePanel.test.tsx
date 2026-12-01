// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { StudioBg3dProSuiteRuntimeContext, type StudioBg3dProSuiteRuntimeValue } from "./studio-bg3d-pro-suite-runtime-context";
import { composeStudioBg3dLens } from "./studio-bg3d-lens-composition";
import { StudioBg3dProSuitePanel } from "./StudioBg3dProSuitePanelContent";

vi.mock("./StudioBg3dCinematicDirectorPanel", () => ({ StudioBg3dCinematicDirectorPanel: () => <p>컷 편집 연결됨</p> }));
vi.mock("./StudioBg3dMultiPassExporterPanel", () => ({ StudioBg3dMultiPassExporterPanel: () => <p>원고 출력 연결됨</p> }));

function runtime(overrides: Partial<StudioBg3dProSuiteRuntimeValue> = {}): StudioBg3dProSuiteRuntimeValue {
  return {
    disabled: false,
    baseCamera: { position: [0, 1, 8], target: [0, 1, 0], fovDegrees: 50 },
    productionShots: [], onApplyCameraView: vi.fn(), onCaptureCurrentShot: vi.fn(),
    onComposeLens: vi.fn(() => null),
    onApplyProductionShot: vi.fn(), onMoveProductionShot: vi.fn(), onRemoveProductionShot: vi.fn(),
    onUseCurrentFrameAsAiReference: undefined, aiReferenceBusy: false, aiReferenceDisabled: false,
    ...overrides,
  };
}
function workbench(
  value: StudioBg3dProSuiteRuntimeValue,
  disabled = false,
  onOpenPrecisionModeler?: () => void,
) {
  return (
    <StudioBg3dProSuiteRuntimeContext.Provider value={value}>
      <StudioBg3dProSuitePanel
        disabled={disabled}
        onOpenPrecisionModeler={onOpenPrecisionModeler}
      />
    </StudioBg3dProSuiteRuntimeContext.Provider>
  );
}

afterEach(cleanup);
describe("production workbench scene integration", () => {
  it("applies a camera command and records the selected lens from scene state, including undo", () => {
    const value = runtime();
    const view = render(workbench(value));
    fireEvent.click(screen.getByRole("button", { name: /인물 중심 35°/ }));
    expect(value.onComposeLens).toHaveBeenCalledExactlyOnceWith(35, true);
    expect(value.onApplyCameraView).not.toHaveBeenCalled();
    const next = composeStudioBg3dLens(value.baseCamera, 35, true)!;
    // A click is only a command; selection follows the authoritative scene commit.
    expect(screen.getByRole("button", { name: /기본 구도 50°/ }).getAttribute("aria-pressed")).toBe("true");
    view.rerender(workbench({ ...value, baseCamera: next }));
    expect(screen.getByRole("button", { name: /인물 중심 35°/ }).getAttribute("aria-pressed")).toBe("true");
    view.rerender(workbench(value));
    expect(screen.getByRole("button", { name: /기본 구도 50°/ }).getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: "이 구도를 컷으로 저장" }));
    expect(value.onCaptureCurrentShot).toHaveBeenCalledTimes(1);
  });
  it.each([true, false])("honors parent and runtime capture locks (parent: %s)", (parent) => {
    const value = runtime({ disabled: !parent });
    render(workbench(value, parent));
    const lens = screen.getByRole("button", { name: /인물 중심 35°/ }) as HTMLButtonElement;
    expect(lens.disabled).toBe(true);
    fireEvent.click(lens);
    fireEvent.click(screen.getByRole("button", { name: "이 구도를 컷으로 저장" }));
    expect(value.onApplyCameraView).not.toHaveBeenCalled();
    expect(value.onComposeLens).not.toHaveBeenCalled();
    expect(value.onCaptureCurrentShot).not.toHaveBeenCalled();
  });
  it("opens precision 3D modeling from the production workbench", () => {
    const openPrecisionModeler = vi.fn();
    render(workbench(runtime(), false, openPrecisionModeler));

    const launcher = screen.getByRole("button", {
      name: "정밀 3D 모델링 열기",
    });
    expect((launcher as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(launcher);
    expect(openPrecisionModeler).toHaveBeenCalledTimes(1);
    expect(screen.getByText(/지금 장면은 먼저 안전하게 보관되고/)).toBeDefined();
    expect(screen.getByText(/배경 속 물체를 자동으로 바꾸지 않아요/)).toBeDefined();
  });
  it("fails closed when the precision modeler bridge is unavailable or the scene is locked", () => {
    const openPrecisionModeler = vi.fn();
    const view = render(workbench(runtime()));
    expect((screen.getByRole("button", {
      name: "정밀 3D 모델링 열기",
    }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText(/문서 편집기에서 3D 장면을 열면/)).toBeDefined();

    view.rerender(workbench(runtime(), true, openPrecisionModeler));
    const lockedLauncher = screen.getByRole("button", {
      name: "정밀 3D 모델링 열기",
    }) as HTMLButtonElement;
    expect(lockedLauncher.disabled).toBe(true);
    fireEvent.click(lockedLauncher);
    expect(openPrecisionModeler).not.toHaveBeenCalled();
  });
  it("does not offer successful fake scene actions without a scene", () => {
    render(<StudioBg3dProSuitePanel />);
    expect(screen.getByRole("status").textContent).toContain("3D 장면을 연 뒤");
    expect((screen.getByRole("button", { name: "이 구도를 컷으로 저장" }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.queryByText(/Ground Lock OK|전체 \(20\)|플라스크/)).toBeNull();
    expect(screen.getAllByRole("tab").map((tab) => tab.textContent)).toEqual(["구도", "컷 디렉터", "원고 출력"]);
  });
  it("exposes arrow-key tab navigation and preserves the camera panel settings", async () => {
    render(workbench(runtime()));
    fireEvent.click(screen.getByRole("checkbox", { name: "피사체 크기를 유지하며 거리 조절" }));
    const lensTab = screen.getByRole("tab", { name: "구도" });
    fireEvent.keyDown(lensTab, { key: "ArrowRight" });
    expect(screen.getByRole("tab", { name: "컷 디렉터" }).getAttribute("aria-selected")).toBe("true");
    expect(await screen.findByText("컷 편집 연결됨")).toBeDefined();
    fireEvent.click(lensTab);
    expect((screen.getByRole("checkbox", { name: "피사체 크기를 유지하며 거리 조절" }) as HTMLInputElement).checked).toBe(false);
  });
  it("explains why lens edits are unavailable for orthographic scenes", () => {
    const value = runtime();
    render(workbench({ ...value, baseCamera: { ...value.baseCamera, projection: "orthographic" } }));
    expect(screen.getByText(/평행 투영에서는 화각을 바꾸지 않아요/)).toBeDefined();
    expect((screen.getByRole("button", { name: /인물 중심 35°/ }) as HTMLButtonElement).disabled).toBe(true);
  });
  it("shows a live composition rejection and lets the user retry without distance adjustment", () => {
    const compose = vi.fn<(fov: number, preserve: boolean) => string | null>()
      .mockReturnValueOnce("현재 거리에서는 피사체 크기를 유지할 수 없습니다.")
      .mockReturnValueOnce(null);
    render(workbench(runtime({ onComposeLens: compose })));
    fireEvent.click(screen.getByRole("button", { name: /인물 중심 35°/ }));
    expect(screen.getByRole("alert").textContent).toContain("현재 거리");
    fireEvent.click(screen.getByRole("checkbox", { name: "피사체 크기를 유지하며 거리 조절" }));
    fireEvent.click(screen.getByRole("button", { name: /인물 중심 35°/ }));
    expect(compose.mock.calls).toEqual([[35, true], [35, false]]);
    expect(screen.queryByRole("alert")).toBeNull();
  });
});


it("opens the real asset toolchain and local splat viewer from the existing production workbench", async () => {
  render(workbench(runtime()));
  const opener = screen.getByRole("button", { name: "3D 자산 고급 가공 · LOD / 불리언 / 이동 경로" });
  expect(opener.getAttribute("aria-expanded")).toBe("false");
  fireEvent.click(opener);
  expect(await screen.findByRole("region", { name: "3D 자산 고급 가공" })).toBeDefined();
  expect(await screen.findByRole("region", { name: "Gaussian Splat 참고 뷰어" })).toBeDefined();
  expect(opener.getAttribute("aria-expanded")).toBe("true");
});
it("does not open specialist tools while the parent editor is locked", () => {
  render(workbench(runtime({ disabled: true })));
  const opener = screen.getByRole("button", { name: "3D 자산 고급 가공 · LOD / 불리언 / 이동 경로" }) as HTMLButtonElement;
  expect(opener.disabled).toBe(true);
});


it("forwards the selected-scene command bridge through the existing professional workspace", async () => {
  const bridge = {
    describeSelection: () => ({ available: true, label: "선택한 배경 모델", reason: null }),
    captureSelection: vi.fn(), apply: vi.fn(),
  };
  render(workbench(runtime({ inplaceTools: bridge })));
  fireEvent.click(screen.getByRole("button", { name: "3D 자산 고급 가공 · LOD / 불리언 / 이동 경로" }));
  const source = await screen.findByRole("button", { name: "선택 모델에서 원본 가져오기" });
  expect((source as HTMLButtonElement).disabled).toBe(false);
  expect(screen.getByText("현재 선택: 선택한 배경 모델")).toBeDefined();
});
