// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { StudioBg3dCharacterShotPanel } from "./StudioBg3dCharacterShotPanel";
import { StudioBg3dShaperCharacterStudioPanel } from "./StudioBg3dShaperCharacterStudioPanel";
import { StudioBg3dProSuiteRuntimeContext, type StudioBg3dProductionBatchRuntime, type StudioBg3dProSuiteRuntimeValue } from "./studio-bg3d-pro-suite-runtime-context";

function createBatch(overrides: Partial<StudioBg3dProductionBatchRuntime> = {}): StudioBg3dProductionBatchRuntime {
  return {
    selectedShotIds: ["shot-a"], availablePasses: ["beauty"], selectedPasses: ["beauty"],
    passLabels: { beauty: "원본", "lt-composite": "합성", color: "컬러", tone: "톤", "texture-line": "질감선", "main-line": "주선", depth: "깊이", normal: "법선" },
    exportHeight: "per-shot", exportHeightOptions: [1080], includeLayeredPsd: true, includeContactSheet: false,
    recoveryReady: true, blockedReason: null, isRendering: false, progress: null, recoverySummary: null,
    selectAllShots: vi.fn(), clearShotSelection: vi.fn(), setShotSelected: vi.fn(), setSelectedPasses: vi.fn(),
    setPassSelected: vi.fn(), setExportHeight: vi.fn(), setIncludeLayeredPsd: vi.fn(), setIncludeContactSheet: vi.fn(),
    startExport: vi.fn(async () => undefined), ...overrides,
  };
}

function createRuntime(overrides: Partial<StudioBg3dProSuiteRuntimeValue> = {}): StudioBg3dProSuiteRuntimeValue {
  const camera = { position: [0, 1.6, 6], target: [0, 1.2, 0], fovDegrees: 45 } satisfies StudioBg3dProSuiteRuntimeValue["baseCamera"];
  return {
    disabled: false, baseCamera: camera,
    productionShots: [{ id: "shot-a", name: "첫 컷", camera }, { id: "shot-b", name: "다음 컷", camera }],
    onApplyCameraView: vi.fn(), onCaptureCurrentShot: vi.fn(), onApplyProductionShot: vi.fn(),
    onMoveProductionShot: vi.fn(), onRemoveProductionShot: vi.fn(), onSetCaptureAspectRatio: vi.fn(),
    onUseCurrentFrameAsAiReference: vi.fn(), aiReferenceBusy: false, aiReferenceDisabled: false,
    onSetLineArtPreview: vi.fn(), productionBatch: createBatch(), ...overrides,
  };
}

const draw = (runtime: StudioBg3dProSuiteRuntimeValue) => <StudioBg3dProSuiteRuntimeContext.Provider value={runtime}><StudioBg3dCharacterShotPanel /></StudioBg3dProSuiteRuntimeContext.Provider>;
afterEach(cleanup);

describe("캐릭터 작업대의 장면 컷과 실제 출력", () => {
  it("가짜 컷을 만들지 않고 장면 명령으로 저장·적용·이동·삭제·AI 참조를 요청한다", () => {
    const runtime = createRuntime();
    render(draw(runtime));
    fireEvent.click(screen.getByRole("button", { name: "현재 구도를 컷으로 저장" }));
    fireEvent.click(screen.getByRole("button", { name: "첫 컷 컷 적용" }));
    fireEvent.click(screen.getByRole("button", { name: "다음 컷 위로 이동" }));
    fireEvent.click(screen.getByRole("button", { name: "첫 컷 컷 삭제" }));
    fireEvent.click(screen.getByRole("button", { name: "세로 9:16" }));
    fireEvent.click(screen.getByRole("button", { name: "현재 프레임을 AI 참조로 보내기" }));
    expect(runtime.onCaptureCurrentShot).toHaveBeenCalledOnce();
    expect(runtime.onApplyProductionShot).toHaveBeenCalledWith("shot-a");
    expect(runtime.onMoveProductionShot).toHaveBeenCalledWith("shot-b", 0);
    expect(runtime.onRemoveProductionShot).toHaveBeenCalledWith("shot-a");
    expect(runtime.onSetCaptureAspectRatio).toHaveBeenCalledWith(9 / 16);
    expect(runtime.onUseCurrentFrameAsAiReference).toHaveBeenCalledOnce();
  });

  it("PSD 선택을 실제 배치 런타임에 보내며 실패를 표시한다", async () => {
    const batch = createBatch({ startExport: vi.fn(async () => { throw new Error("capture failed"); }) });
    render(draw(createRuntime({ productionBatch: batch })));
    fireEvent.click(screen.getByRole("button", { name: /선택 1컷.*PSD.*ZIP/ }));
    await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("출력을 완료하지 못했습니다"));
    expect(batch.startExport).toHaveBeenCalledOnce();
    expect(screen.queryByText(/내보내기 완료/)).toBeNull();
  });

  it("복구 권한 실패 또는 캡처 잠금이면 출력·장면 변경을 실행하지 않는다", () => {
    const batch = createBatch({ recoveryReady: false });
    const runtime = createRuntime({ productionBatch: batch });
    const view = render(draw(runtime));
    expect(screen.getByRole("button", { name: /선택 1컷.*ZIP/ })).toHaveProperty("disabled", true);
    view.rerender(draw({ ...runtime, disabled: true }));
    fireEvent.click(screen.getByRole("button", { name: "현재 구도를 컷으로 저장" }));
    fireEvent.click(screen.getByRole("button", { name: "첫 컷 컷 적용" }));
    expect(runtime.onCaptureCurrentShot).not.toHaveBeenCalled();
    expect(runtime.onApplyProductionShot).not.toHaveBeenCalled();
    expect(batch.startExport).not.toHaveBeenCalled();
  });

  it("실행기가 없으면 PSD 완료 버튼 대신 연결 상태를 설명한다", () => {
    render(<StudioBg3dCharacterShotPanel />);
    expect(screen.queryByRole("button", { name: /PSD|ZIP/ })).toBeNull();
    expect(screen.getByRole("status").textContent).toContain("3D 장면을 열면");
  });

  it("선화 미리보기는 기존 장면 설정을 변경하고 잠금 상태를 지킨다", () => {
    const runtime = createRuntime();
    const view = render(<StudioBg3dProSuiteRuntimeContext.Provider value={runtime}><StudioBg3dShaperCharacterStudioPanel /></StudioBg3dProSuiteRuntimeContext.Provider>);
    fireEvent.click(screen.getByRole("button", { name: "선화 켜기" }));
    expect(runtime.onSetLineArtPreview).toHaveBeenCalledWith(true);
    view.rerender(<StudioBg3dProSuiteRuntimeContext.Provider value={{ ...runtime, disabled: true }}><StudioBg3dShaperCharacterStudioPanel /></StudioBg3dProSuiteRuntimeContext.Provider>);
    fireEvent.click(screen.getByRole("button", { name: "선화 끄기" }));
    expect(runtime.onSetLineArtPreview).toHaveBeenCalledOnce();
  });
});
