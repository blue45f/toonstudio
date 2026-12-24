// @vitest-environment jsdom

/** 영어 화면의 레이어 탭에서 목록 아래의 구역(레이어 효과·레이어 보기·템플릿)과 작업 패널의 틀에 한국어가 남지 않는지 지킨다. */

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { hangulOnScreen, showStudioIn } from "../__fixtures__/studio-english-screen.test-support";
import { createStudioInspectorTabA11y } from "../inspector/inspector-tab-a11y";
import { StudioInspectorAsideShell } from "../StudioInspectorAsideShell";
import { DEFAULT_STUDIO_INSPECTOR_LAYOUT } from "../studio-inspector-layout";
import { elementLabel } from "../workspace/element-label";

import { createDefaultLayerEffect } from "./studio-layer-effects-stack";
import { captureLayerComp } from "./studio-layer-comps";
import { listAllLayerTemplates } from "./studio-layer-template";
import { StudioLayerCompsPanel } from "./StudioLayerCompsPanel";
import { StudioLayerEffectsStackPanel } from "./StudioLayerEffectsStackPanel";

import type { ReactNode } from "react";
import type { SvgExportPageInput } from "../export/studio-svg-export-types";
import type { StudioLayerNavigatorAction } from "./StudioLayerNavigator";
import type { StudioLayerEffectsStack } from "./studio-layer-effects-stack";
import type { StudioLayerComp } from "./studio-layer-comps";
import type { El } from "../studio-element-model";
import type { StudioInspectorAsideModel } from "../useStudioInspectorAsideModel";

// 검색창·탭 줄·문서 설정은 저마다의 시험이 본다. 여기서는 작업 패널의 틀과 레이어 탭만 그린다.
vi.mock("../StudioCommandSearchHost", () => ({ StudioCommandSearchHost: ({ trailing }: { trailing: ReactNode }) => <div>{trailing}</div> }));
vi.mock("../inspector/StudioInspectorNavigator", () => ({
  StudioInspectorNavigator: ({ mobileSheetHandle }: { mobileSheetHandle?: ReactNode }) => <nav>{mobileSheetHandle}</nav>,
}));
vi.mock("../StudioInspectorCanvasControls", () => ({ StudioInspectorCanvasControls: () => null }));
vi.mock("../StudioInspectorUtilityPanels", () => ({
  StudioInspectorDisabledReasons: () => null, StudioInspectorPageGradeSurface: () => null, StudioInspectorPublishPanel: () => null,
}));
vi.mock("../studio-cuttoon-editor/StudioInspectorSceneEditActions", () => ({ StudioInspectorSceneEditActions: () => null }));
vi.mock("../color/StudioPinnedColorPanelSlot", () => ({ StudioPinnedColorPanelSlot: () => null }));
vi.mock("../workspace/StudioReferenceCanvasCard", () => ({ StudioReferenceCanvasCard: () => null }));
vi.mock("../workspace/StudioEditTargetSummary", () => ({ StudioEditTargetSummary: () => null }));
vi.mock("../canvas/StudioMinimapViewportBox", () => ({ StudioMinimapViewportBox: () => null }));
// jsdom에는 Worker가 없다. 복사를 누르면 제품과 같은 SVG 직렬화기를 이 자리에서 돌린다.
vi.mock("../export/studio-document-export-loaders", () => ({
  loadStudioSvgExportWorkerClientModule: async () => {
    const client = await vi.importActual<typeof import("../export/studio-svg-export-worker-client")>("../export/studio-svg-export-worker-client");
    return { ...client, runStudioSvgExportWorker: (page: SvgExportPageInput) => client.runStudioSvgExportWorker(page, { executionBackend: "direct" }) };
  },
}));
vi.mock("../studio-page-lazy-ui", async () => ({ StudioLayerNavigator: (await import("./StudioLayerNavigator")).StudioLayerNavigator }));

