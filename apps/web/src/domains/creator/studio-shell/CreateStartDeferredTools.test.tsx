// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";
import { CreateStartGrandAtelierSection } from "./CreateStartGrandAtelierSection";
import { CreateStartLearningTools } from "./CreateStartLearningTools";

vi.mock("@/shared/components/site-experience/WorkflowIllustration", () => ({
  WorkflowIllustration: () => <span aria-hidden="true" />,
}));
vi.mock("./StudioStageHandoffBar", () => ({ StudioStageHandoffBar: () => null }));
vi.mock("./beginner-quickstart/BeginnerInstantComicWizard", () => ({
  BeginnerInstantComicWizard: () => null,
}));
vi.mock("./StudioInteractiveMotionStage", () => ({
  StudioInteractiveMotionStage: ({ active }: { readonly active: boolean }) => <input aria-label="모션 예시 메모" data-active={active} defaultValue="" />,
}));
vi.mock("../pro-drawing-ppt-suite/StudioPptProDrawingPanel", () => ({
  StudioPptProDrawingPanel: () => <input aria-label="고급 도구 입력" defaultValue="" />,
}));

beforeEach(() => {
  window.localStorage.clear();
  useI18n.setState({ lang: "ko" });
});
afterEach(cleanup);

describe("CreateStart의 지연 도구 상태 보존", () => {
  it("규격 그림과 생성 주소가 같은 폭·높이를 쓰며 해상도·팀 선택과 작성값을 접어도 보존한다", () => {
    render(<MemoryRouter><CreateStartGrandAtelierSection storyHref="/create?intent=my-story&idea=keep#notes" /></MemoryRouter>);
    const details = screen.getByTestId("create-pro-tools-disclosure");
    if (!(details instanceof HTMLDetailsElement)) throw new Error("직접 규격 펼침이 없습니다.");
    const summary = details.querySelector(":scope > summary");
    if (!(summary instanceof HTMLElement)) throw new Error("직접 규격 제목이 없습니다.");
    fireEvent.click(summary);
    fireEvent(details, new Event("toggle"));
    const builder = within(screen.getByTestId("create-inline-spec-builder"));
    const width = builder.getByLabelText("캔버스 가로 폭 픽셀");
    const height = builder.getByLabelText("캔버스 세로 높이 픽셀");
    fireEvent.change(width, { target: { value: "1080" } });
    fireEvent.change(height, { target: { value: "1920" } });
    fireEvent.click(builder.getByRole("button", { name: /해상도/ }));
    fireEvent.click(builder.getByRole("button", { name: /팀 공동작업/ }));
    const preview = builder.getByTestId("create-inline-spec-preview");
    const rectangle = preview.querySelector("rect");
    if (!rectangle) throw new Error("원고 비율 미리보기가 없습니다.");
    expect(Number(rectangle.getAttribute("width")) / Number(rectangle.getAttribute("height"))).toBeCloseTo(1080 / 1920);
    expect(builder.getByLabelText("만들 원고 규격").textContent).toBe("1080 × 1920 px");
    expect(builder.getByTestId("create-inline-spec-submit").getAttribute("href"))
      .toBe("/studio/new?lane=blank&width=1080&height=1920&dpi=350");
    summary.focus();
    fireEvent.click(summary);
    fireEvent(details, new Event("toggle"));
    expect(details.open).toBe(false);
    expect(document.activeElement).toBe(summary);
    fireEvent.click(summary);
    fireEvent(details, new Event("toggle"));
    expect(builder.getByLabelText("캔버스 가로 폭 픽셀")).toBe(width);
    expect(builder.getByDisplayValue("1920")).toBe(height);
    expect(builder.getByRole("button", { name: /해상도/ }).getAttribute("aria-pressed")).toBe("true");
    expect(builder.getByRole("button", { name: /팀 공동작업/ }).getAttribute("aria-pressed")).toBe("false");
    expect(builder.getByTestId("create-inline-spec-submit").getAttribute("href"))
      .toBe("/studio/new?lane=blank&width=1080&height=1920&dpi=350");
  });

  it("범위를 벗어난 숫자는 기존 생성 한도와 동일하게 시각화하고 이야기의 query·hash도 유지한다", () => {
    render(<MemoryRouter><CreateStartGrandAtelierSection storyHref="/create?intent=my-story&idea=keep#notes" /></MemoryRouter>);
    const details = screen.getByTestId("create-pro-tools-disclosure");
    const summary = details.querySelector(":scope > summary");
    if (!summary) throw new Error("직접 규격 제목이 없습니다.");
    fireEvent.click(summary);
    fireEvent(details, new Event("toggle"));
    fireEvent.change(screen.getByLabelText("캔버스 가로 폭 픽셀"), { target: { value: "9000" } });
    fireEvent.change(screen.getByLabelText("캔버스 세로 높이 픽셀"), { target: { value: "0" } });
    const preview = screen.getByTestId("create-inline-spec-preview");
    expect(preview.getAttribute("data-create-canvas-width")).toBe("8000");
    expect(preview.getAttribute("data-create-canvas-height")).toBe("320");
    expect(screen.getByTestId("create-inline-spec-submit").getAttribute("href"))
      .toBe("/studio/new?lane=blank&width=8000&height=320&dpi=300&collab=team");
    expect(screen.getByRole("link", { name: /이야기 정리하기/ }).getAttribute("href"))
      .toBe("/create?intent=my-story&idea=keep#notes");
    const presets = within(screen.getByTestId("create-grand-atelier-presets"));
    const vertical = presets.getByRole("link", { name: /세로 웹툰.*이 규격으로 만들기/ });
    expect(vertical.querySelector("svg rect")).not.toBeNull();
    expect(vertical.getAttribute("href")).toBe("/studio/new?lane=blank&preset=webtoon-standard&width=800&height=12800&dpi=300");
    expect(presets.getByRole("link", { name: /4컷 만화.*4컷 규격으로 만들기/ }).getAttribute("href"))
      .toBe("/studio/new?lane=blank&preset=instatoon-square&width=1080&height=1080&dpi=300");
    expect(presets.getByRole("link", { name: /가로 스케치.*가로 스케치 열기/ }).getAttribute("href"))
      .toBe("/studio/new?kind=illustration&template=quick-sketch");
  });

  it("모션 예시는 처음 요청할 때 마운트하고 접고 다시 열어도 같은 상태를 유지한다", async () => {
    const view = render(<MemoryRouter><CreateStartLearningTools locale="ko"><p>제작 흐름</p></CreateStartLearningTools></MemoryRouter>);
    const details = screen.getByTestId("create-motion-disclosure");
    if (!(details instanceof HTMLDetailsElement)) throw new Error("모션 예시 펼침이 없습니다.");
    const summary = details.querySelector(":scope > summary");
    if (!summary) throw new Error("모션 예시 제목이 없습니다.");
    expect(screen.queryByLabelText("모션 예시 메모")).toBeNull();
    fireEvent.click(summary);
    fireEvent(details, new Event("toggle"));
    const input = await screen.findByLabelText("모션 예시 메모");
    fireEvent.change(input, { target: { value: "선택한 장면" } });
    expect(input.getAttribute("data-active")).toBe("true");
    fireEvent.click(summary);
    fireEvent(details, new Event("toggle"));
    expect(details.open).toBe(false);
    expect(input.getAttribute("data-active")).toBe("false");
    expect(screen.getByLabelText("모션 예시 메모")).toBe(input);
    fireEvent.click(summary);
    fireEvent(details, new Event("toggle"));
    expect(details.open).toBe(true);
    expect(screen.getByDisplayValue("선택한 장면")).toBe(input);
    expect(input.getAttribute("data-active")).toBe("true");
    view.rerender(<MemoryRouter><CreateStartLearningTools locale="ko" active={false}><p>제작 흐름</p></CreateStartLearningTools></MemoryRouter>);
    expect(screen.getByDisplayValue("선택한 장면")).toBe(input);
    expect(input.getAttribute("data-active")).toBe("false");
    view.rerender(<MemoryRouter><CreateStartLearningTools locale="ko" active><p>제작 흐름</p></CreateStartLearningTools></MemoryRouter>);
    expect(screen.getByDisplayValue("선택한 장면")).toBe(input);
    expect(input.getAttribute("data-active")).toBe("true");
  });

  it("고급 도구의 접근성 대상은 항상 존재하고 숨겨도 작성 내용을 초기화하지 않는다", async () => {
    render(<MemoryRouter><CreateStartGrandAtelierSection storyHref="/create?intent=my-story" /></MemoryRouter>);
    const button = screen.getByRole("button", { name: "고급 도구 더 보기" });
    const targetId = button.getAttribute("aria-controls");
    if (!targetId) throw new Error("고급 도구 연결 대상이 없습니다.");
    const panel = document.getElementById(targetId);
    expect(panel?.hidden).toBe(true);
    expect(button.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByLabelText("고급 도구 입력")).toBeNull();
    fireEvent.click(button);
    const input = await screen.findByLabelText("고급 도구 입력");
    fireEvent.change(input, { target: { value: "도구를 옮겨도 남는 내용" } });
    fireEvent.click(button);
    expect(panel?.hidden).toBe(true);
    expect(button.getAttribute("aria-expanded")).toBe("false");
    expect(screen.getByLabelText("고급 도구 입력")).toBe(input);
    fireEvent.click(button);
    expect(panel?.hidden).toBe(false);
    expect(button.getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByDisplayValue("도구를 옮겨도 남는 내용")).toBe(input);
  });
});
