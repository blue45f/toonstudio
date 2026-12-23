// @vitest-environment jsdom
/**
 * 콘티 디렉터가 화풍을 다루는 방식을 사용자에게 보이는 표시로 확인한다(REA 12 후속).
 * - 모델을 부르지 않는 로컬 규칙 콘티라고 밝히고, 화풍은 "화풍 프롬프트 프리셋·fal 학습 LoRA"로만 묶어 보인다.
 * - 화풍 일관성 점수·신뢰도·권장 LoRA 수치·권리 인증 같은 근거 없는 표시는 화면 어디에도 없다.
 * - fal 학습 LoRA를 고르면 트리거 워드만 넣는다는 사실과 실제로 LoRA로 그리는 곳을 화면 언어로 알린다.
 */
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { browserStudioFalSessionStorage, saveStudioFalApiKey } from "./studio-lora-fal";
import {
  browserStudioLoraJobStorage,
  createStudioLoraJobRecord,
  refreshStudioLoraJob,
  saveStudioLoraJobs,
} from "./studio-lora-training";
import { StudioAiStoryboardDirectorSection } from "./StudioAiStoryboardDirectorSection";

import { downloadTextFile } from "@/shared/components/contract-review/contract-review-export";
import { useI18n } from "@/shared/lib/i18n";

vi.mock("@/shared/components/contract-review/contract-review-export", () => ({ downloadTextFile: vi.fn(() => true) }));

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

const SCRIPT = "민지: 우산은 하나뿐이야.\n준호: 그럼 같이 쓰자.\n[비가 그친 골목] 둘이 웃는다";

/** 대본을 실제로 바꿔 가며 쓰는 화면. */
function DirectorWorkspace({ initial = SCRIPT }: { readonly initial?: string }) {
  const [script, setScript] = useState(initial);
  return (
    <StudioAiStoryboardDirectorSection
      idPrefix="director-test"
      scriptInput={script}
      onScriptInputChange={setScript}
      onApplyScript={setScript}
      statusForCopy={() => null}
      onCopy={() => {}}
    />
  );
}

