import { describe, expect, it, vi } from "vitest";

import { DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT } from "../bg3d/studio-bg3d-scene-document";
import { createLayerGroup } from "../layer/layers";
import { bindStudioBg3dRenderedImage } from "./studio-cuttoon-bg3d-insert";

import type { PageState } from "../project/page-state";
import type { StudioBackground3DInsertResult } from "../scene-3d/studio-3d-insert-contract";
import type { El, FrameEl } from "../studio-element-model";

// Hold the real planner's result at the newly asynchronous adapter boundary.
const copyGate = vi.hoisted(() => ({ wait: undefined as (() => Promise<void>) | undefined }));
vi.mock("../bg3d/studio-bg3d-panel-copy", async importOriginal => {
  const actual = await importOriginal<typeof import("../bg3d/studio-bg3d-panel-copy")>();
  return { ...actual, async planStudioBg3dCutCopy(...args: Parameters<typeof actual.planStudioBg3dCutCopy>) {
    const result = await actual.planStudioBg3dCutCopy(...args);
    if (copyGate.wait) {
      expect(result).not.toBeNull();
      await copyGate.wait();
    }
    return result;
  } };
});

const PNG = "data:image/png;base64,Q09MT1I=";
const CUT: FrameEl = { id: "cut", type: "frame", x: 60, y: 8000, width: 600, height: 400, bgColor: "#fff", stroke: "#111", strokeWidth: 4 };
const FACE = { id: "face", type: "draw", points: [100, 8100, 200, 8200], stroke: "#111", strokeWidth: 10 } as El;
const visible = () => ({ anchor: { x: 360, y: 300 }, bounds: { x: 0, y: 0, width: 720, height: 900 }, inset: 40 });

/** 1.5배 가로로 찍은 결과. 선화 없이 색과 톤만 있어 이 기기 저장소를 쓰지 않는다. */
const shot = (width = 960, height = 640): StudioBackground3DInsertResult => ({
  kind: "separated", width, height, compositePngDataUrl: PNG, perspectiveGuides: [], bg3dScene: DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT,
  layers: [{ role: "color", pngDataUrl: PNG, width, height }, { role: "tone", pngDataUrl: PNG, width, height }],
});

function editor(selected: El | null, over: Record<string, unknown> = {}) {
  const elements: El[] = [CUT, FACE];
  const activePage = { id: "page", elements, bg: "#fff", bgGrad: null, canvasW: 720, canvasH: 12_000 } as PageState;
  const commit = vi.fn<(next: El[], patch?: object) => boolean>(() => true), addEl = vi.fn<(element: El) => boolean>(() => true);
  const setError = vi.fn<(message: string | null) => void>(), setStatusNotice = vi.fn<(message: string | null) => void>();
  const insert = bindStudioBg3dRenderedImage({
    masterEditMode: false, isRealtimeTeamSession: false, setError, setStatusNotice, addEl, commit, activePage, elements, groups: [], elementById: new Map(elements.map((el) => [el.id, el])),
    activeElementsRef: { current: elements }, readCurrentPage: () => activePage, currentPageIdRef: { current: activePage.id }, bg3dMutationTicketRef: { current: {} },
    canApplyStudioMutation: () => true, cutDocumentKey: "document", canvasW: 720, canvasH: 12_000, setSelectedId: vi.fn(), setTool: vi.fn(), announceDrawingShortcut: vi.fn(),
    pageEditLocked: false, currentStudioDrawingAssistDocument: () => undefined, bg3dDccSourceRef: { current: null }, bg3dDccShotMappingsRef: { current: [] },
    studioCrdtDocumentRef: { current: null }, studioCrdtSceneRuntimeRef: { current: null }, setDrawingAssistPreview: vi.fn(), canStoreLocalVrmCut: () => true,
    selected, nextAssetInsertionPlacement: visible, ...over,
  });
  const committed = () => commit.mock.calls.at(-1)![0].map((el) => (el.type === "image" ? `${el.bg3dLtRole}@${el.x},${el.y} ${el.width}×${el.height}` : el.id));
  return { insert, commit, addEl, setError, committed, notice: () => setStatusNotice.mock.calls.at(-1)?.[0] };
}

