// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { EPISODE_SCRIPT } from "./assist/__fixtures__/episode-check-replies";
import { StudioAiStoryboardDirector, type StoryboardArtistStyleBinding } from "./studio-ai-storyboard-director";
import { StudioContiReferenceSection } from "./StudioContiReferenceSection";

import type { CharacterRelationshipDynamicId, GenvasPosePresetId } from "./studio-webtoon-storyboard-pipeline";

import { assistParse } from "@/shared/ai/assist/assist-transport";
import { useI18n } from "@/shared/lib/i18n";

vi.mock("@/shared/ai/assist/assist-transport", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/shared/ai/assist/assist-transport")>()),
  assistParse: vi.fn(),
}));

const TRAINED_STYLE: StoryboardArtistStyleBinding = {
  modelId: "lora-style-ktoon",
  artistLabel: "K-액션 먹선 작가체",
  triggerWord: "ktoonink",
  lineWeight: "bold",
  shadingMode: "cel",
  paletteMood: "vibrant",
};

beforeEach(() => { useI18n.setState({ lang: "ko" }); });
afterEach(cleanup);

function Workspace({ script: initial = EPISODE_SCRIPT, conflict = "사라진 떡볶이 값", genre = "", level = "aspiring", onRelationship }: {
  readonly script?: string;
  readonly genre?: string;
  readonly conflict?: string;
  readonly level?: "aspiring" | "pro";
  readonly onRelationship?: (id: CharacterRelationshipDynamicId) => void;
}) {
  const [script, setScript] = useState(initial);
  const [relationship, setRelationship] = useState<CharacterRelationshipDynamicId>();
  const [pose, setPose] = useState<GenvasPosePresetId>();
  return (
    <>
      <output data-testid="script">{script}</output>
      <StudioContiReferenceSection
        scriptInput={script}
        storyGenre={genre}
        coreConflict={conflict}
        creatorLevel={level}
        targetLocale="ko"
        activeArtistStyle={TRAINED_STYLE}
        relationship={relationship}
        onRelationshipChange={(id) => { setRelationship(id); onRelationship?.(id); }}
        pose={pose}
        onPoseChange={setPose}
        onAppendLines={(lines) => setScript((current) => (current ? `${current}\n${lines}` : lines))}
      />
    </>
  );
}

const section = () => screen.getByTestId("studio-conti-reference");
const inSection = () => within(section());
const script = () => screen.getByTestId("script").textContent ?? "";
const choose = (group: string, name: string) => fireEvent.click(within(inSection().getByRole("group", { name: group })).getByRole("button", { name }));

