import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

const routerSource = readFileSync(
  resolve(process.cwd(), "apps/web/src/domains/creator/studio-router/StudioRouter.tsx"),
  "utf8",
);
const productionRouteSource = readFileSync(
  resolve(process.cwd(), "apps/web/src/domains/creator/studio-router/routes/StudioProductionRoute.tsx"),
  "utf8",
);
const hubEntrySource = readFileSync(
  resolve(
    process.cwd(),
    "apps/web/src/domains/creator/production-workflow/StudioProductionHubPage.tsx",
  ),
  "utf8",
);
const hubSource = readFileSync(
  resolve(
    process.cwd(),
    "apps/web/src/domains/creator/production-workflow/StudioProductionHubPageProduction.tsx",
  ),
  "utf8",
);
const workspaceEntrySource = readFileSync(
  resolve(
    process.cwd(),
    "apps/web/src/domains/creator/production-workflow/studio-production-workspace.ts",
  ),
  "utf8",
);
const workspaceSource = readFileSync(
  resolve(
    process.cwd(),
    "apps/web/src/domains/creator/production-workflow/studio-production-workspace-runtime.ts",
  ),
  "utf8",
);

describe("Studio production command center boundary", () => {
  it("mounts the production hub through an independent lazy route and stable seam", () => {
    expect(routerSource).toContain('from "./routes/StudioProductionRoute"');
    expect(productionRouteSource).toMatch(/import\("\.\.\/\.\.\/production-workflow\/StudioProductionHubPage"\)/u);
    expect(productionRouteSource).toContain("lazyRetry(");
    expect(productionRouteSource).toContain("<Suspense");
    expect(productionRouteSource).toContain("<StudioProductionHubPage");
    expect(productionRouteSource).not.toMatch(/from "\.\.\/\.\.\/production-workflow\/StudioProductionHubPage"/u);
    expect(routerSource).toContain('case "production"');
    expect(routerSource).toContain("<StudioProductionRoute");
    expect(routerSource).not.toMatch(
      /from "\.\.\/production-workflow\/StudioProductionHubPage"/u,
    );
    expect(hubEntrySource).toContain('from "./StudioProductionHubPageProduction"');
    expect(hubEntrySource).not.toContain("useState(");
    expect(workspaceEntrySource).not.toContain('export * from "./studio-production-workspace-runtime"');
    expect(workspaceEntrySource).toMatch(
      /export\s*\{[^}]*\bcommitStudioProductionWorkspace\b[^}]*\bcreateStudioProductionWorkspaceRepository\b[^}]*\bloadStudioProductionWorkspace\b[^}]*\}\s*from\s*"\.\/studio-production-workspace-runtime"/u,
    );
  });

  it("uses the shared SQLite/OPFS authority and keeps browser KV fallbacks out", () => {
    expect(workspaceSource).toContain('import("../workspace/local-database-runtime")');
    expect(workspaceSource).toContain("acquireStudioLocalDatabase");
    expect(workspaceSource).toContain("database.kvGet");
    expect(workspaceSource).toContain("database.kvSet");
    expect(hubSource).not.toContain("localStorage");
    expect(hubSource).not.toContain("indexedDB");
    expect(workspaceSource).not.toContain("localStorage");
    expect(workspaceSource).not.toContain("indexedDB");
  });

  it("keeps cross-tab updates invalidation-only, revisioned, and scope-isolated", () => {
    expect(hubSource).toContain('typeof BroadcastChannel === "undefined"');
    expect(hubSource).toContain("createStudioProductionWorkspaceInvalidation");
    expect(hubSource).toContain("invalidation.scopeKey !== scope.key");
    expect(hubSource).toContain("invalidation.revision <= workspaceRef.current.revision");
    expect(hubSource).toContain("channel.close()");
    expect(hubSource).not.toContain("postMessage(next)");
    expect(workspaceSource).toContain("current.revision + 1");
    expect(workspaceSource).toContain("parseStudioProductionWorkspaceInvalidation");
  });

  it("keeps sample data and collaboration authority explicitly fail closed", () => {
    expect(hubSource).toContain('mode === "demo"');
    expect(workspaceSource).toContain('demoValues[0] === "1"');
    expect(workspaceSource).toContain('input.scopeKey === "draft"');
    expect(hubSource).toContain("이 링크는 서버에서 검증되지 않았어요");
    expect(hubSource).toContain("팀에 추가되지 않았어요.");
    expect(hubSource).toContain("주소를 보내도 다른 사람에게 원고를 볼 권한이 생기지 않아요.");
    expect(hubSource).not.toContain("inviteParameter.slice");
    expect(hubSource).not.toContain("navigator.clipboard.writeText");
  });
});
