// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { StudioBg3dSceneAssistantWorkspace } from "./StudioBg3dSceneAssistantWorkspace";
import { StudioWebtoonStageLibrary, type AddWebtoonModels } from "./StudioWebtoonStageLibrary";
import { createHost } from "./studio-bg3d-assistant-test-host";
import * as spawner from "./studio-stage-actor-spawner";
import * as review from "./studio-stage-catalog-review";
import { STAGE_GENRES } from "./studio-stage-genre";
import { planWebtoonStageScene, WEBTOON_STAGE_SCENES } from "./studio-stage-webtoon-scenes";

vi.mock("./StudioBg3dEditorViewport", () => ({ StudioBg3dEditorViewport: () => <div /> }));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function start() {
  const customModels: { id: string; modelId: string }[] = [];
  const h = createHost({ customModels, importMarketplaceModelFiles: vi.fn(), deviceQuality: { profile: "mobile" } });
  const add = vi.spyOn(spawner, "importStageActors").mockImplementation(async (_host, models) => {
    customModels.push(...models.map(({ entry }) => ({ id: entry.id, modelId: entry.id })));
    return true;
  });
  render(<StudioBg3dSceneAssistantWorkspace h={h} onOpenProfessional={vi.fn()} />);
  return { add, h, customModels, root: screen.getByTestId("studio-bg3d-scene-assistant") };
}

const button = (name: string | RegExp) => screen.getByRole("button", { name });
const picker = () => screen.getByRole<HTMLSelectElement>("combobox", { name: "추천 장르" });
const change = (element: HTMLElement, value: string) => fireEvent.change(element, { target: { value } });
const card = (id: string) => screen.getByTestId("webtoon-stage-add-" + id);

