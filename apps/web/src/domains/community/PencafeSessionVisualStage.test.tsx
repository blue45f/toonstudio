// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import { PencafeSessionVisualStage } from "./PencafeSessionVisualStage";

afterEach(() => {
  useI18n.setState({ lang: "ko" });
  cleanup();
});

describe("PencafeSessionVisualStage", () => {
  it("3단 세션 토폴로지 SVG와 스테이지 미리듣기 오디오 토글을 렌더링한다", () => {
    const { container } = render(
      <PencafeSessionVisualStage
        tierLabel="후원 멤버십 이너서클"
        liveLabel="신작 동시감상 워치파티"
        isPatron={true}
      />,
    );

    expect(screen.getByTestId("pencafe-session-visual-stage")).toBeTruthy();
    expect(screen.getByText("세션 흐름 토폴로지")).toBeTruthy();
    expect(container.querySelectorAll("svg[viewBox='0 0 420 48'] circle")).toHaveLength(3);

    const btn = screen.getByTestId("pencafe-session-audio-btn");
    expect(btn.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(btn);
    expect(btn.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(btn);
    expect(btn.getAttribute("aria-pressed")).toBe("false");
  });

  it("영문 로케일에서 한글 잔존 없이 영문 토폴로지를 출력한다", () => {
    useI18n.setState({ lang: "en" });
    const { container } = render(
      <PencafeSessionVisualStage
        tierLabel="Patron Inner Circle"
        liveLabel="Episode Watch Party"
        isPatron={true}
      />,
    );
    expect(screen.getByText("Session flow topology")).toBeTruthy();
    expect(/[가-힣]/u.test(container.textContent ?? "")).toBe(false);
  });
});
