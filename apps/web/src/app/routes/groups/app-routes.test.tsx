import { describe, expect, it } from "vitest";

import { appRoutes } from "./app-routes";

function duplicates(values: readonly string[]): string[] {
  return values.filter((value, index) => values.indexOf(value) !== index);
}

interface RouteSurface {
  readonly id: string;
  readonly path: string;
}

const REQUIRED_STUDIO_FRONT_DOOR_SURFACES: readonly RouteSurface[] = [
  { id: "creator-studio-home", path: "/studio" },
  { id: "creator-studio-new", path: "/studio/new" },
  { id: "creator-studio-import", path: "/studio/import" },
  { id: "creator-studio-assets", path: "/studio/assets" },
  { id: "creator-studio-assets-brush-new", path: "/studio/assets/brushes/new" },
  { id: "creator-studio-assets-character-new", path: "/studio/assets/characters/new" },
  { id: "creator-studio-assets-audio", path: "/studio/assets/audio" },
  { id: "creator-studio-toolchain", path: "/studio/toolchain" },
  { id: "creator-studio-engines", path: "/studio/engines" },
  { id: "creator-studio-jobs", path: "/studio/jobs" },
  { id: "creator-growth-lab", path: "/studio/growth" },
  { id: "creator-studio-manual", path: "/studio/manual" },
  { id: "creator-studio-manual-article", path: "/studio/manual/:articleId" },
];

const REQUIRED_PROJECT_SURFACES: readonly RouteSurface[] = [
  { id: "creator-studio-project-root", path: "/studio/p/:projectId" },
  { id: "creator-studio-project-overview", path: "/studio/p/:projectId/overview" },
  { id: "creator-studio-project-story", path: "/studio/p/:projectId/story" },
  { id: "creator-studio-project-production", path: "/studio/p/:projectId/production" },
  { id: "creator-studio-project-assets", path: "/studio/p/:projectId/assets" },
  { id: "creator-studio-project-review", path: "/studio/p/:projectId/review" },
  { id: "creator-studio-project-export", path: "/studio/p/:projectId/export" },
  { id: "creator-studio-project-settings", path: "/studio/p/:projectId/settings" },
];

describe("application route registry", () => {
  it("keeps every route id and path unique", () => {
    expect(duplicates(appRoutes.map((route) => route.id))).toEqual([]);
    expect(duplicates(appRoutes.map((route) => route.path))).toEqual([]);
  });

  it("keeps the catch-all last so domain routes remain explicit", () => {
    expect(appRoutes.at(-1)).toMatchObject({ id: "not-found", path: "*" });
  });

  it("keeps Character Shaper as a compatible creator route while using Studio assets canonically", () => {
    expect(appRoutes).toContainEqual(
      expect.objectContaining({ id: "creator-character-entry", path: "/character" }),
    );
    expect(appRoutes).toContainEqual(
      expect.objectContaining({ id: "creator-character-shaper", path: "/shaper" }),
    );
    expect(appRoutes).toContainEqual(
      expect.objectContaining({
        id: "creator-studio-assets-character-new",
        path: "/studio/assets/characters/new",
      }),
    );
  });

  it("registers canonical redirects for /manual, /manual/:articleId, and /draw-app", () => {
    expect(appRoutes).toContainEqual(
      expect.objectContaining({ id: "legacy-manual", path: "/manual" }),
    );
    expect(appRoutes).toContainEqual(
      expect.objectContaining({ id: "legacy-manual-article", path: "/manual/:articleId" }),
    );
    expect(appRoutes).toContainEqual(
      expect.objectContaining({ id: "pwa-draw-app", path: "/draw-app" }),
    );
  });

  it("keeps Admin behind one canonical wildcard entry", () => {
    const adminRoutes = appRoutes.filter((route) => route.path.startsWith("/admin"));
    expect(adminRoutes).toEqual([
      expect.objectContaining({ id: "admin", path: "/admin/*" }),
    ]);
  });

  it("keeps one Studio wildcard after explicit front-door, project and compatibility routes", () => {
    const studioRoutes = appRoutes.filter((route) => route.path.startsWith("/studio"));
    const wildcardEntries = studioRoutes.filter((route) => route.path.includes("*"));

    expect(wildcardEntries).toEqual([
      expect.objectContaining({ id: "creator-studio", path: "/studio/*" }),
    ]);
    expect(studioRoutes.at(-1)).toMatchObject({ id: "creator-studio", path: "/studio/*" });

    for (const required of [
      ...REQUIRED_STUDIO_FRONT_DOOR_SURFACES,
      ...REQUIRED_PROJECT_SURFACES,
    ]) {
      expect(studioRoutes, required.id).toContainEqual(expect.objectContaining(required));
    }
  });

  it("owns the canonical six-stage project route family", () => {
    const routeIds = appRoutes.map((route) => route.id);
    expect(routeIds).toEqual(expect.arrayContaining(
      REQUIRED_PROJECT_SURFACES.map((route) => route.id),
    ));
  });

  it("owns the canonical Showcase namespace without removing legacy creator-gallery URLs", () => {
    expect(appRoutes).toContainEqual(
      expect.objectContaining({ id: "creator-showcase", path: "/showcase" }),
    );
    expect(appRoutes).toContainEqual(
      expect.objectContaining({ id: "creator-gallery", path: "/create" }),
    );
  });

  it("keeps the unified team recruiting surface alongside the legacy collaboration workspace", () => {
    expect(appRoutes).toContainEqual(
      expect.objectContaining({ id: "team-recruiting", path: "/team/recruiting" }),
    );
    expect(appRoutes).toContainEqual(
      expect.objectContaining({ id: "collaboration-workspace", path: "/collaborate/workspace" }),
    );
  });

  it("routes legacy creator hubs to canonical Studio destinations", () => {
    expect(appRoutes).toContainEqual(
      expect.objectContaining({ id: "resources-make", path: "/make" }),
    );
    expect(appRoutes).toContainEqual(
      expect.objectContaining({ id: "resources-hub", path: "/creator-hub" }),
    );
    expect(appRoutes).toContainEqual(
      expect.objectContaining({ id: "resources-publishing", path: "/publishing" }),
    );
  });
});
