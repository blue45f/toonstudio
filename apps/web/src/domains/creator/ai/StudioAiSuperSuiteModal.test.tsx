// @vitest-environment jsdom

import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { STUDIO_WORKBENCH_PREFS_STORAGE_KEY } from "../workspace/workbench-prefs";

import {
  browserStudioLoraJobStorage,
  createStudioLoraJobRecord,
  saveStudioLoraJobs,
  refreshStudioLoraJob,
} from "./studio-lora-training";
import { saveStudioFalApiKey, browserStudioFalSessionStorage } from "./studio-lora-fal";
import { StudioAiSuperSuiteModal } from "./StudioAiSuperSuiteModal";

// jsdom 환경에서는 import.meta.url 이 http 스킴이라 new URL(...) 로는 파일을 못 연다.
const modalSource = readFileSync(
  resolve(process.cwd(), "apps/web/src/domains/creator/ai/StudioAiSuperSuiteModal.tsx"),
  "utf8"
);
const directorSectionSource = readFileSync(
  resolve(process.cwd(), "apps/web/src/domains/creator/ai/StudioAiStoryboardDirectorSection.tsx"),
  "utf8"
);

/** 프라미스 한 바퀴 — copyStudioText 는 async 라 클릭 직후에는 아직 상태가 바뀌지 않는다. */
async function flush(): Promise<void> {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
}

function seedPrefs(aiSuite: Record<string, unknown>): void {
  localStorage.setItem(
    STUDIO_WORKBENCH_PREFS_STORAGE_KEY,
    JSON.stringify({
      assistant: {
        activeTab: "sfx-lexicon",
        platformId: "kakao-webtoon",
        readerSpeed: "fast",
        skinToneId: "deep-warm",
        focusStage: "inking",
        focusPreset: "deep-50",
        croquisIntervalSec: 180,
      },
      aiSuite,
    })
  );
}

function readPrefs(): {
  assistant: Record<string, unknown>;
  aiSuite: Record<string, unknown>;
} {
  return JSON.parse(localStorage.getItem(STUDIO_WORKBENCH_PREFS_STORAGE_KEY) ?? "{}") as {
    assistant: Record<string, unknown>;
    aiSuite: Record<string, unknown>;
  };
}

beforeEach(() => {
  sessionStorage.clear();
  localStorage.clear();
});

afterEach(() => {
  cleanup();
  localStorage.clear();
  document.body.style.overflow = "";
  document.documentElement.style.overflow = "";
  Reflect.deleteProperty(globalThis.navigator, "clipboard");
  vi.restoreAllMocks();
});

