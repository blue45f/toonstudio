// @vitest-environment jsdom

import { MemoryRouter } from "react-router-dom";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import type {
  StudioUnifiedAssetItem,
  StudioUnifiedAssetSource,
} from "./workspace/unified-asset-catalog";
import type { StudioToolBeltContentProps } from "./StudioToolBeltContent";

import { StudioAssetToolPopoverWorkspace } from "./StudioAssetToolPopoverWorkspace";
import { StudioArtworkSelectionContext, type StudioArtworkSelection } from "./cuttoon-editor/studio-artwork-selection";
import { renderStudioArtworkProp } from "./cuttoon-editor/studio-artwork-prop-source";
import { useApp } from "@/shared/lib/store";

vi.mock("./cuttoon-editor/studio-artwork-prop-source", () => ({ renderStudioArtworkProp: vi.fn() }));
vi.mock("./reverse-kit/StudioReverseAssetKitPanel", () => ({
  StudioReverseAssetKitPanel: ({ propsOnly, initialSourceDataUrl }: { propsOnly?: boolean; initialSourceDataUrl?: string }) => (
    <output data-testid="prop-preview">{propsOnly && initialSourceDataUrl}</output>
  ),
}));

const mocks = vi.hoisted(() => ({
  catalog: [] as StudioUnifiedAssetItem[],
}));

vi.mock("./studio-bg-scenes", () => ({ BG_SCENES: [] }));
vi.mock("./workspace/bg-scenes-extra", () => ({ BG_SCENES_EXTRA: [] }));
vi.mock("./workspace/scene-templates", () => ({ SCENE_TEMPLATES: [] }));
vi.mock("./assets/serial-reverse-asset-store", () => ({
  loadSerialReverseAssetCache: vi.fn(async () => []),
  readSerialReverseAssetMetadata: vi.fn(async () => null),
}));
vi.mock("./StudioAssetLegacyPanel", () => ({
  StudioAssetLegacyPanel: () => (
    <div data-testid="legacy-panel">기존 보관함</div>
  ),
}));
vi.mock("./StudioAssetToolPopoverBody", () => ({
  StudioAssetToolPopoverBody: () => (
    <div data-testid="legacy-body">기존 도구</div>
  ),
}));
vi.mock("./StudioUnifiedAssetPreviewSurface", () => ({
  StudioUnifiedAssetPreviewSurface: ({ preview }: { preview: { kind: string } }) => (
    <div data-testid={`preview-${preview.kind}`}>미리보기</div>
  ),
}));
vi.mock("./workspace/unified-asset-catalog", async (importOriginal) => {
  const actual = await importOriginal<
    typeof import("./workspace/unified-asset-catalog")
  >();
  return {
    ...actual,
    buildStudioUnifiedAssetCatalog: vi.fn(() => mocks.catalog),
  };
});

function contractForSource(source: StudioUnifiedAssetSource): {
  useMode: StudioUnifiedAssetItem["useMode"];
  useLabel: string;
} {
  if (source.kind === "scene-template") {
    return { useMode: "apply", useLabel: "장면 배치" };
  }
  if (source.kind === "object-3d") {
    return { useMode: "open", useLabel: "3D 도구 열기" };
  }
  if (source.kind === "native-tool") {
    return { useMode: "open", useLabel: "도구 열기" };
  }
  return { useMode: "insert", useLabel: "캔버스에 삽입" };
}

function createItem(source: StudioUnifiedAssetSource): StudioUnifiedAssetItem {
  const contract = contractForSource(source);
  return {
    id: "test:item",
    category:
      source.kind === "object-3d"
        ? "3d"
        : source.kind === "local"
          ? "mine"
          : source.kind === "background" || source.kind === "scene-template"
            ? "scene"
            : "element",
    scope: source.kind === "local" ? "mine" : "studio",
    title: "테스트 에셋",
    description: "테스트 설명",
    categoryLabel: "테스트",
    keywords: ["테스트"],
    badges: ["검증"],
    preview: { kind: "none" },
    ...contract,
    discoverability: "standard",
    sortPriority: 1,
    source,
  };
}

