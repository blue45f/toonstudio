// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { BoxGeometry, Mesh } from "three";
import { createBgCustomModelInstance } from "../workspace/background-3d-model";
import { STUDIO_BG3D_ENVIRONMENT_ASSETS } from "./studio-bg3d-environment-catalog";
import { DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT } from "./studio-bg3d-scene-document";
import { useI18n } from "@/shared/lib/i18n-core";
import { readAssistantHostSnapshot } from "./studio-bg3d-assistant-host";
import * as stageSpawner from "./studio-stage-actor-spawner";
import { webtoonStageModel } from "./studio-stage-webtoon-scenes";
import { allocateStudioBg3dTemplateInstanceNodeIds } from "./studio-bg3d-template-instance";
import { studioBg3dAssistantLocationId } from "./studio-bg3d-assistant-location";
import { copyStudioBg3dBundledEnvironmentLibraryEntries } from "./studio-bg3d-bundled-environment-library";
import { BG_SCENE_TEMPLATES } from "../workspace/background-3d-scene-templates";
import { createHost, geometryPort } from "./studio-bg3d-assistant-test-host";
import { StudioBg3dSceneAssistantWorkspace } from "./StudioBg3dSceneAssistantWorkspace";

vi.mock("./StudioBg3dEditorViewport", () => ({
  StudioBg3dEditorViewport: () => <div data-testid="mock-scene-viewport" />,
}));

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const mockNarrowScreen = (landscape = false) => vi.stubGlobal("matchMedia", (query: string) => ({
  matches: query === "(max-width: 1023px)" || (landscape && query.includes("(orientation: landscape)")),
  addEventListener: vi.fn(), removeEventListener: vi.fn(),
}));
describe("StudioBg3dSceneAssistantWorkspace", () => {
  beforeEach(() => { vi.spyOn(window, "confirm").mockReturnValue(true); });

  it("작은 화면에서 엔진 준비 전에는 전환 버튼을 남기고 빈 장면 준비 후에만 선택 도구를 펼친다", () => {
    mockNarrowScreen();
    try {
      const view = (phase: string) => <StudioBg3dSceneAssistantWorkspace
        h={createHost({ isRestoringScene: phase !== "ready" })} onOpenProfessional={vi.fn()} />;
      const { rerender } = render(view("initializing"));
      const panel = screen.getByTestId("studio-bg3d-scene-assistant");
      expect(panel.dataset.sheetState).toBe("half");
      rerender(view("ready"));
      expect(panel.dataset.sheetState).toBe("full");
      fireEvent.click(screen.getByRole("button", { name: "도구 패널 접기" }));
      rerender(view("ready"));
      expect(panel.dataset.sheetState).toBe("peek");
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("휴대폰에서 원고 인물과 상대역을 기다리는 동안에도 캔버스를 가리지 않는다", () => {
    mockNarrowScreen();
    try {
      const view = (ids: readonly string[]) => <StudioBg3dSceneAssistantWorkspace
        h={createHost({
          operation: "insert", liveSharedSceneSession: { enteringElementId: "lead" },
          sharedCharacterCaptureElementIds: ids, importMarketplaceModelFiles: vi.fn(),
        })}
        onOpenProfessional={vi.fn()} />;
      const { rerender } = render(view([]));
      const panel = screen.getByTestId("studio-bg3d-scene-assistant");
      expect(panel.dataset.sheetState).toBe("half");
      expect(panel.querySelector("[data-stage-scene-preview]")).toBeNull();
      rerender(view(["lead"]));
      expect(panel.dataset.step).toBe("choose");
      expect(panel.dataset.sheetState).toBe("half");
      fireEvent.click(screen.getByRole("button", { name: "도구 패널 펼치기" }));
      expect(panel.dataset.sheetState).toBe("full");
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("작업실에서 인물을 막 보냈을 때는 배경부터 고르고 다시 편집할 때는 배치부터 연다", () => {
    const view = (operation: "insert" | "update") => <StudioBg3dSceneAssistantWorkspace
      h={createHost({ operation, sharedCharacterCaptureElementIds: ["lead"], importMarketplaceModelFiles: vi.fn() })}
      onOpenProfessional={vi.fn()} />;
    const first = render(view("insert"));
    expect(screen.getByTestId("studio-bg3d-scene-assistant").dataset.step).toBe("choose");
    first.unmount();
    render(view("update"));
    expect(screen.getByTestId("studio-bg3d-scene-assistant").dataset.step).toBe("arrange");
  });

  it("빈 모바일 장면의 축소 그림을 누르면 새 모델을 받지 않고 큰 미리보기로 전환한다", () => {
    mockNarrowScreen();
    try {
      const importMarketplaceModelFiles = vi.fn();
      render(<StudioBg3dSceneAssistantWorkspace h={createHost({ importMarketplaceModelFiles })} onOpenProfessional={vi.fn()} />);
      const panel = screen.getByTestId("studio-bg3d-scene-assistant");
      fireEvent.click(screen.getByRole("button", { name: "장면 크게 보기" }));
      expect(panel.dataset.sheetState).toBe("peek");
      expect(screen.getByRole("button", { name: "다음 장면 보기" })).toBeTruthy();
      expect(importMarketplaceModelFiles).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("배치 묶음을 한 번에 되돌리고 빈 장면에서도 같은 위치에서 다시 실행한다", () => {
    const doUndo = vi.fn(), doRedo = vi.fn();
    const view = (canUndo: boolean, canRedo: boolean, isUploadingModel = false) =>
      <StudioBg3dSceneAssistantWorkspace h={createHost({ canUndo, canRedo, doUndo, doRedo, isUploadingModel })}
        onOpenProfessional={vi.fn()} />;
    const { rerender } = render(view(true, false));
    const undo = screen.getByRole("button", { name: "장면 실행 취소" });
    const redo = screen.getByRole("button", { name: "장면 다시 실행" });
    fireEvent.click(undo);
    fireEvent.click(redo);
    expect(doUndo).toHaveBeenCalledOnce();
    expect(doRedo).not.toHaveBeenCalled();
    rerender(view(false, true));
    fireEvent.click(redo);
    expect(doRedo).toHaveBeenCalledOnce();
    rerender(view(true, true, true));
    expect(undo).toHaveProperty("disabled", true);
    expect(redo).toHaveProperty("disabled", true);
  });

  it("장면 도우미 안에서 터치 안내를 열고 닫아도 선택 단계가 보존된다", () => {
    const host = createHost();
    render(<StudioBg3dSceneAssistantWorkspace h={host} onOpenProfessional={vi.fn()} />);
    const summary = screen.getByText("터치 작업 안내");
    const guide = summary.closest("details");
    expect(guide?.open).toBe(false);
    fireEvent.click(summary);
    expect(guide?.open).toBe(true);
    expect(guide?.textContent).toContain("WebGL2로 계속");
    expect(guide?.textContent).toContain("장면을 눌러 배치하기");
    fireEvent.click(summary);
    expect(guide?.open).toBe(false);
    expect(screen.getByTestId("studio-bg3d-scene-assistant").dataset.step).toBe("choose");
    expect(host.addSceneTemplate).not.toHaveBeenCalled();
  });

  it("배치 중에는 기존 배치 도구가 안내를 맡고 배치가 끝나면 도우미 상태가 돌아온다", () => {
    const idleHost = createHost();
    const placementHost = createHost({ placementSession: { phase: "preview" } });
    const onOpenProfessional = vi.fn();
    const { rerender } = render(<StudioBg3dSceneAssistantWorkspace h={idleHost} onOpenProfessional={onOpenProfessional} />);
    const statusText = "그림을 누르면 장면이 놓여요";
    const status = screen.getByText(statusText);
    expect(status.getAttribute("aria-live")).toBe("polite");

    rerender(<StudioBg3dSceneAssistantWorkspace h={placementHost} onOpenProfessional={onOpenProfessional} />);
    expect(status.classList.contains("sr-only")).toBe(true);
    expect(status.textContent).toBe("");

    rerender(<StudioBg3dSceneAssistantWorkspace h={idleHost} onOpenProfessional={onOpenProfessional} />);
    expect(screen.getByText(statusText)).toBe(status);
    expect(status.classList.contains("scene-assistant__viewport-status")).toBe(true);
  });

  it("소재 저장은 편집 가능한 배치가 있고 로딩과 물리 잠금이 풀릴 때만 실행한다", () => {
    const ready = createHost({ primitives: [{ id: "bench" }] });
    const { rerender } = render(<StudioBg3dSceneAssistantWorkspace h={ready} onOpenProfessional={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "4. 작화 적용" }));
    const save = () => screen.getByRole("button", { name: /장면을 소재로도 저장/ });
    fireEvent.click(save());
    expect(ready.handleSaveToLibrary).toHaveBeenCalledOnce();
    for (const state of [{ insertBlocked: true }, { physicsInteractionLocked: true }, { primitives: [] }]) {
      const locked = createHost({ primitives: [{ id: "bench" }], sharedCharacterCaptureElementIds: ["linked"], ...state });
      rerender(<StudioBg3dSceneAssistantWorkspace h={locked} onOpenProfessional={vi.fn()} />);
      expect(save()).toHaveProperty("disabled", true);
      expect(screen.getByText(/원고에서 연결한 인물은 소재 이미지에만/)).toBeTruthy();
      fireEvent.click(save());
      expect(locked.handleSaveToLibrary).not.toHaveBeenCalled();
    }
  });

  it("미확정 배치에서는 작화 단계 진입과 출력을 막고 배치 화면으로 돌아갈 수 있다", () => {
    const committed = [{ id: "existing-scene" }];
    const ready = createHost({ primitives: committed });
    const placing = createHost({ primitives: committed, placementSession: { phase: "preview" } });
    const onOpenProfessional = vi.fn();
    const { rerender } = render(<StudioBg3dSceneAssistantWorkspace h={placing} onOpenProfessional={onOpenProfessional} />);
    const assistant = screen.getByTestId("studio-bg3d-scene-assistant");
    const finish = () => within(screen.getByRole("navigation", { name: "장면 제작 단계" })).getByRole("button", { name: "4. 작화 적용" });
    fireEvent.click(screen.getByRole("button", { name: "다음: 구도 잡기" }));
    expect(assistant.dataset.step).toBe("frame");
    expect(finish()).toHaveProperty("disabled", true);
    fireEvent.click(finish());
    expect(assistant.dataset.step).toBe("frame");
    expect(screen.getByRole("button", { name: "배치를 먼저 확정하거나 취소하세요" })).toHaveProperty("disabled", true);

    rerender(<StudioBg3dSceneAssistantWorkspace h={ready} onOpenProfessional={onOpenProfessional} />);
    fireEvent.click(finish());
    expect(assistant.dataset.step).toBe("finish");
    rerender(<StudioBg3dSceneAssistantWorkspace h={placing} onOpenProfessional={onOpenProfessional} />);
    const save = screen.getByRole("button", { name: /장면을 소재로도 저장/ });
    const applyDisabled = screen.getByRole("button", { name: "배치를 먼저 확정하거나 취소하세요" });
    expect(save).toHaveProperty("disabled", true);
    expect(applyDisabled).toHaveProperty("disabled", true);
    fireEvent.click(save);
    fireEvent.click(applyDisabled);
    expect(placing.handleSaveToLibrary).not.toHaveBeenCalled();
    expect(placing.handleInsert).not.toHaveBeenCalled();
    const handle = screen.getByRole("button", { name: "배치 화면 보기" });
    handle.focus();
    fireEvent.click(handle);
    expect(assistant.dataset.sheetState).toBe("peek");
    expect(screen.queryByRole("button", { name: "삽입 설정 열기" })).toBeNull();
    expect(screen.getByRole("button", { name: "배치 확정 또는 취소 필요" })).toBe(handle);
    expect(handle.getAttribute("aria-disabled")).toBe("true");
    expect(document.activeElement).toBe(handle);
    fireEvent.click(handle);
    expect(assistant.dataset.sheetState).toBe("peek");

    rerender(<StudioBg3dSceneAssistantWorkspace h={ready} onOpenProfessional={onOpenProfessional} />);
    expect(screen.getByRole("button", { name: "삽입 설정 열기" })).toBe(handle);
    expect(document.activeElement).toBe(handle);
    expect(handle.hasAttribute("aria-disabled")).toBe(false);
    fireEvent.click(handle);
    expect(save).toHaveProperty("disabled", false);
    fireEvent.click(save);
    fireEvent.click(screen.getByRole("button", { name: "현재 컷에 적용" }));
    expect(ready.handleSaveToLibrary).toHaveBeenCalledOnce();
    expect(ready.handleInsert).toHaveBeenCalledOnce();
  });

  it("opens with purpose-led choices and no professional DCC terminology", () => {
    render(<StudioBg3dSceneAssistantWorkspace h={createHost()} onOpenProfessional={vi.fn()} />);

    expect(screen.getByRole("heading", { name: "장면 고르기" })).toBeDefined();
    expect(screen.queryByRole("group", { name: "만들 장면 종류" })).toBeNull();
    const kinds = screen.getByRole("button", { name: "놓을 것: 배경·구도" });
    fireEvent.click(kinds);
    expect(kinds.getAttribute("aria-expanded")).toBe("true");
    const goals = within(screen.getByRole("group", { name: "만들 장면 종류" }));
    expect(screen.queryByText("무엇을 만들까요?")).toBeNull();
    expect(screen.queryByText("창작 영감을 위한 예시 일러스트")).toBeNull();
    expect(goals.getByRole("button", { name: /배경·구도/ })).toBeDefined();
    expect(goals.getByRole("button", { name: /인물·포즈/ })).toBeDefined();
    expect(goals.getByRole("button", { name: /소품/ })).toBeDefined();
    expect(screen.queryByText(/글로벌 축|로컬 축|법선 정렬|LT/u)).toBeNull();
    expect(screen.queryByText(/CURATED SCENE COLLECTION|SCENE ASSISTANT/u)).toBeNull();
    // 아직 놓은 것이 없으면 누를 수 없는 다음 단추나 단계 단추를 보이지 않는다.
    expect(screen.queryByRole("button", { name: "다음: 배치하기" })).toBeNull();
    expect(screen.queryByRole("navigation", { name: "장면 제작 단계" })).toBeNull();
    fireEvent.click(goals.getByRole("button", { name: /소품/ }));
    expect(kinds.getAttribute("aria-label")).toBe("놓을 것: 소품");
    expect(document.activeElement).toBe(kinds);
    expect(screen.queryByRole("group", { name: "만들 장면 종류" })).toBeNull();
  });


  it("offers the full location catalog and applies the chosen space only after confirmation", () => {
    const host = createHost({ primitives: [{ id: "artist-prop" }] });
    render(<StudioBg3dSceneAssistantWorkspace h={host} onOpenProfessional={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "1. 장면 고르기" }));
    const select = screen.getByRole("combobox", { name: "모든 공간" });
    expect(new Set(within(select).getAllByRole("option").map((option) => option.getAttribute("value"))))
      .toEqual(new Set(["", ...BG_SCENE_TEMPLATES.map(({ id }) => id)]));
    expect(screen.queryByRole("button", { name: "공간 적용" })).toBeNull();
    fireEvent.change(select, { target: { value: "forest_path" } });
    const apply = screen.getByRole("button", { name: "공간 적용" });
    expect(host.addSceneTemplate).not.toHaveBeenCalled();
    vi.mocked(window.confirm).mockReturnValueOnce(false);
    fireEvent.click(apply);
    expect(host.addSceneTemplate).not.toHaveBeenCalled();
    fireEvent.click(apply);
    expect(host.addSceneTemplate).toHaveBeenCalledExactlyOnceWith("forest_path");
    expect(host.applyCameraPreset).not.toHaveBeenCalled();
    expect(screen.getByTestId("studio-bg3d-scene-assistant").getAttribute("data-step")).toBe("arrange");
    cleanup();
    const nodesFor = (sourceId: string) => {
      const allocation = allocateStudioBg3dTemplateInstanceNodeIds({
        sourceId, sourceKind: "catalog", insertionOffset: 0, nodeCount: 2, occupiedNodeIds: new Set(), createSeed: () => "saved-cut",
      });
      if (!allocation) throw new Error("공간의 저장 식별자를 만들지 못했습니다.");
      return allocation.nodeIds.map((id) => ({ id }));
    };
    const forestNodes = nodesFor("forest_path");
    render(<StudioBg3dSceneAssistantWorkspace h={createHost({ primitives: forestNodes })} onOpenProfessional={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "1. 장면 고르기" }));
    expect((screen.getByRole("combobox", { name: "모든 공간" }) as HTMLSelectElement).value).toBe("forest_path");
    expect(studioBg3dAssistantLocationId([...forestNodes, ...nodesFor("beach")])).toBeNull();
  });

  it("refreshes asynchronous mutable host state so restored scenes never leave navigation disabled", async () => {
    const host = createHost();
    render(<StudioBg3dSceneAssistantWorkspace h={host} onOpenProfessional={vi.fn()} />);
    const next = () => screen.queryByRole("button", { name: "다음: 배치하기" }) as HTMLButtonElement | null;
    expect(next()).toBeNull();

    (host as { primitives: readonly { id: string }[] }).primitives = [{ id: "restored-scene" }];

    await waitFor(() => expect(next()?.disabled).toBe(false), { timeout: 1_000 });
  });

  it("blocks scene mutations until the verified source scene has finished restoring", () => {
    const host = createHost({ isRestoringScene: true });
    render(<StudioBg3dSceneAssistantWorkspace h={host} onOpenProfessional={vi.fn()} />);

    const sceneCard = screen.getByRole("button", { name: /교실/ }) as HTMLButtonElement;
    expect(sceneCard.disabled).toBe(true);
    expect(screen.queryByRole("button", { name: "다음: 배치하기" })).toBeNull();
    expect(screen.getByTestId("studio-bg3d-scene-assistant").getAttribute("data-assistant-primary-disabled")).toBe("true");
    fireEvent.click(sceneCard);
    expect(host.addSceneTemplate).not.toHaveBeenCalled();
  });

  it("교실을 고르면 장면을 넣고 최종 카메라만 한 번 기록한다", async () => {
    const host = createHost({ ...geometryPort("classroom"), addSceneTemplate: vi.fn(() => {
      Object.assign(host, { primitives: [{ id: "classroom" }] });
      return true;
    }) });
    render(<StudioBg3dSceneAssistantWorkspace h={host} onOpenProfessional={vi.fn()} />);

    fireEvent.click(screen.getByRole("button", { name: /교실/ }));

    expect(host.addSceneTemplate).toHaveBeenCalledWith("classroom");
    await waitFor(() => expect(host.updateCameraLens).toHaveBeenCalledOnce());
    expect(host.applyCameraPreset).not.toHaveBeenCalled();
    expect(screen.getByText(/개 항목으로 장면 구성됨/)).toBeDefined();
  });

  it("선택한 빈 장소에만 두 사람을 바로 추가하고 불러오는 동안 중복 입력을 막는다", async () => {
    const location = STUDIO_BG3D_ENVIRONMENT_ASSETS.find(entry => entry.fileName === "botanical_glasshouse.glb");
    if (!location) throw new Error("검수한 온실을 찾을 수 없습니다.");
    const model = createBgCustomModelInstance(location.id, 0);
    const host = Object.assign(createHost({
      ...geometryPort(model.id), doUndo: vi.fn(), selectedIds: new Set([model.id]),
      customModels: [model], readyCloneIds: new Set([model.id]),
      genericModelClassifications: new Map([[location.id, "environment"]]), importMarketplaceModelFiles: vi.fn(),
      attachmentByStorageModelIdRef: { current: new Map([[location.id, { hash: location.sha256 }]]) },
    }), { customModelById: new Map([[model.id, model]]), captureInFlightRef: { current: false }, sceneBaseDocument: DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT });
    let finish!: (placed: boolean) => void;
    const spawn = vi.spyOn(stageSpawner, "spawnDialogueDuoOnHost").mockImplementation(() => new Promise(resolve => { finish = resolve; }));
    const label = "이 장소에 두 사람 추가";
    mockNarrowScreen();
    try {
      const view = render(<StudioBg3dSceneAssistantWorkspace h={host} onOpenProfessional={vi.fn()} />);
      const add = await screen.findByRole("button", { name: label });
      expect(screen.getByRole("button", { name: "세부 구도 적용 · 모종 작업대" })).toBeTruthy();
      fireEvent.click(screen.getByRole("button", { name: "도구 패널 펼치기" }));
      fireEvent.click(screen.getByRole("button", { name: "도구 패널 접기" }));
      const assistant = screen.getByTestId("studio-bg3d-scene-assistant");
      expect(assistant.dataset.sheetState).toBe("peek");
      fireEvent.click(add);
      expect(add).toHaveProperty("disabled", true);
      fireEvent.click(add);
      expect(spawn).toHaveBeenCalledExactlyOnceWith(host);
      const feedback = () => assistant.querySelector(".scene-assistant__viewport-status[data-placement-feedback]");
      expect(feedback()?.textContent).toContain("배치 준비 중");
      await act(async () => finish(false));
      expect(feedback()?.textContent).toContain("배치하지 못했어요");
      expect(feedback()?.getAttribute("aria-live")).toBe("assertive");
      expect(assistant.dataset.sheetState).toBe("peek");
      fireEvent.click(add);
      expect(feedback()?.textContent).toContain("배치 준비 중");
      await act(async () => finish(true));
      expect(feedback()).toBeNull();
      expect(host.applyCameraPreset).not.toHaveBeenCalled();
      const actor = createBgCustomModelInstance("actor", 1);
      view.rerender(<StudioBg3dSceneAssistantWorkspace h={{ ...host, customModels: [model, actor] }} onOpenProfessional={vi.fn()} />);
      expect(screen.queryByRole("button", { name: label })).toBeNull();
    } finally {
      spawn.mockRestore();
    }
  });

  it("모바일에서 한 사람에게 배경 맞춤을 거절하면 화면과 선택을 지켜 다른 장소를 고를 수 있다", async () => {
    mockNarrowScreen();
    const items = [webtoonStageModel("station", "mobile"), webtoonStageModel("seoyun", "mobile")];
    const customModels = items.map((entry, i) => ({
      id: String(i), modelId: entry.id, name: entry.labelKo, position: [0, 0, 0] as const,
      rotation: [0, 0, 0] as const, scale: [1, 1, 1] as const,
    }));
    const host = createHost({
      ...geometryPort("0", "1"), customModels, beginStageImport: vi.fn(), importMarketplaceModelFiles: vi.fn(),
      readyCloneIds: new Set(["0", "1"]),
      genericModelClassifications: new Map([[items[0].id, "prop"], [items[1].id, "character"]]),
      physicsRuntimeSourceRef: { current: { customModels, primitives: [], document: { nodes: [], shots: [] } } },
      attachmentByStorageModelIdRef: { current: new Map(items.map(entry => [entry.id, { hash: "sha256:" + entry.sha256 }])) },
    });
    const importer = vi.spyOn(stageSpawner, "importStageActors").mockResolvedValueOnce(false);
    try {
      render(<StudioBg3dSceneAssistantWorkspace h={host} onOpenProfessional={vi.fn()} />);
      fireEvent.click(screen.getByRole("button", { name: /배경 바꾸기/ }));
      fireEvent.click(screen.getByRole("button", { name: "장소 교체" }));
      fireEvent.click(screen.getByRole("checkbox", { name: /정류장/ }));
      fireEvent.click(screen.getByRole("button", { name: "인물에 배경 맞춤" }));
      fireEvent.change(screen.getByRole("searchbox", { name: "장면 검색" }), { target: { value: "오후의 커피" } });
      await act(async () => {
        fireEvent.click(screen.getByTestId("webtoon-stage-add-coffee-break"));
      });
      expect(importer).toHaveBeenCalledTimes(1);
      expect(screen.getByRole("alert").textContent).toContain("발판과 인물 가림");
      expect(importer.mock.calls[0][1][0].fitSetting).toBe("coffee-break");
      expect(screen.getByRole("checkbox", { name: /정류장/ }).getAttribute("aria-checked")).toBe("true");
      expect(screen.getByTestId("studio-bg3d-scene-assistant").dataset.step).toBe("choose");
      expect(host.updateCameraLens).not.toHaveBeenCalled();
    } finally {
      importer.mockRestore();
    }
  });

  it.each([true, false])("처음 놓은 웹툰 장면에 자동 초점을 한 번 더 적용하지 않는다 (인물 포함 %s)", async (withCast) => {
    const customModels: { id: string; modelId: string }[] = [];
    const host = createHost({ customModels, importMarketplaceModelFiles: vi.fn().mockResolvedValue(true) });
    const importer = vi.spyOn(stageSpawner, "importStageActors").mockImplementationOnce(async (_host, actors) => {
      customModels.push(...actors.map(({ entry }) => ({ id: entry.id, modelId: entry.id })));
      return true;
    });
    try {
      render(<StudioBg3dSceneAssistantWorkspace h={host} onOpenProfessional={vi.fn()} />);
      const library = within(screen.getByTestId("webtoon-stage-library"));
      fireEvent.click(library.getByRole("button", { name: "거르기" }));
      if (!withCast) fireEvent.click(library.getByRole("button", { name: "배경만" }));
      fireEvent.click(library.getByTestId("webtoon-stage-add-last-bus"));
      await waitFor(() => expect(screen.getByTestId("studio-bg3d-scene-assistant").dataset.step).toBe("arrange"));
      const models = importer.mock.calls[0]?.[1] ?? [];
      expect(models[0]?.initialCamera).toBeDefined();
      expect(models.some(({ entry }) => entry.kind === "rigged-character")).toBe(withCast);
      expect(host.setSelectedIds).not.toHaveBeenCalled();
      expect(host.focusSelectedEntity).not.toHaveBeenCalled();
    } finally {
      importer.mockRestore();
    }
  });

  it("교실 벽이 나타나기 전에는 바닥만으로 구도를 확정하지 않는다", async () => {
    const port = geometryPort("classroom-floor");
    const host = createHost(port);
    const mutableHost = host as unknown as {
      addSceneTemplate: (templateId: string) => boolean;
    };
    mutableHost.addSceneTemplate = vi.fn(() => {
      (host as { primitives: readonly { id: string }[] }).primitives = [
        { id: "classroom-floor" },
        { id: "classroom-wall" },
      ];
      (host as { selectedIds: ReadonlySet<string> }).selectedIds = new Set([
        "classroom-floor",
        "classroom-wall",
      ]);
      return true;
    });
    render(<StudioBg3dSceneAssistantWorkspace h={host} onOpenProfessional={vi.fn()} />);

    fireEvent.click(screen.getByRole("button", { name: /교실/ }));

    await screen.findByText(/인물과 배경을 불러온 뒤/);
    expect(host.updateCameraLens).not.toHaveBeenCalled();
    port.primitiveObjectsRef.current.set("classroom-wall", new Mesh(new BoxGeometry(2, 3, 1)));
    await waitFor(() => expect(host.updateCameraLens).toHaveBeenCalledOnce());
  });

  it("한 물체를 선택한 채 하이앵글을 눌러도 나머지 물체가 다 보일 때 한 번만 맞춘다", async () => {
    const port = geometryPort("scene-a");
    const host = createHost({
      ...port, primitives: [{ id: "scene-a" }, { id: "scene-b" }],
      selectedIds: new Set(["scene-a"]),
    });
    render(<StudioBg3dSceneAssistantWorkspace h={host} onOpenProfessional={vi.fn()} />);

    fireEvent.click(within(screen.getByRole("navigation", { name: "장면 제작 단계" }))
      .getByRole("button", { name: "3. 구도 잡기" }));
    fireEvent.click(screen.getByRole("button", { name: /하이앵글/ }));
    expect(host.focusSelectedEntity).not.toHaveBeenCalled();

    await screen.findByText(/인물과 배경을 불러온 뒤/);
    port.primitiveObjectsRef.current.set("scene-b", new Mesh(new BoxGeometry(2, 3, 1)));
    await waitFor(() => expect(host.updateCameraLens).toHaveBeenCalledOnce());
    expect(host.setSelectedIds).not.toHaveBeenCalled();
    expect(host.focusSelectedEntity).not.toHaveBeenCalled();
    expect(host.applyCameraPreset).not.toHaveBeenCalled();
  });

  it("stays on scene selection when the runtime rejects a template", () => {
    const host = createHost({ addSceneTemplate: vi.fn(() => false) });
    render(<StudioBg3dSceneAssistantWorkspace h={host} onOpenProfessional={vi.fn()} />);

    fireEvent.click(screen.getByRole("button", { name: /교실/ }));

    expect(host.applyCameraPreset).not.toHaveBeenCalled();
    expect(screen.getByTestId("studio-bg3d-scene-assistant").getAttribute("data-step")).toBe("choose");
  });

  it("confirms a background switch while delegating one atomic retained-content transaction", () => {
    const host = createHost({
      primitives: [{ id: "old-bg" }],
      customModels: [
        { id: "chair-instance", modelId: "chair-model" },
        { id: "hero-instance", modelId: "hero-model" },
      ],
      genericModelClassifications: new Map([
        ["chair-model", "prop"],
        ["hero-model", "character"],
      ]),
    });
    render(<StudioBg3dSceneAssistantWorkspace h={host} onOpenProfessional={vi.fn()} />);

    fireEvent.click(within(screen.getByRole("navigation", { name: "장면 제작 단계" })).getByRole("button", { name: "1. 장면 고르기" }));
    fireEvent.click(screen.getByRole("button", { name: /카페/ }));

    expect(window.confirm).toHaveBeenCalledWith(expect.stringContaining("인물과 소품은 유지"));
    expect(host.addSceneTemplate).toHaveBeenCalledWith("cafe");
  });
  it("adds classified character assets without forcing the user into a separate tool", async () => {
    const host = createHost({
      modelLibrary: [{ id: "hero", name: "주인공 캐릭터", thumbnail: null, canUse: true }],
      genericModelClassifications: new Map([["hero", "character"]]),
    });
    render(<StudioBg3dSceneAssistantWorkspace h={host} onOpenProfessional={vi.fn()} />);

    fireEvent.click(screen.getByRole("button", { name: /^놓을 것/ }));
    fireEvent.click(screen.getByRole("button", { name: /인물·포즈/ }));
    expect(screen.getByRole("link", { name: /포즈 편집기/ }).getAttribute("href")).toBe("/studio/canvas/poser");
    expect(screen.getByRole("link", { name: /새 캐릭터 만들기/ }).getAttribute("href")).toBe("/studio/character");
    fireEvent.click(screen.getByRole("button", { name: /주인공 캐릭터/ }));

    expect(host.addCustomModelToScene).toHaveBeenCalledWith("hero");
    await waitFor(() => expect(screen.getByTestId("studio-bg3d-scene-assistant").getAttribute("data-step")).toBe("arrange"));
  });

  it("구도 고정·안내선을 제어하고 하늘을 바꿔도 카메라와 배치는 그대로 둔다", () => {
    const draft = DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT;
    const host = createHost({
      primitives: [{ id: "room" }], sceneBaseDocument: draft,
      doUndo: vi.fn(), cameraFrameLocked: false, setCameraFrameLocked: vi.fn(), setAssistantStep: vi.fn(),
      compositionGuideMode: "none", setCompositionGuideMode: vi.fn(),
      updateBackgroundSettings: vi.fn(), finishLtDocumentGesture: vi.fn(),
    });
    render(<StudioBg3dSceneAssistantWorkspace h={host} onOpenProfessional={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "구도 고정" }));
    expect(host.setCameraFrameLocked).toHaveBeenCalledExactlyOnceWith(true);
    fireEvent.click(screen.getByRole("button", { name: "3. 구도 잡기" }));
    expect(host.setAssistantStep).toHaveBeenLastCalledWith("frame");
    fireEvent.click(screen.getByRole("button", { name: "3분할 격자" }));
    expect(host.setCompositionGuideMode).toHaveBeenCalledExactlyOnceWith("ruleOfThirds");
    const street = { ...draft, background: { ...draft.background, stageScenery: "street" as const } };
    expect(readAssistantHostSnapshot({ ...host, sceneBaseDocument: street })).not.toBe(readAssistantHostSnapshot(host));
    const controls = within(screen.getByTestId("studio-stage-backdrop"));
    fireEvent.click(controls.getByRole("button", { name: "여명" }));
    expect(host.updateBackgroundSettings).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      mode: "sky-preset", skyPresetId: "lilac", fogEnabled: true,
    }));
    expect(host.finishLtDocumentGesture).toHaveBeenCalledOnce();
    expect(host.applyCameraPreset).not.toHaveBeenCalled();
    expect(host.zoomCameraBy).not.toHaveBeenCalled();
    expect(host.setTransformMode).not.toHaveBeenCalled();
  });

  it("카메라 거리만 바꾸고 나서 같은 장면의 배치 도구로 돌아간다", () => {
    const host = createHost({
      primitives: [{ id: "background" }],
      customModels: [{ id: "hero-instance", modelId: "hero-model" }],
      selectedIds: new Set(["hero-instance"]),
    });
    render(<StudioBg3dSceneAssistantWorkspace h={host} onOpenProfessional={vi.fn()} />);
    const steps = screen.getByRole("navigation", { name: "장면 제작 단계" });
    fireEvent.click(within(steps).getByRole("button", { name: "3. 구도 잡기" }));
    expect(screen.getByText("추천 구도와 거리 버튼은 카메라만 움직여요.")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "더 가까이" }));
    expect(host.zoomCameraBy).toHaveBeenCalledExactlyOnceWith(0.84);
    const back = screen.getByRole("button", { name: "배치로 돌아가기" });
    back.focus();
    fireEvent.click(back);

    expect(within(steps).getByRole("button", { name: "2. 배치·포즈" }).getAttribute("aria-current")).toBe("step");
    expect(screen.getByText("1개 항목을 선택했어요.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "이전" })).toBe(back);
    expect(document.activeElement).toBe(back);
    expect(host.setSelectedIds).not.toHaveBeenCalled();
    expect(host.setTransformMode).not.toHaveBeenCalled();
    expect(host.applyCameraPreset).not.toHaveBeenCalled();
    expect(host.handleInsert).not.toHaveBeenCalled();
  });

  function openFinish(overrides: Parameters<typeof createHost>[0] = {}) {
    const host = createHost({ primitives: [{ id: "scene" }], ...overrides });
    const view = render(<StudioBg3dSceneAssistantWorkspace h={host} onOpenProfessional={vi.fn()} />);
    expect(screen.queryByRole("combobox", { name: "삽입 비율" })).toBeNull();
    fireEvent.click(within(screen.getByRole("navigation", { name: "장면 제작 단계" })).getByRole("button", { name: "4. 작화 적용" }));
    return { ...view, host, assistant: screen.getByTestId("studio-bg3d-scene-assistant") };
  }

  it("configures the renderer style and aspect before applying exactly once", async () => {
    const writeAspectRatio = vi.fn((ltExportAspectRatio: number | null) => { Object.assign(host, { ltExportAspectRatio }); });
    const { host, assistant } = openFinish({ ltExportAspectRatio: null, updateLtExportAspectRatio: writeAspectRatio });
    const aspect = screen.getByRole("combobox", { name: "삽입 비율" });
    expect(aspect).toHaveProperty("value", "viewport");
    expect(within(aspect).getAllByRole("option").map((option) => option.textContent))
      .toEqual(["화면 맞춤", "16:9", "4:3", "1:1", "4:5", "9:16"]);
    expect(screen.getByText(/화면 크기에 따라 삽입 비율이 달라져요/)).toBeTruthy();
    expect(screen.queryByText("현재 컷 비율에 맞춰 출력")).toBeNull();

    fireEvent.change(aspect, { target: { value: "9-16" } });
    expect(await screen.findByText(/점선 테두리 안쪽을 삽입해요/)).toBeTruthy();
    expect(aspect).toHaveProperty("value", "9-16");
    expect(writeAspectRatio).toHaveBeenLastCalledWith(9 / 16);
    expect(assistant.dataset.sheetState).toBe("half");
    fireEvent.change(aspect, { target: { value: "viewport" } });
    expect(writeAspectRatio).toHaveBeenLastCalledWith(null);
    expect(await screen.findByText(/화면 크기에 따라 삽입 비율이 달라져요/)).toBeTruthy();
    expect(aspect).toHaveProperty("value", "viewport");
    fireEvent.change(aspect, { target: { value: "16-9" } });
    await waitFor(() => expect(aspect).toHaveProperty("value", "16-9"));
    expect(host.ltExportAspectRatio).toBe(16 / 9);
    expect(host.handleInsert).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: /톤 배경/ }));
    fireEvent.click(screen.getByRole("button", { name: "현재 컷에 적용" }));

    expect(host.setLineArtPreview).toHaveBeenCalledWith(true);
    expect(host.updateLtStyle).toHaveBeenCalledOnce();
    expect(host.updateLtStyle).toHaveBeenCalledWith({
      line: expect.objectContaining({ enabled: true, depthEnabled: true }),
      tone: expect.objectContaining({ mode: "cel", type: "grayscale" }),
    });
    expect(host.handleInsert).toHaveBeenCalledOnce();
  });

  it("검색 아래에서 선택 후 바로 접힌 패널은 배치 도구를 처음 펼칠 때 맨 위로 돌아간다", async () => {
    mockNarrowScreen();
    try {
      const host = createHost({
        modelLibrary: [{ id: "room", name: "테스트 공간", thumbnail: null, canUse: true }],
        addCustomModelToScene: vi.fn().mockResolvedValue(true),
      });
      const { container } = render(<StudioBg3dSceneAssistantWorkspace h={host} onOpenProfessional={vi.fn()} />);
      const assistant = screen.getByTestId("studio-bg3d-scene-assistant");
      const panel = container.querySelector(".scene-assistant__panel-scroll");
      if (!(panel instanceof HTMLElement)) throw new Error("장면 도구 목록이 필요합니다.");
      let offset = 998;
      // 모바일에서 접힌 목록은 display:none이라 스크롤을 바꿀 수 없다.
      Object.defineProperty(panel, "scrollTop", {
        configurable: true,
        get: () => assistant.dataset.sheetState === "peek" ? 0 : offset,
        set: (value: number) => { if (assistant.dataset.sheetState !== "peek") offset = value; },
      });
      fireEvent.click(screen.getByRole("button", { name: /테스트 공간/ }));
      await waitFor(() => expect(assistant.dataset.sheetState).toBe("peek"));
      expect(assistant.dataset.step).toBe("arrange");
      fireEvent.click(screen.getByRole("button", { name: "도구 패널 펼치기" }));
      expect(panel.scrollTop).toBe(0);
      expect(offset).toBe(0);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("새 단계에서는 첫 도구부터 보여주고 같은 단계의 시트 크기만 바꾸면 스크롤 위치를 유지한다", () => {
    const host = createHost({ primitives: [{ id: "scene" }] });
    const { container } = render(<StudioBg3dSceneAssistantWorkspace h={host} onOpenProfessional={vi.fn()} />);
    const panel = container.querySelector(".scene-assistant__panel-scroll");
    if (!(panel instanceof HTMLElement)) throw new Error("장면 도구 목록이 필요합니다.");
    const steps = within(screen.getByRole("navigation", { name: "장면 제작 단계" }));
    fireEvent.click(steps.getByRole("button", { name: "1. 장면 고르기" }));
    panel.scrollTop = 256;
    fireEvent.click(steps.getByRole("button", { name: "4. 작화 적용" }));
    expect(panel.scrollTop).toBe(0);
    panel.scrollTop = 180;
    fireEvent.click(screen.getByRole("button", { name: "도구 패널 펼치기" }));
    expect(panel.scrollTop).toBe(180);
  });

  it("가로 휴대폰에서는 한 번에 도구를 접고 단계 전환 시 제목이 있는 바깥 패널을 처음부터 보여준다", () => {
    mockNarrowScreen(true);
    const host = createHost({ primitives: [{ id: "scene" }] });
    const { container } = render(<StudioBg3dSceneAssistantWorkspace h={host} onOpenProfessional={vi.fn()} />);
    const inner = container.querySelector<HTMLElement>(".scene-assistant__panel-scroll");
    const outer = inner?.closest<HTMLElement>(".scene-assistant__panel");
    if (!inner || !outer) throw new Error("장면 도구 목록과 패널이 필요합니다.");
    inner.style.overflowY = "visible";
    outer.style.overflowY = "auto";
    const steps = within(screen.getByRole("navigation", { name: "장면 제작 단계" }));
    outer.scrollTop = 506;
    fireEvent.click(steps.getByRole("button", { name: "4. 작화 적용" }));
    expect(outer.scrollTop).toBe(0);
    const assistant = screen.getByTestId("studio-bg3d-scene-assistant");
    expect(assistant.dataset.sheetState).toBe("half");
    fireEvent.click(screen.getByRole("button", { name: "도구 패널 접기" }));
    expect(assistant.dataset.sheetState).toBe("peek");
  });

  it.each(["half", "full"] as const)("views the crop and restores %s insert settings, focus, and scroll", (sheet) => {
    const { container, host, assistant } = openFinish({ ltExportAspectRatio: 16 / 9 });
    if (sheet === "full") fireEvent.click(screen.getByRole("button", { name: "도구 패널 펼치기" }));
    expect(assistant.dataset.sheetState).toBe(sheet);

    const scrollArea = container.querySelector(".scene-assistant__panel-scroll");
    if (!(scrollArea instanceof HTMLElement)) throw new Error("Expected the assistant settings scroll area");
    const tone = screen.getByRole("button", { name: /톤 배경/ });
    fireEvent.click(tone);
    scrollArea.scrollTop = 160;
    const preview = screen.getByRole("button", { name: "컷 범위 보기" });
    preview.focus();
    fireEvent.click(preview);

    const restore = screen.getByRole("button", { name: "삽입 설정 열기" });
    expect(assistant.dataset.sheetState).toBe("peek");
    expect(restore.textContent).toBe("삽입 설정 열기");
    expect(document.activeElement).toBe(restore);
    scrollArea.scrollTop = 0;
    fireEvent.click(restore);

    const aspect = screen.getByRole("combobox", { name: "삽입 비율" });
    expect(assistant.dataset.sheetState).toBe(sheet);
    expect(document.activeElement).toBe(aspect);
    expect(scrollArea.scrollTop).toBe(160);
    expect(aspect).toHaveProperty("value", "16-9");
    expect(tone.getAttribute("aria-pressed")).toBe("true");
    expect(host.updateLtExportAspectRatio).not.toHaveBeenCalled();
    expect(host.handleInsert).not.toHaveBeenCalled();
  });

  it.each([true, false])("컷 범위 확인 중 적용에 실패하면 모바일에서만 설정을 열고 경고로 이동한다 (모바일 %s)", (mobile) => {
    if (mobile) mockNarrowScreen();
    const { host, assistant, rerender } = openFinish({ ltExportAspectRatio: 16 / 9 });
    const report = (error: string, isCapturing = false) =>
      rerender(<StudioBg3dSceneAssistantWorkspace h={{ ...host, isCapturing, error }} onOpenProfessional={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "컷 범위 보기" }));
    const apply = screen.getByRole("button", { name: "현재 컷에 적용" });
    apply.focus();
    report("삽입 전 일시 경고");
    expect(document.activeElement).toBe(apply);
    fireEvent.click(apply);
    if (mobile) report("캡처 중 일시 경고", true);
    expect(assistant.dataset.sheetState).toBe("peek");
    report("원고에 넣지 못했어요.");
    expect(assistant.dataset.sheetState).toBe(mobile ? "half" : "peek");
    expect(document.activeElement).toBe(mobile ? screen.getByRole("alert") : apply);
    fireEvent.click(apply);
    expect(host.handleInsert).toHaveBeenCalledTimes(2);
  });

  it.each([
    [1.2, "custom", "1.20:1"],
    [4 / 5, "4-5", "4:5"],
  ] as const)("shows stored aspect %s without rewriting the reopened scene", (ltExportAspectRatio, id, label) => {
    const { host } = openFinish({ operation: "update", ltExportAspectRatio });
    const aspect = screen.getByRole("combobox", { name: "삽입 비율" });
    expect(aspect).toHaveProperty("value", id);
    expect(within(aspect).getByRole("option", { name: label })).toHaveProperty("selected", true);
    expect(host.updateLtExportAspectRatio).not.toHaveBeenCalled();
    expect(host.handleInsert).not.toHaveBeenCalled();
  });

  it("localizes the aspect field and its hint when the app language changes", () => {
    const { lang, setLang } = useI18n.getState();
    openFinish();
    try {
      act(() => setLang("en"));
      const aspect = screen.getByRole("combobox", { name: "Insert aspect ratio" });
      expect(within(aspect).getByRole("option", { name: "Fit to view" })).toHaveProperty("selected", true);
      expect(screen.getByText("Uses the full 3D view, so the insert ratio follows the view size.")).toBeTruthy();
      fireEvent.click(screen.getByRole("button", { name: "View crop" }));
      expect(document.activeElement).toBe(screen.getByRole("button", { name: "Open insert settings" }));
    } finally {
      act(() => setLang(lang));
    }
  });

  it("가져온 6패스의 수신 문서 제한을 적용 버튼 앞에 표시하고 캡처를 시작하지 않는다", () => {
    const { host } = openFinish({ sixPassLtInsertUnavailableReason: "이 원고는 6패스 분리 출력을 지원하지 않아요." });
    expect(screen.getByRole("alert").textContent).toContain("6패스 분리 출력을 지원하지 않아요");
    const aspect = screen.getByRole("combobox", { name: "삽입 비율" });
    expect(aspect).toHaveProperty("disabled", true);
    fireEvent.change(aspect, { target: { value: "16-9" } });
    expect(host.updateLtExportAspectRatio).not.toHaveBeenCalled();
    const apply = screen.getByRole("button", { name: "현재 컷에 적용" });
    expect(apply).toHaveProperty("disabled", true);
    fireEvent.click(apply);
    expect(host.handleInsert).not.toHaveBeenCalled();
  });

  it("opens the professional workspace only as an explicit progressive disclosure", () => {
    const openProfessional = vi.fn();
    const host = createHost({ primitives: [{ id: "base" }] });
    render(<StudioBg3dSceneAssistantWorkspace h={host} onOpenProfessional={openProfessional} />);
    fireEvent.click(screen.getByRole("button", { name: /^장면 템플릿$/u }));
    expect(host.setActivePanelTab).toHaveBeenCalledWith("templates");
    expect(openProfessional).toHaveBeenCalledOnce();
    expect(openProfessional).toHaveBeenCalledWith("templates");
  });

  it("한국어 번들 배경 전체를 간편 모드에서 찾아 원본을 배치한다", async () => {
    const modelLibrary = copyStudioBg3dBundledEnvironmentLibraryEntries();
    const host = createHost({ modelLibrary });
    render(<StudioBg3dSceneAssistantWorkspace h={host} onOpenProfessional={vi.fn()} />);
    const grid = within(screen.getByTestId("scene-assistant-env-asset-grid"));
    expect(grid.getAllByRole("button")).toHaveLength(8);
    expect(grid.getByText("웹툰 한강 공원 쉼터")).toBeTruthy();
    expect(grid.queryByText("구도용 모형")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /배경 더 보기/ }));
    expect(grid.getAllByRole("button")).toHaveLength(16);
    const search = screen.getByRole("searchbox", { name: "배경 모델 검색" });
    fireEvent.change(search, { target: { value: "존재하지 않는 배경" } });
    expect(screen.getByText("검색한 배경이 없어요.")).toBeTruthy();
    fireEvent.change(search, { target: { value: "가구 클러스터" } });
    expect(grid.getByRole("button", { name: /원룸 가구 클러스터/u, description: "소형 세트 · 침대 옆 러그" })).toBeTruthy();
    fireEvent.change(search, { target: { value: "HARBOR 선체" } });
    const shipyard = modelLibrary.find(item => item.name === "항구 목선 수리소");
    expect(shipyard).toBeDefined();
    fireEvent.click(grid.getByRole("button", { name: /항구 목선 수리소/ }));
    expect(host.addCustomModelToScene).toHaveBeenCalledWith(shipyard?.id);
    await waitFor(() => expect(screen.getByTestId("studio-bg3d-scene-assistant").getAttribute("data-step")).toBe("arrange"));
  });

  it("소품이 비었을 때 전체 라이브러리에서 에셋 탭을 연다", () => {
    const host = createHost();
    const open = vi.fn();
    render(<StudioBg3dSceneAssistantWorkspace h={host} onOpenProfessional={open} />);
    fireEvent.click(screen.getByRole("button", { name: /^놓을 것/ }));
    fireEvent.click(screen.getByRole("button", { name: /^소품$/ }));
    fireEvent.click(screen.getByRole("button", { name: "전체 라이브러리 열기" }));
    expect(host.setActivePanelTab).toHaveBeenCalledWith("models");
    expect(host.setModelsPanelActivated).toHaveBeenCalledWith(true);
    expect(open).toHaveBeenCalledOnce();
    expect(open).toHaveBeenCalledWith("models");
  });

  it("인물 작업 중에도 구도와 작화 단계의 정밀 버튼은 카메라와 선화 탭을 바로 연다", () => {
    const open = vi.fn();
    const changeTab = vi.fn();
    const host = createHost({ primitives: [{ id: "base" }], handlePanelTabChange: changeTab });
    render(<StudioBg3dSceneAssistantWorkspace h={host} onOpenProfessional={open} />);
    const steps = within(screen.getByRole("navigation", { name: "장면 제작 단계" }));
    fireEvent.click(steps.getByRole("button", { name: "1. 장면 고르기" }));
    fireEvent.click(screen.getByRole("button", { name: /인물·포즈/ }));
    fireEvent.click(screen.getByRole("button", { name: "모델 라이브러리" }));
    expect(changeTab).toHaveBeenLastCalledWith("models");
    expect(open).toHaveBeenLastCalledWith("models");
    fireEvent.click(steps.getByRole("button", { name: "3. 구도 잡기" }));
    fireEvent.click(screen.getByRole("button", { name: "카메라 세부 조정" }));
    expect(changeTab).toHaveBeenLastCalledWith("view");
    expect(host.setViewEditorSection).toHaveBeenCalledWith("camera");
    expect(open).toHaveBeenLastCalledWith("view");
    fireEvent.click(steps.getByRole("button", { name: "4. 작화 적용" }));
    fireEvent.click(screen.getByRole("button", { name: "선화 세부 조정" }));
    expect(changeTab).toHaveBeenLastCalledWith("lt");
    expect(host.setLtEditorSection).toHaveBeenCalledWith("line");
    expect(open).toHaveBeenLastCalledWith("lt");
    expect(host.setActivePanelTab).not.toHaveBeenCalled();
  });

  it("모델 준비가 거절되면 선택 화면에서 같은 배경을 다시 시도할 수 있다", async () => {
    let finish!: (prepared: boolean) => void;
    const add = vi.fn().mockImplementationOnce(() => new Promise<boolean>(resolve => { finish = resolve; })).mockResolvedValue(true);
    const host = createHost({ modelLibrary: [{ id: "room", name: "테스트 공간", thumbnail: null, canUse: true }], addCustomModelToScene: add });
    render(<StudioBg3dSceneAssistantWorkspace h={host} onOpenProfessional={vi.fn()} />);
    const card = screen.getByRole("button", { name: /테스트 공간/ });
    fireEvent.click(card);
    expect(card).toHaveProperty("disabled", true);
    expect(screen.getByText("테스트 공간 배치 준비 중…")).toBeTruthy();
    finish(false);
    await waitFor(() => expect(card).toHaveProperty("disabled", false));
    expect(screen.getByTestId("studio-bg3d-scene-assistant").getAttribute("data-step")).toBe("choose");
    fireEvent.click(card);
    await waitFor(() => expect(screen.getByTestId("studio-bg3d-scene-assistant").getAttribute("data-step")).toBe("arrange"));
  });

  it("surfaces environment-classified 3D models in the background goal step and adds them on click", async () => {
    const host = createHost({
      modelLibrary: [
        {
          id: "tripo3d-bg-webtoon-palace-courtyard-v1",
          name: "로판 황실 중정 가든 세트",
          thumbnail: null,
          canUse: true,
        },
      ],
      genericModelClassifications: new Map([
        ["tripo3d-bg-webtoon-palace-courtyard-v1", "environment"],
      ]),
    });
    render(<StudioBg3dSceneAssistantWorkspace h={host} onOpenProfessional={vi.fn()} />);

    expect(screen.getByText("준비된 3D 환경 모델")).toBeDefined();
    fireEvent.click(screen.getByRole("button", { name: /로판 황실 중정 가든 세트/ }));
    expect(host.addCustomModelToScene).toHaveBeenCalledWith(
      "tripo3d-bg-webtoon-palace-courtyard-v1",
    );
    await waitFor(() => expect(screen.getByTestId("studio-bg3d-scene-assistant").getAttribute("data-step")).toBe("arrange"));
  });

  it("distinguishes engine error from active restoration so blocked hosts do not spin infinitely", () => {
    const onPreferenceChange = vi.fn();
    const onReturnTo2d = vi.fn();
    const host = createHost({
      isRestoringScene: true,
      readinessState: {
        phase: "error",
        stage: "engine-unavailable",
        selectedEngine: "webgl2",
        activeEngine: null,
        badgeLabelKo: "WebGL2 사용 불가",
        badgeLabelEn: "WebGL2 unavailable",
        detailKo: "이 기기나 브라우저에서 WebGL2를 사용할 수 없어요.",
        detailEn: "WebGL2 is unavailable on this device.",
      },
      engineRuntime: {
        preference: "webgl2",
        setPreference: onPreferenceChange,
      },
      resourceRecovery: {
        lowQualityActive: false,
        reopenLowQuality: vi.fn(),
        returnTo2d: onReturnTo2d,
      },
    });
    render(<StudioBg3dSceneAssistantWorkspace h={host} onOpenProfessional={vi.fn()} />);

    const assistant = screen.getByTestId("studio-bg3d-scene-assistant");
    expect(assistant.getAttribute("data-assistant-readiness")).toBe("error");
    expect(assistant.getAttribute("data-assistant-restoring")).toBeNull();
    expect(screen.getByTestId("studio-bg3d-assistant-error").textContent)
      .toContain("WebGL2 사용 불가");

    fireEvent.click(screen.getByTestId("studio-bg3d-assistant-recovery-webgl2"));
    expect(onPreferenceChange).toHaveBeenCalledWith("webgl2");

    fireEvent.click(screen.getByTestId("studio-bg3d-assistant-recovery-return-2d"));
    expect(onReturnTo2d).toHaveBeenCalledOnce();
  });

  it("auto-selects mobile -mobile.glb and displays savings badge for hero-v1 scenes on mobile viewport", async () => {
    const originalWidth = window.innerWidth;
    Object.defineProperty(window, "innerWidth", { value: 390, configurable: true });
    try {
      const modelLibrary = copyStudioBg3dBundledEnvironmentLibraryEntries();
      const host = createHost({ modelLibrary });
      render(<StudioBg3dSceneAssistantWorkspace h={host} onOpenProfessional={vi.fn()} />);

      const grid = within(screen.getByTestId("scene-assistant-env-asset-grid"));
      const apartmentButton = grid.getByRole("button", { name: /한국 현대 원룸·아파트 거실/u });
      expect(apartmentButton.getAttribute("data-bg3d-delivery-tier")).toBe("mobile");
      expect(apartmentButton.getAttribute("data-bg3d-delivery-url")).toBe(
        "/assets/3d/environments/hero-v1/kr_modern_apartment_living-mobile.glb",
      );
      // 재질을 복원한 데스크톱 원본 5,759,080바이트에서 모바일 2,730,404바이트로 줄어든다.
      expect(apartmentButton.getAttribute("data-bg3d-saved-bytes")).toBe("3028676");
      expect(within(apartmentButton).getByText("모바일 경량 -52.6% (2.9 MB 절감)")).toBeDefined();

      fireEvent.click(apartmentButton);
      expect(host.addCustomModelToScene).toHaveBeenCalledWith(
        "ts-bg3d-hero-v1-kr_modern_apartment_living-mobile",
      );
      await waitFor(() =>
        expect(screen.getByTestId("studio-bg3d-scene-assistant").getAttribute("data-step")).toBe("arrange"),
      );
    } finally {
      Object.defineProperty(window, "innerWidth", { value: originalWidth, configurable: true });
    }
  });
});