describe("StudioAiSuperSuiteModal — 모달 셸", () => {
  it("open 이 false 면 DOM 에 아무것도 남기지 않는다", () => {
    render(<StudioAiSuperSuiteModal open={false} onClose={() => {}} />);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.body.style.overflow).toBe("");
  });

  it("body 포털로 열고 스크림은 다이얼로그의 형제로 둔다", () => {
    const onClose = vi.fn();
    render(<StudioAiSuperSuiteModal open onClose={onClose} />);

    const dialog = screen.getByRole("dialog");
    expect(dialog.tagName).toBe("SECTION");
    expect(dialog.getAttribute("aria-modal")).toBe("true");
    expect(dialog.getAttribute("data-testid")).toBe("studio-ai-super-suite-modal");
    // 텍스트 입력이 많은 창이라 스튜디오 단축키가 타이핑을 삼키면 안 된다.
    expect(dialog.getAttribute("data-studio-shortcut-boundary")).toBe("true");

    const backdrop = document.querySelector('[data-studio-modal-backdrop="true"]');
    expect(backdrop).not.toBeNull();
    // 스크림이 다이얼로그 자신이면 포커스 격리가 스스로를 가둔다.
    expect(backdrop).not.toBe(dialog);
    expect(backdrop?.parentElement).toBe(dialog.parentElement);
    expect(backdrop?.getAttribute("aria-hidden")).toBe("true");
    expect(backdrop?.getAttribute("tabindex")).toBe("-1");

    // 제목은 패널 안에 있고 aria-labelledby 가 그것을 가리킨다.
    const labelledBy = dialog.getAttribute("aria-labelledby");
    expect(labelledBy).toBeTruthy();
    const title = document.getElementById(labelledBy ?? "");
    expect(title?.textContent).toContain("AI + 스마트 웹툰 제작 스위트");
    expect(dialog.contains(title)).toBe(true);
  });

  it("배경 스크롤을 잠갔다가 닫을 때 원래 값으로 되돌린다", () => {
    document.body.style.overflow = "auto";
    const { rerender } = render(<StudioAiSuperSuiteModal open onClose={() => {}} />);
    expect(document.body.style.overflow).toBe("hidden");
    expect(document.documentElement.style.overflow).toBe("hidden");

    rerender(<StudioAiSuperSuiteModal open={false} onClose={() => {}} />);
    expect(document.body.style.overflow).toBe("auto");
  });

  it("닫았다 다시 열어도 저장하지 않은 프롬프트와 활성 탭을 유지한다", () => {
    const onClose = vi.fn();
    const { rerender } = render(<StudioAiSuperSuiteModal open onClose={onClose} />);
    fireEvent.change(screen.getByLabelText("원하는 장면 아이디어 입력:"), {
      target: { value: "비 오는 골목에서 두 인물이 만나는 장면" },
    });
    fireEvent.click(screen.getByRole("tab", { name: "콘티 자동 디렉터" }));
    fireEvent.change(screen.getByLabelText("대본 / 시나리오 줄글 입력"), {
      target: { value: "주인공이 문을 연다. 멀리서 친구의 목소리가 들린다." },
    });
    fireEvent.keyDown(document, { key: "Escape" });
    expect(onClose).toHaveBeenCalledOnce();
    rerender(<StudioAiSuperSuiteModal open={false} onClose={onClose} />);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.body.style.overflow).toBe("");
    rerender(<StudioAiSuperSuiteModal open onClose={onClose} />);
    expect(screen.getByRole("tab", { name: "콘티 자동 디렉터" }).getAttribute("aria-selected")).toBe("true");
    expect((screen.getByLabelText("대본 / 시나리오 줄글 입력") as HTMLTextAreaElement).value).toBe("주인공이 문을 연다. 멀리서 친구의 목소리가 들린다.");
    fireEvent.click(screen.getAllByRole("tab")[0]);
    expect((screen.getByLabelText("원하는 장면 아이디어 입력:") as HTMLTextAreaElement).value).toBe("비 오는 골목에서 두 인물이 만나는 장면");
  });

  it("Escape 와 스크림 클릭으로 닫힌다", () => {
    const onClose = vi.fn();
    render(<StudioAiSuperSuiteModal open onClose={onClose} />);

    fireEvent.keyDown(document, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);

    fireEvent.click(document.querySelector('[data-studio-modal-backdrop="true"]') as HTMLElement);
    expect(onClose).toHaveBeenCalledTimes(2);
  });
});

