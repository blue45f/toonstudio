// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { EPISODE_CHECK_REPLIES, EPISODE_SCRIPT } from "./assist/__fixtures__/episode-check-replies";
import { StudioWebtoonProductionAssistPanel } from "./StudioWebtoonProductionAssistPanel";

import { assistParse } from "@/shared/ai/assist/assist-transport";
import { useI18n } from "@/shared/lib/i18n";

vi.mock("@/shared/ai/assist/assist-transport", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/shared/ai/assist/assist-transport")>()),
  assistParse: vi.fn(),
}));

const parseMock = vi.mocked(assistParse);

const PANEL_PROPS = {
  scriptInput: EPISODE_SCRIPT,
  storyGenre: "로맨스판타지",
  coreConflict: "황실 기사단과 마탑의 대립",
  targetLocale: "ko",
  artistLabel: "네오 잉크",
  triggerWord: "neo_ink_style",
} as const;

const checks = () => within(screen.getByTestId("studio-webtoon-episodic-doctor-panel"));

async function runCheck(name: RegExp, reply: unknown) {
  fireEvent.click(checks().getByRole("tab", { name }));
  parseMock.mockResolvedValueOnce({
    message: { model: "claude-haiku-5-5", usage: { input_tokens: 900, output_tokens: 300 } },
    parsed: reply,
  } as never);
  await act(async () => { fireEvent.click(checks().getByRole("button", { name: /점검하기$/u })); });
}

describe("StudioWebtoonProductionAssistPanel", () => {
  beforeEach(() => {
    parseMock.mockReset();
    useI18n.setState({ lang: "ko" });
  });
  afterEach(cleanup);

  it("재 본 적 없는 점수와 경쟁 서비스 비교, AI 결과처럼 보이는 진단을 보이지 않는다", () => {
    render(<StudioWebtoonProductionAssistPanel {...PANEL_PROPS} onApplyScript={vi.fn()} />);

    const text = screen.getByTestId("studio-webtoon-production-assist-panel").textContent;
    expect(text).not.toMatch(/달성도|벤치마크|경쟁사|젠버스|페뷸레이터|다쉬툰|라마젠|클립스튜디오/u);
    expect(text).not.toMatch(/읽기 편함|데드존|S-curve|준수도|연속성 점수|원천 차단/u);
    // 개발용 함수 이름도 작가에게 보이지 않는다.
    expect(text).not.toMatch(/\b(?:build|run|analyze|audit|choreograph|decompose)[A-Z]\w+/u);
  });

  it("영어 화면에서는 제목을 영어로 보여 준다", () => {
    useI18n.setState({ lang: "en" });
    render(<StudioWebtoonProductionAssistPanel {...PANEL_PROPS} onApplyScript={vi.fn()} />);
    const header = screen.getByTestId("production-assist-header").textContent;
    expect(header).toContain("AI tools that read your script");
    expect(header).not.toMatch(/[가-힣]/u);
  });

  it("받은 연출은 대본의 그 컷에, 할 일은 대본 끝의 메모로 넣는다", async () => {
    const onApplyScript = vi.fn();
    render(<StudioWebtoonProductionAssistPanel {...PANEL_PROPS} onApplyScript={onApplyScript} />);

    await runCheck(/^샷과 앵글/u, EPISODE_CHECK_REPLIES.shots);
    fireEvent.click(checks().getByRole("button", { name: /이 컷에 넣기$/u }));
    const cuts = EPISODE_SCRIPT.split("\n");
    expect(onApplyScript).toHaveBeenLastCalledWith([cuts[0], `${cuts[1]} [클로즈업, 로우 앵글]`, ...cuts.slice(2)].join("\n"));

    await runCheck(/^날씨와 시간/u, EPISODE_CHECK_REPLIES["weather-time"]);
    fireEvent.click(checks().getAllByRole("button", { name: /메모로 넣기$/u })[0]!);
    const { cutNumber, stageLineKo } = EPISODE_CHECK_REPLIES["weather-time"].items[0]!;
    expect(onApplyScript).toHaveBeenLastCalledWith(`${EPISODE_SCRIPT}\n※ [컷 ${cutNumber}] ${stageLineKo}`);
  });

  it("대본과 함께 작가가 고른 장르, 갈등, 화풍을 보낸다", async () => {
    render(<StudioWebtoonProductionAssistPanel {...PANEL_PROPS} onApplyScript={vi.fn()} />);
    await runCheck(/^복선/u, EPISODE_CHECK_REPLIES.foreshadow);
    const request = JSON.stringify(parseMock.mock.calls[0]![1]);
    for (const given of [EPISODE_SCRIPT.split("\n")[0]!, "로맨스판타지", "황실 기사단과 마탑의 대립", "네오 잉크"]) expect(request).toContain(given);
  });
});
