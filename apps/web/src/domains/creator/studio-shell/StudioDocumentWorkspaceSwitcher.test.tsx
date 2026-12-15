// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { afterEach, describe, expect, it } from "vitest";

import { STUDIO_DOCUMENT_WORKSPACES } from "../project/document-workspace";
import { StudioDocumentWorkspaceSwitcher } from "./StudioDocumentWorkspaceSwitcher";

function LocationProbe() {
  const location = useLocation();
  return <output aria-label="location">{`${location.pathname}${location.search}`}</output>;
}

function renderRoute(initialEntry: string) {
  return render(
    <MemoryRouter initialEntries={[initialEntry]}>
      <Routes>
        <Route
          path="*"
          element={(
            <>
              <StudioDocumentWorkspaceSwitcher />
              <LocationProbe />
            </>
          )}
        />
      </Routes>
    </MemoryRouter>,
  );
}

afterEach(cleanup);

describe("StudioDocumentWorkspaceSwitcher", () => {
  it("switches all planned workspaces without losing document or query identity", async () => {
    renderRoute(
      "/studio/p/project-1/d/document-1?workspace=draw&focus=cut%3A2&language=ko&version=v3&room=team-a",
    );

    const select = screen.getByRole("combobox") as HTMLSelectElement;
    expect(select.value).toBe("draw");
    expect(screen.getAllByRole("option")).toHaveLength(STUDIO_DOCUMENT_WORKSPACES.length);

    fireEvent.change(select, { target: { value: "slides" } });

    await waitFor(() => {
      expect(screen.getByLabelText("location").textContent).toBe(
        "/studio/p/project-1/d/document-1?focus=cut%3A2&language=ko&room=team-a&version=v3&workspace=slides",
      );
    });
  });

  it("preserves a canonical draft identity while changing time-based workspaces", async () => {
    renderRoute("/studio/draft/draft-1?workspace=animation&room=review-a");

    fireEvent.change(screen.getByRole("combobox"), { target: { value: "audio" } });

    await waitFor(() => {
      expect(screen.getByLabelText("location").textContent).toBe(
        "/studio/draft/draft-1?room=review-a&workspace=audio",
      );
    });
  });

  it("toggles the draw workspace between quick and ordinary modes without changing document identity", async () => {
    renderRoute(
      "/studio/p/project-1/d/document-1?workspace=draw&uiMode=focus&startTool=draw&room=team-a",
    );

    fireEvent.click(screen.getByRole("button", { name: "일반 모드" }));
    await waitFor(() => {
      const href = screen.getByLabelText("location").textContent ?? "";
      const url = new URL(href, "https://studio.test");
      expect(url.pathname).toBe("/studio/p/project-1/d/document-1");
      expect(url.searchParams.get("workspace")).toBe("draw");
      expect(url.searchParams.get("uiMode")).toBe("basic");
      expect(url.searchParams.get("startTool")).toBe("select");
      expect(url.searchParams.get("room")).toBe("team-a");
    });

    fireEvent.click(screen.getByRole("button", { name: "퀵모드" }));
    await waitFor(() => {
      const url = new URL(screen.getByLabelText("location").textContent ?? "", "https://studio.test");
      expect(url.searchParams.get("uiMode")).toBe("focus");
      expect(url.searchParams.get("startTool")).toBe("draw");
    });
  });

  it("PWA 홈을 거친 일반 원고에 퀵모드가 켜졌다고 표시하지 않는다", () => {
    const key = "toonstudio:drawing-presentation:v1";
    window.sessionStorage.setItem(key, "pwa-app");
    try {
      renderRoute("/studio/draft/remembered-home?workspace=draw");
      expect(screen.getByRole("button", { name: "퀵모드" }).getAttribute("aria-pressed")).toBe("false");
    } finally {
      window.sessionStorage.removeItem(key);
    }
  });

  it("does not create a second workspace selector on legacy editor URLs", () => {
    renderRoute("/studio/work/document-1/comic");
    expect(screen.queryByRole("combobox")).toBeNull();
  });
});