describe("StudioAiSuperSuiteModal — 탭 시맨틱", () => {
  it("6개 도구를 tablist/tab 으로 노출하고 활성 탭만 tabbable 로 둔다", () => {
    render(<StudioAiSuperSuiteModal open onClose={() => {}} />);

    expect(screen.getByRole("tablist", { name: "AI와 스마트 제작 도구" })).toBeTruthy();
    const tabs = screen.getAllByRole("tab");
    expect(tabs.map((tab) => tab.textContent)).toEqual([
      "화풍 변환 툰필터",
      "AI 음영 어시스트",
      "프롬프트 증강기",
      "콘티 자동 디렉터",
      "감정-말풍선 매처",
      "4대 원라인 연출",
    ]);

    expect(tabs[0]?.getAttribute("aria-selected")).toBe("true");
    expect(tabs[0]?.tabIndex).toBe(0);
    expect(tabs.slice(1).every((tab) => tab.tabIndex === -1)).toBe(true);

    const panel = screen.getByRole("tabpanel");
    expect(tabs[0]?.getAttribute("aria-controls")).toBe(panel.id);
    expect(panel.getAttribute("aria-labelledby")).toBe(tabs[0]?.id);
  });

  it("방향키로 탭을 옮긴다", async () => {
    render(<StudioAiSuperSuiteModal open onClose={() => {}} />);
    const tabs = screen.getAllByRole("tab");

    fireEvent.keyDown(tabs[0] as HTMLElement, { key: "ArrowRight" });
    expect(screen.getAllByRole("tab")[1]?.getAttribute("aria-selected")).toBe("true");
    expect(screen.getByText("가상 광원 방향 (Light Direction)")).toBeTruthy();

    fireEvent.keyDown(screen.getAllByRole("tab")[1] as HTMLElement, { key: "End" });
    expect(screen.getAllByRole("tab")[5]?.getAttribute("aria-selected")).toBe("true");
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "4대 연출 일괄 적용" })).toBeTruthy();
    });

    fireEvent.keyDown(screen.getAllByRole("tab")[5] as HTMLElement, { key: "ArrowLeft" });
    expect(screen.getAllByRole("tab")[4]?.getAttribute("aria-selected")).toBe("true");
    expect(screen.getByText("대사 문장 입력 및 감정 테스트")).toBeTruthy();
  });
});

describe("StudioAiSuperSuiteModal — 선택 상태 저장·복원", () => {
  it("저장된 탭과 파라미터를 되살린다", () => {
    seedPrefs({
      activeTab: "shading-assist",
      styleId: "thriller-noir-grit",
      lightDirection: "backlight-rim",
      ambientLight: "cool-moon",
      genreHint: "horror",
    });

    render(<StudioAiSuperSuiteModal open onClose={() => {}} />);

    expect(screen.getAllByRole("tab")[1]?.getAttribute("aria-selected")).toBe("true");
    expect(screen.getByRole("button", { name: "☼ 역광/림" }).getAttribute("aria-pressed")).toBe(
      "true"
    );
    expect(screen.getByRole("button", { name: "달빛 쿨톤" }).getAttribute("aria-pressed")).toBe(
      "true"
    );
  });

  it("카탈로그에 없는 저장 값은 기본값으로 떨어뜨린다", () => {
    seedPrefs({
      activeTab: "retired-tab",
      styleId: "retired-style",
      lightDirection: "retired-direction",
      ambientLight: "retired-temp",
      genreHint: "retired-genre",
    });

    render(<StudioAiSuperSuiteModal open onClose={() => {}} />);

    expect(screen.getAllByRole("tab")[0]?.getAttribute("aria-selected")).toBe("true");
    expect(screen.getByText("생성형 AI 최종 합성 프롬프트")).toBeTruthy();
  });

  it("변경을 저장하면서 어시스턴트 창이 쓰는 절반은 건드리지 않는다", () => {
    seedPrefs({
      activeTab: "style-filter",
      styleId: "romance-manhwa",
      lightDirection: "top-left",
      ambientLight: "warm-dawn",
      genreHint: "",
    });

    render(<StudioAiSuperSuiteModal open onClose={() => {}} />);
    fireEvent.click(screen.getByRole("tab", { name: "AI 음영 어시스트" }));
    fireEvent.click(screen.getByRole("button", { name: "석양 골든" }));

    const saved = readPrefs();
    expect(saved.aiSuite.activeTab).toBe("shading-assist");
    expect(saved.aiSuite.ambientLight).toBe("sunset-golden");
    // 같은 저장 키의 다른 절반 — 통째로 새로 쓰면 여기가 날아간다.
    expect(saved.assistant.platformId).toBe("kakao-webtoon");
    expect(saved.assistant.croquisIntervalSec).toBe(180);
  });
});

