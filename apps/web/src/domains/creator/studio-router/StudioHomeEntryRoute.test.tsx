import { readFileSync } from "node:fs";
import { lazy } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";

import { StudioHomeEntryRoute } from "./StudioHomeEntryRoute";

describe("the exact Studio home entry", () => {
  it.each(["", "?view=archived", "?view=trash", "?utm_source=campaign", "?drawingShell=integrated"])("retains the lightweight library for %s", (search) => {
    const markup = renderToStaticMarkup(<MemoryRouter initialEntries={[`/studio${search}`]}><StudioHomeEntryRoute home={<b>library</b>} legacy={<b>resolver</b>} /></MemoryRouter>);
    expect(markup).toContain("library");
    expect(markup).toContain('data-workspace-surface="works"');
    expect(markup).not.toContain("data-studio-drawing-home-chrome");
    expect(markup).not.toContain("resolver");
  });
  it.each([
    "?id=opaque%20id",
    "?remix=source",
    "?mode=upload",
    "?id=",
    "?id=a&remix=b",
    "?mode=upload&mode=upload",
    "?drawingShell=app&uiMode=focus&startTool=draw&source=pwa",
    "?drawingShell=app",
    "?startTool=draw",
  ])("sends identity-bearing or direct drawing launch input to the canonical resolver: %s", (search) => {
    const markup = renderToStaticMarkup(<MemoryRouter initialEntries={[`/studio${search}`]}><StudioHomeEntryRoute home={<b>library</b>} legacy={<b>resolver</b>} /></MemoryRouter>);
    expect(markup).toContain("resolver");
    expect(markup).not.toContain("library");
  });
  it("paints the library shell immediately while only the lazy home body is pending", () => {
    const PendingHome = lazy(() => new Promise<{ default: () => null }>(() => undefined));
    const markup = renderToStaticMarkup(<MemoryRouter initialEntries={["/studio"]}><StudioHomeEntryRoute home={<PendingHome />} legacy={<b>resolver</b>} /></MemoryRouter>);
    expect(markup).toContain("workspace-library-shell");
    expect(markup).toContain('data-route-pending="studio-home"');
    expect(markup).toContain('aria-busy="true"');
    expect(markup).not.toContain("resolver");
  });
  it("wires the discriminator to the actual exact home route", () => {
    const routes = readFileSync("apps/web/src/app/routes/groups/creator.routes.tsx", "utf8");
    expect(routes).toMatch(/id: "creator-studio-home"[^\n]+<StudioHomeEntryRoute home=\{<StudioHomePage \/>\} legacy=\{<StudioRouter \/>\}/);
  });
});
