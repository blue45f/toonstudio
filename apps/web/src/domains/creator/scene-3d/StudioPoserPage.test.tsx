// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { MeshBasicMaterial } from "three";

import { StrictMode, useState } from "react";
import { StudioPoserCutHandoffHost } from "../studio-cuttoon-editor/StudioPoserCutHandoffHost";
import { POSER_CUT_QUERY, type PoserCutRaster } from "../studio-cuttoon-editor/studio-poser-cut-handoff";
import { resolveStudioLiveInstantWorkIdForTab } from "../live/studio-live-jam-session";
import { StudioDocumentLayoutContext, type StudioDocumentLayoutRuntime } from "../studio-router/studio-document-layout-context";
import { createStudioProject } from "../project/project-library-store";
import { createStudioProjectDocument } from "../project/project-document-store";
import { StudioPoserPage } from "./StudioPoserPage";
import { StudioPoserHistoryCorner, StudioPoserPageHeader, StudioPoserPageTools } from "./StudioPoserPageHeader";
import * as stageHandoff from "./studio-mannequin-stage-handoff";
import type { StudioMannequinCameraReading, StudioMannequinCameraRequest } from "./studio-mannequin-poser-panel-contract";
import type { Studio3dQuickPoseHandle, StudioPoserPageChrome } from "./poser/studio-mannequin-poser-contracts";

import { SessionContext, type SessionContextValue } from "@/domains/auth/public/session/auth-session-store";
import { useI18n } from "@/shared/lib/i18n";
import { useToastStore } from "@/shared/lib/toast-store";

afterEach(() => {
  cleanup();
  sessionStorage.clear();
  localStorage.clear();
  vi.restoreAllMocks();
  useI18n.setState({ lang: "ko" });
});

describe("StudioPoserHistoryCorner", () => {
  it("되돌릴 수 있는 방향만 활성화하고 기록이 없으면 표시하지 않는다", () => {
    const onStep = vi.fn();
    const { rerender } = render(<StudioPoserHistoryCorner canUndo={false} canRedo={false} isKo onStep={onStep} />);
    expect(screen.queryByRole("button", { name: "되돌리기" })).toBeNull();
    expect(screen.queryByRole("button", { name: "다시 실행" })).toBeNull();

    rerender(<StudioPoserHistoryCorner canUndo canRedo={false} isKo onStep={onStep} />);
    fireEvent.click(screen.getByRole("button", { name: "되돌리기" }));
    expect(screen.getByRole("button", { name: "다시 실행" })).toHaveProperty("disabled", true);
    expect(onStep).toHaveBeenCalledExactlyOnceWith("undo");

    rerender(<StudioPoserHistoryCorner canUndo={false} canRedo isKo={false} onStep={onStep} />);
    expect(screen.getByRole("button", { name: "Undo" })).toHaveProperty("disabled", true);
    fireEvent.click(screen.getByRole("button", { name: "Redo" }));
    expect(onStep.mock.calls).toEqual([["undo"], ["redo"]]);
  });
});

const { applyBody, quickApplyCameraLens, quickApplyLightingTimeOfDay } = vi.hoisted(() => ({
  applyBody: vi.fn(async () => true),
  quickApplyCameraLens: vi.fn(),
  quickApplyLightingTimeOfDay: vi.fn(),
}));

const { readStageFigures, buildStageModel } = vi.hoisted(() => ({
  readStageFigures: vi.fn<NonNullable<Studio3dQuickPoseHandle["readStageFigures"]>>(),
  buildStageModel: vi.fn<typeof import("./studio-mannequin-stage-model").buildMannequinStageModel>(),
}));
vi.mock("./studio-mannequin-stage-model", () => ({ buildMannequinStageModel: buildStageModel }));

