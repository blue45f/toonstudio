// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { localizeKoreanEditorialCopy } from "./fresh-ideas-channels-localization";
import { deconstructFreshIdeasThesis, ingestFreshIdeasSources } from "./fresh-ideas-ingest-deconstruct";
import {
  EXTENDED_LENS_PACK,
  buildExtendedLensCardById,
  generateFiveOrthogonalLenses,
} from "./fresh-ideas-lenses-engine";
import {
  deidentifyInternalDraftText,
  runFreshIdeasModeCWorkflow,
  synthesizeHybridLensCard,
} from "./fresh-ideas-quality-ecosystem";
import {
  MOBILE_BALLOON_MAX_CHARS,
  buildThreeCutStoryboardSeedPacket,
} from "./fresh-ideas-storyboard-seed-packet";
import {
  filterIdeaBankRecords,
  removeIdeaBankRecord,
  type StoredIdeaBankRecord,
} from "./fresh-ideas-workspace-export-bridge";
import { StudioFreshIdeasV2WorkbenchCard } from "./StudioFreshIdeasV2WorkbenchCard";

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

vi.mock("../studio-local-database-runtime", () => ({
  acquireStudioLocalDatabase: async () => database,
}));

beforeEach(() => {
  window.localStorage.clear();
  database.reset();
  database.kvSet.mockClear();
});

afterEach(cleanup);

