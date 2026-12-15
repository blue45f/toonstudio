// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { deconstructFreshIdeasThesis, ingestFreshIdeasSources } from "./lenses/source-thesis-deconstruct";
import { generateFiveOrthogonalLenses } from "./lenses/orthogonal-lenses";
import { runFreshIdeasModeCWorkflow } from "./channel-drafts/distribution-quality";
import { resetFreshIdeasBridgeEnvelope } from "./pacing/spark-pace-motion-bridge";
import { extractMultimodalStructuralAnchors } from "./lenses/multimodal-anchors";
import { StudioFreshIdeasV2WorkbenchCard } from "./EditorialRemixWorkbenchCard";

const { database } = vi.hoisted(() => {
  let value: string | null = null;
  return {
    database: {
      kvGet: vi.fn(async () => value),
      kvSet: vi.fn(async (_namespace: string, _key: string, raw: string) => {
        value = raw;
      }),
      reset: () => {
        value = null;
      },
    },
  };
});

vi.mock("../workspace/local-database-runtime", () => ({
  acquireStudioLocalDatabase: async () => database,
}));

beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
  resetFreshIdeasBridgeEnvelope();
  database.reset();
});

afterEach(cleanup);

describe("Fresh Ideas 정량 피크·시차 앵커 · 3·4·5부작 커리큘럼 · 에피소드 콘티 승격 · KV 경계 정합성", () => {
  it("CSV/파이프 표 피크 셀·Breaking 릴리즈·화자 충돌·2026 시차 앵커를 추출해 논지 해체에 반영한다", () => {
    const anchors = extractMultimodalStructuralAnchors([
      {
        title: "2023년 배경 자동화 회고록",
        kind: "self-past-post",
        publishedYear: 2023,
        content: [
          "[00:00] 오프닝 · 초기 도입 기대",
          "[04:15] 하지만 클로즈업 외곽선 두께 불일치로 몰입이 급락한다",
          "공정,소요시간,반려율",
          "콘티,120,10",
          "선화보정,285,46",
          "- Breaking: 구형 외곽선 캐시 포맷 제거 (#3280)",
          "- Feat: 375px 세로 스크롤 밀도 가드 추가",
          "- Fix: 말풍선 줄바꿈 떨림 패치",
          "배경팀장: 3D 투시 속도는 충분합니다.",
          "작화PD: 하지만 클로즈업 선굵기가 얇아 감정선이 깨집니다.",
        ].join("\n"),
      },
    ]);

    expect(anchors.pivotChapter?.timestamp).toBe("04:15");
    expect(anchors.tabular?.peakCellSummaryKo).toContain("285");
    expect(anchors.releaseBreakdown).toMatchObject({ breakingCount: 1, featCount: 1, fixCount: 1 });
    expect(anchors.speakerClashSummaryKo).toContain("배경팀장");
    expect(anchors.temporalRefreshSummaryKo).toContain("2023년");

    const bundle = ingestFreshIdeasSources([
      {
        id: "csv-1",
        title: "공정 정량 시트",
        kind: "sheet-csv",
        content: "단계,시간,반려율\n선화,240,42\n배경,180,18",
      },
    ]);
    const decon = deconstructFreshIdeasThesis(bundle);
    expect(decon.elevatedCaveatKo).toContain("240");
  });

  it("Mode C에서 3·4·5부작 편수를 전환하고 개별 회차를 1클릭으로 Mode A 콘티 시드로 승격한다", async () => {
    const onCreateStoryboardSeedPacket = vi.fn();
    render(
      <StudioFreshIdeasV2WorkbenchCard
        sourceTitle="침수 도서관 시즌1 기획"
        sourceSummaryKo="주간 70컷 마감에서 3D 배경과 인물 선굵기를 정합한다."
        onCreateStoryboardSeedPacket={onCreateStoryboardSeedPacket}
      />,
    );

    fireEvent.click(screen.getByTestId("fresh-ideas-source-drawer-toggle"));
    fireEvent.click(screen.getByTestId("fresh-ideas-preset-csv-table"));
    expect(screen.getByTestId("fresh-ideas-structural-anchors-bar").textContent).toContain("285");

    fireEvent.click(screen.getByTestId("fresh-ideas-mode-mode-c-ecosystem"));
    fireEvent.click(screen.getByTestId("fresh-ideas-series-count-4"));
    expect(screen.getByTestId("fresh-ideas-promote-series-part-4")).toBeTruthy();
    expect(screen.queryByTestId("fresh-ideas-promote-series-part-5")).toBeNull();

    fireEvent.click(screen.getByTestId("fresh-ideas-series-storyboard-part-2"));
    await waitFor(() => expect(onCreateStoryboardSeedPacket).toHaveBeenCalledTimes(1));
    expect(screen.getByTestId("fresh-ideas-v3-storyboard-packet-preview")).toBeTruthy();

    const bundle = ingestFreshIdeasSources([{ id: "s", title: "주제", kind: "article", content: "본문" }]);
    const lenses = generateFiveOrthogonalLenses(bundle, deconstructFreshIdeasThesis(bundle));
    expect(
      runFreshIdeasModeCWorkflow({
        sourceTitle: "주제",
        targetPersonaKo: bundle.targetPersonaKo,
        lenses,
        seriesPartCount: 4,
      }).serializedSeries,
    ).toHaveLength(4);
  });
});
