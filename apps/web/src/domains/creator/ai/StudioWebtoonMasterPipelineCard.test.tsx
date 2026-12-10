// @vitest-environment jsdom
/**
 * 마스터 파이프라인 카드가 사용자에게 보이는 문구를 실제로 그려서 확인한다.
 * - 젠버스 포즈 영역은 권리 인증 배지 대신 "권리는 작가가 직접 확인" 안내와 캐릭터 토큰을 보이고, 데이터셋 점검은
 *   "예시"라고 밝힌다(REA 12).
 * - 데이터셋 점검 안내·전문 작가 협업 가이드·포즈 요약은 사전 문구라 화면 언어를 따른다. 내장 프리셋과 기본 화풍
 *   이름은 화면 언어로 바뀌고, 작가가 붙인 이름(학습한 LoRA 등)은 그대로 보인다.
 * - AI 스토리보드 연출 코칭의 컷 테두리·손가락 파지법 띠는 AI를 실행하기 전에는 고정 점수(95점·97점) 대신 점검 목록
 *   제목을 보인다(REA 12 후속, 띠 자체는 StudioStoryboardBorderGripStrip 테스트).
 */
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import type { StoryboardArtistStyleBinding } from "./studio-ai-storyboard-director";
import { BUILTIN_ARTIST_STYLE_PRESETS } from "./studio-artist-style-dna";
import { StudioWebtoonMasterPipelineCard } from "./StudioWebtoonMasterPipelineCard";

import { useI18n } from "@/shared/lib/i18n";

const HANGUL = /[가-힣]/u;
const previousLanguage = useI18n.getState().lang;

const TRAINED_STYLE: StoryboardArtistStyleBinding = {
  modelId: "lora-style-ktoon",
  artistLabel: "K-액션 먹선 작가체",
  triggerWord: "ktoonink",
  lineWeight: "bold",
  shadingMode: "cel",
  paletteMood: "vibrant",
};

function renderCard(activeArtistStyle: StoryboardArtistStyleBinding | null = null) {
  return render(
    <StudioWebtoonMasterPipelineCard
      scriptInput={"주인공: 여기서 끝낼 수는 없어.\n조력자: 봉인이 풀리고 있어!"}
      storyGenre="판타지"
      coreConflict="봉인된 유적의 비밀과 동료의 배신"
      creatorLevel="aspiring"
      targetLocale="ko"
      activeArtistStyle={activeArtistStyle}
      onApplyScript={() => {}}
    />,
  );
}

function toggleShot(label: string): void {
  const shots = within(screen.getByRole("group", { name: "학습 데이터셋 샷 구성 선택" }));
  fireEvent.click(shots.getByRole("button", { name: label }));
}

afterEach(() => {
  cleanup();
  useI18n.setState({ lang: previousLanguage });
});

describe("StudioWebtoonMasterPipelineCard — 권리·데이터셋 표시", () => {
  it("권리 인증 배지·최상급 판정 없이 권리 확인 안내·캐릭터 토큰·'점검 예시' 표시를 보인다", () => {
    useI18n.setState({ lang: "ko" });
    renderCard();

    const rightsNote = screen.getByText("학습·참조에 쓰는 원고의 권리는 작가가 직접 확인해 주세요. ToonStudio가 권리를 인증하지는 않아요.");
    const poseSection = rightsNote.closest("details");
    if (!poseSection) throw new Error("젠버스 포즈 영역을 찾을 수 없어요.");
    expect(within(poseSection).getByText(/^캐릭터 토큰: \S+$/u)).toBeTruthy();
    expect(poseSection.textContent ?? "").not.toMatch(/클린 학습 인증|권리 인증 완료|옵트인|Opt-In|고정 시드/u);

    const datasetSummary = screen.getByText(/^학습 데이터셋 점검 예시 \(\d+점 · 샷 다양성 \d+%\) & 글로벌 플랫폼 규격$/u);
    const datasetSection = datasetSummary.closest("details");
    if (!datasetSection) throw new Error("데이터셋 점검 영역을 찾을 수 없어요.");
    // 점수는 위 요약 줄에 있으므로 안내는 위치("아래")가 아니라 "이 점검"을 가리킨다.
    expect(
      within(datasetSection).getByText(
        "이 점검의 점수와 캡션은 고른 샷 구성으로 만든 예시예요. 실제 원고를 분석한 결과가 아니며, 실제 학습은 fal.ai 키를 등록한 뒤 LoRA 학습 패널에서 내 원고로 해요.",
      ),
    ).toBeTruthy();
    expect(datasetSection.textContent ?? "").not.toMatch(/최상급|즉시 화풍 모델|작가 전용 그림체 모델/u);

    expect(screen.getByTestId("studio-webtoon-master-pipeline-card").textContent ?? "").not.toMatch(
      /클린 학습 인증|권리 인증 완료|최상급|고정 시드/u,
    );
  });
});

