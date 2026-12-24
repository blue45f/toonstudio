// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PinnedShareCreate, PinnedShareOwnerView } from "@toonstudio/studio-project-model/pinned-review-share";

import { persistSession } from "@/domains/auth/public/session/auth-session-state";
import { useI18n } from "@/shared/lib/i18n";
import { reviewProductionFixture } from "../production/studio-review-production-test-fixture";
import { StudioPinnedReviewShareManager } from "./StudioPinnedReviewShareManager";

const mocks = vi.hoisted(() => ({ list: vi.fn(), sources: vi.fn(), create: vi.fn(), revoke: vi.fn(), preview: vi.fn() }));
vi.mock("../../virtual-space/studio-virtual-space-review-preview", () => ({ getStudioVirtualSpaceReviewPreview: mocks.preview }));
vi.mock("./studio-pinned-review-share-client", () => ({
  listPinnedReviewShares: mocks.list,
  listPinnedReviewShareSources: mocks.sources,
  createPinnedReviewShare: mocks.create,
  revokePinnedReviewShare: mocks.revoke,
}));

const IDS = [
  "11111111-1111-4111-8111-111111111111",
  "22222222-2222-4222-8222-222222222222",
  "33333333-3333-4333-8333-333333333333",
  "44444444-4444-4444-8444-444444444444",
] as const;
const page = { ordinal: 0, sha256: "a".repeat(64), byteLength: 4096, mediaType: "image/png" as const, width: 800, height: 1200 };
const approved = () => {
  const value = reviewProductionFixture().verified;
  return { ...value, review: { ...value.review, status: "approved" as const } };
};
function ownerView(input: PinnedShareCreate, revokedAt: string | null = null): PinnedShareOwnerView {
  return { id: input.id, input, createdAt: "2026-09-23T00:00:00.000Z", expiresAt: "2030-09-23T00:00:00.000Z", revokedAt, feedback: [] };
}

type CreateResult = { readonly share: PinnedShareOwnerView; readonly token: string | null; readonly replayed: boolean };

const initialI18n = useI18n.getState();

beforeEach(() => {
  vi.clearAllMocks();
  useI18n.setState({ lang: "ko" });
  persistSession({ user: { id: "owner" }, token: null });
  mocks.sources.mockResolvedValue({ subject: approved().subject, pages: [page], nextOffset: null, approved: true, expiresAt: "2030-09-23T00:00:00.000Z" });
  mocks.list.mockResolvedValue({ items: [], nextCursor: null });
  let index = 0;
  vi.spyOn(crypto, "randomUUID").mockImplementation(() => IDS[index++ % IDS.length]);
});
afterEach(() => {
  cleanup();
  persistSession(null);
  vi.restoreAllMocks();
  useI18n.setState(initialI18n);
});

async function openManager() {
  render(<StudioPinnedReviewShareManager verified={approved()} />);
  fireEvent.click(screen.getByText("외부 검토·멘토링·전시 링크"));
  await screen.findByText("1페이지");
}

