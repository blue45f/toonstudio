// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { Group, Mesh, MeshBasicMaterial, PerspectiveCamera, PlaneGeometry, Scene } from "three";
import { StrictMode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { useCharacterShaperBinding } from "../sculpt-workspace/useCharacterSculptBinding";
import { CharacterShaperSessionSettingsProvider } from "../sculpt-workspace/CharacterSculptSessionSettingsProvider";
import { StudioCharacterShaperDialog } from "../sculpt-workspace/StudioCharacterSculptDialog";
import { useStudioVrmPoserBroadcast } from "../../vrm/useStudioVrmPoserBroadcast";
import { addCharacterSurfaceInkStroke, createEmptyCharacterSurfaceInkDocument } from "../surface-ink/character-surface-ink";
import { addCharacterSurfaceInkLayer, addCharacterSurfaceInkStrokesToLayer } from "../surface-ink/character-surface-ink-layers";

import { CharacterPlatformWorkbench } from "./CharacterPlatformWorkbench";

import type { CharacterSurfaceInkStroke } from "../surface-ink/character-surface-ink";
import type { StudioVrmPoserHost } from "../../vrm/StudioVrmPoserHost";

vi.mock("../../workspace/local-database-runtime", () => ({
  acquireStudioLocalDatabase: async () => ({
    asAsyncKeyValueStore: () => ({ get: async () => null, set: async () => {}, delete: async () => {} }),
  }),
}));
vi.mock("../../vrm/StudioVrmPoserViewport", () => ({ StudioVrmPoserViewport: () => <div /> }));

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

function renderWorkbench(withParent = false, withShell = false, actor?: Group) {
  const parent = document.createElement("div");
  parent.setAttribute("role", "dialog");
  parent.setAttribute("aria-label", "캐릭터 편집기");
  parent.tabIndex = -1;
  const parentClose = document.createElement("button");
  parentClose.textContent = "캐릭터 편집기 닫기";
  const canvas = document.createElement("canvas");
  canvas.setAttribute("aria-label", "캐릭터 뷰포트");
  canvas.tabIndex = 0;
  parent.append(parentClose, canvas);
  document.body.append(parent);
  const onClose = vi.fn();
  const cancelStroke = vi.fn();
  const abort = vi.fn();
  const doUndo = vi.fn();
  const doRedo = vi.fn();
  const camera = new PerspectiveCamera(), scene = new Scene();
  if (actor) {
    camera.position.z = 2;
    camera.updateMatrixWorld();
    scene.add(actor);
    scene.updateMatrixWorld(true);
    canvas.getBoundingClientRect = () => new DOMRect(0, 0, 100, 100);
  }
  const host = {
    activeModelId: "drawing-test", status: "ready",
    libraryItems: [], savedFullStates: {}, fullStateName: "", customColors: {},
    captureRef: { current: { gl: { domElement: canvas }, scene, camera } },
    ...(withParent ? {
      open: true, onClose, dialogRef: { current: parent }, closeButtonRef: { current: parentClose },
      vrm: null, viewportApiRef: { current: null }, captureOperationRef: { current: null },
      texturePaintSnapshotRef: { current: null }, pendingPersistentIkCommandRef: { current: null },
      jointIkTransactionRef: { current: null }, broadcastFocusFrameRef: { current: null },
      broadcastCameraLeaseRef: { current: null }, broadcastMutationLockSnapshotRef: { current: null },
      texturePaintMutationBlockedRef: { current: false }, wardrobeMutationBlockedRef: { current: false },
      sharePoseAbortRef: { current: { abort } }, cancelActiveTexturePaintStroke: cancelStroke,
      // 펜 입력에 쓰는 평면에는 고정 관절이나 휴머노이드 리그가 없다.
      persistentIkCaptureIsReady: () => false,
      doUndo, doRedo, vrmPropItems: [], fingerEdits: {},
    } : {}),
    ...(actor ? { vrm: { scene: actor } } : {}),
  } as unknown as StudioVrmPoserHost;
  function ParentKeyboard() { useStudioVrmPoserBroadcast(host); return null; }
  function Workbench() {
    const binding = useCharacterShaperBinding(host);
    return <>{withParent ? <ParentKeyboard /> : null}{withShell ? <StudioCharacterShaperDialog h={host} binding={binding} /> : null}<CharacterPlatformWorkbench h={host} binding={binding} /></>;
  }
  const view = render(<StrictMode><CharacterShaperSessionSettingsProvider><Workbench /></CharacterShaperSessionSettingsProvider></StrictMode>);
  return { parent, parentClose, canvas, onClose, cancelStroke, abort, doUndo, doRedo, dispose: () => { view.unmount(); parent.remove(); } };
}

async function startDrawing() {
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "캐릭터 세부 편집 열기" }));
  });
  fireEvent.click(screen.getByRole("tab", { name: "3D 펜선" }));
  fireEvent.click(screen.getByRole("switch", { name: "뷰포트에 그리기" }));
}

