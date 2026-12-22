// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { lockUserAi, setUserAiConfiguration } from "@/shared/ai/user-ai-store";
import { EMPTY_AI_CONFIGURATION, EMPTY_AI_CONNECTION } from "@/shared/ai/user-ai-types";
import { useI18n } from "@/shared/lib/i18n";

import { buildDeterministicColorScriptReport } from "./assist/assist-webtoon-production-schemas";
import { StudioWebtoonProductionAssistPanel } from "./StudioWebtoonProductionAssistPanel";

const previousLanguage = useI18n.getState().lang;

/** 예전 기본 템플릿이 모델 호출 없이 내세우던 점수·보장 문구(제복/문장 준수도 97%·날씨 연속성 점수 96%·'원천 차단해요'). */
const OLD_TEMPLATE_CLAIMS = /준수도|연속성 점수|원천 차단|고정해요/u;

const PANEL_PROPS = {
  scriptInput: '서진: "비가 그치기 전에 끝내자."',
  storyGenre: "로맨스판타지",
  coreConflict: "황실 기사단과 마탑의 대립",
  relationshipDynamic: "fated-rivals",
  posePresetId: "pose-dynamic-slash",
  targetLocale: "ko",
  artistLabel: "네오 잉크",
  triggerWord: "neo_ink_style",
} as const;

function liveMessage(model: string) {
  return {
    model,
    usage: { input_tokens: 300, output_tokens: 240, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 },
  };
}

const { assistParseMock } = vi.hoisted(() => ({
  assistParseMock: vi.fn(),
}));

vi.mock("@/shared/ai/assist/assist-transport", () => ({
  assistParse: assistParseMock,
}));

function connectAssist(model = "claude-haiku-5-5"): void {
  setUserAiConfiguration({
    ...structuredClone(EMPTY_AI_CONFIGURATION),
    connections: [
      {
        ...structuredClone(EMPTY_AI_CONNECTION),
        id: "claude-test",
        label: "Claude Test",
        baseUrl: "https://api.anthropic.com",
        apiKey: "test-claude-key-0000",
        textModel: model,
        imageModel: "",
        costPolicy: "user-funded-byok",
        apiKeys: [
          {
            id: "key-1",
            label: "기본 키",
            apiKey: "test-claude-key-0000",
            enabled: true,
            priority: 100,
          },
        ],
        models: [
          {
            id: "text-1",
            label: model,
            model,
            capability: "text",
            enabled: true,
            priority: 100,
          },
        ],
      },
    ],
  });
}

/** 이 패널이 직접 그리는 제목, 점검 고르기, 상태 줄, 단추의 글. 아래에 이어 붙는 다른 패널은 뺀다. */
const ownControlsText = () => [
  screen.getByTestId("production-assist-header"),
  screen.getByRole("tablist", { name: /^(연출 점검 고르기|Choose a direction check)$/u }),
  screen.getByTestId("production-assist-engine-status"),
  screen.getByTestId("run-claude-production-assist-btn"),
  screen.getByTestId("apply-production-assist-script-btn"),
].map((element) => element.textContent).join(" ");

