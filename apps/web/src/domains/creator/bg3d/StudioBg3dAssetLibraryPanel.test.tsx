// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { StudioBg3dAssetLibraryPanel } from "./StudioBg3dAssetLibraryPanel";
import { copyStudioBg3dBundledEnvironmentLibraryEntries } from "./studio-bg3d-bundled-environment-library";
import { buildStudioBg3dAssetRightsViews } from "./studio-bg3d-asset-rights-view";

import type { Bg3dModelLibraryEntry } from "./bg3d-model-library";
import type { ComponentProps } from "react";

const downloadCanonicalStudioBg3dGlb = vi.hoisted(() => vi.fn());

vi.mock("./studio-bg3d-canonical-glb-download", () => {
  class MockDownloadError extends Error {
    constructor(readonly code: string) {
      super(code === "aborted" ? "정규화 GLB 저장을 취소했어요." : "정규화 GLB 저장 실패");
      this.name = "StudioBg3dCanonicalGlbDownloadError";
    }
  }
  return {
    downloadCanonicalStudioBg3dGlb,
    StudioBg3dCanonicalGlbDownloadError: MockDownloadError,
  };
});

type PanelProps = ComponentProps<typeof StudioBg3dAssetLibraryPanel>;

function createEntry(
  id: string,
  name: string,
  patch: Partial<Bg3dModelLibraryEntry> = {},
): Bg3dModelLibraryEntry {
  return {
    id,
    name,
    format: "glb",
    source: "indexed-db",
    thumbnail: null,
    createdAt: 1,
    updatedAt: 1,
    status: "verified",
    canUse: true,
    statusMessage: "검증된 GLB 모델입니다.",
    contentHash: null,
    byteSize: 1024,
    commercialUse: true,
    ...patch,
  };
}

function createDefaultProps(): PanelProps {
  return {
    entries: [createEntry("model-1", "기본 모델")],
    libraryStatus: "ready",
    deletingModelId: null,
    isUploading: false,
    importProgress: null,
    isRestoringScene: false,
    deviceProfileLabel: "데스크톱",
    onFileChange: vi.fn(),
    onCancelImport: vi.fn(),
    onAdd: vi.fn(),
    onDelete: vi.fn(),
  };
}

function renderPanel(overrides: Partial<PanelProps> = {}) {
  const props = { ...createDefaultProps(), ...overrides };
  return { props, ...render(<StudioBg3dAssetLibraryPanel {...props} />) };
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  downloadCanonicalStudioBg3dGlb.mockReset();
});

