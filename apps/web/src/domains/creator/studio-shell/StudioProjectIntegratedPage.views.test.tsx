// @vitest-environment jsdom
import { act, cleanup, render, screen, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { StudioProjectSection } from "../studio-project-views";
import { storyDevelopmentStorageKey } from "../planning/story-adaptation";
import { StudioProjectIntegratedPage } from "./StudioProjectIntegratedPage";

vi.mock("./StudioProjectShellPage", () => ({
  StudioProjectShellPage: ({ primaryWorkflow, moreTools }: { primaryWorkflow?: ReactNode; moreTools?: ReactNode }) => <>
    <div data-testid="primary" data-empty={primaryWorkflow ? undefined : "true"}>{primaryWorkflow}</div>
    <div data-testid="tools">{moreTools}</div>
  </>,
}));
vi.mock("./StudioProjectDocumentsPanel", () => ({
  StudioProjectDocumentsPanel: ({ projectId }: { projectId: string }) => <div data-testid="documents">{projectId}</div>,
}));
vi.mock("./StudioExportPanel", () => ({ StudioExportPanel: () => <div data-testid="export-panel" /> }));
vi.mock("../toolchain/StudioProductionToolchainPanel", () => ({
  StudioProductionToolchainPanel: ({ view }: { view: string }) => <div data-testid="toolchain">{view}</div>,
}));
vi.mock("./StudioProjectDeliveryPanel", () => ({ StudioProjectDeliveryPanel: () => null }));
vi.mock("../publishing/delivery-archive/StudioEpisodeDeliveryPackPanel", () => ({ StudioEpisodeDeliveryPackPanel: () => null }));
vi.mock("./StudioProjectAssistantPanel", () => ({ StudioProjectAssistantPanel: () => null }));
vi.mock("./StudioProjectMediaGuide", () => ({ StudioProjectMediaGuide: () => null }));
vi.mock("../project-graph/StudioProjectGraphContextBar", () => ({ StudioProjectGraphContextBar: () => null }));

async function open(section: StudioProjectSection, view: string) {
  render(
    <MemoryRouter initialEntries={[`/studio/p/harbor/${section}?view=${view}`]}>
      <Routes>
        <Route path={`/studio/p/:projectId/${section}`} element={<StudioProjectIntegratedPage section={section} />} />
      </Routes>
    </MemoryRouter>,
  );
  await act(async () => {});
  return { primary: screen.getByTestId("primary"), tools: screen.getByTestId("tools") };
}

/** 접힌 도구를 나중에 불러오는 화면까지 모두 띄운 뒤의 글자. */
async function toolsText(section: StudioProjectSection, view: string): Promise<string> {
  const { tools } = await open(section, view);
  await act(() => vi.dynamicImportSettled());
  return tools.textContent ?? "";
}

beforeEach(() => window.localStorage.clear());
afterEach(cleanup);

describe("StudioProjectIntegratedPage 화면별 본문", () => {
  it("시즌에서 9화까지 기획 고르기를 열면 빈 1화 다음부터 8편을 보여 주고 대본은 저장하지 않는다", async () => {
    const { primary } = await open("story", "script&uiMode=focus#episode-plans-9");
    const planner = await within(primary).findByRole("region", { name: "여러 화 미리 짜기" });
    expect(within(planner).getByLabelText<HTMLInputElement>("추가할 회차 수").value).toBe("8");
    expect(within(planner).getByText(/9화 기획을 찾지 못했어요/u)).toBeTruthy();
    expect(window.localStorage.getItem(storyDevelopmentStorageKey("harbor"))).toBeNull();
  });

  it.each(["script#episode-plans-5", "script&uiMode=focus#episode-plans-2.5", "script&uiMode=focus#episode-plans-9007199254740992"])(
    "일반 보기와 잘못된 기획 번호에서는 자동으로 펼치지 않는다 (%s)", async view => {
      const { primary } = await open("story", view);
      expect(await within(primary).findByRole("button", { name: "여러 화 미리 짜기" })).toBeTruthy();
      expect(within(primary).queryByRole("region", { name: "여러 화 미리 짜기" })).toBeNull();
    },
  );

  it("최근 작업은 지어낸 독자 수치 대신 이 작품의 문서를 보인다", async () => {
    const { primary, tools } = await open("overview", "activity");
    expect(within(primary).getByTestId("documents").textContent).toBe("harbor");
    expect(primary.textContent).not.toMatch(/순 방문자|완독률|순수익/u);
    expect(within(tools).queryByTestId("documents")).toBeNull();
  });

  it("처리 작업은 실제 작업 목록을 본문에 한 번만 둔다", async () => {
    const { primary, tools } = await open("production", "renders");
    expect(within(primary).getByTestId("toolchain").textContent).toBe("renders");
    expect(within(tools).queryByTestId("toolchain")).toBeNull();
  });

  it("작업 단계에서는 외부 도구 연결을 접힌 도구에 그대로 둔다", async () => {
    const { tools } = await open("production", "pipeline");
    expect(within(tools).getByTestId("toolchain").textContent).toBe("pipeline");
  });

  it("성과는 본문을 비워 실제 수치를 보는 화면으로 가는 칸을 셸이 놓게 한다", async () => {
    const { primary } = await open("export", "analytics");
    expect(primary.dataset.empty).toBe("true");
  });

  it("파일을 만들지 않으면서 «배치 완료»라고 알리는 실행 단추를 두지 않는다", async () => {
    expect(await toolsText("export", "history")).not.toMatch(/마감 배치|밤의 경계|서버 GPU/u);
  });

  it("지어낸 작가의 서명과 예시 회차의 접근성 점수를 이 작품의 것처럼 보이지 않는다", async () => {
    expect(await toolsText("export", "history")).not.toMatch(/C2PA|WCAG|AI-Cloak|단행본|Ren'Py|열두 시가 되기 전에/u);
  });

  it("작품과 상관없는 브러시 소개를 홍보 카드로 내놓지 않는다", async () => {
    expect(await toolsText("export", "history")).not.toMatch(/홍보 카드|수묵 거친 필압|임베드 코드/u);
  });

  it("제작 화면에 지어낸 작품의 마감·복선·정산액을 보이는 역할별 작업판을 두지 않는다", async () => {
    expect(await toolsText("production", "board")).not.toMatch(/역할별 작업판|콕핏|번다운|복선 회수|WAL 기여도|정산액/u);
  });

  it("스토리와 소재 화면에 지어낸 회사의 세계관과 외주 회수를 이 작품의 것처럼 보이지 않는다", async () => {
    const fake = /세계관 정본·비공개 소재|에셋 금고|야경꾼|외주 원클릭|Rights BOM/u;
    expect(await toolsText("story", "relations")).not.toMatch(fake);
    cleanup();
    expect(await toolsText("assets", "installed")).not.toMatch(fake);
  });

  it("하지 않는 일을 한다고 적은 기능 카드와 «검증 연산» 개수를 보이지 않는다", async () => {
    const promise = /검증 연산|CAPABILITY|게시 플랫폼 연결|checksum|manifest로 묶어요|출처 그래프/u;
    expect(await toolsText("export", "preflight")).not.toMatch(promise);
    cleanup();
    expect(await toolsText("assets", "installed")).not.toMatch(promise);
  });

  it("제작 화면에 다른 회사 앱 이름과 분석 도구를 내건 예시 묶음을 두지 않는다", async () => {
    expect(await toolsText("production", "pipeline")).not.toMatch(/ArtCraft|PhotoCraft|Ghidra|REA |KAISTORY|학습카드/u);
  });
});
