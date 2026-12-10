// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { createRef } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { StudioAiCharacterConsistencyPanel } from "./StudioAiCharacterConsistencyPanel";

afterEach(cleanup);

// 패널 제목 옆의 AI 연결 상태 배지도 role="status" 라서, 패널 자신의 안내(배지가 아닌 쪽)만 가려 읽는다.
function panelStatus(): HTMLElement {
  const found = screen
    .getAllByRole("status")
    .filter((node) => !node.hasAttribute("data-studio-ai-connection-status"));
  expect(found).toHaveLength(1);
  return found[0]!;
}

describe("StudioAiCharacterConsistencyPanel", () => {
  it("offers a 44px reference-selection CTA and delegates selection-mode entry", () => {
    const onRequestSelectReference = vi.fn();
    render(
      <StudioAiCharacterConsistencyPanel
        configured
        hasReference={false}
        referenceThumbnail={null}
        prompt=""
        onPromptChange={vi.fn()}
        busy={false}
        error={null}
        onGenerate={vi.fn()}
        onRequestSelectReference={onRequestSelectReference}
      />,
    );

    const recovery = screen.getByRole("button", { name: "기준 이미지 선택하기" });
    expect(recovery.className).toContain("min-h-11");
    expect(panelStatus().textContent).toContain(
      "캐릭터 이미지를 먼저 선택하세요",
    );
    expect(screen.getByText(/Esc를 누르면 선택을 취소/)).toBeTruthy();

    fireEvent.click(recovery);
    expect(onRequestSelectReference).toHaveBeenCalledOnce();
  });

  it("exposes its title as a programmatically focusable heading for routes that send users here", () => {
    const headingRef = createRef<HTMLHeadingElement>();
    render(
      <StudioAiCharacterConsistencyPanel
        configured
        hasReference={false}
        referenceThumbnail={null}
        prompt=""
        onPromptChange={vi.fn()}
        busy={false}
        error={null}
        onGenerate={vi.fn()}
        onRequestSelectReference={vi.fn()}
        headingRef={headingRef}
      />,
    );

    const heading = screen.getByRole("heading", { name: "AI 캐릭터 일관성 생성" });
    expect(headingRef.current).toBe(heading);
    expect(heading.getAttribute("tabindex")).toBe("-1");
    headingRef.current?.focus();
    expect(document.activeElement).toBe(heading);
  });

  it("removes the recovery CTA after a reference becomes available", () => {
    render(
      <StudioAiCharacterConsistencyPanel
        configured
        hasReference
        referenceThumbnail="data:image/png;base64,AA=="
        prompt="장면"
        onPromptChange={vi.fn()}
        busy={false}
        error={null}
        onGenerate={vi.fn()}
        onRequestSelectReference={vi.fn()}
      />,
    );

    expect(screen.queryByRole("button", { name: "기준 이미지 선택하기" })).toBeNull();
    expect(screen.getByAltText("기준 캐릭터 미리보기")).toBeTruthy();
    expect(screen.getByRole("button", { name: "같은 캐릭터로 생성" })).toBeTruthy();
  });

  it("appends the chosen prompt guards and camera angle to the scene prompt without any score or guarantee badge", () => {
    const onPromptChange = vi.fn();
    render(
      <StudioAiCharacterConsistencyPanel
        configured
        hasReference
        referenceThumbnail="data:image/png;base64,AA=="
        prompt="빗속에서 검을 뽑는 서진"
        onPromptChange={onPromptChange}
        busy={false}
        error={null}
        onGenerate={vi.fn()}
        onRequestSelectReference={vi.fn()}
      />,
    );

    // 가드는 프롬프트에 덧붙는 요청 문구일 뿐이라, 점수·방어력·잠금처럼 결과를 보장하는 듯한 표시를 내지 않는다.
    const guard = screen.getByTestId("webtoon-consistency-7layer-guard");
    expect(guard.textContent).toContain("웹툰 일관성 프롬프트 가드 (4/7)");
    expect(screen.getByTestId("consistency-guard-note").textContent).toContain(
      "모델에 부탁하는 문구일 뿐이라 얼굴·의상이 그대로 유지된다고 보장하지 않으니",
    );
    expect(screen.queryByTestId("consistency-guardrail-score-badge")).toBeNull();
    expect(guard.textContent).not.toMatch(/\d+점|방어력|DNA 락|ArcFace|Delta-E/u);

    // 부상 이어 가기 가드를 더 고르고 로우앵글을 고른다.
    fireEvent.click(screen.getByTestId("consistency-lock-toggle-cumulative-wound-state"));
    expect(guard.textContent).toContain("웹툰 일관성 프롬프트 가드 (5/7)");
    expect(guard.textContent).not.toMatch(/\d+점/u);

    fireEvent.click(screen.getByTestId("consistency-angle-low-angle-hero"));
    fireEvent.click(screen.getByTestId("inject-consistency-dna-prompt-btn"));

    expect(onPromptChange).toHaveBeenCalledOnce();
    const injectedPrompt = onPromptChange.mock.calls[0]?.[0] as string;
    expect(injectedPrompt).toContain("빗속에서 검을 뽑는 서진");
    expect(injectedPrompt).toContain("지면 로우앵글(24mm 광각) 각성 구도");
    expect(injectedPrompt).toContain("비대칭 흉터·장신구·검집 미러링 절대 금지");
    expect(injectedPrompt).toContain("의상 찢김·혈흔·땀방울 상태 초기화 금지");
  });
});
