// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { inspectComicCloud, loadComicCloud, storeComicCloud } from "./comic-history-cloud";
import ComicHistoryCloud from "./ComicHistoryCloud";

vi.mock("./comic-history-cloud", () => ({ inspectComicCloud: vi.fn(), storeComicCloud: vi.fn(), loadComicCloud: vi.fn() }));
vi.mock("@/shared/lib/i18n-bilingual-copy", () => ({ useBilingual: () => (ko: string) => ko }));

const account = { accountLabel: "작업용 계정", accountId: "private-id", provider: "google-drive" as const };
const code = "d".repeat(64);
const history = [{ id: "x", title: "구도", dataUrl: "data:image/png;base64,AA==", width: 1, height: 1, createdAt: "2026-12-01T00:00:00Z" }];
const merge = vi.fn();
const controller = new AbortController();
const execute = async (task: (signal: AbortSignal) => Promise<void>) => task(controller.signal);
const show = (current = () => true) => render(
  <ComicHistoryCloud ownerId="writer" execute={execute} current={current} history={history} merge={merge} disabled={false}/>,
);
const check = async () => {
  fireEvent.click(screen.getByRole("button", { name: "연결 계정 확인" }));
  await screen.findByText(/Google Drive · 작업용 계정/);
};

beforeEach(() => {
  vi.mocked(inspectComicCloud).mockResolvedValue(account);
  vi.mocked(storeComicCloud).mockResolvedValue(code);
  vi.mocked(loadComicCloud).mockResolvedValue(history);
});
afterEach(() => { cleanup(); vi.resetAllMocks(); vi.restoreAllMocks(); });

it("열기만 하면 통신하지 않고 확인한 계정에 동의한 경우에만 백업한다", async () => {
  show();
  expect(inspectComicCloud).not.toHaveBeenCalled();
  await check();
  const save = screen.getByRole("button", { name: /그림 기록 백업/ });
  const confirm = vi.spyOn(window, "confirm").mockReturnValueOnce(false).mockReturnValue(true);
  fireEvent.click(save);
  expect(confirm.mock.calls[0]?.[0]).toContain(account.accountLabel);
  expect(storeComicCloud).not.toHaveBeenCalled();
  fireEvent.click(save);
  await screen.findByDisplayValue(code);
  expect(storeComicCloud).toHaveBeenCalledWith(account, "writer", history, controller.signal, expect.any(Function));
  expect(document.body.textContent).not.toContain("private-id");
  fireEvent.change(screen.getByLabelText("개인 드라이브"), { target: { value: "dropbox" } });
  expect(screen.queryByDisplayValue(code)).toBeNull();
  expect(screen.queryByText(/작업용 계정/)).toBeNull();
});

it("64자리 검증 코드를 사용하고 확인한 이미지만 기존 병합 절차로 전달한다", async () => {
  show();
  await check();
  const restore = screen.getByRole("button", { name: "백업 확인 후 합치기" });
  fireEvent.change(screen.getByLabelText("복원 코드"), { target: { value: "bad" } });
  fireEvent.click(restore);
  expect(loadComicCloud).not.toHaveBeenCalled();
  fireEvent.change(screen.getByLabelText("복원 코드"), { target: { value: code.toUpperCase() } });
  fireEvent.click(restore);
  await waitFor(() => expect(merge).toHaveBeenCalledWith(history, controller.signal));
  expect(loadComicCloud).toHaveBeenCalledWith(account, "writer", code, controller.signal, expect.any(Function));
  expect(storeComicCloud).not.toHaveBeenCalled();
});

it("인증 교체 후 도착한 복원 응답을 버리고 저장소 내부 오류를 노출하지 않는다", async () => {
  let valid = true;
  show(() => valid);
  await check();
  const restore = screen.getByRole("button", { name: "백업 확인 후 합치기" });
  fireEvent.change(screen.getByLabelText("복원 코드"), { target: { value: code } });
  vi.mocked(loadComicCloud).mockRejectedValueOnce(Error("private-error"));
  fireEvent.click(restore);
  expect((await screen.findByRole("alert")).textContent).not.toContain("private-error");
  vi.mocked(loadComicCloud).mockImplementationOnce(async () => { valid = false; return history; });
  fireEvent.click(restore);
  await waitFor(() => expect(restore.hasAttribute("disabled")).toBe(false));
  expect(merge).not.toHaveBeenCalled();
});
