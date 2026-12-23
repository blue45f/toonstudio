// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { OpenCreationPage } from "./OpenCreationPage";

const request = vi.fn<typeof fetch>();
const response = () => Response.json({ data: [{ id: 101, title: "Verified armor", is_public_domain: true, copyright_notice: null, credit_line: "Collection credit" }] });
const mount = () => render(<MemoryRouter><OpenCreationPage /></MemoryRouter>);
const search = () => fireEvent.click(screen.getByRole("button", { name: "무료 자료 검색" }));
beforeEach(() => { localStorage.clear(); request.mockReset().mockImplementation(async () => response()); vi.stubGlobal("fetch", request); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });
test("typing and picking themes do not call providers", () => {
  mount(); fireEvent.change(screen.getByLabelText("찾을 소재"), { target: { value: "갑옷" } });
  fireEvent.click(screen.getByRole("button", { name: /하루 한 장 관찰 드로잉/u }));
  expect(request).not.toHaveBeenCalled();
});
test("explicit search, local board and editable brief preserve provenance", async () => {
  mount(); fireEvent.change(screen.getByLabelText("찾을 소재"), { target: { value: "갑옷" } }); search();
  fireEvent.click(await screen.findByRole("button", { name: "재료 보드에 저장" }));
  fireEvent.change(screen.getByLabelText("작가 메모 (외부 전송 안 함)"), { target: { value: "Private scene note" } });
  fireEvent.click(screen.getByRole("button", { name: "무료 제작 브리프 만들기" }));
  const output = screen.getByLabelText<HTMLTextAreaElement>("제작 브리프 (직접 수정 가능)");
  expect(output.value).toContain("https://www.artic.edu/artworks/101");
  expect(output.value).toContain("Collection credit"); expect(output.value).toContain("Private scene note");
  expect(request).toHaveBeenCalledTimes(1); expect(String(request.mock.calls[0][0])).not.toContain("Private");
  search(); await waitFor(() => expect(screen.getByText(/24시간 캐시/u)).toBeTruthy());
  expect(request).toHaveBeenCalledTimes(1);
});
test("board tab shows moodboard order badges on tiles", async () => {
  mount(); fireEvent.change(screen.getByLabelText("찾을 소재"), { target: { value: "갑옷" } }); search();
  fireEvent.click(await screen.findByRole("button", { name: "재료 보드에 저장" }));
  fireEvent.click(screen.getByRole("button", { name: /재료 보드 1\/60/u }));
  expect(screen.getByRole("heading", { name: "Verified armor" })).toBeTruthy();
  expect(screen.getByText("보드 순서")).toBeTruthy();
});
test("empty board shows a collage placeholder with guidance", () => {
  render(<MemoryRouter initialEntries={["/research/open-creation?tab=board"]}><OpenCreationPage /></MemoryRouter>);
  expect(screen.getByRole("button", { name: /재료 보드 0\/60/u }).getAttribute("aria-pressed")).toBe("true");
  expect(screen.getByText("아직 담은 재료가 없어요")).toBeTruthy();
  expect(screen.getByText(/담은 순서가 무드보드의 번호 배지/u)).toBeTruthy();
});
test("the board and saved tabs stay out of the way until there is something to switch between", async () => {
  mount();
  expect(screen.queryByRole("group", { name: "자료 보기" })).toBeNull();
  fireEvent.change(screen.getByLabelText("찾을 소재"), { target: { value: "갑옷" } }); search();
  expect(await screen.findByRole("group", { name: "자료 보기" })).toBeTruthy();
});
test("Commons search sends the browser API user agent", async () => {
  request.mockResolvedValueOnce(Response.json({ query: { pages: [] } }));
  mount();
  fireEvent.change(screen.getByLabelText("무료 제공처"), { target: { value: "commons" } });
  fireEvent.change(screen.getByLabelText("찾을 소재"), { target: { value: "갑옷" } });
  search();
  await waitFor(() => expect(request).toHaveBeenCalledTimes(1));
  const [rawUrl, init] = request.mock.calls[0];
  expect(new URL(String(rawUrl)).hostname).toBe("commons.wikimedia.org");
  expect(new Headers(init?.headers).get("Api-User-Agent")).toContain("ToonStudio/1.0");
});

test("429 imposes a cooldown without automatic retries or paid fallback", async () => {
  request.mockResolvedValueOnce(new Response(null, { status: 429, headers: { "Retry-After": "60" } }));
  mount(); fireEvent.change(screen.getByLabelText("찾을 소재"), { target: { value: "갑옷" } }); search();
  expect((await screen.findByRole("alert")).textContent).toContain("자동 재시도나 유료 전환");
  search(); await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("초 후"));
  expect(request).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole("button", { name: "무료 제작 브리프 만들기" }));
  expect(screen.getByLabelText("제작 브리프 (직접 수정 가능)")).toBeTruthy();
});
test("changing the provider cancels the request and ignores a late response", async () => {
  let finish!: (value: Response) => void;
  request.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
  mount(); fireEvent.change(screen.getByLabelText("찾을 소재"), { target: { value: "갑옷" } }); search();
  const activeSignal = request.mock.calls[0][1]?.signal;
  fireEvent.change(screen.getByLabelText("무료 제공처"), { target: { value: "wikipedia" } });
  expect(activeSignal?.aborted).toBe(true); finish(response());
  await waitFor(() => expect(screen.getByRole("button", { name: "무료 자료 검색" })).has.property("disabled", false));
  expect(screen.queryByRole("heading", { name: "Verified armor" })).toBeNull();
});