describe("StudioAiSuperSuiteModal — 클립보드", () => {
  it("복사에 실패하면 '복사됨'이 아니라 실패를 알린다", async () => {
    // jsdom 에는 navigator.clipboard 도 document.execCommand 도 없다 = 두 경로 모두 실패.
    render(<StudioAiSuperSuiteModal open onClose={() => {}} />);

    fireEvent.click(screen.getByRole("button", { name: "포지티브 프롬프트 복사" }));
    await flush();

    expect(screen.getByText("복사 실패")).toBeTruthy();
    expect(screen.queryByText("복사됨")).toBeNull();
  });

  it("실제로 복사됐을 때만 '복사됨'을 띄운다", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(globalThis.navigator, "clipboard", {
      configurable: true,
      value: { writeText },
    });

    render(<StudioAiSuperSuiteModal open onClose={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: "네거티브 프롬프트 복사" }));
    await flush();

    expect(writeText).toHaveBeenCalledTimes(1);
    expect(String(writeText.mock.calls[0]?.[0])).toContain("bad anatomy");
    expect(screen.getByText("복사됨")).toBeTruthy();
    expect(screen.queryByText("복사 실패")).toBeNull();
  });
});

describe("StudioAiSuperSuiteModal — 입력 검증", () => {
  it("장면 아이디어가 비면 빈 프롬프트 대신 입력을 요구한다", () => {
    const onApplyPrompt = vi.fn();
    render(<StudioAiSuperSuiteModal open onClose={() => {}} onApplyPrompt={onApplyPrompt} />);

    expect(
      screen.getByRole("button", { name: "포지티브 프롬프트만 배경/캐릭터 생성기로 전송" })
    ).toBeTruthy();

    const concept = screen.getByLabelText("원하는 장면 아이디어 입력:");
    fireEvent.change(concept, { target: { value: "" } });

    expect(concept.getAttribute("aria-invalid")).toBe("true");
    expect(screen.getByText(/장면 아이디어를 2자 이상/u)).toBeTruthy();
    expect(screen.getByText("입력이 더 필요해요")).toBeTruthy();
    expect(screen.queryByText("생성형 AI 최종 합성 프롬프트")).toBeNull();
    expect(screen.queryByRole("button", { name: "포지티브 프롬프트 복사" })).toBeNull();
    expect(onApplyPrompt).not.toHaveBeenCalled();
  });

  it("대본이 비면 0컷 표를 그리지 않는다", () => {
    render(<StudioAiSuperSuiteModal open onClose={() => {}} />);
    fireEvent.click(screen.getByRole("tab", { name: "콘티 자동 디렉터" }));

    expect(screen.getByText(/자동 생성된 컷별 콘티/u)).toBeTruthy();
    fireEvent.change(screen.getByLabelText("대본 / 시나리오 줄글 입력"), {
      target: { value: "   \n  " },
    });

    expect(screen.queryByText(/자동 생성된 컷별 콘티/u)).toBeNull();
    expect(screen.getByText("입력이 더 필요해요")).toBeTruthy();
  });
});

