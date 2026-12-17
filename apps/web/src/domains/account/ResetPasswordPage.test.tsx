// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { Link, MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ResetPasswordPage } from "./ResetPasswordPage";

const apiRaw = vi.hoisted(() => vi.fn());

vi.mock("@/platform/api", () => ({
  api: { raw: apiRaw },
  apiPath: (path: string) => `/api${path}`,
}));

function page(entry: string) {
  return (
    <MemoryRouter initialEntries={[entry]}>
      <ResetPasswordPage />
    </MemoryRouter>
  );
}

beforeEach(() => {
  apiRaw.mockReset();
});

afterEach(cleanup);

describe("ResetPasswordPage", () => {
  it("renders the rule checklist and sends the completed form to the sign-in screen", async () => {
    apiRaw.mockResolvedValue(
      new Response(JSON.stringify({ ok: true }), { status: 200, headers: { "Content-Type": "application/json" } })
    );
    render(page("/auth/reset-password?token=reset-token"));

    expect(screen.getByRole("heading", { level: 1, name: "비밀번호 재설정" })).toBeTruthy();
    expect(screen.getByText("15~128자")).toBeTruthy();
    expect(screen.getByText("두 비밀번호 일치")).toBeTruthy();

    fireEvent.change(screen.getByLabelText("새 비밀번호"), { target: { value: "a-long-new-password" } });
    fireEvent.change(screen.getByLabelText("새 비밀번호 확인"), { target: { value: "a-long-new-password" } });
    fireEvent.click(screen.getByRole("button", { name: "새 비밀번호로 변경" }));

    await waitFor(() => {
      expect(screen.getByText(/새 비밀번호로 변경했어요/)).toBeTruthy();
    });
    expect(apiRaw).toHaveBeenCalledWith(
      "/api/auth/password/reset/confirm",
      expect.objectContaining({ method: "POST", json: { token: "reset-token", password: "a-long-new-password" } })
    );
    // 완료 후에는 홈이 아니라 로그인 화면으로 바로 이어진다.
    expect(screen.getByRole("link", { name: "로그인하러 가기" }).getAttribute("href")).toBe("/auth/login");
  });

  it("keeps the new-link path available when a present token is rejected", async () => {
    apiRaw.mockResolvedValue(new Response(JSON.stringify({ error: "Reset link no longer valid." }), { status: 400 }));
    render(page("/auth/reset-password?token=expired-token"));

    fireEvent.change(screen.getByLabelText("새 비밀번호"), { target: { value: "a-long-new-password" } });
    fireEvent.change(screen.getByLabelText("새 비밀번호 확인"), { target: { value: "a-long-new-password" } });
    fireEvent.click(screen.getByRole("button", { name: "새 비밀번호로 변경" }));

    expect((await screen.findByRole("alert")).textContent).toContain("Reset link no longer valid.");
    expect(screen.getByRole("link", { name: "로그인 화면으로" }).getAttribute("href")).toBe("/auth/login");
  });

  it("switches a server-rejected link to focused recovery and resets the form for a new token", async () => {
    apiRaw.mockResolvedValue(new Response(JSON.stringify({
      error: "만료되었거나 이미 사용된 비밀번호 재설정 링크예요.",
    }), { status: 400 }));
    render(
      <MemoryRouter initialEntries={["/auth/reset-password?token=used-test-token"]}>
        <Link to="/auth/reset-password?token=new-test-token">Open another test link</Link>
        <ResetPasswordPage />
      </MemoryRouter>,
    );

    fireEvent.change(screen.getByLabelText("새 비밀번호"), { target: { value: "a-long-new-password" } });
    fireEvent.change(screen.getByLabelText("새 비밀번호 확인"), { target: { value: "a-long-new-password" } });
    fireEvent.click(screen.getByRole("button", { name: "새 비밀번호로 변경" }));

    const recovery = await screen.findByRole("link", { name: "새 재설정 링크 요청하기" });
    expect(recovery.getAttribute("href")).toBe("/auth/login");
    expect(document.activeElement).toBe(recovery);
    expect(screen.queryByLabelText("새 비밀번호")).toBeNull();
    expect(screen.queryByRole("button", { name: "새 비밀번호로 변경" })).toBeNull();
    expect(apiRaw).toHaveBeenCalledOnce();

    fireEvent.click(screen.getByRole("link", { name: "Open another test link" }));
    expect(screen.getByLabelText<HTMLInputElement>("새 비밀번호").value).toBe("");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("preserves the entered passwords and retry after a policy rejection", async () => {
    apiRaw.mockResolvedValue(new Response(JSON.stringify({ error: "다른 비밀번호를 선택해 주세요." }), { status: 400 }));
    render(page("/auth/reset-password?token=policy-test-token"));

    const password = "a-long-new-password";
    fireEvent.change(screen.getByLabelText("새 비밀번호"), { target: { value: password } });
    fireEvent.change(screen.getByLabelText("새 비밀번호 확인"), { target: { value: password } });
    fireEvent.click(screen.getByRole("button", { name: "새 비밀번호로 변경" }));

    expect((await screen.findByRole("alert")).textContent).toBe("다른 비밀번호를 선택해 주세요.");
    expect(screen.getByLabelText<HTMLInputElement>("새 비밀번호").value).toBe(password);
    expect(screen.getByLabelText<HTMLInputElement>("새 비밀번호 확인").value).toBe(password);
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "새 비밀번호로 변경" }).disabled).toBe(false);
  });

  it("blocks the form without a token and points back to the sign-in screen for a new link", () => {
    render(page("/auth/reset-password"));
    expect(screen.getByRole("alert").textContent).toContain("재설정 링크가 올바르지 않아요.");
    expect((screen.getByLabelText("새 비밀번호") as HTMLInputElement).disabled).toBe(true);
    expect(screen.getByRole("link", { name: "로그인 화면으로" }).getAttribute("href")).toBe("/auth/login");
  });

  it("reads Nest standard { message, error: 'Bad Request' } responses instead of raw HTTP status text", async () => {
    apiRaw.mockResolvedValue(new Response(JSON.stringify({
      statusCode: 400,
      message: ["비밀번호 형식을 확인해 주세요."],
      error: "Bad Request",
    }), { status: 400 }));
    render(page("/auth/reset-password?token=nest-envelope-token"));

    fireEvent.change(screen.getByLabelText("새 비밀번호"), { target: { value: "a-long-new-password" } });
    fireEvent.change(screen.getByLabelText("새 비밀번호 확인"), { target: { value: "a-long-new-password" } });
    fireEvent.click(screen.getByRole("button", { name: "새 비밀번호로 변경" }));

    expect((await screen.findByRole("alert")).textContent).toBe("비밀번호 형식을 확인해 주세요.");
  });
});
