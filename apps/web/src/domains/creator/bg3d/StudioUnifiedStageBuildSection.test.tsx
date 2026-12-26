// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  StudioUnifiedStageBuildSection,
  type StudioUnifiedStageBuildSectionProps,
} from "./StudioUnifiedStageBuildSection";
import type { StudioStageActorCatalogEntry } from "./studio-stage-actor-catalog";
import { evaluateStudioStageMcpPackBudget } from "./studio-stage-mcp-asset-packs";

afterEach(() => {
  cleanup();
});

// 실제 호스트처럼 확정된 파일과 개체를 다음 렌더에 전달한다. 클릭 기록으로는 집계하지 않는다.
function mountStage() {
  let entries: readonly StudioStageActorCatalogEntry[] = [];
  let models: { id: string; modelId: string }[] = [];
  const onNotice = vi.fn();
  const onSpawnProp = vi.fn<StudioUnifiedStageBuildSectionProps["onSpawnProp"]>(async entry => {
    restore([...entries, entry]);
    return true;
  });
  const onSpawnBundle = vi.fn<StudioUnifiedStageBuildSectionProps["onSpawnBundle"]>(async (_label, models, isCurrent) => {
    expect(isCurrent()).toBe(true);
    expect(models[0].initialCamera).toBeDefined();
    expect(models.every(({ positionOffset }) => positionOffset?.every(Number.isFinite))).toBe(true);
    restore([...entries, ...models.map(model => model.entry)]);
  });
  const view = () => (
    <StudioUnifiedStageBuildSection
      h={{
        customModels: models, getCustomModels: () => models,
        modelLibrary: Array.from(new Map(entries.map(entry => [entry.id,
          { id: entry.id, contentHash: "sha256:" + entry.sha256 }])).values()),
      }}
      busy={false} onNotice={onNotice} onSpawnProp={onSpawnProp}
      onSpawnBundle={onSpawnBundle} onOpenFilePicker={vi.fn()}
    />
  );
  const { rerender } = render(view());
  function restore(next: readonly StudioStageActorCatalogEntry[]) {
    entries = next;
    models = next.map(({ id }, i) => ({ id: "object-" + i, modelId: id }));
    rerender(view());
  }
  return { onNotice, onSpawnProp, onSpawnBundle, ids: () => entries.map(entry => entry.id), restore, current: () => entries };
}