describe("CharacterPlatformWorkbench drawing mode", () => {
  it("Ctrl/⌘+Z와 그리기 막대가 현재 획부터 취소하고 기존 획과 다시 실행 이력을 보존한다", async () => {
    const actor = new Group(); actor.name = "character";
    const face = new Mesh(new PlaneGeometry(1, 1), new MeshBasicMaterial()); face.name = "face";
    actor.add(face);
    const f = renderWorkbench(true, false, actor);
    const point = (type: string, x: number) => fireEvent(f.canvas, new PointerEvent(type, {
      pointerId: 1, pointerType: "pen", isPrimary: true, clientX: x, clientY: 50,
      button: type === "pointermove" ? -1 : 0, buttons: type === "pointerup" ? 0 : 1,
      pressure: 0.5, bubbles: true, cancelable: true,
    }));
    const begin = () => { point("pointerdown", 40); point("pointermove", 48); };
    const finish = () => point("pointerup", 48);
    const undo = () => screen.getByRole("button", { name: "펜선 실행 취소" });
    const redo = () => screen.getByRole("button", { name: "펜선 다시 실행" });
    try {
      await startDrawing();
      begin(); finish();
      expect(undo().hasAttribute("disabled")).toBe(false);
      for (const modifier of [{ ctrlKey: true }, { metaKey: true }]) {
        begin();
        f.canvas.focus();
        fireEvent.keyDown(f.canvas, { key: "z", ...modifier });
        fireEvent.keyDown(f.canvas, { key: "z", ...modifier, repeat: true });
        finish();
        expect(redo().hasAttribute("disabled")).toBe(true);
      }
      begin(); fireEvent.click(undo()); finish();
      fireEvent.click(undo());
      expect(undo().hasAttribute("disabled")).toBe(true);
      expect(redo().hasAttribute("disabled")).toBe(false);
      begin(); fireEvent.click(redo()); finish();
      expect(redo().hasAttribute("disabled")).toBe(false);
      fireEvent.click(redo());
      fireEvent.click(screen.getByRole("button", { name: "그리기 종료" }));
      expect(screen.getByRole("heading", { name: "3D 펜선 · 1획" })).toBeTruthy();
      expect(f.doUndo).not.toHaveBeenCalled();
      expect(f.doRedo).not.toHaveBeenCalled();
    } finally {
      f.dispose();
      face.geometry.dispose();
      face.material.dispose();
    }
  });

  it("저작 도구 탭이 키보드 선택과 패널 레이블을 함께 갱신한다", async () => {
    const f = renderWorkbench();
    try {
      await act(async () => { fireEvent.click(screen.getByRole("button", { name: "캐릭터 세부 편집 열기" })); });
      const first = screen.getByRole("tab", { name: "헤어 가닥" });
      expect(first.getAttribute("aria-selected")).toBe("true");
      const current = screen.getByRole("tabpanel");
      current.scrollTop = 220;
      const next = within(screen.getByTestId("workbench-onward-bridge"));
      expect(next.queryByRole("link")).toBeNull();
      fireEvent.click(next.getByRole("button", { name: "3D 펜선" }));
      expect(document.activeElement).toBe(screen.getByRole("tab", { name: "3D 펜선" }));
      expect(current.scrollTop).toBe(0);
      fireEvent.click(first);
      first.focus();
      fireEvent.keyDown(first, { key: "End" });
      const last = screen.getByRole("tab", { name: "환경 검사" });
      expect(document.activeElement).toBe(last);
      expect(last.getAttribute("aria-selected")).toBe("true");
      expect(screen.getByRole("tabpanel").getAttribute("aria-labelledby")).toBe(last.id);
      expect(first.tabIndex).toBe(-1);
      fireEvent.keyDown(last, { key: "ArrowRight" });
      expect(document.activeElement).toBe(first);
    } finally { f.dispose(); }
  });

  it("너무 큰 파일은 브라우저 alert 대신 대화상자 안에 오류를 표시한다", async () => {
    const f = renderWorkbench();
    try {
      await act(async () => { fireEvent.click(screen.getByRole("button", { name: "캐릭터 세부 편집 열기" })); });
      fireEvent.click(screen.getByRole("tab", { name: "지원 범위" }));
      fireEvent.click(screen.getByRole("button", { name: "매니페스트 연결" }));
      const file = new File(["{}"], "oversized.json", { type: "application/json" });
      Object.defineProperty(file, "size", { value: 1024 * 1024 });
      await act(async () => { fireEvent.change(screen.getByLabelText("캐릭터 품질 데이터 파일 선택"), { target: { files: [file] } }); });
      expect(screen.getByRole("alert").textContent).toContain("512 KiB");
      expect(screen.getByRole("dialog", { name: "캐릭터 세부 편집" })).toBeTruthy();
    } finally { f.dispose(); }
  });

  it("handles Escape before the actual Shaper shell's existing key layer", async () => {
    const f = renderWorkbench(true, true);
    Object.defineProperty(document, "elementFromPoint", { configurable: true, value: () => f.canvas });
    try {
      const launcher = screen.getByRole("button", { name: "캐릭터 세부 편집 열기" });
      expect(launcher.closest("[data-character-quality-launcher]")).toBeTruthy();
      await startDrawing();
      expect(document.querySelector('[data-character-shaper="true"]')).toBeTruthy();
      fireEvent.keyDown(window, { key: "Escape" });
      expect(screen.getByRole("dialog", { name: "캐릭터 세부 편집" }).getAttribute("aria-modal")).toBe("true");
      expect(f.onClose).not.toHaveBeenCalled();
      fireEvent.keyDown(window, { key: "Escape" });
      expect(screen.queryByRole("dialog", { name: "캐릭터 세부 편집" })).toBeNull();
      expect(f.onClose).not.toHaveBeenCalled();
      expect(document.querySelector('[data-character-shaper="true"]')).toBeTruthy();
    } finally { f.dispose(); Reflect.deleteProperty(document, "elementFromPoint"); }
  });

  it("routes ink Undo and Redo to actual ink history while preserving typing and other tabs", async () => {
    const f = renderWorkbench(true);
    Object.defineProperty(document, "elementFromPoint", { configurable: true, value: () => f.canvas });
    try {
      await startDrawing();
      fireEvent.click(screen.getByRole("button", { name: "그리기 종료" }));
      const anchor = { meshAssetId: "drawing-test:face", topologyRevision: "v1", primitiveIndex: 0, triangleIndex: 0, barycentric: [1, 0, 0] as const, localNormal: [0, 0, 1] as const, localTangent: [1, 0, 0] as const, skinIndices: [0, 0, 0, 0] as const, skinWeights: [1, 0, 0, 0] as const, pressure: 0.5, width: 1 };
      const ink = addCharacterSurfaceInkStroke(createEmptyCharacterSurfaceInkDocument(), "default", {
        strokeId: "imported-stroke", meshAssetId: anchor.meshAssetId, topologyRevision: "v1", anchors: [anchor, { ...anchor, barycentric: [0, 1, 0] }], status: "valid",
        style: { color: "#111111", widthMode: "surface", baseWidth: 0.02, opacity: 1, taperStart: 0, taperEnd: 0, pressureWidth: 0, pressureOpacity: 0, smoothing: 0.4, surfaceOffset: 0.001, cap: "round", join: "round", frontFacesOnly: true },
      });
      const file = new File([JSON.stringify(ink)], "ink.json", { type: "application/json" });
      Object.defineProperty(file, "text", { value: async () => JSON.stringify(ink) });
      fireEvent.click(screen.getByRole("button", { name: "불러오기" }));
      await act(async () => { fireEvent.change(screen.getByLabelText("캐릭터 품질 데이터 파일 선택"), { target: { files: [file] } }); });
      expect(screen.getByRole("heading", { name: "3D 펜선 · 1획" })).toBeTruthy();
      const key = (event: { key: string; ctrlKey?: boolean; metaKey?: boolean; shiftKey?: boolean }, count: number) => {
        f.canvas.focus(); fireEvent.keyDown(f.canvas, event);
        expect(screen.getByRole("heading", { name: `3D 펜선 · ${count}획` })).toBeTruthy();
      };
      key({ key: "z", ctrlKey: true }, 0);
      key({ key: "z", ctrlKey: true, shiftKey: true }, 1);
      key({ key: "z", ctrlKey: true }, 0);
      key({ key: "y", ctrlKey: true }, 1);
      key({ key: "z", metaKey: true }, 0);
      key({ key: "z", metaKey: true, shiftKey: true }, 1);
      const color = screen.getByLabelText("3D 펜선 색"); color.focus();
      expect(fireEvent.keyDown(color, { key: "z", ctrlKey: true })).toBe(true);
      expect(screen.getByRole("heading", { name: "3D 펜선 · 1획" })).toBeTruthy();
      fireEvent.click(screen.getByRole("switch", { name: "뷰포트에 그리기" }));
      f.canvas.focus(); fireEvent.keyDown(f.canvas, { key: "z", ctrlKey: true });
      fireEvent.click(screen.getByRole("button", { name: "그리기 종료" }));
      expect(screen.getByRole("heading", { name: "3D 펜선 · 0획" })).toBeTruthy();
      expect(f.doUndo).not.toHaveBeenCalled(); expect(f.doRedo).not.toHaveBeenCalled();
      fireEvent.click(screen.getByRole("tab", { name: "지원 범위" }));
      f.canvas.focus(); fireEvent.keyDown(f.canvas, { key: "z", ctrlKey: true });
      expect(f.doUndo).toHaveBeenCalledOnce();
      fireEvent.click(screen.getByRole("tab", { name: "환경 검사" }));
      f.canvas.focus(); fireEvent.keyDown(f.canvas, { key: "z", ctrlKey: true, shiftKey: true });
      fireEvent.click(screen.getByRole("tab", { name: "3D 펜선" }));
      expect(screen.getByRole("heading", { name: "3D 펜선 · 1획" })).toBeTruthy();
      fireEvent.click(screen.getByRole("tab", { name: "환경 검사" }));
      f.canvas.focus(); fireEvent.keyDown(f.canvas, { key: "z", ctrlKey: true });
      fireEvent.click(screen.getByRole("tab", { name: "3D 펜선" }));
      expect(screen.getByRole("heading", { name: "3D 펜선 · 0획" })).toBeTruthy();
      expect(f.doUndo).toHaveBeenCalledOnce();
    } finally { f.dispose(); Reflect.deleteProperty(document, "elementFromPoint"); }
  });

  it("keeps its trigger and drawing controls in the real parent focus boundary", async () => {
    const f = renderWorkbench(true);
    // jsdom has no layout: only geometry is supplied, never the keyboard handler or binding.
    vi.spyOn(HTMLElement.prototype, "getClientRects").mockReturnValue([new DOMRect(0, 0, 44, 44)] as unknown as DOMRectList);
    Object.defineProperty(document, "elementFromPoint", { configurable: true, value: () => f.canvas });
    try {
      const trigger = screen.getByRole("button", { name: "캐릭터 세부 편집 열기" });
      expect(f.parent.contains(trigger)).toBe(true);
      await startDrawing();
      const panel = screen.getByRole("dialog", { name: "캐릭터 세부 편집" });
      const stop = screen.getByRole("button", { name: "그리기 종료" });
      expect(f.parent.contains(panel)).toBe(true);
      f.parentClose.focus();
      fireEvent.keyDown(f.parentClose, { key: "Tab", shiftKey: true });
      expect(document.activeElement).toBe(stop);
      fireEvent.keyDown(stop, { key: "Tab" });
      expect(document.activeElement).toBe(f.parentClose);

      f.canvas.focus();
      fireEvent.keyDown(f.canvas, { key: "Escape" });
      expect(f.onClose).not.toHaveBeenCalled();
      expect(panel.getAttribute("aria-modal")).toBe("true");
      fireEvent.keyDown(panel, { key: "Tab" });
      const childClose = screen.getByRole("button", { name: "캐릭터 세부 편집 닫기" });
      expect(document.activeElement).toBe(childClose);
      fireEvent.keyDown(childClose, { key: "Tab", shiftKey: true });
      const lastLink = within(panel).getByRole("link", { name: /원고 스튜디오/u });
      expect(document.activeElement).toBe(lastLink);
      fireEvent.keyDown(lastLink, { key: "Tab" });
      expect(document.activeElement).toBe(childClose);
      fireEvent.keyDown(window, { key: "Escape" });
      expect(screen.queryByRole("dialog", { name: "캐릭터 세부 편집" })).toBeNull();
      expect(f.onClose).not.toHaveBeenCalled();
      await waitFor(() => expect(document.activeElement).toBe(trigger));
      fireEvent.keyDown(trigger, { key: "Escape" });
      expect(f.cancelStroke).toHaveBeenCalledOnce();
      expect(f.abort).toHaveBeenCalledOnce();
      expect(f.onClose).toHaveBeenCalledOnce();
    } finally { f.dispose(); Reflect.deleteProperty(document, "elementFromPoint"); }
    fireEvent.keyDown(window, { key: "Escape" });
    expect(f.onClose).toHaveBeenCalledOnce();
  });

  it("keeps the drawing surface reachable and exits drawing into the existing tools", async () => {
    const f = renderWorkbench();
    try {
      await startDrawing();
      const panel = screen.getByRole("dialog", { name: "캐릭터 세부 편집" });
      expect(panel.getAttribute("aria-modal")).toBe("false");
      expect(screen.queryByRole("tablist", { name: "캐릭터 편집 도구" })).toBeNull();
      f.canvas.focus();
      fireEvent.pointerDown(f.canvas, { button: 0, pointerId: 1, clientX: 20, clientY: 20 });
      fireEvent.pointerUp(f.canvas, { button: 0, pointerId: 1 });
      expect(screen.getByRole("button", { name: "그리기 종료" })).toBeTruthy();
      fireEvent.click(screen.getByRole("button", { name: "그리기 종료" }));
      expect(panel.getAttribute("aria-modal")).toBe("true");
      expect(screen.getByRole("tab", { name: "3D 펜선" }).getAttribute("aria-selected")).toBe("true");
      expect(screen.getByRole("switch", { name: "뷰포트에 그리기" }).getAttribute("aria-checked")).toBe("false");
    } finally { f.dispose(); }
  });

  it("uses Escape to stop drawing before closing the tools and restoring trigger focus", async () => {
    const f = renderWorkbench();
    try {
      await startDrawing();
      f.canvas.focus();
      fireEvent.keyDown(f.canvas, { key: "Escape" });
      expect(screen.getByRole("dialog", { name: "캐릭터 세부 편집" }).getAttribute("aria-modal"))
        .toBe("true");
      expect(screen.getByRole("switch", { name: "뷰포트에 그리기" }).getAttribute("aria-checked"))
        .toBe("false");
      fireEvent.keyDown(window, { key: "Escape" });
      expect(screen.queryByRole("dialog", { name: "캐릭터 세부 편집" })).toBeNull();
      await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: "캐릭터 세부 편집 열기" })));
    } finally { f.dispose(); }
  });

  it("미지원 렌더 보정을 명시하고 공유 카메라·PSD 옵션을 표시한다", async () => {
    const f = renderWorkbench();
    try {
      await act(async () => { fireEvent.click(screen.getByRole("button", { name: "캐릭터 세부 편집 열기" })); });
      fireEvent.click(screen.getByRole("tab", { name: "3D 펜선" }));

      fireEvent.click(screen.getByRole("tab", { name: "렌더" }));
      expect(screen.queryByLabelText("Cubic MatCap 감쇠")).toBeNull();
      expect((screen.getByLabelText("실제 외곽선 두께") as HTMLInputElement).disabled).toBe(true);
      expect(screen.getByText(/Cubic MatCap, 비등방성 외곽선/u)).toBeTruthy();

      expect(screen.getByText("시선과 구도, PSD 레이어를 확인하세요.")).toBeTruthy();
      expect(screen.getByRole("dialog", { name: "캐릭터 세부 편집" }).textContent).not.toContain("/characters/");
      const jump = within(screen.getByTestId("workbench-onward-bridge")).getByRole("link", { name: /원고 스튜디오/u });
      expect(jump.getAttribute("href")).toBe("/studio");
      expect(jump.getAttribute("target")).toBe("_blank");
      const psdOptions = screen.getByTestId("shaper-psd-preflight-options");
      expect(psdOptions.textContent).toContain("비활성");
      expect(screen.getByText(/헤어 분리 생략:/u)).toBeTruthy();
      expect(psdOptions.textContent).toContain("머리카락 그룹 분리");
      expect(psdOptions.textContent).not.toContain("a = 1 - r");
      expect(psdOptions.textContent).not.toContain("SHAPER");

      const camSelect = screen.getByTestId("workbench-camera-style-select") as HTMLSelectElement;
      expect(camSelect.value).toBe("unity");
      fireEvent.change(camSelect, { target: { value: "blender" } });
      expect(screen.getByTestId("workbench-shaper-context-statusbar").textContent).toContain("중간 버튼");

      const gazeLockBtn = screen.getByTestId("workbench-eyeball-gaze-lock");
      expect((gazeLockBtn as HTMLButtonElement).disabled).toBe(true);
      expect(screen.getByText("이 모델에는 시선 따라보기(LookAt) 기능이 연결돼 있지 않아요.")).toBeTruthy();

      fireEvent.click(screen.getByRole("tab", { name: "환경 검사" }));
      const licenseMatrix = screen.getByTestId("workbench-vrm-license-matrix");
      expect(licenseMatrix.textContent).toContain("상업 웹툰 연재 허용");
      fireEvent.change(screen.getByLabelText("VRM 라이선스 프리셋"), { target: { value: "personal-noncommercial" } });
      expect(licenseMatrix.textContent).toContain("비상업 습작 전용");
    } finally { f.dispose(); }
  });
});

