// @vitest-environment jsdom
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { studioWorkAssetSourceUri } from "@toonstudio/contracts/studio-work-asset-contract";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import * as Y from "yjs";

import { hasValidStudioCrdtRootSchema } from "../../../../../../apps/api/src/modules/creator/studio-crdt-root-schema";
import {
  createStudioFocusLinesElement,
  createStudioSpeedLinesElement,
} from "../../../../../../apps/web/src/domains/creator/cuttoon-edit/studio-host-canvas-element-helpers";
import { createStudioInspectorTabA11y } from "../../../../../../apps/web/src/domains/creator/inspector/inspector-tab-a11y";
import { StudioCrdtDocument } from "../../../../../../apps/web/src/domains/creator/live/studio-crdt-document";
import { reconcileStudioCrdtSceneGraphPages } from "../../../../../../apps/web/src/domains/creator/live/studio-crdt-page-bridge";
import { publishStudioCrdtSceneGraphDiff } from "../../../../../../apps/web/src/domains/creator/live/studio-crdt-scene-publisher";
import { StudioInspectorMultiSelectionSection } from "../../../../../../apps/web/src/domains/creator/StudioInspectorMultiSelectionSection";
import { StudioInspectorSelectionSection } from "../../../../../../apps/web/src/domains/creator/StudioInspectorSelectionSection";

import type { PageState } from "../../../../../../apps/web/src/domains/creator/project/page-state";
import type { DrawEl, El } from "../../../../../../apps/web/src/domains/creator/studio-element-model";
import type { StudioInspectorAsideModel } from "../../../../../../apps/web/src/domains/creator/useStudioInspectorAsideModel";

// 그림 편집 도구는 픽셀을 바꾸고 요소의 칸을 거의 쓰지 않는다. 그림의 칸은 작품 저장소 규칙이 따로 지킨다.
vi.mock("../../../../../../apps/web/src/domains/creator/StudioInspectorImageToolsSection", () => ({ StudioInspectorSelectedImageTools: () => null }));

const PANEL: El = { id: "panel", type: "frame", x: 0, y: 0, width: 700, height: 700 };
const STROKE: DrawEl = { id: "target", type: "draw", mode: "pen", brush: "pen", points: [100, 100, 260, 220], stroke: "#111111", strokeWidth: 4, fill: "#ffffff" };
/** 켜야 보이는 조절기까지 나오도록 칸을 채운 요소. */
const SELECTED: [string, El][] = [
  ["글자", { id: "target", type: "text", text: "가나다 라마", x: 100, y: 100, width: 200, fontSize: 24, fill: "#111111", rotation: 0, stroke: "#ff0000", strokeWidth: 3, shadowColor: "#000000", shadowBlur: 5, shadowOffsetX: 3, shadowOffsetY: 3, shadowOpacity: 0.6, textPath: { shape: "arcUp", curve: 40 } }],
  ["그라데이션 글자", { id: "target", type: "text", text: "가나다 라마", x: 100, y: 100, width: 200, fontSize: 24, fill: "#111111", rotation: 0, fillType: "gradient", flowInsideCircle: true }],
  ["말풍선", { id: "target", type: "bubble", variant: "speech", text: "안녕하세요", x: 100, y: 100, width: 200, height: 100, fill: "#ffffff", textFill: "#111111", rotation: 0, stroke: "#111111", strokeWidth: 3, shadowColor: "#000000", autoShrinkText: true }],
  ["모양을 고친 말풍선", { id: "target", type: "bubble", variant: "shout", text: "안녕하세요", x: 100, y: 100, width: 200, height: 100, fill: "#ffffff", textFill: "#111111", rotation: 0, customShapePoints: [0, 0, 200, 0, 200, 100, 0, 100] }],
  ["효과음", { id: "target", type: "sticker", text: "★", x: 100, y: 100, fontSize: 80, rotation: 0 }],
  ["컷", { id: "target", type: "frame", x: 100, y: 100, width: 300, height: 300, stroke: "#111111", strokeWidth: 3 }],
  ["집중선", createStudioFocusLinesElement("target")],
  ["속도선", createStudioSpeedLinesElement("target")],
  ["면을 채운 자유선", { ...STROKE, points: [100, 100, 150, 180, 200, 100, 260, 220] }],
  ["네모", { ...STROKE, kind: "rect" }],
  ["별", { ...STROKE, kind: "star" }],
  ["다각형", { ...STROKE, kind: "polygon" }],
  ["화살표", { ...STROKE, kind: "arrow", fill: undefined }],
];