it("간편 구도에서 거리 조명을 적용해도 인물 배치와 하늘은 바꾸지 않는다", () => {
  const scene = DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT;
  const current = { assetId: null, source: "procedural" as const, rotationDegrees: 35, intensity: 1.1, useAsBackground: false };
  const host = createHost({
    primitives: [{ id: "street" }],
    sceneBaseDocument: { ...scene, lighting: { ...scene.lighting, environment: current } },
    updateLightingSettings: vi.fn(), updateBackgroundSettings: vi.fn(), finishLtDocumentGesture: vi.fn(),
  });
  render(<StudioBg3dSceneAssistantWorkspace h={host} onOpenProfessional={vi.fn()} />);
  fireEvent.click(screen.getByRole("button", { name: "3. 구도 잡기" }));
  fireEvent.click(screen.getByTestId("bg3d-hdri-map-cobblestone-street-night"));
  const chosen = { ...current, source: "hdri" as const, assetId: "cobblestone-street-night" as const };
  expect(host.updateLightingSettings).toHaveBeenCalledExactlyOnceWith({ environment: chosen });
  expect(host.finishLtDocumentGesture).toHaveBeenCalledOnce();
  expect(host.updateBackgroundSettings).not.toHaveBeenCalled();
  expect(host.applyCameraPreset).not.toHaveBeenCalled();
  expect(host.setTransformMode).not.toHaveBeenCalled();
  const next = { ...scene, lighting: { ...scene.lighting, environment: chosen } };
  expect(readAssistantHostSnapshot({ ...host, sceneBaseDocument: next })).not.toBe(readAssistantHostSnapshot(host));
});