vi.mock("./StudioMannequinPoserPanel", () => ({
  StudioMannequinPoserPanel: ({
    open,
    applyBodyRef,
    quickActionRef,
    onClose,
    onInsert,
    initialPosePresetId,
    captureTarget,
    externalCameraRequest, onCameraChange,
    externalSolverRequest,
    pageChrome, isKo,
  }: {
    open: boolean;
    applyBodyRef: { current: typeof applyBody };
    quickActionRef?: { current: Pick<Studio3dQuickPoseHandle, "applyCameraLens" | "applyLightingTimeOfDay" | "readStageFigures"> | null };
    onClose: () => void;
    onInsert: (result: unknown) => boolean;
    initialPosePresetId?: string;
    captureTarget?: string;
    externalCameraRequest?: StudioMannequinCameraRequest;
    onCameraChange?: (reading: StudioMannequinCameraReading) => void;
    externalSolverRequest?: { readonly solverId: string; readonly nonce: number };
    pageChrome: StudioPoserPageChrome;
    isKo: boolean;
  }) => {
    const [tool, setTool] = useState<string | null>(null);
    applyBodyRef.current = applyBody;
    if (quickActionRef) {
      quickActionRef.current = {
        readStageFigures,
        applyCameraLens: quickApplyCameraLens,
        applyLightingTimeOfDay: quickApplyLightingTimeOfDay,
      };
    }
    return <div
      data-testid="poser-panel"
      data-open={String(open)}
      data-initial-preset={initialPosePresetId ?? ""}
      data-capture-target={captureTarget ?? ""}
      data-camera-fov={String(externalCameraRequest?.fovDeg ?? "")}
      data-camera-x={externalCameraRequest?.orbit?.cameraXDeg}
      data-camera-y={externalCameraRequest?.orbit?.cameraYDeg}
      data-camera-lens={externalCameraRequest?.quickLensId}
      data-solver-id={externalSolverRequest?.solverId ?? ""}
    >
      <button type="button" data-testid="orbit" onClick={() => onCameraChange?.({ cameraXDeg: -5, cameraYDeg: -70, fovDeg: 53 })}>시점 돌리기</button>
      <StudioPoserPageHeader chrome={pageChrome} titleId="poser-title" engineState="ready" saveStatus="ready"
        notice={null} download={captureTarget === "download"} busy={false} copiedLink={false} isKo={isKo}
        onPhotoPose={vi.fn()} onExportJson={vi.fn()} onImportJson={vi.fn()} onCopyLink={vi.fn()}
        onCapture={() => {
          try {
            if (onInsert({ pngDataUrl: "data:image/png;base64,AAAA", width: 4, height: 4 }) && captureTarget !== "download") onClose();
          } catch (error) { useToastStore.getState().show(String(error), { tone: "error" }); }
        }} />
      <StudioPoserPageTools chrome={pageChrome} tool={tool} fallback={null} isKo={isKo} onChoose={setTool} />
      <button type="button" onClick={onClose}>닫기</button>
    </div>;
  },
}));

function LocationProbe(): React.JSX.Element {
  const location = useLocation();
  return <span data-testid="location">{location.pathname}</span>;
}

function CutEditorProbe() {
  const location = useLocation();
  const [layers, setLayers] = useState<ReadonlyMap<string, PoserCutRaster>>(new Map());
  const params = new URLSearchParams(location.search);
  const token = params.get(POSER_CUT_QUERY);
  const room = params.get("room");
  const [instantWorkId] = useState(() => resolveStudioLiveInstantWorkIdForTab({
    workId: null, remixId: null, roomId: room, storage: sessionStorage, navigationType: "navigate",
  }));
  const runtime: StudioDocumentLayoutRuntime = {
    documentKey: "test", documentId: null, draftId: null, documentWorkspace: null, draftSessionEpoch: 0,
    instantWorkId, liveRoomParam: room, liveInviteRoleParam: null,
    projectId: null, remixId: null, workId: null,
  };
  return <><LocationProbe />{token && (
    <StudioDocumentLayoutContext value={runtime}>
      <StudioPoserCutHandoffHost ready id={token} owner={null} exists={(id) => layers.has(id)}
        insert={(cut, id) => { setLayers((previous) => new Map(previous).set(id, cut)); return true; }} />
    </StudioDocumentLayoutContext>
  )}
    {[...layers].map(([id, cut]) => <img key={id} alt="포즈 레이어" src={cut.pngDataUrl} width={cut.width} height={cut.height} />)}</>;
}

