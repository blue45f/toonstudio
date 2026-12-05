// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ResetPasswordPage } from "./ResetPasswordPage";
import { buildPasswordResetReceiptCsv, evaluatePassphraseStrength } from "./password-reset-receipt";

const apiRaw = vi.hoisted(() => vi.fn());

vi.mock("@/platform/api", () => ({
  api: { raw: apiRaw },
  apiPath: (path: string) => `/api${path}`,
}));

beforeEach(() => {
  apiRaw.mockReset();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("ResetPasswordPage 패스프레이즈 강도·표시 토글·변경 확인서 CSV", () => {
  it("evaluatePassphraseStrength와 buildPasswordResetReceiptCsv가 정책과 수식 방어를 준수한다", () => {
    expect(evaluatePassphraseStrength("").level).toBe("empty");
    expect(evaluatePassphraseStrength("short-phrase").level).toBe("short");
    expect(evaluatePassphraseStrength("fifteen-chars-ok").level).toBe("good");
    expect(evaluatePassphraseStrength("StrongPassphrase!2026#Safe").level).toBe("strong");

    const csv = buildPasswordResetReceiptCsv("2026-12-05T00:00:00.000Z", "=audit-note");
    expect(csv.startsWith("\uFEFFfield,value\r\n")).toBe(true);
    expect(csv).toContain("auditNote,'=audit-note");
    expect(csv).not.toContain("token");
  });

  it("문구 보기 토글·강도 표시 후 변경 완료 화면에서 확인서 CSV를 내려받는다", async () => {
    apiRaw.mockResolvedValue(
      new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );
    const createObjectUrlSpy = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:reset-csv");
    vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});

    render(
      <MemoryRouter initialEntries={["/auth/reset-password?token=valid-reset-tok"]}>
        <ResetPasswordPage />
      </MemoryRouter>,
    );

    const newInput = screen.getByLabelText("새 비밀번호") as HTMLInputElement;
    const confirmInput = screen.getByLabelText("새 비밀번호 확인") as HTMLInputElement;
    const toggleBtn = screen.getByTestId("reset-toggle-password-visibility");
    expect(toggleBtn.className).toContain("min-h-11");
    expect(newInput.type).toBe("password");

    fireEvent.click(toggleBtn);
    expect(newInput.type).toBe("text");
    expect(confirmInput.type).toBe("text");

    fireEvent.change(newInput, { target: { value: "StrongPassphrase!2026#Safe" } });
    fireEvent.change(confirmInput, { target: { value: "StrongPassphrase!2026#Safe" } });
    expect(screen.getByTestId("reset-password-strength").getAttribute("data-strength")).toBe("strong");
    expect(screen.queryByRole("alert")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "새 비밀번호로 변경" }));
    await waitFor(() => expect(screen.getByText(/새 비밀번호로 변경했어요/)).toBeTruthy());

    const csvBtn = screen.getByTestId("reset-export-receipt-csv");
    expect(csvBtn.className).toContain("min-h-11");
    fireEvent.click(csvBtn);

    expect(createObjectUrlSpy).toHaveBeenCalledTimes(1);
    const blobArg = createObjectUrlSpy.mock.calls[0]?.[0] as Blob;
    expect(blobArg.type).toBe("text/csv;charset=utf-8;");
    expect(clickSpy).toHaveBeenCalledTimes(1);
  });
});