const EFFECTS = (["glow", "drop-shadow", "relief", "border"] as const).map((kind) => createDefaultLayerEffect(kind));
const PICTURE = {
  id: "picture", type: "image", src: "data:image/png;base64,AA==", x: 0, y: 0, width: 80, height: 60, rotation: 0,
  borderEffect: { enabled: true, type: "outer", thickness: 4, color: "#000000", watercolorEdge: true, watercolorDarkness: 30 },
  halftone: { strength: 80, mode: "mono", dotSize: 4, angle: 45, pattern: "circle" }, layerEffectsStack: { effects: EFFECTS },
} as unknown as El;
const PLAIN_PICTURE = { id: "picture", type: "image", src: "data:image/png;base64,AA==", x: 0, y: 0, width: 80, height: 60, rotation: 0 } as unknown as El;
const LINE = { id: "line", type: "draw", kind: "freehand", points: [0, 0, 9, 9], stroke: "#111111", strokeWidth: 2 } as unknown as El;
const VIEW = captureLayerComp("Line art only", [{ id: "picture", visible: true, opacity: 1 }], "view-1", 1);

/** 레이어를 지우고 되살리는 일만 실제로 하는 작업 패널. */
function Shell({ selected, announce = vi.fn(), overrides = {} }: {
  selected: El | null; announce?: (message: string) => void; overrides?: Partial<StudioInspectorAsideModel>;
}) {
  const [elements, setElements] = useState<El[]>([PICTURE, LINE]);
  const allow = { disabled: false };
  const model: Partial<StudioInspectorAsideModel> = {
    isMobile: false, mobileSheet: null, setMobileSheet: vi.fn(), mobileInspectorSnap: "medium", setMobileInspectorSnap: vi.fn(), safeMobileKeyboardInset: 0,
    visibleRightPanelOpen: true, setRightPanelOpen: vi.fn(), rightResize: { width: 320 } as StudioInspectorAsideModel["rightResize"],
    inspectorLayout: { ...DEFAULT_STUDIO_INSPECTOR_LAYOUT, primary: "layers" }, inspectorInteractionPolicy: { global: allow, page: allow, selection: allow, reasons: [] },
    propsSheetRef: { current: null }, elements, groups: [], marqueeIds: selected ? [selected.id] : [], selected, selectedId: selected?.id ?? null, canvasH: 1000, currentPageId: "page",
    withCanvasControlsGuard: () => () => {}, localHiddenElementIds: new Set<string>(), selectLayersFromNavigator: vi.fn(), patchEl: vi.fn(),
    layerNavigatorItems: elements.map((el, zIndex) => ({ id: el.id, type: el.type, label: elementLabel(el), zIndex })), layerComps: [VIEW],
    handleLayerNavigatorAction: (action: StudioLayerNavigatorAction) => { if (action.type === "delete-items") setElements((now) => now.filter(({ id }) => !action.ids.includes(id))); },
    commit: (next: El[]) => { setElements([...next]); return true; }, announceDrawingShortcut: announce,
    onApplyLayerComp: vi.fn(), onBatchExportLayerComps: vi.fn(), setSharedDocumentNotice: vi.fn(),
    ...overrides,
  } as unknown as Partial<StudioInspectorAsideModel>;
  return (
    <StudioInspectorAsideShell model={model as StudioInspectorAsideModel} tabA11y={createStudioInspectorTabA11y("english")}><p>Tools</p></StudioInspectorAsideShell>
  );
}

const settled = () => waitFor(() => expect(screen.getByRole("tree", { name: "Layers" })).toBeTruthy(), { timeout: 10_000 });
const badge = (name: string) => document.querySelector(`[data-studio-collapsed-badge="${name}"]`)?.textContent;

beforeEach(() => showStudioIn("en"));
afterEach(() => {
  cleanup();
  window.localStorage.clear();
  window.sessionStorage.clear();
  showStudioIn("ko");
});

