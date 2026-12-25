// @vitest-environment jsdom

import {
  cleanup,
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { StudioUnifiedAssetWorkspace } from "./StudioUnifiedAssetWorkspace";
import { StudioUnifiedAssetWorkspaceSessionProvider } from "./asset-workspace/StudioUnifiedAssetWorkspaceSessionProvider";

import type { SceneTemplate } from "./workspace/scene-templates";
import type { StudioUnifiedAssetItem } from "./workspace/unified-asset-catalog";

vi.mock("./StudioUnifiedAssetPreviewSurface", () => ({
  StudioUnifiedAssetPreviewSurface: ({
    preview,
    mode = "thumbnail",
  }: {
    preview: { kind: string };
    mode?: string;
  }) => (
    <div data-testid={`preview-${preview.kind}`} data-preview-mode={mode}>
      {preview.kind}
    </div>
  ),
}));

const template: SceneTemplate = {
  id: "conversation",
  label: "교실 대화 장면",
  category: "school",
  description: "프레임과 말풍선이 포함된 장면",
  build: () => [
    {
      type: "frame",
      x: 20,
      y: 20,
      width: 680,
      height: 420,
      bgColor: "#ffffff",
    },
    {
      type: "bubble",
      variant: "speech",
      text: "안녕",
      x: 50,
      y: 60,
      width: 180,
      height: 80,
      fill: "#ffffff",
      textFill: "#111111",
      rotation: 0,
    },
  ],
};

const items: readonly StudioUnifiedAssetItem[] = [
  {
    id: "scene:school",
    category: "scene",
    scope: "studio",
    title: "비 오는 밤 학교",
    description: "학원 배경",
    categoryLabel: "2D 배경",
    keywords: ["학교", "밤", "비"],
    badges: ["검수 추천"],
    preview: {
      kind: "svg",
      svg: '<svg xmlns="http://www.w3.org/2000/svg" width="720" height="480"><rect width="720" height="480" fill="#223"/></svg>',
    },
    useMode: "insert",
    useLabel: "배경 삽입",
    discoverability: "featured",
    sortPriority: 100,
    source: {
      kind: "background",
      value: {
        id: "school",
        label: "학교",
        genre: "학원",
        width: 720,
        height: 480,
        svg: '<svg xmlns="http://www.w3.org/2000/svg" width="720" height="480"><rect width="720" height="480" fill="#223"/></svg>',
      },
    },
  },
  {
    id: "scene-template:conversation",
    category: "scene",
    scope: "studio",
    title: template.label,
    description: template.description,
    categoryLabel: "장면 템플릿",
    keywords: ["학교", "대화", "장면"],
    badges: ["장면 레시피"],
    preview: { kind: "none" },
    useMode: "apply",
    useLabel: "장면 배치",
    discoverability: "featured",
    sortPriority: 95,
    source: { kind: "scene-template", value: template },
  },
  {
    id: "3d:chair",
    category: "3d",
    scope: "studio",
    title: "교실 의자",
    description: "3D 소품",
    categoryLabel: "몸 소품",
    keywords: ["학교", "의자", "3d"],
    badges: ["3D"],
    preview: { kind: "none" },
    useMode: "open",
    useLabel: "3D 도구 열기",
    discoverability: "standard",
    sortPriority: 90,
    source: {
      kind: "object-3d",
      value: {
        id: "chair",
        kind: "vrm-prop",
        sourceId: "smartphone",
        label: "교실 의자",
        family: "prop-body",
        familyLabel: "몸 소품",
        keywords: ["의자"],
        hint: null,
        openTarget: "vrm-poser",
        defaultWidth: 280,
        defaultHeight: 280,
      },
    },
  },
  {
    id: "local:mine",
    category: "mine",
    scope: "mine",
    title: "내 창문 소품",
    description: "512 × 512px",
    categoryLabel: "내 에셋",
    keywords: ["창문"],
    badges: ["내 에셋"],
    preview: { kind: "image", src: "data:image/png;base64,AA==" },
    useMode: "insert",
    useLabel: "에셋 삽입",
    discoverability: "standard",
    sortPriority: 80,
    source: {
      kind: "local",
      value: {
        id: "mine",
        name: "내 창문 소품",
        dataUrl: "data:image/png;base64,AA==",
        width: 512,
        height: 512,
        createdAt: 1,
      },
    },
  },
  {
    id: "element:spark",
    category: "element",
    scope: "studio",
    title: "반짝 효과",
    description: "편집 가능한 벡터 효과",
    categoryLabel: "효과",
    keywords: ["반짝", "효과"],
    badges: ["벡터"],
    preview: {
      kind: "svg",
      svg: '<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32"><path d="M16 2L19 13L30 16L19 19L16 30L13 19L2 16L13 13Z"/></svg>',
    },
    useMode: "insert",
    useLabel: "요소 삽입",
    discoverability: "standard",
    sortPriority: 70,
    source: {
      kind: "element",
      value: {
        id: "spark",
        label: "반짝 효과",
        category: "effect",
        keywords: ["반짝", "효과"],
        width: 32,
        height: 32,
        svg: '<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32"><path d="M16 2L19 13L30 16L19 19L16 30L13 19L2 16L13 13Z"/></svg>',
      },
    },
  },
  {
    id: "scene:caution",
    category: "scene",
    scope: "studio",
    title: "출처 확인 배경",
    description: "사용 조건을 확인해야 하는 배경",
    categoryLabel: "2D 배경",
    keywords: ["권리", "출처"],
    badges: ["권리 미확인"],
    preview: {
      kind: "svg",
      svg: '<svg xmlns="http://www.w3.org/2000/svg" width="720" height="480"><rect width="720" height="480" fill="#eee"/></svg>',
    },
    useMode: "insert",
    useLabel: "배경 삽입",
    discoverability: "caution",
    sortPriority: 10,
    source: {
      kind: "background",
      value: {
        id: "caution",
        label: "출처 확인 배경",
        genre: "기타",
        width: 720,
        height: 480,
        svg: '<svg xmlns="http://www.w3.org/2000/svg" width="720" height="480"><rect width="720" height="480" fill="#eee"/></svg>',
      },
    },
  },
];

beforeEach(() => window.localStorage.clear());
afterEach(cleanup);

describe("StudioUnifiedAssetWorkspace", () => {
  it("searches every asset kind from one visual workspace", () => {
    render(
      <StudioUnifiedAssetWorkspace
        items={items}
        legacyContent={<div>기존 보관함</div>}
        onUseItem={vi.fn()}
        onOpenAi={vi.fn()}
      />,
    );

    fireEvent.change(screen.getByRole("searchbox", { name: "소재 통합 검색" }), {
      target: { value: "의자" },
    });

    expect(screen.getAllByText("교실 의자").length).toBeGreaterThan(0);
    expect(screen.queryByText("비 오는 밤 학교")).toBeNull();
  });

  it("inserts a safe asset directly without a review gate", async () => {
    const onUseItem = vi.fn().mockResolvedValue(true);
    render(
      <StudioUnifiedAssetWorkspace
        items={items}
        legacyContent={<div>기존 보관함</div>}
        onUseItem={onUseItem}
        onOpenAi={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "비 오는 밤 학교 배경 삽입" }));
    await waitFor(() => expect(onUseItem).toHaveBeenCalledWith(items[0], "auto"));
    expect(await screen.findByText("비 오는 밤 학교를 캔버스에 삽입했어요.")).toBeTruthy();
  });

  it("미리보기 더블클릭은 원고를 변경하지 않는다", () => {
    const onUseItem = vi.fn().mockResolvedValue(true);
    render(
      <StudioUnifiedAssetWorkspace
        items={items}
        legacyContent={<div>기존 보관함</div>}
        onUseItem={onUseItem}
        onOpenAi={vi.fn()}
      />,
    );

    fireEvent.doubleClick(screen.getByRole("button", { name: "비 오는 밤 학교 상세 미리보기" }));
    expect(onUseItem).not.toHaveBeenCalled();
  });

  it("미리보기의 Enter·Space·클릭은 삽입 없이 상세를 선택한다", async () => {
    const onUseItem = vi.fn().mockResolvedValue(true);
    render(
      <StudioUnifiedAssetWorkspace
        items={items}
        legacyContent={<div>기존 보관함</div>}
        onUseItem={onUseItem}
        onOpenAi={vi.fn()}
      />,
    );

    const card = screen.getByRole("button", { name: "비 오는 밤 학교 상세 미리보기" });
    fireEvent.keyDown(card, { key: "Enter" });
    fireEvent.keyDown(card, { key: " " });
    fireEvent.click(card);
    expect(onUseItem).not.toHaveBeenCalled();
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("heading", { name: "비 오는 밤 학교", level: 3 })));
    fireEvent.click(screen.getByRole("button", { name: "목록으로" }));
    await waitFor(() => expect(document.activeElement).toBe(card));
    fireEvent.click(screen.getByRole("button", { name: "비 오는 밤 학교 배경 삽입" }));
    await waitFor(() => expect(onUseItem).toHaveBeenCalledOnce());
  });

  it("shows an interactive 3D detail preview and routes the selected model", async () => {
    const onUseItem = vi.fn().mockResolvedValue(true);
    const { container } = render(
      <StudioUnifiedAssetWorkspace
        items={items}
        legacyContent={<div>기존 보관함</div>}
        onUseItem={onUseItem}
        onOpenAi={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "교실 의자 상세 미리보기" }));
    const detail = container.querySelector('[data-studio-asset-detail="3d:chair"]');
    expect(detail).toBeTruthy();
    expect(within(detail as HTMLElement).getByTestId("preview-three").getAttribute("data-preview-mode")).toBe("interactive");

    fireEvent.click(screen.getByRole("button", { name: "교실 의자 3D 도구 열기" }));
    await waitFor(() => expect(onUseItem).toHaveBeenCalledWith(items[2], "auto"));
  });

  it("renders scene templates as a visual scene recipe", () => {
    render(
      <StudioUnifiedAssetWorkspace
        items={items}
        legacyContent={<div>기존 보관함</div>}
        onUseItem={vi.fn()}
        onOpenAi={vi.fn()}
      />,
    );

    expect(screen.getAllByTestId("preview-scene-template").length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole("button", { name: "교실 대화 장면 상세 미리보기" }));
    expect(screen.getByText("프레임 1")).toBeTruthy();
    expect(screen.getByText("말풍선 1")).toBeTruthy();
  });

  it("requires an explicit rights acknowledgement only for caution assets", async () => {
    const onUseItem = vi.fn().mockResolvedValue(true);
    const { container } = render(
      <StudioUnifiedAssetWorkspace
        items={items}
        legacyContent={<div>기존 보관함</div>}
        onUseItem={onUseItem}
        onOpenAi={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "출처 확인 배경 배경 삽입" }));
    expect(onUseItem).not.toHaveBeenCalled();
    expect(await screen.findByText(/권리와 출처 확인이 필요한 소재/)).toBeTruthy();

    const detail = container.querySelector('[data-studio-asset-detail="scene:caution"]');
    expect(detail).toBeTruthy();
    fireEvent.click(within(detail as HTMLElement).getByRole("checkbox"));
    fireEvent.click(within(detail as HTMLElement).getByRole("button", { name: "배경 삽입" }));
    await waitFor(() => expect(onUseItem).toHaveBeenCalledWith(items[5], "auto"));
  });

  it("권리 확인 소재도 미리보기에서 삽입하지 않고 명시적 삽입에서 확인을 요구한다", async () => {
    const onUseItem = vi.fn().mockResolvedValue(true);
    render(
      <StudioUnifiedAssetWorkspace
        items={items}
        legacyContent={<div>기존 보관함</div>}
        onUseItem={onUseItem}
        onOpenAi={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "출처 확인 배경 상세 미리보기" }));
    expect(onUseItem).not.toHaveBeenCalled();
    expect(screen.getByRole("checkbox")).toBeTruthy();
    expect((screen.getByRole("button", { name: "배경 삽입" }) as HTMLButtonElement).disabled).toBe(true);

    fireEvent.keyDown(screen.getByRole("button", { name: "출처 확인 배경 상세 미리보기" }), { key: "Enter" });
    expect(onUseItem).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "출처 확인 배경 배경 삽입" }));
    expect(await screen.findByText(/권리와 출처 확인이 필요한 소재/)).toBeTruthy();
  });

  it("상세 하단의 권리 확인은 본문으로 이동하고 동의 전 적용을 허용하지 않는다", async () => {
    const onUseItem = vi.fn().mockResolvedValue(true);
    render(
      <StudioUnifiedAssetWorkspace
        items={items}
        legacyContent={null}
        onUseItem={onUseItem}
        onOpenAi={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "출처 확인 배경 상세 미리보기" }));

    const actions = screen.getByRole("group", { name: "선택한 소재 적용" });
    const apply = within(actions).getByRole("button", { name: "배경 삽입" });
    expect(within(actions).getAllByRole("button", { name: "배경 삽입" })).toHaveLength(1);
    const acknowledgement = screen.getByRole("checkbox");
    const rightsLabel = acknowledgement.parentElement;
    if (!rightsLabel) throw new Error("권리 확인 본문이 없습니다");
    const scrollIntoView = vi.fn();
    Object.defineProperty(rightsLabel, "scrollIntoView", { value: scrollIntoView });

    fireEvent.click(within(actions).getByRole("button", { name: "권리·출처 확인" }));
    expect(scrollIntoView).toHaveBeenCalledWith({ block: "center" });
    expect(document.activeElement).toBe(acknowledgement);
    expect((acknowledgement as HTMLInputElement).checked).toBe(false);
    expect((apply as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(apply);
    expect(onUseItem).not.toHaveBeenCalled();

    fireEvent.click(acknowledgement);
    expect(within(actions).queryByRole("button", { name: "권리·출처 확인" })).toBeNull();
    expect((apply as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(apply);
    await waitFor(() => expect(onUseItem).toHaveBeenCalledWith(items[5], "auto"));
  });

  it("상세 하단 적용도 검토 잠금 상태에서는 실행되지 않는다", () => {
    const onUseItem = vi.fn();
    render(
      <StudioUnifiedAssetWorkspace
        items={items}
        legacyContent={null}
        onUseItem={onUseItem}
        onOpenAi={vi.fn()}
        reviewLocked
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "비 오는 밤 학교 상세 미리보기" }));
    const actions = screen.getByRole("group", { name: "선택한 소재 적용" });
    const apply = within(actions).getByRole("button", { name: "배경 삽입" });
    expect((apply as HTMLButtonElement).disabled).toBe(true);
    expect(within(actions).getByText("검토 잠금을 해제한 뒤 추가할 수 있어요.")).toBeTruthy();
    fireEvent.click(apply);
    expect(onUseItem).not.toHaveBeenCalled();
  });

  it("keeps placement choices in the selected asset detail instead of before results", async () => {
    const onUseItem = vi.fn().mockResolvedValue(true);
    const { container } = render(
      <StudioUnifiedAssetWorkspace
        items={items}
        legacyContent={<div>기존 보관함</div>}
        selectionPlacementAvailable
        onUseItem={onUseItem}
        onOpenAi={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "내 창문 소품 상세 미리보기" }));
    const detail = container.querySelector('[data-studio-asset-detail="local:mine"]');
    expect(detail).toBeTruthy();
    fireEvent.click(within(detail as HTMLElement).getByRole("button", { name: "페이지 맞춤" }));
    fireEvent.click(within(detail as HTMLElement).getByRole("button", { name: "에셋 삽입" }));
    await waitFor(() => expect(onUseItem).toHaveBeenCalledWith(items[3], "page"));
  });

  it("persists favorites and recent use with the existing v1 storage contract", async () => {
    const onUseItem = vi.fn().mockResolvedValue(true);
    render(
      <StudioUnifiedAssetWorkspace
        items={items}
        legacyContent={<div>기존 보관함</div>}
        onUseItem={onUseItem}
        onOpenAi={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "비 오는 밤 학교 즐겨찾기 추가" }));
    fireEvent.click(screen.getByRole("button", { name: "비 오는 밤 학교 배경 삽입" }));
    await waitFor(() => expect(onUseItem).toHaveBeenCalled());
    const saved = window.localStorage.getItem("toonstudio-studio-insert-hub:v1") ?? "";
    expect(saved).toContain("scene:school");
  });

  it("exposes an explicit direct-drag handle for compatible assets", () => {
    render(
      <StudioUnifiedAssetWorkspace
        items={items}
        legacyContent={<div>기존 보관함</div>}
        onUseItem={vi.fn()}
        onOpenAi={vi.fn()}
      />,
    );

    const handle = screen.getByRole("button", { name: "비 오는 밤 학교 캔버스로 끌어 놓기" });
    expect(handle.getAttribute("draggable")).toBe("true");
    expect(handle.getAttribute("data-studio-insert-drag-handle")).toBe("true");
  });

  describe("찜과 최근 사용", () => {
    const KEY = "toonstudio-studio-insert-hub:v1";
    const saved = () => JSON.parse(window.localStorage.getItem(KEY) ?? "{}") as { favoriteIds?: string[]; recentIds?: string[] };
    const windowWith = (visible: readonly StudioUnifiedAssetItem[]) => (
      <StudioUnifiedAssetWorkspace items={visible} legacyContent={null} onUseItem={vi.fn()} onOpenAi={vi.fn()} />
    );
    const showRecent = () => {
      fireEvent.click(screen.getByText("필터·도구"));
      fireEvent.click(screen.getByRole("button", { name: "최근 사용" }));
    };

    it("새로고침한 뒤 내 소재를 읽기 전에 창을 열어도, 내 소재의 찜과 최근 사용이 남는다", () => {
      window.localStorage.setItem(KEY, JSON.stringify({ version: 1, favoriteIds: ["local:mine"], recentIds: ["local:mine", "element:spark"], placementMode: "auto" }));
      const builtIn = items.filter(({ scope }) => scope === "studio");
      const { rerender } = render(windowWith(builtIn));
      expect(saved()).toMatchObject({ favoriteIds: ["local:mine"], recentIds: ["local:mine", "element:spark"] });
      rerender(windowWith(items));
      showRecent();
      expect([...document.querySelectorAll<HTMLElement>("[data-studio-unified-asset]")].map((card) => card.dataset.studioUnifiedAsset)).toEqual(["local:mine", "element:spark"]);
    });

    it("끌어 놓아 넣은 소재도 최근 사용에 남고, 놓지 못한 소재는 남지 않는다", () => {
      render(windowWith(items));
      const drag = (title: string, dropEffect: DataTransfer["dropEffect"]) =>
        fireEvent.dragEnd(screen.getByRole("button", { name: `${title} 캔버스로 끌어 놓기` }), { dataTransfer: { dropEffect } });
      drag("비 오는 밤 학교", "none");
      expect(saved().recentIds).toEqual([]);
      drag("비 오는 밤 학교", "copy");
      drag("내 창문 소품", "copy");
      expect(saved().recentIds).toEqual(["local:mine", "scene:school"]);
      showRecent();
      expect(screen.getByRole("button", { name: "비 오는 밤 학교 캔버스로 끌어 놓기" })).toBeTruthy();
    });
  });

  it("filters by category and resets the discovery state", () => {
    render(
      <StudioUnifiedAssetWorkspace
        items={items}
        legacyContent={<div>기존 보관함</div>}
        onUseItem={vi.fn()}
        onOpenAi={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /2D 배경/ }));
    expect(screen.getAllByText("비 오는 밤 학교").length).toBeGreaterThan(0);
    expect(screen.queryByText("교실 대화 장면")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: /장면 레시피/ }));
    expect(screen.getAllByText("교실 대화 장면").length).toBeGreaterThan(0);
    expect(screen.queryByText("비 오는 밤 학교")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: /스토리 연출/ }));
    expect(screen.getAllByText("반짝 효과").length).toBeGreaterThan(0);
    expect(screen.queryByText("교실 의자")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "초기화" }));
    expect(screen.getAllByText("교실 의자").length).toBeGreaterThan(0);
  });

  it("keeps the existing library and marketplace reachable", () => {
    render(
      <StudioUnifiedAssetWorkspace
        items={items}
        legacyContent={<div data-testid="legacy-library">기존 보관함</div>}
        onUseItem={vi.fn()}
        onOpenAi={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "보관함 · 마켓" }));
    expect(screen.getByTestId("legacy-library")).toBeTruthy();
  });

  it("hands an unresolved search to the AI workspace", () => {
    const onOpenAi = vi.fn();
    render(
      <StudioUnifiedAssetWorkspace
        items={items}
        legacyContent={<div>기존 보관함</div>}
        onUseItem={vi.fn()}
        onOpenAi={onOpenAi}
      />,
    );

    fireEvent.change(screen.getByRole("searchbox", { name: "소재 통합 검색" }), {
      target: { value: "심해 우주 정거장" },
    });
    fireEvent.click(screen.getByRole("button", { name: "AI 도구에서 만들기" }));
    expect(onOpenAi).toHaveBeenCalledWith("심해 우주 정거장");
  });

  it("opens legacy library immediately for marketplace deep links", () => {
    render(
      <StudioUnifiedAssetWorkspace
        initialView="library"
        items={items}
        legacyContent={<div data-testid="deep-linked-library">기존 보관함</div>}
        onUseItem={vi.fn()}
        onOpenAi={vi.fn()}
      />,
    );

    expect(screen.getByTestId("deep-linked-library")).toBeTruthy();
    expect(screen.queryByRole("searchbox", { name: "소재 통합 검색" })).toBeNull();
  });

  it("reports a rejected route without a false success message", async () => {
    render(
      <StudioUnifiedAssetWorkspace
        items={items}
        legacyContent={<div>기존 보관함</div>}
        onUseItem={vi.fn().mockResolvedValue(false)}
        onOpenAi={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "교실 의자 3D 도구 열기" }));
    expect(await screen.findByText("현재 캔버스 상태에서는 이 소재를 사용할 수 없어요.")).toBeTruthy();
    expect(screen.queryByText("교실 의자 편집 도구를 열었어요.")).toBeNull();
  });

  it("숨겨진 이미지 가져오기 입력에도 화면 낭독기가 읽을 이름이 있다", () => {
    render(
      <StudioUnifiedAssetWorkspace
        items={items}
        legacyContent={<div>기존 보관함</div>}
        onUseItem={vi.fn()}
        onUseAction={vi.fn()}
        onUploadImage={vi.fn()}
        onOpenAi={vi.fn()}
      />,
    );

    // 빠른 삽입 줄(onUseAction 이 있을 때만 그려진다) 안의 sr-only + tabIndex -1 파일 입력도 label 규칙(axe critical)의 대상이다. 접근성 이름이 없으면 낭독기가 "편집 가능" 으로만 읽는다.
    const input = screen.getByLabelText("이미지 소재 업로드");
    if (!(input instanceof HTMLInputElement)) throw new Error("이미지 가져오기 입력이 파일 입력이 아니에요");
    expect(input.type).toBe("file");
    expect(input.accept).toBe("image/*");
  });

  it("반응형 하위 트리를 다시 마운트해도 검색·필터·선택·보기를 유지한다", async () => {
    const tree = (surface: string) => <StudioUnifiedAssetWorkspaceSessionProvider>
      <div key={surface}><StudioUnifiedAssetWorkspace items={items} legacyContent={<div>기존 보관함</div>} onUseItem={vi.fn()} onOpenAi={vi.fn()} /></div>
    </StudioUnifiedAssetWorkspaceSessionProvider>;
    const view = render(tree("desktop"));
    fireEvent.change(screen.getByRole("searchbox", { name: "소재 통합 검색" }), { target: { value: "학교" } });
    fireEvent.click(screen.getByRole("button", { name: "비 오는 밤 학교 즐겨찾기 추가" }));
    fireEvent.click(screen.getByText("필터·도구"));
    fireEvent.click(screen.getByRole("button", { name: /2D 배경/u }));
    fireEvent.click(screen.getByRole("button", { name: "즐겨찾기" }));
    fireEvent.click(screen.getByRole("button", { name: "작은 그리드" }));
    fireEvent.click(screen.getByRole("button", { name: "결과 1개 보기" }));
    fireEvent.click(screen.getByRole("button", { name: "비 오는 밤 학교 상세 미리보기" }));

    view.rerender(tree("mobile"));
    expect((screen.getByRole("searchbox", { name: "소재 통합 검색" }) as HTMLInputElement).value).toBe("학교");
    expect(screen.getByRole("heading", { level: 3, name: "비 오는 밤 학교" })).toBeTruthy();
    expect(view.container.querySelector("[data-studio-asset-results-grid]")?.getAttribute("data-density")).toBe("compact");
    expect(view.container.querySelector(".studio-unified-assets__filter-current")?.textContent).toContain("2D 배경");
    expect(view.container.querySelector(".studio-unified-assets__filter-current")?.textContent).toContain("즐겨찾기");
    fireEvent.click(screen.getByRole("button", { name: "목록으로" }));
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: "비 오는 밤 학교 상세 미리보기" })));
    fireEvent.click(screen.getByRole("button", { name: "보관함 · 마켓" }));
    view.rerender(tree("desktop-again"));
    expect(screen.getByText("기존 보관함")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "통합 탐색" }));
    expect((screen.getByRole("searchbox", { name: "소재 통합 검색" }) as HTMLInputElement).value).toBe("학교");
  });

  it("삽입 처리 중 다시 마운트해도 권리 동의와 중복 삽입 방지를 유지한다", async () => {
    let finish: ((value: boolean) => void) | undefined;
    const pending = new Promise<boolean>((resolve) => { finish = resolve; });
    const onUseItem = vi.fn(() => pending);
    const tree = (surface: string) => <StudioUnifiedAssetWorkspaceSessionProvider>
      <div key={surface}><StudioUnifiedAssetWorkspace items={items} legacyContent={null} onUseItem={onUseItem} onOpenAi={vi.fn()} /></div>
    </StudioUnifiedAssetWorkspaceSessionProvider>;
    const view = render(tree("desktop"));
    fireEvent.change(screen.getByRole("searchbox", { name: "소재 통합 검색" }), { target: { value: "권리" } });
    fireEvent.click(screen.getByRole("button", { name: "출처 확인 배경 상세 미리보기" }));
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.click(screen.getByRole("button", { name: "배경 삽입" }));
    expect(onUseItem).toHaveBeenCalledOnce();

    view.rerender(tree("mobile"));
    expect((screen.getByRole("checkbox") as HTMLInputElement).checked).toBe(true);
    const footer = screen.getByRole("group", { name: "선택한 소재 적용" });
    const pendingApply = within(footer).getByRole("button", { name: "처리 중…" });
    expect((pendingApply as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(pendingApply);
    expect(onUseItem).toHaveBeenCalledOnce();
    const apply = screen.getByRole("button", { name: "출처 확인 배경 배경 삽입" });
    expect((apply as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(apply);
    expect(onUseItem).toHaveBeenCalledOnce();
    await act(async () => { if (!finish) throw new Error("삽입 완료 콜백이 없습니다"); finish(true); });
    await waitFor(() => expect((screen.getByRole("button", { name: "배경 삽입" }) as HTMLButtonElement).disabled).toBe(false));
    expect(screen.getByText("출처 확인 배경을 캔버스에 삽입했어요.")).toBeTruthy();
    expect(window.localStorage.getItem("toonstudio-studio-insert-hub:v1")).toContain("scene:caution");
    fireEvent.change(screen.getByRole("searchbox", { name: "소재 통합 검색" }), { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: "비 오는 밤 학교 상세 미리보기" }));
    fireEvent.click(screen.getByRole("button", { name: "출처 확인 배경 상세 미리보기" }));
    expect((screen.getByRole("checkbox") as HTMLInputElement).checked).toBe(false);
  });

  it("stale discover 세션이 남아 있어도 initialView=library로 마운트하면 보관함·마켓 탭을 연다", async () => {
    const view = render(
      <StudioUnifiedAssetWorkspaceSessionProvider>
        <div key="first">
          <StudioUnifiedAssetWorkspace
            initialView="discover"
            items={items}
            legacyContent={<div data-testid="community-legacy">커뮤니티 보관함</div>}
            onUseItem={vi.fn()}
            onOpenAi={vi.fn()}
          />
        </div>
      </StudioUnifiedAssetWorkspaceSessionProvider>,
    );
    // 명시적으로 통합 탐색을 눌러 세션에 stale view="discover"를 기록한다.
    fireEvent.click(screen.getByRole("button", { name: "통합 탐색" }));
    expect(screen.getByRole("searchbox", { name: "소재 통합 검색" })).toBeTruthy();

    // 새 마운트에서 assetTab="community" -> initialView="library"로 열리면 즉시 보관함·마켓을 표시한다.
    view.rerender(
      <StudioUnifiedAssetWorkspaceSessionProvider>
        <div key="second">
          <StudioUnifiedAssetWorkspace
            initialView="library"
            items={items}
            legacyContent={<div data-testid="community-legacy">커뮤니티 보관함</div>}
            onUseItem={vi.fn()}
            onOpenAi={vi.fn()}
          />
        </div>
      </StudioUnifiedAssetWorkspaceSessionProvider>,
    );

    expect(await screen.findByTestId("community-legacy")).toBeTruthy();
    expect(screen.getByRole("button", { name: "보관함 · 마켓" }).getAttribute("aria-pressed")).toBe("true");
  });
});