const readyGuest: SessionContextValue = {
  data: null, ready: true, status: "unauthenticated", update: async () => null,
};
function renderPage(initialEntry = "/studio/poser", session = readyGuest): void {
  render(
    <MemoryRouter initialEntries={[initialEntry]}>
      <Routes>
        <Route path="/studio/poser" element={<SessionContext value={session}><StudioPoserPage /></SessionContext>} />
        <Route path="/studio" element={<LocationProbe />} />
        <Route path="/studio/canvas" element={<StrictMode><CutEditorProbe /></StrictMode>} />
        <Route path="/studio/p/:project/d/:document" element={<StrictMode><CutEditorProbe /></StrictMode>} />
      </Routes>
    </MemoryRouter>,
  );
}

async function openMore(item: string): Promise<HTMLElement> {
  fireEvent.keyDown(screen.getByRole("button", { name: "포즈 더보기" }), { key: "Enter" });
  fireEvent.click(screen.getByRole("menuitem", { name: item }));
  await act(() => vi.dynamicImportSettled());
  return screen.findByRole("dialog");
}
function closeSheet(): void {
  fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "닫기" }));
}

describe("StudioPoserPage (/studio/poser)", () => {
  it("페이지 제목 h1을 제공한다", () => {
    renderPage();
    expect(screen.getByRole("heading", { level: 1, name: "포즈 스튜디오" })).toBeTruthy();
  });

  it("포저 패널을 열린 상태로 마운트한다", () => {
    renderPage();
    const panel = screen.getByTestId("poser-panel");
    expect(panel.getAttribute("data-open")).toBe("true");
  });

  it("엔진이 준비되면 부팅 안내를 보여주지 않는다", () => {
    renderPage();
    expect(screen.queryByTestId("studio-poser-boot-notice")).toBeNull();
  });

  it("?starter= 쿼리를 읽어 포저 패널의 시작 프리셋으로 전달한다", () => {
    renderPage("/studio/poser?starter=run");
    const panel = screen.getByTestId("poser-panel");
    expect(panel.getAttribute("data-initial-preset")).toBe("run");
  });

  it("?starter= 쿼리가 없으면 시작 프리셋을 전달하지 않는다", () => {
    renderPage();
    const panel = screen.getByTestId("poser-panel");
    expect(panel.getAttribute("data-initial-preset")).toBe("");
  });

  it("포저를 닫으면 /studio로 복귀한다", () => {
    renderPage();
    fireEvent.click(screen.getByRole("button", { name: "닫기" }));
    expect(screen.getByTestId("location").textContent).toBe("/studio");
  });

  it("원고가 없는 작품에서는 캡처 전에 로컬 초안을 고를 수 있다", async () => {
    createStudioProject(localStorage, { id: "empty", title: "새 작품", kind: "webtoon" });
    renderPage("/studio/poser?project=empty");
    expect(screen.queryByRole("button", { name: "컷에 넣기" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "원고 선택" }));
    const picker = await screen.findByRole("dialog");
    expect(picker.textContent).toContain("편집할 원고가 없어요.");
    expect(screen.queryByRole("combobox", { name: "대상 원고 문서" })).toBeNull();
    expect(Object.keys(sessionStorage).some(key => key.startsWith("toonstudio:poser:cut:"))).toBe(false);
    fireEvent.click(within(picker).getByRole("button", { name: "로컬 초안 선택" }));
    closeSheet();
    fireEvent.click(screen.getByRole("button", { name: "컷에 넣기" }));
    expect(screen.getAllByAltText("포즈 레이어")).toHaveLength(1);
  });

  it("주소에 적힌 회차가 없으면 다른 회차에 자동 삽입하지 않고 선택을 기다린다", async () => {
    createStudioProject(localStorage, { id: "p1", title: "연재", kind: "webtoon" });
    createStudioProjectDocument(localStorage, "p1", { id: "d1", title: "1화", kind: "webtoon" });
    renderPage("/studio/poser?project=p1&document=removed");
    fireEvent.click(screen.getByRole("button", { name: "원고 선택" }));
    const picker = await screen.findByRole("dialog");
    expect(picker.textContent).toContain("지정한 원고를 열 수 없어요.");
    const target = within(picker).getByRole("combobox", { name: "대상 원고 문서" });
    expect(target.querySelector("option:checked")?.getAttribute("value")).toBe("");
    fireEvent.change(target, { target: { value: "d1" } });
    closeSheet();
    fireEvent.click(screen.getByRole("button", { name: "컷에 넣기" }));
    expect(screen.getByTestId("location").textContent).toBe("/studio/p/p1/d/d1");
    expect(screen.getAllByAltText("포즈 레이어")).toHaveLength(1);
  });

  it("독립 포저의 캡처를 실제 원고 선택 경로로 전달하고 레이어 하나만 소비한다", async () => {
    createStudioProject(localStorage, { id: "p1", title: "연재", kind: "webtoon" });
    createStudioProjectDocument(localStorage, "p1", { id: "d1", title: "1화", kind: "webtoon" });
    createStudioProjectDocument(localStorage, "p1", { id: "d2", title: "2화", kind: "webtoon" });
    renderPage("/studio/poser?project=p1");
    await openMore("넣을 곳");
    fireEvent.change(screen.getByRole("combobox", { name: "대상 원고 문서" }), { target: { value: "d2" } });
    closeSheet();
    fireEvent.click(screen.getByRole("button", { name: "컷에 넣기" }));
    expect(screen.getByTestId("location").textContent).toBe("/studio/p/p1/d/d2");
    expect(screen.getAllByAltText("포즈 레이어")).toHaveLength(1);
    expect(screen.getByAltText("포즈 레이어").getAttribute("src")).toBe("data:image/png;base64,AAAA");
    expect(Object.keys(sessionStorage).some((key) => key.startsWith("toonstudio:poser:cut:"))).toBe(false);
  });

  it("인형 전송 중 원고를 바꿨다 돌아오면 이전 요청을 버리고 같은 원고로 다시 시도할 수 있다", async () => {
    createStudioProject(localStorage, { id: "p1", title: "연재", kind: "webtoon" });
    createStudioProjectDocument(localStorage, "p1", { id: "d1", title: "1화", kind: "webtoon" });
    createStudioProjectDocument(localStorage, "p1", { id: "d2", title: "2화", kind: "webtoon" });
    const material = new MeshBasicMaterial();
    const isCurrent = vi.fn(() => true);
    const offer = vi.spyOn(stageHandoff, "offerMannequinStage");
    readStageFigures.mockReturnValue({
      bodies: [{ meshes: [], figure: {
        id: "lead", heightM: 1.7, yawRad: 0, floor: [0, 0, 0],
        pose: { joints: {}, pelvisOffset: [0, 0, 0] },
        hands: { fingerPose: {}, leftSplayDeg: {}, rightSplayDeg: {} },
      } }], palette: { body: material, joint: material, landmark: material, eye: material },
      view: { position: [0, 1, 4], target: [0, 1, 0], fovDegrees: 22 }, isCurrent,
    });
    const model = { bytes: new ArrayBuffer(8), min: [-1, 0, -1], max: [1, 2, 1] } as const;
    let finish: () => void = () => { throw new Error("인형 전송을 시작하기 전입니다."); };
    buildStageModel.mockImplementationOnce(() => new Promise(resolve => {
      finish = () => resolve(model);
    })).mockResolvedValueOnce(model);
    renderPage("/studio/poser?project=p1&document=d1");
    const send = () => {
      fireEvent.keyDown(screen.getByRole("button", { name: "포즈 더보기" }), { key: "Enter" });
      fireEvent.click(screen.getByRole("menuitem", { name: "배경과 함께 보기" }));
    };
    try {
      send();
      // 변환 모듈을 불러온 뒤 실제 전송이 대기 중인 시점에서 원고를 바꾼다.
      await act(() => vi.dynamicImportSettled());
      expect(buildStageModel).toHaveBeenCalledTimes(1);
      await openMore("넣을 곳");
      const choice = screen.getByRole("combobox", { name: "대상 원고 문서" });
      expect(choice).toHaveProperty("value", "d1");
      fireEvent.change(choice, { target: { value: "d2" } });
      fireEvent.change(choice, { target: { value: "d1" } });
      closeSheet();
      await act(async () => { finish(); });
      expect(offer).not.toHaveBeenCalled();
      expect(screen.getByTestId("poser-panel")).toBeTruthy();
      send();
      await act(() => vi.dynamicImportSettled());
      expect((await screen.findByTestId("location")).textContent).toBe("/studio/p/p1/d/d1");
      expect(offer).toHaveBeenCalledTimes(1);
      expect(buildStageModel).toHaveBeenCalledTimes(2);
    } finally {
      for (const [request] of offer.mock.calls) stageHandoff.releaseMannequinStage(request);
      readStageFigures.mockReset();
      buildStageModel.mockReset();
      material.dispose();
    }
  });

  it("저장 공간이 부족하면 포저를 유지하고 같은 화면에서 다시 캡처한다", () => {
    useToastStore.setState({ toasts: [] });
    renderPage();
    const setItem = Storage.prototype.setItem;
    let quotaExceeded = false;
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (this: Storage, key, value) {
      if (key.startsWith("toonstudio:poser:cut:") && !quotaExceeded) {
        quotaExceeded = true;
        throw new DOMException("quota", "QuotaExceededError");
      }
      setItem.call(this, key, value);
    });
    fireEvent.click(screen.getByRole("button", { name: "컷에 넣기" }));
    expect(screen.getByTestId("poser-panel")).toBeTruthy();
    expect(useToastStore.getState().toasts.at(-1)?.tone).toBe("error");
    fireEvent.click(screen.getByRole("button", { name: "컷에 넣기" }));
    expect(screen.getByAltText("포즈 레이어")).toBeTruthy();
  });

  it("계정 확인 전에는 전달을 등록하지 않는다", () => {
    renderPage("/studio/poser", { ...readyGuest, ready: false });
    fireEvent.click(screen.getByRole("button", { name: "컷에 넣기" }));
    expect(screen.getByTestId("poser-panel")).toBeTruthy();
    expect(useToastStore.getState().toasts.at(-1)?.message).toContain("계정을 확인한 뒤");
    expect(Object.keys(sessionStorage).some((key) => key.startsWith("toonstudio:poser:cut:"))).toBe(false);
  });

  it("이전 판본의 목적지 없는 캡처는 원고를 선택해 명시적으로 복구한다", () => {
    sessionStorage.setItem("toonstudio:poser:pending-cut-layer", JSON.stringify({ pngDataUrl: "data:image/png;base64,AAAA", width: 4, height: 4 }));
    renderPage();
    fireEvent.click(screen.getByRole("button", { name: "이전 포즈 컷 복구" }));
    expect(screen.getByAltText("포즈 레이어")).toBeTruthy();
    expect(sessionStorage.getItem("toonstudio:poser:pending-cut-layer")).toBeNull();
  });

  it("보조 모드에서는 PNG를 직접 저장하고 포저에 머문다", async () => {
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);
    renderPage();
    await openMore("넣을 곳");
    fireEvent.click(screen.getByTestId("studio-poser-capture-mode-download"));
    closeSheet();
    expect(screen.getByTestId("poser-panel").getAttribute("data-capture-target")).toBe("download");
    fireEvent.click(screen.getByRole("button", { name: "PNG 저장" }));
    expect(click).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId("location")).toBeNull();
  });

  it("대사로 추천을 열면 포즈 목록에서 고른 자세를 적용할 수 있다", async () => {
    renderPage();
    const region = { name: "표정·포즈 연출 제안" };
    expect(screen.queryByRole("region", region)).toBeNull();
    const toggle = (checked: boolean) => {
      fireEvent.keyDown(screen.getByRole("button", { name: /더 많은 도구/u }), { key: "Enter" });
      fireEvent.click(screen.getByRole("menuitemcheckbox", { name: "대사로 추천", checked }));
    };
    toggle(false);
    await act(() => vi.dynamicImportSettled());
    const panel = within(await screen.findByRole("region", region));
    fireEvent.change(panel.getByRole("textbox"), { target: { value: "너 때문에 다 망쳤어. 화나 죽겠어!" } });
    const [pose] = await panel.findAllByRole("button", { name: "이 포즈 적용" });
    expect(pose.getAttribute("aria-pressed")).toBe("false");
    applyBody.mockClear();
    fireEvent.click(pose);
    expect(applyBody).toHaveBeenCalledWith({}, expect.stringMatching(/./u));
    expect(pose.getAttribute("aria-pressed")).toBe("true");
    toggle(true);
    expect(screen.queryByRole("region", region)).toBeNull();
  });

  it("3D 연출 도구는 ⋯에서 열 때 비로소 불러와 한 창에 담는다", async () => {
    renderPage();
    expect(screen.queryByTestId("studio-scene3d-expansion-panel")).toBeNull();
    const dialog = await openMore("3D 연출 도구");
    const panel = await within(dialog).findByTestId("studio-scene3d-expansion-panel");
    expect(within(panel).getAllByRole("tab")).toHaveLength(7);
    closeSheet();
    expect(screen.queryByTestId("studio-scene3d-expansion-panel")).toBeNull();
  });

  it("체형·의상 정밀 워크벤치 토글로 도크를 열고 외부 브랜드 잔재 없이 체형 비율 적용 토스트를 띄운다", async () => {
    useToastStore.setState({ toasts: [] });
    renderPage();

    expect(screen.queryByTestId("studio-poser-varco3d-workbench-dock")).toBeNull();
    fireEvent.keyDown(screen.getByRole("button", { name: "포즈 더보기" }), { key: "Enter" });
    for (const item of screen.getAllByRole("menuitem")) expect(item.textContent).not.toContain("VARCO");
    fireEvent.click(screen.getByRole("menuitem", { name: "체형·의상 정밀" }));
    await act(() => vi.dynamicImportSettled());
    await screen.findByRole("dialog", { name: "체형·의상" });
    expect(screen.getByTestId("studio-poser-varco3d-workbench-dock")).toBeTruthy();

    fireEvent.click(screen.getByTestId("varco3d-apply-shaper-to-mannequin"));
    await waitFor(() => expect(useToastStore.getState().toasts).toHaveLength(1));
    expect(applyBody).toHaveBeenCalledWith(expect.objectContaining({ heightCm: expect.any(Number), headCount: expect.any(Number) }), undefined);
    const toasts = useToastStore.getState().toasts;
    expect(toasts).toHaveLength(1);
    expect(toasts[0]?.message).toContain("세계관 체형 비율 적용됨");

    fireEvent.click(screen.getByTestId("varco3d-apply-archetype-motion-to-mannequin"));
    await waitFor(() => expect(useToastStore.getState().toasts).toHaveLength(2));
    const updatedToasts = useToastStore.getState().toasts;
    expect(updatedToasts).toHaveLength(2);
    expect(updatedToasts[1]?.message).toContain("로판 악녀 황후 여주인공");
    applyBody.mockResolvedValueOnce(false);
    fireEvent.click(screen.getByTestId("varco3d-apply-shaper-to-mannequin"));
    await waitFor(() => expect(useToastStore.getState().toasts.at(-1)?.tone).toBe("error"));
    useToastStore.setState({ toasts: [] });
  });

  it("REA 포저 투시 워크벤치에서 카메라 렌즈·관절 보정을 한국어로 표시하고 en 로케일에서 한글을 포함하지 않는다", () => {
    useI18n.setState({ lang: "ko" });
    renderPage();
    const bar = screen.getByTestId("studio-poser-rea-foreshortening-bar");
    expect(bar.textContent).not.toContain("Clip Studio");
    expect(screen.getByTestId("poser-rea-lens-manga-18mm-foreshorten").getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByTestId("poser-rea-solver-com-gravity-balance").getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByTestId("studio-poser-rea-status").textContent).toBe(
      "카메라: 만화 18mm 과장 투시 · 관절 보정: 무게중심 자동 균형",
    );

    fireEvent.click(screen.getByTestId("poser-rea-lens-standard-35mm-dialogue"));
    expect(screen.getByTestId("poser-rea-lens-standard-35mm-dialogue").getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByTestId("poser-rea-lens-manga-18mm-foreshorten").getAttribute("aria-pressed")).toBe("false");
    expect(screen.getByTestId("studio-poser-rea-status").textContent).toContain("카메라: 표준 35mm 대화 샷");
    expect(screen.getByTestId("studio-poser-rea-status").textContent).not.toContain("standard-35mm-dialogue");

    fireEvent.click(screen.getByTestId("poser-rea-lens-tele-85mm-portrait"));
    expect(screen.getByTestId("poser-rea-lens-tele-85mm-portrait").getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByTestId("studio-poser-rea-status").textContent).toContain("카메라: 망원 85mm 인물 압축");

    fireEvent.click(screen.getByTestId("poser-rea-solver-clavicle-auto-twist"));
    expect(screen.getByTestId("poser-rea-solver-clavicle-auto-twist").getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByTestId("poser-rea-solver-com-gravity-balance").getAttribute("aria-pressed")).toBe("false");
    expect(screen.getByTestId("studio-poser-rea-status").textContent).toContain("관절 보정: 쇄골·어깨 자동 연동 회전");

    fireEvent.click(screen.getByTestId("poser-rea-solver-hand-grip-preset"));
    expect(screen.getByTestId("poser-rea-solver-hand-grip-preset").getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByTestId("studio-poser-rea-status").textContent).toContain("관절 보정: 손가락 파지 프리셋");

    act(() => {
      useI18n.setState({ lang: "en" });
    });
    expect(bar.textContent).not.toMatch(/[가-힣]/u);
    fireEvent.keyDown(screen.getByRole("button", { name: "More for this pose" }), { key: "Enter" });
    for (const item of screen.getAllByRole("menuitem")) expect(item.textContent).not.toMatch(/[가-힣]/u);
  });

  it("URL ?project= 및 활성 프로젝트 맥락을 Studio3dModeSwitcher 링크에 보존하고 returnTo 복귀 경로를 따른다", () => {
    renderPage("/studio/poser?project=proj-42&returnTo=%2Fstudio%2Fp%2Fproj-42%2Fd%2Fdoc-9&intent=stage-handoff");
    const switcher = within(screen.getByTestId("studio-3d-mode-switcher")).getByRole("button");
    fireEvent.keyDown(switcher, { key: "Enter" });
    const hrefs = screen.getAllByRole("menuitem").map((item) => item.getAttribute("href"));
    expect(hrefs).toContain("/studio/bg3d?project=proj-42");
    expect(hrefs).toContain("/studio/character?project=proj-42");
    fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });

    fireEvent.click(screen.getByRole("button", { name: "닫기" }));
    expect(screen.getByTestId("location").textContent).toBe("/studio/p/proj-42/d/doc-9");
  });

  it("사진형 프리셋 6종 1탭 적용, 관절 직접 드래그 안내, 닫힌 세밀 조정 서랍이 StudioPoserPage에서 연동된다", async () => {
    applyBody.mockClear();
    quickApplyCameraLens.mockClear();
    quickApplyLightingTimeOfDay.mockClear();
    renderPage();

    expect(screen.getByTestId("poser-direct-drag-cue").textContent).toContain("관절을 끌어 자세 바꾸기");
    const fineTune = screen.getByTestId("poser-fine-tune-disclosure") as HTMLDetailsElement;
    expect(fineTune.open).toBe(false);
    expect(screen.getByTestId("poser-fine-tune-summary").textContent).toContain("세밀 조정");

    const backlitBtn = screen.getByTestId("poser-photo-preset-backlit-silhouette");
    fireEvent.click(backlitBtn);
    await waitFor(() => {
      expect(applyBody).toHaveBeenCalledWith({}, "arms-spread");
    });
    expect(backlitBtn.getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByTestId("poser-photo-preset-front-neutral").getAttribute("aria-pressed")).toBe("false");
    const panel = screen.getByTestId("poser-panel");
    expect(panel.dataset.cameraLens).toBe("tele-85mm");
    expect(panel.dataset.cameraX).toBe("-6");
    expect(panel.dataset.cameraY).toBe("18");
    expect(quickApplyCameraLens).not.toHaveBeenCalled();
    expect(quickApplyLightingTimeOfDay).toHaveBeenCalledWith("dusk");
    expect(screen.getByTestId("poser-panel").getAttribute("data-camera-fov")).toBe("28");
    expect(screen.getByTestId("poser-hero-lighting-sunset-backlight").getAttribute("aria-pressed")).toBe("true");

    fireEvent.click(screen.getByTestId("poser-photo-preset-side-walk"));
    await waitFor(() => {
      expect(applyBody).toHaveBeenCalledWith({}, "walk");
    });
    expect(screen.getByTestId("poser-photo-preset-side-walk").getAttribute("aria-pressed")).toBe("true");
    expect(backlitBtn.getAttribute("aria-pressed")).toBe("false");
    expect(panel.dataset.cameraX).toBe("2");
    expect(panel.dataset.cameraY).toBe("86");
    expect(panel.dataset.cameraFov).toBe("30");
    expect(screen.getByTestId("poser-rea-lens-tele-85mm-portrait").getAttribute("aria-pressed")).toBe("true");

    fireEvent.change(screen.getByTestId("poser-fine-tune-slider-fovDeg"), { target: { value: "56" } });
    expect(panel.dataset.cameraFov).toBe("56");
    expect(panel.dataset.cameraY).toBeUndefined();
    fireEvent.click(screen.getByTestId("orbit"));
    fireEvent.change(screen.getByTestId("poser-fine-tune-slider-cameraXDeg"), { target: { value: "-4" } });
    expect(panel.dataset.cameraX).toBe("-4");
    expect(panel.dataset.cameraY).toBe("-70");
    expect(panel.dataset.cameraFov).toBe("53");
    fireEvent.change(screen.getByTestId("poser-fine-tune-slider-cameraYDeg"), { target: { value: "85" } });
    expect(panel.dataset.cameraX).toBe("-4");
    expect(panel.dataset.cameraY).toBe("85");
    fireEvent.click(screen.getByTestId("poser-fine-tune-reset"));
    expect(panel.dataset.cameraX).toBe("0");
    expect(panel.dataset.cameraY).toBe("0");
    expect(panel.dataset.cameraFov).toBe("64");

    act(() => {
      useI18n.setState({ lang: "en" });
    });
    expect(screen.getByTestId("poser-photo-preset-gallery").textContent ?? "").not.toMatch(/[가-힣]/u);
  });
});
