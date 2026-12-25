// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { MarketWishlistPage } from "./MarketWishlistPage";
import { useMarketResourceDetail } from "../hooks/use-market-resource-detail";
import { persistSession } from "@/domains/auth/public/session/auth-session-state";
import type { CreatorMarketplaceResourceRecord } from "@/shared/lib/creator-marketplace-resource-contract";
import { CREATOR_MARKETPLACE_STARTER_RECORDS } from "@/shared/lib/creator-marketplace-starter-catalog";

vi.mock("../hooks/use-market-resource-detail", () => ({ useMarketResourceDetail: vi.fn() }));
vi.mock("../components/MarketResourceCard", () => ({
  MarketResourceCard: ({
    record,
    returnTo,
    onQuickPreview,
  }: {
    record: CreatorMarketplaceResourceRecord;
    returnTo?: string;
    onQuickPreview?: (record: CreatorMarketplaceResourceRecord) => void;
  }) => (
    <div data-testid={`wishlist-card-${record.id}`} data-return-to={returnTo ?? ""}>
      <h2>{record.name}</h2>
      {onQuickPreview ? (
        <button type="button" onClick={() => onQuickPreview(record)}>
          미리보기
        </button>
      ) : null}
    </div>
  ),
}));
const detail = vi.mocked(useMarketResourceDetail);
// 비로그인(게스트) 상태에서는 찜이 게스트 파티션 키에 저장된다(소유자 스코프).
const key = "toonspectrum:market:wishlist:guest";
const reload = vi.fn();
const absent = { record: null, loading: false, notFound: true, error: null, staleSavedAt: null, reload };
beforeEach(() => {
  persistSession(null);
  localStorage.clear();
  HTMLDialogElement.prototype.showModal = vi.fn(function (this: HTMLDialogElement) {
    this.setAttribute("open", "");
  });
  HTMLDialogElement.prototype.close = vi.fn(function (this: HTMLDialogElement) {
    this.removeAttribute("open");
  });
  vi.clearAllMocks();
  detail.mockReturnValue(absent);
});
afterEach(() => { cleanup(); persistSession(null); localStorage.clear(); vi.restoreAllMocks(); });
function mount(ids: string[]) {
  localStorage.setItem(key, JSON.stringify(ids));
  return render(<MemoryRouter initialEntries={["/market/wishlist"]}><MarketWishlistPage /></MemoryRouter>);
}

describe("서버 소재 찜 목록", () => {
  it("내장 목록에 없는 ID도 서버 상세 결과로 표시한다", () => {
    const source = CREATOR_MARKETPLACE_STARTER_RECORDS[0];
    if (!source) throw new Error("소재 fixture가 필요합니다");
    detail.mockReturnValue({ ...absent, notFound: false, record: { ...source, id: "server-only", name: "서버에 게시된 소재" } });
    mount(["server-only"]);
    expect(detail).toHaveBeenCalledWith("server-only");
    expect(screen.getByRole("heading", { name: "서버에 게시된 소재" })).toBeTruthy();
    expect(screen.getByTestId("wishlist-card-server-only").getAttribute("data-return-to")).toBe("/market/wishlist");
    expect(screen.queryByText("찜한 소재가 아직 없어요")).toBeNull();
  });
  it("비공개 항목을 조용히 숨기지 않고 사용자가 직접 제거할 수 있다", () => {
    mount(["unavailable"]);
    expect(screen.getByRole("heading", { name: "현재 공개되지 않은 소재예요" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "다시 확인" }));
    expect(reload).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole("button", { name: "찜 해제" }));
    expect(screen.getByRole("heading", { name: "찜한 소재가 아직 없어요" })).toBeTruthy();
    expect(JSON.parse(localStorage.getItem(key) ?? "null")).toEqual([]);
  });
  it("저장 실패 시 삭제가 성공한 것처럼 표시하지 않는다", () => {
    mount(["unavailable"]);
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("quota"); });
    fireEvent.click(screen.getByRole("button", { name: "찜 해제" }));
    expect(screen.getByRole("alert").textContent).toContain("저장하지 못했어요");
    expect(screen.getByRole("heading", { name: "현재 공개되지 않은 소재예요" })).toBeTruthy();
    expect(JSON.parse(localStorage.getItem(key) ?? "null")).toEqual(["unavailable"]);
  });
  it("열두 개씩 확인하여 긴 찜 목록의 요청량을 제한한다", () => {
    mount(Array.from({ length: 15 }, (_, index) => `remote-${index}`));
    expect(screen.getAllByRole("listitem")).toHaveLength(12);
    expect(detail).not.toHaveBeenCalledWith("remote-12");
    fireEvent.click(screen.getByRole("button", { name: "찜한 소재 더 보기" }));
    expect(screen.getAllByRole("listitem")).toHaveLength(15);
    expect(detail).toHaveBeenCalledWith("remote-14");
    expect(screen.queryByRole("button", { name: "찜한 소재 더 보기" })).toBeNull();
  });
});

it("로딩과 조회 오류를 빈 찜 목록으로 처리하지 않는다", () => {
  detail.mockReturnValue({ ...absent, loading: true, notFound: false });
  const view = mount(["remote-loading"]);
  expect(screen.getByText("찜한 소재 정보를 확인하는 중")).toBeTruthy();
  expect(screen.queryByText("찜한 소재가 아직 없어요")).toBeNull();
  detail.mockReturnValue({ ...absent, notFound: false, error: "private diagnostic" });
  view.rerender(<MemoryRouter><MarketWishlistPage /></MemoryRouter>);
  expect(screen.getByRole("heading", { name: "찜한 소재를 불러오지 못했어요" })).toBeTruthy();
  expect(screen.queryByText("private diagnostic")).toBeNull();
  expect(JSON.parse(localStorage.getItem(key) ?? "null")).toEqual(["remote-loading"]);
});

