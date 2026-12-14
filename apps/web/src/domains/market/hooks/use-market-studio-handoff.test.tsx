// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { writeActiveProjectContext } from "@/domains/creator/public/active-project-context";
import { CampusContext } from "@/shared/components/spatial-campus/campus-context";
import { campusDistrict } from "@/shared/lib/spatial-campus/campus-model";
import { useMarketStudioHandoff } from "./use-market-studio-handoff";

function Probe() {
  const handoff = useMarketStudioHandoff({ id: "asset-A", kind: "asset", resourceVersion: "1.0.0" });
  return <output data-testid="href">{handoff.href}</output>;
}

afterEach(() => {
  cleanup();
  window.localStorage.clear();
  window.sessionStorage.clear();
});

describe("useMarketStudioHandoff", () => {
  it("targets the exact owner-scoped Studio document remembered by the campus", () => {
    render(
      <CampusContext.Provider value={{
        binding: { routeId: "market-resource", districtId: "market", surface: "room", private: false },
        district: campusDistrict("market"),
        mode: "task",
        privacyMode: false,
        privacySensitive: false,
        returnHref: "/studio/p/project-A/d/document-B?pageId=page-C",
        setMode: vi.fn(),
        setPrivacyMode: vi.fn(),
      }}>
        <Probe />
      </CampusContext.Provider>,
    );
    const href = new URL(screen.getByTestId("href").textContent!, "https://example.test");
    expect(href.pathname).toBe("/studio/p/project-A/d/document-B");
    expect(href.searchParams.get("pageId")).toBe("page-C");
    expect(href.searchParams.get("installMarketResource")).toBe("asset-A");
    expect(href.searchParams.get("marketReturn")).toBe("/market/resource/asset-A");
  });

  it("prioritizes the active project document from active-project-context when campus returnHref is absent", () => {
    const now = "2026-12-13T00:00:00.000Z";
    window.localStorage.setItem(
      "toonspectrum:studio-project-library:v1",
      JSON.stringify({
        schemaVersion: 1,
        updatedAt: now,
        projects: [{
          id: "proj-active",
          title: "활성 연재작",
          kind: "webtoon",
          status: "active",
          statusBeforeTrash: null,
          templateId: null,
          description: "",
          primaryLocale: "ko",
          createdAt: now,
          updatedAt: now,
          lastOpenedAt: now,
          lastOpenedDocumentId: "doc-ep3",
          thumbnailUrl: null,
        }],
      }),
    );
    window.localStorage.setItem(
      "toonspectrum:studio-project-documents:v1:proj-active",
      JSON.stringify({
        schemaVersion: 1,
        projectId: "proj-active",
        updatedAt: now,
        documents: [{
          id: "doc-ep3",
          projectId: "proj-active",
          title: "3화",
          kind: "webtoon",
          status: "active",
          statusBeforeTrash: null,
          defaultWorkspace: "comic",
          allowedWorkspaces: ["draw", "comic"],
          width: 800,
          height: 12800,
          dpi: 300,
          pageCount: 1,
          createdAt: now,
          updatedAt: now,
          lastOpenedAt: now,
        }],
      }),
    );
    writeActiveProjectContext(window.sessionStorage, "proj-active");

    render(<Probe />);
    const href = new URL(screen.getByTestId("href").textContent!, "https://example.test");
    expect(href.pathname).toBe("/studio/p/proj-active/d/doc-ep3");
    expect(href.searchParams.get("installMarketResource")).toBe("asset-A");
    expect(href.searchParams.get("projectId")).toBe("proj-active");
  });
});