const INK_ANCHOR = {
  meshAssetId: "drawing-test:face", topologyRevision: "v1", primitiveIndex: 0, triangleIndex: 0,
  barycentric: [1, 0, 0] as const, localNormal: [0, 0, 1] as const, localTangent: [1, 0, 0] as const,
  skinIndices: [0, 0, 0, 0] as const, skinWeights: [1, 0, 0, 0] as const, pressure: 0.5, width: 1,
};

function inkStroke(strokeId: string): CharacterSurfaceInkStroke {
  return {
    strokeId, meshAssetId: INK_ANCHOR.meshAssetId, topologyRevision: "v1", status: "valid",
    anchors: [INK_ANCHOR, { ...INK_ANCHOR, barycentric: [0, 1, 0] }],
    style: { color: "#111111", widthMode: "surface", baseWidth: 0.02, opacity: 1, taperStart: 0, taperEnd: 0, pressureWidth: 0, pressureOpacity: 0, smoothing: 0.4, surfaceOffset: 0.001, cap: "round", join: "round", frontFacesOnly: true },
  };
}

async function openInkTab() {
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "캐릭터 세부 편집 열기" })); });
  fireEvent.click(screen.getByRole("tab", { name: "3D 펜선" }));
}

/** 아래 '3D 펜선'(획 1) · 위 '위 레이어'(획 1) 두 레이어 문서를 불러온다. 활성 레이어는 맨 위가 된다. */
async function importTwoLayerInk() {
  const ink = addCharacterSurfaceInkStrokesToLayer(
    addCharacterSurfaceInkLayer(addCharacterSurfaceInkStroke(createEmptyCharacterSurfaceInkDocument(), "default", inkStroke("bottom-stroke")), "layer:top", "위 레이어"),
    "layer:top",
    [inkStroke("top-stroke")],
  );
  const file = new File([JSON.stringify(ink)], "ink.json", { type: "application/json" });
  Object.defineProperty(file, "text", { value: async () => JSON.stringify(ink) });
  fireEvent.click(screen.getByRole("button", { name: "불러오기" }));
  await act(async () => { fireEvent.change(screen.getByLabelText("캐릭터 품질 데이터 파일 선택"), { target: { files: [file] } }); });
  expect(screen.getByRole("heading", { name: "3D 펜선 · 2획" })).toBeTruthy();
}