const pagesOf = (elements: readonly El[]): PageState[] => [{ id: "page-1", bg: "#ffffff", bgGrad: null, canvasH: 1_080, elements: [PANEL, ...elements] }];

/** 그 변경을 보냈을 때 막힌 까닭. 웹이 보내고, 서버가 받고, 다른 편집기에 같은 값으로 닿으면 null이다. */
function refusal(before: readonly El[], after: readonly El[]): string | null {
  const local = new StudioCrdtDocument(), remote = new StudioCrdtDocument(), server = new Y.Doc();
  try {
    publishStudioCrdtSceneGraphDiff(local, [], pagesOf(before));
    publishStudioCrdtSceneGraphDiff(local, pagesOf(before), pagesOf(after));
    const update = local.encodeStateAsUpdate();
    Y.applyUpdate(server, update);
    if (!hasValidStudioCrdtRootSchema(server)) return "서버가 거절해요";
    remote.applyUpdate(update);
    const { pages } = reconcileStudioCrdtSceneGraphPages<El, PageState>(
      pagesOf(before), remote.getStrokes(), remote.getSceneElements(), remote.getPages(), remote.getLayerGroups(),
    );
    const lost = after.flatMap((element, index) => {
      const received = new Map(Object.entries(pages[0]!.elements[index + 1]!));
      return Object.entries(element).filter(([key, value]) => JSON.stringify(received.get(key)) !== JSON.stringify(value)).map(([key]) => `${element.id}의 ${key}`);
    });
    return lost.length > 0 ? `${lost.join(", ")}이(가) 닿지 않아요` : null;
  } catch (error) {
    return String(error);
  } finally {
    for (const document of [local, remote, server]) document.destroy();
  }
}

/** 이 시험이 쓰는 칸만 채운 패널 모델. 나머지는 꺼진 상태이거나 아무것도 하지 않는 명령이다. */
function modelFor(selected: El, patchEl: (id: string, patch: Partial<El>) => boolean): StudioInspectorAsideModel {
  const elements = [PANEL, selected];
  const known: Record<string, unknown> = {
    inspectorContentMode: "selection", selected, elements, groups: [], elementById: new Map(elements.map((element) => [element.id, element])),
    canvasW: 720, canvasH: 1_080, currentPageId: "page-1", color: "#112233", webtoonTheme: "classic", marqueeIds: [],
    inspectorInteractionPolicy: { selection: { disabled: false }, global: { disabled: false }, document: { disabled: false } },
    inspectorTransientOwners: [], recentColors: [], documentColors: [], bubbleShapeHandles: [], nodeEditHandles: [],
    panelSplitRatio: 0.5, panelGutter: 24, nodeSmoothStrength: 0.5, extendedBlendOpacity: 1, extendedBlendMode: "linear-burn",
    patchEl, patchElCoalesced: patchEl, t: (key: string, fallback?: string) => fallback ?? key,
    activeImageInspectorTab: null, nodeEditTool: null, paperVectorRefinementUnavailableReason: null, extendedBlendUnavailableReason: null,
    selectedReadableImageSource: null, bubbleShapeSelectedPointIndex: null, panelSplitHint: null, selectedBubbleTailGeometry: null,
  };
  return new Proxy(known, {
    get: (target, key) => {
      if (typeof key !== "string" || key in target) return Reflect.get(target, key);
      return /^(?:is|has|can|pixelSel|liveRef)|^(?!set|toggle).*(?:Active|Armed|Busy|Locked|Mode)$/u.test(key) ? false : () => undefined;
    },
  }) as unknown as StudioInspectorAsideModel;
}

/** 접힌 구역을 모두 펴고, 나중에 받는 패널까지 다 나오게 한다. */
async function showEverything(container: HTMLElement): Promise<void> {
  const settle = () => act(async () => { await vi.dynamicImportSettled(); });
  await settle();
  for (let round = 0; round < 4; round += 1) {
    const folded = [...container.querySelectorAll<HTMLButtonElement>('button[aria-expanded="false"]')];
    if (folded.length === 0) break;
    for (const header of folded) fireEvent.click(header);
    await settle();
  }
  for (const details of container.querySelectorAll("details")) details.open = true;
  await settle();
}

