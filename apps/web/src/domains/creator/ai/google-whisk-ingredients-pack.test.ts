import { describe, expect, it, vi } from "vitest";

import {
  GOOGLE_FLOW_URL,
  GOOGLE_WHISK_URL,
  WHISK_NEGATIVE_GUARDRAILS_EN,
  WHISK_PACK_SCHEMA,
  WHISK_SCENE_LIGHTING_OPTIONS,
  WHISK_STYLE_FINISH_OPTIONS,
  WHISK_SUBJECT_SHEET_MODES,
  buildWhiskIngredientsPack,
  type WhiskSceneLightingId,
  type WhiskStyleFinishId,
  type WhiskSubjectSheetMode,
} from "./google-whisk-ingredients-pack";

const BANNED_HYPE_RE =
  /극대화|압도적|혁신적|차세대|초격차|독보적|패러다임|원활한\s+워크플로우|가능하게\s+합니다|경험을\s+제공합니다|워크플로우를\s+보장/u;

describe("google-whisk-ingredients-pack", () => {
  it("plan-only 정책과 공식 Whisk·Flow URL을 고정하고 네트워크·스토리지 부수효과 없이 결정론적으로 생성한다", () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");

    const first = buildWhiskIngredientsPack({
      characterName: "한서윤",
      characterNotes: "단발 갈색 머리, 금테 안경, 남색 트렌치코트",
      sheetMode: "4-view-turnaround",
      sceneDescription: "해 질 녘 한옥 서점 앞 골목",
      lighting: "golden-sunset",
      style: "korea-ink-gouache",
    });
    const second = buildWhiskIngredientsPack({
      characterName: "한서윤",
      characterNotes: "단발 갈색 머리, 금테 안경, 남색 트렌치코트",
      sheetMode: "4-view-turnaround",
      sceneDescription: "해 질 녘 한옥 서점 앞 골목",
      lighting: "golden-sunset",
      style: "korea-ink-gouache",
    });

    expect(first).toEqual(second);
    expect(fetchSpy).not.toHaveBeenCalled();

    expect(first.schema).toBe(WHISK_PACK_SCHEMA);
    expect(first.policy).toMatchObject({
      executionMode: "plan-only",
      accountVerified: false,
      billingGuardEnforced: false,
      videoCreditsUsed: 0,
      imageModelLabel: "Nano Banana 3",
      whiskUrl: GOOGLE_WHISK_URL,
      flowUrl: GOOGLE_FLOW_URL,
    });
    expect(first.policy.whiskUrl).toBe("https://labs.google/fx/tools/whisk");
    expect(first.policy.flowUrl).toBe("https://labs.google/fx/tools/flow");

    fetchSpy.mockRestore();
  });

  it("Subject · Scene · Style 3슬롯 구조와 부정 가드레일·2점 투시 빈 무대 규칙을 정확히 조립한다", () => {
    const pack = buildWhiskIngredientsPack({
      characterName: "이도현",
      characterNotes: "왼쪽 눈썹 흉터, 회색 집업, 검정 백팩",
      sheetMode: "6-expression-sheet",
      sceneDescription: "비 젖은 서울 지하철 출구 계단",
      lighting: "rainy-night",
      style: "noir-monochrome-ink",
    });

    expect(pack.slots).toHaveLength(3);
    expect(pack.slots.map((slot) => slot.kind)).toEqual(["subject", "scene", "style"]);
    expect(pack.slots.map((slot) => slot.badgeLabel)).toEqual([
      "1. Subject · 피사체",
      "2. Scene · 배경",
      "3. Style · 화풍",
    ]);

    const [subject, scene, style] = pack.slots;
    expect(subject.promptEn).toContain('Original adult Korean webtoon character "이도현"');
    expect(subject.promptEn).toContain("왼쪽 눈썹 흉터, 회색 집업, 검정 백팩");
    expect(subject.promptEn).toContain("6-expression bust portrait grid");
    expect(subject.promptEn).toContain(WHISK_NEGATIVE_GUARDRAILS_EN);

    expect(scene.guidanceKo).toContain("2점 투시");
    expect(scene.promptEn).toContain("strict 2-point perspective");
    expect(scene.promptEn).toContain("Empty architectural webtoon stage ready for character placement");
    expect(scene.promptEn).toContain("비 젖은 서울 지하철 출구 계단");
    expect(scene.promptEn).toContain("wet pavement specular reflections");
    expect(scene.promptEn).toContain(WHISK_NEGATIVE_GUARDRAILS_EN);

    expect(style.promptEn).toContain("noir-monochrome-ink");
    expect(style.promptEn).toContain("high-contrast black dip-pen ink work");
    expect(style.promptEn).toContain(WHISK_NEGATIVE_GUARDRAILS_EN);

    expect(pack.combinedContinuityPromptEn).toContain("/image Continuity webtoon frame");
    expect(pack.combinedContinuityPromptEn).toContain("이도현");
    expect(pack.combinedContinuityPromptEn).toContain("strict 2-point perspective");
    expect(pack.combinedContinuityPromptEn).toContain(WHISK_NEGATIVE_GUARDRAILS_EN);
  });

  it("모든 시트 모드·조명·화풍 프리셋 조합을 지원하고 Markdown·JSON 내보내기를 유효하게 만든다", () => {
    const sheetModes: readonly WhiskSubjectSheetMode[] = WHISK_SUBJECT_SHEET_MODES.map((m) => m.id);
    const lightings: readonly WhiskSceneLightingId[] = WHISK_SCENE_LIGHTING_OPTIONS.map((l) => l.id);
    const styles: readonly WhiskStyleFinishId[] = WHISK_STYLE_FINISH_OPTIONS.map((s) => s.id);

    expect(sheetModes).toEqual(["4-view-turnaround", "6-expression-sheet", "action-key-poses"]);
    expect(lightings).toEqual(["morning-sunlit", "golden-sunset", "twilight-lantern", "rainy-night"]);
    expect(styles).toEqual([
      "korea-ink-gouache",
      "modern-cel-webtoon",
      "painterly-rofan",
      "noir-monochrome-ink",
    ]);

    for (const sheetMode of sheetModes) {
      const pack = buildWhiskIngredientsPack({ sheetMode });
      expect(pack.inputSummary.sheetMode).toBe(sheetMode);
      expect(pack.slots[0].promptEn).toContain(WHISK_NEGATIVE_GUARDRAILS_EN);
    }

    for (const lighting of lightings) {
      const pack = buildWhiskIngredientsPack({ lighting });
      expect(pack.inputSummary.lighting).toBe(lighting);
      expect(pack.slots[1].promptEn).toContain("strict 2-point perspective");
    }

    for (const style of styles) {
      const pack = buildWhiskIngredientsPack({ style });
      expect(pack.inputSummary.style).toBe(style);
      expect(pack.slots[2].promptEn).toContain(style);
    }

    const defaultPack = buildWhiskIngredientsPack();
    expect(defaultPack.workflowStepsKo.length).toBeGreaterThanOrEqual(4);
    expect(defaultPack.markdownExport).toContain("executionMode: plan-only");
    expect(defaultPack.markdownExport).toContain("accountVerified: false");
    expect(defaultPack.markdownExport).toContain("billingGuardEnforced: false");
    expect(defaultPack.markdownExport).toContain("1. Subject · 피사체");
    expect(defaultPack.markdownExport).toContain("2. Scene · 배경");
    expect(defaultPack.markdownExport).toContain("3. Style · 화풍");
    expect(defaultPack.markdownExport).not.toMatch(BANNED_HYPE_RE);

    const parsed = JSON.parse(defaultPack.jsonExport) as {
      schema: string;
      policy: { executionMode: string; accountVerified: boolean; billingGuardEnforced: boolean };
      slots: { kind: string }[];
      combinedContinuityPromptEn: string;
    };
    expect(parsed.schema).toBe(WHISK_PACK_SCHEMA);
    expect(parsed.policy).toMatchObject({
      executionMode: "plan-only",
      accountVerified: false,
      billingGuardEnforced: false,
    });
    expect(parsed.slots.map((s) => s.kind)).toEqual(["subject", "scene", "style"]);
    expect(parsed.combinedContinuityPromptEn).toContain(WHISK_NEGATIVE_GUARDRAILS_EN);
  });

  it("빈 공백 입력을 안전한 기본값으로 정리하고 과도한 길이를 절단한다", () => {
    const longNotes = "가".repeat(320);
    const pack = buildWhiskIngredientsPack({
      characterName: "   ",
      characterNotes: longNotes,
      sceneDescription: "   \n  ",
    });

    expect(pack.inputSummary.characterName).toBe("주인공 서진");
    expect(pack.inputSummary.characterNotes.length).toBeLessThanOrEqual(240);
    expect(pack.inputSummary.characterNotes.endsWith("…")).toBe(true);
    expect(pack.inputSummary.sceneDescription).toContain("북카페 골목");
  });
});
