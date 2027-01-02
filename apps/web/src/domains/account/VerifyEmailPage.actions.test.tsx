// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { VerifyEmailPage } from "./VerifyEmailPage";
import { buildEmailVerificationReceiptCsv, sanitizeVerifyReturnPath } from "./email-verification-receipt";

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

describe("VerifyEmailPage 재시도·안전 복귀 경로·인증 확인서 CSV", () => {
  it("sanitizeVerifyReturnPath와 buildEmailVerificationReceiptCsv가 보안 규칙을 준수한다", () => {
    expect(sanitizeVerifyReturnPath("/studio?tab=1#top")).toBe("/studio?tab=1#top");
    expect(sanitizeVerifyReturnPath("/a/../studio")).toBe("/studio");
    expect(sanitizeVerifyReturnPath("//phish.test")).toBeNull();
    expect(sanitizeVerifyReturnPath("/\\phish.test")).toBeNull();
    expect(sanitizeVerifyReturnPath("/studio\r\nLocation: https://evil.test")).toBeNull();
    expect(sanitizeVerifyReturnPath("/studio\0")).toBeNull();
    expect(sanitizeVerifyReturnPath("/auth/verify-email")).toBeNull();
    expect(sanitizeVerifyReturnPath("/a/../auth/verify-email")).toBeNull();
    expect(sanitizeVerifyReturnPath("/a/..//evil.test")).toBeNull();
    expect(sanitizeVerifyReturnPath("/.//evil.test")).toBeNull();

    const csv = buildEmailVerificationReceiptCsv("2026-12-06T00:00:00.000Z", "=next");
    expect(csv.startsWith("\uFEFFfield,value\r\n")).toBe(true);
    expect(csv).toContain("nextDestination,'=next");
  });

  it("일시적 네트워크 실패 후 재시도로 인증을 완료하고 확인서 CSV를 내려받는다", async () => {
    apiRaw
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ ok: true }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
      );
    const createObjectUrlSpy = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:verify-csv");
    vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});

    render(
      <MemoryRouter initialEntries={["/auth/verify-email?token=tok-123&next=%2Fstudio"]}>
        <VerifyEmailPage />
      </MemoryRouter>,
    );

    fireEvent.change(screen.getByLabelText("비밀번호"), { target: { value: "correct horse battery" } });
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.click(screen.getByRole("button", { name: "비밀번호 정하고 인증 마치기" }));
    await waitFor(() => expect(screen.getByText(/인증 서버에 연결하지 못했어요/)).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: "비밀번호 정하고 인증 마치기" }));

    await waitFor(() => expect(screen.getByText(/이메일 인증이 완료됐어요/)).toBeTruthy());
    expect(screen.getByRole("link", { name: "로그인하러 가기" }).getAttribute("href")).toBe(
      "/auth/login?next=%2Fstudio",
    );

    const csvBtn = screen.getByTestId("verify-email-export-csv");
    expect(csvBtn.className).toContain("min-h-11");
    fireEvent.click(csvBtn);

    expect(createObjectUrlSpy).toHaveBeenCalledTimes(1);
    const blobArg = createObjectUrlSpy.mock.calls[0]?.[0] as Blob;
    expect(blobArg.type).toBe("text/csv;charset=utf-8;");
    expect(clickSpy).toHaveBeenCalledTimes(1);
  });
});
