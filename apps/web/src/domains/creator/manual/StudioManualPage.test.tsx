// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { Link, MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { StudioManualPage } from "./StudioManualPage";

function renderManual(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/studio/manual" element={<StudioManualPage />} />
        <Route path="/studio/manual/:articleId" element={<StudioManualPage />} />
      </Routes>
    </MemoryRouter>,
  );
}

afterEach(cleanup);

describe("StudioManualPage", () => {
  it("첫 화면은 제목·검색·그림 지도이고, 영역을 눌러야 그 부분 설명이 열린다", () => {
    renderManual("/studio/manual");
    expect(screen.getByRole("heading", { level: 1, name: "매뉴얼" })).toBeTruthy();
    expect(screen.queryByRole("navigation", { name: "전체 매뉴얼 목차" })).toBeNull();
    expect(screen.queryByRole("navigation", { name: "현재 위치" })).toBeNull();
    const map = screen.getByRole("region", { name: "스튜디오 편집기 위치 도식" });
    const regions = within(map).getAllByRole("button", { pressed: false });
    expect(regions.map((region) => region.getAttribute("aria-label"))).toEqual(["상단 바", "도구 레일", "캔버스", "레이어·속성 패널", "페이지 스트립"]);
    expect(screen.queryByText("브러시, 지우개, 선택, 채우기, 텍스트")).toBeNull();
    fireEvent.click(within(map).getByRole("button", { name: "도구 레일" }));
    expect(screen.getByRole("heading", { level: 2, name: "도구 레일" })).toBeTruthy();
    expect(screen.getByText("브러시, 지우개, 선택, 채우기, 텍스트")).toBeTruthy();
    const docs = within(map).getAllByRole("link").map((link) => link.getAttribute("href"));
    expect(docs.length).toBeGreaterThan(0);
    expect(docs.every((href) => href?.startsWith("/studio/manual/"))).toBe(true);
    fireEvent.click(within(map).getByRole("button", { name: "도구 레일" }));
    expect(screen.queryByText("브러시, 지우개, 선택, 채우기, 텍스트")).toBeNull();
    expect(screen.getByRole("link", { name: /스튜디오 열기/u }).getAttribute("href")).toBe("/studio");
  });

  it("⋯에서 전체 목차·시작 안내·단축키·주소 복사·CSV에 한 번에 닿는다", () => {
    renderManual("/studio/manual");
    fireEvent.keyDown(screen.getByRole("button", { name: "더보기" }), { key: "Enter" });
    expect(screen.getByRole("menuitem", { name: "전체 목차" }).getAttribute("href")).toBe("/studio/manual?view=contents");
    expect(screen.getByRole("menuitem", { name: "시작 안내" }).getAttribute("href")).toBe("/studio/manual?view=guide");
    expect(screen.getByRole("menuitem", { name: "단축키 표" }).getAttribute("href")).toBe("/studio/manual/shortcuts#shortcut-table");
    expect(screen.getByRole("menuitem", { name: "매뉴얼 주소 복사" })).toBeTruthy();
    expect(screen.getByRole("menuitem", { name: "매뉴얼 목차 CSV" })).toBeTruthy();
    cleanup();
    renderManual("/studio/manual?view=contents");
    const contents = screen.getByRole("navigation", { name: "전체 매뉴얼 목차" });
    expect(within(contents).getByRole("link", { name: /애니 OST·장면 BGM 만들기/u }).getAttribute("href")).toBe("/studio/manual/music-ost");
  });

  it("화면 바꾸기로 3D·AI 등 다른 작업 화면 지도를 연다", () => {
    renderManual("/studio/manual");
    fireEvent.keyDown(screen.getByRole("button", { name: /화면 바꾸기$/u }), { key: "Enter" });
    fireEvent.click(screen.getByRole("menuitemcheckbox", { name: "3D 캐릭터·배경 작업실" }));
    const map = screen.getByRole("region", { name: "3D 캐릭터·배경 작업실 위치 도식" });
    expect(within(map).getByRole("button", { name: "3D 뷰포트" })).toBeTruthy();
  });

  it("keeps the previous help-center home under the getting-started view", () => {
    renderManual("/studio/manual?view=guide");

    expect(screen.getByRole("heading", { level: 1, name: "무엇을 도와드릴까요?" })).toBeTruthy();
    const start = screen.getByRole("region", { name: "처음이라면, 한 컷부터." });
    expect(within(start).getAllByRole("link")).toHaveLength(4);
    const topics = screen.getByRole("region", { name: "기능별 매뉴얼" });
    expect(within(topics).getAllByRole("article")).toHaveLength(7);
    expect(within(topics).getByRole("link", { name: /애니 OST·장면 BGM 만들기/u }).getAttribute("href")).toBe("/studio/manual/music-ost");
    // 읽는 문서가 없는 홈의 "스튜디오 열기"는 복귀 맥락 없이 스튜디오 홈으로 간다.
    expect(screen.getByRole("link", { name: /스튜디오 열기/u }).getAttribute("href")).toBe("/studio");
  });

  it("searches literally, highlights matches and offers suggestions when nothing matches", () => {
    renderManual("/studio/manual");
    const search = screen.getByRole("searchbox", { name: "매뉴얼 검색어" });

    fireEvent.change(search, { target: { value: "지우개" } });
    // 검색해도 입력칸은 같은 자리에 남아 초점과 입력이 끊기지 않는다.
    expect(screen.getByRole("searchbox", { name: "매뉴얼 검색어" })).toBe(search);
    expect(screen.getByRole("heading", { level: 1, name: "매뉴얼" })).toBeTruthy();
    const results = screen.getByRole("region", { name: "검색 결과" });
    expect(within(results).getAllByText("지우개", { selector: "mark" }).length).toBeGreaterThan(0);

    fireEvent.change(search, { target: { value: "존재하지않는기능" } });
    expect(screen.getByRole("heading", { name: "검색 결과가 없어요" })).toBeTruthy();
    fireEvent.click(within(screen.getByRole("region", { name: "검색 결과" })).getByRole("button", { name: "OST" }));
    expect(search).toHaveProperty("value", "OST");
    const hrefs = within(screen.getByRole("region", { name: "검색 결과" })).getAllByRole("link").map((link) => link.getAttribute("href"));
    expect(hrefs).toContain("/studio/manual/music-ost");
  });

  it("같은 주소에서 새 검색 링크를 열면 검색어와 분류를 다시 읽는다", () => {
    render(
      <MemoryRouter initialEntries={["/studio/manual?q=지우개"]}>
        <Link to="/studio/manual?q=OST&cat=ai-tools">OST 검색 링크</Link>
        <Routes>
          <Route path="/studio/manual" element={<StudioManualPage />} />
        </Routes>
      </MemoryRouter>,
    );
    const searchbox = screen.getByRole("searchbox", { name: "매뉴얼 검색어" });
    expect(searchbox).toHaveProperty("value", "지우개");
    fireEvent.change(searchbox, { target: { value: "브러시" } });
    expect(searchbox).toHaveProperty("value", "브러시");
    fireEvent.click(screen.getByRole("link", { name: "OST 검색 링크" }));
    expect(screen.getByRole("searchbox", { name: "매뉴얼 검색어" })).toBe(searchbox);
    expect(searchbox).toHaveProperty("value", "OST");
    expect(screen.getByRole("combobox", { name: "매뉴얼 분류" })).toHaveProperty("value", "ai-tools");
    expect(within(screen.getByRole("region", { name: "검색 결과" }))
      .getAllByRole("link").some((link) => link.getAttribute("href") === "/studio/manual/music-ost")).toBe(true);
  });

  it("moves focus to search with the slash key", () => {
    renderManual("/studio/manual");
    fireEvent.keyDown(window, { key: "/" });
    expect(document.activeElement).toBe(screen.getByRole("searchbox", { name: "매뉴얼 검색어" }));
  });

  it("renders an article with numbered steps, contents and a tool shortcut", () => {
    renderManual("/studio/manual/music-ost");

    expect(screen.getByRole("heading", { level: 1, name: "애니 OST·장면 BGM 만들기" })).toBeTruthy();
    const toc = screen.getByRole("navigation", { name: "문서 내 목차" });
    expect(within(toc).getAllByRole("link").map((link) => link.getAttribute("href"))).toEqual(["#flow", "#import", "#limits"]);
    const flow = screen.getByRole("region", { name: "만드는 순서" });
    expect(within(flow).getAllByRole("listitem")).toHaveLength(6);
    // 작업 공간으로 가는 단추는 쪽 머리에 하나만 둔다.
    const shortcuts = screen.getAllByRole("link", { name: /OST 만들기 열기/u });
    expect(shortcuts).toHaveLength(1);
    for (const link of shortcuts) {
      // S2-9: 작업 공간 도착 표면이 맥락 배너·복귀 행동을 제공하도록 복귀 맥락 계약을 싣는다.
      expect(link.getAttribute("href")).toBe(
        "/studio/assets/audio?returnTo=%2Fstudio%2Fmanual%2Fmusic-ost&intent=manual-deep-link",
      );
      expect(link.getAttribute("target")).toBeNull();
    }
    fireEvent.keyDown(screen.getByRole("button", { name: "더보기" }), { key: "Enter" });
    expect(screen.getByRole("menuitem", { name: /스튜디오 열기/u }).getAttribute("href")).toBe(
      "/studio?returnTo=%2Fstudio%2Fmanual%2Fmusic-ost&intent=manual-deep-link",
    );
    expect(screen.getByRole("menuitem", { name: "인쇄" })).toBeTruthy();
    fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
    // 화면 도식이 있는 문서에는 장식 일러스트 대신 "화면에서 찾기"를 둔다.
    expect(screen.queryByText("예시 일러스트예요. 실제 화면은 스튜디오에서 확인하세요.")).toBeNull();
    expect(screen.getByRole("navigation", { name: "이전 다음 문서" })).toBeTruthy();
  });

  it("단계마다 그림 한 장이 붙고, 설명 섹션은 접혀 있다가 목차 주소로 열린다", async () => {
    // jsdom에는 스크롤이 없다.
    const scrolled = vi.fn();
    HTMLElement.prototype.scrollIntoView = scrolled;
    renderManual("/studio/manual/music-ost#import");
    const flow = screen.getByRole("region", { name: "만드는 순서" });
    expect(flow.querySelectorAll(".manual-step-picture .scene-panel")).toHaveLength(6);
    expect(flow.querySelector("details")).toBeNull();
    const fold = (id: string) => document.getElementById(id)?.closest("details");
    await waitFor(() => expect(fold("import")?.open).toBe(true));
    expect(scrolled).toHaveBeenCalled();
    expect(fold("limits")?.open).toBe(false);
    window.dispatchEvent(new Event("beforeprint"));
    expect(fold("limits")?.open).toBe(true);
    window.dispatchEvent(new Event("afterprint"));
    expect(fold("limits")?.open).toBe(false);
    expect(fold("import")?.open).toBe(true);
  });

  it("목차·찾기는 이름표와 더보기에서 연다", async () => {
    renderManual("/studio/manual/music-ost");
    expect(screen.queryByRole("searchbox")).toBeNull();
    fireEvent.keyDown(screen.getByRole("button", { name: /애니 OST·장면 BGM 만들기, 매뉴얼/u }), { key: "Enter" });
    const items = screen.getAllByRole("menuitem");
    expect(items.length + screen.queryAllByRole("menuitemcheckbox").length).toBeGreaterThanOrEqual(19);
    fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
    fireEvent.keyDown(screen.getByRole("button", { name: "더보기" }), { key: "Enter" });
    fireEvent.click(screen.getByRole("menuitem", { name: "기능 찾기" }));
    expect(await screen.findByRole("searchbox", { name: "매뉴얼 검색어" })).toBeTruthy();
  });

  it("shows where each step happens on a simplified screen map and says it is not a capture", () => {
    renderManual("/studio/manual/music-ost");

    const map = screen.getByRole("figure", { name: "화면에서 찾기 · 애니 OST 만들기" });
    const legend = within(map).getByRole("list");
    expect(within(legend).getAllByRole("listitem")).toHaveLength(4);
    expect(within(legend).getByText("만들 음악 고르기")).toBeTruthy();
    expect(within(map).getByText(/실제 화면을 단순화한 위치 도식/u)).toBeTruthy();

    // 단계마다 같은 번호·이름의 위치 태그가 붙고, 화면 밖에서 하는 단계에는 붙지 않는다.
    const flow = screen.getByRole("region", { name: "만드는 순서" });
    const steps = within(flow).getAllByRole("listitem");
    expect(steps[0]?.textContent).toContain("만들 음악 고르기");
    expect(steps[0]?.querySelector(".manual-screen-badge")?.textContent).toBe("1");
    expect(steps[4]?.textContent).toContain("나의 사운드트랙");
  });

  it("maps the episode-flow steps onto the editor screen and leaves off-screen steps unmarked", () => {
    renderManual("/studio/manual/episode-flow");

    expect(screen.getByRole("figure", { name: /화면에서 찾기 · 스튜디오 편집기/u })).toBeTruthy();
    const plan = screen.getByRole("region", { name: "1단계: 기획·콘티" });
    const steps = within(plan).getAllByRole("listitem");
    expect(steps).toHaveLength(4);
    const badge = (index: number) => steps[index]?.querySelector(".manual-screen-badge")?.textContent ?? null;
    // 작품 시작은 상단 바(저장 상태), 콘티는 페이지 스트립 — 기획은 편집기 밖이라 위치를 붙이지 않는다.
    expect(badge(0)).toBe("1");
    expect(badge(1)).toBeNull();
    expect(badge(2)).toBe("2");
    expect(badge(3)).toBe("2");
  });

  it("offers a section-level shortcut that navigates in the same tab with return context", () => {
    renderManual("/studio/manual/music-ost");
    const importLink = screen.getByRole("link", { name: /외부 음원 가져오기 열기/u });
    // 섹션 앵커(실행 위치)는 쿼리 뒤에도 그대로 보존된다.
    expect(importLink.getAttribute("href")).toBe(
      "/studio/assets/audio?returnTo=%2Fstudio%2Fmanual%2Fmusic-ost&intent=manual-deep-link#music-import",
    );
    expect(importLink.getAttribute("target")).toBeNull();
    // 섹션 바로가기는 그 섹션 안에 있다.
    expect(importLink.closest("section")?.getAttribute("aria-labelledby")).toBe("import");
  });

  it("shows the editor screen map and a new-work shortcut on the first-steps article", () => {
    renderManual("/studio/manual/getting-started");
    expect(screen.getByRole("figure", { name: /화면에서 찾기 · 스튜디오 편집기/u })).toBeTruthy();
    expect(screen.getByRole("link", { name: /새 작품 만들기/u }).getAttribute("href")).toBe(
      "/studio/new?returnTo=%2Fstudio%2Fmanual%2Fgetting-started&intent=manual-deep-link",
    );
  });

  it("switches across all five creator role playbooks and peels the 4-layer X-Ray preview", () => {
    renderManual("/studio/manual?view=guide");

    const rolesRegion = screen.getByRole("region", { name: "직군별 실전 활용 가이드" });
    const tabs = within(rolesRegion).getAllByRole("tab");
    expect(tabs).toHaveLength(5);
    expect(tabs[0]?.getAttribute("aria-selected")).toBe("true");

    const artistTab = within(rolesRegion).getByRole("tab", { name: "3D 배경·포즈 아티스트" });
    fireEvent.click(artistTab);
    expect(artistTab.getAttribute("aria-selected")).toBe("true");
    expect(within(rolesRegion).getByText(/toonstudio mcp --client cursor --print-config/u)).toBeTruthy();

    const pdTab = within(rolesRegion).getByRole("tab", { name: "PD·편집자·스튜디오 팀장" });
    fireEvent.click(pdTab);
    expect(within(rolesRegion).getByText(/toonstudio rights-check/u)).toBeTruthy();

    const xrayRegion = screen.getByRole("region", { name: "완성 1컷 4겹 벗겨보기" });
    const slider = within(xrayRegion).getByRole("slider", { name: /겹 단계 슬라이더/u });
    expect(slider).toHaveProperty("value", "4");

    fireEvent.change(slider, { target: { value: "2" } });
    expect(within(xrayRegion).getByText("2/4 겹 활성")).toBeTruthy();

    const balloonToggle = within(xrayRegion).getByRole("button", { name: /4겹 · 말풍선·식자/u });
    expect(balloonToggle.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(balloonToggle);
    expect(balloonToggle.getAttribute("aria-pressed")).toBe("true");
    expect(within(xrayRegion).getByText("3/4 겹 활성")).toBeTruthy();

    const shortcutsNav = within(xrayRegion).getByRole("navigation", { name: "연동·기기 바로가기" });
    const shortcutHrefs = within(shortcutsNav).getAllByRole("link").map((link) => link.getAttribute("href"));
    expect(shortcutHrefs).toEqual(["/integrations", "/devices", "/watch"]);
  });

  it("explains unknown article addresses", () => {
    renderManual("/studio/manual/not-a-document");
    expect(screen.getByRole("heading", { level: 1, name: "문서를 찾을 수 없어요" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "매뉴얼 홈으로 돌아가기" }).getAttribute("href")).toBe("/studio/manual");
  });

  it("exposes quick jump pills on the guide view to the 5-stage flow, 5-stage checks, shortcuts table, and free credits", () => {
    renderManual("/studio/manual?view=guide");
    const quickNav = screen.getByRole("navigation", { name: "핵심 섹션·단축키 바로가기" });
    const links = within(quickNav).getAllByRole("link");
    expect(links.map((link) => link.getAttribute("href"))).toEqual([
      "#manual-serial-compass",
      "#manual-pipeline-title",
      "/studio/manual/shortcuts#shortcut-table",
      "/studio/manual/ai-director#zero-billing-credits",
    ]);
  });
});
