/**
 * Studio immersive shell — editor routes hide chrome; the product home keeps navigation.
 * Route truth owns web chrome; the ui-store remains a lifecycle mirror for other consumers.
 */
import { readFileSync } from "node:fs";
import path from "node:path";

import { beforeEach, describe, expect, it } from "vitest";

import { useUi } from "@/shared/lib/ui-store";
import { isImmersiveMobileRoute } from "@/app/routes/immersive-mobile-route";

describe("studio immersive shell", () => {
  beforeEach(() => {
    useUi.setState({ commandPaletteOpen: false, immersiveSurface: null });
  });

  it("distinguishes Studio home from immersive editor routes", () => {
    expect(isImmersiveMobileRoute("/studio")).toBe(false);
    expect(isImmersiveMobileRoute("/studio/")).toBe(false);
    expect(isImmersiveMobileRoute("/studio/work/1")).toBe(true);
    expect(isImmersiveMobileRoute("/studio-guide")).toBe(false);
    expect(isImmersiveMobileRoute("/")).toBe(false);
  });

  it("derives the App chrome gate from the current route before effects run", () => {
    expect(useUi.getState().immersiveSurface).toBeNull();
    expect(isImmersiveMobileRoute("/studio/work/1/canvas")).toBe(true);

    const appSource = readFileSync(
      path.resolve(process.cwd(), "apps/web/src/app/App.tsx"),
      "utf8",
    );
    expect(appSource).toContain(
      "const studioImmersive = isImmersiveMobileRoute(pathname);",
    );
    expect(appSource).not.toContain(
      'useUi((state) => state.immersiveSurface === "studio")',
    );
  });

  it("전체 메뉴와 겹치는 숨겨진 설정을 앱·몰입 편집기에서 시작하지 않는다", () => {
    const appSource = readFileSync(
      path.resolve(process.cwd(), "apps/web/src/app/App.tsx"),
      "utf8",
    );
    expect(appSource).not.toMatch(/import\s*\{[^}]*FloatingControls[^}]*\}\s*from/);
    expect(appSource).not.toContain("@/shared/components/FloatingControls");
    expect(appSource).not.toContain("<WebFloatingControls");
    expect(appSource).not.toContain("floatingControls=");
  });

  it("keeps one retained 3D host in the AppShell chrome layer", () => {
    const appSource = readFileSync(
      path.resolve(process.cwd(), "apps/web/src/app/App.tsx"),
      "utf8",
    );
    expect(appSource).toMatch(
      /chromeOverlay=\{[\s\S]*?<StudioBg3dRetainedOwnerHost \/>/,
    );
    expect(appSource.match(/<StudioBg3dRetainedOwnerHost \/>/g)).toHaveLength(1);
  });

  it("keeps the shared immersive lifecycle mirror scoped and idempotent", () => {
    useUi.getState().acquireImmersiveSurface("studio");
    expect(useUi.getState().immersiveSurface).toBe("studio");

    useUi.getState().releaseImmersiveSurface("studio");
    expect(useUi.getState().immersiveSurface).toBeNull();

    useUi.getState().releaseImmersiveSurface("studio");
    expect(useUi.getState().immersiveSurface).toBeNull();
  });
});
