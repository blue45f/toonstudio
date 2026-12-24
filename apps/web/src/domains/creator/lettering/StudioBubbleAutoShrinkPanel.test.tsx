// @vitest-environment jsdom

/** 말풍선에 글자를 맞추는 칸이 무엇이 그대로이고 무엇이 줄어드는지 바르게 말하는지 지킨다. */

import { readFileSync } from "node:fs";

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { showStudioIn } from "../__fixtures__/studio-english-screen.test-support";

import { StudioBubbleAutoShrinkPanel } from "./StudioBubbleAutoShrinkPanel";

const show = (props: Partial<Parameters<typeof StudioBubbleAutoShrinkPanel>[0]> = {}) => render(
  <StudioBubbleAutoShrinkPanel enabled={false} minFontSize={10} effectiveFontSize={null} overflow={false} onToggleEnabled={vi.fn()} onMinFontSizeChange={vi.fn()} {...props} />,
);

afterEach(() => {
  cleanup();
  showStudioIn("ko");
});

describe("말풍선에 글자 맞추기", () => {
  it("그대로인 것은 말풍선이고 줄어드는 것은 글자라고 제목과 스위치가 말한다", () => {
    const onToggleEnabled = vi.fn();
    const { container } = show({ onToggleEnabled });
    expect(container.querySelector("p")?.textContent).toBe("글자를 말풍선에 맞추기");
    expect(container.textContent).not.toContain("텍스트 크기 고정");
    fireEvent.click(screen.getByRole("checkbox", { name: "말풍선 크기 고정(넘치면 글자 축소)" }));
    expect(onToggleEnabled).toHaveBeenCalledWith(true);
    // 칸을 여는 동안의 안내도 같은 이름을 쓴다.
    const opener = readFileSync("apps/web/src/domains/creator/StudioInspectorBubbleAppearanceControls.tsx", "utf8");
    expect(opener).toContain('bt("글자 맞추기를 여는 중...", "Opening text fit...")');
    expect(opener).not.toContain("텍스트 크기 고정");
  });

  it("켜면 줄어든 글자 크기를 알려 주고, 영어 화면도 같은 뜻이다", () => {
    const { container } = show({ enabled: true, effectiveFontSize: 14 });
    expect(container.textContent).toContain("지금 14px로 자동 축소되어 표시 중이에요.");
    cleanup();
    showStudioIn("en");
    expect(show().container.textContent).toBe("Fit text to the balloonKeep the balloon size (shrinks text to fit)");
  });
});
