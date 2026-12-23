// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { StudioProjectFeatureSuitePanel } from "./StudioProjectFeatureSuitePanel";

beforeEach(() => {
  window.localStorage.clear();
});

afterEach(() => {
  cleanup();
  window.localStorage.clear();
});

describe("StudioProjectFeatureSuitePanel", () => {
  it("edits and persists storyboard beats from the Story project view", async () => {
    render(
      <StudioProjectFeatureSuitePanel
        projectId="project-story"
        section="story"
        view="script"
        locale="ko"
      />,
    );

    await screen.findByRole("heading", { name: "컷 계획" });
    fireEvent.change(screen.getByPlaceholderText("장면에서 일어나는 핵심 사건"), {
      target: { value: "새로운 장면을 발견한다" },
    });
    fireEvent.change(screen.getByPlaceholderText("선택 사항: 주요 대사"), {
      target: { value: "여기였구나." },
    });
    fireEvent.click(screen.getByRole("button", { name: "추가" }));

    expect(await screen.findByText("새로운 장면을 발견한다")).toBeTruthy();
    expect(window.localStorage.length).toBeGreaterThan(0);
  });

  it("exposes the connected 3D and voice workflows in the render view", async () => {
    render(
      <StudioProjectFeatureSuitePanel
        projectId="project-render"
        section="production"
        view="renders"
        locale="ko"
      />,
    );

    await screen.findByRole("heading", { name: "3D 나눠 뽑기" });
    expect(screen.getByRole("heading", { name: "대사와 움직임" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "color" })).toBeTruthy();
    expect(screen.getByLabelText("대표 대사")).toBeTruthy();
  });

  it("requires confirmation only for external automation steps", async () => {
    render(
      <StudioProjectFeatureSuitePanel
        projectId="project-automation"
        section="settings"
        view="automation"
        locale="ko"
      />,
    );

    await screen.findByRole("heading", { name: "자동으로 할 일" });
    const allow = screen.getByRole("button", { name: "이 단계 허용" });
    fireEvent.click(allow);

    await waitFor(() => {
      expect(screen.queryByRole("button", { name: "이 단계 허용" })).toBeNull();
      expect(screen.getByRole("button", { name: "허용 취소" })).toBeTruthy();
    });
  });

  it("소재 화면에서는 템플릿 입력을 접어 두고, 펼치면 제목을 고치고 검사 결과를 본다", async () => {
    render(<StudioProjectFeatureSuitePanel projectId="project-assets" section="assets" view="project" locale="ko" />);
    const input = await screen.findByLabelText<HTMLInputElement>("작품 제목");
    const fold = input.closest("details");
    expect(fold?.open).toBe(false);
    expect(fold?.querySelector("summary strong")?.textContent).toBe("템플릿");
    fireEvent.click(fold!.querySelector("summary")!);
    expect(fold?.open).toBe(true);
    expect(fold?.contains(screen.getByRole("group", { name: "검사 결과" }))).toBe(true);
    fireEvent.change(input, { target: { value: "바뀐 제목" } });
    await waitFor(() => expect(screen.getByLabelText<HTMLInputElement>("작품 제목").value).toBe("바뀐 제목"));
  });
});
