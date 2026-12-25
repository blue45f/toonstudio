// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { StudioDocumentWorkspaceId } from "../project/document-workspace";
import type { StudioDocumentLayoutRuntime } from "../studio-router/studio-document-layout-context";
import { StudioDocumentLayoutContext } from "../studio-router/studio-document-layout-context";

import { StudioDocumentWorkspaceDock } from "./StudioDocumentWorkspaceDock";

vi.mock("./StudioProjectFeatureSuitePanel", () => ({
  StudioProjectFeatureSuitePanel: ({
    projectId,
    section,
    view,
  }: {
    readonly projectId: string;
    readonly section: string;
    readonly view: string;
  }) => <output aria-label="suite-projection">{`${projectId}:${section}:${view}`}</output>,
}));

vi.mock("./StudioLocalizationPanel", () => ({
  StudioLocalizationPanel: ({ projectId }: { readonly projectId: string }) => (
    <output aria-label="localization-projection">{projectId}</output>
  ),
}));

vi.mock("./StudioReviewPanel", () => ({
  StudioReviewPanel: ({ projectId }: { readonly projectId: string }) => (
    <output aria-label="review-projection">{projectId}</output>
  ),
}));

function runtime(
  workspace: StudioDocumentWorkspaceId,
  projectId: string | null = "project-1",
): StudioDocumentLayoutRuntime {
  return {
    documentKey: projectId ? `document:${projectId}:document-1` : "draft:draft-1",
    projectId,
    documentId: projectId ? "document-1" : null,
    draftId: projectId ? null : "draft-1",
    documentWorkspace: workspace,
    draftSessionEpoch: 0,
    instantWorkId: "instant-1",
    liveInviteRoleParam: null,
    liveRoomParam: "team-a",
    remixId: null,
    workId: projectId ? "document-1" : null,
  };
}

function DockFixture({ value }: { readonly value: StudioDocumentLayoutRuntime }) {
  return (
    <MemoryRouter>
      <StudioDocumentLayoutContext value={value}>
        <StudioDocumentWorkspaceDock />
      </StudioDocumentLayoutContext>
    </MemoryRouter>
  );
}

afterEach(cleanup);

describe("StudioDocumentWorkspaceDock", () => {
  it("opens the storyboard plan without replacing the document route", async () => {
    render(<DockFixture value={runtime("storyboard")} />);

    const trigger = screen.getByRole("button", { name: /문서 도구|document tools/iu });
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(trigger);

    expect(trigger.getAttribute("aria-expanded")).toBe("true");
    expect((await screen.findByLabelText("suite-projection")).textContent).toBe(
      "project-1:story:script",
    );

    fireEvent.keyDown(window, { key: "Escape" });
    await waitFor(() => expect(screen.queryByLabelText("suite-projection")).toBeNull());
  });

  it("projects localization and review into their document workspaces", async () => {
    const view = render(<DockFixture value={runtime("localization")} />);
    fireEvent.click(screen.getByRole("button", { name: /문서 도구|document tools/iu }));
    expect((await screen.findByLabelText("localization-projection")).textContent).toBe("project-1");

    view.rerender(<DockFixture value={runtime("review")} />);
    await waitFor(() => {
      expect(screen.queryByLabelText("localization-projection")).toBeNull();
    });
    fireEvent.click(screen.getByRole("button", { name: /문서 도구|document tools/iu }));
    expect((await screen.findByLabelText("review-projection")).textContent).toBe("project-1");
  });

  it("원고를 읽지 않는 예시만 있던 작업공간에는 문서 도구 단추를 두지 않는다", () => {
    const view = render(<DockFixture value={runtime("draw")} />);
    for (const workspace of ["draw", "image", "comic", "design", "slides", "3d", "animation", "motion", "audio"] as const) {
      view.rerender(<DockFixture value={runtime(workspace)} />);
      expect(screen.queryByRole("button", { name: /문서 도구|document tools/iu }), workspace).toBeNull();
    }

    view.rerender(<DockFixture value={runtime("storyboard", null)} />);
    expect(screen.queryByRole("button", { name: /문서 도구|document tools/iu })).toBeNull();
  });

  it("closes the projection when the workspace changes", async () => {
    const view = render(<DockFixture value={runtime("storyboard")} />);
    fireEvent.click(screen.getByRole("button", { name: /문서 도구|document tools/iu }));
    expect((await screen.findByLabelText("suite-projection")).textContent).toBe(
      "project-1:story:script",
    );

    view.rerender(<DockFixture value={runtime("whiteboard")} />);
    await waitFor(() => expect(screen.queryByLabelText("suite-projection")).toBeNull());
    expect(screen.getByRole("button", { name: /문서 도구|document tools/iu }).getAttribute("aria-expanded"))
      .toBe("false");
  });
});
