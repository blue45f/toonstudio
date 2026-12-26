import { afterEach, describe, expect, it, vi } from "vitest";

import { getFreeAiRuntimeBudgetSnapshot, resetFreeAiRuntimeBudget } from "@/shared/ai/free-ai-runtime-budget";
import { getUserAiSnapshot, lockUserAi, setUserAiConfiguration } from "@/shared/ai/user-ai-store";
import { EMPTY_AI_CONFIGURATION, type UserAiConfiguration } from "@/shared/ai/user-ai-types";

import { createStarterEasyComicProject } from "./easy-comic-director";
import {
  analyzeUploadedCutImageWithGemini,
  auditComicPanelReadability,
  buildGeminiFreeVisionRequest,
  computeCharacterFaceBoxes,
  computeCrop9x16Bounds,
  computeReadabilityAutoFixPatch,
  computeRectIntersection,
  computeSfxStampBounds,
  CROP_9X16_SAFE_WIDTH_PCT,
  detectKoreanDialogueTypoHints,
  GEMINI_VISION_FREE_MODEL,
  GEMINI_VISION_MAX_OUTPUT_TOKENS,
  GEMINI_VISION_QA_RESPONSE_SCHEMA,
  NO_GEMINI_KEY_NOTICE_KO,
  resolveGeminiFreeVisionAvailability,
  runGeminiFreeVisionReadabilityAudit,
} from "./easy-comic-readability-qa";

const TEST_GEMINI_FREE_KEY = "test-synthetic-gemini-free-key-fixture";
const TEST_GEMINI_PAID_KEY = "test-synthetic-gemini-paid-key-fixture";

function makeGeminiConfig(costPolicy: "provider-free-tier" | "user-funded-byok", apiKey: string): UserAiConfiguration {
  return {
    ...structuredClone(EMPTY_AI_CONFIGURATION),
    connections: [
      {
        id: "quick-gemini",
        label: "Google Gemini",
        baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai",
        apiKey,
        textModel: GEMINI_VISION_FREE_MODEL,
        imageModel: "",
        imageGenerationPath: "/images/generations",
        imageEditPath: "/images/edits",
        chatCompletionsPath: "/chat/completions",
        costPolicy,
        enabled: true,
        priority: 100,
      },
    ],
    assignments: { text: "quick-gemini", image: null, inference: null, "three-d": null },
  };
}

afterEach(() => {
  lockUserAi();
  resetFreeAiRuntimeBudget();
  vi.restoreAllMocks();
});

