// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { StudioBg3dProductionMultiPassExporterPanel } from "./StudioBg3dProductionMultiPassExporterPanel";
import { StudioBg3dProSuitePanel } from "./StudioBg3dProSuitePanelContent";
import { StudioBg3dProSuiteRuntimeContext, type StudioBg3dProSuiteRuntimeValue, type StudioBg3dProductionBatchRuntime } from "./studio-bg3d-suite-runtime-context";
import { DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT } from "./studio-bg3d-scene-document";
import { STUDIO_BG3D_SHOT_BATCH_PASSES, STUDIO_BG3D_SHOT_BATCH_PASS_LABELS } from "./studio-bg3d-shot-batch-pass-catalog";
import { paintStudioBg3dLtPreview } from "./studio-bg3d-lt-style-preview-canvas";
import type { StudioBg3dOutputPreviewPass, StudioBg3dOutputPreviewPorts } from "./studio-bg3d-output-preview";
import type { StudioBg3dShotBatchPass } from "./studio-bg3d-shot-batch-pass-catalog";

vi.mock("./studio-bg3d-lt-style-preview-canvas", () => ({ paintStudioBg3dLtPreview: vi.fn() }));
afterEach(() => { cleanup(); vi.useRealTimers(); vi.mocked(paintStudioBg3dLtPreview).mockReset(); });

function setup() {
  const batch: StudioBg3dProductionBatchRuntime = {
    selectedShotIds: [], availablePasses: STUDIO_BG3D_SHOT_BATCH_PASSES, selectedPasses: ["beauty"], passLabels: STUDIO_BG3D_SHOT_BATCH_PASS_LABELS,
    exportHeight: "per-shot", exportHeightOptions: [640], includeLayeredPsd: false, includeContactSheet: false,
    recoveryReady: true, blockedReason: null, isRendering: false, progress: null, recoverySummary: null,
    selectAllShots: vi.fn(), clearShotSelection: vi.fn(), setShotSelected: vi.fn(), setSelectedPasses: vi.fn(), setPassSelected: vi.fn(),
    setExportHeight: vi.fn(), setIncludeLayeredPsd: vi.fn(), setIncludeContactSheet: vi.fn(), startExport: vi.fn(async () => {}),
  };
  const preview: StudioBg3dOutputPreviewPorts = { snapshot: { phase: "idle", result: null, error: null }, unavailable: null,
    request: vi.fn(), cancel: vi.fn(), clear: vi.fn() };
  const runtime: StudioBg3dProSuiteRuntimeValue = {
    outputPreview: preview, disabled: false, baseCamera: DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT.camera, productionShots: [], productionBatch: batch,
    onApplyCameraView: vi.fn(), onCaptureCurrentShot: vi.fn(), onApplyProductionShot: vi.fn(), onMoveProductionShot: vi.fn(), onRemoveProductionShot: vi.fn(),
    onUseCurrentFrameAsAiReference: undefined, aiReferenceBusy: false, aiReferenceDisabled: false,
  };
  const tree = (ports = preview, locked = false) => <StudioBg3dProSuiteRuntimeContext.Provider value={{ ...runtime, outputPreview: ports }}>
    <StudioBg3dProductionMultiPassExporterPanel batch={batch} shots={[]} disabled={locked} />
  </StudioBg3dProSuiteRuntimeContext.Provider>;
  return { batch, preview, runtime, tree };
}

