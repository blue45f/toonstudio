/** 고급 자의 스냅을 켜고 끄기, 원근자의 미리보기와 소실점 추가. */
import { describe, expect, it, vi } from "vitest";

import { createDefaultStudioDrawingAssistDocument, type StudioDrawingAssistDocument, type StudioDrawingAssistPreviewCandidate, type StudioPerspectiveAssistDocument } from "../brush/studio-drawing-assist-document";
import { deriveStudioDrawingAssistDocumentSnapshot } from "../cuttoon-edit/studio-host-canvas-element-helpers";
import { runStudioCommitDrawingAssistDocument } from "../cuttoon-edit/studio-host-content-insert-helpers";
import { runStudioPreviewDrawingAssistDocument } from "../cuttoon-edit/studio-host-pixel-stroke-helpers";
import { MAX_VANISHING_POINTS, type VanishingPoint } from "../studio-perspective-guide";
import { createStudioAdvancedRulerOfType } from "../workspace/advanced-ruler-document";
import { createStudioDrawingAssistHandlers } from "./drawing-assist-handlers";
import type { PageState } from "../project/page-state";

const VIEWPORT = { canvasWidth: 800, canvasHeight: 600 };

function setup(change: (document: StudioDrawingAssistDocument) => StudioDrawingAssistDocument) {
  let document = change(createDefaultStudioDrawingAssistDocument(VIEWPORT));
  const handlers = createStudioDrawingAssistHandlers({
    canvasW: VIEWPORT.canvasWidth, canvasH: VIEWPORT.canvasHeight, previewStudioDrawingAssistDocument: vi.fn(), clearDrawingAssistPreview: vi.fn(),
    commitStudioDrawingAssistDocument: (update) => { document = update(document); return true; },
  });
  return { handlers, read: () => document };
}
const hidden = (id: string) => ({ ...createStudioAdvancedRulerOfType("radial", { id, name: id, ...VIEWPORT }), visible: false });

describe("setActiveAdvancedRuler", () => {
  it("스냅을 켠 자는 보이게 하고, 다른 자는 그대로 두며, 원근자와 등각 격자는 끈다", () => {
    const { handlers, read } = setup((document) => ({
      ...document,
      perspective: { ...document.perspective, active: true },
      advanced: { ...document.advanced, rulers: [hidden("a"), hidden("b")] },
    }));
    handlers.setActiveAdvancedRuler("b");
    expect(read()).toMatchObject({ perspective: { active: false }, isometric: { active: false }, advanced: { activeSnapRulerId: "b", rulers: [{ id: "a", visible: false }, { id: "b", visible: true }] } });
  });

  it("스냅을 끄면 보이던 자를 숨기지 않는다", () => {
    const { handlers, read } = setup((document) => ({ ...document, advanced: { ...document.advanced, rulers: [{ ...hidden("a"), visible: true }], activeSnapRulerId: "a" } }));
    handlers.setActiveAdvancedRuler(null);
    expect(read().advanced).toMatchObject({ activeSnapRulerId: null, rulers: [{ id: "a", visible: true }] });
  });
});

const vp = (id: string, x: number, y: number): VanishingPoint => ({ id, x, y });

/** 저장된 페이지와 미리보기를 따로 지닌 편집기. 겹쳐 읽기, 미리보기, 저장은 편집기의 실제 함수가 한다. */
function perspectiveEditor(perspective: StudioPerspectiveAssistDocument) {
  let page: PageState = {
    id: "page", elements: [], bg: "#fff", bgGrad: null, canvasW: VIEWPORT.canvasWidth, canvasH: VIEWPORT.canvasHeight,
    drawingAssist: { ...createDefaultStudioDrawingAssistDocument(VIEWPORT), perspective },
  };
  let preview: StudioDrawingAssistPreviewCandidate | null = null;
  const setPreview = (next: StudioDrawingAssistPreviewCandidate | null): void => { preview = next; };
  const snapshot = () => deriveStudioDrawingAssistDocumentSnapshot({
    history: [[page]], historyIndex: 0, fallbackPages: [page], currentPageId: page.id, showIsometricOnDraw: false, preview,
  })!;
  const handlers = createStudioDrawingAssistHandlers({
    canvasW: VIEWPORT.canvasWidth, canvasH: VIEWPORT.canvasHeight, clearDrawingAssistPreview: () => setPreview(null),
    previewStudioDrawingAssistDocument: (update) => runStudioPreviewDrawingAssistDocument({ update, blocked: false, current: snapshot(), setPreview }),
    commitStudioDrawingAssistDocument: (update) => runStudioCommitDrawingAssistDocument({
      update, masterEditMode: false, currentStudioDrawingAssistDocument: snapshot, setDrawingAssistPreview: setPreview,
      commitPages: ([next]) => { page = next!; return true; },
    }),
  });
  return { handlers, shown: () => snapshot().document.perspective, saved: () => snapshot().persistedDocument.perspective };
}