describe("easy-comic-readability-qa (₩0 로컬 기하 점검 + 자동 좌표 보정)", () => {
  it("실제 비율에 따라 가로·세로·정방·9:16·더 긴 세로 이미지의 중심을 유지한다", () => {
    expect(computeCrop9x16Bounds(1600, 900)).toEqual({x: 546.875, y: 0, width: 506.25, height: 900});
    expect(computeCrop9x16Bounds(420, 330)).toEqual({x: 117.1875, y: 0, width: 185.625, height: 330});
    expect(computeCrop9x16Bounds(380, 380)).toEqual({x: 83.125, y: 0, width: 213.75, height: 380});
    expect(computeCrop9x16Bounds(900, 1600)).toEqual({x: 0, y: 0, width: 900, height: 1600});
    expect(computeCrop9x16Bounds(900, 2000)).toEqual({x: 0, y: 200, width: 900, height: 1600});
  });
  it("기본 4컷 예시 중 3·4번 컷은 통과하고, 37자 이상·속삭임 컷은 모바일 축소 글자 주의를 정직하게 안내한다", () => {
    const project = createStarterEasyComicProject("four-cut-grid");
    const panel1 = auditComicPanelReadability(project.panels[0]!, project.formatId, 1);
    expect(panel1.hasFaceCollision).toBe(false);
    expect(panel1.hasSfxCollision).toBe(false);
    expect(panel1.totalFaceOverlapAreaPx).toBe(0);
    expect(panel1.issues.map((issue) => issue.code)).toEqual(["mobile-font-small"]);

    const panel3 = auditComicPanelReadability(project.panels[2]!, project.formatId, 3);
    expect(panel3.passed).toBe(true);
    expect(panel3.issueCount).toBe(0);
    expect(panel3.hasFaceCollision).toBe(false);
    expect(panel3.hasSfxCollision).toBe(false);
    expect(panel3.effectiveMobileFontPx).toBeGreaterThanOrEqual(11.5);
    expect(panel3.autoFixPatch.changed).toBe(false);
  });

  it("말풍선이 인물 얼굴 영역을 가리면 겹침 면적을 계산하고 자동 보정 패치로 충돌을 0px²로 해소한다", () => {
    const project = createStarterEasyComicProject("four-cut-grid");
    const collidedPanel = {
      ...project.panels[0]!,
      shotAngle: "closeup" as const,
      bubble: {
        ...project.panels[0]!.bubble,
        speakerSlot: "left" as const,
        offsetX: 0,
        offsetY: 140,
      },
    };

    const faceBoxes = computeCharacterFaceBoxes(collidedPanel, "four-cut-grid");
    expect(faceBoxes).toHaveLength(2);

    const audit = auditComicPanelReadability(collidedPanel, "four-cut-grid", 1);
    expect(audit.hasFaceCollision).toBe(true);
    expect(audit.totalFaceOverlapAreaPx).toBeGreaterThan(0);
    expect(audit.issues.some((issue) => issue.code === "face-overlap")).toBe(true);

    const patch = computeReadabilityAutoFixPatch(collidedPanel, "four-cut-grid");
    expect(patch.changed).toBe(true);
    expect(patch.resolvesCollision).toBe(true);
    expect(patch.afterOverlapAreaPx).toBe(0);

    const fixedPanel = {
      ...collidedPanel,
      bubble: { ...collidedPanel.bubble, offsetX: patch.offsetX, offsetY: patch.offsetY },
    };
    const reaudit = auditComicPanelReadability(fixedPanel, "four-cut-grid", 1);
    expect(reaudit.hasFaceCollision).toBe(false);
    expect(reaudit.totalFaceOverlapAreaPx).toBe(0);
  });

  it("효과음 스탬프 경계와 말풍선 충돌을 계산하고 자동 보정으로 해소한다", () => {
    const project = createStarterEasyComicProject("four-cut-grid");
    const panel = {
      ...project.panels[0]!,
      shotAngle: "closeup" as const,
      sfxText: "번쩍!\n콰앙!!\n우르르",
      bubble: {
        ...project.panels[0]!.bubble,
        speakerSlot: "left" as const,
        offsetX: -20,
        offsetY: 140,
      },
    };

    const sfxBox = computeSfxStampBounds(panel, "four-cut-grid");
    expect(sfxBox).not.toBeNull();
    expect(computeRectIntersection({ x: 50, y: 180, width: 120, height: 60 }, sfxBox!)).not.toBeNull();

    const audit = auditComicPanelReadability(panel, "four-cut-grid", 1);
    expect(audit.hasSfxCollision).toBe(true);
    expect(audit.sfxOverlapAreaPx).toBeGreaterThan(0);
    expect(audit.issues.some((issue) => issue.code === "sfx-overlap")).toBe(true);
    expect(audit.autoFixPatch.resolvesCollision).toBe(true);
    expect(audit.autoFixPatch.afterOverlapAreaPx).toBe(0);
  });

  it("모바일 세로 스크롤 기준 과도한 대사 길이·줄 수·실효 폰트 축소·잘림을 탐지한다", () => {
    const project = createStarterEasyComicProject("four-cut-grid");
    const densePanel = {
      ...project.panels[0]!,
      bubble: {
        ...project.panels[0]!.bubble,
        text: "첫째 줄 대사예요.\n둘째 줄 대사예요.\n셋째 줄 대사예요.\n넷째 줄 대사예요.\n다섯째 줄 대사예요.\n여섯째 줄은 잘립니다!",
      },
    };

    const audit = auditComicPanelReadability(densePanel, "four-cut-grid", 2);
    const codes = audit.issues.map((issue) => issue.code);
    expect(codes).toContain("dialogue-too-long");
    expect(codes).toContain("mobile-font-small");
    expect(codes).toContain("dialogue-truncated");
    expect(audit.wrappedTruncated).toBe(true);
    expect(audit.effectiveMobileFontPx).toBeLessThan(11.5);
  });
});