describe("StudioWebtoonMasterPipelineCard — 연출 코칭 띠", () => {
  it("AI를 실행하기 전 컷 테두리·손가락 파지법 띠는 고정 점수 대신 점검 목록 제목을 보인다", () => {
    useI18n.setState({ lang: "ko" });
    renderCard();

    expect(screen.getByTestId("storyboard-border-heading").textContent).toBe(
      "컷 테두리·여백 점검 목록 (기본 템플릿 · 점수 없음):",
    );
    expect(screen.getByTestId("storyboard-grip-heading").textContent).toBe(
      "손가락 관절·파지법 점검 목록 (기본 템플릿 · 점수 없음):",
    );
    expect(screen.getByTestId("storyboard-border-grip-consistency-strip").textContent ?? "").not.toMatch(
      /\(\d+점\)|파지법 고정/u,
    );
  });
});

describe("StudioWebtoonMasterPipelineCard — 사전 문구", () => {
  it("데이터셋 점검 안내·협업 가이드·포즈 요약을 한국어 사전 문구로 그리고, 샘플 수를 안내에 채운다", () => {
    useI18n.setState({ lang: "ko" });
    renderCard();

    expect(screen.getByTestId("dataset-coaching-tip").textContent).toBe(
      "해상도와 샷 구성 점검 항목을 모두 채웠어요. 이 점검은 이미지 크기와 샷 정보만 보며, 실제 화풍 재현은 fal 학습을 마친 뒤 생성 결과로 확인해요.",
    );
    expect(screen.getByText(/^\[작가 커스텀 화풍\] 화풍 프롬프트와 캐릭터 토큰\(.+\)을 전 컷\(\d+컷\) 프롬프트에 넣어 /u).textContent).toMatch(
      /수작업 대비 약 \d+분을 아끼는 것으로 어림해요\.$/u,
    );
    expect(screen.getByText("젠버스 포즈·캐릭터 토큰 (역동적 도약·참격 액션) & 리얼드로우 4레이어 PD 분해")).toBeTruthy();

    // 전신 샘플을 빼면 4장 미만이 되어 샘플 수 안내가 맨 앞에 오고, {count}가 실제 장수로 채워진다.
    toggleShot("전신 등신대");
    expect(screen.getByTestId("dataset-coaching-tip").textContent).toBe(
      "현재 학습 샘플이 3장이에요. 표정 클로즈업·반신·전신 원고를 4~8장 이상 모으면 작가 고유의 필압과 눈매를 학습할 자료가 넉넉해져요.",
    );
  });

  it("영어 화면에서는 같은 자리에 영어 문구를 보이고, 기본 화풍·내장 프리셋 이름만 영어로 바꾼다", () => {
    useI18n.setState({ lang: "en" });
    renderCard();

    const tip = screen.getByTestId("dataset-coaching-tip").textContent ?? "";
    expect(tip).toBe(
      "All resolution and shot-mix checks are filled in. This check only looks at image size and shot info; check whether the style is actually reproduced from generated results after fal training.",
    );
    expect(HANGUL.test(tip)).toBe(false);
    expect(screen.getByText(/^\[Custom artist style\] Adds the style prompt and the character token \(.+\) to every cut prompt \(\d+ cuts\)/u)).toBeTruthy();
    // 포즈 이름은 포즈 선택 단추와 같은 데이터라 그대로 두고, 둘레 문장만 영어로 바뀐다.
    expect(screen.getByText("Genvas pose & character token (역동적 도약·참격 액션) & RealDraw 4-layer PD breakdown")).toBeTruthy();

    toggleShot("전신 등신대");
    expect(screen.getByTestId("dataset-coaching-tip").textContent).toBe(
      "You have 3 training samples. Collecting 4 to 8 or more close-up, bust and full-body drawings gives the training enough material for your own line pressure and eye shapes.",
    );

    cleanup();
    renderCard(BUILTIN_ARTIST_STYLE_PRESETS[0] ?? null);
    expect(screen.getByText(/^\[K-romance fine-line preset\] Adds the style prompt/u)).toBeTruthy();

    cleanup();
    renderCard(TRAINED_STYLE);
    expect(screen.getByText(/^\[K-액션 먹선 작가체\] Adds the style prompt/u)).toBeTruthy();
  });
});