describe("장르별 추천 소재", () => {
  it.each(["desktop", "mobile"] as const)("%s에서 검수한 장면과 배역, 기본 소품만 순서대로 보여 준다", profile => {
    const h = createHost({ importMarketplaceModelFiles: vi.fn(), deviceQuality: { profile } });
    const add = vi.fn<AddWebtoonModels>();
    const { rerender } = render(<StudioWebtoonStageLibrary h={h} goal="background" busy={false} onAdd={add} />);
    for (const genre of STAGE_GENRES) {
      for (const goal of ["background", "character", "props"] as const) {
        rerender(<StudioWebtoonStageLibrary h={h} goal={goal} genre={genre} busy={false} onAdd={add} />);
        const more = screen.queryByTestId("webtoon-stage-show-more");
        if (more) fireEvent.click(more);
        const ids = screen.getAllByTestId(/^webtoon-stage-add-/u).map(el => el.dataset.testid?.slice("webtoon-stage-add-".length));
        expect(ids).toEqual(genre[goal]);
        expect(screen.queryByText(/모든 장르에서/u)).toBeNull();
      }
    }
    expect(add).not.toHaveBeenCalled();
    expect(h.importMarketplaceModelFiles).not.toHaveBeenCalled();
  });

  it("장르를 바꿔도 배역을 유지하고 선택한 장면만 놓은 뒤 소품을 고를 때도 장르를 유지한다", async () => {
    const { root, add, customModels } = start();
    expect([...picker().options].map(option => option.label)).toEqual(["모든 장르", "현대 한국", "중세 판타지", "조선", "무협", "우주 SF"]);
    fireEvent.click(screen.getByTestId("webtoon-stage-filter-toggle"));
    fireEvent.click(button("출연 인물 바꾸기"));
    change(screen.getByRole("combobox", { name: "왼쪽 인물" }), "eunha");
    change(screen.getByRole("combobox", { name: "오른쪽 인물" }), "hajun");
    change(picker(), "fantasy");
    change(picker(), "joseon");
    expect(card("autumn-meeting").getAttribute("aria-label")).toContain("은하 · 하준");
    expect(screen.queryByTestId("webtoon-stage-add-palace-letter")).toBeNull();
    expect(add).not.toHaveBeenCalled();
    fireEvent.click(card("autumn-meeting"));
    await waitFor(() => expect(root.dataset.step).toBe("arrange"));
    const scene = WEBTOON_STAGE_SCENES.find(item => item.id === "autumn-meeting");
    if (!scene) throw new Error("한옥 장면이 필요합니다.");
    expect(add.mock.calls[0][1]).toEqual(planWebtoonStageScene(scene, "mobile", true, ["eunha", "hajun"]));
    const placed = [...customModels];
    fireEvent.click(button(/소품.*가구/u));
    expect(picker().value).toBe("joseon");
    expect(card("teahouse-porch")).toBeTruthy();
    change(picker(), "sci-fi");
    expect(card("original-3d-scifi-drone-bot")).toBeTruthy();
    expect(card("original-3d-cyberpunk-hoverbike")).toBeTruthy();
    expect(customModels).toEqual(placed);
    expect(add).toHaveBeenCalledOnce();
  });

  it("선택 교체 중 장르를 바꿔도 같은 물체만 교체하고 인물과 나머지 소품은 그대로 둔다", () => {
    const add = vi.fn<AddWebtoonModels>();
    const h = createHost({
      importMarketplaceModelFiles: vi.fn(), deviceQuality: { profile: "mobile" },
      customModels: [{ id: "desk", modelId: "table" }, { id: "chair", modelId: "seat" }, { id: "lead", modelId: "actor" }],
      selectedIds: new Set(["desk"]),
      genericModelClassifications: new Map([["table", "prop"], ["seat", "prop"], ["actor", "character"]]),
    });
    const view = (genre: (typeof STAGE_GENRES)[number]) =>
      <StudioWebtoonStageLibrary h={h} goal="background" genre={genre} busy={false} onAdd={add} />;
    const { rerender } = render(view(STAGE_GENRES[0]));
    fireEvent.click(button("선택 교체"));
    rerender(view(STAGE_GENRES[2]));
    expect(button("선택 교체").getAttribute("aria-pressed")).toBe("true");
    expect(add).not.toHaveBeenCalled();
    fireEvent.click(card("autumn-meeting"));
    expect(add.mock.calls[0][1]).toEqual([expect.objectContaining({
      entry: expect.objectContaining({ id: "webtoon-persimmon-yard" }), replaceInstanceId: "desk",
    })]);
    expect(h.setSelectedIds).not.toHaveBeenCalled();
  });

  it("추천과 다른 배역을 찾아도 선택한 포즈를 보존하고 장르 해제 뒤에는 선택 상자로 초점을 돌린다", () => {
    const { add } = start();
    change(picker(), "joseon");
    fireEvent.click(button(/^놓을 것/u));
    fireEvent.click(within(screen.getByRole("group", { name: "만들 장면 종류" })).getByText("인물·포즈"));
    expect(picker().value).toBe("joseon");
    const pose = screen.getByRole("combobox", { name: "배치할 포즈" });
    change(pose, "dramatic-point");
    change(picker(), "murim");
    expect(screen.queryByTestId("webtoon-stage-add-dojin")).toBeNull();
    const query = screen.getByRole("searchbox", { name: "인물 검색" });
    change(query, "도진");
    expect(screen.getByText(/모든 장르에서 찾았어요/u)).toBeTruthy();
    expect(card("dojin").getAttribute("aria-label")).toContain("지목");
    fireEvent.click(button("장르 해제"));
    expect(document.activeElement).toBe(picker());
    expect(picker().value).toBe("");
    expect(pose).toHaveProperty("value", "dramatic-point");
    expect(query).toHaveProperty("value", "도진");
    expect(add).not.toHaveBeenCalled();
  });

  it("장르가 맞는 묶음과 낱개를 찾고, 별도 묶음이 없는 SF도 펼친 목록에서 선택할 수 있다", () => {
    const { add } = start();
    change(picker(), "joseon");
    fireEvent.click(button("공간과 소품"));
    const catalog = within(screen.getByTestId("unified-stage-catalog"));
    expect(catalog.getByTestId("unified-genre-bundle-joseon-royal-audience")).toBeTruthy();
    expect(catalog.getByTestId("unified-meshy-item-meshy-prop-joseon-royal-seal")).toBeTruthy();
    expect(catalog.queryByTestId("unified-genre-bundle-murim-bamboo-sword-training")).toBeNull();
    change(picker(), "murim");
    expect(catalog.getByTestId("unified-genre-bundle-murim-bamboo-sword-training")).toBeTruthy();
    const search = catalog.getByRole("searchbox");
    change(search, "비급");
    expect(catalog.getByTestId("unified-meshy-item-meshy-prop-murim-jade-scroll")).toBeTruthy();
    change(search, "야간 수사");
    expect(catalog.getByText(/모든 장르에서/u)).toBeTruthy();
    expect(catalog.getByTestId("unified-genre-bundle-noir-detective-nightshift")).toBeTruthy();
    change(search, "");
    change(picker(), "sci-fi");
    expect(catalog.queryByTestId(/^unified-genre-bundle-/u)).toBeNull();
    expect(catalog.getByTestId("unified-meshy-item-meshy-prop-open-laptop").closest("details")?.open).toBe(true);
    fireEvent.click(button("장면과 인물"));
    expect(picker().value).toBe("sci-fi");
    expect(card("night-duty")).toBeTruthy();
    expect(add).not.toHaveBeenCalled();
  });

  it("추천 소품이 보류되면 검색과 전체 장르 대체 목록에서도 제외한다", () => {
    const canSelect = review.canSelectStudioStageCatalogEntry;
    vi.spyOn(review, "canSelectStudioStageCatalogEntry").mockImplementation(entry =>
      entry.id !== "original-3d-scifi-drone-bot" && canSelect(entry));
    const h = createHost({ importMarketplaceModelFiles: vi.fn() });
    const add = vi.fn<AddWebtoonModels>();
    render(<StudioWebtoonStageLibrary h={h} goal="props" genre={STAGE_GENRES[4]} busy={false} onAdd={add} />);
    expect(card("original-3d-cyberpunk-hoverbike")).toBeTruthy();
    expect(screen.queryByTestId("webtoon-stage-add-original-3d-scifi-drone-bot")).toBeNull();
    change(screen.getByRole("searchbox"), "탐사 드론");
    expect(screen.queryByTestId("webtoon-stage-add-original-3d-scifi-drone-bot")).toBeNull();
    expect(add).not.toHaveBeenCalled();
  });
});
