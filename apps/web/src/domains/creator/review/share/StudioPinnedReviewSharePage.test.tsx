// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useNavigate } from "react-router-dom";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { PinnedShareView } from "@toonstudio/studio-project-model/pinned-review-share";

import { useI18n } from "@/shared/lib/i18n";

import { StudioPinnedReviewSharePage } from "./StudioPinnedReviewSharePage";

function openMore() {
  fireEvent.keyDown(screen.getByRole("button", { name: "더보기" }), { key: "Enter" });
}

const mocks = vi.hoisted(() => ({ view: vi.fn(), image: vi.fn(), feedback: vi.fn(), decision: vi.fn() }));
vi.mock("./studio-pinned-review-share-client", () => ({
  viewPinnedReviewShare: mocks.view,
  loadPinnedReviewSharePage: mocks.image,
  submitPinnedReviewShareFeedback: mocks.feedback,
  submitPinnedReviewShareDecision: mocks.decision,
}));

const TOKEN = "A".repeat(43);
const SHARE_ID = "11111111-1111-4111-8111-111111111111";
const pages = [
  { ordinal: 0, sha256: "a".repeat(64), byteLength: 4, mediaType: "image/png" as const, width: 800, height: 1200 },
  { ordinal: 2, sha256: "b".repeat(64), byteLength: 5, mediaType: "image/webp" as const, width: 900, height: 1300 },
];
function shareView(role: PinnedShareView["role"] = "commenter", feedback: PinnedShareView["feedback"] = []): PinnedShareView {
  return {
    id: SHARE_ID, title: "외부 콘티 검토", instructions: "두 페이지의 컷 호흡을 확인해 주세요.",
    purpose: "external-review", role, watermark: true, rightsStatement: "",
    revisionFingerprint: "c".repeat(64), expiresAt: "2030-09-23T00:00:00.000Z",
    leaseExpiresAt: new Date(Date.now() + 60_000).toISOString(), pages, feedback,
  };
}
function Harness({ initial = `/production/pinned-review#token=${TOKEN}` }: { initial?: string }) {
  return <MemoryRouter initialEntries={[initial]}><Routes>
    <Route path="/production/pinned-review" element={<StudioPinnedReviewSharePage />} />
    <Route path="/showcase/reviews/:shareId" element={<StudioPinnedReviewSharePage />} />
  </Routes></MemoryRouter>;
}

function ReviewLinkNavigation({ token }: { readonly token: string }) {
  const navigate = useNavigate();
  return <button type="button" onClick={() => navigate(`/production/pinned-review#token=${token}`)}>검수 링크 전환</button>;
}

function deferred<T>() {
  let complete: ((value: T) => void) | undefined;
  const promise = new Promise<T>((resolve) => { complete = resolve; });
  return { promise, resolve: (value: T) => {
    if (!complete) throw new Error("대기 중인 테스트 응답이 없습니다.");
    complete(value);
  } };
}

const originalCreate = Object.getOwnPropertyDescriptor(URL, "createObjectURL");
const originalRevoke = Object.getOwnPropertyDescriptor(URL, "revokeObjectURL");
const createUrl = vi.fn((blob: Blob) => `blob:review-${blob.size}`);
const revokeUrl = vi.fn();
beforeAll(() => {
  Object.defineProperty(URL, "createObjectURL", { configurable: true, writable: true, value: createUrl });
  Object.defineProperty(URL, "revokeObjectURL", { configurable: true, writable: true, value: revokeUrl });
});
afterAll(() => {
  if (originalCreate) Object.defineProperty(URL, "createObjectURL", originalCreate); else Reflect.deleteProperty(URL, "createObjectURL");
  if (originalRevoke) Object.defineProperty(URL, "revokeObjectURL", originalRevoke); else Reflect.deleteProperty(URL, "revokeObjectURL");
});
beforeEach(() => {
  vi.resetAllMocks();
  localStorage.clear();
  mocks.view.mockResolvedValue(shareView());
  mocks.image.mockImplementation(async (_access: unknown, ordinal: number) => new Blob([`page-${ordinal}`], { type: "image/png" }));
  mocks.feedback.mockResolvedValue({ id: "22222222-2222-4222-8222-222222222222", pageOrdinal: 0, reviewerName: "멘토", body: "첫 컷을 조금 더 길게 보여 주세요.", createdAt: "2026-09-23T00:00:00.000Z" });
  mocks.decision.mockResolvedValue({ id: "22222222-2222-4222-8222-222222222222", reviewerName: "PD", decision: "approved", note: "", revisionFingerprint: "c".repeat(64), createdAt: "2026-09-23T00:00:00.000Z" });
  vi.spyOn(crypto, "randomUUID").mockReturnValue("22222222-2222-4222-8222-222222222222");
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); });

