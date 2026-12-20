// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  StudioUnifiedStageBuildSection,
  type StudioUnifiedStageBuildSectionProps,
} from "./StudioUnifiedStageBuildSection";
import { evaluateStudioStageMcpPackBudget } from "./studio-stage-mcp-asset-packs";

afterEach(() => {
  cleanup();
});

describe("StudioUnifiedStageBuildSection (Tripo × Meshy MCP Stage Integration)", () => {
  it("소품과 장면을 검색하고 이전 버전의 카페와 편의점은 접어서 보존한다", () => {
    render(<StudioUnifiedStageBuildSection h={{}} busy={false} onNotice={vi.fn()} onSpawnProp={vi.fn()} onOpenFilePicker={vi.fn()} />);
    const old = screen.getByTestId("unified-stage-previous-scenes");
    const oldItem = screen.getByTestId("unified-tripo-item-tripo-stage-street-cafe");
    expect(old.contains(oldItem)).toBe(true);
    expect(oldItem.closest("details")?.open).toBe(false);
    expect(old.contains(screen.getByTestId("unified-genre-bundle-modern-cafe-creator"))).toBe(true);
    expect(old.contains(screen.getByTestId("unified-tripo-item-tripo-stage-convenience-store"))).toBe(true);
    expect(old.contains(screen.getByTestId("unified-tripo-item-tripo-stage-classroom-kit"))).toBe(false);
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

  it("counts catalog entries only after the stage confirms placement", async () => {
    const onNotice = vi.fn();
    const onSpawnProp = vi.fn<StudioUnifiedStageBuildSectionProps["onSpawnProp"]>(async () => true);
    const onOpenFilePicker = vi.fn();

    render(
      <StudioUnifiedStageBuildSection
        h={{ addSceneTemplate: () => true }}
        busy={false}
        onNotice={onNotice}
        onSpawnProp={onSpawnProp}
        onOpenFilePicker={onOpenFilePicker}
      />,
    );

    expect(screen.getByTestId("unified-stage-mcp-budget-badge").textContent).toContain("150k");

    fireEvent.click(screen.getByTestId("unified-tripo-item-tripo-stage-convenience-store"));
    expect(onSpawnProp).toHaveBeenCalledTimes(1);
    expect(onSpawnProp.mock.calls[0]?.[0]).toMatchObject({
      id: "tripo-stage-convenience-store",
      kind: "stage-prop",
      assetUrl: "/models/tripo3d-mcp/tripo_h31_korean_convenience_store.glb",
    });

    await screen.findByTestId("unified-stage-rights-bom-summary");
    fireEvent.click(screen.getByTestId("unified-meshy-item-meshy-prop-star-wand"));
    expect(onSpawnProp).toHaveBeenCalledTimes(2);
    await waitFor(() => expect(screen.getByTestId("unified-stage-mcp-budget-badge").textContent).toContain("28,188"));
    expect(screen.getByTestId("unified-stage-cross-mcp-guide").textContent).toContain("0크레딧");
  });

  it("does not record a failed placement and does not claim coverage for reopened models", async () => {
    const onSpawnProp = vi.fn().mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    const saved = { customModels: [{ id: "previous-scene-model", modelId: "original" }] };
    const props = { h: saved, busy: false, onSpawnProp, onNotice: vi.fn(), onOpenFilePicker: vi.fn() };
    const { unmount } = render(<StudioUnifiedStageBuildSection {...props} />);
    expect(screen.queryByTestId("unified-stage-rights-bom-summary")).toBeNull();
    const button = screen.getByTestId("unified-tripo-item-tripo-stage-convenience-store");
    await act(async () => { fireEvent.click(button); });
    expect(onSpawnProp).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId("unified-stage-rights-bom-summary")).toBeNull();
    await act(async () => { fireEvent.click(button); });
    expect(onSpawnProp).toHaveBeenCalledTimes(2);
    expect((await screen.findByTestId("unified-stage-rights-bom-summary")).textContent).toContain("카탈로그 출처 기록 1종");
    unmount();
    render(<StudioUnifiedStageBuildSection {...props} />);
    expect(screen.queryByTestId("unified-stage-rights-bom-summary")).toBeNull();
  });

  it("renders humanoid socket badges, spawns deduplicated genre starter bundles, and resets budget cleanly", async () => {
    const onNotice = vi.fn();
    const onSpawnProp = vi.fn<StudioUnifiedStageBuildSectionProps["onSpawnProp"]>(async () => true);

    render(
      <StudioUnifiedStageBuildSection
        h={{ addSceneTemplate: () => true }}
        busy={false}
        onNotice={onNotice}
        onSpawnProp={onSpawnProp}
        onOpenFilePicker={vi.fn()}
      />,
    );

    expect(screen.getByTestId("unified-meshy-item-meshy-prop-fantasy-longsword").textContent).toContain(
      "오른손 그립",
    );

    fireEvent.click(screen.getByTestId("unified-genre-bundle-rofan-knight-oath"));
    await waitFor(() => expect(screen.getByTestId("unified-stage-mcp-budget-badge").textContent).toContain("3종 배치"));
    expect(onSpawnProp).toHaveBeenCalledTimes(3);
    expect(screen.getByTestId("unified-stage-rights-bom-summary").textContent).toContain("카탈로그 출처 기록 3종");
    expect(screen.getByTestId("unified-stage-rights-bom-summary").textContent).toContain("이번 패널 배치 기록만");

    // Clicking the same bundle again skips already-spawned assets
    fireEvent.click(screen.getByTestId("unified-genre-bundle-rofan-knight-oath"));
    expect(onSpawnProp).toHaveBeenCalledTimes(3);

    fireEvent.click(screen.getByTestId("unified-stage-mcp-budget-reset"));
    expect(screen.getByTestId("unified-stage-mcp-budget-badge").textContent).toContain("150k");
    expect(screen.queryByTestId("unified-stage-rights-bom-summary")).toBeNull();
  });

  it("renders desk lamp and espresso machine props with surface sockets and spawns cafe/noir bundles", async () => {
    const onNotice = vi.fn();
    const onSpawnProp = vi.fn<StudioUnifiedStageBuildSectionProps["onSpawnProp"]>(async () => true);

    render(
      <StudioUnifiedStageBuildSection
        h={{ addSceneTemplate: () => true }}
        busy={false}
        onNotice={onNotice}
        onSpawnProp={onSpawnProp}
        onOpenFilePicker={vi.fn()}
      />,
    );

    expect(screen.getByTestId("unified-meshy-item-meshy-prop-atelier-desk-lamp").textContent).toContain(
      "작업 책상 상판 스냅",
    );
    expect(screen.getByTestId("unified-meshy-item-meshy-prop-cafe-espresso-machine").textContent).toContain(
      "카페 바 상판 스냅",
    );

    fireEvent.click(screen.getByTestId("unified-genre-bundle-modern-cafe-creator"));
    await waitFor(() => expect(screen.getByTestId("unified-stage-mcp-budget-badge").textContent).toContain("3종 배치"));
    expect(onSpawnProp).toHaveBeenCalledTimes(3);
    expect(onSpawnProp.mock.calls.map((call) => call[0].id)).toEqual([
      "tripo-stage-street-cafe",
      "meshy-prop-cafe-espresso-machine",
      "meshy-prop-open-laptop",
    ]);

    fireEvent.click(screen.getByTestId("unified-meshy-item-meshy-prop-atelier-desk-lamp"));
    await waitFor(() => expect(screen.getByTestId("unified-stage-mcp-budget-badge").textContent).toContain("4종 배치"));
    expect(screen.getByTestId("unified-stage-rights-bom-summary").textContent).toContain("카탈로그 출처 기록 4종");
  });

  it("renders Korean school desk, fantasy grimoire, and street vending machine props and spawns urban/arcane bundles", async () => {
    const onNotice = vi.fn();
    const onSpawnProp = vi.fn<StudioUnifiedStageBuildSectionProps["onSpawnProp"]>(async () => true);

    render(
      <StudioUnifiedStageBuildSection
        h={{ addSceneTemplate: () => true }}
        busy={false}
        onNotice={onNotice}
        onSpawnProp={onSpawnProp}
        onOpenFilePicker={vi.fn()}
      />,
    );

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
    expect(onSpawnProp.mock.calls.map((call) => call[0].id)).toEqual([
      "tripo-stage-convenience-store",
      "meshy-prop-street-vending-machine",
    ]);

    fireEvent.click(screen.getByTestId("unified-genre-bundle-rofan-arcane-archive"));
    await waitFor(() => expect(screen.getByTestId("unified-stage-mcp-budget-badge").textContent).toContain("5종 배치"));
    expect(onSpawnProp.mock.calls.slice(2).map((call) => call[0].id)).toEqual([
      "tripo-stage-rofan-courtyard",
      "meshy-prop-fantasy-grimoire",
      "meshy-prop-atelier-desk-lamp",
    ]);
    expect(screen.getByTestId("unified-stage-rights-bom-summary").textContent).toContain("카탈로그 출처 기록 5종");
  });

  it("renders classroom chair, cafe cake showcase, and smartphone tripod props and spawns dessert/creator bundles", async () => {
    const onNotice = vi.fn();
    const onSpawnProp = vi.fn<StudioUnifiedStageBuildSectionProps["onSpawnProp"]>(async () => true);

    render(
      <StudioUnifiedStageBuildSection
        h={{ addSceneTemplate: () => true }}
        busy={false}
        onNotice={onNotice}
        onSpawnProp={onSpawnProp}
        onOpenFilePicker={vi.fn()}
      />,
    );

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
    await waitFor(() => expect(screen.getByTestId("unified-stage-mcp-budget-badge").textContent).toContain("3종 배치"));
    expect(onSpawnProp.mock.calls.map((call) => call[0].id)).toEqual([
      "tripo-stage-street-cafe",
      "meshy-prop-cafe-cake-display",
      "meshy-prop-cafe-espresso-machine",
    ]);

    fireEvent.click(screen.getByTestId("unified-genre-bundle-creator-studio-desk"));
    await waitFor(() => expect(screen.getByTestId("unified-stage-mcp-budget-badge").textContent).toContain("8종 배치"));
    expect(onSpawnProp.mock.calls.slice(3).map((call) => call[0].id)).toEqual([
      "tripo-stage-classroom-kit",
      "meshy-prop-korean-school-desk",
      "meshy-prop-classroom-chair",
      "meshy-prop-smartphone-tripod",
      "meshy-prop-open-laptop",
    ]);
    expect(screen.getByTestId("unified-stage-rights-bom-summary").textContent).toContain("카탈로그 출처 기록 8종");
  });

  it("renders bistro table, rooftop bench, fantasy lantern, and convenience counter props and spawns rooftop/convenience bundles", async () => {
    const onNotice = vi.fn();
    const onSpawnProp = vi.fn<StudioUnifiedStageBuildSectionProps["onSpawnProp"]>(async () => true);

    render(
      <StudioUnifiedStageBuildSection
        h={{ addSceneTemplate: () => true }}
        busy={false}
        onNotice={onNotice}
        onSpawnProp={onSpawnProp}
        onOpenFilePicker={vi.fn()}
      />,
    );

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
    expect(onSpawnProp.mock.calls.map((call) => call[0].id)).toEqual([
      "tripo-stage-classroom-kit",
      "meshy-prop-rooftop-steel-bench",
      "meshy-prop-fantasy-lantern",
      "meshy-prop-street-vending-machine",
    ]);

    // Deduplicates shared street vending machine when spawning convenience bundle next
    fireEvent.click(screen.getByTestId("unified-genre-bundle-late-night-convenience"));
    await waitFor(() => expect(screen.getByTestId("unified-stage-mcp-budget-badge").textContent).toContain("7종 배치"));
    expect(onSpawnProp.mock.calls.slice(4).map((call) => call[0].id)).toEqual([
      "tripo-stage-convenience-store",
      "meshy-prop-convenience-counter",
      "meshy-prop-cafe-bistro-table",
    ]);
    expect(screen.getByTestId("unified-stage-rights-bom-summary").textContent).toContain("카탈로그 출처 기록 7종");
  });

  it("renders hand/back socket props (smartphone, umbrella, iced coffee, backpack, katana, guitar) and spawns rainy-commute / rooftop-band bundles", async () => {
    const onNotice = vi.fn();
    const onSpawnProp = vi.fn<StudioUnifiedStageBuildSectionProps["onSpawnProp"]>(async () => true);

    render(
      <StudioUnifiedStageBuildSection
        h={{ addSceneTemplate: () => true }}
        busy={false}
        onNotice={onNotice}
        onSpawnProp={onSpawnProp}
        onOpenFilePicker={vi.fn()}
      />,
    );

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
    expect(onSpawnProp.mock.calls.map((call) => call[0].id)).toEqual([
      "tripo-stage-subway-turnstile",
      "meshy-prop-clear-umbrella",
      "meshy-prop-school-backpack",
      "meshy-prop-handheld-smartphone",
      "meshy-prop-iced-coffee-cup",
    ]);

    // Deduplicates shared iced coffee cup when spawning rooftop band bundle next
    fireEvent.click(screen.getByTestId("unified-genre-bundle-rooftop-band-rehearsal"));
    await waitFor(() => expect(screen.getByTestId("unified-stage-mcp-budget-badge").textContent).toContain("9종 배치"));
    expect(onSpawnProp.mock.calls.slice(5).map((call) => call[0].id)).toEqual([
      "tripo-stage-classroom-kit",
      "meshy-prop-rooftop-steel-bench",
      "meshy-prop-electric-guitar",
      "meshy-prop-katana-sheathed",
    ]);
    expect(screen.getByTestId("unified-stage-rights-bom-summary").textContent).toContain("카탈로그 출처 기록 9종");
  });

  it("renders newly added Korean Tripo Studio stage sets and spawns hunter/oktap genre bundles cleanly", async () => {
    const onNotice = vi.fn();
    const onSpawnProp = vi.fn<StudioUnifiedStageBuildSectionProps["onSpawnProp"]>(async () => true);

    render(
      <StudioUnifiedStageBuildSection
        h={{ addSceneTemplate: () => true }}
        busy={false}
        onNotice={onNotice}
        onSpawnProp={onSpawnProp}
        onOpenFilePicker={vi.fn()}
      />,
    );

    expect(screen.getByTestId("unified-tripo-item-tripo-stage-pocha-street-tent").textContent).toContain(
      "심야 포장마차 천막 세트",
    );
    expect(screen.queryByTestId("unified-tripo-item-tripo-stage-supreme-courtroom")).toBeNull();

    fireEvent.click(screen.getByTestId("unified-genre-bundle-hunter-dungeon-raid"));
    await waitFor(() => expect(screen.getByTestId("unified-stage-mcp-budget-badge").textContent).toContain("4종 배치"));
    expect(onSpawnProp.mock.calls.map((call) => call[0].id)).toEqual([
      "tripo-stage-dungeon-boss-altar",
      "meshy-prop-fantasy-longsword",
      "meshy-prop-heater-shield",
      "meshy-prop-fantasy-lantern",
    ]);

    // Deduplicates shared lantern when spawning seoul-oktap-starlight next
    fireEvent.click(screen.getByTestId("unified-genre-bundle-seoul-oktap-starlight"));
    await waitFor(() => expect(screen.getByTestId("unified-stage-mcp-budget-badge").textContent).toContain("7종 배치"));
    expect(onSpawnProp.mock.calls.slice(4).map((call) => call[0].id)).toEqual([
      "tripo-stage-seoul-rooftop-oktap",
      "meshy-prop-korean-pocha-table",
      "meshy-prop-electric-guitar",
    ]);
  });

  it("renders K-pop, esports, Joseon palace, and chaebol penthouse stages and socketed hero props with deduplicated bundle spawning", async () => {
    const onNotice = vi.fn();
    const onSpawnProp = vi.fn<StudioUnifiedStageBuildSectionProps["onSpawnProp"]>(async () => true);

    render(
      <StudioUnifiedStageBuildSection
        h={{ addSceneTemplate: () => true }}
        busy={false}
        onNotice={onNotice}
        onSpawnProp={onSpawnProp}
        onOpenFilePicker={vi.fn()}
      />,
    );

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
    expect(onSpawnProp.mock.calls.map((call) => call[0].id)).toEqual([
      "tripo-stage-idol-broadcast-stage",
      "meshy-prop-idol-wireless-mic",
      "meshy-prop-smartphone-tripod",
      "meshy-prop-electric-guitar",
    ]);

    fireEvent.click(screen.getByTestId("unified-genre-bundle-esports-pc-bang-duel"));
    await waitFor(() => expect(screen.getByTestId("unified-stage-mcp-budget-badge").textContent).toContain("8종 배치"));
    expect(onSpawnProp.mock.calls.slice(4).map((call) => call[0].id)).toEqual([
      "tripo-stage-korean-pc-bang-booth",
      "meshy-prop-gaming-headset",
      "meshy-prop-iced-coffee-cup",
      "meshy-prop-handheld-smartphone",
    ]);
  });

  it("renders interrogation, dance studio, bamboo courtyard, and glasshouse tea stages with socketed props and deduplicated bundle spawning", async () => {
    const onNotice = vi.fn();
    const onSpawnProp = vi.fn<StudioUnifiedStageBuildSectionProps["onSpawnProp"]>(async () => true);

    render(
      <StudioUnifiedStageBuildSection
        h={{ addSceneTemplate: () => true }}
        busy={false}
        onNotice={onNotice}
        onSpawnProp={onSpawnProp}
        onOpenFilePicker={vi.fn()}
      />,
    );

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
    expect(onSpawnProp.mock.calls.map((call) => call[0].id)).toEqual([
      "tripo-stage-police-interrogation",
      "meshy-prop-executive-contract-folio",
      "meshy-prop-medical-chart-clipboard",
      "meshy-prop-atelier-desk-lamp",
    ]);

    fireEvent.click(screen.getByTestId("unified-genre-bundle-rofan-glasshouse-tea-party"));
    await waitFor(() => expect(screen.getByTestId("unified-stage-mcp-budget-badge").textContent).toContain("8종 배치"));
    expect(onSpawnProp.mock.calls.slice(4).map((call) => call[0].id)).toEqual([
      "tripo-stage-rofan-glasshouse-tea",
      "meshy-prop-joseon-royal-seal",
      "meshy-prop-hanok-tea-tray",
      "meshy-prop-fantasy-grimoire",
    ]);
  });
});
