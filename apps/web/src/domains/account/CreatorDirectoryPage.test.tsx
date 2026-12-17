// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CreatorDirectoryPage } from "./CreatorDirectoryPage";

import type {
  CreatorDirectoryEntry,
  CreatorDirectoryResult,
  WorkSummary,
} from "@/platform/creator-client";
import type { PublicCreatorRoleProfile } from "@/shared/lib/creator-role-contract";
import { CREATOR_PUBLIC_ROLE_PROFILE_VERSION } from "@/shared/lib/creator-role-contract";

const searchCreatorDirectory = vi.hoisted(() => vi.fn());
const listWorks = vi.hoisted(() => vi.fn());
vi.mock("@/platform/creator-client", () => ({
  searchCreatorDirectory,
  listWorks,
}));

function profile(overrides: Partial<PublicCreatorRoleProfile> = {}): PublicCreatorRoleProfile {
  return {
    version: CREATOR_PUBLIC_ROLE_PROFILE_VERSION,
    primaryRole: "story",
    secondaryRoles: [],
    specialties: ["world-building"],
    experienceLevel: null,
    collaborationStatus: "available",
    roleAliases: [],
    ...overrides,
  };
}

function entry(id: string, name: string): CreatorDirectoryEntry {
  return {
    id,
    name,
    avatar: "#123456",
    bio: `${name} 소개`,
    createdAt: null,
    creatorRoleProfile: profile(),
  };
}

function result(items: CreatorDirectoryEntry[], nextOffset: number | null = null): CreatorDirectoryResult {
  return { items, nextOffset };
}

function view() {
  return (
    <MemoryRouter initialEntries={["/creators"]}>
      <CreatorDirectoryPage />
    </MemoryRouter>
  );
}

beforeEach(() => {
  searchCreatorDirectory.mockReset();
  listWorks.mockReset();
  listWorks.mockResolvedValue([]);
});

afterEach(() => {
  cleanup();
});