describe("StudioWebtoonProductionAssistPanel (연출 점검)", () => {
  beforeEach(() => {
    lockUserAi(false);
    assistParseMock.mockReset();
  });

  afterEach(() => {
    cleanup();
  });

  it("재 본 적 없는 달성도 점수와 경쟁 서비스 비교표를 보이지 않는다", () => {
    render(<StudioWebtoonProductionAssistPanel {...PANEL_PROPS} onApplyScript={vi.fn()} />);

    const text = screen.getByTestId("studio-webtoon-production-assist-panel").textContent;
    expect(text).not.toMatch(/달성도|벤치마크|경쟁사|젠버스|페뷸레이터|다쉬툰|라마젠|클립스튜디오/u);
    // 개발용 함수 이름도 작가에게 보이지 않는다.
    expect(text).not.toMatch(/\b(?:build|run|analyze|audit|choreograph|decompose)[A-Z]\w+/u);
    expect(ownControlsText()).not.toMatch(/\d+(?:점|%)|Lock|Physics|워크벤치/u);
  });

  it("영어 화면에서는 제목, 점검 고르기, 상태 줄, 단추를 영어로 보여 준다", () => {
    useI18n.setState({ lang: "en" });
    try {
      render(<StudioWebtoonProductionAssistPanel {...PANEL_PROPS} onApplyScript={vi.fn()} />);
      expect(ownControlsText()).not.toMatch(/[가-힣]/u);
      const checks = within(screen.getByRole("tablist", { name: "Choose a direction check" }));
      expect(checks.getByRole("tab", { name: /Color and light/u })).toBeTruthy();
    } finally {
      useI18n.setState({ lang: previousLanguage });
    }
  });

  it("여섯 가지 연출 점검을 오가고 지문을 대본에 반영한다", async () => {
    connectAssist("claude-haiku-5-5");
    const onApplyScript = vi.fn();

    render(
      <StudioWebtoonProductionAssistPanel
        scriptInput='시우: "다들 물러서! 이 결계는 내가 부순다!"'
        storyGenre="액션판타지"
        coreConflict="봉인된 시계탑의 각성"
        relationshipDynamic="fated-rivals"
        posePresetId="pose-dynamic-slash"
        targetLocale="ko"
        artistLabel="네오 잉크"
        triggerWord="neo_ink_style"
        onApplyScript={onApplyScript}
      />,
    );

    // 기본 탭: 모바일 스크롤 시선·데드존 닥터
    expect(screen.getByTestId("panel-scroll-eyepath")).toBeTruthy();

    // 탭 2: 컬러 스크립트 · 4레이어 조명
    fireEvent.click(screen.getByTestId("production-assist-tab-color-script"));
    expect(screen.getByTestId("panel-color-script")).toBeTruthy();

    // 탭 3: 설정 연속성 · 복선 회수 감수
    fireEvent.click(screen.getByTestId("production-assist-tab-continuity-foreshadow"));
    expect(screen.getByTestId("panel-continuity-foreshadow")).toBeTruthy();

    // 탭 5: 다중 인물·군중 제복/문장 락
    fireEvent.click(screen.getByTestId("production-assist-tab-multi-character-wardrobe-lock"));
    expect(screen.getByTestId("panel-multi-character-wardrobe-lock")).toBeTruthy();

    // 탭 6: 날씨·젖은 모발/의상·그림자 연속성
    fireEvent.click(screen.getByTestId("production-assist-tab-weather-time-progression-lock"));
    expect(screen.getByTestId("panel-weather-time-progression-lock")).toBeTruthy();

    // 탭 4: 다각도 연기 · SFX 오케스트레이터
    fireEvent.click(screen.getByTestId("production-assist-tab-acting-sfx"));
    expect(screen.getByTestId("panel-acting-sfx")).toBeTruthy();

    // 대본 반영 버튼 클릭
    fireEvent.click(screen.getByTestId("apply-production-assist-script-btn"));
    expect(onApplyScript).toHaveBeenCalledTimes(1);
    expect(onApplyScript.mock.calls[0]?.[0]).toContain("[연기:");

    // AI로 점검하기
    assistParseMock.mockResolvedValueOnce({
      message: {
        model: "claude-haiku-5-5",
        usage: {
          input_tokens: 280,
          output_tokens: 210,
          cache_read_input_tokens: 0,
          cache_creation_input_tokens: 0,
        },
      },
      parsed: {
        genvasConsistencySummaryKo: "실시간 Claude 다각도 연기 및 SFX 연출 완료",
        cutChoreographies: [
          {
            cutNumber: 1,
            characterName: "시우",
            cameraAngle: "low-angle-dominant",
            emotionCategory: "anger",
            expressionPresetId: "xf_anger_fierce_01",
            posePresetId: "pose-dynamic-slash",
            microExpressionNoteKo: "강렬한 안광과 역광 실루엣",
            consistencyAnchorToken: "neo_ink_style_char_lock",
            bubbleFrameKind: "shout",
            splitLinesRecommended: ["다들 물러서!"],
            sfxTextKo: "콰아앙",
            sfxRomanized: "KWA-ANG",
            sfxRotationDeg: -14,
            sfxScaleMultiplier: 1.7,
            typographyStyleNoteKo: "거친 붓터치 외곽선",
            readyActingScriptLine: '[연기: xf_anger_fierce_01] 시우: "다들 물러서!"',
          },
        ],
      },
    });

    fireEvent.click(screen.getByTestId("run-claude-production-assist-btn"));
    await waitFor(() => {
      expect(screen.getByTestId("production-assist-engine-status").textContent).toContain(
        "AI 결과 (claude-haiku-5-5)",
      );
    });
  });

  it("AI를 실행하기 전 기본 템플릿은 모델 이름 없이 밝히고, 연속성 점수·완료 표시 대신 확인할 거리를 보여 준다", () => {
    render(
      <StudioWebtoonProductionAssistPanel
        scriptInput='서진: "문이 열려 있어."'
        storyGenre="미스터리"
        coreConflict="붉은 시계탑의 비밀"
        relationshipDynamic="fated-rivals"
        posePresetId="pose-dynamic-slash"
        targetLocale="ko"
        artistLabel="네오 잉크"
        triggerWord="neo_ink_style"
        onApplyScript={vi.fn()}
      />,
    );

    expect(screen.getByTestId("production-assist-engine-status").textContent).toBe("지금 보는 것: 기본 템플릿 (AI 결과 아님)");

    fireEvent.click(screen.getByTestId("production-assist-tab-continuity-foreshadow"));
    const continuity = screen.getByTestId("panel-continuity-foreshadow").textContent ?? "";
    expect(continuity).toContain("설정 연속성 점검 목록 (기본 템플릿 · 점수 없음)");
    expect(continuity).not.toContain("건강도");
    expect(continuity).not.toContain("일관되게 유지돼요");
    expect(continuity).toContain("컷마다 이어지는지 확인해 보세요.");

    fireEvent.click(screen.getByTestId("production-assist-tab-acting-sfx"));
    const acting = screen.getByTestId("panel-acting-sfx").textContent ?? "";
    expect(acting).not.toContain("동시 연출 완료");
    expect(acting).toContain("SFX와 말풍선이 인물 표정을 가리지 않는지 컷마다 확인해 보세요.");
  });

  it("스크롤 연출 지문은 분석한 대본의 그 컷 줄 끝에 붙고, 대본이 바뀌면 낡은 컷 번호로 다른 줄에 붙이지 않는다", async () => {
    connectAssist("claude-haiku-5-5");
    const onApplyScript = vi.fn();
    const script = "유적 입구\n카엘: \"뒤를 봐.\"\n횃불이 꺼진다";
    const props = {
      storyGenre: "판타지",
      coreConflict: "봉인된 유적",
      relationshipDynamic: "fated-rivals",
      posePresetId: "pose-dynamic-slash",
      targetLocale: "ko",
      artistLabel: "네오 잉크",
      triggerWord: "neo_ink_style",
      onApplyScript,
    } as const;
    const { rerender } = render(<StudioWebtoonProductionAssistPanel scriptInput={script} {...props} />);

    assistParseMock.mockResolvedValueOnce({
      message: {
        model: "claude-haiku-5-5",
        usage: { input_tokens: 300, output_tokens: 200, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 },
      },
      parsed: {
        overallReadabilityScore: 82,
        sCurveContinuitySummaryKo: "2컷의 돌아보는 대사가 시선을 붙잡습니다.",
        cliffhangerScrollHookKo: "마지막 컷 앞 여백을 늘리세요.",
        cutDiagnostics: [
          {
            cutNumber: 2,
            eyePathPattern: "s-curve-optimal",
            cognitiveLoadScore: 40,
            deadZoneViolation: "none",
            recommendedGutterAfterPx: 220,
            bubbleRelocationHint: "말풍선은 오른쪽 위",
            directorCoachingKo: "돌아보는 동작을 바스트로 잡으세요.",
            readyStageDirectionLine: "바스트 샷 로우 앵글, 말풍선 오른쪽 위",
          },
        ],
      },
    });
    fireEvent.click(screen.getByTestId("run-claude-production-assist-btn"));
    await waitFor(() => {
      expect(screen.getByTestId("production-assist-engine-status").textContent).toContain("AI 결과 (");
    });

    // 대본이 같아도 분석 대상의 로케일이나 핵심 갈등이 바뀌면 이전 결과를 적용하지 않는다.
    for (const changedProps of [{ targetLocale: "en" }, { coreConflict: "새로운 갈등" }] as const) {
      rerender(<StudioWebtoonProductionAssistPanel scriptInput={script} {...props} {...changedProps} />);
      expect(screen.getByTestId("production-assist-engine-status").textContent).not.toContain("AI 결과 (");
      fireEvent.click(screen.getByTestId("apply-production-assist-script-btn"));
      expect(onApplyScript.mock.lastCall?.[0]).not.toContain("바스트 샷 로우 앵글");
    }
    rerender(<StudioWebtoonProductionAssistPanel scriptInput={script} {...props} />);
    expect(screen.getByTestId("production-assist-engine-status").textContent).toContain("AI 결과 (");

    // 분석한 대본 그대로면 2번 컷 줄 끝에 [ ]로 붙는다(대본 끝의 새 컷이 아니다).
    fireEvent.click(screen.getByTestId("apply-production-assist-script-btn"));
    expect(onApplyScript).toHaveBeenLastCalledWith(
      "유적 입구\n카엘: \"뒤를 봐.\" [바스트 샷 로우 앵글, 말풍선 오른쪽 위]\n횃불이 꺼진다",
    );

    // 반영한 대본으로 다시 그려도 컷 번호가 그대로라 실시간 결과를 계속 쓰고, 다시 눌러도 같은 지문을 두 번 붙이지 않는다.
    const applied = onApplyScript.mock.lastCall?.[0] as string;
    rerender(<StudioWebtoonProductionAssistPanel scriptInput={applied} {...props} />);
    expect(screen.getByTestId("production-assist-engine-status").textContent).toContain("AI 결과 (");
    fireEvent.click(screen.getByTestId("apply-production-assist-script-btn"));
    expect(onApplyScript).toHaveBeenLastCalledWith(applied);

    // 앞에 줄을 넣어 2번 컷이 '유적 입구'가 되면 그 결과는 낡았으므로 쓰지 않는다.
    rerender(<StudioWebtoonProductionAssistPanel scriptInput={`프롤로그: 비 내리는 밤\n${script}`} {...props} />);
    expect(screen.getByTestId("production-assist-engine-status").textContent).not.toContain("AI 결과 (");
    fireEvent.click(screen.getByTestId("apply-production-assist-script-btn"));
    expect(onApplyScript.mock.lastCall?.[0]).not.toContain("바스트 샷 로우 앵글");
  });
});

