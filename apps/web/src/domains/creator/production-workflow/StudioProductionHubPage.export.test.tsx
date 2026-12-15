// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { StudioProductionHubPage } from "./StudioProductionHubPage";
import {
  buildProductionHubSafeShareHref,
  buildProductionHubSurfacesCsv,
  escapeProductionHubCsvCell,
} from "./studio-production-hub-csv";

vi.mock("./StudioProductionHubPageProduction", () => ({
  StudioProductionHubPage: ({ surface }: { surface: string }) => (
    <div data-testid="mock-prod-v2">{surface}</div>
  ),
}));
vi.mock("./StudioProductionRoleSwitcherSection", () => ({
  StudioProductionRoleSwitcherSection: () => null,
}));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("StudioProductionHubPage CSV & Safe Link", () => {
  it("UTF-8 BOM과 수식 방어를 적용해 제작 허브 표면 CSV를 만들고 공유 주소에서 민감 토큰을 제거한다", () => {
    expect(escapeProductionHubCsvCell("=HUB()")).toBe("'=HUB()");
    expect(
      buildProductionHubSafeShareHref(
        "http://localhost:5173",
        "/studio/join",
        "?scope=work%3Ach1&invite=secret-token&demo=1",
      ),
    ).toBe("http://localhost:5173/studio/join?scope=work%3Ach1&demo=1");

    const csv = buildProductionHubSurfacesCsv({
      activeSurface: "review",
      projectScopeKey: "work:ch1",
      demoMode: false,
    });
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain("표면ID,표면명,단축키,경로,현재선택");
    expect(csv).toContain("review,검토·승인,Alt+2,/studio/review,active,work:ch1,workspace");
  });

  it("유효한 프로젝트 범위에서 44px 이상의 화면 링크 복사 및 제작 허브 표면 CSV 버튼을 제공한다", () => {
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);

    render(
      <MemoryRouter initialEntries={["/studio/projects?demo=1"]}>
        <StudioProductionHubPage surface="projects" onOpenStudio={vi.fn()} />
      </MemoryRouter>,
    );

    const exportBtn = screen.getByTestId("production-hub-export-csv");
    const copyBtn = screen.getByTestId("production-hub-copy-link");
    expect(exportBtn.className).toContain("min-h-11");
    expect(copyBtn.className).toContain("min-h-11");

    fireEvent.click(exportBtn);
    expect(clickSpy).toHaveBeenCalledTimes(1);
  });
});