function createToolBelt(overrides: Record<string, unknown> = {}) {
  const stableHandlers = {
    addBgScene: vi.fn(),
    addCatalogElement: vi.fn(),
    addRenderedImage: vi.fn(() => true),
    addSceneTemplate: vi.fn(async () => undefined),
    addText: vi.fn(),
    applyAiAssistPresetPrompt: vi.fn(),
    onPickImage: vi.fn(async () => undefined),
    openStudioObjectInsert: vi.fn(),
  };
  const setMenu = vi.fn();
  const toolBelt = {
    menu: "asset",
    assetTab: "mine",
    activeSurfaceReviewLocked: false,
    assets: [],
    canvasH: 1_200,
    sceneTemplates: { templates: [] },
    selected: null,
    studioOptionalAssets: { bgSceneSections: [] },
    stableHandlers,
    setBg3dOpen: vi.fn(),
    setMenu,
    ...overrides,
  } as unknown as StudioToolBeltContentProps;
  return { toolBelt, stableHandlers, setMenu };
}

async function clickAssetUseButton(item: StudioUnifiedAssetItem): Promise<void> {
  fireEvent.click(
    await screen.findByRole("button", {
      name: `${item.title} ${item.useLabel}`,
    }),
  );
}

async function renderRoute(source: StudioUnifiedAssetSource) {
  const item = createItem(source);
  mocks.catalog = [item];
  const context = createToolBelt();
  render(<StudioAssetToolPopoverWorkspace toolBelt={context.toolBelt} />);
  await clickAssetUseButton(item);
  return { ...context, item };
}

beforeAll(async () => {
  await Promise.all([
    import("./StudioUnifiedAssetToolPopoverContent"),
    import("./StudioUnifiedAssetToolPopoverContentDirectDrag"),
  ]);
});

afterEach(cleanup);
beforeEach(() => {
  mocks.catalog = [];
  window.localStorage.clear();
});

