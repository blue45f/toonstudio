// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import { PLAZA_RATE_DEFAULT, PLAZA_RATE_MIN, PlazaPostComposer } from "./PlazaPostComposer";
import { resetPlazaStore } from "./plaza-store";

beforeEach(() => {
  resetPlazaStore();
  useI18n.setState({ lang: "ko" });
});

afterEach(() => {
  cleanup();
  resetPlazaStore();
  useI18n.setState({ lang: "ko" });
});

describe("PlazaPostComposer", () => {
  it("금액 입력을 비우면 내리기 단추를 비활성화해 NaN을 막고, 올리기 단추로 기본 금액을 복구한다", () => {
    const onSubmit = vi.fn(() => Promise.resolve());
    render(
      <PlazaPostComposer
        liveness="live"
        primaryId="post-submit"
        onSubmit={onSubmit}
        onDone={vi.fn()}
        onCancel={vi.fn()}
      />,
    );

    const rateInput = screen.getByLabelText("컷당 금액") as HTMLInputElement;
    const rateDown = screen.getByRole("button", { name: "1,000원 내리기" }) as HTMLButtonElement;
    const rateUp = screen.getByRole("button", { name: "1,000원 올리기" }) as HTMLButtonElement;

    expect(rateInput.value).toBe(String(PLAZA_RATE_DEFAULT));
    expect(rateDown.disabled).toBe(false);

    // 입력을 비우면 rate가 NaN이 되지만 내리기 단추는 반드시 비활성화되어야 한다.
    fireEvent.change(rateInput, { target: { value: "" } });
    expect(rateInput.value).toBe("");
    expect(rateDown.disabled).toBe(true);
    fireEvent.click(rateDown);
    expect(rateInput.value).toBe("");

    // 비운 상태로 제출하면 최소 금액 오류를 보여 주고 제출하지 않는다.
    fireEvent.click(screen.getByRole("button", { name: "모집 올리기" }));
    expect(screen.getByText("컷당 5,000원부터 올릴 수 있어요")).toBeTruthy();
    expect(onSubmit).not.toHaveBeenCalled();

    // 올리기 단추를 누르면 기본 금액으로 안전하게 복구되고 내리기 단추가 다시 활성화된다.
    fireEvent.click(rateUp);
    expect(rateInput.value).toBe(String(PLAZA_RATE_DEFAULT));
    expect(rateDown.disabled).toBe(false);

    // 최소 금액(5,000원)에서는 내리기 단추가 비활성화된다.
    fireEvent.change(rateInput, { target: { value: String(PLAZA_RATE_MIN) } });
    expect(rateDown.disabled).toBe(true);
  });

  it("영어 모드에는 한글이 0자다", () => {
    useI18n.setState({ lang: "en" });
    const { container } = render(
      <PlazaPostComposer
        liveness="live"
        primaryId="post-submit"
        onSubmit={vi.fn(() => Promise.resolve())}
        onDone={vi.fn()}
        onCancel={vi.fn()}
      />,
    );
    expect(container.textContent ?? "").not.toMatch(/[가-힣]/);
  });
});
