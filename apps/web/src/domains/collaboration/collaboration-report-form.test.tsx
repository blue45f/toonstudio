// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { collaborationClient } from "@/platform/collaboration-client";

import { ReportForm } from "./collaboration-report-form";

vi.mock("@/platform/collaboration-client", () => ({
  collaborationClient: { report: vi.fn().mockResolvedValue({ ok: true }) },
}));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("Collaboration ReportForm", () => {
  it("빠른 선택 칩으로 10자 이상 사유를 채우고 직접 수정·제출할 수 있다", async () => {
    const act = vi.fn(async (fn: () => Promise<unknown>) => {
      await fn();
      return true;
    });

    render(<ReportForm id="collab-1" busy={false} act={act} />);
    const chip = screen.getByRole("button", { name: "무상 작업 강요" });
    expect(chip.getAttribute("aria-pressed")).toBe("false");
    expect(chip.className).toContain("min-h-11");

    fireEvent.click(chip);
    const textarea = screen.getByRole("textbox", { name: /신고 사유/ }) as HTMLTextAreaElement;
    expect(chip.getAttribute("aria-pressed")).toBe("true");
    expect(textarea.value.trim().length).toBeGreaterThanOrEqual(10);

    fireEvent.change(textarea, { target: { value: `${textarea.value} 추가 메모입니다.` } });
    expect(chip.getAttribute("aria-pressed")).toBe("false");

    fireEvent.click(screen.getByRole("button", { name: "운영자에게 신고 보내기" }));
    await waitFor(() =>
      expect(collaborationClient.report).toHaveBeenCalledWith(
        "collab-1",
        expect.stringContaining("추가 메모입니다."),
      ),
    );
  });
});