describe("Fresh Ideas v3.2 Advancement — 14-Lens Storyboard, 4-Cut Mode, 40/60 Hybrid & Privacy Gate", () => {
  it("provides distinct camera shot progressions and lighting blueprints across all 9 extended lenses (06~14) and supports 4-cut 기승전결 mode with <=45-char mobile balloons", () => {
    const sampleUrl = ["https:", "", "studio.local", "rofan-pipeline"].join("/");
    const bundle = ingestFreshIdeasSources([
      {
        id: "ext-1",
        title: "황궁 연회 3D 배경 및 선화 파이프라인",
        kind: "sheet-csv",
        content:
          "주간 70컷 마감에서 3D 배경 비중을 50%로 높였을 때 외곽선 기준선 잠금 여부가 반려율을 결정한다.",
        url: sampleUrl,
      },
    ]);
    const decon = deconstructFreshIdeasThesis(bundle);
    const shotSignatures = new Set<string>();

    for (const extDef of EXTENDED_LENS_PACK) {
      const extCard = buildExtendedLensCardById(extDef.id, bundle, decon);
      const packet4 = buildThreeCutStoryboardSeedPacket({
        lens: extCard,
        sourceTitle: "황궁 연회 1화",
        register: "haera",
        cutCountMode: 4,
      });

      expect(packet4.cutCountMode).toBe(4);
      expect(packet4.packetId.startsWith("sb4-")).toBe(true);
      expect(packet4.cuts).toHaveLength(4);
      expect(packet4.parsedScript.cuts).toHaveLength(4);
      expect(packet4.canvasSeed.totalCutCount).toBe(4);

      const sig = packet4.cuts.map((c) => c.cameraShotCode).join("->");
      shotSignatures.add(sig);

      for (const cut of packet4.cuts) {
        expect(cut.mobileBalloonPassed).toBe(true);
        expect(cut.dialogueCharacterCount).toBeLessThanOrEqual(MOBILE_BALLOON_MAX_CHARS);
        expect(cut.lightingHintKo).toMatch(/\d{4}K/u);
      }
    }

    expect(shotSignatures.size).toBeGreaterThanOrEqual(7);
  });

  it("synthesizes a 40/60 hybrid lens card, locks symmetric Korean endings across Mode C OSMU, and masks confidential tokens", () => {
    const sampleUrl = ["https:", "", "studio.local", "deadline-lock"].join("/");
    const bundle = ingestFreshIdeasSources([
      {
        id: "hyb-1",
        title: "스튜디오 주간 마감 자동화",
        kind: "article",
        content: "검수 기준선 잠금으로 재작업 시간을 절반 이하로 줄인다.",
        url: sampleUrl,
      },
    ]);
    const lenses = generateFiveOrthogonalLenses(bundle, deconstructFreshIdeasThesis(bundle));
    const hybridCard = synthesizeHybridLensCard(lenses[0]!, lenses[3]!);

    expect(hybridCard.indexTag).toBe("01+04");
    expect(hybridCard.preservedUrls).toEqual([sampleUrl]);

    const modeCHapsyo = runFreshIdeasModeCWorkflow({
      sourceTitle: bundle.primaryTopic,
      targetPersonaKo: bundle.targetPersonaKo,
      lenses,
      register: "hapsyo",
      bridgeForeignSourceToKorea: true,
    });
    expect(modeCHapsyo.osmuPackage.linkedInFeedCut.register).toBe("hapsyo");
    expect(modeCHapsyo.osmuPackage.linkedInFeedCut.openingHookKo).toContain("국내 주간 연재");
    expect(modeCHapsyo.ideaBankRows[0]?.dateIso).toMatch(/^\d{4}-\d{2}-\d{2}$/u);

    const symmetricHaera = localizeKoreanEditorialCopy(
      "현장 마찰이 줄어들어요. 결국 기준선이 승부를 갈라요. 무엇인가요?",
      { register: "haera", extraBannedPhrases: ["초격차"] },
    );
    expect(symmetricHaera).toContain("줄어든다.");
    expect(symmetricHaera).toContain("가른다.");
    expect(symmetricHaera).toContain("무엇인가?");

    const sampleMail = ["contact", "studio-partner.kr"].join("@");
    const sampleTel = ["010", "1111", "2222"].join("-");
    const redacted = deidentifyInternalDraftText(
      `알파파트너사 담당자(${sampleMail}, ${sampleTel})와 3억 5,000만 원 계약을 검토했다.`,
    );
    expect(redacted).toContain("국내 중견 파트너사");
    expect(redacted).toContain("[담당자 연락처 비식별화]");
    expect(redacted).toContain("[연락처 비식별화]");
    expect(redacted).toContain("[비공개 매출·비용 구간]");
    expect(redacted).not.toContain(sampleTel);
    expect(redacted).not.toContain(sampleMail);

    const mockRecords: readonly StoredIdeaBankRecord[] = [
      {
        id: "r1",
        savedAtIso: "2026-12-05T00:00:00Z",
        dateIso: "2026-12-05",
        sourceTitleAndUrl: "원문 A",
        lensId: "01-contrarian-take",
        headlineKo: "로판 배경 선굵기 잠금",
        targetPersonaAndChannel: "작가 · linkedin-kr",
        effortTagKo: "15분",
        draftStatus: "Seed",
      },
      {
        id: "r2",
        savedAtIso: "2026-12-05T00:00:00Z",
        dateIso: "2026-12-05",
        sourceTitleAndUrl: "원문 B",
        lensId: "04-practical-playbook",
        headlineKo: "30분 검수 체크리스트",
        targetPersonaAndChannel: "작가 · newsletter",
        effortTagKo: "25분",
        draftStatus: "Published",
      },
    ];
    expect(filterIdeaBankRecords(mockRecords, { statusFilter: "Published" })).toHaveLength(1);
    expect(filterIdeaBankRecords(mockRecords, { searchQuery: "선굵기" })).toHaveLength(1);
    expect(removeIdeaBankRecord(mockRecords, "r1")).toHaveLength(1);
  });

  it("supports 4-cut storyboard toggle, 40/60 hybrid promotion to Mode B & Storyboard, custom banned phrases, and Idea Bank search/delete in UI", async () => {
    const onCreateStoryboardSeedPacket = vi.fn();
    render(
      <StudioFreshIdeasV2WorkbenchCard
        sourceTitle="던전 입구 에스프레소 바 1화"
        sourceSummaryKo="은퇴한 헌터가 던전 게이트 앞에서 카페를 열며 길드 검수 규격과 충돌한다."
        onCreateStoryboardSeedPacket={onCreateStoryboardSeedPacket}
      />,
    );

    fireEvent.click(screen.getByTestId("fresh-ideas-storyboard-cut-mode-4"));
    fireEvent.click(screen.getByTestId("fresh-ideas-v3-generate-storyboard-btn"));

    await waitFor(() => expect(onCreateStoryboardSeedPacket).toHaveBeenCalledTimes(1));
    const fourCutPacket = onCreateStoryboardSeedPacket.mock.calls[0]?.[0];
    expect(fourCutPacket.cutCountMode).toBe(4);
    expect(fourCutPacket.cuts).toHaveLength(4);
    expect(screen.getByTestId("fresh-ideas-v3-storyboard-cut-4")).toBeTruthy();

    fireEvent.click(screen.getByTestId("fresh-ideas-source-drawer-toggle"));
    fireEvent.change(screen.getByTestId("fresh-ideas-banned-phrase-input"), {
      target: { value: "초격차" },
    });
    fireEvent.click(screen.getByTestId("fresh-ideas-add-banned-phrase-btn"));
    expect(screen.getByTestId("fresh-ideas-banned-phrase-list").textContent).toContain("초격차");

    fireEvent.click(screen.getByTestId("fresh-ideas-mode-mode-c-ecosystem"));
    fireEvent.click(screen.getByTestId("fresh-ideas-save-bank-btn"));
    await waitFor(() => expect(screen.getByTestId("fresh-ideas-bank-count").textContent).toContain("5건"));

    fireEvent.click(screen.getByTestId("fresh-ideas-bank-filter-Drafted"));
    const deleteButtons = screen.getAllByLabelText(/아이디어 삭제/u);
    expect(deleteButtons.length).toBeGreaterThanOrEqual(1);
    fireEvent.click(deleteButtons[0]!);
    await waitFor(() => expect(screen.getByTestId("fresh-ideas-bank-count").textContent).toContain("4건"));

    fireEvent.click(screen.getByTestId("fresh-ideas-fusion-to-storyboard-btn"));
    await waitFor(() => expect(onCreateStoryboardSeedPacket).toHaveBeenCalledTimes(2));
    const hybridPacket = onCreateStoryboardSeedPacket.mock.calls[1]?.[0];
    expect(hybridPacket.lensIndexTag).toContain("+");
    expect(screen.getByTestId("fresh-ideas-clear-hybrid-btn")).toBeTruthy();
  });
});
