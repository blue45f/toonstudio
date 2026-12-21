// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { RolePipelineStageVisualBar } from "./RolePipelineStageVisualBar";
import { useI18n } from "@/shared/lib/i18n";

afterEach(() => {
  useI18n.setState({ lang: "ko" });
  cleanup();
});

describe("RolePipelineStageVisualBar", () => {
  it("8단계 공정 보호 잠금 노드와 직군·레이어 그룹 요약, 브리핑 토글을 표시한다", () => {
    const { container } = render(
      <RolePipelineStageVisualBar
        enabled={true}
        activeStageIndex={3}
        frozenCount={3}
        bindingCount={5}
        mappedGroupCount={18}
        stageTaskCount={8}
        approved={false}
      />,
    );

    expect(screen.getByTestId("role-pipeline-stage-visual-bar")).toBeTruthy();
    expect(screen.getByText("인계 잠금 3/8")).toBeTruthy();
    expect(screen.getByText("직군 5 · 그룹 18/18 · 공정 8/8")).toBeTruthy();
    expect(container.querySelectorAll("svg circle")).toHaveLength(8);

    const btn = screen.getByTestId("role-pipeline-audio-btn");
    expect(btn.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(btn);
    expect(btn.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(btn);
    expect(btn.getAttribute("aria-pressed")).toBe("false");
  });

  it("영문 로케일 및 최종 승인 잠금 상태에서 한글 없이 영문을 표시한다", () => {
    useI18n.setState({ lang: "en" });
    const { container } = render(
      <RolePipelineStageVisualBar
        enabled={true}
        activeStageIndex={7}
        frozenCount={8}
        bindingCount={4}
        mappedGroupCount={12}
        stageTaskCount={8}
        approved={true}
      />,
    );
    expect(screen.getByText("Final lock")).toBeTruthy();
    expect(/[가-힣]/u.test(container.textContent ?? "")).toBe(false);
  });
});