describe("원근자의 미리보기", () => {
  const start: StudioPerspectiveAssistDocument = { active: true, eyeLevelY: 300, lockHorizon: false, points: [vp("a", 100, 300), vp("b", 50, 10)] };

  it("눈높이는 저장된 눈높이에 있던 소실점만 데려가고, 적다가 지나온 높이의 소실점은 두고 간다", () => {
    const { handlers, shown, saved } = perspectiveEditor(start);
    for (const typed of [1, 10, 100, 1_000]) handlers.previewPerspectiveEyeLevelY(typed);
    const moved = { ...start, eyeLevelY: 1_000, points: [vp("a", 100, 1_000), vp("b", 50, 10)] };
    expect(shown()).toEqual(moved);
    expect(saved()).toEqual(start);
    handlers.setPerspectiveEyeLevelY(1_000);
    expect(saved()).toEqual(moved);
  });

  it.each([
    ["눈높이에서 조금 벗어난 소실점", { ...start, points: [vp("a", 100, 300.3), vp("b", 50, 7)] }],
    // 칸에는 기본 높이(300)가 보인다.
    ["정하지 않은 눈높이", { ...start, eyeLevelY: null }],
  ] as const)("눈높이를 적다가 물리면 저장된 그대로다: %s", (_name, perspective) => {
    const { handlers, shown } = perspectiveEditor({ ...perspective, points: [...perspective.points] });
    for (const typed of [7, 75, 750]) handlers.previewPerspectiveEyeLevelY(typed);
    expect(shown().eyeLevelY).toBe(750);
    handlers.previewPerspectiveEyeLevelY(300);
    expect(shown()).toEqual(perspective);
  });

  it("정한 눈높이가 있으면 기본 높이로도 옮긴다", () => {
    const { handlers, shown } = perspectiveEditor({ ...start, eyeLevelY: 120, points: [vp("a", 100, 120)] });
    handlers.previewPerspectiveEyeLevelY(300);
    expect(shown()).toMatchObject({ eyeLevelY: 300, points: [vp("a", 100, 300)] });
  });

  it("소실점의 자리를 적다가 물려도 저장된 그대로다", () => {
    const { handlers, shown } = perspectiveEditor(start);
    for (const typed of [5, 55, 5_555_555]) handlers.previewVanishingPointById("a", typed, 300);
    expect(shown().points).toEqual([vp("a", 5_555_555, 300), vp("b", 50, 10)]);
    handlers.previewVanishingPointById("a", 100, 300);
    expect(shown()).toEqual(start);
  });
});

describe("addVanishingPointHandler", () => {
  it("눈높이를 잠갔을 때만 그 높이에 놓고, 잠근 눈높이가 비었으면 기본 높이로 정한다", () => {
    const added = (eyeLevelY: number | null, lockHorizon: boolean) => {
      const { handlers, saved } = perspectiveEditor({ active: true, eyeLevelY, lockHorizon, points: [] });
      handlers.addVanishingPointHandler();
      return [saved().eyeLevelY, saved().points.map(({ x, y }) => [x, y])];
    };
    expect([added(200, false), added(null, false), added(200, true), added(null, true)]).toEqual([
      [200, [[400, 300]]], [null, [[400, 300]]], [200, [[400, 200]]], [300, [[400, 300]]],
    ]);
  });

  it.each([[false, null], [false, 200], [true, 200]] as const)("추가와 삭제를 어떤 차례로 해도 있던 소실점 위에 놓지 않는다: 눈높이 잠금 %s, 눈높이 %s", (lockHorizon, eyeLevelY) => {
    const seen = new Set<string>();
    const visit = (points: readonly VanishingPoint[]): void => {
      const places = points.map(({ x, y }) => `${x},${y}`);
      expect(new Set(places).size).toBe(points.length);
      if (seen.has(places.join(" "))) return;
      seen.add(places.join(" "));
      if (lockHorizon) expect(points.every(({ y }) => y === eyeLevelY)).toBe(true);
      for (const removed of points) visit(points.filter((point) => point !== removed));
      if (points.length === MAX_VANISHING_POINTS) return;
      const { handlers, saved } = perspectiveEditor({ active: true, eyeLevelY, lockHorizon, points: [...points] });
      handlers.addVanishingPointHandler();
      expect(saved().points).toHaveLength(points.length + 1);
      visit(saved().points);
    };
    visit([]);
    expect(seen.size).toBeGreaterThan(MAX_VANISHING_POINTS);
  });
});