describe("CreatorDirectoryPage", () => {
  it("목록을 불러와 창작자 카드를 렌더링한다", async () => {
    searchCreatorDirectory.mockResolvedValue(result([entry("a", "창작자A"), entry("b", "창작자B")]));
    render(view());

    expect(screen.getByRole("status").textContent).toContain("창작자 목록을 불러오는 중");

    await waitFor(() => expect(screen.getByText("창작자A")).toBeTruthy());
    expect(screen.getByText("창작자B")).toBeTruthy();
    expect(screen.getByText("공개 창작자 2명")).toBeTruthy();
    expect(searchCreatorDirectory).toHaveBeenCalledWith(
      expect.objectContaining({ limit: 24, offset: 0 }),
      expect.any(AbortSignal),
    );
  });

  it("검색 조건을 적용하면 질의가 갱신된다", async () => {
    searchCreatorDirectory.mockResolvedValue(result([]));
    render(view());
    await waitFor(() => expect(searchCreatorDirectory).toHaveBeenCalledTimes(1));

    fireEvent.change(screen.getByPlaceholderText("이름 또는 소개 검색"), {
      target: { value: "웹툰" },
    });
    fireEvent.click(screen.getByRole("button", { name: "검색" }));

    await waitFor(() =>
      expect(searchCreatorDirectory).toHaveBeenLastCalledWith(
        expect.objectContaining({ q: "웹툰", limit: 24, offset: 0 }),
        expect.any(AbortSignal),
      ),
    );
  });

  it("오류가 나면 재시도 버튼으로 다시 불러온다", async () => {
    searchCreatorDirectory
      .mockRejectedValueOnce(new Error("네트워크 오류"))
      .mockResolvedValue(result([entry("a", "창작자A")]));
    render(view());

    await waitFor(() => expect(screen.getByRole("alert")).toBeTruthy());
    expect(screen.getByRole("alert").textContent).toContain("네트워크 오류");
    // 불러오기 실패를 "조건에 맞는 창작자가 없다"는 빈 결과로 오해하게 만들지 않는다.
    expect(screen.queryByText("조건에 맞는 공개 창작자가 없어요")).toBeNull();

    // 첫 조회 실패는 공용 오류 블록(재시도 버튼 포함)으로 결과 자리에 표시된다.
    fireEvent.click(screen.getByRole("button", { name: "재시도" }));

    await waitFor(() => expect(screen.getByText("창작자A")).toBeTruthy());
    expect(screen.queryByRole("alert")).toBeNull();
    expect(searchCreatorDirectory).toHaveBeenCalledTimes(2);
  });

  it("결과가 없으면 빈 상태와 검색 조건 초기화 CTA를 보여준다", async () => {
    searchCreatorDirectory.mockResolvedValue(result([]));
    render(view());

    await waitFor(() =>
      expect(screen.getByText("조건에 맞는 공개 창작자가 없어요")).toBeTruthy(),
    );

    const emptySection = document.querySelector("section");
    expect(emptySection).toBeTruthy();
    fireEvent.click(
      within(emptySection as HTMLElement).getByRole("button", { name: "검색 조건 초기화" }),
    );

    await waitFor(() =>
      expect(searchCreatorDirectory).toHaveBeenLastCalledWith(
        expect.objectContaining({ q: undefined, role: undefined, specialty: undefined }),
        expect.any(AbortSignal),
      ),
    );
  });

  it("더 보기로 다음 페이지를 이어 붙인다", async () => {
    searchCreatorDirectory
      .mockResolvedValueOnce(result([entry("a", "창작자A")], 1))
      .mockResolvedValue(result([entry("b", "창작자B")], null));
    render(view());

    await waitFor(() => expect(screen.getByText("창작자A")).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: "더 보기" }));

    await waitFor(() => expect(screen.getByText("창작자B")).toBeTruthy());
    expect(screen.getByText("창작자A")).toBeTruthy();
    expect(searchCreatorDirectory).toHaveBeenLastCalledWith(
      expect.objectContaining({ offset: 1, limit: 24 }),
      expect.any(AbortSignal),
    );
  });

  it("다음 페이지 실패는 이미 받은 창작자를 유지하고 그 자리에서 다시 시도한다", async () => {
    searchCreatorDirectory
      .mockResolvedValueOnce(result([entry("a", "창작자A")], 1))
      .mockRejectedValueOnce(new Error("다음 페이지 오류"))
      .mockResolvedValue(result([entry("b", "창작자B")], null));
    render(view());

    await waitFor(() => expect(screen.getByText("창작자A")).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: "더 보기" }));

    await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("다음 페이지 오류"));
    expect(screen.getByText("창작자A")).toBeTruthy();
    fireEvent.click(within(screen.getByRole("alert")).getByRole("button", { name: "다시 시도" }));

    await waitFor(() => expect(screen.getByText("창작자B")).toBeTruthy());
    expect(screen.queryByRole("alert")).toBeNull();
    expect(searchCreatorDirectory).toHaveBeenLastCalledWith(expect.objectContaining({ offset: 1 }), expect.any(AbortSignal));
  });

  it("결과를 본 뒤 조건 변경 조회가 실패하면 이전 조건의 목록 대신 오류를 보여 주고, 재시도는 첫 페이지부터 다시 조회한다", async () => {
    searchCreatorDirectory
      .mockResolvedValueOnce(result([entry("a", "창작자A")], 24))
      .mockRejectedValueOnce(new Error("조건 조회 오류"))
      .mockResolvedValue(result([entry("c", "창작자C")], null));
    render(view());
    await waitFor(() => expect(screen.getByText("창작자A")).toBeTruthy());

    fireEvent.change(screen.getByPlaceholderText("이름 또는 소개 검색"), { target: { value: "채색" } });
    fireEvent.click(screen.getByRole("button", { name: "검색" }));

    await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("조건 조회 오류"));
    // 이전 조건의 결과와 개수가 새 조건의 결과처럼 남지 않는다.
    expect(screen.queryByText("창작자A")).toBeNull();
    expect(screen.queryByText(/공개 창작자 \d+명/u)).toBeNull();
    expect(screen.queryByRole("button", { name: "더 보기" })).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "재시도" }));
    await waitFor(() => expect(screen.getByText("창작자C")).toBeTruthy());
    expect(searchCreatorDirectory).toHaveBeenLastCalledWith(
      expect.objectContaining({ q: "채색", offset: 0 }),
      expect.any(AbortSignal),
    );
    expect(searchCreatorDirectory).toHaveBeenCalledTimes(3);
  });

  it("조건을 바꾸면 진행 중인 '더 보기' 응답을 새 조건의 목록에 붙이지 않는다", async () => {
    const pendingMore: { resolve?: (value: CreatorDirectoryResult) => void } = {};
    searchCreatorDirectory
      .mockResolvedValueOnce(result([entry("a", "창작자A")], 1))
      .mockImplementationOnce(() => new Promise<CreatorDirectoryResult>((resolve) => { pendingMore.resolve = resolve; }))
      .mockResolvedValueOnce(result([entry("n", "새조건창작자")], null));
    render(view());
    await waitFor(() => expect(screen.getByText("창작자A")).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: "더 보기" }));

    fireEvent.change(screen.getByPlaceholderText("이름 또는 소개 검색"), { target: { value: "배경" } });
    fireEvent.click(screen.getByRole("button", { name: "검색" }));
    await waitFor(() => expect(screen.getByText("새조건창작자")).toBeTruthy());

    pendingMore.resolve?.(result([entry("old", "이전조건다음페이지")], null));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(screen.queryByText("이전조건다음페이지")).toBeNull();
    expect(screen.getByText("공개 창작자 1명")).toBeTruthy();
  });

  function directoryWork(overrides: Partial<WorkSummary> = {}): WorkSummary {
    return {
      id: "work-1",
      title: "달빛 검객",
      description: "",
      cover: "https://example.com/directory-cover.jpg",
      tags: ["판타지", "액션"],
      format: "cuttoon",
      titleId: null,
      status: "published",
      author: { id: "a", name: "창작자A", avatar: "#123456" },
      likes: 9,
      comments: 2,
      views: 90,
      liked: false,
      createdAt: "2026-09-16T00:00:00.000Z",
      ...overrides,
    };
  }

  it("대표작이 있는 창작자는 카드 상단에 표지 타일과 장르 스펙트럼 칩을 보여준다", async () => {
    searchCreatorDirectory.mockResolvedValue(result([entry("a", "창작자A")]));
    listWorks.mockResolvedValue([directoryWork()]);
    const { container } = render(view());

    await waitFor(() =>
      expect(container.querySelector('img[src="https://example.com/directory-cover.jpg"]')).toBeTruthy(),
    );
    expect(screen.getByText("판타지")).toBeTruthy();
    expect(screen.getByText("액션")).toBeTruthy();
    expect(listWorks).toHaveBeenCalledWith({ userId: "a" }, expect.any(AbortSignal));
  });

  it("대표작이 없으면 타이포그래픽 커버로 떨어지고 창작자 이름은 카드에 한 번만 나타난다", async () => {
    searchCreatorDirectory.mockResolvedValue(result([entry("a", "창작자A")]));
    listWorks.mockResolvedValue([]);
    const { container } = render(view());

    await waitFor(() => expect(screen.getByText("창작자A")).toBeTruthy());
    await waitFor(() => expect(listWorks).toHaveBeenCalled());
    expect(container.querySelector('img[src="https://example.com/directory-cover.jpg"]')).toBeNull();
  });

  it("직무 칩을 누르면 토글로 선택되고 검색 시 질의에 반영된다", async () => {
    searchCreatorDirectory.mockResolvedValue(result([]));
    render(view());
    await waitFor(() => expect(searchCreatorDirectory).toHaveBeenCalledTimes(1));

    fireEvent.click(screen.getByRole("button", { name: "상세 조건" }));
    const storyChip = screen.getByRole("button", { name: "글작가" });
    fireEvent.click(storyChip);
    expect(storyChip.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: "검색" }));

    await waitFor(() =>
      expect(searchCreatorDirectory).toHaveBeenLastCalledWith(
        expect.objectContaining({ role: "story", limit: 24, offset: 0 }),
        expect.any(AbortSignal),
      ),
    );

    // 적용 후 접힌 상세 조건을 다시 열어 선택을 해제한다.
    fireEvent.click(screen.getByRole("button", { name: /상세 조건/ }));
    fireEvent.click(storyChip);
    expect(storyChip.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(screen.getByRole("button", { name: "검색" }));
    await waitFor(() =>
      expect(searchCreatorDirectory).toHaveBeenLastCalledWith(
        expect.objectContaining({ role: undefined }),
        expect.any(AbortSignal),
      ),
    );
  });
});


