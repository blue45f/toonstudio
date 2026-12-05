// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n-core";

import { extractEpisodeTelemetryForFreshIdeas } from "./fresh-ideas-episode-telemetry-adapter";
import { freshIdeasIdeaBank } from "./fresh-ideas-idea-bank-repository";
import { deconstructFreshIdeasThesis, ingestFreshIdeasSources } from "./fresh-ideas-ingest-deconstruct";
import { MULTIMODAL_QUICK_PRESETS } from "./fresh-ideas-structural-anchors";
import { buildBg3dEpisodeTelemetrySource } from "./fresh-ideas-studio-host-telemetry";
import { StudioFreshIdeasV2WorkbenchCard } from "./StudioFreshIdeasV2WorkbenchCard";

vi.mock("../studio-local-database-runtime", () => ({
  acquireStudioLocalDatabase: async () => ({
    kvGet: async () => null,
    kvSet: async () => undefined,
  }),
}));

beforeEach(() => {
  useI18n.setState({ lang: "ko" });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("Fresh Ideas — diagram flow anchors, visual-diagram preset, on-mount bank & BG3D live telemetry", () => {
  it("extracts diagram arrow flows and exposes visual-diagram quick preset in structural anchors", () => {
    expect(MULTIMODAL_QUICK_PRESETS.some((p) => p.id === "visual-diagram")).toBe(true);

    const bundle = ingestFreshIdeasSources([
      {
        id: "diag-1",
        title: "선화·식자 파이프라인 흐름도",
        kind: "visual-diagram",
        content: "콘티 확정 -> 3D 카메라 배치 -> 선화 보정 -> 최종 식자",
      },
    ]);
    const deconstruction = deconstructFreshIdeasThesis(bundle);

    expect(bundle.structuralAnchors.diagramFlows[0]).toBe(
      "콘티 확정 → 3D 카메라 배치 → 선화 보정 → 최종 식자",
    );
    expect(bundle.structuralAnchors.summaryBadgesKo.some((b) => b.includes("도식 흐름"))).toBe(true);
    expect(deconstruction.secondOrderChainKo).toContain("2차 효과");
  });

  it("loads Idea Bank count immediately on Mode A mount and applies visual-diagram preset in source drawer", async () => {
    vi.spyOn(freshIdeasIdeaBank, "list").mockResolvedValue([
      {
        id: "rec-mount-1",
        savedAtIso: "2026-12-05T00:00:00Z",
        dateIso: "2026-12-05",
        sourceTitleAndUrl: "샘플 원문 (https://studio.local/reports/a)",
        lensId: "01-contrarian-take",
        headlineKo: "샘플 시드 헤드라인",
        targetPersonaAndChannel: "웹툰 제작팀 · linkedin-kr",
        effortTagKo: "30분 분석형",
        draftStatus: "Drafted",
      },
    ]);

    render(
      <StudioFreshIdeasV2WorkbenchCard
        sourceTitle="1화 클라이맥스 연출 점검"
        sourceSummaryKo="선굵기 1.35px 기준선을 잠그면 재작업이 40% 줄어든다."
      />,
    );

    await waitFor(() => {
      expect(screen.getByTestId("fresh-ideas-bank-count").textContent).toContain("뱅크 1건");
    });

    fireEvent.click(screen.getByTestId("fresh-ideas-source-drawer-toggle"));
    expect(screen.getByTestId("fresh-ideas-deconstruction-summary").textContent).toContain("2차 파급:");
    fireEvent.click(screen.getByTestId("fresh-ideas-preset-visual-diagram"));
    expect(screen.getByTestId("fresh-ideas-structural-anchors-bar").textContent).toContain("도식 흐름");
  });

  it("maps BG3D Verify AI adoption ratio and safe-zone score into live episode telemetry cuts", () => {
    const src = buildBg3dEpisodeTelemetrySource({
      episodeTitleKo: "황궁 연회장 테라스 씬",
      activeRemixAngleKo: "1.35px 세공 선굵기로 원경 밀도를 분리해요.",
      actionableStepsKo: [
        "1컷 부감 테라스 개구부 2.4m 고정",
        "2컷 주인공 오버숄더 역광 3.2:1 유지",
        "3컷 손끝 소품 인서트 포커스",
        "4컷 무대사 여백 클로즈업 엔딩",
      ],
      bg3dAdoptionRatioPct: 50,
      safeZoneScore100: 92,
    });
    expect(src).toBeDefined();
    const extracted = extractEpisodeTelemetryForFreshIdeas(src!);
    expect(extracted.isEmptyDocument).toBe(false);
    expect(extracted.cutCount).toBe(4);
    expect(extracted.bg3dCutCount).toBe(2);
    expect(extracted.silentActionCutCount).toBe(1);
  });
});
