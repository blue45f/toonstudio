// @vitest-environment jsdom
/**
 * 콘티 디렉터가 화풍을 다루는 방식을 사용자에게 보이는 표시로 확인한다(REA 12 후속).
 * - 모델을 부르지 않는 로컬 규칙 콘티라고 밝히고, 화풍은 "화풍 프롬프트 프리셋·fal 학습 LoRA"로만 묶어 보인다.
 * - 화풍 일관성 점수·신뢰도·권장 LoRA 수치·권리 인증 같은 근거 없는 표시는 화면 어디에도 없다.
 * - fal 학습 LoRA를 고르면 트리거 워드만 넣는다는 사실과 실제로 LoRA로 그리는 곳을 화면 언어로 알린다.
 */
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { browserStudioFalSessionStorage, saveStudioFalApiKey } from "./studio-lora-fal";
import {
  browserStudioLoraJobStorage,
  createStudioLoraJobRecord,
  refreshStudioLoraJob,
  saveStudioLoraJobs,
} from "./studio-lora-training";
import { StudioAiStoryboardDirectorSection } from "./StudioAiStoryboardDirectorSection";

import { useI18n } from "@/shared/lib/i18n";

const HANGUL = /[가-힣]/u;
const previousLanguage = useI18n.getState().lang;
/** 예전 디렉터·마스터 카드가 근거 없이 보이던 점수·인증·엔진 표시. */
const UNFOUNDED_CLAIMS =
  /화풍 일관성|\d+% 신뢰도|권장 LoRA|CFG|클린 학습 인증|권리 인증 완료|옵트인|최상급|고정 시드|기본 화풍 엔진|즉시 화풍 모델/u;

function renderDirector() {
  return render(
    <StudioAiStoryboardDirectorSection
      idPrefix="director-test"
      scriptInput={"주인공: 여기서 끝낼 수는 없어.\n조력자: 봉인이 풀리고 있어!"}
      onScriptInputChange={() => {}}
      onApplyScript={() => {}}
      statusForCopy={() => null}
      onCopy={() => {}}
    />,
  );
}

const FIXTURE_FAL_KEY = "fixture-lora-key";

/**
 * 모델 원장은 fal 키로 정한 계정 범위에서 결과 파일을 검증한 학습만 보여 준다(useStudioLoraModelLibrary). 그래서 키를
 * 세션에 넣고, 가짜 fal 응답으로 학습 완료를 검증한 잡을 저장한다(StudioAiSuperSuiteModal 테스트와 같은 준비).
 */
async function seedTrainedStyleLora(): Promise<void> {
  saveStudioFalApiKey(browserStudioFalSessionStorage(), FIXTURE_FAL_KEY);
  const verified = await refreshStudioLoraJob(
    {
      fetchImpl: async (url) =>
        new Response(
          JSON.stringify(
            url.endsWith("/status")
              ? { status: "COMPLETED" }
              : { diffusers_lora_file: { url: "https://cdn.example/ktoonink.safetensors" } },
          ),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
    },
    FIXTURE_FAL_KEY,
    createStudioLoraJobRecord({
      id: "lora-style-ktoon",
      characterLabel: "K-액션 먹선 작가체",
      triggerWord: "ktoonink",
      kind: "style",
      providerRequestId: "req-ktoon",
      statusUrl: null,
      responseUrl: null,
      trainingImageCount: 9,
      artistOwnershipConfirmed: true,
      styleTraits: { lineWeight: "bold", shadingMode: "cel", paletteMood: "vibrant" },
    }),
  );
  if (!verified.ok) throw new Error(verified.error);
  saveStudioLoraJobs(browserStudioLoraJobStorage(), [verified.data.job]);
}

beforeEach(() => {
  sessionStorage.clear();
  localStorage.clear();
});

afterEach(() => {
  cleanup();
  sessionStorage.clear();
  localStorage.clear();
  useI18n.setState({ lang: previousLanguage });
});

describe("StudioAiStoryboardDirectorSection — 화풍 표시", () => {
  it("학습한 LoRA가 없으면 로컬 규칙 콘티와 화풍 프롬프트 프리셋만 보이고, 근거 없는 점수·인증 표시는 없다", () => {
    useI18n.setState({ lang: "ko" });
    const { container } = renderDirector();

    expect(screen.getByTestId("storyboard-ai-engine-mode-badge").textContent).toBe("로컬 규칙 콘티 (모델 호출 없음)");
    const primary = screen.getByRole("combobox", { name: "주 화풍 선택" });
    expect(within(primary).getByRole("group", { name: "화풍 프롬프트 프리셋" }).textContent).toContain("K-로맨스 섬세 세필 프리셋");
    expect(within(primary).queryByRole("group", { name: "fal 학습 LoRA" })).toBeNull();
    expect(screen.getByTestId("artist-style-dna-summary").textContent).toMatch(/^화풍 프롬프트 요약: /u);
    expect(screen.queryByTestId("storyboard-trained-lora-hint")).toBeNull();

    // 아래 마스터 카드까지 포함한 디렉터 화면 전체에 예전의 점수·인증·엔진 문구가 없다.
    expect(container.textContent ?? "").not.toMatch(UNFOUNDED_CLAIMS);
  });

  it("fal 학습 LoRA를 고르면 트리거 워드만 넣는다는 안내와 실제로 LoRA로 그리는 곳을 화면 언어로 알린다", async () => {
    await seedTrainedStyleLora();
    useI18n.setState({ lang: "ko" });
    const first = renderDirector();

    // 학습을 마친 LoRA가 목록 맨 앞이라 주 화풍으로 바로 골라진다.
    const primary = screen.getByRole("combobox", { name: "주 화풍 선택" }) as HTMLSelectElement;
    expect(primary.value).toBe("lora-style-ktoon");
    expect(within(primary).getByRole("group", { name: "fal 학습 LoRA" }).textContent).toContain("K-액션 먹선 작가체 (ktoonink)");
    expect(screen.getByTestId("storyboard-trained-lora-hint").textContent).toBe(
      "fal 학습 LoRA를 골라도 이 콘티는 컷 프롬프트에 그 트리거 워드만 넣어요. 프롬프트를 배경·캐릭터 생성기로 보내도 LoRA 파일은 불러오지 않으니, 학습한 LoRA로 그리려면 AI 도구 '캐릭터'의 '캐릭터·화풍 학습 (LoRA)'에서 '학습 모델로 생성'을 쓰세요.",
    );
    expect(first.container.textContent ?? "").not.toMatch(UNFOUNDED_CLAIMS);

    cleanup();
    useI18n.setState({ lang: "en" });
    renderDirector();
    expect(screen.getByTestId("storyboard-ai-engine-mode-badge").textContent).toBe("Local rule-based storyboard (no model calls)");
    const hint = screen.getByTestId("storyboard-trained-lora-hint").textContent ?? "";
    expect(hint).toMatch(/^Even if you pick a fal-trained LoRA, this storyboard only adds its trigger word to the cut prompts\./u);
    expect(hint).toContain("does not load the LoRA file");
    expect(HANGUL.test(hint)).toBe(false);
  });
});