describe("실제 프로덕션 출력 패스의 임시 보기", () => {
  it("작화 카드가 촬영 중이면 출력 패스가 임대를 가로채거나 취소하지 않는다", async () => {
    vi.useFakeTimers();
    const f = setup();
    const session = { ...f.preview, snapshot: { ...f.preview.snapshot, styleRequest: true, phase: "pending" as const } };
    const view = render(f.tree(session));
    expect(view.container.querySelector("[data-bg3d-output-preview-interactive]")).toBeNull();
    fireEvent.focus(screen.getByRole("checkbox", { name: "법선" }));
    await act(async () => vi.advanceTimersByTimeAsync(500));
    expect(f.preview.request).not.toHaveBeenCalled();
    view.unmount();
    expect(f.preview.cancel).not.toHaveBeenCalled();
    expect(f.preview.clear).not.toHaveBeenCalled();
  });

  it("완성된 작화 카드는 출력 패스 hover·focus로 교체하지 않고 명시 요청이나 작화 해제 뒤에만 촬영한다", async () => {
    vi.useFakeTimers();
    const f = setup();
    const ready: StudioBg3dOutputPreviewPorts = {
      ...f.preview,
      snapshot: { phase: "ready", error: null, styleRequest: true,
        result: { width: 1, height: 1, isCurrent: () => true, passes: new Map(),
          stylePlates: { color: [], reference: [], line: [], tone: [] } } },
    };
    const view = render(f.tree(ready));
    fireEvent.pointerEnter(screen.getByText("깊이").closest("label")?.parentElement ?? screen.getByText("깊이"));
    await act(async () => vi.advanceTimersByTimeAsync(500));
    fireEvent.focus(screen.getByRole("checkbox", { name: "법선" }));
    await act(async () => vi.advanceTimersByTimeAsync(500));
    expect(f.preview.request).not.toHaveBeenCalled();
    expect(f.preview.cancel).not.toHaveBeenCalled();
    expect(f.preview.clear).not.toHaveBeenCalled();

    // 사용자가 눈 버튼을 직접 누르면 정상적으로 일반 패스를 요청할 수 있다.
    fireEvent.click(screen.getByRole("button", { name: "법선 미리보기" }));
    expect(f.preview.request).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole("button", { name: "출력 미리보기 닫기" }));
    expect(f.preview.cancel).not.toHaveBeenCalled();

    // 작화 카드의 명시 해제나 변경된 구도가 IDLE을 만들면 일반 hover/focus를 다시 허용한다.
    view.rerender(f.tree());
    fireEvent.focus(screen.getByRole("checkbox", { name: "깊이" }));
    await act(async () => vi.advanceTimersByTimeAsync(350));
    expect(f.preview.request).toHaveBeenCalledTimes(2);

    // 카메라 이동은 IDLE 대신 styleRequest가 남은 STALE로 바뀔 수도 있다.
    view.rerender(f.tree({ ...ready, snapshot: { phase: "stale", result: null, error: null, styleRequest: true } }));
    fireEvent.focus(screen.getByRole("checkbox", { name: "법선" }));
    await act(async () => vi.advanceTimersByTimeAsync(350));
    expect(f.preview.request).toHaveBeenCalledTimes(3);
    expect(f.batch.setPassSelected).not.toHaveBeenCalled();
  });

  it("hover·focus로 미리보기를 요청하지만 출력 선택과 장면 명령을 실행하지 않는다", async () => {
    vi.useFakeTimers(); const f = setup(); render(f.tree());
    fireEvent.pointerEnter(screen.getByText("깊이").closest("label")?.parentElement ?? screen.getByText("깊이"));
    await act(async () => vi.advanceTimersByTimeAsync(350));
    expect(f.preview.request).toHaveBeenCalledOnce();
    fireEvent.focus(screen.getByRole("checkbox", { name: "법선" }));
    await act(async () => vi.advanceTimersByTimeAsync(350));
    expect(f.preview.request).toHaveBeenCalledTimes(2);
    expect(f.batch.setPassSelected).not.toHaveBeenCalled(); expect(f.runtime.onApplyCameraView).not.toHaveBeenCalled();
    expect(f.runtime.onCaptureCurrentShot).not.toHaveBeenCalled();
  });

  it("완성 결과의 패스 전환은 보유한 레이어만 그리고 다시 촬영하지 않는다", () => {
    const f = setup(), pixels = new Uint8ClampedArray([20, 40, 60, 255]);
    const ports: StudioBg3dOutputPreviewPorts = { ...f.preview, snapshot: { phase: "ready", error: null,
      result: { width: 1, height: 1, isCurrent: () => true, passes: new Map<StudioBg3dShotBatchPass, StudioBg3dOutputPreviewPass>([
        ["beauty", { layers: [{ width: 1, height: 1, role: "color", data: pixels }] }],
        ["depth", { layers: [{ width: 1, height: 1, role: "color", data: pixels }] }],
      ]) },
    } };
    render(f.tree(ports));
    fireEvent.focus(screen.getByRole("checkbox", { name: "원본 렌더" }));
    expect(paintStudioBg3dLtPreview).toHaveBeenCalledOnce();
    fireEvent.focus(screen.getByRole("checkbox", { name: "깊이" }));
    expect(paintStudioBg3dLtPreview).toHaveBeenCalledTimes(2); expect(f.preview.request).not.toHaveBeenCalled();
    expect(f.batch.setPassSelected).not.toHaveBeenCalled();
  });

  it("모바일 눈 버튼은 선택 없이 즉시 열고 Escape·닫기·unmount로 정리한다", () => {
    const f = setup(), view = render(f.tree());
    fireEvent.click(screen.getByRole("button", { name: "원본 렌더 미리보기" }));
    expect(f.preview.request).toHaveBeenCalledOnce();
    expect(screen.getByRole("region", { name: "현재 장면 출력 미리보기" })).toBeDefined();
    expect(f.batch.setPassSelected).not.toHaveBeenCalled();
    fireEvent.keyDown(screen.getByRole("button", { name: "출력 미리보기 닫기" }), { key: "Escape" });
    expect(screen.queryByRole("region", { name: "현재 장면 출력 미리보기" })).toBeNull();
    expect(f.preview.cancel).toHaveBeenCalled(); view.unmount(); expect(f.preview.clear).toHaveBeenCalledOnce();
  });

  it("자기 캡처 잠금 중 checkbox·다시 촬영의 초점을 유지하고 중복 명령을 막는다", () => {
    const f = setup(), view = render(f.tree());
    const checkbox = screen.getByRole("checkbox", { name: "깊이" }); fireEvent.focus(checkbox);
    const refresh = screen.getByRole("button", { name: "다시 촬영" }); fireEvent.focus(refresh);
    const pending: StudioBg3dOutputPreviewPorts = { ...f.preview, snapshot: { phase: "pending", error: null, result: null } };
    view.rerender(f.tree(pending, true));
    expect(checkbox.hasAttribute("disabled")).toBe(false); expect(checkbox.getAttribute("aria-disabled")).toBe("true");
    expect(refresh.hasAttribute("disabled")).toBe(false); expect(refresh.getAttribute("aria-disabled")).toBe("true");
    expect(screen.getByRole("region", { name: "현재 장면 출력 미리보기" })).toBeDefined();
    fireEvent.click(checkbox); expect(f.batch.setPassSelected).not.toHaveBeenCalled();
    fireEvent.click(refresh); expect(f.preview.request).not.toHaveBeenCalled();
    expect(screen.getByText("실제 렌더 결과를 준비하는 중이에요…")).toBeDefined();
  });

  it("미지원 엔진 안내와 꺼진 패스를 실제 상태로 표시하고 명시 클릭만 출력 선택을 바꾼다", () => {
    const f = setup(), view = render(f.tree({ ...f.preview, unavailable: "engine" }));
    fireEvent.click(screen.getByRole("button", { name: "법선 미리보기" }));
    expect(screen.getByText("출력 미리보기는 Three WebGL2에서 사용할 수 있어요.")).toBeDefined();
    view.rerender(f.tree({ ...f.preview, snapshot: { phase: "ready", error: null,
      result: { width: 256, height: 144, isCurrent: () => true, passes: new Map<StudioBg3dShotBatchPass, StudioBg3dOutputPreviewPass>([["normal", { layers: null, reason: "disabled" }]]) } } }));
    expect(screen.getByText("현재 선·톤 설정에서 이 패스가 꺼져 있어요.")).toBeDefined();
    fireEvent.click(screen.getByRole("checkbox", { name: "법선" })); expect(f.batch.setPassSelected).toHaveBeenCalledWith("normal", true);
  });

  it.each(["tool", "suite"])("유지되는 %s 탭을 숨기면 요청과 픽셀을 해제하고 돌아와도 자동으로 다시 촬영하지 않는다", async scope => {
    const f = setup();
    const tree = (active = true, pending = false) => <StudioBg3dProSuiteRuntimeContext.Provider
      value={{ ...f.runtime, proSuiteActive: active, disabled: pending, productionBatch: f.batch,
        outputPreview: pending ? { ...f.preview, snapshot: { phase: "pending", result: null, error: null } } : f.preview }}>
      <StudioBg3dProSuitePanel />
    </StudioBg3dProSuiteRuntimeContext.Provider>;
    const view = render(tree());
    fireEvent.click(screen.getByRole("tab", { name: "원고 출력" }));
    fireEvent.click(await screen.findByRole("button", { name: "원본 렌더 미리보기" }, { timeout: 5000 }));
    expect(f.preview.request).toHaveBeenCalledOnce();
    view.rerender(tree(true, true));
    expect(f.preview.clear).not.toHaveBeenCalled();
    if (scope === "tool") fireEvent.click(screen.getByRole("tab", { name: "구도" }));
    else view.rerender(tree(false, true));
    expect(f.preview.clear).toHaveBeenCalledOnce();
    expect(screen.queryByRole("region", { name: "현재 장면 출력 미리보기" })).toBeNull();
    vi.useFakeTimers(); view.rerender(tree());
    if (scope === "tool") fireEvent.click(screen.getByRole("tab", { name: "원고 출력" }));
    await act(async () => vi.advanceTimersByTimeAsync(400));
    expect(screen.queryByRole("region", { name: "현재 장면 출력 미리보기" })).toBeNull();
    expect(f.preview.request).toHaveBeenCalledOnce(); expect(f.batch.setPassSelected).not.toHaveBeenCalled();
  });
});