describe("StudioBg3dAssetLibraryPanel", () => {
  it("renders loading, error, empty, and no-result states", () => {
    const view = renderPanel({ entries: [], libraryStatus: "loading" });

    expect(screen.getByText("저장된 3D 모델을 불러오는 중이에요.")).toBeTruthy();
    expect(view.container.querySelector("section")?.getAttribute("aria-busy")).toBe("true");

    view.rerender(
      <StudioBg3dAssetLibraryPanel
        {...view.props}
        entries={[]}
        libraryStatus="error"
      />,
    );
    expect(screen.getByRole("alert").textContent).toContain("저장된 3D 모델 목록을 불러오지 못했어요.");

    view.rerender(
      <StudioBg3dAssetLibraryPanel
        {...view.props}
        entries={[]}
        libraryStatus="ready"
      />,
    );
    expect(screen.getByText(/가져온 3D 모델이 아직 없어요/)).toBeTruthy();

    view.rerender(
      <StudioBg3dAssetLibraryPanel
        {...view.props}
        entries={[createEntry("street", "거리 배경")]}
        libraryStatus="ready"
      />,
    );
    fireEvent.change(screen.getByLabelText("3D 모델 라이브러리 검색"), {
      target: { value: "교실" },
    });
    expect(screen.getByText("검색, 상태, 종류 필터와 일치하는 3D 모델이 없어요.")).toBeTruthy();
    expect(screen.getByText("표시 0/0개 · 데스크톱 기준")).toBeTruthy();
  });

  it("keeps bundled environments usable when only the local OPFS library is degraded", () => {
    const onAdd = vi.fn();
    const bundled = createEntry(
      "ts-bg3d-korean_school_rooftop-v1",
      "한국 학교 옥상",
      { source: "sample" },
    );
    renderPanel({
      entries: [bundled],
      libraryStatus: "degraded",
      onAdd,
    });

    expect(screen.getByRole("status").textContent).toContain(
      "번들 환경은 계속 사용할 수 있어요.",
    );
    const add = screen.getByRole("button", { name: "한국 학교 옥상 장면에 추가" });
    expect(add).toHaveProperty("disabled", false);
    fireEvent.click(add);
    expect(onAdd).toHaveBeenCalledOnce();
    expect(onAdd).toHaveBeenCalledWith(bundled.id);
    expect(screen.getByText("환경 · CC0")).toBeTruthy();
  });

  it("추천 배경과 세부 구도를 먼저 보여 주고 구도용 모형과 소형 세트의 원본을 각각 추가한다", () => {
    const entries = copyStudioBg3dBundledEnvironmentLibraryEntries();
    const model = entries.find(entry => entry.name === "웹툰 동네 버스 정류장");
    const layout = entries.find(entry => entry.name === "웹툰 학교 옥상 설비 플랫폼");
    if (!model || !layout) throw new Error("정류장 세트 또는 옥상 구도용 모형이 없습니다.");
    const { props } = renderPanel({ entries });
    expect(screen.getByRole("button", { name: "햇살 드는 유리온실 장면에 추가" })).toBeTruthy();
    expect(screen.getByRole("button", {
      name: "스타일라이즈드 카페 장면에 추가", description: /세부 구도 · 카페 카운터/u,
    })).toBeTruthy();
    expect(screen.queryByText(model.name)).toBeNull();
    const types = within(screen.getByRole("group", { name: "3D 모델 종류 필터" }));
    fireEvent.click(types.getByRole("button", { name: "소품" }));
    expect(screen.getByText("표시 4/4개 · 데스크톱 기준")).toBeTruthy();
    const wheel = screen.getByRole("button", { name: "탁상형 도예 물레 장면에 추가" });
    fireEvent.click(screen.getByRole("button", { name: "탁상형 도예 물레 권리 상세" }));
    const details = within(screen.getByRole("region", { name: "탁상형 도예 물레 권리 상세" }));
    expect(details.getByText(/Mini Electric Pottery Wheel · blue45f · VARCO 3D/u)).toBeTruthy();
    expect(details.getByRole("link", { name: "VARCO 3D 원본" }).getAttribute("href"))
      .toBe("https://3d.varco.ai/myAssets/1a1f3adf-5c56-4102-a36b-8186aef17a3d");
    expect(details.getByRole("link", { name: "CC BY 4.0 이용 조건" }).getAttribute("href"))
      .toBe("https://creativecommons.org/licenses/by/4.0/");
    fireEvent.click(wheel);
    expect(props.onAdd).toHaveBeenCalledWith("pottery-wheel");
    expect(screen.queryByText("구도용 모형")).toBeNull();
    expect(screen.queryByText(/소형 세트 ·/u)).toBeNull();
    fireEvent.click(types.getByRole("button", { name: "환경" }));
    const search = screen.getByRole("searchbox", { name: "3D 모델 라이브러리 검색" });
    fireEvent.change(search, { target: { value: "구도용 모형" } });
    expect(screen.getByText("표시 4/4개 · 데스크톱 기준")).toBeTruthy();
    const original = screen.getByRole("button", { name: layout.name + " 장면에 추가", description: /구도용 모형/u });
    expect(original.getAttribute("aria-describedby")).toContain("bg3d-model-rights-summary-" + layout.id);
    fireEvent.click(original);
    expect(props.onAdd).toHaveBeenCalledWith(layout.id);
    fireEvent.change(search, { target: { value: "소형 세트" } });
    expect(screen.getByText("표시 8/8개 · 데스크톱 기준")).toBeTruthy();
    fireEvent.change(search, { target: { value: "정류장" } });
    const add = screen.getByRole("button", { name: `${model.name} 장면에 추가`, description: /소형 세트 · 정류장 벤치 앞/u });
    expect(add.getAttribute("aria-describedby")).toContain(`bg3d-model-rights-summary-${model.id}`);
    fireEvent.click(add);
    expect(props.onAdd).toHaveBeenCalledWith(model.id);
  });

  it("searches, filters, and resets twelve-item pagination", () => {
    const entries = Array.from({ length: 14 }, (_, index) =>
      createEntry(`model-${index + 1}`, `모델 ${String(index + 1).padStart(2, "0")}`, {
        canUse: index % 2 === 0,
        status: index % 2 === 0 ? "verified" : "legacy-reimport-required",
        statusMessage: index % 2 === 0 ? "검증 완료" : "다시 가져오기가 필요합니다.",
      }),
    );
    renderPanel({ entries });

    const countLabel = screen.getByText("표시 12/14개 · 데스크톱 기준");
    expect(countLabel.className).toContain("tabular-nums");
    expect(screen.queryByText("모델 13")).toBeNull();
    const moreButton = screen.getByRole("button", { name: /모델 2개 더 보기/ });
    expect(moreButton.className).toContain("tabular-nums");
    fireEvent.click(moreButton);
    expect(screen.getByText("표시 14/14개 · 데스크톱 기준")).toBeTruthy();
    expect(screen.getByText("모델 13")).toBeTruthy();

    const collapseButton = screen.getByRole("button", { name: "처음 12개만 보기" });
    expect(collapseButton.className).toContain("tabular-nums");
    fireEvent.click(collapseButton);
    expect(screen.queryByText("모델 13")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "사용 가능" }));
    expect(screen.getByText("표시 7/7개 · 데스크톱 기준")).toBeTruthy();
    expect(screen.getByRole("button", { name: "사용 가능" }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.queryByText("모델 02")).toBeNull();

    fireEvent.click(
      within(screen.getByRole("group", { name: "3D 모델 상태 필터" }))
        .getByRole("button", { name: "전체" }),
    );
    fireEvent.change(screen.getByLabelText("3D 모델 라이브러리 검색"), {
      target: { value: "모델 14" },
    });
    expect(screen.getByText("표시 1/1개 · 데스크톱 기준")).toBeTruthy();
    expect(screen.getByText("모델 14")).toBeTruthy();

    fireEvent.change(screen.getByLabelText("3D 모델 라이브러리 검색"), {
      target: { value: "" },
    });
    expect(screen.getByText("표시 12/14개 · 데스크톱 기준")).toBeTruthy();
  });

  it("combines authoritative model types with status and search while keeping unmapped entries in all only", () => {
    const entries = [
      createEntry("character-usable", "주인공"),
      createEntry("character-review", "조연", {
        canUse: false,
        status: "legacy-reimport-required",
        statusMessage: "다시 가져오기가 필요합니다.",
      }),
      createEntry("creature", "숲의 용"),
      createEntry("prop", "교실 책상"),
      createEntry("unclassified", "분류 전 모델"),
    ];
    const classificationByModelId = new Map([
      ["character-usable", "character"],
      ["character-review", "character"],
      ["creature", "creature"],
      ["prop", "prop"],
    ] as const);
    renderPanel({ entries, classificationByModelId });

    const statusFilters = screen.getByRole("group", { name: "3D 모델 상태 필터" });
    const typeFilters = screen.getByRole("group", { name: "3D 모델 종류 필터" });
    const characterFilter = within(typeFilters).getByRole("button", { name: "캐릭터" });

    expect(screen.getByText("표시 5/5개 · 데스크톱 기준")).toBeTruthy();
    expect(screen.getByText("분류 전 모델")).toBeTruthy();
    expect(characterFilter.className).toContain("min-h-11");
    expect(characterFilter.className).not.toContain("sm:min-h-9");
    expect(characterFilter.className).toContain("focus-visible:outline");
    expect(characterFilter.getAttribute("aria-controls")).toBe("bg3d-model-library-results");

    fireEvent.click(characterFilter);
    expect(characterFilter.getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByText("표시 2/2개 · 데스크톱 기준")).toBeTruthy();
    expect(screen.getByText("주인공")).toBeTruthy();
    expect(screen.getByText("조연")).toBeTruthy();
    expect(screen.queryByText("분류 전 모델")).toBeNull();
    expect(screen.queryByText("숲의 용")).toBeNull();

    fireEvent.click(within(statusFilters).getByRole("button", { name: "확인 필요" }));
    expect(screen.getByText("표시 1/1개 · 데스크톱 기준")).toBeTruthy();
    expect(screen.getByText("조연")).toBeTruthy();
    expect(screen.queryByText("주인공")).toBeNull();

    fireEvent.change(screen.getByLabelText("3D 모델 라이브러리 검색"), {
      target: { value: "없는 모델" },
    });
    expect(screen.getByRole("status").textContent)
      .toContain("검색, 상태, 종류 필터와 일치하는 3D 모델이 없어요.");
    expect(screen.getByText("표시 0/0개 · 데스크톱 기준")).toBeTruthy();

    fireEvent.change(screen.getByLabelText("3D 모델 라이브러리 검색"), {
      target: { value: "" },
    });
    fireEvent.click(within(statusFilters).getByRole("button", { name: "전체" }));
    fireEvent.click(within(typeFilters).getByRole("button", { name: "전체" }));
    expect(screen.getByText("표시 5/5개 · 데스크톱 기준")).toBeTruthy();
    expect(screen.getByText("분류 전 모델")).toBeTruthy();
  });

  it("resets increased display when a model type facet changes", () => {
    const entries = Array.from({ length: 15 }, (_, index) =>
      createEntry(`model-${index + 1}`, `분류 모델 ${String(index + 1).padStart(2, "0")}`),
    );
    const classificationByModelId = new Map(
      entries.map((entry, index) => [
        entry.id,
        index < 14 ? "character" as const : "prop" as const,
      ]),
    );
    renderPanel({ entries, classificationByModelId });

    expect(screen.getByText("표시 12/15개 · 데스크톱 기준")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /모델 3개 더 보기/ }));
    expect(screen.getByText("표시 15/15개 · 데스크톱 기준")).toBeTruthy();

    const typeFilters = screen.getByRole("group", { name: "3D 모델 종류 필터" });
    fireEvent.click(within(typeFilters).getByRole("button", { name: "캐릭터" }));
    expect(screen.getByText("표시 12/14개 · 데스크톱 기준")).toBeTruthy();
    expect(screen.queryByText("분류 모델 13")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: /모델 2개 더 보기/ }));
    expect(screen.getByText("표시 14/14개 · 데스크톱 기준")).toBeTruthy();
    expect(screen.getByText("분류 모델 14")).toBeTruthy();

    fireEvent.click(within(typeFilters).getByRole("button", { name: "소품" }));
    expect(screen.getByText("표시 1/1개 · 데스크톱 기준")).toBeTruthy();
    expect(screen.getByText("분류 모델 15")).toBeTruthy();
    expect(screen.queryByText("분류 모델 14")).toBeNull();
  });

  it("owns the multi-format file input and switches the upload action to cancel", () => {
    const onFileChange = vi.fn();
    const onCancelImport = vi.fn();
    const view = renderPanel({ onFileChange, onCancelImport });
    const input = screen.getByLabelText("3D 모델 및 연결 파일 선택") as HTMLInputElement;
    const inputClick = vi.spyOn(input, "click");

    expect(input.multiple).toBe(true);
    expect(input.accept).toContain(".glb");
    expect(input.accept).toContain(".fbx");
    expect(input.accept).toContain(".mtl");
    fireEvent.click(screen.getByText("이용 권리 기록"));
    fireEvent.click(screen.getByRole("radio", { name: /구매·허가/ }));
    expect(screen.getByRole("button", { name: "3D 모델 및 연결 파일 가져오기" }).hasAttribute("disabled")).toBe(true);
    fireEvent.change(screen.getByLabelText(/라이선스·구매처 이름/), {
      target: { value: "ACON3D 구매 라이선스" },
    });
    fireEvent.click(screen.getByLabelText("상업 작품에 사용할 수 있음"));
    fireEvent.click(screen.getByRole("button", { name: "3D 모델 및 연결 파일 가져오기" }));
    expect(inputClick).toHaveBeenCalledOnce();

    fireEvent.change(input, {
      target: { files: [new File(["glb"], "background.glb", { type: "model/gltf-binary" })] },
    });
    expect(onFileChange).toHaveBeenCalledOnce();
    expect(onFileChange).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        status: "licensed",
        commercialUse: true,
        attributionRequired: false,
        licenseName: "ACON3D 구매 라이선스",
      }),
    );

    view.rerender(
      <StudioBg3dAssetLibraryPanel
        {...view.props}
        isUploading
        importProgress={{ completedModels: 1, totalModels: 3 }}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "가져오기 취소 · 1/3" }));
    expect(onCancelImport).toHaveBeenCalledOnce();
    expect(inputClick).toHaveBeenCalledOnce();
  });

  it("requires attribution text before allowing a rights-bound import", () => {
    renderPanel();

    fireEvent.click(screen.getByText("이용 권리 기록"));
    fireEvent.click(screen.getByRole("radio", { name: /직접 제작/ }));
    fireEvent.click(screen.getByLabelText("작품에 출처 표기가 필요함"));

    const upload = screen.getByRole("button", { name: "3D 모델 및 연결 파일 가져오기" });
    expect(upload.hasAttribute("disabled")).toBe(true);
    expect(screen.getByRole("alert").textContent).toContain("필수 권리 정보");

    fireEvent.change(screen.getByLabelText(/출처 표기 문구/), {
      target: { value: "배경 모델 · 작가 이름" },
    });
    expect(upload.hasAttribute("disabled")).toBe(false);
  });

  it("renders contained thumbnails, format, rights, and status metadata", () => {
    const view = renderPanel({
      entries: [
        createEntry("thumbnail", "썸네일 모델", {
          thumbnail: "data:image/png;base64,asset",
          commercialUse: true,
        }),
        createEntry("review", "권리 확인 모델", {
          source: "sample",
          canUse: false,
          status: "legacy-reimport-required",
          statusMessage: "다시 가져오기가 필요합니다.",
          commercialUse: false,
        }),
      ],
    });

    const thumbnail = view.container.querySelector("img");
    expect(thumbnail?.getAttribute("alt")).toBe("");
    expect(thumbnail?.className).toContain("object-contain");
    expect(screen.getAllByText("glb")).toHaveLength(2);
    // 가져온 소재의 권리를 읽은 적이 없으면 새 권리 요약이 '권리 미확인'이므로 예전 배지도 긍정 표시를 하지 않는다.
    expect(screen.queryByText("상업 이용 가능")).toBeNull();
    expect(screen.getAllByText("상업 이용 확인 필요")).toHaveLength(2);
    expect(screen.getByText("다시 가져오기가 필요합니다.")).toBeTruthy();
  });

  it("shows the positive commercial badge only when the rights view also reads commercial use as allowed", () => {
    const entries = [
      createEntry("owned", "직접 만든 모델", { commercialUse: true, contentHash: `sha256:${"1".repeat(64)}` }),
      createEntry("flagged", "목록만 허용인 모델", { commercialUse: true, contentHash: `sha256:${"2".repeat(64)}` }),
    ];
    const rightsViews = buildStudioBg3dAssetRightsViews(entries, {
      libraryRightsById: new Map([["owned", { status: "owned", commercialUse: true, attributionRequired: false }]]),
    });
    const view = renderPanel({ entries, rightsViews });
    const badges = view.container.querySelectorAll("span.rounded-full");
    const positive = [...badges].filter((badge) => badge.textContent === "상업 이용 가능");
    const neutral = [...badges].filter((badge) => badge.textContent === "상업 이용 확인 필요");
    expect(positive).toHaveLength(1);
    expect(positive[0].className).toContain("text-good");
    expect(positive[0].closest("div.relative")?.textContent).toContain("직접 만든 모델");
    // 목록 항목만 허용이라고 하고 권리 기록이 없는 소재는 중립 표시이며 초록 강조를 쓰지 않는다.
    expect(neutral).toHaveLength(1);
    expect(neutral[0].className).not.toContain("text-good");
    expect(neutral[0].closest("div.relative")?.textContent).toContain("목록만 허용인 모델");
  });

  it("adds and deletes exactly once while keeping delete clicks out of the scene action", () => {
    const entry = createEntry("asset", "도시 모델");
    const onAdd = vi.fn();
    const onDelete = vi.fn();
    const onOuterClick = vi.fn();
    renderPanel({ entries: [entry], onAdd, onDelete });
    document.body.addEventListener("click", onOuterClick, { once: true });

    fireEvent.click(screen.getByRole("button", { name: "도시 모델 삭제" }));
    expect(onDelete).toHaveBeenCalledOnce();
    expect(onDelete).toHaveBeenCalledWith(entry.id);
    expect(onAdd).not.toHaveBeenCalled();
    expect(onOuterClick).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "도시 모델 장면에 추가" }));
    expect(onAdd).toHaveBeenCalledOnce();
    expect(onAdd).toHaveBeenCalledWith(entry.id);
    expect(onOuterClick).toHaveBeenCalledOnce();
  });

  it("exports only a verified canonical GLB entry and keeps card mutations locked until it settles", async () => {
    const contentHash = `sha256:${"a".repeat(64)}` as const;
    let settle!: (value: { fileName: string; contentHash: string; byteSize: number }) => void;
    downloadCanonicalStudioBg3dGlb.mockImplementation(() => new Promise((resolve) => {
      settle = resolve;
    }));
    const entry = createEntry("canonical", "검증 거리 배경", {
      contentHash,
      byteSize: 4_096,
    });
    const { container } = renderPanel({ entries: [entry] });

    const save = screen.getByRole("button", { name: "검증 거리 배경 정규화 GLB 저장" });
    expect(save).toHaveProperty("disabled", false);
    fireEvent.click(save);

    await waitFor(() => expect(downloadCanonicalStudioBg3dGlb).toHaveBeenCalledWith({
      storageId: "canonical",
      expectedContentHash: contentHash,
      expectedByteSize: 4_096,
      expectedName: "검증 거리 배경",
    }, { signal: expect.any(AbortSignal) }));
    expect(container.querySelector("section")?.getAttribute("aria-busy")).toBe("true");
    expect(screen.getByRole("button", { name: "검증 거리 배경 장면에 추가" }))
      .toHaveProperty("disabled", true);
    expect(screen.getByRole("button", { name: "검증 거리 배경 삭제" }))
      .toHaveProperty("disabled", true);
    expect(screen.getByRole("button", { name: "검증 거리 배경 정규화 GLB 저장 취소" }))
      .toHaveProperty("disabled", false);

    await act(async () => settle({
      fileName: "검증 거리 배경.glb",
      contentHash,
      byteSize: 4_096,
    }));

    await waitFor(() => expect(screen.getByRole("status").textContent)
      .toContain("검증 거리 배경.glb 저장을 시작했어요."));
    expect(container.querySelector("section")?.getAttribute("aria-busy")).toBe("false");
    expect(screen.getByRole("button", { name: "검증 거리 배경 정규화 GLB 저장" }))
      .toHaveProperty("disabled", false);
  });

  it("shows but disables canonical download for legacy or identity-incomplete local records", () => {
    renderPanel({
      entries: [
        createEntry("legacy", "기존 OBJ", {
          format: "obj",
          status: "legacy-reimport-required",
          canUse: false,
          contentHash: null,
        }),
        createEntry("missing-hash", "해시 누락 GLB", { contentHash: null }),
      ],
    });

    expect(screen.getByRole("button", { name: "기존 OBJ 정규화 GLB 저장" }))
      .toHaveProperty("disabled", true);
    expect(screen.getByRole("button", { name: "해시 누락 GLB 정규화 GLB 저장" }))
      .toHaveProperty("disabled", true);
    fireEvent.click(screen.getByRole("button", { name: "기존 OBJ 정규화 GLB 저장" }));
    expect(downloadCanonicalStudioBg3dGlb).not.toHaveBeenCalled();
    expect(screen.getByText(/원본 FBX·OBJ를 확장자만 바꾸는 기능이 아니라/u)).toBeTruthy();
  });

  it("surfaces a sanitized canonical-download failure without deleting or adding the model", async () => {
    downloadCanonicalStudioBg3dGlb.mockRejectedValue(new Error("raw internal detail"));
    const onAdd = vi.fn();
    const onDelete = vi.fn();
    renderPanel({
      entries: [createEntry("failed", "실패 모델", {
        contentHash: `sha256:${"b".repeat(64)}`,
      })],
      onAdd,
      onDelete,
    });

    fireEvent.click(screen.getByRole("button", { name: "실패 모델 정규화 GLB 저장" }));

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("정규화 GLB를 저장하지 못했어요");
    expect(alert.textContent).not.toContain("raw internal detail");
    expect(onAdd).not.toHaveBeenCalled();
    expect(onDelete).not.toHaveBeenCalled();
  });

  it("disables unsafe or busy scene actions and preserves mobile touch targets", () => {
    const deleting = createEntry("deleting", "삭제 중 모델");
    const unsafe = createEntry("unsafe", "사용 불가 모델", {
      canUse: false,
      status: "legacy-reimport-required",
    });
    renderPanel({
      entries: [deleting, unsafe],
      deletingModelId: deleting.id,
      isRestoringScene: true,
    });

    const deletingAdd = screen.getByRole("button", { name: "삭제 중 모델 장면에 추가" }) as HTMLButtonElement;
    const unsafeAdd = screen.getByRole("button", { name: "사용 불가 모델 장면에 추가" }) as HTMLButtonElement;
    const deleteButton = screen.getByRole("button", { name: "삭제 중 모델 삭제" }) as HTMLButtonElement;
    const unsafeDeleteButton = screen.getByRole("button", { name: "사용 불가 모델 삭제" }) as HTMLButtonElement;
    const search = screen.getByLabelText("3D 모델 라이브러리 검색");
    const filter = within(screen.getByRole("group", { name: "3D 모델 상태 필터" }))
      .getByRole("button", { name: "전체" });
    const classificationFilter = within(screen.getByRole("group", { name: "3D 모델 종류 필터" }))
      .getByRole("button", { name: "전체" });

    expect(deletingAdd.disabled).toBe(true);
    expect(unsafeAdd.disabled).toBe(true);
    expect(deleteButton.disabled).toBe(true);
    expect(unsafeDeleteButton.disabled).toBe(true);
    expect(unsafeDeleteButton.title).toBe("장면 원본 복원이 끝난 뒤 삭제할 수 있어요.");
    expect(deleteButton.querySelector(".animate-spin")).toBeTruthy();
    expect(deleteButton.className).toContain("min-h-11");
    expect(deleteButton.className).not.toContain("sm:min-h-8");
    expect(search.className).toContain("min-h-11");
    expect(search.className).toContain("focus-visible:outline");
    expect(filter.className).toContain("min-h-11");
    expect(classificationFilter.className).toContain("min-h-11");
    expect(classificationFilter.getAttribute("aria-pressed")).toBe("true");
    expect(classificationFilter.getAttribute("aria-controls")).toBe("bg3d-model-library-results");
    expect(screen.getByRole("group", { name: "3D 모델 상태 필터" })).toBeTruthy();
    expect(screen.getByRole("group", { name: "3D 모델 종류 필터" })).toBeTruthy();
  });
});