describe("immutable review share manager", () => {
  it("creates a bounded private comment link and exposes its token only in the returned one-time URL", async () => {
    mocks.create.mockImplementation(async (_workId: string, input: PinnedShareCreate) => ({ share: ownerView(input), token: "A".repeat(43), replayed: false }));
    await openManager();
    fireEvent.click(screen.getByRole("button", { name: "고정 공유 링크 만들기" }));
    await waitFor(() => expect(mocks.create).toHaveBeenCalledOnce());
    const [workId, input] = mocks.create.mock.calls[0] as [string, PinnedShareCreate];
    expect(workId).toBe(approved().subject.workId);
    expect(input).toMatchObject({ subject: approved().subject, purpose: "external-review", role: "commenter", pageOrdinals: [0], publicationConsent: false });
    const link = await screen.findByRole("textbox", { name: "공유 링크" }) as HTMLInputElement;
    expect(link.value).toContain("/production/pinned-review#token=");
    expect(link.value).not.toContain("?token=");
    expect(link.value).toContain("A".repeat(43));
    expect(mocks.list).toHaveBeenCalledTimes(2);
  });

  it("summarizes the ready-to-use defaults and keeps rarely changed settings folded", async () => {
    await openManager();
    const summary = document.querySelector("[data-share-summary]");
    expect(summary?.textContent).toBe("외부 검토 · 열람·댓글 · 3일 · 워터마크 표시 · 앱 내 다운로드 제한 · 1페이지");
    const details = screen.getByText(/세부 설정/).closest("details");
    expect(details?.open).toBe(false);
    expect(details?.textContent).toContain("유효 시간");
    expect((screen.getByRole("button", { name: "고정 공유 링크 만들기" }) as HTMLButtonElement).disabled).toBe(false);
  });

  it("offers no handoff link that opens nowhere", async () => {
    // «컷 단위 어시스턴트 전달»은 받는 주소가 없는 링크를 만들고, 컷과 레이어를 이름으로 지어냈다.
    await openManager();
    expect(screen.queryByRole("button", { name: /어시스턴트 전달/u })).toBeNull();
  });

  it("reuses stable request identities after an uncertain failure and explains that replayed private tokens are not shown twice", async () => {
    mocks.create.mockRejectedValueOnce(new Error("uncertain")).mockImplementationOnce(async (_workId: string, input: PinnedShareCreate) => ({ share: ownerView(input), token: null, replayed: true }));
    await openManager();
    const create = screen.getByRole("button", { name: "고정 공유 링크 만들기" });
    fireEvent.click(create);
    await screen.findByText(/같은 입력으로 다시 시도하면 중복 생성하지 않아요/);
    fireEvent.click(create);
    await waitFor(() => expect(mocks.create).toHaveBeenCalledTimes(2));
    const first = mocks.create.mock.calls[0]?.[1] as PinnedShareCreate;
    const second = mocks.create.mock.calls[1]?.[1] as PinnedShareCreate;
    expect(second.id).toBe(first.id);
    expect(second.operationId).toBe(first.operationId);
    expect(await screen.findByText(/비공개 토큰은 다시 표시되지 않으므로/)).toBeTruthy();
    expect(screen.queryByRole("textbox", { name: "공유 링크" })).toBeNull();
  });

  it("requires approved source, stated rights and explicit consent before creating a read-only public showcase", async () => {
    mocks.create.mockImplementation(async (_workId: string, input: PinnedShareCreate) => ({ share: ownerView(input), token: null, replayed: false }));
    await openManager();
    fireEvent.change(screen.getByLabelText("사용 목적"), { target: { value: "showcase" } });
    const create = screen.getByRole("button", { name: "고정 공유 링크 만들기" }) as HTMLButtonElement;
    expect(create.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("공개 권리 확인 근거"), { target: { value: "작가가 이 승인본의 공개 권리를 확인했습니다." } });
    fireEvent.click(screen.getByRole("checkbox", { name: /명시적으로 동의해요/ }));
    expect(create.disabled).toBe(false);
    fireEvent.click(create);
    await waitFor(() => expect(mocks.create).toHaveBeenCalledOnce());
    const input = mocks.create.mock.calls[0]?.[1] as PinnedShareCreate;
    expect(input).toMatchObject({ purpose: "showcase", role: "viewer", rightsStatement: "작가가 이 승인본의 공개 권리를 확인했습니다.", publicationConsent: true });
    const link = await screen.findByRole("textbox", { name: "공유 링크" }) as HTMLInputElement;
    expect(link.value).toContain(`/showcase/reviews/${input.id}`);
    expect(link.value).not.toContain("token=");
  });

  it("fails closed when the server no longer considers the locally approved review publishable", async () => {
    mocks.sources.mockResolvedValue({ subject: approved().subject, pages: [page], nextOffset: null, approved: false, expiresAt: "2030-09-23T00:00:00.000Z" });
    await openManager();
    fireEvent.change(screen.getByLabelText("사용 목적"), { target: { value: "showcase" } });
    expect((await screen.findByRole("alert")).textContent).toContain("공개 전시는 승인된 검수본에서만 만들 수 있어요.");
    expect((screen.getByRole("checkbox", { name: /명시적으로 동의해요/ }) as HTMLInputElement).disabled).toBe(true);
    expect((screen.getByRole("button", { name: "고정 공유 링크 만들기" }) as HTMLButtonElement).disabled).toBe(true);
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it("removes one-time links and private share lists immediately when the account changes", async () => {
    let resolve!: (value: CreateResult) => void;
    mocks.create.mockImplementation((_workId: string, input: PinnedShareCreate) => new Promise<CreateResult>((done) => {
      resolve = done;
      expect(input.subject).toEqual(approved().subject);
    }));
    await openManager();
    fireEvent.click(screen.getByRole("button", { name: "고정 공유 링크 만들기" }));
    await waitFor(() => expect(mocks.create).toHaveBeenCalledOnce());
    const input = mocks.create.mock.calls[0]?.[1] as PinnedShareCreate;

    await act(async () => { persistSession({ user: { id: "other" }, token: null }); });
    expect(screen.queryByText("1페이지")).toBeNull();
    await act(async () => { resolve({ share: ownerView(input), token: "B".repeat(43), replayed: false }); });
    expect(screen.queryByRole("textbox", { name: "공유 링크" })).toBeNull();
  });

  it("does not reuse an ambiguous share identity across accounts", async () => {
    vi.mocked(crypto.randomUUID).mockReset();
    IDS.forEach((id) => vi.mocked(crypto.randomUUID).mockReturnValueOnce(id));
    mocks.create
      .mockRejectedValueOnce(new Error("uncertain"))
      .mockImplementationOnce(async (_workId: string, input: PinnedShareCreate) => ({ share: ownerView(input), token: "C".repeat(43), replayed: false }));

    await openManager();
    fireEvent.click(screen.getByRole("button", { name: "고정 공유 링크 만들기" }));
    await screen.findByText(/같은 입력으로 다시 시도하면 중복 생성하지 않아요/);
    const first = mocks.create.mock.calls[0]?.[1] as PinnedShareCreate;

    await act(async () => { persistSession({ user: { id: "other" }, token: null }); });
    fireEvent.click(screen.getByText("외부 검토·멘토링·전시 링크"));
    await screen.findByText("1페이지");
    fireEvent.click(screen.getByRole("button", { name: "고정 공유 링크 만들기" }));
    await waitFor(() => expect(mocks.create).toHaveBeenCalledTimes(2));
    const second = mocks.create.mock.calls[1]?.[1] as PinnedShareCreate;
    expect(second.id).not.toBe(first.id);
    expect(second.operationId).not.toBe(first.operationId);
  });

  it("clears private share evidence while offline and reloads it after reconnection", async () => {
    let online = true;
    vi.spyOn(navigator, "onLine", "get").mockImplementation(() => online);
    mocks.create.mockImplementation(async (_workId: string, input: PinnedShareCreate) => ({ share: ownerView(input), token: "D".repeat(43), replayed: false }));
    await openManager();
    fireEvent.click(screen.getByRole("button", { name: "고정 공유 링크 만들기" }));
    expect(await screen.findByRole("textbox", { name: "공유 링크" })).toBeTruthy();

    online = false;
    act(() => globalThis.dispatchEvent(new Event("offline")));
    await waitFor(() => expect(screen.queryByRole("textbox", { name: "공유 링크" })).toBeNull());
    expect(await screen.findByText(/연결이 복구되고 화면이 활성화되면/)).toBeTruthy();
    expect(screen.queryByText("1페이지")).toBeNull();

    online = true;
    act(() => globalThis.dispatchEvent(new Event("online")));
    expect(await screen.findByText("1페이지")).toBeTruthy();
    expect(mocks.sources.mock.calls.length).toBeGreaterThanOrEqual(2);
  });

  it("revokes an active link without exposing the old private token", async () => {
    const input: PinnedShareCreate = {
      id: IDS[0], operationId: IDS[1], subject: approved().subject, title: "멘토링 제출본", instructions: "",
      purpose: "mentoring", role: "commenter", pageOrdinals: [0], expiresInHours: 72,
      watermark: true, rightsStatement: "", publicationConsent: false,
    };
    const current = ownerView(input);
    mocks.list.mockResolvedValue({ items: [current], nextCursor: null });
    mocks.revoke.mockResolvedValue(ownerView(input, "2026-09-23T01:00:00.000Z"));
    await openManager();
    fireEvent.click(await screen.findByRole("button", { name: "링크 철회" }));
    await waitFor(() => expect(mocks.revoke).toHaveBeenCalledWith(input.subject.workId, input.id));
    expect(await screen.findByText("철회됨")).toBeTruthy();
    expect(screen.queryByRole("textbox", { name: "공유 링크" })).toBeNull();
  });
});

describe("링크로 받은 의견", () => {
  const TITLE = "12화 콘티 검토";
  const HOSTILE = '<img src=x onerror="alert(1)"> <a href="https://evil.example/login">로그인</a> https://evil.example';
  // 지난번에 공유한 판. 지금 열어 둔 검수본과 다르다.
  const older = { ...approved().subject, reviewId: "review-old", revisionId: "snapshot-old", rootGraphHash: "b".repeat(64) };
  const note = (index: number, pageOrdinal: number, body: string, reviewerName = "김편집") => ({
    id: `${String(index).repeat(8)}-5555-4555-8555-555555555555`, pageOrdinal, reviewerName, body,
    createdAt: `2026-12-24T0${index}:00:00.000Z`,
  });
  const received = (id: string, patch: Partial<PinnedShareOwnerView> = {}): PinnedShareOwnerView => ({
    ...ownerView({
      id, operationId: IDS[1], subject: older, title: TITLE, instructions: "", purpose: "external-review", role: "commenter",
      pageOrdinals: [0, 2], expiresInHours: 72, watermark: true, rightsStatement: "", publicationConsent: false,
    }),
    feedback: [
      note(1, 0, "첫 컷이 길어요"),
      note(2, 2, "[핀 위치 가로 50% · 세로 25%] 손 모양 확인", "이피디"),
      note(3, 2, HOSTILE, "모르는 사람"),
    ],
    ...patch,
  });
  const card = async () => {
    const found = (await screen.findByText(TITLE)).closest("article");
    if (!found) throw new Error("공유 카드 누락");
    return within(found);
  };

  it("접어 둔 채로도 의견이 왔는지 알리고, 펼치면 페이지별로 묶어 보인다", async () => {
    mocks.list.mockResolvedValue({ items: [received(IDS[0])], nextCursor: null });
    render(<StudioPinnedReviewShareManager verified={approved()} />);
    expect(await screen.findByText("받은 의견 3")).toBeTruthy();
    expect(screen.queryByText(TITLE)).toBeNull();

    fireEvent.click(screen.getByText("외부 검토·멘토링·전시 링크"));
    const share = await card();
    const first = within(share.getByRole("group", { name: "1페이지 의견" }));
    expect(first.getByText("첫 컷이 길어요")).toBeTruthy();
    expect(first.getByText("김편집")).toBeTruthy();
    const third = within(share.getByRole("group", { name: "3페이지 의견" }));
    // 자리는 글이 아니라 번호로 보인다.
    expect(third.getByText("손 모양 확인")).toBeTruthy();
    expect(third.queryByText(/핀 위치/u)).toBeNull();
  });

  it("모르는 사람이 쓴 글은 글자로만 보인다", async () => {
    mocks.list.mockResolvedValue({ items: [received(IDS[0])], nextCursor: null });
    await openManager();
    const share = await card();
    const text = share.getByText(HOSTILE);
    expect(text.children).toHaveLength(0);
    expect(share.queryByRole("link")).toBeNull();
    expect(share.queryByRole("img")).toBeNull();
  });

  it("찍은 자리를 그때 공유한 판의 페이지 그림 위에 번호로 보인다", async () => {
    mocks.list.mockResolvedValue({ items: [received(IDS[0])], nextCursor: null });
    mocks.preview.mockImplementation(async () => ({ ok: true, subject: older, nextCursor: null, previews: [
      { ordinal: 2, sha256: "c".repeat(64), mediaType: "image/png", byteLength: 10, url: "https://preview.example/page-3", expiresAt: Date.now() + 30_000,
        mapping: { status: "unmapped", reason: "legacy-review" } },
    ] }));
    await openManager();
    const share = await card();
    const third = within(share.getByRole("group", { name: "3페이지 의견" }));
    expect(mocks.preview).not.toHaveBeenCalled();
    fireEvent.click(third.getByRole("button", { name: "그림에서 보기" }));

    const picture = await third.findByRole("img", { name: "3페이지 그림" });
    expect(picture.getAttribute("src")).toBe("https://preview.example/page-3");
    // 지금 열어 둔 검수본이 아니라 그 링크가 고정한 판을, 그 페이지부터 읽는다.
    expect(mocks.preview).toHaveBeenCalledWith(older, `1.${"f".repeat(64)}`);
    const pins = third.getAllByRole("button", { name: /번 의견$/u });
    expect(pins.map((pin) => [pin.textContent, pin.style.left, pin.style.top])).toEqual([["1", "50%", "25%"]]);

    fireEvent.click(pins[0]!);
    expect(third.getByText("손 모양 확인").closest("li")?.getAttribute("aria-current")).toBe("true");
  });

  it("목록의 번호를 누르면 그 페이지 그림을 열고 찍은 자리로 옮긴다", async () => {
    mocks.list.mockResolvedValue({ items: [received(IDS[0])], nextCursor: null });
    mocks.preview.mockImplementation(async () => ({ ok: true, subject: older, nextCursor: null, previews: [
      { ordinal: 2, sha256: "c".repeat(64), mediaType: "image/png", byteLength: 10, url: "https://preview.example/page-3", expiresAt: Date.now() + 30_000,
        mapping: { status: "unmapped", reason: "legacy-review" } },
    ] }));
    // 1000×8000으로 그려진 긴 페이지.
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue(DOMRect.fromRect({ width: 1_000, height: 8_000 }));
    const scrollTo = vi.fn();
    Object.defineProperty(Element.prototype, "scrollTo", { configurable: true, value: scrollTo });
    try {
      await openManager();
      const third = within((await card()).getByRole("group", { name: "3페이지 의견" }));
      expect(third.queryByRole("button", { name: "3번 의견의 자리 보기" })).toBeNull(); // 자리를 찍지 않은 의견
      const spot = third.getByRole("button", { name: "1번 의견의 자리 보기" });
      fireEvent.click(spot);
      const picture = await third.findByRole("img", { name: "3페이지 그림" });
      // 비율을 모르는 옛 검수본은 그림이 온 뒤에 옮긴다. 먼저 옮기면 그림이 펴지며 자리가 어긋난다.
      expect(scrollTo).not.toHaveBeenCalled();
      Object.defineProperties(picture, { naturalWidth: { value: 1_000 }, naturalHeight: { value: 8_000 } });
      fireEvent.load(picture);
      expect(scrollTo).toHaveBeenLastCalledWith({ left: 500, top: 2_000 });
      // 손으로 다른 곳을 보다가 같은 번호를 다시 눌러도 그 자리로 돌아간다.
      fireEvent.click(spot);
      expect(scrollTo).toHaveBeenCalledTimes(2);
    } finally { Reflect.deleteProperty(Element.prototype, "scrollTo"); }
  });

  it("그림을 불러오지 못하면 글은 그대로 두고 다시 시도하게 한다", async () => {
    mocks.list.mockResolvedValue({ items: [received(IDS[0])], nextCursor: null });
    mocks.preview.mockResolvedValue({ ok: false, reason: "preview-unavailable" });
    await openManager();
    const third = within((await card()).getByRole("group", { name: "3페이지 의견" }));
    fireEvent.click(third.getByRole("button", { name: "그림에서 보기" }));
    fireEvent.click(await third.findByRole("button", { name: "그림 다시 불러오기" }));
    await waitFor(() => expect(mocks.preview).toHaveBeenCalledTimes(2));
    expect(third.getByText("손 모양 확인")).toBeTruthy();
  });

  it("철회한 링크로 받은 의견도 남고, 공유가 많아도 끝까지 읽어 최근 공유부터 보인다", async () => {
    const recent = received(IDS[2], { createdAt: "2026-12-24T00:00:00.000Z", feedback: [note(4, 0, "새로 온 의견")] });
    mocks.list.mockImplementation(async (_workId: string, cursor: string | null) => cursor
      ? { items: [recent], nextCursor: null }
      : { items: [received(IDS[0], { revokedAt: "2026-09-24T00:00:00.000Z" })], nextCursor: IDS[0] });
    await openManager();
    await screen.findByText("새로 온 의견");
    expect(screen.getByText("첫 컷이 길어요")).toBeTruthy();
    expect(screen.getByText("받은 의견 4")).toBeTruthy();
    const order = screen.getAllByRole("article").map((item) => within(item).queryByText("새로 온 의견") !== null);
    expect(order).toEqual([true, false]);
  });

  it("영어 화면에는 한글이 없다", async () => {
    useI18n.setState({ lang: "en" });
    mocks.list.mockResolvedValue({ items: [received(IDS[0], {
      feedback: [note(1, 0, "Too long", "Kim"), note(2, 2, "[핀 위치 가로 50% · 세로 25%] Check the hand", "Lee")],
    })], nextCursor: null });
    mocks.preview.mockResolvedValue({ ok: false, reason: "preview-unavailable" });
    render(<StudioPinnedReviewShareManager verified={approved()} />);
    fireEvent.click(await screen.findByText("Comments 2"));
    const group = await screen.findByRole("group", { name: "Comments on page 3" });
    fireEvent.click(within(group).getByRole("button", { name: "Show on page" }));
    await within(group).findByRole("button", { name: "Load picture again" });
    for (const section of screen.getAllByRole("group", { name: /^Comments on page/u })) expect(section.textContent).not.toMatch(/[가-힣]/u);
  });
});
