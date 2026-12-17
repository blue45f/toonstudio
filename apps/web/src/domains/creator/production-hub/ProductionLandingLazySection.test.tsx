// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { LandingLazySectionErrorBoundary } from "./ProductionLandingLazySection";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("LandingLazySectionErrorBoundary", () => {
  it("섹션 오류를 그 자리에만 가두고, 재시도하면 새 컴포넌트로 다시 연다", () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    let shouldThrow = true;
    function FlakySection() {
      if (shouldThrow) throw new Error("chunk load failed");
      return <p>지연 섹션 본문</p>;
    }
    function Harness() {
      const [attempt, setAttempt] = useState(0);
      return (
        <div>
          <p>랜딩의 다른 화면</p>
          <LandingLazySectionErrorBoundary
            surface="production-test-section"
            message={{ ko: "이 화면을 열지 못했어요. 다시 시도해 주세요.", en: "Could not open this section. Try again." }}
            onRetry={() => { shouldThrow = false; setAttempt((value) => value + 1); }}
          >
            <FlakySection key={attempt} />
          </LandingLazySectionErrorBoundary>
        </div>
      );
    }
    render(<Harness />);

    expect(screen.getByText("랜딩의 다른 화면")).toBeTruthy();
    expect(screen.getByRole("alert").textContent).toContain("이 화면을 열지 못했어요");
    expect(screen.getByRole("alert").textContent).not.toContain("chunk load failed");

    fireEvent.click(screen.getByRole("button", { name: /다시 시도/ }));

    expect(screen.getByText("지연 섹션 본문")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });
});