describe("StudioWebtoonProductionAssistPanel — 받은 지문을 대본에 넣을 때", () => {
  it("지문은 컷이 아니라 메모로 들어가고, 넣은 뒤에도 받은 AI 결과가 그대로 남는다", async () => {
    connectAssist("claude-haiku-5-5");
    const template = buildDeterministicColorScriptReport({ scriptText: PANEL_PROPS.scriptInput });
    assistParseMock.mockResolvedValueOnce({
      message: liveMessage("claude-haiku-5-5"),
      parsed: {
        ...template,
        cutDirectives: [{ ...template.cutDirectives[0]!, readyColorStageLine: "[빛] 왼쪽 창문에서 노란 빛이 들어와요." }],
      },
    });
    let script: string = PANEL_PROPS.scriptInput;
    const panel = () => <StudioWebtoonProductionAssistPanel {...PANEL_PROPS} scriptInput={script} onApplyScript={(next) => { script = next; }} />;
    const { rerender } = render(panel());
    fireEvent.click(screen.getByTestId("production-assist-tab-color-script"));
    fireEvent.click(screen.getByTestId("run-claude-production-assist-btn"));
    await waitFor(() => expect(screen.getByTestId("production-assist-engine-status").textContent).toContain("AI 결과 ("));
    fireEvent.click(screen.getByTestId("apply-production-assist-script-btn"));
    expect(script).toBe(`${PANEL_PROPS.scriptInput}\n※ [빛] 왼쪽 창문에서 노란 빛이 들어와요.`);
    rerender(panel());
    expect(screen.getByTestId("production-assist-engine-status").textContent).toContain("AI 결과 (");
  });
});