describe("영어 화면의 레이어 탭", () => {
  it("이미지를 고르면 효과·보기·템플릿 구역까지 한글이 남지 않는다", async () => {
    render(<Shell selected={PICTURE} />);
    await settled();
    await waitFor(() => expect(screen.getByText("Layer templates")).toBeTruthy(), { timeout: 10_000 });
    await waitFor(() => expect(screen.getByRole("button", { name: "Add glow" })).toBeTruthy(), { timeout: 10_000 });
    expect(hangulOnScreen(document.body)).toEqual([]);
    expect([badge("layer-effects"), badge("layer-comps")]).toEqual(["Active 6", "Saved 1"]);
    for (const name of ["Black and white", "Color (CMYK)", "60L (manga standard)", "Star", "Outside"]) expect(screen.getAllByText(name).length).toBeGreaterThan(0);
  }, 30_000);

  it("효과를 끈 이미지와 저장한 보기가 없는 페이지의 배지도 영어다", async () => {
    render(<Shell selected={PLAIN_PICTURE} overrides={{ layerComps: [] }} />);
    await settled();
    expect([badge("layer-effects"), badge("layer-comps")]).toEqual(["Off", "0"]);
    expect(hangulOnScreen(document.body)).toEqual([]);
  }, 30_000);

  it("넓은 패널에서 속성 아래에 둔 목록, 전화기의 손잡이, 문서 탭의 미니맵에도 한글이 없다", async () => {
    render(<Shell selected={null} overrides={{ inspectorLayout: { ...DEFAULT_STUDIO_INSPECTOR_LAYOUT, primary: "properties" }, rightResize: { width: 480 } as StudioInspectorAsideModel["rightResize"] }} />);
    await settled();
    expect(screen.getByRole("region", { name: "Layers" })).toBeTruthy();
    expect(hangulOnScreen(document.body)).toEqual([]);
    cleanup();
    render(<Shell selected={null} overrides={{ isMobile: true, mobileSheet: "props", inspectorLayout: { ...DEFAULT_STUDIO_INSPECTOR_LAYOUT, primary: "document", document: "navigator" } }} />);
    expect(screen.getByRole("dialog", { name: "Work panel" })).toBeTruthy();
    expect(screen.getByRole("slider").getAttribute("aria-valuetext")).toBe("Sheet height medium");
    expect(hangulOnScreen(document.body)).toEqual([]);
  }, 30_000);

  it("선화를 SVG로 복사하면 이 페이지에 그린 획이 클립보드에 담긴다", async () => {
    const writeText = vi.fn(async (_svg: string) => {});
    vi.stubGlobal("navigator", { ...window.navigator, clipboard: { writeText } });
    try {
      render(<Shell selected={PICTURE} overrides={{ canvasW: 720 }} />);
      await settled();
      fireEvent.click(await screen.findByRole("button", { name: "Copy vector line art as SVG" }, { timeout: 10_000 }));
      await waitFor(() => expect(screen.getByText("Copied the vector line art as SVG (strokes: 1)")).toBeTruthy(), { timeout: 40_000 });
      expect(writeText.mock.calls[0]?.[0]).toMatch(/^<svg [^>]*width="720" height="1000"[\s\S]*#111111/u);
    } finally {
      vi.unstubAllGlobals();
    }
  }, 60_000);

  it("휴지통에서 되살리면 캔버스 위 안내도 영어다", async () => {
    const announce = vi.fn();
    render(<Shell selected={PICTURE} announce={announce} />);
    await settled();
    fireEvent.click(document.querySelector('[aria-label="More actions for selected layers"]')!);
    fireEvent.click(screen.getByRole("button", { name: "Delete selected" }));
    await waitFor(() => expect(document.querySelector("#studio-layer-picture")).toBeNull());
    fireEvent.click(screen.getAllByRole("button", { name: "Restore" })[0]!);
    expect(announce).toHaveBeenCalledWith("Layers restored from trash: 1");
    await waitFor(() => expect(document.querySelector("#studio-layer-picture")).toBeTruthy());
  }, 30_000);
});

describe("영어 화면의 레이어 효과", () => {
  function Effects() {
    const [stack, setStack] = useState<StudioLayerEffectsStack>({ effects: [] });
    return <StudioLayerEffectsStackPanel stack={stack} onChange={setStack} onCommitBlendMode={vi.fn()} deletedTrashEntries={[]} />;
  }

  it("효과마다 더하고 펼치고 지우고 되살려도 한글이 남지 않는다", () => {
    const { container } = render(<Effects />);
    for (const [add, name] of [["Add glow", "Glow (outer)"], ["Add shadow", "Drop shadow"], ["Add emboss", "Emboss"], ["Add outline", "Outline"]] as const) {
      fireEvent.click(screen.getByRole("button", { name: add }));
      expect(hangulOnScreen(container), name).toEqual([]);
      fireEvent.click(screen.getByRole("button", { name: "Turn effect off" }));
      expect(hangulOnScreen(container), name).toEqual([]);
      fireEvent.click(screen.getByRole("button", { name: "Delete effect" }));
      expect(container.textContent).toContain(`Deleted effect: ${name}`);
      expect(hangulOnScreen(container), name).toEqual([]);
    }
    expect(container.textContent).toContain("in trash: 4");
  });
});

describe("영어 화면의 레이어 보기와 템플릿", () => {
  const layers = [{ id: "picture", visible: true, opacity: 1 }];

  it("저장하고 이름을 고치고 덮어쓰고 지우는 말에 한글이 남지 않는다", async () => {
    const saved: StudioLayerComp[][] = [];
    const { container } = render(<StudioLayerCompsPanel layers={layers} comps={[VIEW]} activeCompId="view-1" onApplyComp={vi.fn()} onBatchExportPlan={vi.fn()} onCompsChange={(next) => { saved.push([...next]); }} />);
    await waitFor(() => expect(screen.getByText("Layer templates")).toBeTruthy(), { timeout: 10_000 });
    expect(hangulOnScreen(container)).toEqual([]);
    fireEvent.click(screen.getByRole("button", { name: "Save current view" }));
    expect(hangulOnScreen(container)).toEqual([]);
    fireEvent.click(screen.getByRole("button", { name: "Save view" }));
    expect(saved.at(-1)?.at(-1)?.name).toBe("View 2");
    fireEvent.click(screen.getByRole("button", { name: "Replace view Line art only with the current layers" }));
    expect(hangulOnScreen(container)).toEqual([]);
    fireEvent.click(screen.getByRole("button", { name: "Delete saved view Line art only" }));
    expect(hangulOnScreen(container)).toEqual([]);
    fireEvent.click(screen.getByRole("button", { name: "Rename view" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Rename view Line art only" }), { target: { value: " " } });
    fireEvent.click(screen.getByRole("button", { name: "Save view name" }));
    expect(screen.getByRole("alert").textContent).toMatch(/^Enter a name/u);
    expect(hangulOnScreen(container)).toEqual([]);
  }, 30_000);

  it("기본 템플릿을 펼치면 페이지에 생기는 폴더와 레이어 이름도 영어다", async () => {
    const apply = vi.fn();
    const { container } = render(<StudioLayerCompsPanel layers={layers} onApplyComp={vi.fn()} onApplyLayerTemplate={apply} lineArt={{ elements: [LINE], groups: [], width: 100, height: 100, selectedIds: [] }} />);
    await waitFor(() => expect(screen.getByText("Layer templates")).toBeTruthy(), { timeout: 10_000 });
    const buttons = screen.getAllByRole("button", { name: /^Apply \(\d+\)$/u });
    expect(buttons).toHaveLength(listAllLayerTemplates().length);
    for (const button of buttons) fireEvent.click(button);
    const names = apply.mock.calls.flatMap(([made, template]) => [template.name, ...made.groups, ...made.layers].map((item: string | { name: string }) => typeof item === "string" ? item : item.name));
    expect(names.length).toBeGreaterThan(40);
    expect(names.filter((name) => /[가-힣]/u.test(name))).toEqual([]);
    expect(new Set(names).size).toBe(names.length);
    // 펼칠 때마다 ID가 다르다. 페이지마다 같으면 한 페이지에서 파랗게 본 폴더가 다른 페이지에서도 파랗게 보인다.
    const ids = apply.mock.calls.flatMap(([made]) => [...made.groups, ...made.layers].map(({ id }: { id: string }) => id));
    expect(new Set(ids).size).toBe(ids.length);
    fireEvent.click(screen.getByRole("button", { name: "Save the current layers as a template" }));
    const status = () => container.querySelector("details p[role='status']")?.textContent;
    expect(status()).toBe("Saved the template “My layers (1)”.");
    fireEvent.click(screen.getByRole("button", { name: "Copy vector line art as SVG" }));
    await waitFor(() => expect(status()).toMatch(/^(Copied the vector line art|Nothing was copied)/u), { timeout: 40_000 });
    expect(hangulOnScreen(container)).toEqual([]);
  }, 30_000);
});
