// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { updateStudioProjectFeatureSuite } from "../project/project-feature-suite-store";
import { defaultStudioTemplateValues, studioTemplateById } from "../project/template-catalog";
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

  it("작품을 읽지 않은 점수와 계획을 점검 결과처럼 보이지 않는다", async () => {
    // 새 작품에서도 «100점», 순수익, 지어낸 방의 분리 출력이 나오던 화면들이다.
    for (const [section, view] of [
      ["overview", "activity"],
      ["export", "analytics"],
      ["production", "documents"],
      ["production", "pipeline"],
      ["production", "renders"],
      ["settings", "automation"],
    ] as const) {
      const { container, unmount } = render(
        <StudioProjectFeatureSuitePanel projectId="project-new" section={section} view={view} locale="ko" />,
      );
      await act(async () => {});
      expect(container.textContent, `${section}/${view}`).not.toMatch(
        /공개 결과|완독|순수익|읽기 편한가|품질 점수|이제 정말 시작해야 해|3D 나눠 뽑기|대사와 움직임|대표 대사|자동으로 할 일|이 단계 허용/u,
      );
      unmount();
    }
  });

  it("고른 템플릿이 없으면 지어낸 제목이나 발표 검사를 보이지 않는다", async () => {
    const { container } = render(
      <StudioProjectFeatureSuitePanel projectId="project-assets" section="assets" view="project" locale="ko" />,
    );
    await act(async () => {});
    expect(container.textContent).toBe("");
  });

  it("고른 템플릿은 이름과 검사 결과를 보이고 제목을 고쳐도 사라지지 않는다", async () => {
    const template = studioTemplateById("webtoon-four-panel")!;
    updateStudioProjectFeatureSuite(window.localStorage, "project-four", (current) => ({
      ...current,
      design: { ...current.design, template: template.definition, values: defaultStudioTemplateValues(template) },
    }));
    render(<StudioProjectFeatureSuitePanel projectId="project-four" section="assets" view="project" locale="ko" />);
    const input = await screen.findByLabelText<HTMLInputElement>("작품 제목");
    const fold = input.closest("details");
    expect(fold?.open).toBe(false);
    expect(fold?.querySelector("summary strong")?.textContent).toBe("템플릿");
    fireEvent.click(fold!.querySelector("summary")!);
    expect(fold?.open).toBe(true);
    expect(fold?.textContent).toContain("4컷·컷툰");
    const checks = screen.getByRole("group", { name: "검사 결과" });
    expect(fold?.contains(checks)).toBe(true);
    expect(checks.textContent).not.toMatch(/발표|권장 배치/u);
    fireEvent.change(input, { target: { value: "바뀐 제목" } });
    await waitFor(() => expect(screen.getByLabelText<HTMLInputElement>("작품 제목").value).toBe("바뀐 제목"));
  });

  it("제목 칸이 없는 템플릿에는 쓸 수 없는 제목 칸을 만들지 않는다", async () => {
    const template = studioTemplateById("webtoon-vertical-episode")!;
    updateStudioProjectFeatureSuite(window.localStorage, "project-vertical", (current) => ({
      ...current,
      // 예전 화면은 이 템플릿에도 제목을 적어 넣어 카드가 통째로 사라지게 했다.
      design: {
        ...current.design,
        template: template.definition,
        values: { ...defaultStudioTemplateValues(template), title: { kind: "text", value: "남은 제목" } },
      },
    }));
    render(<StudioProjectFeatureSuitePanel projectId="project-vertical" section="production" view="documents" locale="ko" />);
    expect(await screen.findByText("세로 웹툰 기본 원고")).toBeTruthy();
    expect(screen.queryByLabelText("작품 제목")).toBeNull();
  });
});