describe("StudioWebtoonProductionAssistPanel — 제복/문장·날씨 탭의 기본 템플릿과 AI 감수 결과", () => {
  beforeEach(() => {
    lockUserAi(false);
    assistParseMock.mockReset();
  });

  afterEach(() => {
    cleanup();
    useI18n.setState({ lang: previousLanguage });
  });

  it("기본 템플릿은 고정 점수·방패 확인 배지·'원천 차단' 없이 점검 목록과 확인할 거리를 보여 준다", () => {
    useI18n.setState({ lang: "ko" });
    render(<StudioWebtoonProductionAssistPanel {...PANEL_PROPS} onApplyScript={vi.fn()} />);

    fireEvent.click(screen.getByTestId("production-assist-tab-multi-character-wardrobe-lock"));
    const wardrobe = screen.getByTestId("panel-multi-character-wardrobe-lock");
    expect(screen.getByTestId("production-assist-wardrobe-heading").textContent).toBe(
      "다중 인물·군중 제복/문장 점검 목록 (기본 템플릿 · 점수 없음)",
    );
    expect(wardrobe.textContent).toContain(
      "아래 복식 규칙은 예시 템플릿이에요. 주연·조연·배경 엑스트라의 소속, 계급장(견장 줄 수), 가문 휘장 위치가 컷마다 섞이지 않는지 내 설정에 맞춰 확인해 보세요.",
    );
    expect(wardrobe.textContent).not.toMatch(OLD_TEMPLATE_CLAIMS);
    expect(wardrobe.querySelector(".lucide-shield-check")).toBeNull();

    fireEvent.click(screen.getByTestId("production-assist-tab-weather-time-progression-lock"));
    const weather = screen.getByTestId("panel-weather-time-progression-lock");
    expect(screen.getByTestId("production-assist-weather-heading").textContent).toBe(
      "날씨·젖은 모발/의상·그림자 길이 점검 목록 (기본 템플릿 · 점수 없음)",
    );
    expect(weather.textContent).toContain(
      "아래 컷별 수치는 예시 템플릿이에요. 비를 맞은 뒤 다음 컷에서 머리카락과 옷이 갑자기 마르지 않는지, 빗줄기 각도와 시간에 따른 그림자 길이가 거꾸로 가지 않는지 컷마다 확인해 보세요.",
    );
    expect(weather.textContent).not.toMatch(OLD_TEMPLATE_CLAIMS);
  });

  it("영어 화면에서는 점검 목록 제목과 템플릿 안내를 영어로 보여 준다", () => {
    useI18n.setState({ lang: "en" });
    render(<StudioWebtoonProductionAssistPanel {...PANEL_PROPS} onApplyScript={vi.fn()} />);

    fireEvent.click(screen.getByTestId("production-assist-tab-multi-character-wardrobe-lock"));
    expect(screen.getByTestId("production-assist-wardrobe-heading").textContent).toBe(
      "Cast and crowd uniform and crest checklist (basic template · no score)",
    );
    expect(screen.getByText(/^The uniform rules below are a sample template\. /u)).toBeTruthy();

    fireEvent.click(screen.getByTestId("production-assist-tab-weather-time-progression-lock"));
    expect(screen.getByTestId("production-assist-weather-heading").textContent).toBe(
      "Weather, wet hair and clothes, and shadow length checklist (basic template · no score)",
    );
    expect(screen.getByText(/^The per-cut values below are a sample template\. /u)).toBeTruthy();
  });

  it("점수는 AI 감수 결과일 때만 'AI 감수 결과'로 밝혀 보이고, 요약은 AI가 쓴 문장을 보인다", async () => {
    useI18n.setState({ lang: "ko" });
    connectAssist("claude-haiku-5-5");
    render(<StudioWebtoonProductionAssistPanel {...PANEL_PROPS} onApplyScript={vi.fn()} />);

    fireEvent.click(screen.getByTestId("production-assist-tab-multi-character-wardrobe-lock"));
    assistParseMock.mockResolvedValueOnce({
      message: liveMessage("claude-haiku-5-5"),
      parsed: {
        wardrobeComplianceScore: 88,
        factionUniformSummaryKo: "기사단 견장은 오른쪽 어깨에 두고, 마탑 로브에는 금속 견장을 섞지 마세요.",
        castUniformSpecs: [
          {
            characterOrGroupRole: "서진",
            factionAndRankKo: "황실 기사단장",
            primaryFabricHex: "#18181b",
            trimAndCrestHex: "#f59e0b",
            insigniaPlacementRuleKo: "우측 어깨 3선 견장",
            forbiddenMixupWarningKo: "은색 단선 견장과 섞지 않기",
            readyWardrobeStageLine: "[복식: 서진] 흑색 제복 + 우측 3선 견장",
          },
        ],
      },
    });
    fireEvent.click(screen.getByTestId("run-claude-production-assist-btn"));
    await waitFor(() => {
      expect(screen.getByTestId("production-assist-wardrobe-heading").textContent).toBe(
        "AI 감수 결과 · 제복/문장 규율 준수도 88%",
      );
    });
    expect(screen.getByTestId("panel-multi-character-wardrobe-lock").textContent).toContain(
      "기사단 견장은 오른쪽 어깨에 두고, 마탑 로브에는 금속 견장을 섞지 마세요.",
    );

    fireEvent.click(screen.getByTestId("production-assist-tab-weather-time-progression-lock"));
    assistParseMock.mockResolvedValueOnce({
      message: liveMessage("claude-haiku-5-5"),
      parsed: {
        weatherContinuityScore: 74,
        atmosphericArcSummaryKo: "2컷부터 젖은 앞머리와 바닥 물웅덩이 반사를 이어 가세요.",
        cutWeatherLocks: [
          {
            cutNumber: 1,
            elapsedMinutesFromStart: 4,
            weatherState: "steady-rain",
            hairAndClothWetnessPct: 60,
            sunOrMoonElevationDeg: 18,
            groundShadowLengthRatio: 2.1,
            particleWindAngleDeg: -20,
            readyWeatherStageLine: "[날씨 #1] 비 · 젖음 60%",
          },
        ],
      },
    });
    fireEvent.click(screen.getByTestId("run-claude-production-assist-btn"));
    await waitFor(() => {
      expect(screen.getByTestId("production-assist-weather-heading").textContent).toBe(
        "AI 감수 결과 · 날씨·젖음·그림자 길이 연속성 74%",
      );
    });
    expect(screen.getByTestId("panel-weather-time-progression-lock").textContent).toContain(
      "2컷부터 젖은 앞머리와 바닥 물웅덩이 반사를 이어 가세요.",
    );
  });
});

