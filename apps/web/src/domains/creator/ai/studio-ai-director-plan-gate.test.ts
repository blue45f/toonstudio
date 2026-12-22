import { describe, expect, it } from "vitest";

import { buildCharacterCanonSheet } from "./canon/studio-character-canon";
import { CANON_SCENE_PROMPT_MAX, CanonScenePromptLimitError, compileCanonScenePrompt } from "./canon/studio-character-canon-prompt";
import { createEmptyStudioAiImageReferenceDocument } from "./studio-ai-image-reference-roles";
import {
  appendPreviousCutAnchorToDocument,
  buildAutoBoundCanonUpdates,
  buildCanonApplicationUpdates,
  evaluateComicDirectorPreRenderPlan,
  resolvePreviousCutVisualAnchor,
} from "./studio-ai-director-plan-gate";
import type { ScenarioPreviewItem } from "../workspace/scenario-layout";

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

  it("글이 없거나 메모, 음악만 적은 컷이 앞에 있어도 화자를 다른 컷에 붙이지 않고, 나레이션은 화자로 세지 않는다", () => {
    const report = evaluateComicDirectorPreRenderPlan({
      items: [
        makeScene({ dialogue: "", summary: "" }),
        makeScene({ dialogue: "※ 유진: 다시 쓸 대사" }),
        makeScene({ dialogue: "BGM: 잔잔한 피아노" }),
        makeScene({ dialogue: "나레이션: 그날 밤이었다.\n서하(놀라며): 누구야?" }),
        makeScene({ dialogue: "나레이션: 비가 그쳤다." }),
      ],
      selectedIndexes: [0, 1, 2, 3, 4],
      canonSheets: [],
      referenceSignature: "sig-3",
      referencesLoading: false,
      missingReferenceCount: 0,
      referenceCount: 0,
    });
    expect(report.cutMetrics.map(({ speaker }) => speaker)).toEqual([null, "유진", null, "서하", null]);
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

  it("실제 컴파일한 4000자 경계까지 보존하고 초과 시 선택·자동 바인딩 모두 거절한다", () => {
    const sheet = buildCharacterCanonSheet({ name: "서하", appearance: "검은 머리", outfit: "", tags: [],
      referenceImage: null, referenceSource: null, referenceLabel: null,
      writingGuide: { sourceId: "source", label: "말투 유형", speechEndings: ["~군요"], sampleLines: ["😀 안녕하세요"], forbiddenLines: [], visualDirection: "편지를 접는다." } });
    const block = compileCanonScenePrompt("", [sheet]);
    const exact = makeScene({ imagePrompt: "가".repeat(CANON_SCENE_PROMPT_MAX - block.length - 2) });
    const expected = compileCanonScenePrompt(exact.imagePrompt, [sheet]);
    expect(expected).toHaveLength(CANON_SCENE_PROMPT_MAX);
    expect(buildCanonApplicationUpdates({ items: [exact], indexes: [0, 0], sheets: [sheet] })).toEqual([{ index: 0, nextImagePrompt: expected }]);
    const over = makeScene({ imagePrompt: exact.imagePrompt + "😀" });
    expect(() => buildCanonApplicationUpdates({ items: [exact, over], indexes: [0, 1], sheets: [sheet] })).toThrow(CanonScenePromptLimitError);
    expect(() => buildAutoBoundCanonUpdates({ items: [exact, over], bindings: [{ panelIndex: 0, sheet }, { panelIndex: 1, sheet }] })).toThrow(CanonScenePromptLimitError);
    expect(over.imagePrompt).toBe(exact.imagePrompt + "😀");
  });

  it("원문 길이가 짧아도 JSON 이스케이프를 거친 제어문자의 실제 길이로 제한한다", () => {
    const sheet = buildCharacterCanonSheet({ name: "서하", appearance: "검은 머리", outfit: "", tags: [],
      referenceImage: null, referenceSource: null, referenceLabel: null,
      writingGuide: { sourceId: "source", label: "말투 유형", speechEndings: [], sampleLines: [String.fromCharCode(1).repeat(700)], forbiddenLines: [], visualDirection: "" } });
    expect(sheet.writingGuide?.sampleLines[0]).toHaveLength(700);
    expect(() => buildCanonApplicationUpdates({ items: [makeScene()], indexes: [0], sheets: [sheet] })).toThrow(CanonScenePromptLimitError);
  });
});
