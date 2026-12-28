// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, type Location } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n-core";
import type { Title } from "@/shared/lib/types";

import { LibraryDiaryTab } from "./LibraryDiaryTab";
import { rememberReaderDiaryIntent } from "./public/reader-diary-intent";

const boundary = vi.hoisted(() => ({ actor: "reader-a", owner: "reader-a", appOwner: "reader-a" }));
const api = vi.hoisted(() => ({ fetch: vi.fn() }));
vi.mock("@/platform/api", () => ({ apiFetch: api.fetch, publicCatalogFetch: api.fetch }));
vi.mock("@/domains/auth/public/session/auth-session-state", () => ({ getAuthUserId: () => boundary.actor }));
vi.mock("@/domains/auth/public/session/use-auth-actor-id", () => ({ useAuthActorId: () => boundary.actor }));
vi.mock("@/shared/lib/store", () => {
  const state = () => ({ userId: boundary.appOwner, setRead: vi.fn() });
  return { useApp: Object.assign((select: (current: ReturnType<typeof state>) => unknown) => select(state()), { getState: state }) };
});
vi.mock("./engagement-store", () => {
  const state = () => ({ activeOwnerId: boundary.owner, diaryEntries: [], saveDiaryEntry: vi.fn(), deleteDiaryEntry: vi.fn() });
  return {
    useEngagement: Object.assign((select: (current: ReturnType<typeof state>) => unknown) => select(state()), { getState: state }),
    useEngagementHydrated: () => true,
  };
});

const manual: Title = {
  id: "manual-id", slug: "manual-slug", type: "webtoon", title: "내가 고른 작품", author: "작가",
  genres: [], tags: [], synopsis: "", cover: ["#000000", "#ffffff"], status: "ongoing",
  ageRating: "15", releaseYear: 2025, availability: [],
  stats: {
    views: 0, likes: 0, bookmarks: 0, ratingAvg: 0, ratingCount: 0, ratingDist: [0, 0, 0, 0, 0],
    rankDelta: 0, trendingScore: 0, completionRate: 0, bingeIndex: 0,
  },
};
const linked = { ...manual, id: "linked-id", slug: "linked-slug", title: "안내에서 온 작품" };
const initialLang = useI18n.getState().lang;

function matchingHistory(): Partial<Location> {
  const intent = rememberReaderDiaryIntent({
    ownerId: "reader-a", titleId: linked.id, slug: linked.slug, confirmedEpisode: 2,
    readerHref: "/title/linked-slug/read/2",
  }, "reader-route");
  if (!intent) throw new Error("Cannot seed a reader diary navigation");
  return { pathname: "/library", search: "?tab=diary", state: { readerDiaryIntent: intent.token } };
}

function diary(location: string | Partial<Location>) {
  return (
    <MemoryRouter initialEntries={[location]}>
      <LibraryDiaryTab titlesById={{ [manual.id]: manual }} />
    </MemoryRouter>
  );
}

function respond(items: readonly Title[]) {
  return new Response(JSON.stringify({ items }), { headers: { "Content-Type": "application/json" } });
}

function pendingResponse() {
  let complete: (response: Response) => void = () => undefined;
  const response = new Promise<Response>((resolve) => { complete = resolve; });
  api.fetch.mockReturnValue(response);
  return complete;
}

beforeEach(() => {
  useI18n.setState({ lang: "ko" });
  Object.assign(boundary, { actor: "reader-a", owner: "reader-a", appOwner: "reader-a" });
  api.fetch.mockReset();
});
afterEach(() => {
  cleanup();
  useI18n.setState({ lang: initialLang });
});

describe("공개 회차 안내에서 연결한 감상 일기", () => {
  it("동일한 계정과 정확한 작품을 확인해 작품만 선택하고 회차는 비운다", async () => {
    api.fetch.mockResolvedValue(respond([linked]));
    render(diary(matchingHistory()));
    await screen.findByText("회차 안내에서 연결한 작품 · 안내에서 온 작품 · 2화");
    expect(api.fetch).toHaveBeenCalledExactlyOnceWith("/api/titles?ids=linked-id", expect.objectContaining({ signal: expect.any(AbortSignal) }));
    const select = screen.getByRole<HTMLSelectElement>("combobox", { name: /작품/ });
    const episode = screen.getByRole<HTMLInputElement>("spinbutton", { name: /읽은 회차/ });
    expect(select.value).toBe(linked.id);
    expect(episode.value).toBe("");
  });

  it("늦게 온 정상 응답이 직접 고른 작품을 덮지 않는다", async () => {
    const complete = pendingResponse();
    render(diary(matchingHistory()));
    const select = screen.getByRole<HTMLSelectElement>("combobox", { name: /작품/ });
    fireEvent.change(select, { target: { value: manual.id } });
    await waitFor(() => expect(api.fetch).toHaveBeenCalled());
    await act(async () => complete(respond([linked])));
    await screen.findByText("회차 안내에서 연결한 작품 · 안내에서 온 작품 · 2화");
    expect(select.value).toBe(manual.id);
  });

  it("계정이 교체되면 조회를 취소하고 늦은 조회와 이전 초안을 새 계정에 표시하지 않는다", async () => {
    const complete = pendingResponse();
    const location = matchingHistory();
    const result = render(diary(location));
    fireEvent.change(screen.getByRole("textbox", { name: /메모/ }), { target: { value: "이전 계정만 쓰는 메모" } });
    await waitFor(() => expect(api.fetch).toHaveBeenCalled());
    const [, options] = api.fetch.mock.calls[0] ?? [];
    boundary.actor = "reader-b";
    result.rerender(diary(location));
    expect(screen.queryByText("이전 계정만 쓰는 메모")).toBeNull();
    expect(options.signal.aborted).toBe(true);
    Object.assign(boundary, { owner: "reader-b", appOwner: "reader-b" });
    result.rerender(diary(location));
    await act(async () => complete(respond([linked])));
    expect(screen.getByRole<HTMLTextAreaElement>("textbox", { name: /메모/ }).value).toBe("");
    expect(screen.getByRole<HTMLSelectElement>("combobox", { name: /작품/ }).value).toBe("");
    expect(api.fetch).toHaveBeenCalledTimes(1);
  });

  it("일반 주소의 작품 ID나 다른 slug 응답을 사전 선택으로 사용하지 않는다", async () => {
    const result = render(diary("/library?tab=diary&titleId=linked-id"));
    await act(async () => {});
    expect(api.fetch).not.toHaveBeenCalled();
    result.unmount();
    api.fetch.mockResolvedValue(respond([{ ...linked, slug: "mismatch" }]));
    render(diary(matchingHistory()));
    await screen.findByText("연결한 작품을 확인할 수 없어요. 직접 선택해 주세요.");
    expect(screen.getByRole<HTMLSelectElement>("combobox", { name: /작품/ }).value).toBe("");
  });
});
