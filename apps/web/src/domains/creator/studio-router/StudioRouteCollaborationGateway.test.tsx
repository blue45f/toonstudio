// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { StudioProductionHubPage } from "../production-workflow/StudioProductionHubPage";
import { createEmptyProductionWorkspace } from "../production-workflow/studio-production-workspace";

import { resolveStudioRoute } from "./studio-route-manifest";
import { StudioRoutePlaceholder } from "./StudioRouteFallbacks";

const database = vi.hoisted(() => ({
  kvGet: vi.fn(async () => null),
  kvSet: vi.fn(async () => undefined),
}));

vi.mock("../workspace/local-database-runtime", () => ({
  acquireStudioLocalDatabase: async () => database,
}));

const server = vi.hoisted(() => ({ loadWorkspace: vi.fn(), saveWorkspace: vi.fn() }));
vi.mock("../production-workflow/studio-production-server-client", () => {
  class StudioProductionServerConflictError extends Error {
    constructor(readonly currentRevision: number) {
      super("conflict");
    }
  }
  return {
    loadStudioServerProductionWorkspace: server.loadWorkspace,
    saveStudioServerProductionWorkspace: server.saveWorkspace,
    StudioProductionServerConflictError,
  };
});

beforeEach(() => {
  vi.clearAllMocks();
  server.loadWorkspace.mockImplementation(async (workId: string) => {
    const document = createEmptyProductionWorkspace(`work:${workId}`);
    return {
      workId,
      revision: document.revision,
      updatedAt: document.updatedAt,
      capabilities: {
        view: true,
        edit: true,
        manageLinks: true,
        manageRoles: true,
        approve: true,
        publish: true,
      },
      document,
    };
  });
});
afterEach(cleanup);

function renderPlaceholder(placeholderId: Parameters<typeof StudioRoutePlaceholder>[0]["placeholderId"]) {
  render(
    <MemoryRouter>
      <StudioRoutePlaceholder placeholderId={placeholderId} onOpenStudio={() => undefined} />
    </MemoryRouter>,
  );
}

describe("Studio collaboration route gateways", () => {
  // Review is now an actual production surface, not an asset-guidance placeholder. Exercise the
  // shipped surface and its scope-preserving editor exit instead of widening the placeholder API.
  it.each([
    ["/studio/review", "draft", "/studio/canvas", "이 기기에 저장됨", null],
    ["/studio/work/work-1/review", "work:work-1", "/studio/work/work-1/canvas", "팀에 저장됨", "work-1"],
    ["/studio/remix/source-1/review", "remix:source-1", "/studio/remix/source-1/canvas", "이 기기에 저장됨", null],
  ])("opens the review workspace rather than a dead end at %s", async (
    pathname,
    scopeKey,
    editorHref,
    persistenceLabel,
    serverWorkId,
  ) => {
    expect(resolveStudioRoute({ pathname })).toMatchObject({ kind: "production" });
    const onOpenStudio = vi.fn();
    render(
      <MemoryRouter initialEntries={[pathname]}>
        <StudioProductionHubPage surface="review" onOpenStudio={onOpenStudio} />
      </MemoryRouter>,
    );

    await screen.findByText(persistenceLabel);
    if (serverWorkId) {
      expect(server.loadWorkspace).toHaveBeenCalledWith(serverWorkId);
      expect(database.kvGet).not.toHaveBeenCalled();
    } else {
      expect(database.kvGet).toHaveBeenCalledWith("studio-production-command-center-v1", scopeKey);
      expect(server.loadWorkspace).not.toHaveBeenCalled();
    }
    expect(screen.getByRole("heading", { level: 1, name: "검수와 수정" })).toBeTruthy();
    expect(screen.getByRole("link", { name: /^검토$/u }).getAttribute("aria-current")).toBe("page");
    expect(screen.getByRole("link", { name: "원고 열기" }).getAttribute("href")).toBe(editorHref);
    expect(screen.queryByRole("button", { name: "리뷰가 연결된 Studio 열기" })).toBeNull();
    expect(database.kvSet).not.toHaveBeenCalled();
    expect(onOpenStudio).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Studio 편집기로 돌아가기" }));
    expect(onOpenStudio).toHaveBeenCalledTimes(1);
    expect(database.kvSet).not.toHaveBeenCalled();
  });

  it("keeps non-collaboration asset guidance outside the collaboration gateway contract", () => {
    renderPlaceholder("assets");

    expect(document.querySelector("[data-studio-collaboration-gateway]")).toBeNull();
    expect(screen.getByRole("button", { name: "소재를 사용할 Studio 열기" })).toBeTruthy();
  });
});

// Preserve the complementary quality-branch checks when merging the independently migrated UI.
describe("quality review route ownership", () => {
  it.each([
    "/studio/review",
    "/studio/work/work-1/review",
    "/studio/remix/source-1/review",
  ])("retains exact production ownership for %s", (pathname) => {
    const resolution = resolveStudioRoute({ pathname, search: "", hash: "" });
    expect(resolution).toMatchObject({
      kind: "production",
      surface: "review",
      canonicalHref: pathname,
      ownsDocumentTitle: true,
    });
    expect(resolution).not.toHaveProperty("placeholderId");
  });

  it("delegates the asset guidance exit exactly once", () => {
    const onOpenStudio = vi.fn();
    render(
      <MemoryRouter>
        <StudioRoutePlaceholder placeholderId="assets" onOpenStudio={onOpenStudio} />
      </MemoryRouter>
    );
    expect(document.querySelector("[data-studio-collaboration-gateway]")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "소재를 사용할 Studio 열기" }));
    expect(onOpenStudio).toHaveBeenCalledTimes(1);
  });
});