describe("StudioAssetToolPopoverWorkspace", () => {
  it("현재 선택만 소품 패널에 전달하고 선택 변경·취소·잠금 뒤에는 늦은 미리보기를 무시한다", async () => {
    const { toolBelt, stableHandlers, setMenu } = createToolBelt();
    const selection: StudioArtworkSelection = {
      ownerId: useApp.getState().userId, documentKey: "work", pageId: "page", locked: false,
      elements: [{ type: "image", id: "flower", src: "data:image/png;base64,AA==", width: 24, height: 18, x: 0, y: 0, rotation: 0 }],
      groups: [], hidden: new Set(), ids: ["flower"], pixels: null, pixelOwner: () => null,
      rasterContext: () => { throw new Error("단일 그림은 페이지를 읽지 않음"); },
      captureValidity: () => () => true,
    };
    const workspace = (value: StudioArtworkSelection) => (
      <StudioArtworkSelectionContext.Provider value={value}>
        <StudioAssetToolPopoverWorkspace toolBelt={toolBelt} />
      </StudioArtworkSelectionContext.Provider>
    );
    const renderSource = vi.mocked(renderStudioArtworkProp);
    const ready = { ok: true, dataUrl: "data:image/png;base64,AQ==" } as const;
    const label = { name: "선택한 그림으로 3D 소품 만들기" };
    const view = render(workspace({ ...selection, ids: [] }));
    await screen.findByRole("button", { name: "통합 탐색" });
    expect(screen.queryByRole("button", label)).toBeNull();
    view.rerender(workspace(selection));
    expect(renderSource).not.toHaveBeenCalled();
    renderSource.mockResolvedValueOnce(ready);
    fireEvent.click(screen.getByRole("button", label));
    expect((await screen.findByTestId("prop-preview")).textContent).toBe(ready.dataUrl);
    expect(renderSource.mock.calls[0]?.[0]).toBe(selection);
    const first = renderSource.mock.calls[0]?.[1];
    view.rerender(workspace({ ...selection, ids: ["other"] }));
    expect(first?.aborted).toBe(true);
    expect(screen.queryByTestId("prop-preview")).toBeNull();
    view.rerender(workspace(selection));
    let resolve: (value: typeof ready) => void = () => { throw new Error("렌더러 대기 전"); };
    renderSource.mockImplementationOnce(() => new Promise((done) => { resolve = done; }));
    fireEvent.click(screen.getByRole("button", label));
    await waitFor(() => expect(renderSource).toHaveBeenCalledTimes(2));
    fireEvent.click(screen.getByRole("button", { name: "준비 취소" }));
    expect(renderSource.mock.calls[1]?.[1].aborted).toBe(true);
    await act(async () => resolve(ready));
    expect(screen.queryByTestId("prop-preview")).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole("button", label));
    view.rerender(workspace({ ...selection, locked: true }));
    expect(screen.getByRole("button", label).hasAttribute("disabled")).toBe(true);
    expect(stableHandlers.onPickImage).not.toHaveBeenCalled();
    expect(stableHandlers.addRenderedImage).not.toHaveBeenCalled();
    expect(setMenu).not.toHaveBeenCalled();
  });
  it.each([
    ["background", false],
    ["element", false],
    ["background", true],
    ["element", true],
  ] as const)("reports the actual %s insertion outcome: %s", async (kind, accepted) => {
    const source: StudioUnifiedAssetSource = kind === "background"
      ? { kind, value: { id: "bg", label: "배경", genre: "학원" } }
      : {
          kind,
          value: {
            id: "element",
            label: "요소",
            category: "shape",
            keywords: [],
            width: 10,
            height: 10,
            svg: '<svg xmlns="http://www.w3.org/2000/svg"/>',
          },
        };
    const item = createItem(source);
    mocks.catalog = [item];
    const { toolBelt, stableHandlers } = createToolBelt();
    const insert = kind === "background"
      ? stableHandlers.addBgScene
      : stableHandlers.addCatalogElement;
    insert.mockReturnValue(accepted);
    render(<StudioAssetToolPopoverWorkspace toolBelt={toolBelt} />);
    await clickAssetUseButton(item);
    if (accepted) {
      expect(await screen.findByText("테스트 에셋을 캔버스에 삽입했어요.")).toBeTruthy();
    } else {
      expect(await screen.findByText("현재 캔버스 상태에서는 이 소재를 사용할 수 없어요.")).toBeTruthy();
      expect(screen.queryByText("테스트 에셋을 캔버스에 삽입했어요.")).toBeNull();
    }
  });

  it("opens community deep links inside the same workspace", async () => {
    const { toolBelt } = createToolBelt({ assetTab: "community" });
    render(<StudioAssetToolPopoverWorkspace toolBelt={toolBelt} />);

    expect(await screen.findByTestId("legacy-panel")).toBeTruthy();
    expect(screen.getByRole("button", { name: "보관함 · 마켓" }).getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: "통합 탐색" }));
    expect(await screen.findByRole("searchbox", { name: "소재 통합 검색" })).toBeTruthy();
  });

  it("실제 클립 메뉴는 대표 요소가 없는 다중 선택을 저장하고 잘린 클리핑은 막는다", async () => {
    const { StudioAssetToolPopoverBody } = await vi.importActual<typeof import("./StudioAssetToolPopoverBody")>("./StudioAssetToolPopoverBody");
    const saveSelectionAsClip = vi.fn();
    const image = { type: "image", src: "data:image/png;base64,AA==", width: 22, height: 20, x: 5, y: 0, rotation: 0 };
    const elements = [{ ...image, id: "아래" }, { ...image, id: "위", clipBelow: true }];
    function menu(marqueeIds: string[]) {
      const { toolBelt } = createToolBelt({
        menu: "clip", clips: [], elements, marqueeIds, activePage: { elements, groups: [] },
        stableHandlers: { saveSelectionAsClip },
      });
      return <MemoryRouter><StudioAssetToolPopoverBody toolBelt={toolBelt} /></MemoryRouter>;
    }
    const view = render(menu(["위", "아래"]));
    const button = screen.getByRole("button", { name: /선택을 클립으로 저장.*2개/u });
    expect(button).toHaveProperty("disabled", false);
    fireEvent.click(button);
    expect(saveSelectionAsClip).toHaveBeenCalledOnce();
    view.rerender(menu(["위"]));
    expect(button).toHaveProperty("disabled", true);
    expect(button.getAttribute("aria-describedby")).toBe(screen.getByRole("status").id);
    fireEvent.click(button);
    expect(saveSelectionAsClip).toHaveBeenCalledOnce();
  });

  it("falls back to the owned legacy body outside the asset menu", () => {
    const { toolBelt } = createToolBelt({ menu: "scene" });
    render(<StudioAssetToolPopoverWorkspace toolBelt={toolBelt} />);
    expect(screen.getByTestId("legacy-body")).toBeTruthy();
  });

  it("renders one integrated workspace without the previous duplicate subtabs", async () => {
    const { toolBelt } = createToolBelt();
    render(<StudioAssetToolPopoverWorkspace toolBelt={toolBelt} />);
    const workspace = await screen.findByRole("region", { name: "통합 소재 작업 공간" });
    expect(screen.getAllByRole("region", { name: "통합 소재 작업 공간" })).toHaveLength(1);
    const controls = within(workspace);
    expect(controls.getByRole("searchbox", { name: "소재 통합 검색" })).toBeTruthy();
    expect(controls.getAllByRole("button", { name: "통합 탐색" })).toHaveLength(1);
    expect(controls.getAllByRole("button", { name: "보관함 · 마켓" })).toHaveLength(1);
    expect(controls.getByRole("button", { name: "통합 탐색" }).getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(controls.getByRole("button", { name: "보관함 · 마켓" }));
    expect(await controls.findByTestId("legacy-panel")).toBeTruthy();
    expect(controls.getByRole("button", { name: "보관함 · 마켓" }).getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(controls.getByRole("button", { name: "통합 탐색" }));
    expect(controls.getByRole("searchbox", { name: "소재 통합 검색" })).toBeTruthy();
    expect(controls.getByRole("button", { name: "통합 탐색" }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.queryByRole("button", { name: "소재 탭" })).toBeNull();
  });

  it("routes backgrounds through the existing background inserter", async () => {
    const source = {
      kind: "background" as const,
      value: { id: "bg", label: "배경", genre: "학원" },
    };
    const { stableHandlers } = await renderRoute(source);
    await waitFor(() =>
      expect(stableHandlers.addBgScene).toHaveBeenCalledWith(source.value),
    );
  });

  it("applies scene templates directly to the current page", async () => {
    const source = {
      kind: "scene-template" as const,
      value: {
        id: "scene",
        label: "장면",
        category: "romance",
        description: "장면",
        build: () => [],
      },
    };
    const { stableHandlers, setMenu } = await renderRoute(source);
    await waitFor(() =>
      expect(stableHandlers.addSceneTemplate).toHaveBeenCalledWith(source.value),
    );
    expect(setMenu).not.toHaveBeenCalledWith("scene");
  });

  it("routes vector elements through the catalog inserter", async () => {
    const source = {
      kind: "element" as const,
      value: {
        id: "element",
        label: "요소",
        category: "shape" as const,
        keywords: [],
        width: 10,
        height: 10,
        svg: '<svg xmlns="http://www.w3.org/2000/svg"/>',
      },
    };
    const { stableHandlers } = await renderRoute(source);
    await waitFor(() =>
      expect(stableHandlers.addCatalogElement).toHaveBeenCalledWith(source.value),
    );
  });

  it("routes 3D objects through the owned editable insert surface", async () => {
    const source = {
      kind: "object-3d" as const,
      value: {
        id: "chair",
        kind: "vrm-prop" as const,
        sourceId: "chair",
        label: "의자",
        family: "prop-body" as const,
        familyLabel: "몸 소품",
        keywords: [],
        hint: null,
        openTarget: "vrm-poser" as const,
        defaultWidth: 100,
        defaultHeight: 100,
      },
    };
    const { stableHandlers, setMenu } = await renderRoute(source);
    await waitFor(() => {
      expect(setMenu).toHaveBeenCalledWith(null);
      expect(stableHandlers.openStudioObjectInsert).toHaveBeenCalledWith({
        openTarget: "vrm-poser",
        sourceId: "chair",
      });
    });
  });

  it("routes local assets through rendered image insertion", async () => {
    const source = {
      kind: "local" as const,
      value: {
        id: "local",
        name: "내 에셋",
        dataUrl: "data:image/png;base64,AA==",
        width: 10,
        height: 10,
        createdAt: 1,
      },
    };
    const { stableHandlers } = await renderRoute(source);
    await waitFor(() =>
      expect(stableHandlers.addRenderedImage).toHaveBeenCalledWith(
        source.value.dataUrl,
        source.value.width,
        source.value.height,
        undefined,
        false,
        { name: source.value.name },
      ),
    );
  });

  it("넣을 자리를 페이지로 고르면 그 페이지 폭의 가운데에 놓는다", async () => {
    const source = {
      kind: "local" as const,
      value: { id: "local", name: "내 에셋", dataUrl: "data:image/png;base64,AA==", width: 200, height: 100, createdAt: 1 },
    };
    const item = createItem(source);
    mocks.catalog = [item];
    const { toolBelt, stableHandlers } = createToolBelt({ activePage: { id: "page", canvasW: 1_200, canvasH: 1_200, elements: [] } });
    render(<StudioAssetToolPopoverWorkspace toolBelt={toolBelt} />);
    // 놓을 자리는 소재를 고르면 나오는 자세히 칸에 있다.
    fireEvent.click(await screen.findByRole("button", { name: `${item.title} 상세 미리보기` }));
    fireEvent.click(await screen.findByRole("button", { name: "페이지 맞춤" }));
    await clickAssetUseButton(item);
    await waitFor(() => expect(stableHandlers.addRenderedImage).toHaveBeenCalledWith(
      source.value.dataUrl, 200, 100, undefined, undefined, expect.objectContaining({ x: 500, width: 200 }),
    ));
  });

  it("routes semantic native assets to their owned editor", async () => {
    const source = {
      kind: "native-tool" as const,
      value: {
        id: "bubble" as const,
        menu: "bubble" as const,
        title: "말풍선",
        description: "편집 가능한 말풍선",
        keywords: [],
      },
    };
    const { setMenu } = await renderRoute(source);
    await waitFor(() => expect(setMenu).toHaveBeenCalledWith("bubble"));
  });

  it("disables immediate mutations while the active surface is review-locked", async () => {
    const { toolBelt, stableHandlers } = createToolBelt({
      activeSurfaceReviewLocked: true,
    });
    render(<StudioAssetToolPopoverWorkspace toolBelt={toolBelt} />);

    const textButton = await screen.findByRole("button", { name: "텍스트" });
    expect((textButton as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(textButton);
    expect(stableHandlers.addText).not.toHaveBeenCalled();
  });

  it("blocks direct file input changes while review-locked", async () => {
    const { toolBelt, stableHandlers } = createToolBelt({
      activeSurfaceReviewLocked: true,
    });
    const view = render(<StudioAssetToolPopoverWorkspace toolBelt={toolBelt} />);
    await screen.findByRole("searchbox", { name: "소재 통합 검색" });
    const input = view.container.querySelector('input[type="file"]');
    if (!(input instanceof HTMLInputElement)) {
      throw new Error("에셋 워크스페이스 파일 입력이 없습니다.");
    }

    fireEvent.change(input, {
      target: {
        files: [new File(["pixel"], "locked.png", { type: "image/png" })],
      },
    });

    expect(
      await screen.findByText("검토 잠금을 해제한 뒤 이미지를 가져와 주세요."),
    ).toBeTruthy();
    expect(stableHandlers.onPickImage).not.toHaveBeenCalled();
  });

  it("hands empty-search context to the AI background tool", async () => {
    const { toolBelt, stableHandlers, setMenu } = createToolBelt();
    render(<StudioAssetToolPopoverWorkspace toolBelt={toolBelt} />);
    fireEvent.change(
      await screen.findByRole("searchbox", { name: "소재 통합 검색" }),
      { target: { value: "심해 정거장" } },
    );
    fireEvent.click(
      screen.getByRole("button", { name: "AI 도구에서 만들기" }),
    );
    expect(stableHandlers.applyAiAssistPresetPrompt).toHaveBeenCalledWith(
      "background",
      "심해 정거장",
    );
    expect(setMenu).toHaveBeenCalledWith("aiAssist");
  });
});
