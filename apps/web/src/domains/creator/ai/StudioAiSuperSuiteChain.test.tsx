// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { StudioAiStoryboardDirector } from "./studio-ai-storyboard-director";
import { formatStoryboardDirectionMarkdown } from "./studio-ai-super-suite-chain";
import { StudioAiSuperSuiteModal } from "./StudioAiSuperSuiteModal";

beforeEach(() => {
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

describe("StudioAiSuperSuiteModal — 크로스 탭 창작 체인 & 말풍선 핑퐁 시퀀스 & 콘티 연출표", () => {
  it("프롬프트 증강 -> 화풍 툰필터 -> 콘티 자동 디렉터 -> 감정 말풍선 핑퐁 시퀀스 간 문맥을 끊김 없이 릴레이한다", () => {
    render(<StudioAiSuperSuiteModal open onClose={() => {}} />);
    const dialog = within(screen.getByRole("dialog", { name: "AI + 스마트 웹툰 제작 스위트" }));

    // 1. 프롬프트 증강기 탭에서 화풍 툰필터로 증강 프롬프트 전달
    fireEvent.click(dialog.getByRole("tab", { name: "프롬프트 증강기" }));
    fireEvent.change(dialog.getByLabelText("자연어 아이디어 입력"), {
      target: { value: "달빛 아래 지붕 위를 달리는 그림자 자객" },
    });
    fireEvent.click(dialog.getByTestId("chain-enhancer-to-style"));

    expect(dialog.getByRole("tab", { name: "화풍 변환 툰필터" }).getAttribute("aria-selected")).toBe("true");
    expect(dialog.getByTestId("super-suite-relay-status").textContent).toContain("화풍 변환 툰필터로 전달");
    const styleConceptInput = dialog.getByLabelText("원하는 장면 아이디어 입력:") as HTMLInputElement;
    expect(styleConceptInput.value).toContain("달빛 아래 지붕 위를 달리는 그림자 자객");

    // 2. 콘티 자동 디렉터 탭의 컷 #1 대사를 감정 말풍선 매처로 원클릭 전송
    fireEvent.click(dialog.getByRole("tab", { name: "콘티 자동 디렉터" }));
    expect(dialog.getByTestId("studio-conti-sheet-export-bar")).toBeTruthy();
    fireEvent.click(dialog.getByTestId("cut-to-emotion-1"));

    expect(dialog.getByRole("tab", { name: "감정-말풍선 매처" }).getAttribute("aria-selected")).toBe("true");
    const singleDialogueInput = dialog.getByLabelText("대사 문장 입력 및 감정 테스트") as HTMLInputElement;
    expect(singleDialogueInput.value).toContain("드디어 찾았다");

    // 3. 감정 프리셋 적용 및 다중 말풍선 핑퐁 시퀀스 시뮬레이터에서 콘티 대본으로 역전송
    fireEvent.click(dialog.getByTestId("emotion-preset-shock"));
    expect(singleDialogueInput.value).toContain("설마");

    const seqLab = within(dialog.getByTestId("emotion-balloon-sequence-lab"));
    expect(seqLab.getByText(/총 3말풍선/u)).toBeTruthy();
    fireEvent.click(seqLab.getByTestId("send-dialogue-sequence-to-conti-btn"));

    expect(dialog.getByRole("tab", { name: "콘티 자동 디렉터" }).getAttribute("aria-selected")).toBe("true");
    const scriptTextarea = dialog.getByLabelText("대본 / 시나리오 줄글 입력") as HTMLTextAreaElement;
    expect(scriptTextarea.value).toContain("그 봉인을 직접 풀겠다는 거야");
  });

  it("formatStoryboardDirectionMarkdown 과 전체 콘티 연출표 복사가 컷별 샷·여백·프롬프트를 마크다운으로 직렬화한다", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(globalThis.navigator, "clipboard", {
      configurable: true,
      value: { writeText },
    });

    const director = new StudioAiStoryboardDirector();
    const result = director.direct(
      '주인공이 성벽 위에서 "드디어 찾았다!"라고 외친다.\n거대한 마수가 어둠 속에서 포효한다.',
    );
    const md = formatStoryboardDirectionMarkdown(result, "판타지");
    expect(md).toContain("# 웹툰 세로 스크롤 콘티 연출표 (판타지)");
    expect(md).toContain("## 컷 #1");
    expect(md).toContain('대사: "드디어 찾았다!"');
    expect(md).toContain("하단 스크롤 호흡 여백:");

    render(<StudioAiSuperSuiteModal open onClose={() => {}} />);
    const dialog = within(screen.getByRole("dialog", { name: "AI + 스마트 웹툰 제작 스위트" }));
    fireEvent.click(dialog.getByRole("tab", { name: "콘티 자동 디렉터" }));

    const exportBar = within(dialog.getByTestId("studio-conti-sheet-export-bar"));
    fireEvent.click(exportBar.getByRole("button", { name: "전체 콘티 연출표 복사" }));
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(writeText).toHaveBeenCalledTimes(1);
    expect(String(writeText.mock.calls[0]?.[0])).toContain("# 웹툰 세로 스크롤 콘티 연출표");
  });
});
