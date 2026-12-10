// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  buildContentProvenanceReceipt,
  compileConceptBoardDirection,
  instantiateMoodboardPreset,
} from "./concept-board-reference-steering";
import { CreativeConceptBoardSection } from "./CreativeConceptBoardSection";
import {
  CINEMATIC_CAMERA_MOVES,
  compileMotionDirectorPlan,
} from "./motion-director-planner";
import { MotionDirectorAssistantCard } from "./MotionDirectorAssistantCard";

vi.mock("@/shared/lib/i18n-bilingual-copy", () => ({
  useBilingual: () => (ko: string) => ko,
}));

afterEach(cleanup);

describe("무드보드 재료 조합 · 구도/화풍 강도 · C2PA 출처 영수증", () => {
  it("구도·화풍 강도와 무드보드 재료를 4,000자 이하 지시문으로 결정론 합성한다", () => {
    const hydrated = instantiateMoodboardPreset("sunset-lyric-webtoon");
    const compiled = compileConceptBoardDirection("우산 쓴 주인공", {
      structureStrength: 0.85,
      styleStrength: 0.9,
      preserveSubjectLikeness: true,
      trainingOptOut: true,
      ingredients: hydrated.ingredients,
    });

    expect(compiled.structureBand).toBe("strict");
    expect(compiled.styleBand).toBe("strong");
    expect(compiled.ingredientCount).toBe(3);
    expect(compiled.mergedPrompt).toContain("Structure reference adherence 85%");
    expect(compiled.mergedPrompt).toContain("Style reference adherence 90%");
    expect(compiled.mergedPrompt).toContain("우산 쓴 주인공");
  });

  it("생성 후보 이미지에 대해 결정론적 SHA-256 C2PA 출처 영수증을 생성한다", () => {
    const hydrated = instantiateMoodboardPreset("rofan-watercolor-atelier");
    const sampleResult = {
      id: "00000000-0000-4000-8000-000000000099",
      dataUrl: "data:image/png;base64,AA==",
      prompt: "황실 연회장 장면",
      operation: "generate" as const,
      model: "studio-clean-image-model",
      createdAt: 1_800_000_000_000,
      width: 1024,
      height: 1792,
    };
    const r1 = buildContentProvenanceReceipt({
      result: sampleResult,
      references: [],
      steering: {
        structureStrength: 0.7,
        styleStrength: 0.9,
        preserveSubjectLikeness: true,
        trainingOptOut: true,
        ingredients: hydrated.ingredients,
      },
    });
    const r2 = buildContentProvenanceReceipt({
      result: sampleResult,
      references: [],
      steering: {
        structureStrength: 0.7,
        styleStrength: 0.9,
        preserveSubjectLikeness: true,
        trainingOptOut: true,
        ingredients: hydrated.ingredients,
      },
    });

    expect(r1.schemaVersion).toBe("toonstudio.content-provenance.1");
    expect(r1.c2paClaimStatus).toBe("manifest-ready");
    expect(r1.trainingOptOut).toBe(true);
    expect(r1.recipeSha256).toHaveLength(64);
    expect(r1.recipeSha256).toBe(r2.recipeSha256);
  });

  it("UI에서 지시문 반영과 1클릭 되돌리기 및 한글 IME 조합 중 Enter 오작동 방지를 수행한다", () => {
    let latestPrompt = "초기 장면";
    const onApply = vi.fn((next: string) => {
      latestPrompt = next;
    });
    const view = render(
      <CreativeConceptBoardSection
        prompt={latestPrompt}
        references={[]}
        selectedResult={null}
        locked={false}
        onApplyPrompt={onApply}
      />,
    );

    const input = screen.getByLabelText("새 무드보드 재료 설명");
    fireEvent.change(input, { target: { value: "비 젖은 네온 간판" } });
    fireEvent.keyDown(input, { key: "Enter", isComposing: true });
    expect(screen.queryByText("비 젖은 네온 간판")).toBeNull();

    fireEvent.keyDown(input, { key: "Enter", isComposing: false });
    expect(screen.getByText("비 젖은 네온 간판")).toBeTruthy();

    fireEvent.click(screen.getByTestId("apply-concept-board-prompt-btn"));
    expect(onApply).toHaveBeenCalledTimes(1);
    expect(latestPrompt).toContain("[Concept Board Ingredients]");

    view.rerender(
      <CreativeConceptBoardSection
        prompt={latestPrompt}
        references={[]}
        selectedResult={null}
        locked={false}
        onApplyPrompt={onApply}
      />,
    );
    fireEvent.click(screen.getByTestId("undo-concept-board-prompt-btn"));
    expect(latestPrompt).toBe("초기 장면");
  });
});

describe("4계층 모션 디렉터 · 20종 카메라 무빙 · 선택 영역 모션 홀드", () => {
  it("20종의 명시적 카메라 궤적이 정의되어 있고 고속 카메라+고강도 조합 시 경고를 반환한다", () => {
    expect(CINEMATIC_CAMERA_MOVES).toHaveLength(20);
    const risky = compileMotionDirectorPlan({
      operation: "image-to-video",
      subjectIdentityKo: "주인공",
      singleCoreActionKo: "검을 휘두른다",
      sceneAtmosphereKo: "폭우 옥상",
      cameraMoveId: "whip-pan-transition",
      motionIntensity: 85,
      activeMotionRegions: ["hair-and-cape-wind", "aura-weapon-fx"],
      lockFaceAndCostume: true,
      lockBackgroundPerspective: true,
    });
    expect(risky.warningsKo.length).toBeGreaterThan(0);
    expect(risky.compiledPrompt).toContain("[Consistency Lock]");
    expect(risky.compiledPrompt).toContain("[Motion Focus]");
  });

  it("모션 디렉터 UI는 사용자 클릭 시에만 지시문을 채우고 자동 제출하지 않는다", () => {
    const onApply = vi.fn();
    render(
      <MotionDirectorAssistantCard
        operation="transition"
        hasStartAndEndKeyframes={false}
        busy={false}
        onApplyCompiledPrompt={onApply}
      />,
    );
    expect(onApply).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId("apply-motion-director-prompt-btn"));
    expect(onApply).toHaveBeenCalledTimes(1);
    expect(String(onApply.mock.calls[0]?.[0])).toContain("[Camera]");
  });
});
