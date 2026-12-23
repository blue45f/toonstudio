// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CollaborationEditorPage } from "./CollaborationEditorPage";
import { emptyCollaborationDraft } from "./collaboration-draft";
import {
  applyCollaborationQueryPrefill,
  buildCollaborationDraftSpecCsv,
} from "./collaboration-draft-spec-csv";

import { copyText } from "@/shared/lib/copy-text";
import { useApp } from "@/shared/lib/store";

vi.mock("@/platform/collaboration-client", () => ({
  collaborationClient: { get: vi.fn(), create: vi.fn(), update: vi.fn(), detail: vi.fn() },
}));

vi.mock("@/shared/lib/copy-text", () => ({
  copyText: vi.fn(async () => true),
}));

function renderEditorRoute(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/collaborate/new" element={<CollaborationEditorPage />} />
        <Route path="/collaborate/:id/edit" element={<CollaborationEditorPage />} />
      </Routes>
    </MemoryRouter>,
  );
}

describe("CollaborationEditorPage query prefill and draft spec CSV export", () => {
  beforeEach(() => {
    localStorage.clear();
    vi.clearAllMocks();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    useApp.setState({ userId: null, sessionToken: null });
    localStorage.clear();
  });

  it("prefills valid role and workMode query parameters while ignoring invalid values", () => {
    const base = emptyCollaborationDraft();
    const valid = applyCollaborationQueryPrefill(
      base,
      new URLSearchParams("role=background&workMode=hybrid"),
    );
    expect(valid.role).toBe("background");
    expect(valid.workMode).toBe("hybrid");

    const invalid = applyCollaborationQueryPrefill(
      base,
      new URLSearchParams("role=unknown&workMode=teleport"),
    );
    expect(invalid).toBe(base);
  });

  it("serializes draft spec CSV with UTF-8 BOM and formula injection defense", () => {
    const draft = {
      ...emptyCollaborationDraft(),
      title: "@malicious-title",
      details: {
        ...emptyCollaborationDraft().details,
        tools: [" ToonStudio ", "", "Blender "],
      },
    };
    const csv = buildCollaborationDraftSpecCsv(draft);
    expect(csv.startsWith("\uFEFFfield,value\r\n")).toBe(true);
    expect(csv).toContain("title,'@malicious-title");
    expect(csv).toContain("tools,ToonStudio | Blender");
  });

  it("exports guest template CSV without mounting form inputs or live preview aside", () => {
    useApp.setState({ userId: null, sessionToken: null });
    renderEditorRoute("/collaborate/new?template=team");

    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.queryByRole("complementary")).toBeNull();

    const exportBtn = screen.getByTestId("collab-guest-template-export-csv");
    expect(exportBtn.className).toContain("min-h-11");

    const createObjectURL = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:guest-csv");
    vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => undefined);
    fireEvent.click(exportBtn);
    expect(createObjectURL).toHaveBeenCalledTimes(1);
  });

  it("applies role/workMode query prefill for signed-in authors and exports draft CSV", async () => {
    useApp.setState({ userId: "author-1", sessionToken: "token-1" });
    renderEditorRoute("/collaborate/new?role=background&workMode=hybrid");

    const roles = within(screen.getByRole("group", { name: "작업 분야" }));
    expect(roles.getByRole("button", { name: "배경" }).getAttribute("aria-pressed")).toBe("true");
    expect(roles.getAllByRole("button", { pressed: true })).toHaveLength(1);
    fireEvent.keyDown(screen.getByRole("button", { name: /작성 단계$/u }), { key: "Enter" });
    fireEvent.click(screen.getByRole("menuitemcheckbox", { name: "일정" }));
    const modeSelect = screen.getByRole("combobox", { name: /작업 방식/u }) as HTMLSelectElement;
    expect(modeSelect.value).toBe("hybrid");

    fireEvent.click(screen.getByTestId("collab-editor-copy-template-link"));
    await waitFor(() =>
      expect(copyText).toHaveBeenCalledWith(
        expect.stringContaining("/collaborate/new?role=background&workMode=hybrid"),
      ),
    );

    const createObjectURL = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:draft-csv");
    vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => undefined);
    fireEvent.click(screen.getByTestId("collab-editor-export-csv"));
    expect(createObjectURL).toHaveBeenCalledTimes(1);
  });
});
