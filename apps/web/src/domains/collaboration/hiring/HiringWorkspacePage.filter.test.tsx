// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { HiringWorkspacePage } from "./HiringWorkspacePage";
import { emptyResume } from "./hiring-form-values";
import { hiringClient } from "./hiring-client";
import {
  buildHiringResumeInventoryCsv,
  parseHiringResumeBlockFilter,
} from "./hiring-workspace-csv";

import type { HiringResume } from "../../../../../../packages/contracts/src/creator-hiring";

import { copyText } from "@/shared/lib/copy-text";
import { useApp } from "@/shared/lib/store";

vi.mock("./hiring-client", () => ({
  hiringClient: {
    resumes: vi.fn(),
    versions: vi.fn(),
    save: vi.fn(),
    remove: vi.fn(),
  },
}));

vi.mock("@/shared/lib/copy-text", () => ({
  copyText: vi.fn(async () => true),
}));

vi.mock("@/shared/components/TeamAreaNavigation", () => ({
  TeamAreaNavigation: () => <nav aria-label="team-area-mock" />,
}));

function LocationProbe() {
  const location = useLocation();
  return <output data-testid="workspace-location">{location.pathname}{location.search}</output>;
}

function sampleResume(id: string, title: string, penName: string, blocked = false): HiringResume {
  const base = emptyResume();
  return {
    id,
    title,
    revision: 2,
    submissionBlocked: blocked,
    updatedAt: "2026-11-25T09:00:00.000Z",
    currentVersion: {
      id: `${id}-v2`,
      resumeId: id,
      revision: 2,
      createdAt: "2026-11-25T09:00:00.000Z",
      content: {
        ...base.content,
        penName,
        roles: ["background"],
        tools: ["Blender", "ToonStudio"],
      },
    },
  };
}

describe("HiringWorkspacePage resume filters and inventory CSV", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useApp.setState({ userId: "artist-1", sessionToken: "token-1" });
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    useApp.setState({ userId: null, sessionToken: null });
  });

  it("parses block filters and exports formula-safe resume inventory CSV", () => {
    expect(parseHiringResumeBlockFilter("ready")).toBe("ready");
    expect(parseHiringResumeBlockFilter("blocked")).toBe("blocked");
    expect(parseHiringResumeBlockFilter("other")).toBe("all");

    const csv = buildHiringResumeInventoryCsv([
      sampleResume("r-1", "=배경 주력 이력서", "달빛필명", false),
      sampleResume("r-2", "회수된 이력서", "별빛필명", true),
    ]);
    expect(csv.startsWith("\uFEFFid,title,penName,revision,submissionStatus,roles,tools,updatedAt\r\n")).toBe(true);
    expect(csv).toContain("'=배경 주력 이력서");
    expect(csv).toContain(",ready,");
    expect(csv).toContain(",blocked,");
  });

  it("syncs resume search and blocked filters to URL, copies panel link, and exports CSV", async () => {
    vi.mocked(hiringClient.resumes).mockResolvedValueOnce([
      sampleResume("r-1", "배경 3D 포트폴리오 이력서", "은하배경", false),
      sampleResume("r-2", "선화 구버전 이력서", "구름선화", true),
    ]);

    render(
      <MemoryRouter initialEntries={["/collaborate/workspace?panel=resumes"]}>
        <Routes>
          <Route path="/collaborate/workspace" element={<HiringWorkspacePage />} />
        </Routes>
        <LocationProbe />
      </MemoryRouter>,
    );

    expect(await screen.findByText("배경 3D 포트폴리오 이력서")).toBeTruthy();
    expect(screen.getByText("선화 구버전 이력서")).toBeTruthy();

    const searchInput = screen.getByTestId("hiring-resume-search");
    expect(searchInput.className).toContain("min-h-11");
    fireEvent.change(searchInput, { target: { value: "은하" } });

    expect(screen.getByText("배경 3D 포트폴리오 이력서")).toBeTruthy();
    expect(screen.queryByText("선화 구버전 이력서")).toBeNull();
    expect(screen.getByTestId("workspace-location").textContent).toContain("q=%EC%9D%80%ED%95%98");

    fireEvent.click(screen.getByTestId("hiring-resume-filter-reset"));
    expect(screen.getByText("선화 구버전 이력서")).toBeTruthy();

    fireEvent.change(screen.getByTestId("hiring-resume-status-filter"), {
      target: { value: "blocked" },
    });
    expect(screen.queryByText("배경 3D 포트폴리오 이력서")).toBeNull();
    expect(screen.getByText("선화 구버전 이력서")).toBeTruthy();

    fireEvent.click(screen.getByTestId("hiring-workspace-copy-link"));
    await waitFor(() =>
      expect(copyText).toHaveBeenCalledWith(
        expect.stringContaining("/collaborate/workspace?"),
      ),
    );

    const createObjectURL = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:resumes-csv");
    vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => undefined);
    fireEvent.click(screen.getByTestId("hiring-resume-export-csv"));
    expect(createObjectURL).toHaveBeenCalledTimes(1);
  });
});
