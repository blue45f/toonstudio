// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { createElement, createRef, useState, type PropsWithChildren, type ReactNode } from "react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { StoryThreeDBlockingStrip } from "../planning/story-beats/StoryThreeDBlockingStrip";
import { StudioBg3dAssistantReadinessBanner } from "./StudioBg3dAssistantReadinessBanner";
import { StudioBg3dInsertTask } from "./studio-bg3d-insert-task";
import { StudioBg3dEditorModal } from "./StudioBg3dEditorModal";
import { createCameraNavigationFixture } from "./studio-bg3d-camera-navigation.test-fixture";
import { sameStudioBg3dNavigationView } from "./studio-bg3d-camera-navigation-history";
import { deriveStudioBg3dReadinessState } from "./studio-bg3d-readiness-state";
import { STUDIO_BG3D_WEBGL_RECOVERY_EVENT } from "./studio-bg3d-webgl-context-recovery";
import { StudioBg3dProductionPassSelector } from "./StudioBg3dProductionPassSelector";
import { StudioBg3dProSuiteRuntimeContext, type StudioBg3dProductionBatchRuntime, type StudioBg3dProSuiteRuntimeValue } from "./studio-bg3d-suite-runtime-context";
import { DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT } from "./studio-bg3d-scene-document";
import type { StudioBg3dOutputPreviewPorts } from "./studio-bg3d-output-preview";
import { STUDIO_BG3D_SHOT_BATCH_PASS_LABELS } from "./studio-bg3d-shot-batch-pass-catalog";

import type { StudioBg3dEditorModalHost } from "./StudioBg3dEditorModal";
import type { StudioBg3dCameraSettings } from "./studio-bg3d-scene-document-types";
import type { StudioBg3dSceneOutlinerController } from "./studio-bg3d-scene-outliner-controller";
import type { StudioBg3dShotBatchProgress } from "./studio-bg3d-shot-batch-export-run";

vi.mock("./studio-bg3d-editor-runtime-bindings", () => ({}));
vi.mock("./StudioBg3dEditorViewport", () => ({ StudioBg3dEditorViewport: () => <canvas data-testid="shared-viewport-canvas" /> }));
vi.mock("./StudioBg3dEditorSidebar", () => ({ StudioBg3dEditorSidebar: () => null }));
vi.mock("../scene-3d/core-runtime/StudioScene3dBg3dCutPanel", () => ({
  StudioScene3dBg3dCutPanel: ({ host }: { host: StudioBg3dEditorModalHost }) => <div data-testid="pinned-cut-host" data-open={host.open} />,
}));
vi.mock("./StudioBg3dSceneAssistantWorkspace", () => ({
  StudioBg3dSceneAssistantWorkspace: ({ viewport, h, onOpenProfessional }: {
    viewport: ReactNode;
    h: StudioBg3dEditorModalHost;
    onOpenProfessional: (tab: "models") => void;
  }) => (
    <div data-testid="mock-scene-assistant">
      {viewport}<input aria-label="장면 검색" />{h.captureTestChildren as ReactNode}
      <button type="button" onClick={() => onOpenProfessional("models")}>모델 라이브러리</button>
    </div>
  ),
}));
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); });

function emptyOutlinerController(): StudioBg3dSceneOutlinerController {
  return {
    query: "",
    items: [],
    filteredItems: [],
    hierarchy: {
      roots: [],
      childrenByParent: new Map(),
      parentById: new Map(),
      repairedOrphans: 0,
      repairedSelfParents: 0,
      repairedCycles: 0,
    },
    selectedIds: new Set(),
    setQuery: vi.fn(),
    select: vi.fn(),
    rename: vi.fn(),
    toggleVisibility: vi.fn(),
    toggleLock: vi.fn(),
    duplicate: vi.fn(),
    remove: vi.fn(),
  };
}

function host(
  overrides: Partial<StudioBg3dEditorModalHost> = {},
): StudioBg3dEditorModalHost {
  return {
    Boxes: () => null,
    X: () => null,
    CONTROL_BUTTON: "control",
    ICON_BUTTON: "icon-control",
    cx: (...parts: string[]) => parts.join(" "),
    open: true,
    webXrRendererLifetimeRetained: false,
    modalDialogRef: createRef<HTMLDivElement>(),
    isBatchRenderingShots: false,
    shotBatchProgress: null,
    shotBatchAbortRef: createRef<AbortController>(),
    isCapturing: false,
    deletingModelId: null,
    webXrSessionState: { status: "idle" },
    requestUserClose: vi.fn(),
    outlinerController: emptyOutlinerController(),
    ...overrides,
  };
}

// 실제 정밀 작업실의 내부 링크가 사용하는 라우터를 모든 render/rerender에 유지한다.
function StudioRouterContext({ children }: PropsWithChildren) {
  return <MemoryRouter initialEntries={["/studio/bg3d"]}>{children}</MemoryRouter>;
}

function renderModal(h: StudioBg3dEditorModalHost) {
  return render(createElement(StudioBg3dEditorModal, { h }), { wrapper: StudioRouterContext });
}

