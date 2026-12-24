// @vitest-environment jsdom
import { act, cleanup, render, screen, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { StudioProjectSection } from "../studio-project-views";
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
vi.mock("./StudioProjectAssistantPanel", () => ({ StudioProjectAssistantPanel: () => null }));
vi.mock("./StudioProjectMediaGuide", () => ({ StudioProjectMediaGuide: () => null }));
vi.mock("./StudioFeatureOperationsPanel", () => ({ StudioFeatureOperationsPanel: () => null }));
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

beforeEach(() => window.localStorage.clear());
afterEach(cleanup);

describe("StudioProjectIntegratedPage 화면별 본문", () => {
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
});