/** 조절기 하나를 움직인다. 슬라이더와 목록은 갈 수 있는 끝과 모든 항목까지 간다. */
function operate(control: Element): void {
  const change = (value: string) => fireEvent.change(control, { target: { value } });
  if (control instanceof HTMLSelectElement) for (const { value } of [...control.options]) change(value);
  else if (control instanceof HTMLButtonElement) fireEvent.click(control);
  else if (control instanceof HTMLInputElement) {
    if (control.type === "checkbox" || control.type === "radio") fireEvent.click(control);
    else if (control.type === "color") change("#345678");
    else if (control.type === "range") for (const value of [control.min, control.max]) change(value);
  }
}

const nameOf = (control: Element) => control.getAttribute("aria-label") ?? control.closest("label")?.textContent?.trim()
  ?? (control instanceof HTMLInputElement ? control.labels?.[0]?.textContent?.trim() : undefined) ?? control.textContent?.trim() ?? "";

beforeAll(() => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
});
afterEach(cleanup);

describe("속성 패널의 조절기", () => {
  it.each(SELECTED)("%s에서 움직일 수 있는 것은 모두 저장된다", async (_name, selected) => {
    const refused: string[] = [];
    let current: El = selected, control = "", patches = 0;
    const { container } = render(<StudioInspectorSelectionSection
      model={modelFor(selected, (id, patch) => {
        if (id !== selected.id) return true;
        patches += 1;
        const reason = refusal([current], [{ ...current, ...patch } as El]);
        if (reason === null) return true;
        refused.push(`«${control}» ${JSON.stringify(patch)}: ${reason}`);
        return false;
      })}
      tabA11y={createStudioInspectorTabA11y("inspector-storage")}
    />);
    await showEverything(container);
    for (const node of container.querySelectorAll("button:not(:disabled), input:not(:disabled), select:not(:disabled)")) {
      if (!node.isConnected || node.getAttribute("aria-expanded") === "true") continue;
      current = selected;
      control = nameOf(node);
      operate(node);
    }
    expect(refused).toEqual([]);
    expect(patches).toBeGreaterThan(5);
  }, 60_000);

  it("여러 개를 골라 함께 바꾸는 것도 모두 저장된다", async () => {
    // 올린 그림은 요소와 같은 id의 작품 저장소 주소를 쓴다.
    const uploaded = (id: string, contrast?: number): El =>
      ({ id, type: "image", src: studioWorkAssetSourceUri({ elementType: "image", assetId: id }), x: 0, y: 0, width: 200, height: 200, rotation: 0, contrast });
    const elements = [...SELECTED.map(([, element], index) => ({ ...element, id: `selected-${index}` }) as El), uploaded("image-1"), uploaded("image-2", 20)];
    const refused: string[] = [];
    let control = "", commits = 0;
    const commit = (next: readonly El[]) => {
      commits += 1;
      const reason = refusal(elements, next);
      if (reason !== null) refused.push(`«${control}»: ${reason}`);
      return reason === null;
    };
    const model = modelFor(PANEL, () => true);
    const { container } = render(<StudioInspectorMultiSelectionSection model={new Proxy(model, {
      get: (target, key) => {
        if (key === "elements") return elements;
        if (key === "marqueeIds") return elements.map(({ id }) => id);
        if (key === "commit" || key === "commitCoalesced") return commit;
        if (key === "filterClipboard") return { brightness: 0.2, contrast: 12, sepia: true };
        return Reflect.get(target, key);
      },
    })} />);
    await showEverything(container);
    for (const node of container.querySelectorAll("button:not(:disabled), input:not(:disabled), select:not(:disabled)")) {
      if (!node.isConnected || node.getAttribute("aria-expanded") === "true") continue;
      control = nameOf(node);
      operate(node);
    }
    expect(refused).toEqual([]);
    expect(commits).toBeGreaterThan(10);
  }, 60_000);

  it("컷은 잘리지 않으므로 클리핑 칸을 누를 수 없게 하고 까닭을 알린다", async () => {
    const [, panel] = SELECTED.find(([name]) => name === "컷")!;
    const { container } = render(<StudioInspectorSelectionSection model={modelFor(panel, () => true)} tabA11y={createStudioInspectorTabA11y("inspector-storage")} />);
    await showEverything(container);
    const label = [...container.querySelectorAll("label")].find(({ textContent }) => textContent?.trim() === "아래 레이어에 클리핑")!;
    expect(label.querySelector("input")).toHaveProperty("disabled", true);
    expect(label.title).toContain("클리핑할 수 없어요");
  }, 60_000);
});
