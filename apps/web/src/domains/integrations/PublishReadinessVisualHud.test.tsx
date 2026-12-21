// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import { PublishReadinessVisualHud } from "./PublishReadinessVisualHud";

const SAMPLE_GATES = [
  { id: "project", shortKo: "작품", shortEn: "Work", done: true },
  { id: "title", shortKo: "제목", shortEn: "Title", done: true },
  { id: "url", shortKo: "주소", shortEn: "URL", done: false },
  { id: "channels", shortKo: "채널", shortEn: "Channels", done: true },
] as const;

afterEach(() => {
  useI18n.setState({ lang: "ko" });
  cleanup();
});

describe("PublishReadinessVisualHud", () => {
  it("4단계 게시 준비 게이트 SVG 노드와 진척률·음성 브리핑 토글을 렌더링한다", () => {
    const { container } = render(<PublishReadinessVisualHud gates={SAMPLE_GATES} />);

    expect(screen.getByTestId("publish-readiness-visual-hud")).toBeTruthy();
    expect(screen.getByText("진척률 75%")).toBeTruthy();
    expect(container.querySelectorAll("svg[viewBox='0 0 320 48'] g")).toHaveLength(4);

    const btn = screen.getByTestId("publish-readiness-audio-btn");
    expect(btn.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(btn);
    expect(btn.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(btn);
    expect(btn.getAttribute("aria-pressed")).toBe("false");
  });

  it("영문 로케일에서 한글 없이 영문 게이트 라벨과 완료율을 출력한다", () => {
    useI18n.setState({ lang: "en" });
    const { container } = render(<PublishReadinessVisualHud gates={SAMPLE_GATES} />);

    expect(screen.getByText("75% complete")).toBeTruthy();
    expect(/[가-힣]/u.test(container.textContent ?? "")).toBe(false);
  });
});
