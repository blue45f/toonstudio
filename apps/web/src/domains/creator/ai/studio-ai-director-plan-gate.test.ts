import { describe, expect, it } from "vitest";

import { buildCharacterCanonSheet } from "./canon/studio-character-canon";
import { createEmptyStudioAiImageReferenceDocument } from "./studio-ai-image-reference-roles";
import {
  appendPreviousCutAnchorToDocument,
  buildAutoBoundCanonUpdates,
  evaluateComicDirectorPreRenderPlan,
  resolvePreviousCutVisualAnchor,
} from "./studio-ai-director-plan-gate";
import type { ScenarioPreviewItem } from "../studio-scenario-layout";

function makeScene(overrides: Partial<ScenarioPreviewItem> = {}): ScenarioPreviewItem {
  return {
    frame: { x: 0, y: 0, width: 672, height: 480 },
    bubbles: [],
    beatType: "turn",
    summary: "폐역 만남",
    imagePrompt: "비 내리는 플랫폼에서 서하가 뒤돌아본다.",
    dialogue: "서하: 정말 다시 왔구나.",
    aspect: "landscape",
    ...overrides,
  };
}

describe("AI 코믹 디렉터 사전 레이아웃 게이트·캐논 자동 바인딩·인접 컷 앵커", () => {
  it("선택된 가로형 컷에 180자 초과 과밀 대사가 있으면 사전 게이트에서 차단한다", () => {
    const denseCut = makeScene({
      dialogue: "서하: " + "긴박한 대사와 독백이 한 컷 안에 지나치게 길게 이어집니다. ".repeat(6),
    });
    const report = evaluateComicDirectorPreRenderPlan({
      items: [denseCut],
      selectedIndexes: [0],
      canonSheets: [],
      referenceSignature: "sig-1",
      referencesLoading: false,
      missingReferenceCount: 0,
      referenceCount: 0,
    });
    expect(report.blockCount).toBeGreaterThan(0);
    expect(report.blockingReasons[0]).toContain("대사 밀도 초과");
  });

  it("대본 화자명과 일치하는 CharacterCanonSheet를 자동 감지해 미주입 컷에 바인딩 업데이트를 만든다", () => {
    const seohaCanon = buildCharacterCanonSheet({
      name: "서하",
      appearance: "흑단발과 왼쪽 눈 밑 점",
      outfit: "검은 트렌치 코트",
      tags: ["차분한 눈매"],
      referenceImage: null,
      referenceSource: null,
      referenceLabel: null,
    });
    const cut1 = makeScene();
    const report = evaluateComicDirectorPreRenderPlan({
      items: [cut1],
      selectedIndexes: [0],
      canonSheets: [seohaCanon],
      referenceSignature: "sig-2",
      referencesLoading: false,
      missingReferenceCount: 0,
      referenceCount: 0,
    });
    expect(report.blockCount).toBe(0);
    expect(report.unboundMatchedCanons).toHaveLength(1);

    const updates = buildAutoBoundCanonUpdates({
      items: [cut1],
      bindings: report.unboundMatchedCanons,
    });
    expect(updates).toHaveLength(1);
    expect(updates[0]!.nextImagePrompt).toContain("흑단발과 왼쪽 눈 밑 점");
  });

  it("직전 승인 컷의 후보를 추출해 location 연속성 앵커 레퍼런스로 안전하게 연결한다", () => {
    const cut1 = makeScene({
      approvedImageCandidateId: "cand-approved",
      imageDataUrl: "data:image/png;base64,YQ==",
    });
    const cut2 = makeScene({
      summary: "가까워진 거리",
      dialogue: "유진: 늦어서 미안해.",
    });
    const anchor = resolvePreviousCutVisualAnchor([cut1, cut2], 1);
    expect(anchor?.sourceCutIndex).toBe(0);
    expect(anchor?.reference?.role).toBe("location");

    const updatedDoc = appendPreviousCutAnchorToDocument(
      createEmptyStudioAiImageReferenceDocument(),
      anchor!,
    );
    expect(updatedDoc.references).toHaveLength(1);
    expect(updatedDoc.references[0]?.id).toContain("prev-cut-1-cand-approved");
  });
});