describe("StudioAiSuperSuiteModal — 색·토큰", () => {
  it("림라이트가 꺼져 있으면 흰색을 지어내지 않는다", () => {
    render(<StudioAiSuperSuiteModal open onClose={() => {}} />);
    fireEvent.click(screen.getByRole("tab", { name: "AI 음영 어시스트" }));

    fireEvent.click(screen.getByLabelText("외곽선 림라이트 (Rim Light) 강조 활성화"));

    const rimCell = screen.getByText("림라이트 컬러").parentElement as HTMLElement;
    expect(rimCell.textContent).toContain("없음");
    expect(rimCell.querySelector("div.border-dashed")).not.toBeNull();
    expect(rimCell.querySelector('div[style*="background-color"]')).toBeNull();
  });

  it("생 팔레트 색과 하드코딩 hex 를 쓰지 않는다", () => {
    for (const src of [modalSource, directorSectionSource]) {
      expect(src).not.toMatch(
        /\b(?:emerald|rose|amber|sky|indigo|violet|zinc|neutral|stone|gray|grey|slate|red|green|blue|yellow|teal|cyan|lime|orange|fuchsia|pink|purple)-\d{2,3}\b/u
      );
      expect(src).not.toContain("#ffffff");
      expect(src).not.toContain("bg-black");
      expect(src).not.toContain("text-white");
    }
  });

  it("공용 모달 계약·프리미티브를 그대로 쓴다", () => {
    expect(modalSource).toContain('import { useStudioModalSheet } from "../workspace/useStudioModalSheet";');
    expect(modalSource).toContain("useStudioModalSheet({");
    expect(modalSource).toContain('data-studio-modal-backdrop="true"');
    expect(modalSource).toContain("createPortal(content, document.body)");
    expect(modalSource).toContain("StudioWorkbenchTabStrip");
    expect(modalSource).toContain("studioWorkbenchTabPanelProps(idPrefix, activeTab)");
    // 클립보드는 반드시 공용 훅을 지난다 — 직접 호출은 성공 여부도, 타이머 정리도 못 한다.
    expect(modalSource).toContain(
      'import { useStudioCopyFeedback } from "../workspace/use-studio-copy-feedback";'
    );
    expect(modalSource).not.toContain("navigator.clipboard");
    expect(modalSource).not.toContain("setTimeout(");
    // dvh 사이징. vh 기반 높이는 모바일 주소창에서 잘린다.
    expect(modalSource).toContain("max-h-[100dvh]");
    expect(modalSource).toContain("sm:max-h-[calc(100dvh-2rem)]");
    expect(modalSource).not.toContain("h-[88dvh]");
    expect(modalSource).toContain("overscroll-contain");
    // 두께·오프셋 없는 맨 outline 대신 공용 포커스 링.
    expect(modalSource).not.toContain("focus-visible:outline-accent");
    expect(modalSource).toContain("STUDIO_FOCUS_RING");
    expect(modalSource).toContain("STUDIO_TOUCH_TARGET");
  });

  it("animate-* 는 언제나 motion-reduce 짝을 데리고 다닌다", () => {
    const unpaired = (source: string) =>
      [...source.matchAll(/className="([^"]*animate-(?!none)[^"]*)"/gu)]
        .map((match) => match[1] ?? "")
        .filter((classes) => !classes.includes("motion-reduce:animate-none"));
    // 지금 이 창에는 움직이는 장식이 없다. 규칙이 헛돌지 않는지 짝 없는 예와 짝 있는 예로 먼저 본다.
    expect(unpaired('<i className="animate-pulse text-accent" />')).toEqual(["animate-pulse text-accent"]);
    expect(unpaired('<i className="animate-pulse motion-reduce:animate-none" />')).toEqual([]);
    expect(unpaired(modalSource)).toEqual([]);
  });
});