const scriptBox = () => screen.getByRole("textbox", { name: "대본 / 시나리오 줄글 입력" }) as HTMLTextAreaElement;
/** 컷 카드마다 적힌 샷과 앵글. */
const cutShots = () => screen.getAllByText(/^컷 #\d+$/u).map((label) => label.nextElementSibling?.textContent);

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
    const primary = screen.getByRole("combobox", { name: "주 화풍 선택" }) as HTMLSelectElement;
    expect(within(primary).getByRole("group", { name: "화풍 프롬프트 프리셋" }).textContent).toContain("K-로맨스 섬세 세필 프리셋");
    expect(within(primary).queryByRole("group", { name: "fal 학습 LoRA" })).toBeNull();
    // 고르지 않은 화풍은 그림 프롬프트에 넣지 않는다.
    const prompt = () => screen.getByTestId("cut-prompt-1").textContent;
    expect(primary.value).toBe("");
    expect(prompt()).not.toMatch(/style|pastel|daylight/u);
    expect(screen.queryByTestId("artist-style-dna-summary")).toBeNull();
    // 보조 화풍만 골라도 고른 대로 쓴다.
    const secondary = screen.getByRole("combobox", { name: "보조 화풍 선택" });
    fireEvent.change(secondary, { target: { value: "preset-k-noir-thriller" } });
    expect(prompt()).toContain("k_noir_hatch_style");
    fireEvent.change(secondary, { target: { value: "" } });
    fireEvent.change(primary, { target: { value: "preset-k-romance-fine" } });
    expect(prompt()).toContain("k_romance_fine_style");
    // 색감이 시간대를 정하지 않는다. 밤 장면에 낮 햇빛을 요구하지 않는다.
    expect(prompt()).not.toContain("daylight");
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

describe("StudioAiStoryboardDirectorSection — 대본과 구도", () => {
  beforeEach(() => { useI18n.setState({ lang: "ko" }); });

  it("대본 칸을 맨 앞에 두고, 장르는 직접 골랐을 때만 고른 것으로 보인다", () => {
    render(<DirectorWorkspace />);
    const style = screen.getByRole("combobox", { name: "주 화풍 선택" });
    expect(scriptBox().compareDocumentPosition(style) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    const genres = within(screen.getByRole("group", { name: "이 화의 장르" }));
    const pressed = () => genres.getAllByRole("button").filter((button) => button.getAttribute("aria-pressed") === "true").map((button) => button.textContent);
    expect(pressed()).toEqual([]);
    fireEvent.click(genres.getByRole("button", { name: "로맨스" }));
    expect(pressed()).toEqual(["로맨스"]);
    fireEvent.click(genres.getByRole("button", { name: "로맨스" }));
    expect(pressed()).toEqual([]);
  });

  it("예시 장면을 붙여도 먼저 쓴 컷의 샷과 앵글은 그대로다", () => {
    render(<DirectorWorkspace />);
    const before = cutShots();
    expect(before).toHaveLength(3);
    fireEvent.click(within(screen.getByRole("group", { name: "이야기 단계" })).getByRole("button", { name: "선택과 대결" }));
    fireEvent.click(screen.getByRole("button", { name: "이 장면을 대본 끝에 추가" }));
    expect(scriptBox().value.startsWith(`${SCRIPT}\n`)).toBe(true);
    expect(cutShots()).toHaveLength(6);
    expect(cutShots().slice(0, 3)).toEqual(before);
    expect(cutShots()[3]).toBe("풀 샷 · 더치 앵글");
  });

  it("장면 메모를 적는 동안에는 이미 쓴 컷이 바뀌지 않는다", () => {
    render(<DirectorWorkspace initial={`${SCRIPT}\n준호가 주먹을 날린다`} />);
    const prompts = () => screen.getAllByTestId(/^cut-prompt-\d+$/u).map((line) => line.closest("li")?.textContent);
    const [shots, before] = [cutShots(), prompts()];
    expect(shots.at(-1)).toBe("풀 샷 · 로우 앵글");
    fireEvent.change(screen.getByRole("textbox", { name: "그릴 장면 메모" }), { target: { value: "옥상 끝에 선 민지" } });
    expect(cutShots()).toEqual(shots);
    expect(prompts()).toEqual(before);
  });

  it("카드에서 펼쳐 본 그림 프롬프트가 그대로 생성기로 가고 복사된다", () => {
    const [onApplyPrompt, onCopy] = [vi.fn(), vi.fn()];
    render(
      <StudioAiStoryboardDirectorSection
        idPrefix="director-test" scriptInput="민지가 운다." onScriptInputChange={() => {}} onApplyScript={() => {}}
        statusForCopy={() => null} onCopy={onCopy} onApplyPrompt={onApplyPrompt}
      />,
    );
    const shown = screen.getByTestId("cut-prompt-1").textContent;
    expect(shown).toMatch(/^close-up, high angle, mood of sorrow, .*민지가 운다/u);
    expect(screen.getByText("그림 프롬프트 보기").closest("details")!.open).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "이 컷 생성기로 전송" }));
    expect(onApplyPrompt).toHaveBeenCalledWith(shown);
    fireEvent.click(screen.getByRole("button", { name: /컷 1 작화 프롬프트/u }));
    expect(onCopy.mock.calls[0]).toContain(shown);
  });

  it("새로고침하기 전에 장면, 대사, 작업 메모와 빈 줄까지 원본 파일로 저장하고 실패를 알린다", () => {
    const original = '  ※ 작업 메모\n\n민지: 그대로 저장해! "인용" 🎨\n[밤] 옥상\n';
    render(<DirectorWorkspace initial={original} />);
    const download = vi.mocked(downloadTextFile);
    const save = screen.getByRole("button", { name: "원본 대본 저장 (.txt)" });
    expect(screen.getByText(/새로고침하거나 원고를 닫기 전에 원본을 저장/u)).toBeTruthy();
    download.mockReturnValueOnce(false);
    fireEvent.click(save);
    expect(download).toHaveBeenLastCalledWith("storyboard-script.txt", original, "text/plain;charset=utf-8");
    expect(screen.getByText(/파일을 저장하지 못했어요/u)).toBeTruthy();
    download.mockReturnValueOnce(true);
    fireEvent.click(save);
    expect(screen.queryByText(/파일을 저장하지 못했어요/u)).toBeNull();
    expect(scriptBox().value).toBe(original);
    fireEvent.change(scriptBox(), { target: { value: "" } });
    expect((save as HTMLButtonElement).disabled).toBe(true);
  });

  it("지금 대본을 게임 대사 파일로 바꾸고, 펼쳐 둔 동안 대본을 고치면 따라간다", async () => {
    render(<DirectorWorkspace />);
    expect(screen.queryByTestId("game-dialogue-preview")).toBeNull();
    fireEvent.click(screen.getByText("게임·비주얼노벨 대사 파일로 저장"));
    expect((await screen.findByTestId("game-dialogue-preview")).textContent).toContain("c1 \"우산은 하나뿐이야.\"");
    fireEvent.change(scriptBox(), { target: { value: "준호: 먼저 가." } });
    expect(screen.getByTestId("game-dialogue-preview").textContent).toContain("c1 \"먼저 가.\"");
  });

  it("대본이 비어 있으면 구도를 골라도 쓰지 않은 컷을 만들지 않는다", () => {
    render(<DirectorWorkspace initial="" />);
    fireEvent.click(within(screen.getByRole("group", { name: "컷 구도" })).getByRole("button", { name: /^중앙 시선 집중/u }));
    expect(screen.queryByText(/^컷 #\d+$/u)).toBeNull();
    expect(screen.getByText(/컷으로 나눌 문장을 한 줄 이상 적어 주세요/u)).toBeTruthy();
    fireEvent.change(screen.getByRole("textbox", { name: "그릴 장면 메모" }), { target: { value: "※ 옥상 끝에 선 민지" } });
    fireEvent.click(screen.getByRole("button", { name: "메모를 대본 끝에 컷으로 추가" }));
    expect(cutShots()).toEqual(["클로즈업 · 아이레벨"]);
    // 이어서 다음 장면을 적을 수 있게 칸을 비우고 초점을 옮긴다.
    const note = screen.getByRole("textbox", { name: "그릴 장면 메모" }) as HTMLInputElement;
    expect(note.value).toBe("");
    expect(document.activeElement).toBe(note);
  });

  it("스케치 메모는 고른 구도와 함께 대본 끝에 한 컷으로 붙고, 메모가 없으면 붙이지 않는다", () => {
    render(<DirectorWorkspace />);
    const add = () => screen.getByRole("button", { name: "메모를 대본 끝에 컷으로 추가" }) as HTMLButtonElement;
    expect(add().disabled).toBe(true);
    fireEvent.click(within(screen.getByRole("group", { name: "컷 구도" })).getByRole("button", { name: /^로우앵글 히어로 구도/u }));
    expect(add().disabled).toBe(true);
    fireEvent.change(screen.getByRole("textbox", { name: "그릴 장면 메모" }), { target: { value: "옥상 끝에 선 민지" } });
    fireEvent.click(add());
    expect(scriptBox().value).toBe(`${SCRIPT}\n옥상 끝에 선 민지 [웜즈아이, 로우 앵글]`);
  });

  it("영어 화면의 장르와 구도 카드에는 한국어가 남지 않는다", () => {
    useI18n.setState({ lang: "en" });
    render(<DirectorWorkspace initial={SCRIPT} />);
    for (const name of ["Genre", "Cut composition"]) {
      expect(screen.getByRole("group", { name }).parentElement?.textContent).not.toMatch(/[가-힣]/u);
    }
  });

  it("지어낸 점수와 읽는 시간 대신 대사 글자 수를 센다", () => {
    const long = "여기서 물러서면 우리가 지켜온 모든 약속이 사라지고 말 거야! 끝까지 함께 싸우자!";
    const { container } = render(<DirectorWorkspace initial={`민지: ${long}\n나레이션: 비가 온다.`} />);
    const text = container.textContent ?? "";
    // 남는 점수는 예시라고 밝힌 학습 그림 점검뿐이다.
    expect(text.match(/\d+\s*점/gu)).toHaveLength(1);
    expect(text).not.toMatch(/평균 텐션|완독|가독성 \d/u);
    expect(text).toContain(`대사와 나레이션 ${long.length + "비가 온다.".length}자`);
    expect(text).toContain(`${long.length}자 · 말풍선 3개로 나누면 읽기 편해요 (여기서 물러서면 우리가 지켜온 모든 약속이 사라지고 / 말 거야! / 끝까지 함께 싸우자!)`);
  });
});