function layerItems(): HTMLElement[] {
  const list = screen.getByRole("region", { name: /펜선 레이어 · \d+개/u });
  return within(list).getAllByRole("listitem");
}

describe("CharacterPlatformWorkbench 3D 펜선 도구 패널", () => {
  it("도구 라디오 묶음이 펜 · 지우개 설정을 바꾸고, 그리는 중에는 B · E 단축키와 안내가 따라온다", async () => {
    const f = renderWorkbench();
    const outside = document.createElement("input");
    document.body.append(outside);
    try {
      await openInkTab();
      const tools = screen.getByRole("radiogroup", { name: "3D 펜선 도구" });
      const pen = within(tools).getByRole("radio", { name: "펜" });
      const eraser = within(tools).getByRole("radio", { name: "지우개" });
      expect(pen.getAttribute("aria-checked")).toBe("true");
      expect([pen.tabIndex, eraser.tabIndex]).toEqual([0, -1]);
      expect(screen.getByRole("radiogroup", { name: "붓 모양" })).toBeTruthy();
      expect(screen.queryByRole("radiogroup", { name: "지우는 방식" })).toBeNull();

      pen.focus();
      fireEvent.keyDown(pen, { key: "ArrowRight" });
      expect(eraser.getAttribute("aria-checked")).toBe("true");
      expect(document.activeElement).toBe(eraser);
      expect([pen.tabIndex, eraser.tabIndex]).toEqual([-1, 0]);
      // 지우개 설정만 보이고 펜 설정은 화면에서 빠진다(CSS 로 숨기지 않는다).
      expect(screen.queryByLabelText("3D 펜선 색")).toBeNull();
      expect(screen.queryByRole("radiogroup", { name: "붓 모양" })).toBeNull();
      const modes = screen.getByRole("radiogroup", { name: "지우는 방식" });
      expect(within(modes).getByRole("radio", { name: "획 통째로" }).getAttribute("aria-checked")).toBe("true");
      fireEvent.click(within(modes).getByRole("radio", { name: "지나간 부분만" }));
      expect(within(modes).getByRole("radio", { name: "지나간 부분만" }).getAttribute("aria-checked")).toBe("true");
      fireEvent.change(screen.getByLabelText(/지우개 크기/u), { target: { value: "30" } });
      expect(screen.getByLabelText("지우개 크기 · 30px")).toBeTruthy();

      fireEvent.click(screen.getByRole("switch", { name: "뷰포트에 그리기" }));
      const compact = screen.getByRole("radiogroup", { name: "3D 펜선 도구" });
      expect(within(compact).getByRole("radio", { name: "지우개" }).getAttribute("aria-checked")).toBe("true");
      expect(screen.getByText("지울 펜선 위를 문지르세요. 손을 떼면 한 번에 지워져요.")).toBeTruthy();
      const statusbar = screen.getByTestId("workbench-shaper-context-statusbar");
      expect(statusbar.textContent).toContain("표면 펜선 지우기");
      expect(within(statusbar).getByText("B").nextElementSibling?.textContent).toBe("펜");
      expect(within(statusbar).getByText("E").nextElementSibling?.textContent).toBe("지우개");

      f.canvas.focus();
      fireEvent.keyDown(f.canvas, { key: "b" });
      expect(within(compact).getByRole("radio", { name: "펜" }).getAttribute("aria-checked")).toBe("true");
      expect(statusbar.textContent).toContain("표면 펜선 그리기");
      // 입력란에 포커스가 있으면 단축키를 쓰지 않는다.
      outside.focus();
      fireEvent.keyDown(outside, { key: "e" });
      expect(within(compact).getByRole("radio", { name: "펜" }).getAttribute("aria-checked")).toBe("true");
      // 보조 키를 누르면 단축키가 아니다.
      f.canvas.focus();
      fireEvent.keyDown(f.canvas, { key: "e", ctrlKey: true });
      expect(within(compact).getByRole("radio", { name: "펜" }).getAttribute("aria-checked")).toBe("true");
      fireEvent.keyDown(f.canvas, { key: "e" });
      expect(within(compact).getByRole("radio", { name: "지우개" }).getAttribute("aria-checked")).toBe("true");

      fireEvent.click(screen.getByRole("button", { name: "그리기 종료" }));
      // 그리지 않을 때는 단축키가 도구를 바꾸지 않는다.
      f.canvas.focus();
      fireEvent.keyDown(f.canvas, { key: "b" });
      expect(within(screen.getByRole("radiogroup", { name: "3D 펜선 도구" })).getByRole("radio", { name: "지우개" }).getAttribute("aria-checked")).toBe("true");
    } finally { outside.remove(); f.dispose(); }
  });

  it("좌우 대칭 · 마우스 필압 흉내 스위치와 붓 모양을 고르고, 외곽선 색을 따라가는 동안 색 고르기를 막는다", async () => {
    const f = renderWorkbench();
    try {
      await openInkTab();
      const symmetry = screen.getByRole("switch", { name: "좌우 대칭" });
      expect(symmetry.getAttribute("aria-checked")).toBe("false");
      fireEvent.click(symmetry);
      expect(symmetry.getAttribute("aria-checked")).toBe("true");
      const pressure = screen.getByRole("switch", { name: "마우스 필압 흉내" });
      expect(pressure.getAttribute("aria-checked")).toBe("true");
      fireEvent.click(pressure);
      expect(pressure.getAttribute("aria-checked")).toBe("false");

      const brushes = screen.getByRole("radiogroup", { name: "붓 모양" });
      expect(within(brushes).getAllByRole("radio").map((radio) => radio.textContent)).toEqual(["주름", "해칭", "속눈썹", "윤곽 보강"]);
      expect(within(brushes).getAllByRole("radio").every((radio) => radio.getAttribute("aria-checked") === "false")).toBe(true);
      fireEvent.click(within(brushes).getByRole("radio", { name: "주름" }));
      expect(within(brushes).getByRole("radio", { name: "주름" }).getAttribute("aria-checked")).toBe("true");
      expect(screen.getByLabelText("선 굵기 · 4.0mm")).toBeTruthy();
      // 굵기를 직접 바꾸면 붓 모양 선택을 푼다.
      fireEvent.change(screen.getByLabelText("선 굵기 · 4.0mm"), { target: { value: "0.01" } });
      expect(within(brushes).getByRole("radio", { name: "주름" }).getAttribute("aria-checked")).toBe("false");

      const source = screen.getByRole("radiogroup", { name: "선 색 출처" });
      const picker = screen.getByLabelText("3D 펜선 색") as HTMLInputElement;
      expect(within(source).getByRole("radio", { name: "직접 고른 색" }).getAttribute("aria-checked")).toBe("true");
      expect(picker.disabled).toBe(false);
      expect(screen.queryByText(/지금 따라가는 외곽선 색/u)).toBeNull();
      fireEvent.click(within(source).getByRole("radio", { name: "외곽선 색 따라가기" }));
      expect(within(source).getByRole("radio", { name: "외곽선 색 따라가기" }).getAttribute("aria-checked")).toBe("true");
      expect((screen.getByLabelText("3D 펜선 색") as HTMLInputElement).disabled).toBe(true);
      expect(screen.getByText(/지금 따라가는 외곽선 색 #[0-9a-f]{6}/iu)).toBeTruthy();
      // 윤곽 보강은 외곽선 색을 따라가는 붓이다.
      fireEvent.click(within(source).getByRole("radio", { name: "직접 고른 색" }));
      expect((screen.getByLabelText("3D 펜선 색") as HTMLInputElement).disabled).toBe(false);
      fireEvent.click(within(brushes).getByRole("radio", { name: "윤곽 보강" }));
      expect(within(source).getByRole("radio", { name: "외곽선 색 따라가기" }).getAttribute("aria-checked")).toBe("true");
      expect((screen.getByLabelText("3D 펜선 색") as HTMLInputElement).disabled).toBe(true);
    } finally { f.dispose(); }
  });

  it("예전 삼각기둥 배지와 없는 기능 문구를 보이지 않는다", async () => {
    const f = renderWorkbench();
    try {
      await openInkTab();
      expect(screen.queryByTestId("shaper-ink-prism-badge")).toBeNull();
      const panel = screen.getByRole("tabpanel");
      for (const claim of ["삼각기둥", "필압 증폭", "x Max", "자동 마스킹", "능선 돌출"]) expect(panel.textContent).not.toContain(claim);
      expect(screen.queryByRole("button", { name: "전체 지우기" })).toBeNull();
    } finally { f.dispose(); }
  });

  it("레이어 목록에서 레이어를 더하고 이름을 바꾸고 숨기고 잠그고 옮기고, 비우기는 고른 레이어만 비운다", async () => {
    const f = renderWorkbench();
    try {
      await openInkTab();
      expect(layerItems()).toHaveLength(1);
      const base = screen.getByRole("button", { name: "3D 펜선 레이어 · 0획" });
      expect(base.getAttribute("aria-pressed")).toBe("true");
      expect((screen.getByRole("button", { name: "레이어 지우기" }) as HTMLButtonElement).disabled).toBe(true);

      fireEvent.click(screen.getByRole("button", { name: "레이어 추가" }));
      expect(layerItems()).toHaveLength(2);
      const added = screen.getByRole("button", { name: "펜선 레이어 2 레이어 · 0획" });
      expect(added.getAttribute("aria-pressed")).toBe("true");
      expect(within(layerItems()[0] ?? document.body).getByRole("button", { name: "펜선 레이어 2 레이어 · 0획" })).toBe(added);
      expect(screen.getByRole("button", { name: "3D 펜선 레이어 · 0획" }).getAttribute("aria-pressed")).toBe("false");

      const name = screen.getByLabelText("레이어 이름") as HTMLInputElement;
      expect(name.value).toBe("펜선 레이어 2");
      name.focus();
      fireEvent.change(name, { target: { value: "  주름 선 " } });
      fireEvent.keyDown(name, { key: "Enter" });
      expect(screen.getByRole("button", { name: "주름 선 레이어 · 0획" })).toBeTruthy();
      expect((screen.getByLabelText("레이어 이름") as HTMLInputElement).value).toBe("주름 선");
      expect(document.activeElement).toBe(screen.getByLabelText("레이어 이름"));

      fireEvent.click(screen.getByRole("button", { name: "주름 선 숨기기" }));
      expect(screen.getByRole("button", { name: "주름 선 레이어 · 0획, 숨김" })).toBeTruthy();
      fireEvent.click(screen.getByRole("button", { name: "주름 선 보이기" }));
      fireEvent.click(screen.getByRole("button", { name: "주름 선 잠그기" }));
      expect(screen.getByRole("button", { name: "주름 선 레이어 · 0획, 잠김" })).toBeTruthy();
      fireEvent.click(screen.getByRole("button", { name: "주름 선 잠금 풀기" }));

      expect((screen.getByRole("button", { name: "위로 옮기기" }) as HTMLButtonElement).disabled).toBe(true);
      fireEvent.click(screen.getByRole("button", { name: "아래로 옮기기" }));
      expect(within(layerItems()[1] ?? document.body).getByRole("button", { name: "주름 선 레이어 · 0획" })).toBeTruthy();
      expect((screen.getByRole("button", { name: "아래로 옮기기" }) as HTMLButtonElement).disabled).toBe(true);

      // 빈 레이어는 확인 없이 지운다.
      fireEvent.click(screen.getByRole("button", { name: "레이어 지우기" }));
      expect(layerItems()).toHaveLength(1);
      expect(screen.getByRole("button", { name: "3D 펜선 레이어 · 0획" }).getAttribute("aria-pressed")).toBe("true");
    } finally { f.dispose(); }
  });

  it("획이 남은 레이어는 한 번 더 눌러야 지우고, 비우기는 고른 레이어의 획만 지운다", async () => {
    const f = renderWorkbench();
    try {
      await openInkTab();
      await importTwoLayerInk();
      const top = screen.getByRole("button", { name: "위 레이어 레이어 · 1획" });
      expect(top.getAttribute("aria-pressed")).toBe("true");

      fireEvent.click(screen.getByRole("button", { name: "이 레이어 비우기" }));
      expect(screen.getByRole("heading", { name: "3D 펜선 · 1획" })).toBeTruthy();
      expect(screen.getByRole("button", { name: "3D 펜선 레이어 · 1획" })).toBeTruthy();
      fireEvent.click(screen.getByRole("button", { name: "실행 취소" }));
      expect(screen.getByRole("heading", { name: "3D 펜선 · 2획" })).toBeTruthy();

      fireEvent.click(screen.getByRole("button", { name: "레이어 지우기" }));
      expect(layerItems()).toHaveLength(2);
      expect(screen.getAllByRole("status").some((status) => status.textContent?.includes("한 번 더 눌러"))).toBe(true);
      const cancel = screen.getByRole("button", { name: "레이어 지우기 취소" });
      fireEvent.click(cancel);
      expect(screen.queryByRole("button", { name: "펜선 1획과 함께 지우기" })).toBeNull();
      fireEvent.click(screen.getByRole("button", { name: "레이어 지우기" }));
      fireEvent.click(screen.getByRole("button", { name: "펜선 1획과 함께 지우기" }));
      expect(layerItems()).toHaveLength(1);
      expect(screen.getByRole("heading", { name: "3D 펜선 · 1획" })).toBeTruthy();
      expect(screen.getByRole("button", { name: "3D 펜선 레이어 · 1획" }).getAttribute("aria-pressed")).toBe("true");
    } finally { f.dispose(); }
  });

  it("레이어 불투명도는 끄는 동안 커밋하지 않고 놓을 때 한 번만 커밋한다", async () => {
    const f = renderWorkbench();
    try {
      await openInkTab();
      const undo = screen.getByRole("button", { name: "실행 취소" }) as HTMLButtonElement;
      expect(undo.disabled).toBe(true);
      const slider = screen.getByLabelText("레이어 불투명도 · 100%");
      for (const value of ["0.8", "0.6", "0.4"]) fireEvent.input(slider, { target: { value } });
      expect(screen.getByLabelText("레이어 불투명도 · 40%")).toBe(slider);
      expect(undo.disabled).toBe(true);
      fireEvent.change(slider, { target: { value: "0.4" } });
      fireEvent.pointerUp(slider);
      fireEvent.blur(slider);
      expect(screen.getByLabelText("레이어 불투명도 · 40%")).toBeTruthy();
      expect((screen.getByRole("button", { name: "실행 취소" }) as HTMLButtonElement).disabled).toBe(false);
      fireEvent.click(screen.getByRole("button", { name: "실행 취소" }));
      expect(screen.getByLabelText("레이어 불투명도 · 100%")).toBeTruthy();
      // 한 번만 커밋했으므로 실행 취소 한 번으로 처음 상태가 된다.
      expect((screen.getByRole("button", { name: "실행 취소" }) as HTMLButtonElement).disabled).toBe(true);
    } finally { f.dispose(); }
  });

  it("레이어 불투명도를 방향키로 바꾸면 키를 누르고 있는 동안 커밋하지 않고 뗄 때 한 번만 커밋한다", async () => {
    const f = renderWorkbench();
    try {
      await openInkTab();
      const undo = () => screen.getByRole("button", { name: "실행 취소" }) as HTMLButtonElement;
      const slider = screen.getByLabelText("레이어 불투명도 · 100%");
      slider.focus();
      // 방향키를 누르고 있으면 브라우저가 한 칸마다(키 반복마다) input 과 change 를 함께 보낸다.
      for (const [index, value] of ["0.99", "0.98", "0.97"].entries()) {
        fireEvent.keyDown(slider, { key: "ArrowLeft", repeat: index > 0 });
        fireEvent.input(slider, { target: { value } });
        fireEvent.change(slider, { target: { value } });
      }
      expect(screen.getByLabelText("레이어 불투명도 · 97%")).toBe(slider);
      expect(undo().disabled).toBe(true);
      fireEvent.keyUp(slider, { key: "ArrowLeft" });
      expect(screen.getByLabelText("레이어 불투명도 · 97%")).toBeTruthy();
      expect(undo().disabled).toBe(false);
      fireEvent.click(undo());
      expect(screen.getByLabelText("레이어 불투명도 · 100%")).toBeTruthy();
      expect(undo().disabled).toBe(true);
    } finally { f.dispose(); }
  });

  it("그리는 동안 생긴 안내(표면 없음 · 잠긴 레이어 거절)를 그리기 막대에 보여 주고, 들어갈 때는 도구 안내만 둔다", async () => {
    const f = renderWorkbench();
    try {
      await openInkTab();
      fireEvent.click(screen.getByRole("switch", { name: "뷰포트에 그리기" }));
      const panel = screen.getByRole("dialog", { name: "캐릭터 세부 편집" });
      // 막대의 도구 안내와 겹치는 「그리세요」 알림은 따로 띄우지 않는다.
      expect(within(panel).getByRole("status").textContent).toBe("");
      fireEvent.pointerDown(f.canvas, { button: 0, pointerId: 1, clientX: 20, clientY: 20 });
      expect(within(panel).getByRole("status").textContent).toBe("그릴 수 있는 캐릭터 표면을 찾지 못했어요.");
      fireEvent.click(screen.getByRole("button", { name: "그리기 종료" }));

      fireEvent.click(screen.getByRole("button", { name: "3D 펜선 잠그기" }));
      fireEvent.click(screen.getByRole("switch", { name: "뷰포트에 그리기" }));
      fireEvent.pointerDown(f.canvas, { button: 0, pointerId: 2, clientX: 20, clientY: 20 });
      expect(within(panel).getByRole("status").textContent).toBe("잠긴 레이어에는 그릴 수 없어요. 레이어 잠금을 푼 뒤 그려 주세요.");
    } finally { f.dispose(); }
  });

  it("동작 방식 안내는 마우스 · 터치 필압 흉내가 스위치를 켰을 때만이라고 알린다", async () => {
    const f = renderWorkbench();
    try {
      await openInkTab();
      expect(screen.getByRole("switch", { name: "마우스 필압 흉내" }).getAttribute("aria-checked")).toBe("true");
      const howItWorks = screen.getByText(/「마우스 필압 흉내」를 켜 두면 마우스 · 터치는 그은 속도로 필압을 흉내 내요/u);
      // 표면점에는 삼각형 · 배리센트릭 좌표만 저장하고, 스킨 웨이트는 그릴 때 그 삼각형에서 보간한다.
      expect(howItWorks.textContent).not.toMatch(/스킨 웨이트를 저장/u);
      expect(howItWorks.textContent).toMatch(/그 삼각형의 스킨 웨이트를 보간해서/u);
    } finally { f.dispose(); }
  });
});
