// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter, Route, Routes } from "react-router-dom";

import { CommunityPage, CommunityScopePage } from "./CommunityPage";

vi.mock("./components/fan-cafe-panel", () => ({
  FanCafePanel: (props: { targetLabel?: string }) => (
    <div data-testid="fan-cafe-panel">{props.targetLabel}</div>
  ),
}));
vi.mock("@/shared/seo/use-document-title", () => ({
  useDocumentTitle: () => undefined,
}));
vi.mock("./components/community-scope-directory", () => ({
  CommunityScopeDirectory: (props: { scope: string }) => (
    <div data-testid="scope-directory">{props.scope}</div>
  ),
}));

afterEach(cleanup);

function renderScope(initialEntry: string) {
  return render(
    <MemoryRouter initialEntries={[initialEntry]}>
      <Routes>
        <Route path="/community/:scope" element={<CommunityScopePage />} />
      </Routes>
    </MemoryRouter>,
  );
}

describe("CommunityPage", () => {
  it("제목·글쓰기 하나·세 갈래 그림을 먼저 두고 범주와 참여 길은 더보기에 모은다", () => {
    render(
      <MemoryRouter initialEntries={["/community?view=all"]}>
        <CommunityPage />
      </MemoryRouter>,
    );

    expect(screen.getByRole("heading", { level: 1, name: "커뮤니티" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "글쓰기" }).getAttribute("href")).toBe("/community/cafes");
    // 대화·홍보·구인 세 장의 그림 문.
    const doors = within(screen.getByRole("group", { name: "커뮤니티 갈래" })).getAllByRole("link");
    expect(doors.map((door) => [door.textContent, door.getAttribute("href")])).toEqual([
      ["대화", "/community/cafes"], ["홍보", "/community/promote/new"], ["구인", "/collaborate"],
    ]);
    expect(screen.getByTestId("fan-cafe-panel").textContent).toBe("통합 커뮤니티 피드");
    expect(screen.getByRole("region", { name: "통합 커뮤니티 피드" })).toBeTruthy();
    // 홍보 공간은 그림 타일 문법으로 이어진다.
    expect(screen.getByRole("link", { name: /트레일러 상영관/ }).getAttribute("href")).toBe("/community/promote?kind=trailer");
    expect(screen.getByRole("heading", { name: "승격 리그 · 활동" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "작품 홍보 · 예고편" })).toBeTruthy();
    const supportBar = screen.getByTestId("community-rea-creator-showcase-bar");
    expect(supportBar.closest("details")?.querySelector("summary")?.textContent).toBe("창작 활동 지원 도구");
    expect(supportBar.textContent).not.toMatch(/CARA|PIXIV|ARTSTATION|Skeb|VGen/iu);
    // 공개 공고 탐색과 이력서·지원·제안의 채용 업무 진입을 분리한다.
    expect(within(supportBar).getByRole("link", { name: "스튜디오 어시스턴트 구인 매칭" }).getAttribute("href")).toBe("/team/recruiting");
    expect(within(supportBar).getByRole("link", { name: "창작자 멤버십·선공개 후원" }).getAttribute("href")).toBe("/creator/membership");
    expect(screen.queryByTestId("community-rea-interactive-workbench")).toBeNull();
    // 범주 카드와 참여 길은 더보기 안에서 같은 목적지로 간다.
    fireEvent.keyDown(screen.getByRole("button", { name: "더보기" }), { key: "Enter" });
    expect(screen.getByRole("menuitem", { name: "팬카페" }).getAttribute("href")).toBe("/community/pencafe");
    expect(screen.getByRole("menuitem", { name: "회원 카페" }).getAttribute("href")).toBe("/community/cafes");
    expect(screen.getByRole("menuitem", { name: "창작자 갤러리" }).getAttribute("href")).toBe("/showcase");
    // 이모지 아이콘을 쓰지 않는다(사이트 공통 아이콘 문법).
    expect(document.body.textContent).not.toMatch(/[📚🖋☕🫧]/u);
  });
});

describe("CommunityScopePage", () => {
  it("renders a bilingual scope header for a valid scope", () => {
    renderScope("/community/pencafe");

    expect(screen.getByRole("heading", { level: 1, name: "팬카페 커뮤니티" })).toBeTruthy();
    fireEvent.keyDown(screen.getByRole("button", { name: "더보기" }), { key: "Enter" });
    expect(screen.getByRole("menuitem", { name: "통합 커뮤니티로 이동" }).getAttribute("href")).toBe("/community");
    expect(screen.getByText("번역·편집·연재 운영 노하우를 함께 정리해요.")).toBeTruthy();
    expect(screen.getByTestId("scope-directory").textContent).toBe("pencafe");
  });

  it("renders a bilingual not-found state for an unknown scope", () => {
    renderScope("/community/unknown");

    expect(screen.getByRole("heading", { name: "없는 커뮤니티예요" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "통합 커뮤니티로 이동" }).getAttribute("href")).toBe("/community");
  });
});