describe("로마자 번역문의 잘림 판정", () => {
  const TRANSLATIONS = [
    ["Ten minutes before the deadline, inspiration strikes at my usual café…! I've got a really good feeling today.", "A diez minutos del cierre, ¡la inspiración me llega en mi café de siempre…! Hoy tengo un buen presentimiento."],
    ["Whoa, hold on! All the notes I prepared are gone!", "¡Eh, espera! ¡Han desaparecido todas las notas que había preparado!"],
    ["Seriously?! There are only ten minutes left until the deadline, what do we do?!", "¿¡En serio?! ¡Solo quedan diez minutos para la entrega! ¿Qué hacemos?!"],
    ["It's perfect! With this one scene, readers will be hooked in an instant!", "¡Perfecto! ¡Con esta sola escena, los lectores quedarán enganchados al instante!"],
  ] as const;

  it.each(["four-cut-grid", "vertical-scroll"] as const)("%s 예시 대사의 영어·스페인어 번역문은 잘리지 않는다", (formatId) => {
    const { panels } = createStarterEasyComicProject(formatId);
    for (const [index, texts] of TRANSLATIONS.entries()) {
      const panel = panels[index]!;
      for (const text of texts) {
        const audit = auditComicPanelReadability({ ...panel, bubble: { ...panel.bubble, text } }, formatId);
        expect({ text, truncated: audit.wrappedTruncated }).toEqual({ text, truncated: false });
      }
    }
  });

  it("다섯 줄에 다 들어가지 않는 번역문은 여전히 잘린다고 알린다", () => {
    const panel = createStarterEasyComicProject("vertical-scroll").panels[0]!;
    const text = Array.from({ length: 60 }, () => "word").join(" ");
    expect(auditComicPanelReadability({ ...panel, bubble: { ...panel.bubble, text } }, "vertical-scroll").wrappedTruncated).toBe(true);
  });
});