describe("예시와 참고 자료", () => {
  it("재 본 적 없는 점수, 절약 시간, 다른 서비스 이름을 보이지 않는다", () => {
    render(<Workspace />);
    const text = section().textContent ?? "";
    expect(text).not.toMatch(/플랫폼 적합도|예상 절감|아끼는|일관성|훅 강도|유지율|신뢰도|캐릭터 토큰/u);
    expect(text).not.toMatch(/페뷸레이터|투툰|젠버스|리얼드로우|아키타입|티키타카/u);
    // 남는 점수는 고른 구성으로 만든 예시라고 밝힌 학습 그림 점검뿐이다.
    expect(text.match(/\d+\s*점/gu)).toHaveLength(1);
    expect(inSection().getByText(/^학습 데이터셋 점검 예시 \(\d+점/u)).toBeTruthy();
  });

  it("AI가 쓴 글이 아니라고 알리고, 무엇을 눌러도 AI에 요청하지 않는다", () => {
    render(<Workspace />);
    expect(inSection().getByText(/AI가 쓴 글이 아니에요/u)).toBeTruthy();
    for (const button of inSection().getAllByRole("button")) fireEvent.click(button);
    expect(assistParse).not.toHaveBeenCalled();
  });

  it("고른 말투의 예시 대사를 쓰던 대본 끝에 붙인다", () => {
    render(<Workspace />);
    choose("예시 대사 말투", "로판·사극 귀족 (격식체)");
    fireEvent.click(inSection().getByRole("button", { name: "예시 대사를 대본 끝에 추가" }));
    expect(script().startsWith(`${EPISODE_SCRIPT}\n`)).toBe(true);
    expect(script()).toContain("사라진 떡볶이 값의 진실을 마주할 시간입니다.");
  });

  it("고른 관계를 알려 주고, 그 관계의 예시 대본을 대본 끝에 붙인다", () => {
    const onRelationship = vi.fn();
    render(<Workspace onRelationship={onRelationship} />);
    expect(inSection().getByText(/관계를 직접 고르면 AI 점검에도 함께 보내요/u)).toBeTruthy();
    choose("인물 관계", "비밀 계약 동맹");
    expect(onRelationship).toHaveBeenCalledExactlyOnceWith("contract-allies");
    fireEvent.click(inSection().getByRole("button", { name: "예시 대본을 끝에 추가" }));
    expect(script().startsWith(`${EPISODE_SCRIPT}\n`)).toBe(true);
    expect(script()).toContain("계약서 제3조");
  });

  it("고른 단계의 장면을 대본에 들어갈 글 그대로 보여 주고, 그 장면만 대본 끝에 붙인다", () => {
    render(<Workspace genre="판타지" />);
    choose("이야기 단계", "중간 발견");
    choose("전개", "예언의 재해석");
    const preview = inSection().getByTestId("conti-stage-scene").textContent ?? "";
    fireEvent.click(inSection().getByRole("button", { name: "이 장면을 대본 끝에 추가" }));
    expect(script()).toBe(`${EPISODE_SCRIPT}\n${preview}`);

    const mine = new StudioAiStoryboardDirector().direct(EPISODE_SCRIPT).cuts;
    const { cuts, notes } = new StudioAiStoryboardDirector().direct(script());
    // 어떤 전개인지는 메모로 남고, 그 글이 그릴 장면에 섞이지 않는다.
    expect(notes.at(-1)).toBe("예언의 재해석: 예언의 한 구절이 전혀 다른 뜻으로 읽히며 여정의 목적이 바뀐다");
    const added = cuts.slice(mine.length);
    expect(added.map(({ shotScale, cameraAngle, stageDirection, narration, speaker }) => ({ shotScale, cameraAngle, stageDirection, narration, speaker }))[0])
      .toEqual({ shotScale: "birds-eye", cameraAngle: "high-angle", stageDirection: "숨겨져 있던 진실의 단서가 바닥에 드러나며 주인공이 홀로 서 있다.", narration: undefined, speaker: undefined });
    expect(added[1]).toMatchObject({ narration: "믿어 왔던 마지막 단서마저 한순간에 뒤집혔다." });
    expect(added[1]?.stageDirection).toBeUndefined();
    expect(added).toHaveLength(3);
  });

  it("장르를 고르기 전에는 어느 장르에나 맞는 전개만 보여 준다", () => {
    render(<Workspace />);
    choose("이야기 단계", "중간 발견");
    const beats = () => within(inSection().getByRole("group", { name: "전개" })).getAllByRole("button").map((button) => button.textContent);
    expect(beats()).toEqual(["진짜 문제의 발견", "믿음의 균열", "숨은 연결"]);
    cleanup();
    render(<Workspace genre="판타지" />);
    choose("이야기 단계", "중간 발견");
    expect(beats()).toEqual(["예언의 재해석", "진짜 문제의 발견", "믿음의 균열", "숨은 연결"]);
  });

  it("붙인 예시를 콘티가 대사와 나레이션으로 나눠 읽는다", () => {
    render(<Workspace script="" />);
    fireEvent.click(inSection().getByRole("button", { name: "예시 대사를 대본 끝에 추가" }));
    fireEvent.click(inSection().getByRole("button", { name: "예시 대본을 끝에 추가" }));
    const cuts = new StudioAiStoryboardDirector().direct(script()).cuts;
    expect(cuts.map(({ speaker, narration }) => (narration ? "나레이션" : speaker))).toEqual([
      "주인공", "상대역", "나레이션", "나레이션", "주인공", "조력자", "나레이션",
    ]);
  });

  it("예시 글의 조사를 앞말에 맞춰 쓴다", () => {
    render(<Workspace />);
    expect(section().textContent).toContain("주인공이 조력자와");
    expect(section().textContent).not.toMatch(/\(이\)가|와\(과\)/u);
  });

  it("컷 미리보기는 내 대본으로만 만들고 코드 대신 이름으로 부른다", () => {
    render(<Workspace />);
    const preview = within(inSection().getByTestId("conti-cut-preview"));
    expect(preview.getAllByRole("img", { name: /^컷 \d 구도 그림$/u })).toHaveLength(4);
    expect(preview.getAllByText(/^컷 1 · .*샷.* · .*(?:레벨|앵글)$/u)).toHaveLength(1);
    expect(preview.getAllByText(/^말풍선: /u)).toHaveLength(4);
    expect(section().textContent).not.toMatch(/medium-shot|eye-level|standard-oval|worms-eye/u);

    cleanup();
    render(<Workspace script="※ 비 오는 날로 하기" />);
    expect(inSection().queryByTestId("conti-cut-preview")).toBeNull();
  });

  it("앞의 네 컷만 보일 때는 전체가 아니라고 알린다", () => {
    render(<Workspace script={Array.from({ length: 6 }, (_, index) => `민지가 ${index + 1}층에 선다.`).join("\n")} />);
    expect(inSection().getByText("전체 6컷 가운데 앞의 4컷이에요.")).toBeTruthy();
  });

  it("고른 포즈의 그리는 법을 보여 준다", () => {
    render(<Workspace />);
    choose("포즈", "어깨 너머로 마주 보기");
    expect(inSection().getByTestId("conti-pose-guide").textContent).toContain("어깨를 화면 아래 구석에");
  });

  it("처음 그리는 사람에게만 단계별 안내를 보인다", () => {
    render(<Workspace />);
    expect(inSection().getByText("처음 그린다면 이렇게 시작해요")).toBeTruthy();
    cleanup();
    render(<Workspace level="pro" />);
    expect(inSection().queryByText("처음 그린다면 이렇게 시작해요")).toBeNull();
  });
});

describe("학습 그림 구성 점검", () => {
  const tip = () => inSection().getByTestId("dataset-coaching-tip").textContent;

  it("점수와 캡션이 예시이고 원고 권리는 작가가 확인해야 한다고 알린다", () => {
    render(<Workspace />);
    expect(inSection().getByText(/이 점검의 점수와 캡션은 고른 샷 구성으로 만든 예시예요\. 실제 원고를 분석한 결과가 아니며/u)).toBeTruthy();
    expect(inSection().getByText("학습·참조에 쓰는 원고의 권리는 작가가 직접 확인해 주세요. ToonStudio가 권리를 인증하지는 않아요.")).toBeTruthy();
    expect(section().textContent).not.toMatch(/클린 학습 인증|권리 인증 완료|옵트인|고정 시드|최상급|즉시 화풍 모델/u);
  });

  it("고른 그림 수에 맞춰 안내하고, 화면 언어를 따른다", () => {
    render(<Workspace />);
    expect(tip()).toContain("해상도와 샷 구성 점검 항목을 모두 채웠어요.");
    choose("학습 그림 구성", "전신");
    expect(tip()).toContain("현재 학습 샘플이 3장이에요.");
    cleanup();
    useI18n.setState({ lang: "en" });
    render(<Workspace />);
    choose("Training picture mix", "Full body");
    expect(tip()).toMatch(/^You have 3 training samples\./u);
  });

  it("마지막 남은 구성은 뺄 수 없다", () => {
    render(<Workspace />);
    for (const name of ["표정 클로즈업", "반신", "전신", "액션"]) choose("학습 그림 구성", name);
    expect(inSection().getByRole("button", { name: "액션" }).getAttribute("aria-pressed")).toBe("true");
    expect(tip()).toContain("1장");
  });
});

it("영어 화면에서는 한국어 예시 글만 한국어로 남고, 그 글에는 한국어라고 표시한다", () => {
  useI18n.setState({ lang: "en" });
  render(<Workspace />);
  const copy = section().cloneNode(true) as HTMLElement;
  for (const sample of copy.querySelectorAll('[lang="ko"]')) sample.remove();
  expect(copy.textContent).not.toMatch(/[가-힣]/u);
  for (const node of copy.querySelectorAll("[aria-label], [alt]")) {
    expect(`${node.getAttribute("aria-label") ?? ""}${node.getAttribute("alt") ?? ""}`).not.toMatch(/[가-힣]/u);
  }
  expect(section().querySelectorAll('[lang="ko"]').length).toBeGreaterThan(0);
});
