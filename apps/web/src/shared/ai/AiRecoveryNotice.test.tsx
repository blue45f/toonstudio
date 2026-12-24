// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { type ComponentProps } from "react";
import { MemoryRouter } from "react-router-dom";

import {
  AUTH_MODAL_REQUEST_EVENT,
  type AuthModalRequestDetail,
} from "@/shared/lib/auth-modal-intent";
import { useI18n } from "@/shared/lib/i18n";

import { AiRecoveryNotice } from "./AiRecoveryNotice";
import { inferAiRecoveryCode } from "./ai-recovery-code";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function renderNotice(
  props: ComponentProps<typeof AiRecoveryNotice>,
) {
  return render(
    <MemoryRouter>
      <AiRecoveryNotice {...props} />
    </MemoryRouter>,
  );
}

describe("AiRecoveryNotice", () => {
  it("opens the global login surface without discarding the current AI form", () => {
    const listener = vi.fn((event: Event) => event);
    globalThis.addEventListener(AUTH_MODAL_REQUEST_EVENT, listener);
    renderNotice({
      code: "login_required",
      message: "로그인하면 자동 무료 AI를 바로 사용할 수 있어요.",
    });

    fireEvent.click(screen.getByRole("button", { name: "로그인하고 계속" }));

    expect(listener).toHaveBeenCalledTimes(1);
    const event = listener.mock.calls[0]![0] as CustomEvent<AuthModalRequestDetail>;
    expect(event.detail).toMatchObject({ reason: "free-ai", source: "ai-recovery" });
    expect(screen.getByRole("link", { name: "개인 무료 키 연결" }).getAttribute("href"))
      .toBe("/settings/ai");
    globalThis.removeEventListener(AUTH_MODAL_REQUEST_EVENT, listener);
  });

  it("offers a settings recovery path for exhausted free routes", () => {
    renderNotice({
      code: "free_exhausted",
      message: "현재 무료 AI 사용량이 모두 소진됐어요.",
    });

    expect(screen.queryByRole("button", { name: "로그인하고 계속" })).toBeNull();
    expect(screen.getByRole("link", { name: "AI 설정 열기" }).getAttribute("href"))
      .toBe("/settings/ai");
  });


  it("uses polite status semantics for recoverable setup states and avoids futile retries", () => {
    const retry = vi.fn();
    renderNotice({
      code: "not_configured",
      message: "AI 연결이 필요합니다.",
      onRetry: retry,
    });

    expect(screen.getByRole("status").getAttribute("aria-live")).toBe("polite");
    expect(screen.queryByRole("button", { name: "다시 시도" })).toBeNull();
    expect(screen.getByRole("link", { name: "AI 설정 열기" })).not.toBeNull();
  });

  it("offers retry only for transient failures", () => {
    const retry = vi.fn();
    renderNotice({
      code: "network_error",
      message: "네트워크 연결이 잠시 끊겼어요.",
      onRetry: retry,
    });

    fireEvent.click(screen.getByRole("button", { name: "다시 시도" }));
    expect(retry).toHaveBeenCalledTimes(1);
  });

  it("classifies the production login message before generic quota wording", () => {
    expect(inferAiRecoveryCode(
      "로그인하면 자동 무료 AI를 바로 사용할 수 있어요. 개인 무료 API 키도 연결할 수 있습니다.",
    )).toBe("login_required");
  });

  it.each([
    ["login_required", "로그인하면 자동 무료 AI를 바로 사용할 수 있어요.", "Sign in to use the automatic free AI right away."],
    ["free_exhausted", "자동 무료 AI와 개인 무료 키의 한도가 모두 소진됐어요.", "The automatic free AI and your personal free keys are all exhausted."],
    ["not_configured", "설정에서 API 키를 등록하세요.", "Add an API key in Settings."],
    ["not_configured", "통합 AI 설정에서 내 이미지 API 키를 연결하세요.", "Connect your own image API key in Unified AI settings."],
    ["network_error", "네트워크 요청에 실패했어요.", "The network request failed."],
    ["network_error", "요청이 취소됐어요.", "The request was cancelled."],
    ["parse_error", "응답 본문을 읽지 못했어요.", "Could not read the response body."],
    ["invalid_input", "채색 지시 프롬프트를 입력하세요.", "Enter a colorization prompt."],
    ["invalid_input", "기준 이미지 정보가 올바르지 않아요.", "The reference image information is invalid."],
    ["http_error", "AI 요청에 실패했어요.", "The AI request failed."],
  ] as const)("같은 안내는 한국어와 영어에서 같은 방법(%s)으로 이어진다", (code, ko, en) => {
    expect([inferAiRecoveryCode(ko), inferAiRecoveryCode(en)]).toEqual([code, code]);
  });

  it("영어 화면에서도 로그인 안내에 로그인 단추와 키 연결을 함께 보인다", () => {
    act(() => useI18n.getState().setLang("en"));
    try {
      renderNotice({ message: "Sign in to use the automatic free AI right away. Your current input will be kept." });
      expect(screen.getByRole("button", { name: "Sign in and continue" })).toBeTruthy();
      expect(screen.getByRole("link", { name: "Add your own free key" })).toBeTruthy();
    } finally {
      act(() => useI18n.getState().setLang("ko"));
    }
  });
});