describe("컷을 고르고 넣는 3D 배경", () => {
  it("모든 레이어가 컷을 채우고 컷 안의 그림 뒤에 놓인다", async () => {
    const { insert, committed, notice, setError } = editor(CUT);
    expect(await insert(shot())).toBe(true);
    expect(setError.mock.calls.filter(([message]) => message)).toEqual([]);
    expect(committed()).toEqual(["cut", "color@60,8000 600×400", "tone@60,8000 600×400", "face"]);
    expect(notice()).toContain("고른 컷에 맞춰 넣었어요");
  });

  it("컷을 고르지 않았으면 지금 보이는 곳의 맨 앞에 놓는다", async () => {
    const { insert, committed, notice } = editor(FACE);
    expect(await insert(shot())).toBe(true);
    expect(committed()).toEqual(["cut", "face", "color@40,87 640×427", "tone@40,87 640×427"]);
    expect(notice()).toBeNull();
  });

  it("함께 편집하는 원고에서도 한 장으로 합친 레이어가 컷을 채우고 그림 뒤에 놓인다", async () => {
    const { insert, committed, notice } = editor(CUT, { isRealtimeTeamSession: true });
    expect(await insert(shot())).toBe(true);
    expect(committed()).toEqual(["cut", "main-line@60,8000 600×400", "face"]);
    expect(notice()).toMatch(/한 레이어로 합쳐 추가했어요.*고른 컷에 맞춰 넣었어요/u);
  });

  it("전체 페이지 공통 요소를 고칠 때는 컷을 채우고 맨 앞에 더한다", async () => {
    const { insert, addEl, notice } = editor(CUT, { masterEditMode: true });
    expect(await insert(shot())).toBe(true);
    expect(addEl.mock.calls[0]![0]).toMatchObject({ x: 60, y: 8000, width: 600, height: 400 });
    expect(notice()).toContain("맨 앞에 넣었어요");
  });

  it("이미 넣은 배경을 고칠 때는 컷을 고르고 있어도 작가가 옮겨 둔 자리를 지킨다", async () => {
    const placed = { id: "old", type: "image", src: PNG, x: 200, y: 8100, width: 300, height: 200, rotation: 0, bg3dScene: DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT } as El;
    const elements = [CUT, placed, FACE];
    const { insert, committed } = editor(CUT, {
      elements, elementById: new Map(elements.map((el) => [el.id, el])), activeElementsRef: { current: elements },
    });
    expect(await insert(shot(), "old")).toBe(true);
    expect(committed().filter((name) => name.includes("@")).every((name) => name.includes("@200,8100 300×200"))).toBe(true);
  });
});

describe("비동기 3D 컷 복사 완료 시점의 원고 보호", () => {
  const original: FrameEl = { type: "frame", id: "original", x: 24, y: 24, width: 672, height: 400 };
  const other: FrameEl = { type: "frame", id: "other", x: 24, y: 448, width: 300, height: 800 };
  const scene = { ...DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT, output: { ...DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT.output, line: { ...DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT.output.line, enabled: false } } };
  const backdrop = {
    type: "image", id: "backdrop", src: PNG, x: 24, y: 24, width: 672, height: 400, rotation: 0,
    groupId: "scene", bg3dLtRole: "main-line", bg3dLtBundleId: "landscape", bg3dLtRenderMode: "combined",
    bg3dScene: scene,
  } as const satisfies El;

  it.each(["유지", "컷 편집", "페이지 이동", "문서 교체", "되돌리기", "편집 권한 해제", "도구 재열기"] as const)(
    "계산이 끝나도 최신 원고 상태에서만 복사한다 · %s", async change => {
      const elements: El[] = [original, backdrop, other];
      const groups = [createLayerGroup("scene", "배경")];
      const page: PageState = { id: "page", bg: "#fff", bgGrad: null, canvasW: 720, canvasH: 1800, elements, groups };
      const before = structuredClone(page);
      let currentPage = page;
      let canStore = true;
      const pageId = { current: page.id }, currentElements = { current: elements }, ticket = { current: {} };
      const runtime = editor(original, { activePage: page, elements, groups, canvasH: page.canvasH,
        elementById: new Map(elements.map(el => [el.id, el])), readCurrentPage: () => currentPage,
        activeElementsRef: currentElements, currentPageIdRef: pageId, bg3dMutationTicketRef: ticket, canStoreLocalVrmCut: () => canStore,
      });
      let entered!: () => void, release!: () => void;
      const started = new Promise<void>(resolve => { entered = resolve; });
      const resume = new Promise<void>(resolve => { release = resolve; });
      copyGate.wait = () => { entered(); return resume; };
      const pending = runtime.insert({ ...shot(1920, 1080), bg3dScene: scene,
        sharedStageMutation: { kind: "background-only" }, cutCopy: { source: { page, bundleId: "landscape" }, frameId: other.id },
      }, backdrop.id);
      try {
        await Promise.race([started, pending.then(() => { throw new Error("복사 계산 경계에 도달하기 전에 적용이 끝났어요."); })]);
        expect(runtime.commit).not.toHaveBeenCalled();
        if (change === "컷 편집") {
          currentElements.current = [original, backdrop, { ...other, width: 360 }];
          currentPage = { ...page, elements: currentElements.current };
        }
        if (change === "페이지 이동") pageId.current = "another-page";
        if (change === "문서 교체") currentPage = { ...page };
        if (change === "되돌리기") currentElements.current = [...elements];
        if (change === "편집 권한 해제") canStore = false;
        if (change === "도구 재열기") ticket.current = {};
        release();
        expect(await pending, JSON.stringify(runtime.setError.mock.calls)).toBe(change === "유지");
        if (change === "유지") {
          expect(runtime.commit).toHaveBeenCalledTimes(1);
          const committed = runtime.commit.mock.calls[0]![0];
          expect(committed.find(el => el.id === backdrop.id)).toEqual(backdrop);
          expect(committed.filter(el => el.type === "image" && el.id !== backdrop.id)).toHaveLength(2);
          expect(committed.filter(el => el.type === "image" && el.id !== backdrop.id)).toEqual(expect.arrayContaining([
            expect.objectContaining({ frameClipId: other.id, bg3dLtRole: "color" }),
            expect.objectContaining({ frameClipId: other.id, bg3dLtRole: "tone" }),
          ]));
        } else {
          expect(runtime.commit).not.toHaveBeenCalled();
          expect(runtime.addEl).not.toHaveBeenCalled();
        }
        expect(page).toEqual(before);
      } finally {
        release();
        copyGate.wait = undefined;
        await pending;
      }
    },
  );
});