describe("BG3D modal compositor boundary", () => {
  it("간편 화면에서 회전한 시점만 왕복하고 장면 실행 취소와 선택을 유지한다", () => {
    const f = createCameraNavigationFixture();
    f.controller.connect(f.owner);
    f.frames();
    const before = f.read();
    const h = host({
      cameraNavigation: f.navigation, primitives: [{ id: "desk" }], selectedIds: new Set(["desk"]),
      doUndo: vi.fn(), doRedo: vi.fn(), setSelectedIds: vi.fn(),
    });
    const mounted = renderModal(h);
    const back = screen.getByRole("button", { name: "이전 시점" });
    const forward = screen.getByRole("button", { name: "다음 시점" });
    expect(back.getAttribute("aria-disabled")).toBe("true");
    act(() => {
      f.controller.beginGesture();
      f.apply({ ...before, position: [5, 4, 7] });
      f.controller.endGesture();
      f.frames(100);
    });
    const moved = f.read();
    expect(back.getAttribute("aria-disabled")).toBe("false");
    act(() => back.focus());
    fireEvent.click(back);
    expect(f.controller.getSnapshot()).toMatchObject({ restoring: true, index: 1 });
    expect(document.activeElement).toBe(back);
    fireEvent.click(back);
    expect(f.finish).toHaveBeenCalledTimes(1);
    act(() => f.frames(performance.now()));
    expect(sameStudioBg3dNavigationView(f.read(), before)).toBe(true);
    expect(forward.getAttribute("aria-disabled")).toBe("false");
    fireEvent.click(forward);
    act(() => f.frames(performance.now()));
    expect(sameStudioBg3dNavigationView(f.read(), moved)).toBe(true);
    expect(f.controller.getSnapshot()).toMatchObject({ restoring: false, index: 1, count: 2 });
    expect(h.doUndo).not.toHaveBeenCalled();
    expect(h.doRedo).not.toHaveBeenCalled();
    expect(h.setSelectedIds).not.toHaveBeenCalled();
    mounted.unmount();
    f.dispose();
  });

  it("잠금·배치·사진 촬영 중이나 컷이 바뀐 직후에는 이전 시점을 적용하지 않는다", () => {
    const f = createCameraNavigationFixture();
    f.controller.connect(f.owner);
    f.frames();
    f.apply({ ...f.read(), position: [-5, 3, 5] });
    f.frames(100);
    const moved = f.read();
    const captureInFlightRef = { current: false };
    const h = host({ cameraNavigation: f.navigation, primitives: [{ id: "desk" }], captureInFlightRef });
    const mounted = renderModal(h);
    const back = screen.getByRole("button", { name: "이전 시점" });
    // 렌더와 실제 클릭 사이에 촬영이 시작될 수 있다.
    captureInFlightRef.current = true;
    fireEvent.click(back);
    captureInFlightRef.current = false;
    for (const block of [
      { cameraFrameLocked: true }, { isTransforming: true }, { placementSession: { phase: "preview" } },
      { isCapturing: true }, { renderingThumbnail: true },
      { sceneBaseDocument: { ...DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT, activeShotId: "elsewhere" } },
    ]) {
      mounted.rerender(<StudioBg3dEditorModal h={{ ...h, ...block }} />);
      expect(back.getAttribute("aria-disabled")).toBe("true");
      fireEvent.click(back);
    }
    mounted.rerender(<StudioBg3dEditorModal h={h} />);
    expect(back.getAttribute("aria-disabled")).toBe("false");
    act(() => {
      f.setShotScope({ activeShotId: "elsewhere", shots: [{ id: "elsewhere" }] });
      fireEvent.click(back);
    });
    expect(f.finish).not.toHaveBeenCalled();
    expect(sameStudioBg3dNavigationView(f.read(), moved)).toBe(true);
    expect(f.controller.getSnapshot()).toMatchObject({ activeShotId: "elsewhere", canBack: false });
    mounted.unmount();
    f.dispose();
  });

  it("유효한 스토리 컷만 카메라 세부 탭으로 열고 통합 화면으로 돌아갈 수 있다", () => {
    const href = window.location.href;
    try {
      window.history.replaceState(null, "", "/studio/bg3d#story-cues-v1=999999999");
      const invalid = renderModal(host());
      expect(screen.getByTestId("mock-scene-assistant")).toBeDefined();
      invalid.unmount();
      window.history.replaceState(null, "", "/studio/bg3d#story-cues-v1=220121241");
      renderModal(host());
      expect(screen.getByRole("dialog", { name: "정밀 3D 편집" })).toBeDefined();
      fireEvent.click(screen.getByTestId("unified-stage-return-streamlined-btn"));
      expect(screen.getByTestId("unified-inspector-stage-shot").getAttribute("aria-pressed")).toBe("true");
    } finally {
      window.history.replaceState(null, "", href);
    }
  });

  it("콘티 링크는 기본 모드를 유지하고 적용을 누른 시점의 카메라를 렌즈 명령으로 갱신한다", () => {
    const source = render(
      <StoryThreeDBlockingStrip activeCut={null} actorALabel="주인공" actorBLabel="친구" onApplyBlocking={vi.fn()} />,
    );
    fireEvent.change(screen.getByTestId("story-3d-focal-slider"), { target: { value: "24" } });
    fireEvent.change(screen.getByTestId("story-3d-azimuth-slider"), { target: { value: "0" } });
    fireEvent.change(screen.getByTestId("story-3d-elevation-slider"), { target: { value: "30" } });
    const href = screen.getByTestId("story-handoff-bg3d-link").getAttribute("href");
    expect(href).not.toBeNull();
    const url = new URL(href ?? "", window.location.origin);
    expect(url.pathname).toBe("/studio/bg3d");
    expect(Object.fromEntries(url.searchParams)).toEqual({
      focalMm: "24", azimuth: "0", elevation: "30", room: "none",
    });
    source.unmount();

    let live: StudioBg3dCameraSettings = { target: [0, 0, 0], position: [0, 0, 1], fovDegrees: 45 };
    const updateCameraLens = vi.fn((patch: (view: StudioBg3dCameraSettings) => Partial<StudioBg3dCameraSettings>) => {
      live = { ...live, ...patch(live) };
      return true;
    });
    render(
      <MemoryRouter initialEntries={[href ?? "/studio/bg3d"]}>
        <StudioBg3dEditorModal h={host({ updateCameraLens })} />
      </MemoryRouter>,
    );
    expect(screen.getByRole("dialog", { name: "장면 도우미" }).dataset.studioBg3dExperience).toBe("simple");
    expect(updateCameraLens).not.toHaveBeenCalled();
    live = { ...live, target: [1, 2, 3], position: [11, 2, 3] };
    fireEvent.click(screen.getByRole("button", { name: "콘티 카메라 적용" }));
    expect(updateCameraLens).toHaveBeenCalledTimes(1);
    expect(live.target).toEqual([1, 2, 3]);
    expect(live.position[0]).toBeCloseTo(1);
    expect(live.position[1]).toBeCloseTo(7);
    expect(live.position[2]).toBeCloseTo(11.660254);
    expect(live.fovDegrees).toBeCloseTo(53.130102);
    expect(screen.getByText("콘티 카메라를 적용했어요.")).toBeDefined();
  });

  it("3D 구도 인계 링크는 허용되지 않은 공간 프리셋과 특수 컷 제목을 안전하게 정규화·인코딩한다", () => {
    render(
      <StoryThreeDBlockingStrip
        activeCut={{
          id: "cut-xss-guard",
          orderIndex: 0,
          sceneTitle: "1컷&evil=<script>alert(1)</script>",
          actionSummary: "테스트 장면",
          cameraShot: "바스트",
          cameraSide: "left",
          framingPreset: "bust",
          locationName: "복도",
          emotionBeat: "긴장",
          tensionScore: 50,
          effectLine: "none",
          sfxText: "",
          dialogues: [],
          referencedAssetIds: [],
          bubblesApplied: false,
          panelBorderEnabled: true,
          panelBorderWidthPx: 2,
          renderReady: false,
          compositionBrief: "테스트 구도",
          blocking3d: {
            actors: [
              { id: "actor-a", labelKo: "주인공", x: 118, z: 74 },
              { id: "actor-b", labelKo: "친구", x: 242, z: 74 },
            ],
            cameraAzimuthDeg: 999,
            cameraElevationDeg: Number.NaN,
            focalLengthMm: -10,
            roomPreset: "corridor&evil=javascript:alert(1)" as never,
            hiddenSurfaces: [],
          },
        }}
        actorALabel="주인공"
        actorBLabel="친구"
        onApplyBlocking={vi.fn()}
      />,
    );

    const bg3dHref = screen.getByTestId("story-handoff-bg3d-link").getAttribute("href");
    expect(bg3dHref).toBe("/studio/bg3d?focalMm=24&azimuth=160&elevation=-30&room=none");

    fireEvent.change(screen.getByTestId("story-3d-room-preset"), {
      target: { value: "javascript:alert(1)" },
    });
    expect(screen.getByTestId("story-handoff-bg3d-link").getAttribute("href")).toBe(
      "/studio/bg3d?focalMm=24&azimuth=160&elevation=-30&room=none",
    );

    const poserHref = screen.getByTestId("story-handoff-poser-link").getAttribute("href") ?? "";
    expect(poserHref.startsWith("/studio/poser?")).toBe(true);
    expect(poserHref).not.toContain("<script>");
    const poserUrl = new URL(poserHref, window.location.origin);
    expect(poserUrl.pathname).toBe("/studio/poser");
    expect(poserUrl.searchParams.get("evil")).toBeNull();
    expect(poserUrl.searchParams.get("cut")).toBe("1컷&evil=<script>alert(1)</script>");
  });

  it("uses a dense readable scrim rather than sampling the underlying full-screen GPU canvas", () => {
    renderModal(host());
    const dialog = screen.getByRole("dialog", { name: "장면 도우미" });
    expect(dialog.className).toContain("bg-scrim/95");
    expect(dialog.className).not.toContain("backdrop-blur");
    expect(dialog.getAttribute("aria-modal")).toBe("true");
    expect(dialog.getAttribute("tabindex")).toBe("-1");
  });

  it("opens in simple mode and keeps the professional workspace one click away", () => {
    renderModal(host());
    const dialog = screen.getByRole("dialog", { name: "장면 도우미" });
    expect(dialog.getAttribute("data-studio-bg3d-experience")).toBe("simple");
    expect(dialog.getAttribute("data-studio-bg3d-workspace")).toBe("scene-assistant-v1");
    expect(screen.getByTestId("mock-scene-assistant")).toBeDefined();
    // 간편 화면에는 지금 있는 자리를 가리키는 단추를 두지 않고 정밀 편집으로 가는 단추만 둔다.
    expect(screen.queryByRole("button", { name: /간편/ })).toBeNull();
    expect(screen.getByRole("button", { name: /정밀/ }).getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(screen.getByRole("button", { name: /정밀/ }));
    expect(dialog.getAttribute("data-studio-bg3d-experience")).toBe("pro");
    expect(dialog.getAttribute("data-studio-bg3d-workspace")).toBe("professional-v2");
    expect(screen.getByRole("dialog", { name: "정밀 3D 편집" })).toBeDefined();
    expect(screen.getByRole("button", { name: /정밀/ }).getAttribute("aria-pressed")).toBe("true");
  });

  it("간편의 모델 라이브러리로 전체 속성을 바로 열고 같은 장면의 인물 단계로 돌아간다", () => {
    renderModal(host());
    const canvas = screen.getByTestId("shared-viewport-canvas");
    fireEvent.click(screen.getByRole("button", { name: "모델 라이브러리" }));
    expect(document.querySelector("[data-bg3d-professional-viewport]")?.contains(canvas)).toBe(true);
    fireEvent.click(screen.getByTestId("unified-stage-return-streamlined-btn"));
    expect(screen.getByTestId("unified-inspector-stage-pose").getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: /간편/ }));
    fireEvent.click(screen.getByRole("button", { name: /정밀/ }));
    expect(screen.queryByTestId("unified-stage-return-streamlined-btn")).toBeNull();
    expect(screen.getByTestId("shared-viewport-canvas")).toBe(canvas);
  });

  it("연출 도구의 상체 프리셋은 선택 인물의 관절만 갱신하고 선화와 조명은 건드리지 않는다", async () => {
    const actor = { id: "lead", modelId: "webtoon-seoyun", name: "서윤 1" };
    const updateCustomModelPose = vi.fn((_id: string, apply: (current: { joints: [] }) => void) => {
      apply({ joints: [] });
      return true;
    });
    const updateLightingSettings = vi.fn();
    const updateLtLineSettings = vi.fn();
    renderModal(host({
      defaultExperienceMode: "pro", selectedCustomModel: actor, selectedIds: new Set([actor.id]),
      customModels: [actor], updateCustomModelPose, updateLightingSettings, updateLtLineSettings,
      selectedModelJoints: [{ key: "body", name: "J_Bip_C_Spine" }, { key: "face", name: "J_Bip_C_Head" }],
    }));
    fireEvent.click(screen.getByTestId("studio-bg3d-pro-staging-btn"));
    await act(() => vi.dynamicImportSettled());
    const available = await screen.findByTestId("bg3d-pro-pose-tpl-window-lean");
    const preview = screen.getByTestId("bg3d-pro-pose-tpl-dialogue-confront");
    expect(preview.textContent).toContain("미리보기");
    fireEvent.click(preview);
    expect(updateCustomModelPose).not.toHaveBeenCalled();
    fireEvent.click(available);
    expect(screen.getByTestId("bg3d-pro-pose-readout").textContent).toContain("서윤 1");
    expect(updateCustomModelPose).toHaveBeenCalledExactlyOnceWith(actor.id, expect.any(Function));
    expect(updateLightingSettings).not.toHaveBeenCalled();
    expect(updateLtLineSettings).not.toHaveBeenCalled();
  });

  it("간편·정밀 왕복은 같은 캔버스를 이동하고 편집기를 닫으면 제거한다", () => {
    const view = renderModal(host());
    const canvas = screen.getByTestId("shared-viewport-canvas");
    expect(screen.getByTestId("mock-scene-assistant").contains(canvas)).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: /정밀/ }));
    expect(document.querySelector("[data-bg3d-professional-viewport]")?.contains(canvas)).toBe(true);
    expect(screen.getByTestId("pinned-cut-host").dataset.open).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: /간편/ }));
    expect(screen.getByTestId("mock-scene-assistant").contains(canvas)).toBe(true);
    expect(screen.getAllByTestId("shared-viewport-canvas")).toHaveLength(1);
    view.unmount();
    expect(canvas.isConnected).toBe(false);
  });

  it("keeps the keyboard-focusable close action and its original dismissal handler", () => {
    const h = host();
    renderModal(h);
    const close = screen.getByRole("button", { name: /^닫기$/ });
    expect(close.getAttribute("data-bg3d-initial-focus")).toBe("true");
    fireEvent.click(close);
    expect(h.requestUserClose).toHaveBeenCalledOnce();
  });

  it.each(["헤더", "가이드"] as const)("%s 모델링 링크는 현재 장면 닫기에 동의한 뒤에만 이동한다", async source => {
    const close = vi.fn<() => Promise<true | void>>().mockResolvedValueOnce(undefined).mockResolvedValueOnce(true);
    function Workspace() {
      const [open, setOpen] = useState(true);
      const requestUserClose = async (): Promise<true | void> => {
        const closed = await close();
        if (closed) setOpen(false);
        return closed;
      };
      return <>
        {open && <StudioBg3dEditorModal h={host({ requestUserClose })} />}
        <output data-testid="current-path">{useLocation().pathname}</output>
      </>;
    }
    render(<StudioRouterContext><Workspace /></StudioRouterContext>);
    if (source === "가이드") {
      fireEvent.click(screen.getByLabelText("편집기 메뉴"));
      fireEvent.click(screen.getByTestId("bg3d-motion-guide-toggle"));
    }
    const link = source === "헤더" ? screen.getByTestId("bg3d-open-hybrid-dcc-link")
      : document.querySelector("#bg3d-motion-guide-region a");
    if (!link) throw new Error("정밀 모델링 링크가 필요해요.");
    expect(link.getAttribute("href")).toBe("/studio/3d/dcc/model");
    const path = () => screen.getByTestId("current-path").textContent;
    await act(async () => { fireEvent.click(link); });
    expect(path()).toBe("/studio/bg3d");
    expect(close).toHaveBeenCalledOnce();
    expect(screen.getByTestId("studio-bg3d-dialog")).toBeDefined();
    await act(async () => { fireEvent.click(link); });
    expect(path()).toBe("/studio/3d/dcc/model");
    expect(close).toHaveBeenCalledTimes(2);
    expect(screen.queryByTestId("studio-bg3d-dialog")).toBeNull();
  });

  it("라우터 없이 띄운 편집기도 취소한 모델링 링크의 기본 이동을 막는다", async () => {
    const h = host({ requestUserClose: vi.fn(async () => undefined) });
    render(<StudioBg3dEditorModal h={h} />);
    const link = screen.getByTestId("bg3d-open-hybrid-dcc-link");
    expect(link.tagName).toBe("A");
    await act(async () => { expect(fireEvent.click(link)).toBe(false); });
    expect(h.requestUserClose).toHaveBeenCalledOnce();
  });

  it("다른 탭이나 창으로 여는 클릭과 드래그는 작업을 닫거나 브라우저 동작을 막지 않는다", () => {
    const h = host();
    renderModal(h);
    const link = screen.getByTestId("bg3d-open-hybrid-dcc-link");
    expect(fireEvent.dragStart(link)).toBe(true);
    const prevented: boolean[] = [];
    const observe = (event: MouseEvent) => {
      prevented.push(event.defaultPrevented);
      event.preventDefault();
    };
    document.addEventListener("click", observe);
    try {
      fireEvent.click(link, { metaKey: true });
      fireEvent.click(link, { ctrlKey: true });
      fireEvent.click(link, { shiftKey: true });
      fireEvent.click(link, { button: 1 });
    } finally {
      document.removeEventListener("click", observe);
    }
    expect(prevented).toEqual([false, false, false, false]);
    expect(h.requestUserClose).not.toHaveBeenCalled();
  });

  it("닫힌 상태에서 연 모달도 키보드 높이를 적용하고 모드를 바꿔도 닫기를 유지한다", () => {
    vi.useFakeTimers();
    const viewport = Object.assign(new EventTarget(), { height: 664, offsetTop: 0, scale: 1 });
    vi.stubGlobal("visualViewport", viewport);
    vi.stubGlobal("innerHeight", 664);
    const h = host({ open: false });
    const view = renderModal(h);
    view.rerender(createElement(StudioBg3dEditorModal, { h: { ...h, open: true } }));
    const dialog = screen.getByRole("dialog", { name: "장면 도우미" });
    screen.getByRole("textbox", { name: "장면 검색" }).focus();
    viewport.height = 350;
    viewport.dispatchEvent(new Event("resize"));
    act(() => { vi.advanceTimersByTime(32); });
    expect(dialog.style.getPropertyValue("--studio-3d-viewport-height")).toBe("350px");
    expect(dialog.getAttribute("data-studio-3d-keyboard-open")).toBe("true");
    expect(dialog.getAttribute("aria-describedby")).toBe("studio-bg3d-dialog-description");
    expect(document.getElementById("studio-bg3d-dialog-description")?.textContent).toContain("장소를 고르고");
    fireEvent.click(screen.getByRole("button", { name: /정밀/ }));
    expect(screen.getByRole("dialog", { name: "정밀 3D 편집" })).toBe(dialog);
    fireEvent.click(screen.getByRole("button", { name: /^닫기$/ }));
    expect(h.requestUserClose).toHaveBeenCalledOnce();
    view.rerender(createElement(StudioBg3dEditorModal, { h }));
    expect(dialog.style.getPropertyValue("--studio-3d-viewport-height")).toBe("");
  });

  it("컷 렌더 중 잠긴 작업 영역 밖에서 진행률을 읽고 키보드로 취소할 수 있다", () => {
    const controller = new AbortController();
    const shotBatchProgress: StudioBg3dShotBatchProgress = { stage: "render", completed: 1, total: 3, label: "둘째 컷" };
    const h = host({ isCapturing: true, isBatchRenderingShots: true, shotBatchProgress, shotBatchAbortRef: { current: controller } });
    const view = renderModal(h);
    const cancel = screen.getByTestId("bg3d-batch-cancel");
    expect(document.activeElement).toBe(cancel);
    expect(cancel.closest("[inert]")).toBeNull();
    // 작은 화면에서도 진행 중인 내보내기를 멈추는 동작과 모달을 닫는 동작을 혼동하지 않는다.
    expect(cancel).toBe(screen.getByRole("button", { name: "일괄 렌더 취소" }));
    expect(cancel.querySelector('span[aria-hidden="true"]')?.textContent).toBe("취소");
    expect(screen.queryByRole("button", { name: /^닫기$/ })).toBeNull();
    expect(screen.getByRole("dialog").querySelectorAll("[data-bg3d-initial-focus]")).toHaveLength(1);
    expect(cancel.className).toContain("min-w-11");
    expect(cancel.className).toContain("min-h-11");
    expect(screen.getByTestId("bg3d-batch-progress").textContent).toContain("1/3");
    expect(screen.queryByTestId("bg3d-open-hybrid-dcc-link")).toBeNull();
    expect(screen.queryByRole("button", { name: /정밀/ })).toBeNull();
    fireEvent.click(cancel);
    expect(controller.signal.aborted).toBe(true);
    view.rerender(createElement(StudioBg3dEditorModal, { h: host() }));
    expect(screen.queryByTestId("bg3d-batch-cancel")).toBeNull();
    expect(screen.getByRole("button", { name: /^닫기$/ }).getAttribute("data-bg3d-initial-focus")).toBe("true");
    expect(screen.getByTestId("bg3d-open-hybrid-dcc-link")).toBeDefined();
  });

  it("원고를 촬영하는 동안 헤더에서 구간을 알리고 해당 요청만 중단한다", () => {
    const task = new StudioBg3dInsertTask();
    const view = renderModal(host({ isCapturing: true, ltInsertAbortRef: { current: task } }));
    const cancel = screen.getByRole("button", { name: "원고 넣기 취소" });
    expect(document.activeElement).toBe(cancel);
    expect(cancel.closest("[inert]")).toBeNull();
    expect(screen.queryByTestId("bg3d-batch-cancel")).toBeNull();
    expect(screen.queryByRole("group", { name: "3D 편집 모드" })).toBeNull();
    act(() => task.update({ completed: 2, total: 4 }));
    const progress = screen.getByTestId("bg3d-insert-progress");
    expect(progress.textContent).toContain("촬영 2 / 4");
    expect(progress.querySelector("progress")?.value).toBe(2);
    fireEvent.click(cancel);
    expect(task.signal.aborted).toBe(true);
    expect(progress.textContent).toBe("취소 중");
    expect(cancel.getAttribute("aria-disabled")).toBe("true");
    act(() => task.update({ completed: 3, total: 4 }));
    expect(progress.textContent).toBe("취소 중");
    view.rerender(createElement(StudioBg3dEditorModal, { h: host() }));
    expect(screen.queryByTestId("bg3d-insert-progress")).toBeNull();
  });

  it.each(["simple", "pro"] as const)("%s에서 취소한 Enter를 누르고 있어도 복귀한 원고 넣기·닫기가 실행되지 않는다", async mode => {
    const task = new StudioBg3dInsertTask(), action = vi.fn();
    const captureTestChildren = <button type="button" className="scene-assistant__primary" onClick={action}>원고 넣기</button>;
    const h = host({ defaultExperienceMode: mode, captureTestChildren, requestUserClose: action });
    const view = renderModal({ ...h, isCapturing: true, ltInsertAbortRef: { current: task } });
    const cancel = screen.getByRole("button", { name: "원고 넣기 취소" });
    expect(fireEvent.keyDown(cancel, { key: "Enter", repeat: true })).toBe(false);
    fireEvent.click(cancel);
    await act(async () => view.rerender(<StudioBg3dEditorModal h={h} />));
    const target = screen.getByRole("button", { name: mode === "simple" ? "원고 넣기" : "닫기" });
    expect(document.activeElement).toBe(target);
    expect(fireEvent.keyDown(target, { key: "Enter", repeat: true })).toBe(false);
    expect(fireEvent.keyDown(target, { key: "Enter" })).toBe(true);
    fireEvent.click(target); expect(action).toHaveBeenCalledOnce();
  });

  it("원고를 적용하는 동안 취소 버튼은 초점을 유지하며 저장을 중단하지 않는다", () => {
    const task = new StudioBg3dInsertTask();
    renderModal(host({ isCapturing: true, ltInsertAbortRef: { current: task } }));
    const cancel = screen.getByRole("button", { name: "원고 넣기 취소" });
    act(() => task.update("applying"));
    expect(document.activeElement).toBe(cancel);
    expect(screen.getByTestId("bg3d-insert-progress").textContent).toBe("원고에 적용 중");
    expect(cancel.getAttribute("aria-disabled")).toBe("true");
    fireEvent.click(cancel);
    expect(task.signal.aborted).toBe(false);
  });

  it("does not dismiss or expose scene editing while a capture owns the scene", () => {
    const h = host({ isCapturing: true });
    renderModal(h);
    const close = screen.getByRole("button", { name: /^닫기$/ }) as HTMLButtonElement;
    expect(close.disabled).toBe(true);
    fireEvent.click(close);
    fireEvent.click(screen.getByTestId("bg3d-open-hybrid-dcc-link"));
    expect(h.requestUserClose).not.toHaveBeenCalled();
    expect(screen.getByRole("dialog").querySelector('[aria-busy="true"]')?.hasAttribute("inert"))
      .toBe(true);
  });

  it("한 장을 저장할 때 잠긴 패널 밖의 헤더 취소는 해당 파일만 중단한다", () => {
    const cancel = vi.fn(), next = new AbortController();
    const shotBatchProgress: StudioBg3dShotBatchProgress = {
      stage: "render", completed: 0, total: 1, label: "현재 장면", sceneFile: { phase: "saving", cancel },
    };
    const h = host({ isCapturing: true, isBatchRenderingShots: true, shotBatchProgress, shotBatchAbortRef: { current: next } });
    const view = renderModal(h);
    const button = screen.getByRole("button", { name: "파일 저장 취소" });
    expect(document.activeElement).toBe(button);
    expect(button.closest("[inert]")).toBeNull();
    expect(screen.getByTestId("bg3d-batch-progress").textContent).toBe("파일 저장 중");
    expect(screen.queryByRole("button", { name: "일괄 렌더 취소" })).toBeNull();
    fireEvent.click(button);
    expect(cancel).toHaveBeenCalledOnce();
    for (const phase of ["cancelling", "restoring"] as const) {
      view.rerender(createElement(StudioBg3dEditorModal, { h: {
        ...h, shotBatchProgress: { ...shotBatchProgress, sceneFile: { phase, cancel } },
      } }));
      const locked = screen.getByRole("button", { name: "파일 저장 취소" });
      expect(locked.getAttribute("aria-disabled")).toBe("true");
      fireEvent.click(locked);
    }
    expect(cancel).toHaveBeenCalledOnce();
    expect(next.signal.aborted).toBe(false);
  });

  it("구도 사진 촬영 중에는 중단만 허용하고 제출이 끝날 때까지 정밀 편집 전환을 막는다", () => {
    const stop = vi.fn();
    let owned = true;
    const h = host({
      framingPreviews: { images: [], remove: vi.fn(), request: vi.fn(), isCaptureOwner: () => owned },
      captureTestChildren: <div data-bg3d-output-preview-interactive="true">
        <button type="button" onClick={stop}>사진 만들기 중단</button>
      </div>,
    });
    const view = renderModal(h);
    const cancel = screen.getByRole("button", { name: "사진 만들기 중단" });
    const precision = screen.getByRole("button", { name: /정밀 편집/ });
    expect(cancel.closest("[inert]")).toBeNull();
    expect(precision.hasAttribute("disabled")).toBe(true);
    fireEvent.click(precision);
    fireEvent.click(screen.getByRole("button", { name: "모델 라이브러리" }));
    expect(screen.getByRole("textbox", { name: "장면 검색" }).closest("[inert]")).not.toBeNull();
    fireEvent.click(cancel);
    expect(stop).toHaveBeenCalledOnce();
    owned = false;
    view.rerender(createElement(StudioBg3dEditorModal, { h: { ...h } }));
    expect(precision.hasAttribute("disabled")).toBe(false);
    expect(screen.getByRole("textbox", { name: "장면 검색" }).closest("[inert]")).toBeNull();
  });

  it("실제 Modal 조상은 임대한 출력 미리보기의 초점만 유지하고 장면·출력 변경은 잠근다", () => {
    let owns = false;
    const batch: StudioBg3dProductionBatchRuntime = {
      selectedShotIds: [], availablePasses: ["beauty"], selectedPasses: ["beauty"], passLabels: STUDIO_BG3D_SHOT_BATCH_PASS_LABELS,
      exportHeight: "per-shot", exportHeightOptions: [640], includeLayeredPsd: false, includeContactSheet: false,
      recoveryReady: true, blockedReason: null, isRendering: false, progress: null, recoverySummary: null,
      selectAllShots: vi.fn(), clearShotSelection: vi.fn(), setShotSelected: vi.fn(), setSelectedPasses: vi.fn(), setPassSelected: vi.fn(),
      setExportHeight: vi.fn(), setIncludeLayeredPsd: vi.fn(), setIncludeContactSheet: vi.fn(), startExport: vi.fn(async () => {}),
    };
    const preview: StudioBg3dOutputPreviewPorts = { snapshot: { phase: "idle", result: null, error: null }, unavailable: null,
      isCaptureOwner: () => owns, request: vi.fn(), cancel: vi.fn(), clear: vi.fn() };
    const runtime: StudioBg3dProSuiteRuntimeValue = {
      outputPreview: preview, disabled: false, baseCamera: DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT.camera,
      productionShots: [], productionBatch: batch, onApplyCameraView: vi.fn(), onCaptureCurrentShot: vi.fn(),
      onApplyProductionShot: vi.fn(), onMoveProductionShot: vi.fn(), onRemoveProductionShot: vi.fn(),
      onUseCurrentFrameAsAiReference: undefined, aiReferenceBusy: false, aiReferenceDisabled: false,
    };
    const currentHost = (pending = false, capturing = false) => {
      const ports: StudioBg3dOutputPreviewPorts = { ...preview, snapshot: { phase: pending ? "pending" : "idle", result: null, error: null } };
      return host({ isCapturing: capturing, outputPreview: ports, captureTestChildren:
        <StudioBg3dProSuiteRuntimeContext.Provider value={{ ...runtime, outputPreview: ports }}>
          <StudioBg3dProductionPassSelector batch={batch} locked={capturing} />
        </StudioBg3dProSuiteRuntimeContext.Provider> });
    };
    const view = renderModal(currentHost());
    const trigger = screen.getByRole("button", { name: "원본 렌더 미리보기" });
    act(() => trigger.focus());
    const cancelled = vi.mocked(preview.cancel).mock.calls.length;
    owns = true; view.rerender(createElement(StudioBg3dEditorModal, { h: currentHost(true, true) }));
    expect(document.activeElement).toBe(trigger); expect(trigger.closest("[inert]")).toBeNull();
    expect(screen.getByRole("textbox", { name: "장면 검색" }).closest("[inert]")).not.toBeNull();
    expect(vi.mocked(preview.cancel).mock.calls.length).toBe(cancelled);
    fireEvent.click(screen.getByRole("checkbox", { name: "원본 렌더" })); expect(batch.setPassSelected).not.toHaveBeenCalled();
    fireEvent.keyDown(trigger, { key: "Escape" }); expect(preview.cancel).toHaveBeenCalled();
    // 표시 상태를 복원해도 실제 GPU 임대가 끝나기 전에는 장면과 출력 선택을 계속 잠근다.
    view.rerender(createElement(StudioBg3dEditorModal, { h: currentHost(true, false) }));
    expect(screen.getByRole("textbox", { name: "장면 검색" }).closest("[inert]")).not.toBeNull();
    fireEvent.click(screen.getByRole("checkbox", { name: "원본 렌더" })); expect(batch.setPassSelected).not.toHaveBeenCalled();
    // pending 표시만 남고 실제 임대가 없는 외부 촬영에는 예외를 열지 않는다.
    owns = false; view.rerender(createElement(StudioBg3dEditorModal, { h: currentHost(true, true) }));
    expect(trigger.closest("[inert]")?.hasAttribute("data-bg3d-capture-boundary")).toBe(true);
    view.rerender(createElement(StudioBg3dEditorModal, { h: currentHost() }));
    expect(screen.getByRole("textbox", { name: "장면 검색" }).closest("[inert]")).toBeNull();
  });

  it("retains a hidden inert XR owner without retaining an accessible dialog", () => {
    const h = host({ open: false, webXrRendererLifetimeRetained: true });
    const view = renderModal(h);
    const root = view.container.firstElementChild;
    expect(root?.hasAttribute("hidden")).toBe(true);
    expect(root?.hasAttribute("inert")).toBe(true);
    expect(root?.getAttribute("aria-hidden")).toBe("true");
    expect(screen.queryByRole("dialog")).toBeNull();
    view.rerender(createElement(StudioBg3dEditorModal, { h: host({ open: false }) }));
    expect(view.container.childNodes).toHaveLength(0);
  });

  it("모바일 헤더를 1행(제목·간편/정밀·닫기)과 선택적 2행(상태·원고 복귀)의 2줄 이내로 구성한다", () => {
    const unavailableReadiness = deriveStudioBg3dReadinessState({
      enginePhase: "ready",
      planStatus: "unavailable",
      selectedBackend: "webgpu",
      hasModelRenderer: false,
      isRestoringScene: false,
      planNotice: "사용 가능한 WebGPU 어댑터를 찾지 못했어요.",
    });
    const view = renderModal(host());
    const header = document.querySelector<HTMLElement>("[data-bg3d-workspace-header]");
    expect(header?.getAttribute("data-bg3d-header-layout")).toBe("compact-two-row");
    expect(header?.querySelector("[data-bg3d-header-title]")?.className).toContain("order-1");
    expect(header?.querySelector("[data-bg3d-header-actions]")?.className).toContain("order-2");
    expect(header?.querySelector("[data-bg3d-header-status-row]")).toBeNull();

    view.rerender(createElement(StudioBg3dEditorModal, { h: host({ readinessState: unavailableReadiness }) }));
    const statusRow = header?.querySelector<HTMLElement>("[data-bg3d-header-status-row]");
    expect(statusRow?.className).toContain("order-3");
    expect(statusRow?.className).toContain("w-full");
    const more = screen.getByTestId("bg3d-header-more");
    expect(statusRow?.contains(more)).toBe(false);
    expect(more.querySelector("summary")?.className).toContain("min-h-11");
    expect(screen.getByTestId("bg3d-motion-guide-toggle").getAttribute("aria-controls")).toBe("bg3d-motion-guide-region");
    expect(document.getElementById("bg3d-motion-guide-region")?.hidden).toBe(true);
    expect(screen.getByTestId("studio-bg3d-active-engine-badge").textContent).toContain("WebGPU 사용 불가");
    expect(screen.getByTestId("studio-bg3d-header-return-2d").className).toContain("min-h-11");
    expect(screen.getByRole("button", { name: /정밀/ }).className).toContain("min-h-11");
    fireEvent.click(screen.getByRole("button", { name: /정밀/ }));
    expect(screen.getByRole("button", { name: /간편/ }).className).toContain("min-h-11");
  });

  it("준비가 끝나면 엔진 이름과 둘째 복귀 단추를 감추고 닫기 하나만 남긴다", () => {
    const engine = { enginePhase: "ready", planStatus: "available", selectedBackend: "webgpu" } as const;
    const readinessState = deriveStudioBg3dReadinessState({ ...engine, hasModelRenderer: true, isRestoringScene: false });
    expect(readinessState.phase).toBe("ready");
    renderModal(host({ readinessState }));
    const badge = screen.getByTestId("studio-bg3d-active-engine-badge");
    expect(badge.closest(".sr-only")).not.toBeNull();
    expect(screen.queryByTestId("studio-bg3d-header-return-2d")).toBeNull();
    expect(screen.getAllByRole("button", { name: /^닫기$/ })).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: /정밀/ }));
    expect(badge.closest(".sr-only")).toBeNull();
    expect(badge.closest("[data-bg3d-header-status-row]")?.className).toContain("max-sm:sr-only");
  });

  it("⋯에서 장면 템플릿을 열고, Esc와 바깥 누름은 편집기 대신 목록만 닫는다", () => {
    const h = host({ handlePanelTabChange: vi.fn() });
    renderModal(h);
    const menu = screen.getByTestId("bg3d-header-more") as HTMLDetailsElement;
    const summary = within(menu).getByLabelText("편집기 메뉴");
    const templates = within(menu).getByText("장면 템플릿");
    menu.open = true;
    fireEvent.keyDown(summary, { key: "ArrowDown" });
    expect(document.activeElement).toBe(templates);
    fireEvent.keyDown(templates, { key: "Escape" });
    expect(menu.open).toBe(false);
    expect(document.activeElement).toBe(summary);
    expect(h.requestUserClose).not.toHaveBeenCalled();
    // 고른 항목은 닫힌 목록과 함께 사라지므로 초점은 여는 단추로 돌아온다.
    const guide = screen.getByTestId("bg3d-motion-guide-toggle");
    menu.open = true;
    guide.focus();
    fireEvent.click(guide);
    expect(menu.open).toBe(false);
    expect(document.activeElement).toBe(summary);
    menu.open = true;
    fireEvent.pointerDown(document.body);
    expect(menu.open).toBe(false);
    fireEvent.click(templates);
    expect(h.handlePanelTabChange).toHaveBeenCalledExactlyOnceWith("templates");
    expect(screen.getByRole("dialog", { name: "정밀 3D 편집" })).toBeDefined();
  });

  it("모바일에서 중앙 복구 패널이 떠 있을 때 하단 경고 배너 중복을 억제하고 전체 시트 복구 경로는 유지한다", () => {
    const unavailableReadiness = deriveStudioBg3dReadinessState({
      enginePhase: "ready",
      planStatus: "unavailable",
      selectedBackend: "webgpu",
      hasModelRenderer: false,
      isRestoringScene: false,
    });
    render(
      createElement(StudioBg3dAssistantReadinessBanner, {
        readiness: unavailableReadiness,
        preference: "webgpu",
        hasDraftScene: false,
        onPreferenceChange: vi.fn(),
        onReturnTo2d: vi.fn(),
      }),
    );
    const errorBanner = screen.getByTestId("studio-bg3d-assistant-error");
    expect(errorBanner.getAttribute("data-bg3d-readiness-compact")).toBe("true");
    expect(errorBanner.getAttribute("data-bg3d-assistant-viewport-dedupe")).toBe("true");
    expect(errorBanner.textContent).toContain("WebGPU 사용 불가");

    const mobileCss = readFileSync(
      resolve(process.cwd(), "apps/web/src/domains/creator/bg3d/studio-bg3d-mobile-workspace.css"),
      "utf8",
    );
    expect(mobileCss).toContain('[data-studio-bg3d-workspace][data-bg3d-engine-panel="unavailable"]');
    expect(mobileCss).toContain('.scene-assistant:not([data-sheet-state="full"])');
    expect(mobileCss).toContain('[data-testid="studio-bg3d-assistant-error"][data-bg3d-assistant-viewport-dedupe="true"]');
    const unavailableModal = renderModal(host({
      readinessState: unavailableReadiness,
      engineRuntime: { phase: "ready", plan: { status: "unavailable", backend: "webgpu" }, glFactory: null, canvasStage: "waiting-for-canvas" },
    }));
    expect(unavailableModal.container.querySelector('[data-studio-bg3d-workspace]')?.getAttribute("data-bg3d-engine-panel"))
      .toBe("unavailable");
  });

  it("간편·정밀 모든 모드에서 WebGL 손실 복구 배너를 모달 본문 상단에 띄우고 2D 복귀 폴백을 연결한다", () => {
    const h = host();
    renderModal(h);

    act(() => {
      window.dispatchEvent(new CustomEvent(STUDIO_BG3D_WEBGL_RECOVERY_EVENT, {
        detail: {
          owner: document.createElement("canvas"),
          snapshot: { phase: "failed", attempt: 2 },
          retry: vi.fn(),
        },
      }));
    });
    expect(screen.getByTestId("bg3d-webgl-recovery-notice")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /정밀/ }));
    expect(screen.getByTestId("bg3d-webgl-recovery-notice")).toBeTruthy();

    fireEvent.click(screen.getByTestId("bg3d-return-2d"));
    expect(h.requestUserClose).toHaveBeenCalledOnce();
  });
});
