// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";
import { CreateStartLearningTools } from "./CreateStartLearningTools";
import { StudioLocalizationPanel } from "./StudioLocalizationPanel";

beforeEach(() => {
  useI18n.setState({ lang: "ko" });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  window.localStorage.clear();
});

function expand(summary: HTMLElement) {
  const details = summary.closest("details");
  if (!details) throw new Error("도구의 펼침 영역을 찾을 수 없어요.");
  fireEvent.click(summary);
  fireEvent(details, new Event("toggle"));
  return within(details);
}

it("콘티 미리보기를 열면 예시 여섯 컷을 분석하고 새 언어로 갱신한다", async () => {
  const preview = (locale: "ko" | "en") => (
    <MemoryRouter><CreateStartLearningTools locale={locale}>제작 순서</CreateStartLearningTools></MemoryRouter>
  );
  const view = render(preview("ko"));
  const chart = /회차 컷별 감정/u;
  expect(screen.queryByRole("img", { name: chart, hidden: true })).toBeNull();
  const tools = expand(screen.getByText("콘티 미리보기"));
  expect(await tools.findByRole("img", { name: chart }, { timeout: 10_000 })).toBeTruthy();
  expect(tools.getByText(/총 6컷/u)).toBeTruthy();
  view.rerender(preview("en"));
  expect(tools.getByRole("img", { name: /Per-cut emotion/u })).toBeTruthy();
  expect(tools.getByText(/6 cuts ·/u)).toBeTruthy();
});

it("대사 점검을 열면 받아쓰기와 세 검사를 함께 보여주고 추가한 대사도 점검한다", async () => {
  // 캔버스가 없는 환경에서도 글자 수 기반 점검으로 돌아와야 한다.
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
  render(<StudioLocalizationPanel projectId="localization-dialogue-checks" />);
  const mic = "원문 음성 받아쓰기 입력";
  expect(screen.queryByText(mic)).toBeNull();
  const tools = expand(screen.getByText(/대사 말풍선 핏 · 번역 길이 예산/u));
  expect(await tools.findByText(mic, {}, { timeout: 10_000 })).toBeTruthy();
  expect(tools.getByText(/검사한 말풍선 0개/u)).toBeTruthy();
  expect(tools.getByRole("list", { name: "언어별 예상 길이" })).toBeTruthy();
  expect(tools.getByText(/아직 대사가 없어요/u)).toBeTruthy();
  fireEvent.change(screen.getByLabelText("새 원문"), { target: { value: "같이 가자!" } });
  fireEvent.click(screen.getByRole("button", { name: "추가" }));
  expect(tools.getByText(/검사한 말풍선 1개 모두 지금 크기에/u)).toBeTruthy();
  expect(tools.getByText(/검사한 말풍선 1개 모두 번역 예상 길이로도/u)).toBeTruthy();
  expect(tools.getByText(/^반말/u).closest("details")?.textContent).toContain("같이 가자!");
});
