// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ProviderStatus } from "./ProviderStatus";

import { providerAvailability } from "@/shared/lib/creator-resource-workflow";

const { request } = vi.hoisted(() => ({
  request: vi.fn<(path: string, init: RequestInit) => Promise<Response>>(),
}));
vi.mock("@/platform/api", () => ({ apiFetch: request, apiPath: (path: string) => path }));

const failureText = /설정 상태를 확인하지 못했어요/u;
const summary = () => Response.json(providerAvailability({
  kakao: true, bizinfo: false, googlebooks: true, googlefonts: true,
}));

beforeEach(() => { request.mockReset(); });
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("제공처 설정 상태 재시도", () => {
  it.each([502, 503, 504])("%i 후 한 번만 재요청하고 정상 설정을 표시한다", async (status) => {
    request.mockResolvedValueOnce(new Response(null, { status })).mockResolvedValueOnce(summary());
    render(<ProviderStatus provider="ambientcg" />);
    expect(await screen.findByText(/인증키 없이 검색 가능/u)).toBeTruthy();
    expect(request).toHaveBeenCalledTimes(2);
    expect(request.mock.calls[0]?.[0]).toBe("/api/creator-resources/providers");
    expect(request.mock.calls[0]?.[1].signal).toBe(request.mock.calls[1]?.[1].signal);
  });

  it("다시 502가 오면 더 요청하지 않고 기존 오류 안내를 보여준다", async () => {
    request.mockImplementation(async () => new Response(null, { status: 502 }));
    render(<ProviderStatus />);
    expect(await screen.findByText(failureText)).toBeTruthy();
    expect(request).toHaveBeenCalledTimes(2);
  });

  it("공용 상태를 한 번 다시 확인해 세 제공처를 함께 복구한다", async () => {
    request.mockResolvedValueOnce(new Response(null, { status: 503 }))
      .mockResolvedValueOnce(new Response(null, { status: 503 }))
      .mockResolvedValueOnce(summary());
    render(<ProviderStatus providers={["openlibrary", "googlebooks", "openbd"]} />);
    await screen.findByText(failureText);
    expect(request).toHaveBeenCalledTimes(2);
    const retry = screen.getByRole("button", { name: "제공처 상태 다시 확인" });
    retry.focus();
    fireEvent.click(retry);
    await screen.findByText(/Google Books.*서버 인증키 설정됨/u);
    expect(screen.getAllByText(/인증키 없이 검색 가능/u)).toHaveLength(2);
    expect(request).toHaveBeenCalledTimes(3);
    expect(document.activeElement).toBe(retry);
  });

  it.each([401, 404, 429, 500])("%i은 재시도하지 않는다", async (status) => {
    request.mockResolvedValueOnce(new Response(null, { status }));
    render(<ProviderStatus />);
    expect(await screen.findByText(failureText)).toBeTruthy();
    expect(request).toHaveBeenCalledTimes(1);
  });

  it("네트워크 오류는 기존 오류 안내로 끝나며 재시도하지 않는다", async () => {
    request.mockRejectedValueOnce(new TypeError("fetch failed"));
    render(<ProviderStatus />);
    expect(await screen.findByText(failureText)).toBeTruthy();
    expect(request).toHaveBeenCalledTimes(1);
  });

  it("성공 상태의 잘못된 응답은 재시도하지 않는다", async () => {
    request.mockResolvedValueOnce(Response.json({ unavailable: true }));
    render(<ProviderStatus />);
    expect(await screen.findByText(failureText)).toBeTruthy();
    expect(request).toHaveBeenCalledTimes(1);
  });

  it("첫 응답이 늦어 화면이 닫혔다면 후속 요청을 금지한다", async () => {
    let finish: (response: Response) => void = () => undefined;
    request.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
    const view = render(<ProviderStatus />);
    const signal = request.mock.calls[0]?.[1].signal;
    view.unmount();
    expect(signal?.aborted).toBe(true);
    await act(async () => { finish(new Response(null, { status: 502 })); });
    expect(request).toHaveBeenCalledTimes(1);
  });

  it("첫 요청에 7초를 썼다면 재요청은 남은 1초에 중단된다", async () => {
    vi.useFakeTimers();
    request.mockImplementationOnce(() => new Promise((resolve) => {
      window.setTimeout(() => resolve(new Response(null, { status: 503 })), 7000);
    })).mockImplementationOnce((_path, { signal }) => new Promise((_resolve, reject) => {
      signal?.addEventListener("abort", () => reject(signal.reason), { once: true });
    }));
    render(<ProviderStatus />);
    await act(async () => { await vi.advanceTimersByTimeAsync(7999); });
    const signal = request.mock.calls[1]?.[1].signal;
    expect(request).toHaveBeenCalledTimes(2);
    expect(signal?.aborted).toBe(false);
    await act(async () => { await vi.advanceTimersByTimeAsync(1); });
    expect(signal?.aborted).toBe(true);
    expect(screen.getByText(failureText)).toBeTruthy();
  });
});
