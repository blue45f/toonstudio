import { describe, expect, it, vi } from "vitest";

import { DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT } from "../bg3d/studio-bg3d-scene-document";
import { bindStudioBg3dRenderedImage } from "./studio-cuttoon-bg3d-insert";

import type { PageState } from "../project/page-state";
import type { StudioBackground3DInsertResult } from "../scene-3d/studio-3d-insert-contract";
import type { El, FrameEl } from "../studio-element-model";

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