describe("창작자 검색 조건의 단계적 표시", () => {
  it("검색은 항상 노출하고 상세 조건의 연결과 상태를 제공한다", async () => {
    searchCreatorDirectory.mockResolvedValue(result([entry("a", "창작자A")]));
    render(view());
    await screen.findByText("창작자A");
    const toggle = screen.getByRole("button", { name: "상세 조건" });
    expect(toggle.getAttribute("aria-controls")).toBe("creator-directory-advanced");
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(screen.getByPlaceholderText("이름 또는 소개 검색").closest("[hidden]")).toBeNull();
    expect(screen.queryByRole("combobox", { name: "전문 분야" })).toBeNull();
    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByRole("combobox", { name: "전문 분야" })).toBeTruthy();
    fireEvent.click(toggle);
    expect(screen.queryByRole("combobox", { name: "전문 분야" })).toBeNull();
  });

  it("적용 전 수정 안내와 실제 적용한 조건을 구분하고 초기화한다", async () => {
    searchCreatorDirectory.mockResolvedValue(result([entry("a", "창작자A")]));
    render(view());
    await screen.findByText("창작자A");
    fireEvent.change(screen.getByPlaceholderText("이름 또는 소개 검색"), { target: { value: "세계관" } });
    expect(screen.getByRole("status").textContent).toContain("검색을 눌러");
    expect(screen.queryByLabelText("적용한 조건")).toBeNull();
    expect(searchCreatorDirectory).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "검색" }));
    await waitFor(() => expect(searchCreatorDirectory).toHaveBeenCalledTimes(2));
    expect(screen.getByLabelText("적용한 조건").textContent).toContain("세계관");
    expect(screen.queryByRole("status")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "검색 조건 초기화" }));
    await waitFor(() => expect(searchCreatorDirectory).toHaveBeenCalledTimes(3));
    expect(screen.queryByLabelText("적용한 조건")).toBeNull();
    expect(screen.getByPlaceholderText("이름 또는 소개 검색").getAttribute("value")).toBe("");
  });

  it("프로필 링크마다 대상 창작자를 명시한다", async () => {
    searchCreatorDirectory.mockResolvedValue(result([entry("a", "창작자A"), entry("b", "창작자B")]));
    render(view());
    expect((await screen.findByRole("link", { name: "창작자A · 프로필과 포트폴리오 보기" })).getAttribute("href")).toBe("/u/a?tab=works");
    expect(screen.getByRole("link", { name: "창작자B · 프로필과 포트폴리오 보기" }).getAttribute("href")).toBe("/u/b?tab=works");
  });
});