it("캐시로 복구한 소재는 현재 공개 상태 미확인임을 알린다", () => {
  const source = CREATOR_MARKETPLACE_STARTER_RECORDS[0];
  if (!source) throw new Error("소재 fixture가 필요합니다");
  detail.mockReturnValue({ ...absent, record: source, notFound: false, staleSavedAt: "2026-09-28T00:00:00Z" });
  mount([source.id]);
  expect(screen.getByText(/현재 공개 상태는 확인되지 않았어요/u)).toBeTruthy();
  expect(screen.getByTestId("market-wishlist-quick-actions")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "다시 확인" }));
  expect(reload).toHaveBeenCalledOnce();
});

it("프로젝트 무드보드 컬렉션을 만들고 공정 준비도·제작 메모를 관리한다", () => {
  const source = CREATOR_MARKETPLACE_STARTER_RECORDS[0]!;
  detail.mockReturnValue({
    ...absent,
    notFound: false,
    record: { ...source, id: "mood-item-1", name: "황궁 3D 연회장" },
  });

  mount(["mood-item-1"]);

  expect(screen.getByTestId("market-wishlist-moodboard-panel")).toBeTruthy();
  expect(screen.getByText(/회차 에피소드 키트 공정 준비도/)).toBeTruthy();

  fireEvent.click(screen.getByRole("button", { name: "새 무드보드 만들기" }));
  fireEvent.change(screen.getByRole("textbox", { name: "새 무드보드 이름" }), {
    target: { value: "로판 1화 연회장" },
  });
  fireEvent.click(screen.getByRole("button", { name: "생성" }));

  expect(within(screen.getByRole("group", { name: "무드보드 컬렉션 탭" })).getByRole("button", { name: /로판 1화 연회장/ }).getAttribute("aria-pressed")).toBe("true");
  expect(screen.getByRole("button", { name: "이름 수정" }).className).toContain("min-h-11");
  expect(screen.getByRole("button", { name: "컬렉션 삭제" }).className).toContain("min-h-11");
  expect(screen.getByText(/배정된 찜 소재가 아직 없어요/)).toBeTruthy();

  fireEvent.click(screen.getByRole("button", { name: "전체 찜 보기" }));
  fireEvent.click(screen.getByRole("button", { name: "+ 로판 1화 연회장" }));
  fireEvent.click(screen.getByRole("button", { name: "제작 메모 추가" }));
  fireEvent.change(screen.getByRole("textbox", { name: "황궁 3D 연회장 제작 메모" }), {
    target: { value: "1화 12컷 샹들리에 역광" },
  });
  fireEvent.click(screen.getByRole("button", { name: "메모 저장" }));
  expect(screen.getByText(/1화 12컷 샹들리에 역광/)).toBeTruthy();
});

it("로그인 상태에서 게스트 찜과 무드보드 컬렉션·메모가 남아 있으면 가져오기 시 함께 이전된다", () => {
  const source = CREATOR_MARKETPLACE_STARTER_RECORDS[0]!;
  detail.mockReturnValue({ ...absent, notFound: false, record: source });
  localStorage.setItem(key, JSON.stringify([source.id]));
  localStorage.setItem(
    "toonspectrum:market:collections:v1:guest",
    JSON.stringify({
      collections: [
        {
          id: "guest-col-1",
          name: "게스트 무드보드",
          description: "로그인 전 분류",
          resourceIds: [source.id],
          updatedAt: "2026-12-20T00:00:00.000Z",
        },
      ],
      memos: { [source.id]: "게스트 제작 메모 보존" },
    }),
  );
  persistSession({
    user: { id: "user-wishlist-banner", name: "작가", email: "a@example.com", image: null, role: "user" },
    token: null,
  });

  render(<MemoryRouter initialEntries={["/market/wishlist"]}><MarketWishlistPage /></MemoryRouter>);
  const banner = screen.getByTestId("market-guest-wishlist-import-banner");
  expect(banner.textContent).toContain("1개");

  fireEvent.click(screen.getByRole("button", { name: "내 찜 목록으로 가져오기" }));
  expect(screen.queryByTestId("market-guest-wishlist-import-banner")).toBeNull();
  expect(localStorage.getItem(key)).toBeNull();
  expect(localStorage.getItem("toonspectrum:market:collections:v1:guest")).toBeNull();
  expect(screen.getByRole("heading", { name: source.name })).toBeTruthy();
  expect(screen.getByText("게스트 무드보드")).toBeTruthy();
  expect(screen.getByText(/게스트 제작 메모 보존/)).toBeTruthy();
});

it("찜한 소재 카드에서 미리보기를 누르면 빠른 미리보기 모달이 열린다", () => {
  const source = CREATOR_MARKETPLACE_STARTER_RECORDS[0]!;
  detail.mockReturnValue({ ...absent, notFound: false, record: source });

  mount([source.id]);
  fireEvent.click(screen.getByRole("button", { name: "미리보기" }));

  const dialog = screen.getByTestId("market-quick-preview-dialog");
  expect(dialog.hasAttribute("open")).toBe(true);
  expect(within(dialog).getByRole("heading", { name: source.name })).toBeTruthy();

  fireEvent.click(screen.getByTestId("market-quick-preview-footer-close"));
  expect(dialog.hasAttribute("open")).toBe(false);
});