describe("StudioWebtoonProductionAssistPanel — AI 점검 실패 알림", () => {
  const FAILED_NOTICE_KO =
    "AI 결과를 받지 못해 기본 템플릿을 보여 드려요. AI 연결을 확인하고 'AI로 점검하기'를 다시 눌러 보세요.";

  beforeEach(() => {
    lockUserAi(false);
    assistParseMock.mockReset();
  });

  afterEach(() => {
    cleanup();
    useI18n.setState({ lang: previousLanguage });
  });

  it("호출이 실패해 기본 템플릿이 돌아오면 늘 있는 상태 영역에 알림을 채우고, 탭마다 그 입력에서만 보이며 AI 결과를 받으면 거둔다", async () => {
    useI18n.setState({ lang: "ko" });
    connectAssist("claude-haiku-5-5");
    const { rerender } = render(<StudioWebtoonProductionAssistPanel {...PANEL_PROPS} onApplyScript={vi.fn()} />);
    // 스크린 리더가 바뀐 내용을 읽도록 상태 영역은 실행 전부터 빈 채로 있다(알림을 띄울 때 새로 끼워 넣지 않는다).
    const statusRegion = screen.getByTestId("production-assist-live-status");
    expect(statusRegion.getAttribute("role")).toBe("status");
    expect(statusRegion.textContent).toBe("");
    expect(screen.queryByTestId("production-assist-live-failed-notice")).toBeNull();

    fireEvent.click(screen.getByTestId("production-assist-tab-weather-time-progression-lock"));
    assistParseMock.mockRejectedValueOnce(new Error("upstream unavailable"));
    fireEvent.click(screen.getByTestId("run-claude-production-assist-btn"));

    const notice = await screen.findByTestId("production-assist-live-failed-notice");
    expect(notice.closest('[role="status"]')).toBe(statusRegion);
    expect(statusRegion.textContent).toBe(FAILED_NOTICE_KO);
    expect(screen.getAllByTestId("production-assist-live-failed-notice")).toHaveLength(1);
    expect(screen.getByTestId("production-assist-engine-status").textContent).toBe("지금 보는 것: 기본 템플릿 (AI 결과 아님)");
    expect(screen.getByTestId("production-assist-weather-heading").textContent).toBe(
      "날씨·젖은 모발/의상·그림자 길이 점검 목록 (기본 템플릿 · 점수 없음)",
    );

    // 다른 탭에서는 보이지 않고, 그 탭의 실행이 성공해도 날씨 탭의 알림은 남는다.
    fireEvent.click(screen.getByTestId("production-assist-tab-multi-character-wardrobe-lock"));
    expect(statusRegion.textContent).toBe("");
    assistParseMock.mockResolvedValueOnce({
      message: liveMessage("claude-haiku-5-5"),
      parsed: {
        wardrobeComplianceScore: 90,
        factionUniformSummaryKo: "기사단 견장은 오른쪽 어깨에 두세요.",
        castUniformSpecs: [
          {
            characterOrGroupRole: "서진",
            factionAndRankKo: "황실 기사단장",
            primaryFabricHex: "#18181b",
            trimAndCrestHex: "#f59e0b",
            insigniaPlacementRuleKo: "우측 어깨 3선 견장",
            forbiddenMixupWarningKo: "은색 단선 견장과 섞지 않기",
            readyWardrobeStageLine: "[복식: 서진] 흑색 제복 + 우측 3선 견장",
          },
        ],
      },
    });
    fireEvent.click(screen.getByTestId("run-claude-production-assist-btn"));
    await waitFor(() => {
      expect(screen.getByTestId("production-assist-wardrobe-heading").textContent).toBe(
        "AI 감수 결과 · 제복/문장 규율 준수도 90%",
      );
    });
    expect(statusRegion.textContent).toBe("");
    fireEvent.click(screen.getByTestId("production-assist-tab-weather-time-progression-lock"));
    expect(statusRegion.textContent).toBe(FAILED_NOTICE_KO);

    // 입력이 바뀌면 그 실행의 결과가 아니므로 감추고, 같은 입력으로 돌아오면 다시 보인다.
    rerender(<StudioWebtoonProductionAssistPanel {...PANEL_PROPS} scriptInput='서진: "다시 가자."' onApplyScript={vi.fn()} />);
    expect(screen.queryByTestId("production-assist-live-failed-notice")).toBeNull();
    expect(statusRegion.textContent).toBe("");
    rerender(<StudioWebtoonProductionAssistPanel {...PANEL_PROPS} onApplyScript={vi.fn()} />);
    expect(statusRegion.textContent).toBe(FAILED_NOTICE_KO);

    // 다시 실행해 AI 결과를 받으면 알림을 거둔다.
    assistParseMock.mockResolvedValueOnce({
      message: liveMessage("claude-haiku-5-5"),
      parsed: {
        weatherContinuityScore: 81,
        atmosphericArcSummaryKo: "비가 그친 뒤에도 바닥 물기를 남겨 두세요.",
        cutWeatherLocks: [
          {
            cutNumber: 1,
            elapsedMinutesFromStart: 0,
            weatherState: "post-rain-wet-ground",
            hairAndClothWetnessPct: 40,
            sunOrMoonElevationDeg: 20,
            groundShadowLengthRatio: 1.6,
            particleWindAngleDeg: -10,
            readyWeatherStageLine: "[날씨 #1] 비 갠 뒤 · 젖음 40%",
          },
        ],
      },
    });
    fireEvent.click(screen.getByTestId("run-claude-production-assist-btn"));
    await waitFor(() => {
      expect(screen.getByTestId("production-assist-weather-heading").textContent).toBe(
        "AI 감수 결과 · 날씨·젖음·그림자 길이 연속성 81%",
      );
    });
    expect(screen.queryByTestId("production-assist-live-failed-notice")).toBeNull();
    expect(statusRegion.textContent).toBe("");
  });

  it("영어 화면에서는 실패 알림을 영어로 보인다", async () => {
    useI18n.setState({ lang: "en" });
    connectAssist("claude-haiku-5-5");
    render(<StudioWebtoonProductionAssistPanel {...PANEL_PROPS} onApplyScript={vi.fn()} />);

    assistParseMock.mockRejectedValueOnce(new Error("upstream unavailable"));
    fireEvent.click(screen.getByTestId("run-claude-production-assist-btn"));

    const notice = await screen.findByTestId("production-assist-live-failed-notice");
    expect(notice.closest('[role="status"]')).toBe(screen.getByTestId("production-assist-live-status"));
    expect(notice.textContent).toBe(
      "No AI result came back, so the basic template is shown instead. Check your AI connection and press Check with AI again.",
    );
  });
});