describe("StudioAiSuperSuiteModal — 고도화 콘티 디렉터 (그림체·스케치·스토리라인·대사)", () => {
  it("스토리라인 + 대사 추천 카드를 대본·스케치에 적용하고 컷별 대사 후보로 교체할 수 있다", async () => {
    saveStudioFalApiKey(browserStudioFalSessionStorage(), "fixture-lora-key");
    const verified = await refreshStudioLoraJob({ fetchImpl: async (url) => new Response(JSON.stringify(url.endsWith("/status") ? { status: "COMPLETED" } : { diffusers_lora_file: { url: "https://cdn.example/ktoonink.safetensors" } }), { status: 200, headers: { "Content-Type": "application/json" } }) }, "fixture-lora-key", createStudioLoraJobRecord({
          id: "lora-style-ktoon",
          characterLabel: "K-액션 먹선 작가체",
          triggerWord: "ktoonink",
          kind: "style",
          providerRequestId: "req-ktoon",
          statusUrl: null,
          responseUrl: null,
          trainingImageCount: 9,
          artistOwnershipConfirmed: true,
          styleTraits: {
            lineWeight: "bold",
            shadingMode: "cel",
            paletteMood: "vibrant",
          },
        }));
    if (!verified.ok) throw new Error(verified.error);
    saveStudioLoraJobs(browserStudioLoraJobStorage(), [verified.data.job]);

    render(<StudioAiSuperSuiteModal open onClose={() => {}} />);
    const dialog = within(screen.getByRole("dialog", { name: "AI + 스마트 웹툰 제작 스위트" }));
    fireEvent.click(dialog.getByRole("tab", { name: "콘티 자동 디렉터" }));
    const director = within(dialog.getByRole("tabpanel", { name: "콘티 자동 디렉터" }));

    const styleSelect = director.getByLabelText("주 화풍 선택") as HTMLSelectElement;
    // fal에서 학습을 마친 LoRA(https 결과 주소)는 화풍 프롬프트 프리셋과 따로 묶여 보인다.
    expect(within(styleSelect).getByRole("group", { name: "fal 학습 LoRA" }).textContent).toContain("K-액션 먹선 작가체");
    expect(within(styleSelect).getByRole("group", { name: "화풍 프롬프트 프리셋" }).textContent).toContain("K-액션 강렬 먹선 프리셋");
    fireEvent.change(styleSelect, { target: { value: "lora-style-ktoon" } });
    // 콘티는 LoRA 가중치를 불러오지 않고 트리거 워드만 넣으므로, 실제로 LoRA로 그리는 곳을 함께 안내한다.
    const trainedHint = director.getByTestId("storyboard-trained-lora-hint").textContent ?? "";
    expect(trainedHint).toContain("컷 프롬프트에 그 트리거 워드만 넣어요");
    expect(trainedHint).toContain("LoRA 파일은 불러오지 않으니");
    expect(trainedHint).toContain("'캐릭터·화풍 학습 (LoRA)'에서 '학습 모델로 생성'을 쓰세요.");

    const scriptTextarea = director.getByLabelText("대본 / 시나리오 줄글 입력") as HTMLTextAreaElement;
    const beforeScene = scriptTextarea.value;
    fireEvent.click(director.getByRole("button", { name: "이 장면을 대본 끝에 추가" }));
    expect(scriptTextarea.value.startsWith(`${beforeScene}\n`)).toBe(true);
    expect(scriptTextarea.value.slice(beforeScene.length)).toContain("주인공:");

    expect(director.getByTestId("cut-prompt-1").textContent).toContain("ktoonink, artist style (K-액션 먹선 작가체)");
    // 말풍선 자리 비율을 "번역 안전율"이라고 부르던 표시는 없앴다.
    expect(director.queryByText(/번역 말풍선 안전율/u)).toBeNull();

    // 대본이 비면 컷도 없다. 구도를 고르고 장면을 적어 추가하면 그 구도로 한 컷이 생긴다.
    fireEvent.change(scriptTextarea, { target: { value: "   " } });
    fireEvent.click(within(director.getByRole("group", { name: "컷 구도" })).getByRole("button", { name: /^대각선 액션 동세/u }));
    expect(director.queryByText(/자동 생성된 컷별 콘티/u)).toBeNull();
    fireEvent.change(director.getByRole("textbox", { name: "그릴 장면 메모" }), { target: { value: "골목을 달리는 민지" } });
    fireEvent.click(director.getByRole("button", { name: "메모를 대본 끝에 컷으로 추가" }));
    expect(scriptTextarea.value).toBe("골목을 달리는 민지 [풀 샷, 더치 앵글]");
    expect(director.getByText(/자동 생성된 컷별 콘티 \(1개 컷\)/u)).toBeTruthy();
    act(() => { saveStudioFalApiKey(browserStudioFalSessionStorage(), "other-fixture-account"); });
    expect(Array.from(styleSelect.options).some((option) => option.value === "lora-style-ktoon")).toBe(false);
    act(() => { saveStudioFalApiKey(browserStudioFalSessionStorage(), "fixture-lora-key"); });
    expect(Array.from(styleSelect.options).some((option) => option.value === "lora-style-ktoon")).toBe(true);
  });

  it("키 없이도 로컬 규칙 콘티·화풍 프롬프트 요약·보조 화풍 가중치·단계별 예시 장면·대사 추천이 동작하고 근거 없는 점수는 없다", () => {
    render(<StudioAiSuperSuiteModal open onClose={() => {}} />);
    const dialog = within(screen.getByRole("dialog", { name: "AI + 스마트 웹툰 제작 스위트" }));
    fireEvent.click(dialog.getByRole("tab", { name: "콘티 자동 디렉터" }));
    const director = within(dialog.getByRole("tabpanel", { name: "콘티 자동 디렉터" }));

    expect(director.getByTestId("storyboard-ai-engine-mode-badge").textContent).toBe("로컬 규칙 콘티 (모델 호출 없음)");
    fireEvent.change(director.getByRole("combobox", { name: "주 화풍 선택" }), { target: { value: "preset-k-romance-fine" } });
    const dnaSummary = director.getByTestId("artist-style-dna-summary").textContent ?? "";
    expect(dnaSummary).toContain("화풍 프롬프트 요약:");
    expect(dnaSummary).not.toMatch(/권장 LoRA|CFG/u);
    expect(director.queryByTestId("storyboard-style-consistency-badge")).toBeNull();
    expect(director.queryByText(/화풍 일관성 \d+점/u)).toBeNull();
    // 학습한 LoRA가 없으면(프롬프트 프리셋만 고르면) 트리거 워드 안내를 띄우지 않는다.
    expect(director.queryByTestId("storyboard-trained-lora-hint")).toBeNull();

    const secondarySelect = director.getByRole("combobox", { name: "보조 화풍 선택" }) as HTMLSelectElement;
    fireEvent.change(secondarySelect, { target: { value: "preset-k-noir-thriller" } });
    expect(director.getByTestId("artist-style-dna-summary").textContent).toContain("프롬프트 가중치 7:3 (");

    const scriptTextarea = director.getByRole("textbox", { name: "대본 / 시나리오 줄글 입력" }) as HTMLTextAreaElement;
    const beforeScenes = scriptTextarea.value;
    const stages = within(director.getByRole("group", { name: "이야기 단계" }));
    for (const stage of ["도입", "갈등 심화", "선택과 대결", "마무리 훅"]) {
      fireEvent.click(stages.getByRole("button", { name: stage }));
      fireEvent.click(director.getByRole("button", { name: "이 장면을 대본 끝에 추가" }));
    }
    // 단계마다 메모 한 줄, 장면 한 줄, 대사 두 줄이 붙는다.
    expect(scriptTextarea.value.slice(beforeScenes.length).trim().split("\n")).toHaveLength(16);

    const firstCut = director.getByText("컷 #1", { exact: true }).closest("li");
    if (!firstCut) throw new Error("대사 추천을 펼칠 첫 번째 컷이 없습니다.");
    const expandButtons = within(firstCut).getAllByRole("button", { name: "이 컷 추천 대사·나레이션 보기" });
    fireEvent.click(expandButtons[0]!);
    expect(within(firstCut).getAllByRole("button", { name: "이 대사로 반영" }).length).toBeGreaterThan(0);
    // 번역은 "대사 번역" 칸에서 단추를 눌러야 받는다. 누르기 전에는 번역문처럼 보이는 글이 없다.
    expect(director.getByRole("region", { name: "대사 번역" })).toBeTruthy();
    expect(firstCut.textContent).not.toMatch(/\bEN\b|turning back|後戻り/u);

    expect(director.getByTestId("studio-webtoon-master-pipeline-card")).toBeTruthy();
    const master = within(director.getByRole("region", { name: "웹툰 제작 보조 도구" }));
    fireEvent.click(within(master.getByRole("group", { name: "예시 대사 말투" })).getByRole("button", { name: "로판·사극 귀족 (격식체)" }));
    fireEvent.click(master.getByRole("button", { name: "예시 대사를 대본 끝에 추가" }));
    expect(scriptTextarea.value).toContain("가문의 이름으로 끝까지 책임을 묻겠습니다");

    // 예시 대본은 쓰던 대본을 지우지 않고 그 뒤에 붙는다.
    const beforeSample = scriptTextarea.value;
    fireEvent.click(master.getByRole("button", { name: "예시 대본을 끝에 추가" }));
    expect(scriptTextarea.value.startsWith(`${beforeSample}\n`)).toBe(true);
    expect(scriptTextarea.value.split("\n").length).toBeGreaterThanOrEqual(beforeSample.split("\n").length + 4);
  });

  it("단추가 대본을 바꿔도 쓰던 대본을 되돌릴 수 있고, 탭을 옮기거나 창을 닫았다 열어도 이어진다", () => {
    const authored = "민지: 약속은 지켜.\n준호: 늦었어.";
    const view = render(<StudioAiSuperSuiteModal open onClose={() => {}} />);
    const openDirector = () => {
      const dialog = within(screen.getByRole("dialog", { name: "AI + 스마트 웹툰 제작 스위트" }));
      fireEvent.click(dialog.getByRole("tab", { name: "콘티 자동 디렉터" }));
      return within(dialog.getByRole("tabpanel", { name: "콘티 자동 디렉터" }));
    };
    const script = () => screen.getByRole("textbox", { name: "대본 / 시나리오 줄글 입력" }) as HTMLTextAreaElement;

    let director = openDirector();
    fireEvent.change(script(), { target: { value: authored } });
    fireEvent.click(director.getByRole("button", { name: "이 장면을 대본 끝에 추가" }));
    expect(script().value.startsWith(`${authored}\n`)).toBe(true);
    expect(director.getByTestId("studio-script-history-bar").textContent).toContain("대본에 4줄을 넣었어요.");

    fireEvent.click(screen.getByRole("tab", { name: "감정-말풍선 매처" }));
    view.rerender(<StudioAiSuperSuiteModal open={false} onClose={() => {}} />);
    view.rerender(<StudioAiSuperSuiteModal open onClose={() => {}} />);
    director = openDirector();
    fireEvent.click(director.getByTestId("script-undo-btn"));
    expect(script().value).toBe(authored);

    // 이야기 편집기의 컷을 대본에 넣은 뒤에도 되돌릴 수 있다.
    fireEvent.click(director.getByTestId("tg-apply-split-cuts-to-storyboard-btn"));
    expect(script().value).not.toBe(authored);
    fireEvent.click(director.getByTestId("script-undo-btn"));
    expect(script().value).toBe(authored);
  });

  it("4대 원라인 연출 탭을 지연 로딩하고 일괄 적용 시 onApplyDirectorBundle 로 컷 연출 번들을 전달한다", async () => {
    const onApplyDirectorBundle = vi.fn();
    render(<StudioAiSuperSuiteModal open onClose={() => {}} onApplyDirectorBundle={onApplyDirectorBundle} />);

    const dialog = within(screen.getByRole("dialog", { name: "AI + 스마트 웹툰 제작 스위트" }));
    fireEvent.click(dialog.getByRole("tab", { name: "4대 원라인 연출" }));

    const panel = within(dialog.getByRole("tabpanel", { name: "4대 원라인 연출" }));
    const applyAllButton = await panel.findByRole("button", { name: "4대 연출 일괄 적용" });
    fireEvent.click(applyAllButton);

    await waitFor(() => {
      expect(onApplyDirectorBundle).toHaveBeenCalledTimes(1);
    });
    const [view, session] = onApplyDirectorBundle.mock.calls[0] ?? [];
    expect(session?.status).toBe("applied");
    expect(Array.isArray(view?.balloon?.proposal?.balloons)).toBe(true);
    expect(view.balloon.proposal.balloons.length).toBeGreaterThan(0);

    const slotButtons = panel.getAllByRole("button", { name: "적용" });
    expect(slotButtons.length).toBeGreaterThan(0);
    fireEvent.click(slotButtons[0]!);
    await waitFor(() => {
      expect(onApplyDirectorBundle).toHaveBeenCalledTimes(2);
    });
  });
});