describe("Gemini Free Tier 비전 점검 어댑터", () => {
  it("무료 Gemini 키가 미등록이면 호출을 막고 /studio/ai-lab 연결 안내를 반환한다", async () => {
    const fetchSpy = vi.fn();
    const project = createStarterEasyComicProject("four-cut-grid");

    const availability = resolveGeminiFreeVisionAvailability(getUserAiSnapshot().configuration);
    expect(availability.available).toBe(false);
    expect(availability.reason).toBe("no-key");
    expect(availability.paidOverageBlocked).toBe(true);
    expect(availability.noticeKo).toBe(NO_GEMINI_KEY_NOTICE_KO);

    const result = await runGeminiFreeVisionReadabilityAudit({
      panel: project.panels[0]!,
      characters: project.characters,
      formatId: project.formatId,
      fetchImpl: fetchSpy as unknown as typeof fetch,
    });
    expect(result.ok).toBe(false);
    expect(result.status).toBe("no-key");
    expect(result.noticeKo).toBe(NO_GEMINI_KEY_NOTICE_KO);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("유료 BYOK Gemini 키는 무료 티어 전용 가드에서 차단한다", () => {
    const paidConfig = makeGeminiConfig("user-funded-byok", TEST_GEMINI_PAID_KEY);
    const availability = resolveGeminiFreeVisionAvailability(paidConfig);
    expect(availability.available).toBe(false);
    expect(availability.reason).toBe("paid-blocked");
    expect(availability.paidOverageBlocked).toBe(true);
  });

  it("연결 기본 모델이 달라도 비전용 Flash 예산으로만 조회·예약·응답을 기록한다", async () => {
    const base = makeGeminiConfig("provider-free-tier", TEST_GEMINI_FREE_KEY);
    const configured = { ...base.connections[0]!, textModel: "gemini-2.5-pro" };
    const config = { ...base, connections: [configured] };
    const actual = { ...configured, textModel: GEMINI_VISION_FREE_MODEL };
    const project = createStarterEasyComicProject("four-cut-grid");
    const fetchMock = vi.fn(async () => {
      expect(getFreeAiRuntimeBudgetSnapshot(actual).requests).toBe(1);
      return new Response("quota", { status: 429 });
    });
    const result = await runGeminiFreeVisionReadabilityAudit({ panel: project.panels[0]!, characters: project.characters, formatId: project.formatId, panelImageBase64:"AQID", configuration: config, fetchImpl: fetchMock as unknown as typeof fetch });
    expect(result.status).toBe("quota-blocked");
    expect(resolveGeminiFreeVisionAvailability(config).reason).toBe("budget-blocked");
    expect(getFreeAiRuntimeBudgetSnapshot(configured).requests).toBe(0);
    expect(getFreeAiRuntimeBudgetSnapshot(configured).blockedReason).toBeNull();
  });

  it("본인 무료 Gemini 키 등록 시 gemini-2.5-flash · maxOutputTokens <= 320으로 비전 점검을 실행하고 429 시 유료 전환 없이 차단한다", async () => {
    setUserAiConfiguration(makeGeminiConfig("provider-free-tier", TEST_GEMINI_FREE_KEY));
    const project = createStarterEasyComicProject("four-cut-grid");
    const localAudit = auditComicPanelReadability(project.panels[0]!, project.formatId, 1);

    const clampedSpec = buildGeminiFreeVisionRequest({
      panel: project.panels[0]!,
      audit: localAudit,
      panelImageBase64: "AQID",
      maxOutputTokens: 2048,
    });
    expect(clampedSpec.model).toBe(GEMINI_VISION_FREE_MODEL);
    expect(clampedSpec.maxOutputTokens).toBe(GEMINI_VISION_MAX_OUTPUT_TOKENS);
    expect(clampedSpec.body.generationConfig.maxOutputTokens).toBeLessThanOrEqual(320);
    expect(clampedSpec.body.contents[0].parts).toHaveLength(2);

    const fetchOk = vi.fn(async () =>
      new Response(
        JSON.stringify({
          candidates: [{ content: { parts: [{ text: JSON.stringify({ summaryKo: "시선 흐름 양호", suggestionsKo: ["말풍선 여백 유지"] }) }] } }],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );
    const okResult = await runGeminiFreeVisionReadabilityAudit({
      panel: project.panels[0]!,
      characters: project.characters,
      formatId: project.formatId,
      panelImageBase64: "AQID",
      maxOutputTokens: 999,
      fetchImpl: fetchOk as unknown as typeof fetch,
    });
    expect(okResult.ok).toBe(true);
    expect(okResult.model).toBe("gemini-2.5-flash");
    expect(okResult.maxOutputTokens).toBeLessThanOrEqual(320);
    expect(okResult.paidOverageBlocked).toBe(true);
    expect(okResult.summaryKo).toBe("시선 흐름 양호");
    expect(okResult.suggestionsKo).toEqual(["말풍선 여백 유지"]);
    expect(fetchOk).toHaveBeenCalledTimes(1);

    // HTTP 429 응답 시 재시도·유료 전환 없이 즉시 중단
    const fetch429 = vi.fn(async () => new Response("rate limited", { status: 429 }));
    const blockedResult = await runGeminiFreeVisionReadabilityAudit({
      panel: project.panels[0]!,
      characters: project.characters,
      formatId: project.formatId,
      panelImageBase64: null,
      fetchImpl: fetch429 as unknown as typeof fetch,
    });
    expect(blockedResult.ok).toBe(false);
    expect(blockedResult.status).toBe("quota-blocked");
    expect(blockedResult.paidOverageBlocked).toBe(true);
    expect(fetch429).toHaveBeenCalledTimes(1);

    const afterBlock = resolveGeminiFreeVisionAvailability();
    expect(afterBlock.available).toBe(false);
    expect(afterBlock.reason).toBe("budget-blocked");
  });

  it("₩0 로컬 결정론 점검이 시선 흐름 교차·한국어 오탈자·9:16 중앙 안전선(31.640625%) 리뷰 핀을 생성한다", () => {
    expect(CROP_9X16_SAFE_WIDTH_PCT).toBe(31.640625);

    // 정상 한국어 웹툰 문장부호(?! · …!)는 오탐하지 않고, 실제 오탈자만 탐지한다
    expect(detectKoreanDialogueTypoHints("진짜?! 마감까지 십 분 남았는데…!")).toEqual([]);
    const typos = detectKoreanDialogueTypoHints('오늘  "카페에서 만나자 , 진짜..');
    expect(typos.map((hint) => hint.kind)).toEqual(["double-space", "unclosed-quote", "punctuation"]);

    const project = createStarterEasyComicProject("four-cut-grid");
    const panelWithIssues = {
      ...project.panels[0]!,
      bubble: {
        ...project.panels[0]!.bubble,
        speakerSlot: "left" as const,
        offsetX: 110,
        offsetY: 0,
        text: '잠깐  "이쪽이야!',
      },
      filterValues: { blurPx: 0, brightnessPct: 55, contrastPct: 60, saturatePct: 100, hueDeg: 0 },
    };

    const stdAudit = auditComicPanelReadability(panelWithIssues, "four-cut-grid", 1);
    const stdCategories = stdAudit.pins.map((pin) => pin.category);
    expect(stdCategories).toContain("eye-flow");
    expect(stdCategories).toContain("typo");
    expect(stdCategories).toContain("contrast");
    expect(stdCategories).not.toContain("crop-9x16");

    const cropAudit = auditComicPanelReadability(panelWithIssues, "four-cut-grid", 1, { checkCrop9x16: true });
    expect(cropAudit.crop9x16Safe).toBe(false);
    expect(cropAudit.pins.some((pin) => pin.category === "crop-9x16")).toBe(true);
    expect(cropAudit.issues.some((issue) => issue.code === "crop-9x16-overflow")).toBe(true);
    for (const pin of cropAudit.pins) {
      expect(pin.xPct).toBeGreaterThanOrEqual(4);
      expect(pin.xPct).toBeLessThanOrEqual(96);
      expect(pin.yPct).toBeGreaterThanOrEqual(4);
      expect(pin.yPct).toBeLessThanOrEqual(96);
    }
  });

  it("업그레이드된 Gemini 비전 요청은 responseSchema를 포함하고 업로드한 외부 컷 이미지의 구조화 핀을 반환한다", async () => {
    setUserAiConfiguration(makeGeminiConfig("provider-free-tier", TEST_GEMINI_FREE_KEY));
    const project = createStarterEasyComicProject("four-cut-grid");
    const localAudit = auditComicPanelReadability(project.panels[2]!, project.formatId, 3);
    const spec = buildGeminiFreeVisionRequest({
      panel: project.panels[2]!,
      audit: localAudit,
      panelImageBase64: "AQID",
      checkCrop9x16: true,
    });
    expect(spec.body.generationConfig.responseSchema).toEqual(GEMINI_VISION_QA_RESPONSE_SCHEMA);
    expect(spec.body.contents[0].parts[0]).toEqual(expect.objectContaining({text: expect.stringContaining("44.20%")}));

    const fetchSpy = vi.fn(async () =>
      new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: JSON.stringify({
                      summaryKo: "중앙 9:16 크롭 시 좌측 말풍선이 살짝 잘려요.",
                      eyeFlowScore: 84,
                      crop9x16Safe: false,
                      pins: [
                        {
                          id: "p1",
                          xPct: 22,
                          yPct: 18,
                          category: "crop-9x16",
                          severity: "warn",
                          titleKo: "좌측 말풍선 크롭 이탈",
                          fixKo: "말풍선을 중앙으로 15% 당겨 주세요.",
                        },
                      ],
                    }),
                  },
                ],
              },
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );

    const cutFile = new File([new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])], "external-cut.png", { type: "image/png" });
    const uploadResult = await analyzeUploadedCutImageWithGemini({
      file: cutFile,
      checkCrop9x16: true,
      fetchImpl: fetchSpy as unknown as typeof fetch,
    });
    expect(uploadResult.ok).toBe(true);
    expect(uploadResult.eyeFlowScore).toBe(84);
    expect(uploadResult.crop9x16Safe).toBe(false);
    expect(uploadResult.pins).toHaveLength(1);
    expect(uploadResult.pins[0]?.category).toBe("crop-9x16");
    expect(uploadResult.pins[0]?.fixKo).toContain("중앙으로 15%");

    // 유료 BYOK 키는 allowUserFundedByok 명시 없이는 업로드 비전 점검에서도 차단된다
    const paidFetch = vi.fn();
    const paidBlocked = await analyzeUploadedCutImageWithGemini({
      file: cutFile,
      configuration: makeGeminiConfig("user-funded-byok", TEST_GEMINI_PAID_KEY),
      fetchImpl: paidFetch as unknown as typeof fetch,
    });
    expect(paidBlocked.ok).toBe(false);
    expect(paidBlocked.status).toBe("paid-blocked");
    expect(paidFetch).not.toHaveBeenCalled();
  });
});
