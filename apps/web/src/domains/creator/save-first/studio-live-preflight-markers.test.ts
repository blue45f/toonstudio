import { describe, expect, it } from "vitest";

import { evaluateCommercialExportPreflight } from "../export/studio-unified-preflight-contract";
import {
  normalizeStudioPublishCompliance,
  validateStudioPublishCompliance,
} from "../publishing/publish-compliance";
import { validateStudioPublishPreflight } from "../studio-publish-preflight";
import {
  buildLivePreflightMarkers,
  countPreflightRemainingRequiredChecks,
  resolvePreflightIssueTarget,
} from "./studio-live-preflight-markers";

function fullyConfirmedCompliance() {
  return normalizeStudioPublishCompliance({
    audienceRating: "all",
    contentFlags: { sexualContent: false, violence: false, strongLanguage: false },
    thirdParty: { used: false, licensesConfirmed: false, attributionNotes: "" },
    ownershipRightsConfirmed: true,
    referenceRightsConfirmed: true,
    aiDisclosureConfirmed: true,
    policyReviewConfirmed: true,
  });
}

function approvedResult() {
  return validateStudioPublishPreflight({
    title: "1화 테스트",
    tags: ["판타지"],
    pages: [
      {
        id: "p1",
        reviewStatus: "approved",
        reviewLocked: true,
        images: [{ id: "img1", mimeType: "image/png", width: 800, height: 12_000, byteSize: 400_000 }],
      },
    ],
  });
}

describe("studio-live-preflight-markers", () => {
  it("Rights BOM 상업 차단과 미측정 대사, 규격 오류를 빨강/노랑 신호등으로 구분한다", () => {
    const compliance = fullyConfirmedCompliance();
    const commercialReport = evaluateCommercialExportPreflight({
      exportTarget: "webtoon-platform",
      publishProfile: "webtoon",
      documentWidthPx: 800,
      documentHeightPx: 12_000,
      bubbles: [],
      assets: [{ assetId: "a1", name: "비상업 소품", licenseCode: "CC-BY-NC" }],
    });
    const result = validateStudioPublishPreflight({ title: "", tags: [], pages: [] });
    const markers = buildLivePreflightMarkers({
      commercialReport,
      result,
      compliance,
      complianceResult: validateStudioPublishCompliance(compliance, "webtoon"),
    });

    expect(markers.map((marker) => marker.id)).toEqual(["rights", "dialogue", "spec"]);
    expect(markers[0]).toMatchObject({
      id: "rights",
      tone: "red",
      targetId: "publish-preflight-check-rights-bom",
    });
    expect(markers[1]).toMatchObject({
      id: "dialogue",
      tone: "yellow",
      statusKo: "직접 확인",
      targetId: "publish-preflight-check-legibility",
    });
    expect(markers[2]).toMatchObject({
      id: "spec",
      tone: "red",
      targetId: "publish-preflight-target-group",
    });
  });

  it("개인 백업(archive)은 권리를 통과로 위장하지 않고 백업 전용(yellow)으로 알린다", () => {
    const compliance = fullyConfirmedCompliance();
    const commercialReport = evaluateCommercialExportPreflight({
      exportTarget: "archive",
      publishProfile: "generic",
      documentWidthPx: 800,
      documentHeightPx: 26_000,
      bubbles: [
        { id: "b1", text: "경계 대사", fontSizePx: 28, topY: 12_770, bottomY: 12_840 },
      ],
      assets: [{ assetId: "a1", name: "비상업 소품", licenseCode: "CC-BY-NC" }],
    });
    const markers = buildLivePreflightMarkers({
      commercialReport,
      result: approvedResult(),
      compliance,
      complianceResult: validateStudioPublishCompliance(compliance, "generic"),
    });

    expect(markers[0]).toMatchObject({ id: "rights", tone: "yellow", statusKo: "백업 전용" });
    expect(markers[1]).toMatchObject({ id: "dialogue", tone: "green", statusKo: "통과" });
    expect(markers[2]).toMatchObject({ id: "spec", tone: "green", statusKo: "통과" });

    const slicedReport = evaluateCommercialExportPreflight({
      exportTarget: "webtoon-platform",
      publishProfile: "webtoon",
      documentWidthPx: 800,
      documentHeightPx: 26_000,
      bubbles: [
        { id: "b1", text: "경계 대사", fontSizePx: 28, topY: 12_770, bottomY: 12_840 },
      ],
      assets: [{ assetId: "a1", name: "CC0 배경", licenseCode: "CC0-1.0" }],
    });
    const slicedMarkers = buildLivePreflightMarkers({
      commercialReport: slicedReport,
      result: approvedResult(),
      compliance,
      complianceResult: validateStudioPublishCompliance(compliance, "webtoon"),
    });
    expect(slicedMarkers[2]).toMatchObject({ id: "spec", tone: "yellow", statusKo: "분할 조정 1곳" });
  });

  it("모든 실검사와 필수 확인이 끝나면 권리·말풍선·규격이 모두 초록(green)이다", () => {
    const compliance = fullyConfirmedCompliance();
    const commercialReport = evaluateCommercialExportPreflight({
      exportTarget: "webtoon-platform",
      publishProfile: "webtoon",
      documentWidthPx: 800,
      documentHeightPx: 12_000,
      bubbles: [{ id: "b1", text: "또렷한 대사", fontSizePx: 28, topY: 200, bottomY: 280 }],
      assets: [{ assetId: "a1", name: "CC0 배경", licenseCode: "CC0-1.0" }],
    });
    const markers = buildLivePreflightMarkers({
      commercialReport,
      result: approvedResult(),
      compliance,
      complianceResult: validateStudioPublishCompliance(compliance, "webtoon"),
    });

    expect(markers.every((marker) => marker.tone === "green")).toBe(true);
    expect(countPreflightRemainingRequiredChecks(compliance, "none")).toBe(0);
    expect(countPreflightRemainingRequiredChecks(normalizeStudioPublishCompliance(null), "generated")).toBe(9);
  });

  it("문제 항목 출처에 따라 해결 위치를 정확히 연결한다", () => {
    expect(resolvePreflightIssueTarget({ code: "RB-1", severity: "error", source: "소재 권리" }))
      .toBe("publish-preflight-check-rights-bom");
    expect(resolvePreflightIssueTarget({ code: "ML-1", severity: "warning", source: "모바일 가독성" }))
      .toBe("publish-preflight-check-legibility");
    expect(resolvePreflightIssueTarget({ code: "SS-1", severity: "warning", source: "스마트 컷" }))
      .toBe("publish-preflight-check-smart-slice");
    expect(resolvePreflightIssueTarget({ code: "OWNERSHIP_RIGHTS_UNCONFIRMED", severity: "error", source: "자가 점검" }))
      .toBe("publish-compliance-title");
    expect(resolvePreflightIssueTarget({ code: "TITLE_REQUIRED", severity: "error", source: "구조" }))
      .toBe("publish-preflight-target-group");
  });
});