describe("external immutable review page", () => {
  it("화면에 머무른 채 권한을 갱신할 때 같은 PNG를 중복 다운로드하지 않는다", async () => {
    vi.useFakeTimers();
    await act(async () => { render(<Harness />); });
    const originalUrl = screen.getByRole("img", { name: "1페이지 고정 검수 이미지" }).getAttribute("src");
    await act(async () => { await vi.advanceTimersByTimeAsync(59_000); });
    expect(mocks.view).toHaveBeenCalledTimes(2);
    expect(mocks.image).toHaveBeenCalledOnce();
    expect(screen.getByRole("img").getAttribute("src")).toBe(originalUrl);
  });

  it("정상 권한 갱신은 진행 중인 같은 페이지 PNG를 무효화하지 않는다", async () => {
    vi.useFakeTimers();
    const pending = deferred<Blob>();
    mocks.image.mockImplementationOnce(() => pending.promise);
    await act(async () => { render(<Harness />); });
    await act(async () => { await vi.advanceTimersByTimeAsync(59_000); });
    expect(mocks.view).toHaveBeenCalledTimes(2);
    expect(mocks.image).toHaveBeenCalledOnce();
    await act(async () => { pending.resolve(new Blob(["verified-page"], { type: "image/png" })); });
    expect(screen.getByRole("img", { name: "1페이지 고정 검수 이미지" })).toBeTruthy();
  });

  it("같은 고정 페이지로 복귀하면 새 권한을 확인한 뒤 PNG를 다시 읽는다", async () => {
    let visibility: DocumentVisibilityState = "visible";
    vi.spyOn(document, "visibilityState", "get").mockImplementation(() => visibility);
    const singlePage = { ...shareView(), pages: pages.slice(0, 1) }, renewedView = deferred<PinnedShareView>();
    mocks.view.mockResolvedValueOnce(singlePage).mockImplementationOnce(() => renewedView.promise);
    render(<Harness />);
    const original = await screen.findByRole("img", { name: "1페이지 고정 검수 이미지" });
    const originalUrl = original.getAttribute("src");

    act(() => { visibility = "hidden"; document.dispatchEvent(new Event("visibilitychange")); });
    expect(screen.queryByRole("img")).toBeNull();
    expect(revokeUrl).toHaveBeenCalledWith(originalUrl);

    act(() => { visibility = "visible"; document.dispatchEvent(new Event("visibilitychange")); });
    await waitFor(() => expect(mocks.view).toHaveBeenCalledTimes(2));
    expect(mocks.image).toHaveBeenCalledOnce();
    expect(screen.queryByRole("img")).toBeNull();
    await act(async () => { renewedView.resolve(singlePage); });
    await waitFor(() => expect(mocks.image).toHaveBeenCalledTimes(2));
    expect(await screen.findByRole("img", { name: "1페이지 고정 검수 이미지" })).toBeTruthy();
  });

  it("숨김 중인 PNG 요청을 취소하고 늦게 도착한 바이트를 표시하지 않는다", async () => {
    let visibility: DocumentVisibilityState = "visible";
    vi.spyOn(document, "visibilityState", "get").mockImplementation(() => visibility);
    const pending = deferred<Blob>();
    let imageSignal: AbortSignal | undefined;
    mocks.image.mockImplementationOnce((_access: unknown, _ordinal: number, signal: AbortSignal) => {
      imageSignal = signal;
      return pending.promise;
    });
    render(<Harness />);
    await waitFor(() => expect(mocks.image).toHaveBeenCalledOnce());
    act(() => { visibility = "hidden"; document.dispatchEvent(new Event("visibilitychange")); });
    if (!imageSignal) throw new Error("PNG 요청의 AbortSignal이 없습니다.");
    expect(imageSignal.aborted).toBe(true);
    await act(async () => { pending.resolve(new Blob(["obsolete-image"], { type: "image/png" })); });
    expect(screen.queryByRole("img")).toBeNull();
    expect(createUrl).not.toHaveBeenCalled();
  });

  it("복귀 직후 focus 검증이 겹쳐도 최신 권한 확인 후 이미지를 한 번 복구한다", async () => {
    let visibility: DocumentVisibilityState = "visible";
    vi.spyOn(document, "visibilityState", "get").mockImplementation(() => visibility);
    const earlier = deferred<PinnedShareView>();
    mocks.view.mockResolvedValueOnce(shareView()).mockImplementationOnce(() => earlier.promise)
      .mockResolvedValueOnce(shareView());
    render(<Harness />);
    await screen.findByRole("img", { name: "1페이지 고정 검수 이미지" });
    act(() => { visibility = "hidden"; document.dispatchEvent(new Event("visibilitychange")); });
    act(() => { visibility = "visible"; document.dispatchEvent(new Event("visibilitychange")); });
    fireEvent(window, new Event("focus"));
    await waitFor(() => expect(mocks.view).toHaveBeenCalledTimes(3));
    await waitFor(() => expect(mocks.image).toHaveBeenCalledTimes(2));
    await act(async () => { earlier.resolve(shareView()); });
    expect(mocks.image).toHaveBeenCalledTimes(2);
    expect(screen.getByRole("img", { name: "1페이지 고정 검수 이미지" })).toBeTruthy();
  });

  it("숨김 중 권한이 회수되면 복귀해도 이전 PNG를 되살리지 않는다", async () => {
    let visibility: DocumentVisibilityState = "visible";
    vi.spyOn(document, "visibilityState", "get").mockImplementation(() => visibility);
    mocks.view.mockResolvedValueOnce(shareView()).mockRejectedValueOnce(new Error("share revoked"));
    render(<Harness />);
    const original = await screen.findByRole("img", { name: "1페이지 고정 검수 이미지" });
    const originalUrl = original.getAttribute("src");
    act(() => { visibility = "hidden"; document.dispatchEvent(new Event("visibilitychange")); });
    expect(screen.queryByRole("img")).toBeNull();
    expect(revokeUrl).toHaveBeenCalledWith(originalUrl);

    act(() => { visibility = "visible"; document.dispatchEvent(new Event("visibilitychange")); });
    await screen.findByRole("heading", { name: "고정 검수본을 열 수 없어요" });
    // 안내 화면의 장식 장면은 검수 이미지가 아니다. 검수 PNG는 이름으로도 주소로도 남지 않는다.
    expect(screen.queryByRole("img", { name: /고정 검수 이미지/u })).toBeNull();
    expect([...document.querySelectorAll("img")].map((image) => image.getAttribute("src"))).not.toContain(originalUrl);
    expect(mocks.image).toHaveBeenCalledOnce();
    expect(createUrl).toHaveBeenCalledOnce();
  });

  it("숨김 중 링크가 바뀌면 새 링크 권한 확인 전까지 이전 PNG를 표시하지 않는다", async () => {
    let visibility: DocumentVisibilityState = "visible";
    vi.spyOn(document, "visibilityState", "get").mockImplementation(() => visibility);
    const nextToken = "B".repeat(43), nextView = deferred<PinnedShareView>();
    mocks.view.mockResolvedValueOnce(shareView()).mockImplementationOnce(() => nextView.promise);
    mocks.image.mockResolvedValueOnce(new Blob(["old"], { type: "image/png" }))
      .mockResolvedValueOnce(new Blob(["new-new"], { type: "image/png" }));
    render(<MemoryRouter initialEntries={[`/production/pinned-review#token=${TOKEN}`]}>
      <ReviewLinkNavigation token={nextToken} />
      <Routes><Route path="/production/pinned-review" element={<StudioPinnedReviewSharePage />} /></Routes>
    </MemoryRouter>);
    const original = await screen.findByRole("img", { name: "1페이지 고정 검수 이미지" });
    const originalUrl = original.getAttribute("src");
    act(() => { visibility = "hidden"; document.dispatchEvent(new Event("visibilitychange")); });
    fireEvent.click(screen.getByRole("button", { name: "검수 링크 전환" }));
    // 안내 화면의 장식 장면은 검수 이미지가 아니다. 검수 PNG는 이름으로도 주소로도 남지 않는다.
    expect(screen.queryByRole("img", { name: /고정 검수 이미지/u })).toBeNull();
    expect([...document.querySelectorAll("img")].map((image) => image.getAttribute("src"))).not.toContain(originalUrl);
    expect(revokeUrl).toHaveBeenCalledWith(originalUrl);
    expect(mocks.image).toHaveBeenCalledOnce();

    act(() => { visibility = "visible"; document.dispatchEvent(new Event("visibilitychange")); });
    await waitFor(() => expect(mocks.view).toHaveBeenLastCalledWith({ token: nextToken }));
    expect(screen.queryByRole("img")).toBeNull();
    await act(async () => { nextView.resolve({ ...shareView(), title: "새 고정 검수본" }); });
    expect(await screen.findByRole("img", { name: "1페이지 고정 검수 이미지" })).toBeTruthy();
    expect(mocks.image).toHaveBeenLastCalledWith({ token: nextToken }, 0, expect.any(AbortSignal));
    expect(screen.getByRole("img").getAttribute("src")).not.toBe(originalUrl);
  });

  it("이미지 로드가 실패하면 이미지 영역에 오류와 다시 불러오기 버튼을 보여주고 재시도한다", async () => {
    mocks.image
      .mockRejectedValueOnce(new Error("network down"))
      .mockImplementation(async (_access: unknown, ordinal: number) => new Blob([`page-${ordinal}`], { type: "image/png" }));
    render(<Harness />);
    await screen.findByRole("heading", { name: "외부 콘티 검토" });
    const retry = await screen.findByRole("button", { name: "이미지 다시 불러오기" });
    fireEvent.click(retry);
    expect(await screen.findByRole("img", { name: "1페이지 고정 검수 이미지" })).toBeTruthy();
    expect(mocks.image).toHaveBeenCalledTimes(2);
  });

  it("opens only the token-scoped immutable pages and changes images by exact ordinal", async () => {
    render(<Harness />);
    expect(await screen.findByRole("heading", { name: "외부 콘티 검토" })).toBeTruthy();
    await waitFor(() => expect(mocks.view).toHaveBeenCalledWith({ token: TOKEN }));
    await waitFor(() => expect(mocks.image).toHaveBeenCalledWith({ token: TOKEN }, 0, expect.any(AbortSignal)));
    expect(screen.getByRole("img", { name: "1페이지 고정 검수 이미지" }).getAttribute("src")).toBe("blob:review-6");
    fireEvent.click(screen.getByRole("button", { name: "다음 페이지" }));
    await waitFor(() => expect(mocks.image).toHaveBeenCalledWith({ token: TOKEN }, 2, expect.any(AbortSignal)));
    expect(await screen.findByRole("img", { name: "3페이지 고정 검수 이미지" })).toBeTruthy();
    expect(screen.getByText(/현재 원고가 아닌 고정 검수 이미지/)).toBeTruthy();
  });

  it("records a comment against only the selected immutable page and refreshes authority", async () => {
    const recorded = { id: "22222222-2222-4222-8222-222222222222", pageOrdinal: 0, reviewerName: "멘토", body: "첫 컷을 조금 더 길게 보여 주세요.", createdAt: "2026-09-23T00:00:00.000Z" };
    mocks.feedback.mockResolvedValue(recorded);
    mocks.view.mockResolvedValueOnce(shareView()).mockResolvedValueOnce(shareView("commenter", [recorded]));
    render(<Harness />);
    await screen.findByRole("heading", { name: "외부 콘티 검토" });
    fireEvent.change(screen.getByLabelText("검토자 이름"), { target: { value: "멘토" } });
    fireEvent.change(screen.getByLabelText("의견"), { target: { value: recorded.body } });
    fireEvent.click(screen.getByRole("button", { name: "의견 기록" }));
    await waitFor(() => expect(mocks.feedback).toHaveBeenCalledWith({ token: TOKEN }, expect.objectContaining({ pageOrdinal: 0, reviewerName: "멘토", body: recorded.body })));
    expect(await screen.findByText(recorded.body)).toBeTruthy();
    expect(mocks.view).toHaveBeenCalledTimes(2);
  });

  it("reuses the same feedback id when an uncertain response is retried", async () => {
    const recorded = { id: "22222222-2222-4222-8222-222222222222", pageOrdinal: 0, reviewerName: "멘토", body: "응답 유실 뒤에도 한 번만 남아야 합니다.", createdAt: "2026-09-23T00:00:00.000Z" };
    mocks.feedback.mockRejectedValueOnce(new Error("uncertain")).mockResolvedValueOnce(recorded);
    mocks.view.mockResolvedValueOnce(shareView()).mockResolvedValueOnce(shareView("commenter", [recorded]));
    render(<Harness />);
    await screen.findByRole("heading", { name: "외부 콘티 검토" });
    fireEvent.change(screen.getByLabelText("검토자 이름"), { target: { value: recorded.reviewerName } });
    fireEvent.change(screen.getByLabelText("의견"), { target: { value: recorded.body } });
    const submit = screen.getByRole("button", { name: "의견 기록" });
    fireEvent.click(submit);
    expect(await screen.findByText(/같은 내용으로 다시 시도하면 중복 의견을 만들지 않아요/)).toBeTruthy();
    fireEvent.click(submit);
    await waitFor(() => expect(mocks.feedback).toHaveBeenCalledTimes(2));
    const first = mocks.feedback.mock.calls[0]![1];
    const second = mocks.feedback.mock.calls[1]![1];
    expect(second.id).toBe(first.id);
    expect(second).toMatchObject({ pageOrdinal: 0, reviewerName: recorded.reviewerName, body: recorded.body });
    expect(await screen.findByText(recorded.body)).toBeTruthy();
  });

  it("renders public showcase shares without a private token and keeps them read-only", async () => {
    mocks.view.mockResolvedValue({ ...shareView("viewer"), purpose: "showcase" as const, rightsStatement: "작가의 공개 동의를 확인했습니다." });
    render(<Harness initial={`/showcase/reviews/${SHARE_ID}`} />);
    expect(await screen.findByText((_, element) => element?.textContent === "ToonStudio · 공개 전시본")).toBeTruthy();
    expect(mocks.view).toHaveBeenCalledWith({ publicId: SHARE_ID });
    expect(screen.getByRole("heading", { name: "열람 전용 링크" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "의견 기록" })).toBeNull();
    expect(screen.getByText("작가의 공개 동의를 확인했습니다.")).toBeTruthy();
  });

  it("rejects an ambiguous URL that contains both a public id and private token", async () => {
    render(<Harness initial={`/showcase/reviews/${SHARE_ID}#token=${TOKEN}`} />);
    expect(await screen.findByRole("heading", { name: "고정 검수본을 열 수 없어요" })).toBeTruthy();
    expect(screen.getByText("검토 링크가 올바르지 않아요.")).toBeTruthy();
    expect(mocks.view).not.toHaveBeenCalled();
  });

  it("explains likely causes and offers next steps instead of a dead end", async () => {
    render(<Harness initial={`/showcase/reviews/${SHARE_ID}#token=${TOKEN}`} />);
    await screen.findByRole("heading", { name: "고정 검수본을 열 수 없어요" });
    expect(screen.getByText(/링크 끝부분\(#token=…\)이 복사 중에 잘렸을 수 있어요/u)).toBeTruthy();
    expect(screen.getByText("링크를 보낸 분께 새 검수 링크를 요청해 주세요.")).toBeTruthy();
    // 모호한 주소는 다시 시도해도 같은 결과이므로 재시도 대신 다른 길을 연다.
    expect(screen.queryByRole("button", { name: "다시 시도" })).toBeNull();
    expect(screen.getByRole("link", { name: "공개 검수본 보기" }).getAttribute("href")).toBe("/showcase/reviews");
    openMore();
    expect(screen.getByRole("menuitem", { name: "샘플 검수 화면 둘러보기" }).getAttribute("href"))
      .toBe("/production/projects/sample-project/episodes/episode-12");
  });

  it("게스트 결정 링크는 계정 없이 승인하고 최신 버전 안내를 보여 준다", async () => {
    mocks.view.mockResolvedValue({
      ...shareView(),
      guestDecision: "approve-or-request-changes",
      versionPolicy: "latest-only",
      downloadPolicy: "blocked",
      decisions: [],
    });
    render(<Harness />);
    expect(await screen.findByText(/최신 버전만 보여 주는 링크/)).toBeTruthy();
    expect(screen.getByText(/앱 내 다운로드가 제한된 링크/)).toBeTruthy();
    const nameInputs = screen.getAllByLabelText("검토자 이름");
    fireEvent.change(nameInputs[0]!, { target: { value: "PD" } });
    fireEvent.click(screen.getByRole("button", { name: "승인" }));
    await waitFor(() => expect(mocks.decision).toHaveBeenCalledWith(
      { token: TOKEN },
      expect.objectContaining({ reviewerName: "PD", decision: "approved" }),
    ));
    expect(await screen.findByText("승인을 기록했어요.")).toBeTruthy();
  });

  describe("보낸 의견을 계속 보이기", () => {
    // 서버는 손님에게 의견을 돌려주지 않는다(feedback은 늘 빈 목록이다).
    const recorded = (body: string, pageOrdinal = 0) => ({ id: "22222222-2222-4222-8222-222222222222", pageOrdinal,
      reviewerName: "김편집", body, createdAt: "2026-12-24T00:00:00.000Z" });
    const send = async (body: string) => {
      fireEvent.change(screen.getByLabelText("검토자 이름"), { target: { value: "김편집" } });
      fireEvent.change(screen.getByLabelText("의견"), { target: { value: body } });
      fireEvent.click(screen.getByRole("button", { name: "의견 기록" }));
      await waitFor(() => expect(mocks.feedback).toHaveBeenCalled());
    };

    it("보낸 뒤에도, 링크를 다시 열어도 자기가 보낸 의견이 남는다", async () => {
      mocks.feedback.mockResolvedValue(recorded("첫 컷이 길어요"));
      const opened = render(<Harness />);
      await screen.findByRole("heading", { name: "외부 콘티 검토" });
      await send("첫 컷이 길어요");
      expect(await screen.findByText("첫 컷이 길어요")).toBeTruthy();
      opened.unmount();

      render(<Harness />);
      expect(await screen.findByText("첫 컷이 길어요")).toBeTruthy();
      expect(screen.getByRole("group", { name: "1페이지 의견" })).toBeTruthy();
    });

    it("다른 공유 링크에는 보이지 않는다", async () => {
      mocks.feedback.mockResolvedValue(recorded("첫 컷이 길어요"));
      const opened = render(<Harness />);
      await screen.findByRole("heading", { name: "외부 콘티 검토" });
      await send("첫 컷이 길어요");
      await screen.findByText("첫 컷이 길어요");
      opened.unmount();

      mocks.view.mockResolvedValue({ ...shareView(), id: "33333333-3333-4333-8333-333333333333", title: "다른 회차" });
      render(<Harness />);
      await screen.findByRole("heading", { name: "다른 회차" });
      expect(screen.queryByText("첫 컷이 길어요")).toBeNull();
    });

    it("찍은 자리는 글이 아니라 그림 위의 번호로 보인다", async () => {
      Object.defineProperty(Element.prototype, "scrollIntoView", { configurable: true, value: vi.fn() });
      mocks.feedback.mockResolvedValue(recorded("[핀 위치 가로 50% · 세로 50%] 손 모양 확인"));
      render(<Harness />);
      await screen.findByRole("img", { name: "1페이지 고정 검수 이미지" });
      fireEvent.click(screen.getByRole("button", { name: "자리 찍기" }));
      // 키보드로 누르면 가운데를 찍는다.
      fireEvent.click(screen.getByRole("button", { name: "핀 위치 찍기" }), { clientX: 0, clientY: 0 });
      await send("손 모양 확인");
      expect(mocks.feedback.mock.calls[0]?.[1]).toMatchObject({ body: "[핀 위치 가로 50% · 세로 50%] 손 모양 확인" });
      expect(await screen.findByText("손 모양 확인")).toBeTruthy();
      const pin = screen.getByRole("button", { name: "1번 의견" });
      expect([pin.textContent, pin.style.left, pin.style.top]).toEqual(["1", "50%", "50%"]);
      Reflect.deleteProperty(Element.prototype, "scrollIntoView");
    });

    it("다른 페이지에 보낸 의견도 묶어 보이고, 번호를 누르면 그 페이지로 간다", async () => {
      localStorage.setItem("toonstudio:pinned-review-sent-feedback", JSON.stringify({ [SHARE_ID]: { expiresAt: "2030-09-23T00:00:00.000Z",
        items: [recorded("[핀 위치 가로 10% · 세로 20%] 마지막 컷 확인", 2)] } }));
      render(<Harness />);
      const group = await screen.findByRole("group", { name: "3페이지 의견" });
      expect(group.textContent).toContain("마지막 컷 확인");
      await screen.findByRole("img", { name: "1페이지 고정 검수 이미지" });
      expect(screen.queryByRole("button", { name: "1번 의견" })).toBeNull(); // 지금 보는 1페이지에는 핀이 없다
      fireEvent.click(screen.getByRole("button", { name: "1번 의견의 자리 보기" }));
      expect(await screen.findByRole("img", { name: "3페이지 고정 검수 이미지" })).toBeTruthy();
      expect(screen.getByRole("button", { name: "1번 의견" }).style.top).toBe("20%");
    });
  });

  it("영어로 연 검수 링크에는 한글이 없다", async () => {
    const initialI18n = useI18n.getState();
    useI18n.setState({ lang: "en" });
    try {
      const english = { ...shareView(), title: "Episode 12 layout", instructions: "Check the pacing.",
        guestDecision: "approve-or-request-changes" as const, versionPolicy: "latest-only" as const, downloadPolicy: "blocked" as const,
        decisions: [{ id: "44444444-4444-4444-8444-444444444444", reviewerName: "외부 검수자", decision: "changes-requested" as const, note: "Slow down",
          revisionFingerprint: "c".repeat(64), createdAt: "2026-12-24T00:00:00.000Z" }] };
      const opening = deferred<PinnedShareView>();
      mocks.view.mockImplementationOnce(() => opening.promise);
      mocks.view.mockResolvedValue(english);
      const { container } = render(<Harness />);
      const words = () => [container.textContent ?? "", ...[...container.querySelectorAll("*")].flatMap((node) =>
        ["aria-label", "alt", "placeholder", "title"].map((name) => node.getAttribute(name) ?? ""))].join(" ");
      expect(words()).not.toMatch(/[가-힣]/u);
      await act(async () => { opening.resolve(english); });
      await screen.findByRole("img", { name: "Page 1, pinned review image" });
      expect(words()).not.toMatch(/[가-힣]/u);

      fireEvent.change(screen.getAllByLabelText("Your name")[0]!, { target: { value: "PD" } });
      fireEvent.click(screen.getByRole("button", { name: "Approve" }));
      await screen.findByText("Approval recorded.");
      expect(words()).not.toMatch(/[가-힣]/u);
    } finally { useI18n.setState(initialI18n); }
  });

  it("보기만 하는 링크에서 보지 못하는 의견을 «없다»고 말하지 않는다", async () => {
    mocks.view.mockResolvedValue(shareView("viewer"));
    render(<Harness />);
    await screen.findByRole("heading", { name: "열람 전용 링크" });
    expect(screen.queryByText(/아직 의견이 없어요/u)).toBeNull();
  });
});