describe("StudioUnifiedStageBuildSection (Tripo × Meshy MCP Stage Integration)", () => {
  it("장면 검색에서 새 카페와 심야 마트를 보여 주고 교체한 원본은 제안하지 않는다", () => {
    render(<StudioUnifiedStageBuildSection h={{}} busy={false} onSpawnBundle={vi.fn()} onNotice={vi.fn()} onSpawnProp={vi.fn()} onOpenFilePicker={vi.fn()} />);
    expect(screen.queryByTestId("unified-tripo-item-tripo-stage-street-cafe")).toBeNull();
    expect(screen.queryByTestId("unified-tripo-item-tripo-stage-convenience-store")).toBeNull();
    expect(screen.getByTestId("unified-meshy-item-webtoon-coffeehouse").querySelector("img")?.src).toContain("/catalog/webtoon-coffeehouse.webp");
    expect(screen.getByTestId("unified-meshy-item-webtoon-nightmart").querySelector("img")?.src).toContain("/catalog/webtoon-nightmart.webp");
    expect(screen.getByTestId("unified-genre-bundle-modern-cafe-creator")).toBeTruthy();
    const search = screen.getByRole("searchbox", { name: "배경과 소품 검색" });
    fireEvent.change(search, { target: { value: "  노트북  LAPTOP " } });
    const laptop = screen.getByTestId("unified-meshy-item-meshy-prop-open-laptop");
    expect(laptop.closest("details")?.open).toBe(true);
    expect(laptop.querySelector("img")?.src).toContain("catalog/meshy-prop-open-laptop.webp");
    expect(screen.queryByTestId("unified-tripo-item-tripo-stage-rofan-courtyard")).toBeNull();
    fireEvent.change(search, { target: { value: "작약" } });
    expect(screen.getByTestId("unified-tripo-item-webtoon-peony-bouquet").querySelector("img")?.src)
      .toContain("catalog/webtoon-peony-bouquet.webp");
    expect(screen.getByTestId("unified-genre-bundle-graduation-photo").textContent).toContain("졸업식 기념사진");
    fireEvent.change(search, { target: { value: "없는-소품" } });
    expect(screen.getByText(/맞는 장면이나 소품을 찾지 못했어요/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "검색어 지우기" }));
    expect(screen.getByTestId("unified-tripo-item-tripo-stage-classroom-kit")).toBeTruthy();
  });

  it("computes cumulative polygon & KB headroom across Tripo sets and Meshy hero props", () => {
    const empty = evaluateStudioStageMcpPackBudget([]);
    expect(empty.selectedCount).toBe(0);
    expect(empty.grade).toBe("optimal");

    const combo = evaluateStudioStageMcpPackBudget([
      "tripo-stage-convenience-store",
      "meshy-prop-fantasy-longsword",
    ]);
    expect(combo.selectedCount).toBe(2);
    expect(combo.totalTriangles).toBe(24_000 + 7_793);
    expect(combo.grade).toBe("optimal");
    expect(combo.statusKo).toContain("31,793△");
  });

  it("확정된 파일만 장면 개수와 예산에 반영한다", async () => {
    const { onSpawnProp, onSpawnBundle } = mountStage();

    expect(screen.getByTestId("unified-stage-mcp-budget-badge").textContent).toContain("150k");

    fireEvent.click(screen.getByTestId("unified-meshy-item-webtoon-nightmart"));
    expect(onSpawnBundle).toHaveBeenCalledTimes(1);
    const [place] = onSpawnBundle.mock.calls[0][1];
    expect(place.initialCamera).toMatchObject({ atmosphere: "lilac", scenery: "street" });
    expect(place.entry).toMatchObject({
      id: "webtoon-nightmart",
      kind: "stage-prop",
      assetUrl: expect.stringMatching(/^\/assets\/3d\/webtoon-scenes\/nightmart-(desktop|mobile)\.glb$/u),
    });

    await screen.findByTestId("unified-stage-rights-bom-summary");
    fireEvent.click(screen.getByTestId("unified-meshy-item-meshy-prop-star-wand"));
    expect(onSpawnProp).toHaveBeenCalledTimes(1);
    expect(onSpawnProp.mock.calls[0][0].id).toBe("meshy-prop-star-wand");
    await waitFor(() => expect(screen.getByTestId("unified-stage-mcp-budget-badge").textContent).toContain("31,903"));
    expect(screen.getByTestId("unified-stage-cross-mcp-guide").textContent).toContain("0크레딧");
  });

  it("실패하거나 원본이 확인되지 않은 재개방 모델은 이름만으로 기록하지 않는다", async () => {
    const onSpawnProp = vi.fn().mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    const saved = { customModels: [{ id: "previous-scene-model", modelId: "original" }] };
    const props = { h: saved, busy: false, onSpawnProp, onSpawnBundle: vi.fn(), onNotice: vi.fn(), onOpenFilePicker: vi.fn() };
    const { unmount } = render(<StudioUnifiedStageBuildSection {...props} />);
    expect(screen.queryByTestId("unified-stage-rights-bom-summary")).toBeNull();
    const button = screen.getByTestId("unified-meshy-item-meshy-prop-star-wand");
    await act(async () => { fireEvent.click(button); });
    expect(onSpawnProp).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId("unified-stage-rights-bom-summary")).toBeNull();
    await act(async () => { fireEvent.click(button); });
    expect(onSpawnProp).toHaveBeenCalledTimes(2);
    expect(screen.queryByTestId("unified-stage-rights-bom-summary")).toBeNull();
    unmount();
    render(<StudioUnifiedStageBuildSection {...props} />);
    expect(screen.queryByTestId("unified-stage-rights-bom-summary")).toBeNull();
  });

  it("한 묶음을 한 번에 요청하고 실행 취소와 다시 실행 때도 실제 배치 상태를 따른다", async () => {
    const { onSpawnBundle, onSpawnProp, onNotice, restore, current } = mountStage();

    expect(screen.getByTestId("unified-meshy-item-meshy-prop-fantasy-longsword").textContent).toContain(
      "오른손 그립",
    );

    fireEvent.click(screen.getByTestId("unified-genre-bundle-rofan-knight-oath"));
    await waitFor(() => expect(screen.getByTestId("unified-stage-mcp-budget-badge").textContent).toContain("3종 배치"));
    expect(onSpawnBundle).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("unified-stage-rights-bom-summary").textContent).toContain("카탈로그 출처 기록 3종");
    expect(screen.getByTestId("unified-stage-rights-bom-summary").textContent).toContain("원본이 일치하는 소재만");

    expect(onSpawnProp).not.toHaveBeenCalled();
    const saved = current();
    expect(saved).toHaveLength(3);
    await act(async () => { fireEvent.click(screen.getByTestId("unified-genre-bundle-rofan-knight-oath")); });
    expect(onSpawnBundle).toHaveBeenCalledTimes(1);
    expect(onNotice).toHaveBeenCalledWith(expect.stringContaining("모두 있어요"));
    restore([]);
    expect(screen.getByTestId("unified-stage-mcp-budget-badge").textContent).toContain("150k");
    expect(screen.queryByTestId("unified-stage-rights-bom-summary")).toBeNull();
    restore(saved);
    expect(screen.getByTestId("unified-stage-rights-bom-summary").textContent).toContain("카탈로그 출처 기록 3종");
    fireEvent.click(screen.getByRole("checkbox", { name: "묶음에 이미 있는 소재도 추가" }));
    await act(async () => { fireEvent.click(screen.getByTestId("unified-genre-bundle-rofan-knight-oath")); });
    expect(onSpawnBundle).toHaveBeenCalledTimes(2);
    expect(current()).toHaveLength(6);
    expect(screen.getByTestId("unified-stage-mcp-budget-badge").textContent).toContain("6개 배치");
    const first = evaluateStudioStageMcpPackBudget(saved.map(item => item.id));
    const doubled = evaluateStudioStageMcpPackBudget(current().map(item => item.id));
    expect(doubled.totalTriangles).toBe(first.totalTriangles * 2);
    expect(doubled.totalKilobytes).toBe(first.totalKilobytes);
  });

  it("다운로드 도중 원고가 바뀌면 묶음을 확정하지 않고 다시 시도할 수 있다", async () => {
    const { onSpawnBundle, onNotice, restore, current } = mountStage();
    onSpawnBundle.mockImplementationOnce(async (_label, models, isCurrent) => {
      expect(isCurrent()).toBe(true);
      restore([models[0].entry]);
      expect(isCurrent()).toBe(false);
      throw new Error("scene changed");
    });
    const button = screen.getByTestId("unified-genre-bundle-palace-pets");
    await act(async () => { fireEvent.click(button); });
    expect(onNotice).toHaveBeenCalledWith(expect.stringContaining("묶음을 불러오지 못했어요"));
    expect(current()).toHaveLength(1);
    expect(button.textContent).toContain("3개만 추가");
    await act(async () => { fireEvent.click(button); });
    expect(onSpawnBundle.mock.calls[1][1]).toHaveLength(3);
    expect(current()).toHaveLength(4);
  });

  it("renders desk lamp and espresso machine props with surface sockets and spawns cafe/noir bundles", async () => {
    const { onSpawnBundle, ids } = mountStage();

    expect(screen.getByTestId("unified-meshy-item-meshy-prop-atelier-desk-lamp").textContent).toContain(
      "작업 책상 상판 스냅",
    );
    expect(screen.getByTestId("unified-meshy-item-meshy-prop-cafe-espresso-machine").textContent).toContain(
      "카페 바 상판 스냅",
    );

    fireEvent.click(screen.getByTestId("unified-genre-bundle-modern-cafe-creator"));
    await waitFor(() => expect(screen.getByTestId("unified-stage-mcp-budget-badge").textContent).toContain("4종 배치"));
    expect(onSpawnBundle).toHaveBeenCalledTimes(1);
    expect(ids()).toEqual([
      "webtoon-coffeehouse",
      "meshy-prop-cafe-bistro-table",
      "meshy-prop-open-laptop",
      "meshy-prop-iced-coffee-cup",
    ]);

    fireEvent.click(screen.getByTestId("unified-meshy-item-meshy-prop-atelier-desk-lamp"));
    await waitFor(() => expect(screen.getByTestId("unified-stage-mcp-budget-badge").textContent).toContain("5종 배치"));
    expect(screen.getByTestId("unified-stage-rights-bom-summary").textContent).toContain("카탈로그 출처 기록 5종");
  });

  it("renders Korean school desk, fantasy grimoire, and street vending machine props and spawns urban/arcane bundles", async () => {
    const { ids } = mountStage();

    expect(screen.getByTestId("unified-meshy-item-meshy-prop-korean-school-desk").textContent).toContain(
      "교실 바닥 스냅",
    );
    expect(screen.getByTestId("unified-meshy-item-meshy-prop-fantasy-grimoire").textContent).toContain(
      "서재 책상 상판 스냅",
    );
    expect(screen.getByTestId("unified-meshy-item-meshy-prop-street-vending-machine").textContent).toContain(
      "도심 보도 바닥 스냅",
    );

    fireEvent.click(screen.getByTestId("unified-genre-bundle-urban-night-commute"));
    await waitFor(() => expect(screen.getByTestId("unified-stage-mcp-budget-badge").textContent).toContain("2종 배치"));
    expect(ids()).toEqual([
      "webtoon-nightmart",
      "meshy-prop-street-vending-machine",
    ]);

    fireEvent.click(screen.getByTestId("unified-genre-bundle-rofan-arcane-archive"));
    await waitFor(() => expect(screen.getByTestId("unified-stage-mcp-budget-badge").textContent).toContain("5종 배치"));
    expect(ids().slice(2)).toEqual([
      "tripo-stage-rofan-courtyard",
      "meshy-prop-fantasy-grimoire",
      "meshy-prop-atelier-desk-lamp",
    ]);
    expect(screen.getByTestId("unified-stage-rights-bom-summary").textContent).toContain("카탈로그 출처 기록 5종");
  });

  it("renders classroom chair, cafe cake showcase, and smartphone tripod props and spawns dessert/creator bundles", async () => {
    const { ids } = mountStage();

    expect(screen.getByTestId("unified-meshy-item-meshy-prop-classroom-chair").textContent).toContain(
      "교실 의자 바닥 스냅",
    );
    expect(screen.getByTestId("unified-meshy-item-meshy-prop-cafe-cake-display").textContent).toContain(
      "카페 카운터 바닥 스냅",
    );
    expect(screen.getByTestId("unified-meshy-item-meshy-prop-smartphone-tripod").textContent).toContain(
      "촬영 데스크 상판 스냅",
    );

    fireEvent.click(screen.getByTestId("unified-genre-bundle-boutique-dessert-cafe"));
    await waitFor(() => expect(screen.getByTestId("unified-stage-mcp-budget-badge").textContent).toContain("4종 배치"));
    expect(ids()).toEqual([
      "webtoon-patisserie",
      "meshy-prop-cafe-cake-display",
      "meshy-prop-convenience-counter",
      "meshy-prop-cafe-espresso-machine",
    ]);

    fireEvent.click(screen.getByTestId("unified-genre-bundle-creator-studio-desk"));
    await waitFor(() => expect(screen.getByTestId("unified-stage-mcp-budget-badge").textContent).toContain("9종 배치"));
    expect(ids().slice(4)).toEqual([
      "tripo-stage-classroom-kit",
      "meshy-prop-korean-school-desk",
      "meshy-prop-classroom-chair",
      "meshy-prop-smartphone-tripod",
      "meshy-prop-open-laptop",
    ]);
    expect(screen.getByTestId("unified-stage-rights-bom-summary").textContent).toContain("카탈로그 출처 기록 9종");
  });

  it("renders bistro table, rooftop bench, fantasy lantern, and convenience counter props and spawns rooftop/convenience bundles", async () => {
    const { ids } = mountStage();

    expect(screen.getByTestId("unified-meshy-item-meshy-prop-cafe-bistro-table").textContent).toContain(
      "카페 테이블 바닥 스냅",
    );
    expect(screen.getByTestId("unified-meshy-item-meshy-prop-rooftop-steel-bench").textContent).toContain(
      "옥상 바닥 스냅",
    );
    expect(screen.getByTestId("unified-meshy-item-meshy-prop-fantasy-lantern").textContent).toContain(
      "탁상·난간 상판 스냅",
    );
    expect(screen.getByTestId("unified-meshy-item-meshy-prop-convenience-counter").textContent).toContain(
      "매장 바닥 스냅",
    );

    fireEvent.click(screen.getByTestId("unified-genre-bundle-rooftop-afterschool-breeze"));
    await waitFor(() => expect(screen.getByTestId("unified-stage-mcp-budget-badge").textContent).toContain("4종 배치"));
    expect(ids()).toEqual([
      "webtoon-rooftop",
      "meshy-prop-rooftop-steel-bench",
      "meshy-prop-fantasy-lantern",
      "meshy-prop-street-vending-machine",
    ]);

    // Deduplicates shared street vending machine when spawning convenience bundle next
    fireEvent.click(screen.getByTestId("unified-genre-bundle-late-night-convenience"));
    await waitFor(() => expect(screen.getByTestId("unified-stage-mcp-budget-badge").textContent).toContain("7종 배치"));
    expect(ids().slice(4)).toEqual([
      "webtoon-nightmart",
      "meshy-prop-convenience-counter",
      "meshy-prop-cafe-bistro-table",
    ]);
    expect(screen.getByTestId("unified-stage-rights-bom-summary").textContent).toContain("카탈로그 출처 기록 7종");
  });

  it("renders hand/back socket props (smartphone, umbrella, iced coffee, backpack, katana, guitar) and spawns rainy-commute / rooftop-band bundles", async () => {
    const { ids } = mountStage();

    expect(screen.getByTestId("unified-meshy-item-meshy-prop-handheld-smartphone").textContent).toContain(
      "오른손 스마트폰 파지",
    );
    expect(screen.getByTestId("unified-meshy-item-meshy-prop-clear-umbrella").textContent).toContain(
      "오른손 우산 손잡이 그립",
    );
    expect(screen.getByTestId("unified-meshy-item-meshy-prop-iced-coffee-cup").textContent).toContain(
      "왼손 아이스컵 파지",
    );
    expect(screen.getByTestId("unified-meshy-item-meshy-prop-school-backpack").textContent).toContain(
      "등·척추 백팩 장착",
    );
    expect(screen.getByTestId("unified-meshy-item-meshy-prop-katana-sheathed").textContent).toContain(
      "왼손 납도 칼집 그립",
    );
    expect(screen.getByTestId("unified-meshy-item-meshy-prop-electric-guitar").textContent).toContain(
      "등 기타 스트랩 장착",
    );

    fireEvent.click(screen.getByTestId("unified-genre-bundle-rainy-school-commute"));
    await waitFor(() => expect(screen.getByTestId("unified-stage-mcp-budget-badge").textContent).toContain("5종 배치"));
    expect(ids()).toEqual([
      "tripo-stage-subway-turnstile",
      "meshy-prop-clear-umbrella",
      "meshy-prop-school-backpack",
      "meshy-prop-handheld-smartphone",
      "meshy-prop-iced-coffee-cup",
    ]);

    // Deduplicates shared iced coffee cup when spawning rooftop band bundle next
    fireEvent.click(screen.getByTestId("unified-genre-bundle-rooftop-band-rehearsal"));
    await waitFor(() => expect(screen.getByTestId("unified-stage-mcp-budget-badge").textContent).toContain("9종 배치"));
    expect(ids().slice(5)).toEqual([
      "webtoon-rooftop",
      "meshy-prop-rooftop-steel-bench",
      "meshy-prop-electric-guitar",
      "meshy-prop-idol-wireless-mic",
    ]);
    expect(screen.getByTestId("unified-stage-rights-bom-summary").textContent).toContain("카탈로그 출처 기록 9종");
  });

  it("renders newly added Korean Tripo Studio stage sets and spawns hunter/oktap genre bundles cleanly", async () => {
    const { ids } = mountStage();

    expect(screen.getByTestId("unified-tripo-item-tripo-stage-pocha-street-tent").textContent).toContain(
      "심야 포장마차 천막 세트",
    );
    expect(screen.queryByTestId("unified-tripo-item-tripo-stage-supreme-courtroom")).toBeNull();

    fireEvent.click(screen.getByTestId("unified-genre-bundle-hunter-dungeon-raid"));
    await waitFor(() => expect(screen.getByTestId("unified-stage-mcp-budget-badge").textContent).toContain("4종 배치"));
    expect(ids()).toEqual([
      "tripo-stage-dungeon-boss-altar",
      "meshy-prop-fantasy-longsword",
      "meshy-prop-heater-shield",
      "meshy-prop-fantasy-lantern",
    ]);

    // Deduplicates shared lantern when spawning seoul-oktap-starlight next
    fireEvent.click(screen.getByTestId("unified-genre-bundle-seoul-oktap-starlight"));
    await waitFor(() => expect(screen.getByTestId("unified-stage-mcp-budget-badge").textContent).toContain("7종 배치"));
    expect(ids().slice(4)).toEqual([
      "tripo-stage-seoul-rooftop-oktap",
      "meshy-prop-korean-pocha-table",
      "meshy-prop-electric-guitar",
    ]);
  });

  it("renders K-pop, esports, Joseon palace, and chaebol penthouse stages and socketed hero props with deduplicated bundle spawning", async () => {
    const { ids } = mountStage();

    expect(screen.getByTestId("unified-tripo-item-tripo-stage-idol-broadcast-stage").textContent).toContain(
      "아이돌 음악방송 LED 무대",
    );
    expect(screen.getByTestId("unified-tripo-item-tripo-stage-joseon-palace-throne").textContent).toContain(
      "조선 궁궐 어좌·일월오봉도",
    );
    expect(screen.getByTestId("unified-tripo-item-tripo-stage-korean-pc-bang-booth").textContent).toContain(
      "한국 PC방 듀얼 게이밍 부스",
    );
    expect(screen.getByTestId("unified-tripo-item-tripo-stage-chaebol-penthouse-lounge").textContent).toContain(
      "서울 재벌 펜트하우스 라운지",
    );
    expect(screen.getByTestId("unified-meshy-item-meshy-prop-idol-wireless-mic").textContent).toContain(
      "오른손 무대 마이크 파지",
    );
    expect(screen.getByTestId("unified-meshy-item-meshy-prop-gaming-headset").textContent).toContain(
      "머리 게이밍 헤드셋 착용",
    );
    expect(screen.getByTestId("unified-meshy-item-meshy-prop-executive-contract-folio").textContent).toContain(
      "집무 테이블 계약서 스냅",
    );

    fireEvent.click(screen.getByTestId("unified-genre-bundle-kpop-idol-comeback-stage"));
    await waitFor(() => expect(screen.getByTestId("unified-stage-mcp-budget-badge").textContent).toContain("4종 배치"));
    expect(ids()).toEqual([
      "tripo-stage-idol-broadcast-stage",
      "meshy-prop-idol-wireless-mic",
      "meshy-prop-smartphone-tripod",
      "meshy-prop-electric-guitar",
    ]);

    fireEvent.click(screen.getByTestId("unified-genre-bundle-esports-pc-bang-duel"));
    await waitFor(() => expect(screen.getByTestId("unified-stage-mcp-budget-badge").textContent).toContain("8종 배치"));
    expect(ids().slice(4)).toEqual([
      "tripo-stage-korean-pc-bang-booth",
      "meshy-prop-gaming-headset",
      "meshy-prop-iced-coffee-cup",
      "meshy-prop-handheld-smartphone",
    ]);
  });

  it("renders interrogation, dance studio, bamboo courtyard, and glasshouse tea stages with socketed props and deduplicated bundle spawning", async () => {
    const { ids } = mountStage();

    expect(screen.getByTestId("unified-tripo-item-tripo-stage-police-interrogation").textContent).toContain(
      "형사과 심야 취조실 세트",
    );
    expect(screen.queryByTestId("unified-tripo-item-tripo-stage-kpop-dance-studio")).toBeNull();
    expect(screen.getByTestId("unified-tripo-item-tripo-stage-murim-bamboo-courtyard").textContent).toContain(
      "무협 대나무 연무장·석등 세트",
    );
    expect(screen.getByTestId("unified-tripo-item-tripo-stage-rofan-glasshouse-tea").textContent).toContain(
      "로판 유리온실 다과회 정원",
    );
    expect(screen.getByTestId("unified-meshy-item-meshy-prop-joseon-royal-seal").textContent).toContain(
      "어전 탁상 어보 스냅",
    );
    expect(screen.getByTestId("unified-meshy-item-meshy-prop-hunter-mana-dagger").textContent).toContain(
      "왼손 단검 역수 그립",
    );
    expect(screen.getByTestId("unified-meshy-item-meshy-prop-idol-lightstick").textContent).toContain(
      "왼손 응원봉 파지",
    );
    expect(screen.getByTestId("unified-meshy-item-meshy-prop-medical-chart-clipboard").textContent).toContain(
      "왼손 회진 차트 파지",
    );

    fireEvent.click(screen.getByTestId("unified-genre-bundle-thriller-police-interrogation"));
    await waitFor(() => expect(screen.getByTestId("unified-stage-mcp-budget-badge").textContent).toContain("4종 배치"));
    expect(ids()).toEqual([
      "tripo-stage-police-interrogation",
      "meshy-prop-executive-contract-folio",
      "meshy-prop-medical-chart-clipboard",
      "meshy-prop-atelier-desk-lamp",
    ]);

    fireEvent.click(screen.getByTestId("unified-genre-bundle-rofan-glasshouse-tea-party"));
    await waitFor(() => expect(screen.getByTestId("unified-stage-mcp-budget-badge").textContent).toContain("8종 배치"));
    expect(ids().slice(4)).toEqual([
      "tripo-stage-rofan-glasshouse-tea",
      "meshy-prop-joseon-royal-seal",
      "meshy-prop-hanok-tea-tray",
      "meshy-prop-fantasy-grimoire",
    ]);
  });
});
