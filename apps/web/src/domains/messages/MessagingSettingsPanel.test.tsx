// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MessagingBlockedUser, MessagingPreferences } from "@/platform/messaging-client";
import { MessagingSettingsPanel } from "./MessagingSettingsPanel";

const mocks = vi.hoisted(() => ({
  preferences: vi.fn(), blocks: vi.fn(), update: vi.fn(), unblock: vi.fn(),
  revision: 0, listeners: new Set<() => void>(),
}));
vi.mock("@/domains/auth/public/session/auth-session-state", () => ({
  getAuthSessionRevision: () => mocks.revision, listeners: mocks.listeners,
}));
vi.mock("@/platform/messaging-client", () => ({ messagingClient: {
  getPreferences: mocks.preferences, listBlocks: mocks.blocks,
  updatePreferences: mocks.update, unblockUser: mocks.unblock,
} }));
vi.mock("@/platform/api", () => ({
  getApiErrorMessage: async (_error: unknown, fallback: string) => fallback,
}));
const preferences: MessagingPreferences = { receiveFrom: "everyone", emailNotification: true, readReceipt: true, updatedAt: null };
const blocked: MessagingBlockedUser = { user: { id: "writer", name: "차단한 작가", image: null, avatar: null }, blockedAt: "2026-12-09T00:00:00.000Z" };
function deferred<T>() {
  let resolve: (value: T) => void = () => { throw new Error("미초기화 검증 Promise"); };
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve };
}
function changeAuth() {
  mocks.revision += 1;
  mocks.listeners.forEach((listener) => listener());
}
beforeEach(() => {
  vi.clearAllMocks();
  mocks.preferences.mockReset().mockResolvedValue(preferences);
  mocks.blocks.mockReset().mockResolvedValue({ items: [blocked] });
  mocks.update.mockReset().mockResolvedValue(preferences);
  mocks.unblock.mockReset().mockImplementation(async () => {
    mocks.blocks.mockResolvedValue({ items: [] });
    return { blocked: false, userId: "writer" };
  });
  changeAuth();
});
afterEach(cleanup);

describe("메시지 설정의 커뮤니티 차단 관리", () => {
  it("읽기 실패를 빈 목록으로 표시하지 않고 재시도로 서버 상태를 확인한다", async () => {
    mocks.blocks.mockRejectedValueOnce(new Error("연결 실패"));
    render(<MessagingSettingsPanel onClose={() => {}} />);
    await screen.findByRole("alert");
    expect(screen.queryByText("차단한 회원이 없어요.")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "다시 시도" }));
    await screen.findByText("차단한 작가");
    expect(mocks.blocks).toHaveBeenCalledTimes(2);
    expect(screen.getByText(/내 커뮤니티에서 숨겨져요/)).toBeTruthy();
  });

  it("차단 해제 실패는 회원을 보존하고 성공한 재시도만 목록에서 제거한다", async () => {
    mocks.unblock.mockRejectedValueOnce(new Error("연결 실패"));
    render(<MessagingSettingsPanel onClose={() => {}} />);
    fireEvent.click(await screen.findByRole("button", { name: "차단 해제" }));
    await screen.findByRole("alert");
    expect(screen.getByText("차단한 작가")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "차단 해제" }));
    await screen.findByText("차단한 회원이 없어요.");
    expect(mocks.unblock).toHaveBeenCalledTimes(2);
  });

  it("해제 중에는 같은 회원을 중복 제출하지 않는다", async () => {
    const pending = deferred<{ blocked: boolean; userId: string }>();
    mocks.unblock.mockReturnValueOnce(pending.promise);
    render(<MessagingSettingsPanel onClose={() => {}} />);
    const button = await screen.findByRole("button", { name: "차단 해제" });
    fireEvent.click(button);
    fireEvent.click(button);
    await waitFor(() => expect(mocks.unblock).toHaveBeenCalledTimes(1));
    expect(button.hasAttribute("disabled")).toBe(true);
    expect(screen.getByText("차단한 작가")).toBeTruthy();
    mocks.blocks.mockResolvedValue({ items: [] });
    await act(async () => pending.resolve({ blocked: false, userId: "writer" }));
    await screen.findByText("차단한 회원이 없어요.");
  });

  it("인증 세대 변경 뒤 이전 계정의 늦은 목록을 표시하지 않는다", async () => {
    const pending = deferred<{ items: MessagingBlockedUser[] }>();
    mocks.blocks.mockReturnValueOnce(pending.promise).mockResolvedValueOnce({ items: [{ ...blocked, user: { ...blocked.user, name: "현재 계정의 차단 회원" } }] });
    render(<MessagingSettingsPanel onClose={() => {}} />);
    await waitFor(() => expect(mocks.blocks).toHaveBeenCalledTimes(1));
    act(changeAuth);
    await screen.findByText("현재 계정의 차단 회원");
    await act(async () => pending.resolve({ items: [blocked] }));
    expect(screen.queryByText("차단한 작가")).toBeNull();
    expect(screen.getByText("현재 계정의 차단 회원")).toBeTruthy();
  });

  it("다시 로그인한 계정의 차단 목록은 이전 해제 응답에 영향받지 않는다", async () => {
    const pending = deferred<{ blocked: boolean; userId: string }>();
    mocks.unblock.mockReturnValueOnce(pending.promise);
    render(<MessagingSettingsPanel onClose={() => {}} />);
    fireEvent.click(await screen.findByRole("button", { name: "차단 해제" }));
    await waitFor(() => expect(mocks.unblock).toHaveBeenCalledTimes(1));
    act(changeAuth);
    await screen.findByRole("button", { name: "차단 해제" });
    await act(async () => pending.resolve({ blocked: false, userId: "writer" }));
    expect(screen.getByText("차단한 작가")).toBeTruthy();
    expect(screen.queryByText("차단한 회원이 없어요.")).toBeNull();
  });

  it("창 복귀는 차단 목록만 갱신하고 저장 중인 메시지 수신 설정을 덮지 않는다", async () => {
    const pending = deferred<MessagingPreferences>();
    mocks.update.mockReturnValueOnce(pending.promise);
    render(<MessagingSettingsPanel onClose={() => {}} />);
    await screen.findByText("차단한 작가");
    fireEvent.change(screen.getByLabelText("새 메시지 요청 수신 범위"), { target: { value: "followers" } });
    mocks.blocks.mockResolvedValueOnce({ items: [{ ...blocked, user: { ...blocked.user, name: "다른 탭에서 차단한 회원" } }] });
    act(() => window.dispatchEvent(new Event("focus")));
    await screen.findByText("다른 탭에서 차단한 회원");
    expect(mocks.preferences).toHaveBeenCalledTimes(1);
    expect(screen.getByLabelText("새 메시지 요청 수신 범위")).toHaveProperty("value", "followers");
    await act(async () => pending.resolve({ ...preferences, receiveFrom: "followers" }));
    expect(screen.getByLabelText("새 메시지 요청 수신 범위")).toHaveProperty("value", "followers");
  });
});
